import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { defaultSiteSettings, loadSiteSettings, mergeSiteSettings, saveSiteSettings, SiteSettingsError, viewSiteSettings } from "./site.ts";

const dirs: string[] = [];
function tempFile(): string {
  const dir = mkdtempSync(join(tmpdir(), "mengbot-site-"));
  dirs.push(dir);
  return join(dir, "site.json");
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("官网设置", () => {
  it("没有文件时给默认值，不抛错", () => {
    const settings = loadSiteSettings(tempFile(), {});
    expect(settings.contacts.email).toContain("@");
    expect(settings.notice).toBe("");
  });

  it("只提交改动的字段时，其余沿用旧值", () => {
    const base = defaultSiteSettings({ PAY_SITE_PHONE: "400-000-0000" });
    const merged = mergeSiteSettings(base, { contacts: { wechat: "mengbot" } });
    expect(merged.contacts.wechat).toBe("mengbot");
    expect(merged.contacts.phone).toBe("400-000-0000");
    expect(merged.contacts.email).toBe(base.contacts.email);
  });

  it("邮箱写错直接拒绝，不存进去", () => {
    const base = defaultSiteSettings({});
    expect(() => mergeSiteSettings(base, { contacts: { email: "not-an-email" } })).toThrow(SiteSettingsError);
  });

  it("超长字段被截断；公告可以留空", () => {
    const base = defaultSiteSettings({});
    const merged = mergeSiteSettings(base, { notice: "公".repeat(400) });
    expect(merged.notice.length).toBe(280);
    expect(mergeSiteSettings(base, { notice: "" }).notice).toBe("");
  });

  it("保存后重新读回同一份", () => {
    const file = tempFile();
    const settings = mergeSiteSettings(defaultSiteSettings({}), { contacts: { qq: "10001" }, notice: "限时折扣" });
    saveSiteSettings(file, settings);
    const again = loadSiteSettings(file, {});
    expect(again.contacts.qq).toBe("10001");
    expect(again.notice).toBe("限时折扣");
  });

  it("给浏览器的视图只含联系信息与公告", () => {
    const view = viewSiteSettings(mergeSiteSettings(defaultSiteSettings({}), { notice: "公告" }));
    expect(Object.keys(view).sort()).toEqual(["contacts", "notice", "updatedAt"].sort());
    expect(Object.keys(view.contacts).sort()).toEqual(["address", "email", "hours", "phone", "qq", "wechat"]);
  });
});
