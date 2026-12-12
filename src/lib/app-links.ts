import { siteUrl } from "./site-domain";
export const APP_NAME = "MengBot";
const PLATFORM_NAMES: Record<string, string> = {
  darwin: "macOS",
  win32: "Windows",
  linux: "Linux",
};

export const APP_AUTHOR = "梦游";
export const APP_COMPANY = "惠州市梦游科技有限公司";
export const APP_CONTACT_EMAIL = "mengbot996@163.com";
/** No public repository: support and feedback go to the company mailbox. */
export const SUPPORT_EMAIL_URL = `mailto:${APP_CONTACT_EMAIL}`;
export const APP_REPOSITORY = "";
/** The docs site on the domain in use (Settings → Experimental features switches it). */
export function docsUrl(): string {
  return siteUrl("docs");
}
/** The docs site on the domain in use. */
export const DOCS_URL = siteUrl("docs");
/** Help opens the docs site; the mailbox remains the fallback when no site is published. */
export const HELP_CENTER_URL = DOCS_URL || SUPPORT_EMAIL_URL;
export const APPROVAL_LEVELS_URL = "";
export const PASSKEY_HELP_URL = "";
/** The mailbox's own web page: what a computer with no mail app set up can still use to write the draft. */
export const WEBMAIL_URL = "https://mail.163.com";

export const FEEDBACK_SUBJECT = "MengBot 反馈";
/** Feedback opens a mail draft with the build the person is on, so a reply needs no back-and-forth. */
export const FEEDBACK_URL = feedbackDraft();

export function feedbackBody(): string {
  const platform = typeof window !== "undefined" ? platformLabel(window.ogb?.platform) : null;
  return ["", "", "---", `版本：${appVersion()}`, ...(platform ? [`平台：${platform}`] : [])].join("\n");
}

export function feedbackDraft(subject = FEEDBACK_SUBJECT, body = feedbackBody()): string {
  return `mailto:${APP_CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** The draft as plain text: what the person pastes into their mailbox when this computer has no mail app that composes
 * a draft (Windows hands a mailto: link to whichever browser owns the association). */
export function feedbackDraftText(subject = FEEDBACK_SUBJECT, body = feedbackBody()): string {
  return [`收件人：${APP_CONTACT_EMAIL}`, `主题：${subject}`, "", body].join("\n");
}

export function withSource(url: string, source: string): string {
  const target = new URL(url);
  target.searchParams.set("src", source);
  return target.href;
}
export const LICENSE_URL = "";
export const IOS_APP_STORE_URL = "";
export const ANDROID_APK_URL = "";
/**
 * Whether the menu can offer "Get the phone app". The sheet it opens lists only configured links, so with neither a
 * store page nor an APK the row would open an empty sheet and still advertise an app we no longer ship.
 */
export const PHONE_APP_LINKS_AVAILABLE = Boolean(IOS_APP_STORE_URL || ANDROID_APK_URL);

export function appVersion(): string {
  return typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev";
}

export function platformLabel(platform?: string): string | null {
  return (platform && PLATFORM_NAMES[platform]) ?? null;
}

export async function openExternalLink(url: string): Promise<void> {
  if (window.ogb?.openExternal) {
    await window.ogb.openExternal(url);
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

/**
 * Asks the app to hand a mail draft to the person's mail app. Rejects when the app could not open it at all (no mail
 * app set up, or the system refused), so a caller can offer the clipboard and webmail fallback instead of a blank page.
 * A browser hands a mailto: link to its own mail app; the desktop app's window may not navigate to one, so main opens it.
 */
export async function openEmailDraft(url: string): Promise<void> {
  if (window.ogb) return openExternalLink(url);
  window.location.href = url;
}
