// The market's database copy: every published item and every client-pullable file, kept in step with the
// JSON + files the site build produced. The API prefers this copy so the database and the static storage tell
// the same story, and a fresh deploy cannot leave one of them behind.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import type pg from "pg";

import { loadKv, saveKv } from "./db.ts";
import { loadMarketItems, type MarketItem, type MarketType } from "./market.ts";
import { MARKET_TYPES, readMarketRows } from "./market-api.ts";

const STORAGE_KEY = "market_storage";

export const MARKET_FILE_PATH = /^(catalog\.json|data\/apps\.json|packages\/[a-z0-9-]+\.md|packages\/zh\/[a-z0-9-]+\.md|teams\/[a-z0-9-]+\/(?:team\.mengteam\.json|README\.md|skills\/[a-z0-9-]+\/SKILL\.md))$/;

/** A request path under /files the API may serve: the client-pullable library files only. */
export function marketFilePath(value: string): string | null {
  const path = value.replace(/^\/+/, "");
  return MARKET_FILE_PATH.test(path) ? path : null;
}

export function marketFileContentType(path: string): string {
  if (path.endsWith(".json")) return "application/json; charset=utf-8";
  if (path.endsWith(".md")) return "text/markdown; charset=utf-8";
  return "application/octet-stream";
}

export async function ensureMarketStorageSchema(pool: pg.Pool): Promise<void> {
  await pool.query("create table if not exists market_resources (kind text not null, id text not null, title text not null default '', summary text not null default '', category text not null default '', tags jsonb not null default '[]', author text not null default '', position integer not null default 0, updated_at timestamptz not null default now(), payload jsonb not null, primary key (kind, id))");
  await pool.query("create table if not exists market_files (path text primary key, bytes integer not null, sha256 text not null, updated_at timestamptz not null default now())");
}

interface WalkedFile { path: string; bytes: number; mtimeMs: number }

function walk(root: string, base = root): WalkedFile[] {
  const out: WalkedFile[] = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const full = join(root, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, base));
    else if (entry.isFile()) {
      const stat = statSync(full);
      out.push({ path: relative(base, full).split(sep).join("/"), bytes: stat.size, mtimeMs: stat.mtimeMs });
    }
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

/** Changes with the JSON catalogs or the files tree; a deploy that touches neither skips the database work. */
export function marketStorageFingerprint(marketDir: string): string {
  const hash = createHash("sha256");
  for (const name of readdirSync(marketDir).filter((entry) => entry.endsWith(".json")).sort()) {
    const stat = statSync(join(marketDir, name));
    hash.update(`json:${name}:${stat.size}:${stat.mtimeMs}\n`);
  }
  const filesDir = join(marketDir, "files");
  if (existsSync(filesDir)) {
    for (const file of walk(filesDir)) hash.update(`file:${file.path}:${file.bytes}:${file.mtimeMs}\n`);
  }
  return hash.digest("hex");
}

