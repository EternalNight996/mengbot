// 官网自己的配置：客服联系方式、顶部公告。
// 和 settings.ts 一样是「代码给默认值、管理台改的那份写文件」——但这里没有密钥，可以原样交给浏览器。
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export interface SiteContacts {
  email: string;
  phone: string;
  wechat: string;
  qq: string;
  hours: string;
  address: string;
}

export interface SiteSettings {
  contacts: SiteContacts;
  /** 官网顶部公告；空字符串表示不显示。 */
  notice: string;
  updatedAt?: string;
}

const LIMITS = { email: 120, phone: 40, wechat: 60, qq: 20, hours: 120, address: 160, notice: 280 };

export function defaultSiteSettings(env: Record<string, string | undefined> = process.env): SiteSettings {
  return {
    contacts: {
      email: env.PAY_SITE_EMAIL ?? "mengbot996@163.com",
      phone: env.PAY_SITE_PHONE ?? "",
      wechat: env.PAY_SITE_WECHAT ?? "",
      qq: env.PAY_SITE_QQ ?? "",
      hours: env.PAY_SITE_HOURS ?? "工作日 10:00–19:00（北京时间）",
      address: env.PAY_SITE_ADDRESS ?? "",
    },
    notice: env.PAY_SITE_NOTICE ?? "",
  };
}

function text(value: unknown, limit: number): string {
  return typeof value === "string" ? value.trim().slice(0, limit) : "";
}

export function loadSiteSettings(file: string, env: Record<string, string | undefined> = process.env): SiteSettings {
  const base = defaultSiteSettings(env);
  if (!existsSync(file)) return base;
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as Partial<SiteSettings>;
    return mergeSiteSettings(base, parsed);
  } catch {
    return base;
  }
}

/** 只接受认识的字段，长度截断；缺的沿用旧值，管理台可以只提交改动的那部分。 */
export function mergeSiteSettings(current: SiteSettings, patch: unknown): SiteSettings {
  const body = (patch && typeof patch === "object" ? patch : {}) as Record<string, unknown>;
  const contactsIn = (body.contacts && typeof body.contacts === "object" ? body.contacts : {}) as Record<string, unknown>;
  const contacts: SiteContacts = {
    email: contactsIn.email === undefined ? current.contacts.email : text(contactsIn.email, LIMITS.email),
    phone: contactsIn.phone === undefined ? current.contacts.phone : text(contactsIn.phone, LIMITS.phone),
    wechat: contactsIn.wechat === undefined ? current.contacts.wechat : text(contactsIn.wechat, LIMITS.wechat),
    qq: contactsIn.qq === undefined ? current.contacts.qq : text(contactsIn.qq, LIMITS.qq),
    hours: contactsIn.hours === undefined ? current.contacts.hours : text(contactsIn.hours, LIMITS.hours),
    address: contactsIn.address === undefined ? current.contacts.address : text(contactsIn.address, LIMITS.address),
  };
  if (contacts.email && !contacts.email.includes("@")) {
    // 客服邮箱写错了，官网上的「写信给我们」会静默失效——这里直接拒绝，别存进去。
    throw new SiteSettingsError("invalid_email", "客服邮箱格式不对");
  }
  return {
    contacts,
    notice: body.notice === undefined ? current.notice : text(body.notice, LIMITS.notice),
    updatedAt: new Date().toISOString(),
  };
}

export class SiteSettingsError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "SiteSettingsError";
    this.code = code;
  }
}

export function saveSiteSettings(file: string, settings: SiteSettings): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = join(dirname(file), "." + "site.json.tmp");
  writeFileSync(tmp, JSON.stringify(settings, null, 2), "utf8");
  renameSync(tmp, file);
}

/** 官网读的那份：联系方式 + 公告，没有内部字段，也没有任何密钥。 */
export function viewSiteSettings(settings: SiteSettings): SiteSettings {
  return {
    contacts: { ...settings.contacts },
    notice: settings.notice,
    ...(settings.updatedAt ? { updatedAt: settings.updatedAt } : {}),
  };
}
