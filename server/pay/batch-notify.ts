// 批量站内弹窗通知的纯逻辑层：分页取收件人（无限滚动下拉用）、去重、单次上限、失败重试一次。
//
// 这一层只算数据、只编排投递，不碰数据库也不碰 HTTP：
//   - 分页来源由调用方注入（server.ts 传 pg 查询，测试传内存数组）；
//   - 单条投递由 notify.ts 的 createPgInboxSink 实现；
//   - 路由与建表在 server.ts、组件在 admin.html（见 task-5 交接清单）。
// 放这里是为了「选择器」与「发送」共用同一份规则：上限、去重、游标格式只有一处。

/** 无限滚动一页的默认/最大条数，与后台其它分页接口同一套收敛规则。 */
export const RECIPIENT_PAGE_DEFAULT = 20;
export const RECIPIENT_PAGE_MAX = 100;
/** 一次「通知用户弹窗」最多发给多少人；超出部分截断并在返回里报数。 */
export const BATCH_RECIPIENT_LIMIT = 500;
export const NOTICE_TITLE_MAX = 80;
export const NOTICE_BODY_MAX = 2000;
export const NOTICE_SENDER_MAX = 120;
/** 失败只重试 1 次，间隔 300ms：写库抖动够用了，再长会让后台按钮等太久。 */
export const RETRY_DELAYS_MS: readonly number[] = [300];
const DEFAULT_CONCURRENCY = 8;

export interface InboxRecipient {
  id: string;
  email: string;
  name: string;
  disabled: boolean;
  createdAt: string;
}

/** 稳定游标：注册时间倒序 + id 兜底，保证同一毫秒注册的人不会在翻页时被跳过或重复。 */
export interface RecipientCursor {
  createdAt: string;
  id: string;
}

export interface RecipientPageQuery {
  search: string;
  cursor: RecipientCursor | null;
  /** 调用方不要自己 +1，loadRecipientPage 会多取一条用来判断是否还有下一页。 */
  limit: number;
}

/** 一页收件人的来源：server.ts 传 pg 查询，测试传内存数组。 */
export type RecipientSource = (query: RecipientPageQuery) => Promise<InboxRecipient[]>;

export interface RecipientPage {
  items: InboxRecipient[];
  /** 下一页游标；null 表示到底了，下拉不再请求。 */
  nextCursor: string | null;
  hasMore: boolean;
  limit: number;
}

export interface InboxNotice {
  title: string;
  body: string;
  sender: string;
}

export type NormalizedNotice = { ok: true; value: InboxNotice } | { ok: false; error: string };

export interface RecipientSelection {
  ids: string[];
  /** 因为超过单次上限被丢掉的去重后人数。 */
  truncated: number;
  /** 格式不合法、被判为非用户标识的原始值（回给后台提示，不发送）。 */
  invalid: string[];
}

export type InboxDeliver = (recipientId: string, notice: InboxNotice) => Promise<void>;

export interface RecipientOutcome {
  id: string;
  ok: boolean;
  attempts: number;
  error?: string;
}

export interface BatchNoticeReport {
  /** 去重后想去重通知的人数（截断前）。 */
  total: number;
  /** 实际尝试发送的人数（≤ 单次上限）。 */
  planned: number;
  sent: number;
  failed: number;
  truncated: number;
  invalid: string[];
  /** 与 planned 同序，前端逐行标红失败的人。 */
  results: RecipientOutcome[];
  failures: Array<{ id: string; error: string }>;
}

export type BatchNoticeResult =
  /** 请求合法、已投递；部分人失败看 failed / failures，不是 500。 */
  | { ok: true; report: BatchNoticeReport }
  /** 没有任何可发的内容（没选人、标题为空等）。 */
  | { ok: false; error: string; invalid?: string[] };

export interface BatchNoticeOptions {
  recipientIds: unknown;
  notice: { title?: unknown; body?: unknown; sender?: unknown };
  deliver: InboxDeliver;
  /** 单次上限，默认 BATCH_RECIPIENT_LIMIT。 */
  limit?: number;
  /** 失败重试次数，默认 1（即最多尝试 2 次）。 */
  retries?: number;
  retryDelaysMs?: readonly number[];
  sleep?: (ms: number) => Promise<void>;
  concurrency?: number;
  /** 失败日志，默认 console.warn，与 notifyClaim 同风格。 */
  log?: (line: string) => void;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : value === null || value === undefined ? "" : String(value);
}

