// 管理台收件箱：待确认的订单、待审的商城投稿、新的官网线索，都落到这里，点一下就跳到对应页面。
// 存储与线索一致：有库进 admin_inbox 表，没库落文件——两种都只做「存取 + 已读」，推送逻辑在 server.ts 里。
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { randomBytes } from "node:crypto";
import type pg from "pg";

/** 收件箱里一条消息属于哪一类：决定图标、跳转页与筛选。 */
export const INBOX_KINDS = ["order", "review", "lead", "system"] as const;
export type InboxKind = (typeof INBOX_KINDS)[number];

/** 点开这条消息要去哪儿：页面 + 该页要聚焦的对象（可选）。 */
export interface InboxTarget {
  /** 管理台的页面 id：orders / market / site / users / subscriptions … */
  page: string;
  /** 页面内的定位，例如订单号、投稿 id、线索 id。 */
  focus?: string;
  /** 市场页里的子标签：items / promptmall / downloads。 */
  tab?: string;
}

export interface InboxItem {
  id: string;
  kind: InboxKind;
  /** 一句话：发生了什么（订单号、线索名、投稿标题）。 */
  title: string;
  /** 一句类型提示：多少钱、什么渠道、哪种意向。**不是**原始内容。 */
  body: string;
  target: InboxTarget;
  createdAt: string;
  readAt: string | null;
}

export interface InboxDraft {
  kind: InboxKind;
  title: string;
  body?: string;
  target: InboxTarget;
  at?: string;
}

/** 收件箱只放「一句话标题 + 一句类型提示」：整条数据不进来，点开去看原处（或详情面板）。 */
const LIMITS = { title: 80, body: 80, focus: 80, page: 24, tab: 24 };

const text = (value: unknown, limit: number): string => typeof value === "string" ? value.trim().slice(0, limit) : "";

function normalizeTarget(raw: unknown): InboxTarget {
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const page = text(body.page, LIMITS.page) || "orders";
  const focus = text(body.focus, LIMITS.focus);
  const tab = text(body.tab, LIMITS.tab);
  return { page, ...(focus ? { focus } : {}), ...(tab ? { tab } : {}) };
}

export function inboxId(): string {
  return "in_" + randomBytes(8).toString("hex");
}

/** 只保留认识的字段并截断，别让推送方往收件箱里塞任意结构。 */
export function normalizeInboxDraft(raw: unknown, now = new Date().toISOString()): InboxDraft {
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const kind = (INBOX_KINDS as readonly string[]).includes(String(body.kind)) ? String(body.kind) as InboxKind : "system";
  const title = text(body.title, LIMITS.title);
  if (!title) throw new Error("收件箱消息必须有标题");
  return {
    kind,
    title,
    body: text(body.body, LIMITS.body),
    target: normalizeTarget(body.target),
    at: typeof body.at === "string" && body.at ? body.at : now,
  };
}

/** 收件箱本身的最大长度：留最近这些条，更早的由写库侧裁剪。 */
export const INBOX_MAX_ITEMS = 500;

export interface InboxStore {
  add(draft: InboxDraft): Promise<InboxItem>;
  list(options?: { limit?: number; unreadOnly?: boolean }): Promise<{ items: InboxItem[]; unread: number }>;
  markRead(ids: string[]): Promise<number>;
  markAllRead(): Promise<number>;
}

function toItem(draft: InboxDraft): InboxItem {
  return { id: inboxId(), kind: draft.kind, title: draft.title, body: draft.body ?? "", target: draft.target, createdAt: draft.at ?? new Date().toISOString(), readAt: null };
}

