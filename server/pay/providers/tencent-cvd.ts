// 腾讯云云桌面（CVD）provider：TC3 签名 + 少量动作，按 CloudDesktopProvider 契约映射。
//
// 内测期 API 形态还可能变，所以动作名/版本/主机都能用环境变量覆盖：
//   TENCENT_CVD_HOST（默认 cvd.tencentcloudapi.com）
//   TENCENT_CVD_VERSION（默认 2023-01-01，以内测文档为准）
//   TENCENT_CVD_ACTIONS（JSON，覆盖下面 ACTIONS 里任意一项）
import { constants as cryptoConstants, publicEncrypt } from "node:crypto";
import { signTc3 } from "./tc3.ts";

export interface TencentCvdConfig {
  secretId: string;
  secretKey: string;
  region: string;
  host: string;
  version: string;
  imageId: string;
  /** 云桌面组织架构里的用户 ID（控制台建好后填进来，创建实例后自动绑定） */
  userId: string;
  /** CreateUsers 用的公钥（控制台抓包里的 PasswordKey 或 PEM），留空则不自动建用户 */
  pwdKey: string;
  /** 密码加密方式：pkcs1 | oaep1 | oaep256 | plain | b64plain */
  pwdMode: string;
  /** 组织架构里挂在哪个部门下（CreateUsers 必填） */
  departmentId: string;
  chargeType: string;
  vpcId: string;
  subnetId: string;
  /** 开机器时用的规格（实例类型名称，如 云桌面-标准S3_4核8G） */
  instanceType: string;
  systemDiskGb: number;
  dataDiskGb: number;
  actions: Record<string, string>;
  fetchImpl?: typeof fetch;
}

// 云桌面（CVD）真实接口名是 *Instances，不是 *Desktops —— 2026-10-27 首发的接口清单里：
// CreateInstances / DescribeInstances / StartInstances / StopInstances / TerminateInstances / BindInstances。
const DEFAULT_ACTIONS: Record<string, string> = {
  create: "CreateInstances",
  describe: "DescribeInstances",
  start: "StartInstances",
  stop: "StopInstances",
  destroy: "TerminateInstances",
};

/** 云桌面服务当前的 API 版本（首发 2026-10-27，接口清单见 API 概览）。 */
export const TENCENT_CVD_API_VERSION = "2020-11-04";

export function tencentCvdConfig(env: Record<string, string | undefined>): TencentCvdConfig | null {
  const secretId = String(env.TENCENT_SECRET_ID ?? "").trim();
  const secretKey = String(env.TENCENT_SECRET_KEY ?? "").trim();
  if (!secretId || !secretKey) return null;
  let actions = DEFAULT_ACTIONS;
  if (env.TENCENT_CVD_ACTIONS) {
    try { actions = { ...DEFAULT_ACTIONS, ...(JSON.parse(env.TENCENT_CVD_ACTIONS) as Record<string, string>) }; }
    catch { /* 配置写坏就用默认 */ }
  }
  return {
    secretId,
    secretKey,
    region: String(env.TENCENT_REGION ?? "ap-guangzhou"),
    host: String(env.TENCENT_CVD_HOST ?? "cvd.tencentcloudapi.com"),
    version: String(env.TENCENT_CVD_VERSION ?? TENCENT_CVD_API_VERSION),
    imageId: String(env.TENCENT_CVD_IMAGE_ID ?? ""),
    userId: String(env.TENCENT_CVD_USER_ID ?? ""),
    pwdKey: String(env.TENCENT_CVD_PWD_KEY ?? ""),
    pwdMode: String(env.TENCENT_CVD_PWD_MODE ?? "pkcs1"),
    departmentId: String(env.TENCENT_CVD_DEPARTMENT_ID ?? "dp-e4c2ac73e3f747f9ae0f40da6962802a"),
    chargeType: String(env.TENCENT_CVD_CHARGE_TYPE ?? "POSTPAID_BY_HOUR"),
    vpcId: String(env.TENCENT_CVD_VPC_ID ?? ""),
    subnetId: String(env.TENCENT_CVD_SUBNET_ID ?? ""),
    instanceType: String(env.TENCENT_CVD_INSTANCE_TYPE ?? ""),
    systemDiskGb: Number(env.TENCENT_CVD_SYSTEM_DISK_GB ?? 50),
    dataDiskGb: Number(env.TENCENT_CVD_DATA_DISK_GB ?? 0),
    actions,
  };
}