/** 去掉控制字符（正文保留换行），再按上限截断。刻意不用正则：控制字符正则会被 lint 拦。 */
function stripControl(value: string, keepNewlines: boolean): string {
  let out = "";
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code === 0x0a && keepNewlines) {
      out += char;
      continue;
    }
    if (code < 0x20 || code === 0x7f) continue;
    out += char;
  }
  return out;
}

function clean(value: unknown, max: number, keepNewlines: boolean): string {
  return stripControl(text(value), keepNewlines).trim().slice(0, max);
}

export function normalizeSearch(value: unknown): string {
  return clean(value, 120, false);
}

/** 后台传 pageSize 一律收敛：非数字回默认、0 及负数抬到 1、超过 100 压回 100。 */
export function normalizeRecipientPageSize(value: unknown): number {
  const parsed = Math.floor(Number(value));
  if (!Number.isFinite(parsed) || parsed <= 0) return RECIPIENT_PAGE_DEFAULT;
  return Math.min(RECIPIENT_PAGE_MAX, parsed);
}

export function encodeRecipientCursor(recipient: Pick<InboxRecipient, "id" | "createdAt">): string {
  return Buffer.from(recipient.createdAt + "|" + recipient.id, "utf8").toString("base64url");
}

/** 坏游标一律当第一页，不让手改 URL 变成 500。 */
export function decodeRecipientCursor(raw: unknown): RecipientCursor | null {
  const value = text(raw).trim();
  if (!value) return null;
  let decoded = "";
  try {
    decoded = Buffer.from(value, "base64url").toString("utf8");
  } catch {
    return null;
  }
  const cut = decoded.lastIndexOf("|");
  if (cut <= 0 || cut === decoded.length - 1) return null;
  const createdAt = decoded.slice(0, cut);
  const id = decoded.slice(cut + 1);
  if (!createdAt || !id || Number.isNaN(Date.parse(createdAt))) return null;
  return { createdAt, id };
}

/**
 * 取一页收件人：多取一条判断 hasMore，页内按 id 去重（同一毫秒注册的人游标相同也不会重复出现）。
 * search 归一化后交给来源，由 SQL 侧做 ilike，不在内存里过滤。
 */
export async function loadRecipientPage(source: RecipientSource, query: Partial<RecipientPageQuery> = {}): Promise<RecipientPage> {
  const limit = normalizeRecipientPageSize(query.limit);
  const cursor = query.cursor ?? null;
  const search = normalizeSearch(query.search);
  const rows = await source({ search, cursor, limit: limit + 1 });
  const seen = new Set<string>();
  const unique: InboxRecipient[] = [];
  for (const row of rows) {
    const id = text(row?.id).trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    unique.push({ ...row, id });
  }
  const items = unique.slice(0, limit);
  const hasMore = unique.length > limit;
  const last = items[items.length - 1];
  return { items, hasMore, nextCursor: hasMore && last ? encodeRecipientCursor(last) : null, limit };
}

function recipientKey(id: string): string {
  // 后台可能按邮箱选人，邮箱大小写不敏感；usr_/dev_ 这类内部 id 保持原样。
  return id.includes("@") ? id.toLowerCase() : id;
}

function parseRecipientList(input: unknown): string[] {
  if (Array.isArray(input)) return input.map((value) => text(value));
  if (typeof input === "string") return input.split(/[\s,;，；]+/);
  return [];
}

/**
 * 收件人只认两种形状：邮箱，或本项目自己发的内部 id（usr_/acc_/dev_/mch_ 这类「前缀_后缀」）。
 * 宁可把看不懂的值挑出来给后台看，也不要往 user_inbox 里写一条没人会读的垃圾行。
 */
const RECIPIENT_EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;
const RECIPIENT_INTERNAL_ID = /^[a-z]{2,6}_[A-Za-z0-9]{1,64}$/;

function isRecipientId(id: string): boolean {
  return RECIPIENT_EMAIL.test(id) || RECIPIENT_INTERNAL_ID.test(id);
}

