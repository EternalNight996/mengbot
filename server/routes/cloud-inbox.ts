// 站内弹窗（后台「通知用户」发的）：桌面端拿不到 pay 域的会话 Cookie，所以由本机中转一次——
// 用 Cloud 的访问令牌（MB_CLOUD_INBOX_GRANT）去问 pay，令牌只在本进程内存里用，不落盘、不回给页面。
import { PASS, type RouteHandler } from "./table.ts";
import { siteUrl } from "../runtime/site-domain.ts";

export interface CloudInboxRouteDeps {
  /** pay 服务地址，默认线上环境。 */
  baseUrl?: () => string;
  /** Cloud 访问令牌；没有就说明这台设备还没登录 Cloud，直接回空列表。 */
  grant?: () => string;
  fetch?: typeof fetch;
}

const TIMEOUT_MS = 8_000;

export function createCloudInboxRoutes(deps: CloudInboxRouteDeps = {}): RouteHandler {
  const fetchImpl = deps.fetch ?? fetch;
  const base = () => (deps.baseUrl?.() ?? process.env.MB_INBOX_URL ?? siteUrl("pay")).replace(/\/+$/, "");
  const grant = () => (deps.grant?.() ?? process.env.MB_CLOUD_INBOX_GRANT ?? "").trim();

  const call = async (path: string, init: RequestInit) => {
    const token = grant();
    if (!token) return { configured: false as const };
    try {
      const response = await fetchImpl(base() + path, {
        ...init,
        headers: {
          accept: "application/json",
          authorization: "Bearer " + token,
          ...(init.body ? { "content-type": "application/json" } : {}),
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.status === 401 || response.status === 403) return { configured: true as const, unauthorized: true as const };
      if (!response.ok) return { configured: true as const, failed: true as const };
      return { configured: true as const, body: (await response.json().catch(() => ({}))) as Record<string, unknown> };
    } catch {
      return { configured: true as const, failed: true as const };
    }
  };

  return async ({ res, path, method, json, readBody, req }) => {
    if (!(path === "/api/inbox" && method === "GET") && !(path === "/api/inbox/read" && method === "POST")) return PASS;
    if (path === "/api/inbox/read") {
      let body: { ids?: unknown };
      try {
        body = await readBody(req, 16 * 1024);
      } catch {
        return json(res, 400, { error: "请求格式不对" });
      }
      const ids = Array.isArray(body?.ids) ? (body.ids as unknown[]).map(String).slice(0, 100) : [];
      const outcome = await call("/api/auth/inbox/read", { method: "POST", body: JSON.stringify({ ids }) });
      if (!outcome.configured) return json(res, 200, { ok: true, updated: 0 });
      return json(res, 200, { ok: true, updated: Number((outcome as { body?: { updated?: number } }).body?.updated ?? 0) });
    }
    const outcome = await call("/api/auth/inbox", { method: "GET" });
    if (!outcome.configured) return json(res, 200, { items: [], configured: false });
    if ("unauthorized" in outcome) return json(res, 200, { items: [], configured: true, signedOut: true });
    if ("failed" in outcome) return json(res, 200, { items: [], configured: true, unreachable: true });
    const items = Array.isArray((outcome.body as { items?: unknown }).items) ? (outcome.body as { items: unknown[] }).items : [];
    res.setHeader("cache-control", "no-store");
    return json(res, 200, { items, configured: true });
  };
}