/** 腾讯云返回里的 DesktopStatus → 我们契约的四种状态。 */
export function mapTencentStatus(status: string): "ready" | "provisioning" | "suspended" | "released" | "failed" {
  const text = String(status ?? "").toUpperCase();
  // 官方状态：PENDING/STARTING/REBOOTING/RUNNING/USING/STOPPING/STOPPED/TERMINATING/ISOLATING/SHUTDOWN/DELETED/LAUNCH_FAILED
  if (["RUNNING", "USING"].includes(text)) return "ready";
  if (["STOPPED"].includes(text)) return "suspended";
  if (["DELETED", "SHUTDOWN"].includes(text)) return "released";
  if (["LAUNCH_FAILED", "FAILED", "ERROR"].includes(text)) return "failed";
  return "provisioning";
}

/** 按控制台的方式加密密码：支持 PEM 或 base64(DER) 两种公钥格式。 */
export function encryptPassword(plain: string, keyText: string, mode = "pkcs1"): string {
  if (mode === "plain") return plain;
  if (mode === "b64plain") return Buffer.from(plain, "utf8").toString("base64");
  const pem = keyText.includes("BEGIN PUBLIC KEY") ? keyText : "-----BEGIN PUBLIC KEY-----\n" + keyText.replace(/\s+/g, "").match(/.{1,64}/g)!.join("\n") + "\n-----END PUBLIC KEY-----\n";
  const padding = mode === "oaep1" || mode === "oaep256" ? cryptoConstants.RSA_PKCS1_OAEP_PADDING : cryptoConstants.RSA_PKCS1_PADDING;
  const options: Record<string, unknown> = { key: pem, padding };
  if (mode === "oaep256") options.oaepHash = "sha256";
  if (mode === "oaep1") options.oaepHash = "sha1";
  return publicEncrypt(options as never, Buffer.from(plain, "utf8")).toString("base64");
}

