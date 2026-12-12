import { describe, expect, it } from "vitest";
import { signTc3 } from "./tc3.ts";
import { createTencentCvdProvider, mapTencentStatus, tencentCvdConfig } from "./tencent-cvd.ts";

describe("TC3 签名", () => {
  const base = {
    secretId: "AKIDEXAMPLE",
    secretKey: "SECRETEXAMPLE",
    service: "cvd",
    host: "cvd.tencentcloudapi.com",
    action: "DescribeInstances",
    version: "2020-11-04",
    region: "ap-guangzhou",
    payload: '{"PageNumber":1,"PageSize":20}',
    timestamp: 1_700_000_000,
  };

  it("Authorization 头格式正确且包含日期作用域", () => {
    const out = signTc3(base);
    expect(out.headers.Authorization).toMatch(/^TC3-HMAC-SHA256 Credential=AKIDEXAMPLE\/\d{4}-\d{2}-\d{2}\/cvd\/tc3_request, SignedHeaders=content-type;host;x-tc-action, Signature=[0-9a-f]{64}$/);
    expect(out.headers["X-TC-Action"]).toBe("DescribeInstances");
    expect(out.headers["X-TC-Version"]).toBe("2020-11-04");
  });

  it("相同输入签名确定", () => {
    expect(signTc3(base).signature).toBe(signTc3(base).signature);
  });

  it("payload 变签名就变", () => {
    expect(signTc3(base).signature).not.toBe(signTc3({ ...base, payload: '{"PageNumber":2,"PageSize":20}' }).signature);
  });
});

describe("CVD provider 契约（对齐官方 2020-11-04 接口）", () => {
  const calls: Array<{ action: string; payload: Record<string, unknown> }> = [];
  const fakeFetch = async (_url: string, init: { headers: Record<string, string>; body: string }) => {
    const action = init.headers["X-TC-Action"]!;
    const payload = JSON.parse(init.body) as Record<string, unknown>;
    calls.push({ action, payload });
    const responses: Record<string, unknown> = {
      CreateInstances: { Response: { InstanceIdSet: ["cdi-abc123"], RequestId: "r1" } },
      DescribeInstances: { Response: { Total: 1, InstanceList: [{ InstanceId: "cdi-abc123", Status: "RUNNING", InstanceType: "S3L.LARGE8", Region: "ap-guangzhou" }] } },
      StopInstances: { Response: { RequestId: "r3" } },
      StartInstances: { Response: { RequestId: "r4" } },
      TerminateInstances: { Response: { RequestId: "r5" } },
    };
    return new Response(JSON.stringify(responses[action] ?? { Response: {} }), { status: 200 });
  };

  const config = tencentCvdConfig({
    TENCENT_SECRET_ID: "AKIDEXAMPLE",
    TENCENT_SECRET_KEY: "SECRETEXAMPLE",
    TENCENT_REGION: "ap-guangzhou",
    TENCENT_CVD_IMAGE_ID: "img-ipxgoegw",
    TENCENT_CVD_INSTANCE_TYPE: "S3L.LARGE8",
    TENCENT_CVD_VPC_ID: "vpc-jwdf44cn",
    TENCENT_CVD_SUBNET_ID: "subnet-jwjvz8mu",
  })!;
  const provider = createTencentCvdProvider({ ...config, fetchImpl: fakeFetch as unknown as typeof fetch });

  it("配置默认值：版本 2020-11-04、按量计费、动作名对齐 *Instances", () => {
    expect(config.version).toBe("2020-11-04");
    expect(config.chargeType).toBe("POSTPAID_BY_HOUR");
    expect(config.actions.create).toBe("CreateInstances");
    expect(config.actions.describe).toBe("DescribeInstances");
  });

  it("create 用真实参数并返回 cdi 实例 ID", async () => {
    const created = await provider.create({ email: "a@b.c", planSku: "cloud-40h", idempotencyKey: "MBM-1" });
    expect(created.externalId).toBe("cdi-abc123");
    expect(created.status).toBe("provisioning");
    const payload = calls.at(-1)!.payload;
    expect(payload.InstanceType).toBe("S3L.LARGE8");
    expect(payload.ImageId).toBe("img-ipxgoegw");
    expect(payload.ChargeType).toBe("POSTPAID_BY_HOUR");
    expect((payload.SystemDisk as { DiskSize: number }).DiskSize).toBe(50);
    expect((payload.VirtualPrivateCloud as { VpcId: string }).VpcId).toBe("vpc-jwdf44cn");
  });

  it("get 用 InstanceId 过滤，RUNNING 映射成 ready", async () => {
    const state = await provider.get("cdi-abc123");
    expect(state.status).toBe("ready");
    const payload = calls.at(-1)!.payload;
    expect((payload.Filters as Array<{ Name: string }>)[0]!.Name).toBe("InstanceId");
    expect(payload.PageNumber).toBe(1);
  });

  it("suspend / resume / destroy 调对动作", async () => {
    expect((await provider.suspend("cdi-abc123")).status).toBe("suspended");
    expect((await provider.resume("cdi-abc123")).status).toBe("provisioning");
    expect((await provider.destroy("cdi-abc123")).status).toBe("released");
    expect(calls.slice(-3).map((c) => c.action)).toEqual(["StopInstances", "StartInstances", "TerminateInstances"]);
    // 腾讯云这批接口的入参是 InstanceIds（不是 DesktopIds）——踩过，销毁静默失败
    expect((calls.at(-1)!.payload as { InstanceIds: string[] }).InstanceIds).toEqual(["cdi-abc123"]);
  });

  it("腾讯云返回 Error 时抛可读错误", async () => {
    const failing = createTencentCvdProvider({
      ...config,
      fetchImpl: (async () => new Response(JSON.stringify({ Response: { Error: { Code: "UnauthorizedOperation", Message: "no permission" } } }), { status: 200 })) as unknown as typeof fetch,
    });
    await expect(failing.get("cdi-x")).rejects.toThrow(/UnauthorizedOperation/);
  });

  it("状态映射覆盖官方枚举", () => {
    expect(mapTencentStatus("RUNNING")).toBe("ready");
    expect(mapTencentStatus("USING")).toBe("ready");
    expect(mapTencentStatus("STOPPED")).toBe("suspended");
    expect(mapTencentStatus("SHUTDOWN")).toBe("released");
    expect(mapTencentStatus("DELETED")).toBe("released");
    expect(mapTencentStatus("LAUNCH_FAILED")).toBe("failed");
    expect(mapTencentStatus("PENDING")).toBe("provisioning");
  });
});