async function syncResources(pool: pg.Pool, marketDir: string): Promise<number> {
  const client = await pool.connect();
  let total = 0;
  try {
    await client.query("begin");
    for (const type of MARKET_TYPES) {
      const rows = readMarketRows(marketDir, type);
      const items = new Map(loadMarketItems(marketDir, type).map((item) => [item.id, item]));
      const ids = rows.map((row) => String(row.id ?? "")).filter(Boolean);
      if (ids.length) {
        await client.query("delete from market_resources where kind = $1 and not (id = any($2::text[]))", [type, ids]);
      } else {
        await client.query("delete from market_resources where kind = $1", [type]);
      }
      for (const [position, row] of rows.entries()) {
        const id = String(row.id ?? "");
        if (!id) continue;
        const item = items.get(id);
        await client.query(
          "insert into market_resources (kind, id, title, summary, category, tags, author, position, payload, updated_at) values ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9::jsonb, now()) on conflict (kind, id) do update set title = excluded.title, summary = excluded.summary, category = excluded.category, tags = excluded.tags, author = excluded.author, position = excluded.position, payload = excluded.payload, updated_at = now()",
          [type, id, item?.title ?? "", item?.summary ?? "", item?.category ?? "", JSON.stringify(item?.tags ?? []), item?.author ?? "", position, JSON.stringify(row)],
        );
        total += 1;
      }
    }
    await client.query("commit");
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  return total;
}

async function syncFiles(pool: pg.Pool, filesDir: string): Promise<{ count: number; bytes: number }> {
  if (!existsSync(filesDir)) return { count: 0, bytes: 0 };
  const files = walk(filesDir);
  const client = await pool.connect();
  let bytes = 0;
  try {
    await client.query("begin");
    await client.query("delete from market_files");
    for (const file of files) {
      const sha256 = createHash("sha256").update(readFileSync(join(filesDir, file.path))).digest("hex");
      await client.query("insert into market_files (path, bytes, sha256, updated_at) values ($1,$2,$3, now())", [file.path, file.bytes, sha256]);
      bytes += file.bytes;
    }
    await client.query("commit");
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  return { count: files.length, bytes };
}

export interface MarketStorageState {
  fingerprint: string;
  syncedAt: string | null;
  resources: Record<string, number>;
  files: { count: number; bytes: number };
}

/** Mirror the build's items and files into Postgres; returns null when the fingerprint is unchanged. */
export async function syncMarketStorage(pool: pg.Pool, marketDir: string): Promise<MarketStorageState | null> {
  const fingerprint = marketStorageFingerprint(marketDir);
  const saved = await loadKv<{ fingerprint?: string; syncedAt?: string }>(pool, STORAGE_KEY).catch(() => null);
  if (saved?.fingerprint === fingerprint) return null;
  const total = await syncResources(pool, marketDir);
  const files = await syncFiles(pool, join(marketDir, "files"));
  const syncedAt = new Date().toISOString();
  await saveKv(pool, STORAGE_KEY, { fingerprint, syncedAt, resources: total });
  return { fingerprint, syncedAt, resources: {}, files };
}

export async function marketStorageState(pool: pg.Pool): Promise<MarketStorageState> {
  const resources = await pool.query("select kind, count(*)::int as n from market_resources group by kind");
  const files = await pool.query("select count(*)::int as n, coalesce(sum(bytes), 0)::bigint as bytes from market_files");
  const saved = await loadKv<{ fingerprint?: string; syncedAt?: string }>(pool, STORAGE_KEY).catch(() => null);
  const counts: Record<string, number> = {};
  for (const row of resources.rows as Array<{ kind: string; n: number }>) counts[row.kind] = Number(row.n);
  return {
    fingerprint: saved?.fingerprint ?? "",
    syncedAt: saved?.syncedAt ?? null,
    resources: counts,
    files: { count: Number(files.rows[0]?.n ?? 0), bytes: Number(files.rows[0]?.bytes ?? 0) },
  };
}

export async function dbMarketItems(pool: pg.Pool, type: MarketType): Promise<MarketItem[] | null> {
  const result = await pool.query("select id, title, summary, category, tags, author from market_resources where kind = $1 order by position, id", [type]);
  if (!result.rowCount) return null;
  return (result.rows as Array<{ id: string; title: string; summary: string; category: string; tags: unknown; author: string }>).map((row) => ({
    id: row.id,
    title: row.title,
    summary: row.summary,
    category: row.category,
    tags: Array.isArray(row.tags) ? row.tags.map(String) : [],
    author: row.author,
  }));
}

export async function dbMarketRows(pool: pg.Pool, type: MarketType): Promise<Array<Record<string, unknown>> | null> {
  const result = await pool.query("select payload from market_resources where kind = $1 order by position, id", [type]);
  if (!result.rowCount) return null;
  return (result.rows as Array<{ payload: Record<string, unknown> }>).map((row) => row.payload);
}
