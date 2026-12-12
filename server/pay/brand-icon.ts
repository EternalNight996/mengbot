// The MengBot mark as one data URI, for the pages this API serves itself.
//
// Why inline: on cloud.mengbot.com.cn the edge used to forward only /account*, /api/auth/* and /cloud/desktop* to this
// API, so a plain <img src="/icon.png"> fell through to the Cloud web shell, which answers HTML for it (200 text/html)
// and the device-authorization page showed a broken image where its brand mark should be. The edge now forwards
// /icon.png too (deploy/edge/Caddyfile), and inlining keeps the mark working even if that routing changes again: one
// data URI per page, read by every mark on it, never by the network.
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** The one placeholder the pages carry; server.ts fills it once per response. */
export const BRAND_ICON_SLOT = "{{BRAND_ICON}}";

const here = import.meta.dirname;

/** icon.png next to these sources: the same file the /icon.png route serves. */
export function brandIconDataUrl(iconFile = join(here, "icon.png")): string {
  return "data:image/png;base64," + readFileSync(iconFile).toString("base64");
}

/** The page with every brand-icon slot filled in (one read per call site, not per request). */
export function withBrandIcon(html: string, dataUrl = brandIconDataUrl()): string {
  return html.includes(BRAND_ICON_SLOT) ? html.replaceAll(BRAND_ICON_SLOT, dataUrl) : html;
}
