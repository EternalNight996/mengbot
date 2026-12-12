import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  createLeadStore,
  countLeads,
  hashIp,
  LeadError,
  leadsToCsv,
  parseLeadInput,
  parseLeadPatch,
} from "./leads.ts";

const dirs: string[] = [];
function tempFile(): string {
  const dir = mkdtempSync(join(tmpdir(), "mengbot-leads-"));
  dirs.push(dir);
  return join(dir, "leads.json");
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("parseLeadInput", () => {
  it("联系方式必填，缺失时给中文原因", () => {
    expect(() => parseLeadInput({ name: "张三" })).toThrow(LeadError);
    try {
      parseLeadInput({ contact: "1" });
    } catch (error) {
      expect((error as LeadError).status).toBe(400);
      expect((error as LeadError).code).toBe("invalid_contact");
      expect((error as LeadError).message).toContain("联系方式");
    }
  });

  it("按内容推断联系方式类型", () => {
    expect(parseLeadInput({ contact: "person@example.com" }).contactType).toBe("email");
    expect(parseLeadInput({ contact: "13800138000" }).contactType).toBe("phone");
    expect(parseLeadInput({ contact: "12345678" }).contactType).toBe("qq");
    expect(parseLeadInput({ contact: "微信 same_name" }).contactType).toBe("other");
  });

  it("显式传入的类型优先，非法描述回落", () => {
    expect(parseLeadInput({ contact: "13800138000", contactType: "wechat" }).contactType).toBe("wechat");
    expect(parseLeadInput({ contact: "13800138000", contactType: "carrier-pigeon" }).contactType).toBe("phone");
  });

  it("意向只认白名单，越长越截断", () => {
    expect(parseLeadInput({ contact: "13800138000", interest: "enterprise" }).interest).toBe("enterprise");
    expect(parseLeadInput({ contact: "13800138000", interest: "买买买" }).interest).toBe("personal");
    const lead = parseLeadInput({ contact: "13800138000", name: "名".repeat(60), message: "字".repeat(3000) });
    expect(lead.name.length).toBe(40);
    expect(lead.message.length).toBe(2000);
  });

  it("带登录账号时把 user_id / email 绑上，来源取 utm.source", () => {
    const lead = parseLeadInput(
      { contact: "13800138000", utm: { source: "baidu", medium: "cpc" } },
      { userId: "usr_1", userEmail: "a@b.com" },
    );
    expect(lead.userId).toBe("usr_1");
    expect(lead.userEmail).toBe("a@b.com");
    expect(lead.source).toBe("baidu");
    expect(lead.utm).toEqual({ source: "baidu", medium: "cpc" });
    expect(lead.status).toBe("new");
  });

  it("IP 只留摘要，不落明文", () => {
    const lead = parseLeadInput({ contact: "13800138000" }, { ip: "203.0.113.9" });
    expect(lead.ipHash).toHaveLength(16);
    expect(lead.ipHash).toBe(hashIp("203.0.113.9"));
    expect(JSON.stringify(lead)).not.toContain("203.0.113.9");
  });
});

describe("parseLeadPatch", () => {
  it("只接受状态 / 备注 / 跟进人", () => {
    expect(parseLeadPatch({ status: "contacted", note: "已加微信", owner: "客服A" })).toEqual({
      status: "contacted",
      note: "已加微信",
      owner: "客服A",
    });
  });

  it("未知状态与非对象请求被拒", () => {
    expect(() => parseLeadPatch({ status: "done" })).toThrow(LeadError);
    expect(() => parseLeadPatch(null)).toThrow(LeadError);
  });

  it("空改动直接拒绝，避免写一次没有意义的审计", () => {
    expect(() => parseLeadPatch({})).toThrow(LeadError);
  });
});

describe("文件版线索库", () => {
  it("写入后能按新到旧列出、按状态与关键词过滤", async () => {
    const file = tempFile();
    const store = createLeadStore({ file });
    await store.add({ ...parseLeadInput({ contact: "a@b.com", name: "甲", interest: "enterprise" }), createdAt: "2026-11-14T00:00:00.000Z", updatedAt: "2026-11-14T00:00:00.000Z" });
    await store.add({ ...parseLeadInput({ contact: "13800138000", name: "乙", message: "想了解私有部署" }), createdAt: "2026-11-15T00:00:00.000Z", updatedAt: "2026-11-15T00:00:00.000Z" });

    const all = await store.list({});
    expect(all.total).toBe(2);
    expect(all.items[0]!.name).toBe("乙");
    expect(all.counts.all).toBe(2);
    expect(all.counts.new).toBe(2);

    const enterprise = await store.list({ interest: "enterprise" });
    expect(enterprise.items.map((item) => item.name)).toEqual(["甲"]);

    const search = await store.list({ q: "私有部署" });
    expect(search.items.map((item) => item.name)).toEqual(["乙"]);

    const paged = await store.list({ pageSize: 1, page: 2 });
    expect(paged.total).toBe(2);
    expect(paged.items).toHaveLength(1);
    expect(paged.items[0]!.name).toBe("甲");
  });

  it("改状态与备注会写回文件，重开仍在", async () => {
    const file = tempFile();
    const store = createLeadStore({ file });
    const lead = await store.add(parseLeadInput({ contact: "13800138000" }));
    const updated = await store.update(lead.id, { status: "contacted", note: "已电话沟通", owner: "客服A" });
    expect(updated?.status).toBe("contacted");
    await store.flush();

    const reopened = createLeadStore({ file });
    const again = await reopened.get(lead.id);
    expect(again?.note).toBe("已电话沟通");
    expect(again?.owner).toBe("客服A");
    expect((await reopened.list({})).counts.contacted).toBe(1);
  });

  it("删除后不再出现；改不存在的线索返回 null", async () => {
    const file = tempFile();
    const store = createLeadStore({ file });
    const lead = await store.add(parseLeadInput({ contact: "13800138000" }));
    expect(await store.remove(lead.id)).toBe(true);
    expect(await store.get(lead.id)).toBeNull();
    expect(await store.update("ld_missing", { status: "won" })).toBeNull();
  });

  it("文件里存的是可读的 JSON，不是黑盒", async () => {
    const file = tempFile();
    const store = createLeadStore({ file });
    await store.add(parseLeadInput({ contact: "13800138000", name: "张三" }));
    await store.flush();
    const parsed = JSON.parse(readFileSync(file, "utf8")) as { leads: Array<{ name: string }> };
    expect(parsed.leads[0]!.name).toBe("张三");
  });
});

describe("countLeads / leadsToCsv", () => {
  it("统计包含 all 且分状态计数", () => {
    const base = parseLeadInput({ contact: "13800138000" });
    const counts = countLeads([
      { ...base, status: "new" },
      { ...base, status: "won" },
      { ...base, status: "won" },
    ]);
    expect(counts).toMatchObject({ new: 1, won: 2, contacted: 0, closed: 0, all: 3 });
  });

  it("CSV 带 BOM、状态写中文、引号转义", () => {
    const lead = { ...parseLeadInput({ contact: "13800138000", name: '张"三', message: "第一行\n第二行" }), status: "contacted" as const };
    const csv = leadsToCsv([lead]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain("已联系");
    expect(csv).toContain('"张""三"');
    expect(csv.startsWith("\ufeff\"创建时间\"")).toBe(true);
  });
});
