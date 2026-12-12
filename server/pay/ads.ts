// 三个地方的右下角弹窗广告：商城、开箱商城、官网。和官网设置一样是「代码给默认值、管理台改的那份写文件」，
// 没有密钥，可以原样交给浏览器读。前台只认这一份配置，所以「开启/关闭」在服务端就生效，不依赖前端缓存。
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** 广告出现的三个位置，与后台的「广告配置」一一对应。 */
export type AdSurface = "market" | "mall" | "site";

export const AD_SURFACES: readonly AdSurface[] = ["market", "mall", "site"];

export const AD_SURFACE_LABELS: Record<AdSurface, string> = {
  market: "商城",
  mall: "开箱商城",
  site: "官方网",
};

/** 右下角弹窗：一条标题、一段正文、可选图片与按钮，可关闭，延时出现。 */
export interface CornerAd {
  enabled: boolean;
  title: string;
  body: string;
  imageUrl: string;
  linkUrl: string;
  buttonLabel: string;
  /** 进页面后多少秒弹出；0 表示立刻。 */
  delaySeconds: number;
}

export interface AdSettings {
  market: CornerAd;
  mall: CornerAd;
  site: CornerAd;
  updatedAt?: string;
}

const LIMITS = { title: 60, body: 280, imageUrl: 600, linkUrl: 600, buttonLabel: 24 };

export class AdSettingsError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "AdSettingsError";
    this.code = code;
  }
}

function text(value: unknown, limit: number): string {
  return typeof value === "string" ? value.trim().slice(0, limit) : "";
}

function emptyAd(): CornerAd {
  return { enabled: false, title: "", body: "", imageUrl: "", linkUrl: "", buttonLabel: "", delaySeconds: 3 };
}

export function defaultAdSettings(): AdSettings {
  return { market: emptyAd(), mall: emptyAd(), site: emptyAd() };
}

function isHttpUrl(value: string): boolean {
  if (!value) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function mergeAd(current: CornerAd, patch: unknown): CornerAd {
  const body = (patch && typeof patch === "object" ? patch : {}) as Record<string, unknown>;
  const next: CornerAd = {
    enabled: body.enabled === undefined ? current.enabled : body.enabled === true,
    title: body.title === undefined ? current.title : text(body.title, LIMITS.title),
    body: body.body === undefined ? current.body : text(body.body, LIMITS.body),
    imageUrl: body.imageUrl === undefined ? current.imageUrl : text(body.imageUrl, LIMITS.imageUrl),
    linkUrl: body.linkUrl === undefined ? current.linkUrl : text(body.linkUrl, LIMITS.linkUrl),
    buttonLabel: body.buttonLabel === undefined ? current.buttonLabel : text(body.buttonLabel, LIMITS.buttonLabel),
    delaySeconds: body.delaySeconds === undefined ? current.delaySeconds : clampDelay(body.delaySeconds),
  };
  // 广告是公开页面上的链接与外链图片：只收 http/https，别的（javascript:、data:）一律不存。
  if (!isHttpUrl(next.imageUrl)) throw new AdSettingsError("invalid_image", "图片地址必须以 http:// 或 https:// 开头");
  if (!isHttpUrl(next.linkUrl)) throw new AdSettingsError("invalid_link", "跳转地址必须以 http:// 或 https:// 开头");
  if (next.enabled && !next.title.trim() && !next.body.trim()) {
    throw new AdSettingsError("empty_ad", "开启广告时至少要填标题或正文");
  }
  return next;
}

function clampDelay(value: unknown): number {
  const seconds = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : 3;
  return Math.min(60, Math.max(0, seconds));
}

/** 只接受认识的字段，缺的沿用旧值；管理台可以只提交改动的那一块。 */
export function mergeAdSettings(current: AdSettings, patch: unknown): AdSettings {
  const body = (patch && typeof patch === "object" ? patch : {}) as Record<string, unknown>;
  const next: AdSettings = { ...current };
  for (const surface of AD_SURFACES) {
    if (body[surface] !== undefined) next[surface] = mergeAd(current[surface], body[surface]);
  }
  next.updatedAt = new Date().toISOString();
  return next;
}

export function loadAdSettings(file: string): AdSettings {
  const base = defaultAdSettings();
  if (!existsSync(file)) return base;
  try {
    return mergeAdSettings(base, JSON.parse(readFileSync(file, "utf8")));
  } catch {
    return base;
  }
}

export function saveAdSettings(file: string, settings: AdSettings): void {
  mkdirSync(dirname(file), { recursive: true });
  const temp = file + ".tmp";
  writeFileSync(temp, JSON.stringify(settings, null, 2), { mode: 0o600 });
  renameSync(temp, file);
}

/** 交给浏览器的形状：所有字段都可公开，没有密钥。 */
export function viewAdSettings(settings: AdSettings): AdSettings & { surfaces: Array<{ id: AdSurface; label: string }> } {
  return { ...settings, surfaces: AD_SURFACES.map((id) => ({ id, label: AD_SURFACE_LABELS[id] })) };
}