/** 没库时落到这个 JSON 文件；管理台单机也能用，行为与库一致。 */
export function createFileInboxStore(file: string): InboxStore {
  const load = (): InboxItem[] => {
    if (!existsSync(file)) return [];
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown;
      return Array.isArray(parsed) ? parsed.filter((item): item is InboxItem => Boolean(item && typeof item === "object" && typeof (item as InboxItem).id === "string")) : [];
    } catch {
      return [];
    }
  };
  const save = (items: InboxItem[]): void => {
    mkdirSync(dirname(file), { recursive: true });
    const temp = file + ".tmp";
    writeFileSync(temp, JSON.stringify(items.slice(-INBOX_MAX_ITEMS), null, 2), { mode: 0o600 });
    renameSync(temp, file);
  };
  return {
    async add(draft) {
      const item = toItem(draft);
      save([...load(), item]);
      return item;
    },
    async list(options = {}) {
      const items = load().slice().reverse();
      const unread = items.filter((item) => !item.readAt).length;
      const filtered = options.unreadOnly ? items.filter((item) => !item.readAt) : items;
      return { items: filtered.slice(0, Math.min(200, Math.max(1, options.limit ?? 30))), unread };
    },
    async markRead(ids) {
      const wanted = new Set(ids);
      const items = load();
      let changed = 0;
      const at = new Date().toISOString();
      for (const item of items) {
        if (wanted.has(item.id) && !item.readAt) { item.readAt = at; changed += 1; }
      }
      if (changed) save(items);
      return changed;
    },
    async markAllRead() {
      const items = load();
      const at = new Date().toISOString();
      let changed = 0;
      for (const item of items) if (!item.readAt) { item.readAt = at; changed += 1; }
      if (changed) save(items);
      return changed;
    },
  };
}

interface InboxRow {
  id: string;
  kind: string;
  title: string;
  body: string;
  target: InboxTarget | null;
  created_at: string | Date;
  read_at: string | Date | null;
}

const stamp = (value: string | Date): string => value instanceof Date ? value.toISOString() : String(value);

function rowToItem(row: InboxRow): InboxItem {
  return {
    id: row.id,
    kind: (INBOX_KINDS as readonly string[]).includes(row.kind) ? row.kind as InboxKind : "system",
    title: row.title,
    body: row.body,
    target: normalizeTarget(row.target),
    createdAt: stamp(row.created_at),
    readAt: row.read_at ? stamp(row.read_at) : null,
  };
}

/** 有库时的收件箱：一张小表，读写都在 SQL 里，超出上限的老消息随写入裁掉。 */
export function createPgInboxStore(pool: pg.Pool): InboxStore {
  let schema: Promise<void> | null = null;
  const ready = (): Promise<void> => {
    schema ??= (async () => {
      await pool.query("create table if not exists admin_inbox (id text primary key, kind text not null default 'system', title text not null, body text not null default '', target jsonb not null default '{}'::jsonb, created_at timestamptz not null default now(), read_at timestamptz)");
      await pool.query("create index if not exists admin_inbox_created_idx on admin_inbox (created_at desc)");
      await pool.query("create index if not exists admin_inbox_unread_idx on admin_inbox (read_at) where read_at is null");
    })();
    return schema;
  };
  return {
    async add(draft) {
      await ready();
      const item = toItem(draft);
      await pool.query(
        "insert into admin_inbox (id, kind, title, body, target, created_at) values ($1,$2,$3,$4,$5,$6)",
        [item.id, item.kind, item.title, item.body, JSON.stringify(item.target), item.createdAt],
      );
      return item;
    },
    async list(options = {}) {
      await ready();
      const limit = Math.min(200, Math.max(1, options.limit ?? 30));
      const where = options.unreadOnly ? " where read_at is null" : "";
      const rows = (await pool.query("select id, kind, title, body, target, created_at, read_at from admin_inbox" + where + " order by created_at desc limit $1", [limit])).rows as InboxRow[];
      const unread = Number(((await pool.query("select count(*) as n from admin_inbox where read_at is null")).rows[0] as { n?: string | number } | undefined)?.n ?? 0);
      return { items: rows.map(rowToItem), unread };
    },
    async markRead(ids) {
      await ready();
      if (!ids.length) return 0;
      const result = await pool.query("update admin_inbox set read_at = now() where id = any($1::text[]) and read_at is null", [ids]);
      return Number(result.rowCount ?? 0);
    },
    async markAllRead() {
      await ready();
      const result = await pool.query("update admin_inbox set read_at = now() where read_at is null");
      return Number(result.rowCount ?? 0);
    },
  };
}
