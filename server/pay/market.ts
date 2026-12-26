// Read the market catalogs, keep the admin's publish choices, and optionally rebuild the static site.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { exec } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(exec);

export type MarketType = "skills" | "apps" | "mcp" | "teams" | "workflows" | "staff";

export interface MarketItem {
  id: string;
  title: string;
  summary: string;
  category: string;
  tags: string[];
  author?: string;
  /** Install/download metadata carried through to the storefront (installUrl, files…). */
  extra?: Record<string, unknown>;
}

export interface MarketOverride {
  hidden?: boolean;
  featured?: boolean;
  title?: string;
  summary?: string;
  tags?: string[];
  /** What the console calls this build (v1.2.3, 2026-11-08…); the client shows it and offers an update when it differs. */
  version?: string;
}

export interface MarketAd {
  id: string;
  placement: "rail" | "banner" | string;
  size?: string;
  title: string;
  body?: string;
  cta?: string;
  href: string;
  /** Optional illustration shown inside the ad slot (URL or site path). */
  image?: string;
  /** Hidden ads stay in the editor but are not published. */
  enabled?: boolean;
}

export interface MarketDownloads {
  note?: string;
  releasePage: string;
  official: string;
  platforms: Array<{ id: string; label: string; detail: string; file: string; mirror: string }>;
  mirrorBase: string;
}

export interface AddedItem {
  type: MarketType;
  id: string;
  title: string;
  summary: string;
  category: string;
  tags: string[];
  author?: string;
  published?: string;
  /** Install/download metadata published with the item. */
  extra?: Record<string, unknown>;
}

/** What the last storefront publish did: the console's changes only reach market.mengbot.com.cn through it. */
export interface MarketSiteSync {
  at: string;
  ok: boolean;
  reason: string;
  output: string;
  /** True when a rebuild command ran and the storefront now carries this publish state. */
  published: boolean;
  /** The snapshot file the build was handed, when one was written. */
  snapshot: string;
}

export interface MarketStore {
  added?: AddedItem[];
  items: Record<string, MarketOverride>;
  ads?: { note?: string; slots: MarketAd[] };
  downloads?: MarketDownloads;
  rail?: { stats: boolean; hot: boolean; ads: boolean };
  lastRebuild?: RebuildResult;
  history?: RebuildResult[];
  /** When the publish state last changed; a site older than this is out of date. */
  publishAt?: string;
  site?: MarketSiteSync;
}

import { fileMarketRows, mergedMarketRows } from "./market-catalog.ts";

export function isMarketType(value: string): value is MarketType {
  return value === "skills" || value === "apps" || value === "mcp" || value === "teams" || value === "workflows" || value === "staff";
}

export function loadMarketItems(dir: string, type: MarketType): MarketItem[] {
  const rows = mergedMarketRows(dir, type) ?? fileMarketRows(dir, type);
  return rows.map((row) => ({
    id: String(row.id ?? ""),
    title: String(row.title ?? row.name ?? row.id ?? ""),
    summary: String(row.summary ?? row.description ?? "").slice(0, 220),
    category: String(row.category ?? row.kind ?? ""),
    tags: Array.isArray(row.tags) ? row.tags.map(String) : [],
    author: String((row.author as { name?: string } | undefined)?.name ?? ""),
  })).filter((item) => item.id);
}

export function loadJson<T>(dir: string, name: string): T | null {
  const file = join(dir, name);
  if (!existsSync(file)) return null;
  try { return JSON.parse(readFileSync(file, "utf8")) as T; } catch { return null; }
}

export function loadOverrides(file: string): MarketStore {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as MarketStore;
  } catch {
    return { items: {} };
  }
}

export function saveOverrides(file: string, store: MarketStore): void {
  const temp = file + ".tmp";
  writeFileSync(temp, JSON.stringify(store, null, 2) + "\n", { mode: 0o600 });
  renameSync(temp, file);
}

export interface RebuildResult {
  ok: boolean;
  output: string;
  at: string;
}

/** The storefront to re-publish after a publish-state change (missing command = the site is published by hand). */
export const DEFAULT_SITE_SYNC_REASON = "publish-state";

/**
 * The publish state as the storefront build reads it. The build applies the same rules as the API, so a hidden
 * item leaves market.mengbot.com.cn and the client files in the same run the console saves it.
 */
export function overridesSnapshot(store: MarketStore, reason = ""): string {
  return JSON.stringify({
    format: "mengbot.market.overrides",
    version: 1,
    at: new Date().toISOString(),
    reason,
    items: store.items ?? {},
  }, null, 2) + "\n";
}

/** Write the snapshot atomically: a half-written file must never reach a concurrent build. */
export function writeOverridesSnapshot(file: string, store: MarketStore, reason = ""): { ok: boolean; file: string; error?: string } {
  if (!file) return { ok: false, file, error: "未配置发布状态快照路径" };
  try {
    mkdirSync(dirname(file), { recursive: true });
    const temp = file + ".tmp";
    writeFileSync(temp, overridesSnapshot(store, reason), { mode: 0o600 });
    renameSync(temp, file);
    return { ok: true, file };
  } catch (error) {
    return { ok: false, file, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Runs the storefront build. The command must be deployment-controlled (MARKET_REBUILD_CMD); never pass console,
 * database or other user-editable input — it goes through a shell with the pay container's environment in scope.
 */
export async function rebuildMarket(command: string, timeoutMs = 180_000, env: Record<string, string> = {}): Promise<RebuildResult> {
  const at = new Date().toISOString();
  if (!command) return { ok: false, output: "未配置 MARKET_REBUILD_CMD", at };
  try {
    const { stdout, stderr } = await run(command, { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, env: { ...process.env, ...env }, windowsHide: true });
    return { ok: true, output: (stdout + "\n" + stderr).trim().slice(-4000), at };
  } catch (error) {
    const e = error as { stdout?: string; stderr?: string; message?: string };
    return { ok: false, output: ((e.stdout ?? "") + "\n" + (e.stderr ?? "") + "\n" + (e.message ?? "")).trim().slice(-4000), at };
  }
}