export function createTencentCvdProvider(config: TencentCvdConfig) {
  const doFetch = config.fetchImpl ?? fetch;

  async function call(action: string, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    const body = JSON.stringify({ ...payload });
    const signed = signTc3({
      secretId: config.secretId,
      secretKey: config.secretKey,
      service: "cvd",
      host: config.host,
      action,
      version: config.version,
      region: config.region,
      payload: body,
    });
    const response = await doFetch("https://" + config.host, { method: "POST", headers: signed.headers, body });
    const text = await response.text();
    let parsed: Record<string, unknown> = {};
    try { parsed = JSON.parse(text) as Record<string, unknown>; } catch { throw new Error("腾讯云返回不是 JSON: " + text.slice(0, 160)); }
    const error = (parsed.Response as Record<string, unknown> | undefined)?.Error as { Code?: string; Message?: string } | undefined;
    if (error) throw new Error("腾讯云 " + String(error.Code ?? "") + ": " + String(error.Message ?? ""));
    return (parsed.Response ?? {}) as Record<string, unknown>;
  }

  return {
    name: "tencent-cvd",
    async create(input: { email: string; planSku: string; idempotencyKey: string }) {
      const payload: Record<string, unknown> = {
        InstanceType: config.instanceType,
        ImageId: config.imageId,
        SystemDisk: { DiskType: "CLOUD_SSD", DiskSize: config.systemDiskGb },
        InstanceCount: 1,
        InstanceName: ("mb-" + input.idempotencyKey).slice(0, 40).replace(/[^A-Za-z0-9-]/g, "-"),
        ChargeType: config.chargeType,
      };
      if (config.dataDiskGb > 0) payload.DataDisks = [{ DiskType: "CLOUD_PREMIUM", DiskSize: config.dataDiskGb }];
      if (config.vpcId && config.subnetId) payload.VirtualPrivateCloud = { VpcId: config.vpcId, SubnetId: config.subnetId };
      const created = await call(config.actions.create!, payload);
      const ids = (created.InstanceIdSet ?? created.InstanceIds) as string[] | undefined;
      const id = String(ids?.[0] ?? "");
      if (!id) throw new Error("腾讯云没有返回实例 ID：" + JSON.stringify(created).slice(0, 200));
      return { externalId: id, connectUrl: "", status: "provisioning" as const, meta: { planSku: input.planSku } };
    },
    async get(externalId: string) {
      const data = await call(config.actions.describe!, {
        PageNumber: 1,
        PageSize: 20,
        Filters: [{ Name: "InstanceId", Values: [externalId] }],
      });
      const list = (data.InstanceList ?? []) as Array<Record<string, unknown>>;
      const desktop = list[0];
      if (!desktop) throw new Error("腾讯云查不到实例 " + externalId);
      return {
        status: mapTencentStatus(String(desktop.Status ?? "")),
        connectUrl: String(desktop.ConnectUrl ?? desktop.AccessUrl ?? ""),
        meta: { raw: desktop.Status, instanceType: desktop.InstanceType, region: desktop.Region },
      };
    },
    async suspend(externalId: string) {
      await call(config.actions.stop!, { InstanceIds: [externalId] });
      return { status: "suspended" as const };
    },
    async resume(externalId: string) {
      await call(config.actions.start!, { InstanceIds: [externalId] });
      return { status: "provisioning" as const };
    },
    /**
     * 在组织架构里建一个用户（控制台「新建用户」同一接口）。
     * 注意：Password 必须按控制台的方式加密，公钥/模式由 TENCENT_CVD_PWD_KEY / TENCENT_CVD_PWD_MODE 提供。
     */
    async createUser(input: { name: string; password: string }) {
      if (!config.pwdKey) throw new Error("缺少 TENCENT_CVD_PWD_KEY（控制台抓包里的 PasswordKey）");
      const password = encryptPassword(input.password, config.pwdKey, config.pwdMode);
      const res = await call("CreateUsers", {
        DepartmentId: config.departmentId,
        Password: password,
        PasswordKey: config.pwdKey,
        Users: [input.name],
      });
      const list = (res.Users ?? res.UserIds ?? []) as unknown;
      const userId = Array.isArray(list) && list.length ? String(typeof list[0] === "string" ? list[0] : (list[0] as Record<string, unknown>).UserId) : "";
      return { userId, raw: res };
    },
    /** 列出组织架构里的用户（用于用户池分配）。 */
    async listUsers() {
      const res = await call("DescribeUsers", { PageNumber: 1, PageSize: 100 });
      const list = (res.Users ?? []) as Array<Record<string, unknown>>;
      return list.map((u) => ({ userId: String(u.UserId ?? u.Id ?? ""), userName: String(u.UserName ?? u.Name ?? "") })).filter((u) => u.userId);
    },
    /** 把实例绑定到一个云桌面用户（绑定后 FetchMsg 才拿得到启动链接）。 */
    async bind(externalId: string, userId?: string) {
      const who = userId || config.userId;
      if (!who) return { bound: false as const, reason: "no-user" };
      // 实测：不传 InstanceRegion 会报 FailedOperation「出错了，请稍候重试」
      const res = await call("BindInstances", { UserIds: [who], InstanceIds: [externalId], InstanceType: config.instanceType, InstanceRegion: config.region });
      const list = (res.BindInfoList ?? []) as Array<Record<string, unknown>>;
      const status = String(list[0]?.BindStatus ?? "");
      return { bound: status === "BOUND" || status === "SUCCESS" || status === "", userId: who, status };
    },
    /** 取登录信息：FetchUrl 是桌面启动链接，LoginMsg 是账号信息（可能为空）。 */
    async loginInfo(externalId: string) {
      // 未绑定 CVD 用户时腾讯云会拒绝（FailedOperation.InvalidInstanceBoundUser），
      // 这时不报错，只标记 needsBind，让页面给出"客户端登录"指引。
      let fetchMsg: Record<string, unknown> = {};
      try {
        fetchMsg = await call("DescribeInstanceFetchMsg", { InstanceId: externalId, Force: false });
      } catch (error) {
        const text = error instanceof Error ? error.message : String(error);
        if (/InvalidInstanceBoundUser/i.test(text)) return { connectUrl: "", login: "", meta: { needsBind: true } };
        throw error;
      }
      let login = "";
      try {
        const msg = await call("DescribeInstanceLoginMsg", { InstanceId: externalId, Force: false });
        login = String((msg as { LoginMsg?: string }).LoginMsg ?? "");
      } catch { /* 没有账号信息也不影响连接 */ }
      const fetchUrl = String((fetchMsg as { FetchUrl?: string }).FetchUrl ?? "");
      const ticket = String((fetchMsg as { FetchTicket?: string }).FetchTicket ?? "");
      return {
        // Citrix 启动链接：前端把它和 ticket 一起交给 Citrix Workspace
        connectUrl: fetchUrl,
        login,
        meta: { protocol: (fetchMsg as { ProtocolVersion?: string }).ProtocolVersion ?? "", ticket, ica: login.slice(0, 400) },
      };
    },
    async destroy(externalId: string) {
      await call(config.actions.destroy!, { InstanceIds: [externalId] });
      return { status: "released" as const };
    },
  };
}
