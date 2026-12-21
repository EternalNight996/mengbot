// The market's item icons, fetched from the market once and kept under this computer's data folder. Serving them from
// here means the app never hotlinks the market (its images may refuse another origin), and a second start, or a second
// card, costs no request at all.
import { createHash } from "node:crypto";
import { siteUrl } from "../runtime/site-domain.ts";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { PASS, type RouteHandler } from "./table.ts";
import { MARKET_AVATARS } from "../market/market-avatars.ts";

const MARKET_ORIGIN = siteUrl("market");
const ID_SHAPE = /^@?[A-Za-z0-9][A-Za-z0-9._-]*(?:\/@?[A-Za-z0-9][A-Za-z0-9._-]*)*$/;
const MAX_BYTES = 1_500_000;
const FETCH_TIMEOUT_MS = 6_000;
/** A market item with no icon is asked about once a session: the answer is not worth a request per card. */
const MISS_TTL_MS = 10 * 60_000;

export interface MarketIconDeps {
  dataDir: string;
  fetcher?: typeof fetch;
  now?: () => number;
}

type IconKind = "apps" | "mcp" | "workflows" | "teams" | "staff";

function candidates(kind: IconKind, id: string): string[] {
  if (kind === "apps") {
    const slug = encodeURIComponent(id);
    return [`${MARKET_ORIGIN}/assets/icons/${slug}.ico`, `${MARKET_ORIGIN}/assets/icons/${slug}.png`];
  }
  if (kind === "mcp") return [`${MARKET_ORIGIN}/assets/icons/mcp/${id.replace(/[@/]/g, "_")}.png`];
  const avatar = MARKET_AVATARS[`${kind}:${id}`];
  return avatar ? [`${MARKET_ORIGIN}${avatar}`] : [];
}

/**
 * The avatar the market's v1 API names for a template this build's MARKET_AVATARS does not know yet (for example
 * staff templates published through the admin console after the app shipped). MARKET_AVATARS is generated from the
 * curated data at build time, so an item added later falls back to the live catalog: `avatar` is an absolute URL
 * (or a same-origin /assets/avatars/ path). Anything else is ignored, exactly like a missing icon.
 */
async function liveAvatar(fetcher: typeof fetch, kind: IconKind, id: string): Promise<string[]> {
  try {
    const response = await fetcher(`${MARKET_ORIGIN}/api/v1/market/items/${kind}/${encodeURIComponent(id)}`, {
      redirect: "follow",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { accept: "application/json", "user-agent": "MengBotMarketIcons/1.0" },
    });
    if (!response.ok) return [];
    const body = (await response.json()) as { avatar?: unknown } | null;
    const avatar = typeof body?.avatar === "string" ? body.avatar.trim() : "";
    if (!avatar || avatar.startsWith("data:")) return [];
    if (avatar.startsWith("/assets/avatars/")) return [`${MARKET_ORIGIN}${avatar}`];
    if (avatar.startsWith("https://")) return [avatar];
    return [];
  } catch {
    return [];
  }
}

export function createMarketIconRoute({ dataDir, fetcher = fetch, now = Date.now }: MarketIconDeps): RouteHandler {
  const dir = join(dataDir, "market-icons");
  const misses = new Map<string, number>();
  return async ({ res, path, method, url, json }) => {
    if (path !== "/api/market/icon" || method !== "GET") return PASS;
    const kind = url.searchParams.get("kind") as IconKind | null;
    const id = url.searchParams.get("id") ?? "";
    if (!kind || !["apps", "mcp", "workflows", "teams", "staff"].includes(kind) || !id || id.length > 200 || !ID_SHAPE.test(id)) {
      return json(res, 400, { error: "kind and id do not name a market item" });
    }
    const key = createHash("sha256").update(`${kind}:${id}`).digest("hex");
    const cached = ["png", "ico", "svg", "webp"].map((ext) => ({ ext, file: join(dir, `${key}.${ext}`) })).find((entry) => existsSync(entry.file));
    const send = (body: Buffer, ext: string): void => {
      const type = ext === "svg" ? "image/svg+xml" : `image/${ext}`;
      res.writeHead(200, { "content-type": type, "cache-control": "public, max-age=604800, immutable" });
      res.end(body);
    };
    if (cached) return send(readFileSync(cached.file), cached.ext);

    const missedAt = misses.get(key);
    if (missedAt !== undefined && now() - missedAt < MISS_TTL_MS) return json(res, 404, { error: "no icon" });

    const targets = candidates(kind, id);
    // Not in the generated map: ask the market's v1 API which avatar the item carries (new staff / teams / workflows).
    if (targets.length === 0 && kind !== "apps" && kind !== "mcp") targets.push(...(await liveAvatar(fetcher, kind, id)));

    for (const target of targets) {
      try {
        const response = await fetcher(target, {
          redirect: "follow",
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
          headers: { accept: "image/*", "user-agent": "MengBotMarketIcons/1.0" },
        });
        if (!response.ok) continue;
        const type = (response.headers.get("content-type") ?? "").toLowerCase();
        const ext = type.includes("svg") ? "svg" : type.includes("webp") ? "webp" : type.includes("icon") || type.includes("ico") ? "ico" : "png";
        if (!type.startsWith("image/") && ext !== "ico") continue;
        const body = Buffer.from(await response.arrayBuffer());
        if (body.length === 0 || body.length > MAX_BYTES) continue;
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, `${key}.${ext}`), body);
        return send(body, ext);
      } catch {
        // Try the next candidate; a failure is the same as a missing icon here.
      }
    }
    misses.set(key, now());
    return json(res, 404, { error: "no icon" });
  };
}