/** 收件人归一化：去空白、过滤非法值、按邮箱大小写去重、按上限截断并报被截断的人数。 */
export function selectRecipientIds(input: unknown, limit: number = BATCH_RECIPIENT_LIMIT): RecipientSelection {
  const cap = Math.max(1, Math.floor(Number(limit) || BATCH_RECIPIENT_LIMIT));
  const ids: string[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  for (const value of parseRecipientList(input)) {
    const id = value.trim();
    if (!id) continue;
    if (!isRecipientId(id)) {
      if (invalid.length < 50) invalid.push(id.slice(0, 120));
      continue;
    }
    const key = recipientKey(id);
    if (seen.has(key)) continue;
    seen.add(key);
    ids.push(id);
  }
  const kept = ids.slice(0, cap);
  return { ids: kept, truncated: ids.length - kept.length, invalid };
}

export function normalizeNotice(input: { title?: unknown; body?: unknown; sender?: unknown }): NormalizedNotice {
  const title = clean(input?.title, NOTICE_TITLE_MAX, false);
  const body = clean(input?.body, NOTICE_BODY_MAX, true);
  const sender = clean(input?.sender, NOTICE_SENDER_MAX, false);
  if (!title) return { ok: false, error: "请填写弹窗标题" };
  if (!body) return { ok: false, error: "请填写弹窗内容" };
  if (!sender) return { ok: false, error: "缺少发送人" };
  return { ok: true, value: { title, body, sender } };
}

async function runPool<T>(items: readonly T[], concurrency: number, worker: (item: T, index: number) => Promise<void>): Promise<void> {
  const width = Math.min(Math.max(1, Math.floor(Number(concurrency) || 1)), Math.max(1, items.length));
  let next = 0;
  const runners = Array.from({ length: width }, async () => {
    for (;;) {
      const index = next;
      next += 1;
      if (index >= items.length) return;
      await worker(items[index] as T, index);
    }
  });
  await Promise.all(runners);
}

/**
 * 逐人投递站内弹窗：失败重试 1 次，一边失败不影响别人。
 * 返回每人成功/失败，调用方据此在后台列「这几个人没发出去」。
 */
export async function sendBatchNotice(options: BatchNoticeOptions): Promise<BatchNoticeResult> {
  const notice = normalizeNotice(options.notice ?? {});
  if (!notice.ok) return { ok: false, error: notice.error };
  const selection = selectRecipientIds(options.recipientIds, options.limit ?? BATCH_RECIPIENT_LIMIT);
  if (!selection.ids.length) return { ok: false, error: "请选择要通知的用户", invalid: selection.invalid };

  const log = options.log ?? ((line: string) => console.warn(line));
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const delays = options.retryDelaysMs ?? RETRY_DELAYS_MS;
  const retries = Math.max(0, Math.floor(Number(options.retries ?? 1) || 0));
  // 按下标落结果，最后按 ids 顺序展开：并发写完仍是后台列表的顺序。
  const settled = new Map<number, RecipientOutcome>();

  await runPool(selection.ids, options.concurrency ?? DEFAULT_CONCURRENCY, async (id, index) => {
    let attempts = 0;
    let lastError = "";
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      attempts = attempt + 1;
      try {
        await options.deliver(id, notice.value);
        settled.set(index, { id, ok: true, attempts });
        return;
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error);
        const delay = delays[Math.min(attempt, delays.length - 1)];
        if (attempt < retries && delay !== undefined) await sleep(delay);
      }
    }
    log("站内弹窗 notify failed: " + id + " " + lastError);
    settled.set(index, { id, ok: false, attempts, error: lastError });
  });

  const results = selection.ids.map((id, index) => settled.get(index) ?? { id, ok: false, attempts: 0, error: "未执行" });
  const failures = results.filter((row) => !row.ok).map((row) => ({ id: row.id, error: row.error ?? "发送失败" }));
  return {
    ok: true,
    report: {
      total: selection.ids.length + selection.truncated,
      planned: results.length,
      sent: results.length - failures.length,
      failed: failures.length,
      truncated: selection.truncated,
      invalid: selection.invalid,
      results,
      failures,
    },
  };
}
