// 官网线索：谁想联系、想要什么、跟到哪一步了。
// 双轨存储与 orders 一致：有 DATABASE_URL 用 Postgres（leads 表），没有就落到 PAY_LEADS_FILE 的 JSON。
// 这里只做「校验 + 存取 + 统计」，鉴权与限流在 server.ts 的入口处理。
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import type pg from "pg";

export const LEAD_STATUSES = ["new", "contacted", "qualified", "won", "closed"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  new: "新线索",
  contacted: "已联系",
  qualified: "有意向",
  won: "已成交",
  closed: "已关闭",
};

export const LEAD_INTERESTS = ["personal", "team", "enterprise", "api", "partner", "other"] as const;
export type LeadInterest = (typeof LEAD_INTERESTS)[number];

export const LEAD_INTEREST_LABELS: Record<LeadInterest, string> = {
  personal: "个人使用",
  team: "团队协作",
  enterprise: "企业版 / 私有部署",
  api: "API 与插件接入",
  partner: "渠道与合作",
  other: "其他",
};

export const LEAD_CONTACT_TYPES = ["account", "phone", "email", "wechat", "qq", "other"] as const;
export type LeadContactType = (typeof LEAD_CONTACT_TYPES)[number];

export const LEAD_CONTACT_LABELS: Record<LeadContactType, string> = {
  // 登录用户提交时，联系方式就是他的 MengBot 账号：客服顺着账号就能查订单与订阅。
  account: "登录账号",
  phone: "电话",
  email: "邮箱",
  wechat: "微信",
  qq: "QQ",
  other: "其他",
};

/** 备注的类别：客服写的那一条属于哪种沟通，筛选与列表都按这个显示。 */
export const LEAD_NOTE_KINDS = ["note", "call", "chat", "email", "meeting", "other"] as const;
export type LeadNoteKind = (typeof LEAD_NOTE_KINDS)[number];

export const LEAD_NOTE_KIND_LABELS: Record<LeadNoteKind, string> = {
  note: "备注",
  call: "电话回访",
  chat: "微信/QQ 沟通",
  email: "邮件跟进",
  meeting: "面谈/会议",
  other: "其他",
};

export interface LeadUtm {
  source?: string;
  medium?: string;
  campaign?: string;
  term?: string;
  content?: string;
}

export interface Lead {
  id: string;
  name: string;
  contact: string;
  contactType: LeadContactType;
  company: string;
  role: string;
  interest: LeadInterest;
  message: string;
  source: string;
  page: string;
  utm: LeadUtm;
  userId: string | null;
  userEmail: string | null;
  status: LeadStatus;
  owner: string;
  note: string;
  noteKind: LeadNoteKind;
  ipHash: string;
  ua: string;
  createdAt: string;
  updatedAt: string;
}

export interface LeadFilters {
  status?: string;
  interest?: string;
  q?: string;
  page?: number;
  pageSize?: number;
}

export interface LeadPage {
  items: Lead[];
  total: number;
  page: number;
  pageSize: number;
  counts: Record<LeadStatus | "all", number>;
}

/** 一条线索没能成立时的中文提示；status 直接给 HTTP 用。 */
export class LeadError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "LeadError";
    this.status = status;
    this.code = code;
  }
}

const LIMITS = { name: 40, contact: 120, company: 80, role: 40, message: 2000, source: 40, page: 200, note: 1000, owner: 80 };

function text(value: unknown, limit: number): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, limit);
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  const wanted = typeof value === "string" ? value.trim() : "";
  return (allowed as readonly string[]).includes(wanted) ? (wanted as T) : fallback;
}

/** 没选类型时按内容猜一个，客服一眼知道该点哪里去联系。 */
function inferContactType(value: string): LeadContactType {
  if (value.includes("@")) return "email";
  const digits = value.replace(/[\s-]/g, "");
  // 手机号是 11 位且以 1 开头；号码更短的纯数字按 QQ 处理（QQ 号常见 5–12 位）。
  if (/^1\d{10}$/.test(digits)) return "phone";
  if (/^0\d{9,11}$/.test(digits) || /^\d{3,4}-?\d{7,8}$/.test(value)) return "phone";
  if (/^\d{5,12}$/.test(digits)) return "qq";
  if (/^\+?\d{6,}$/.test(digits)) return "phone";
  return "other";
}

export function hashIp(ip: string, salt = process.env.PAY_IP_SALT ?? "mengbot-leads"): string {
  // If a caller hands over a raw X-Forwarded-For chain, hash the hop the trusted edge appended (the last one).
  const chain = String(ip || "").split(",").map((value) => value.trim()).filter(Boolean);
  const cleaned = chain.length ? chain[chain.length - 1]! : "";
  if (!cleaned) return "";
  return createHash("sha256").update(cleaned + "|" + salt).digest("hex").slice(0, 16);
}

export interface LeadContext {
  ip?: string;
  ua?: string;
  userId?: string | null;
  userEmail?: string | null;
  salt?: string;
  now?: string;
}

/** 校验公开提交的线索。任何不合规都抛 LeadError（中文 error，前端直接显示）。 */
export function parseLeadInput(raw: unknown, context: LeadContext = {}): Lead {
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const typed = text(body.contact, LIMITS.contact);
  const account = text(context.userEmail ?? "", LIMITS.contact);
  // 登录用户不填联系方式时，联系人就是他的账号：客服一眼能顺着账号查订单与订阅。
  const contact = typed || account;
  if (contact.length < 3) throw new LeadError(400, "invalid_contact", "请填写联系方式（电话、邮箱或微信，至少 3 个字符）");
  const message = text(body.message, LIMITS.message);
  const at = context.now ?? new Date().toISOString();
  const utmIn = (body.utm && typeof body.utm === "object" ? body.utm : {}) as Record<string, unknown>;
  const utm: LeadUtm = {};
  for (const key of ["source", "medium", "campaign", "term", "content"] as const) {
    const value = text(utmIn[key], 60);
    if (value) utm[key] = value;
  }
  return {
    id: newLeadId(),
    name: text(body.name, LIMITS.name),
    contact,
    // 没填、或者填的就是登录邮箱：两类都记成「登录账号」，后台据此显示账号样式。
    contactType: account && contact === account
      ? "account"
      : body.contactType ? oneOf(body.contactType, LEAD_CONTACT_TYPES, inferContactType(contact)) : inferContactType(contact),
    company: text(body.company, LIMITS.company),
    role: text(body.role, LIMITS.role),
    interest: oneOf(body.interest, LEAD_INTERESTS, "personal"),
    message,
    source: text(body.source, LIMITS.source) || utm.source || "",
    page: text(body.page, LIMITS.page),
    utm,
    userId: context.userId ?? null,
    userEmail: context.userEmail ?? null,
    status: "new",
    owner: "",
    note: "",
    noteKind: "note",
    ipHash: hashIp(context.ip ?? "", context.salt),
    ua: text(context.ua, 200),
    createdAt: at,
    updatedAt: at,
  };
}

export function newLeadId(): string {
  return "ld_" + randomBytes(8).toString("hex");
}

export interface LeadPatch {
  status?: LeadStatus;
  note?: string;
  noteKind?: LeadNoteKind;
  owner?: string;
}

/** 客服改动：只允许这三样，别的一律忽略，避免把公开字段改成别人填的样子。 */
export function parseLeadPatch(raw: unknown, now = new Date().toISOString()): LeadPatch {
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const patch: LeadPatch = {};
  if (body.status !== undefined) {
    const status = oneOf(body.status, LEAD_STATUSES, "new");
    if (!(LEAD_STATUSES as readonly string[]).includes(String(body.status).trim())) {
      throw new LeadError(400, "invalid_status", "状态只能是 " + LEAD_STATUSES.join(" / "));
    }
    patch.status = status;
  }
  if (body.note !== undefined) patch.note = text(body.note, LIMITS.note);
  if (body.noteKind !== undefined) {
    if (!(LEAD_NOTE_KINDS as readonly string[]).includes(String(body.noteKind).trim())) {
      throw new LeadError(400, "invalid_note_kind", "备注类别只能是 " + LEAD_NOTE_KINDS.join(" / "));
    }
    patch.noteKind = oneOf(body.noteKind, LEAD_NOTE_KINDS, "note");
  }
  if (body.owner !== undefined) patch.owner = text(body.owner, LIMITS.owner);
  if (!Object.keys(patch).length) throw new LeadError(400, "empty_patch", "没有要改的内容");
  void now;
  return patch;
}

export function countLeads(items: Lead[]): Record<LeadStatus | "all", number> {
  const counts = { new: 0, contacted: 0, qualified: 0, won: 0, closed: 0, all: items.length } as Record<LeadStatus | "all", number>;
  for (const item of items) counts[item.status] += 1;
  return counts;
}

function normalizeFilters(filters: LeadFilters = {}): Required<Pick<LeadFilters, "status" | "interest" | "q" | "page" | "pageSize">> {
  const page = Math.max(1, Math.floor(Number(filters.page) || 1));
  const pageSize = Math.min(200, Math.max(1, Math.floor(Number(filters.pageSize) || 20)));
  return {
    status: typeof filters.status === "string" ? filters.status.trim() : "",
    interest: typeof filters.interest === "string" ? filters.interest.trim() : "",
    q: typeof filters.q === "string" ? filters.q.trim().toLowerCase().slice(0, 80) : "",
    page,
    pageSize,
  };
}

function matchesFilters(lead: Lead, filters: ReturnType<typeof normalizeFilters>): boolean {
  if (filters.status && filters.status !== "all" && lead.status !== filters.status) return false;
  if (filters.interest && filters.interest !== "all" && lead.interest !== filters.interest) return false;
  if (filters.q) {
    const haystack = [lead.name, lead.contact, lead.company, lead.role, lead.message, lead.note, LEAD_NOTE_KIND_LABELS[lead.noteKind] ?? "", lead.owner, lead.userEmail ?? "", lead.source, lead.page]
      .join(" ")
      .toLowerCase();
    if (!haystack.includes(filters.q)) return false;
  }
  return true;
}

function sortNewestFirst(a: Lead, b: Lead): number {
  return b.createdAt.localeCompare(a.createdAt);
}

function pageOf(items: Lead[], filters: ReturnType<typeof normalizeFilters>, counts: Record<LeadStatus | "all", number>): LeadPage {
  const filtered = items.filter((lead) => matchesFilters(lead, filters)).sort(sortNewestFirst);
  const start = (filters.page - 1) * filters.pageSize;
  return { items: filtered.slice(start, start + filters.pageSize), total: filtered.length, page: filters.page, pageSize: filters.pageSize, counts };
}

/** JSON 版：一个文件装全部线索，每次写入先写临时文件再改名，断电不会写出半个 JSON。 */
function createFileLeadStore(file: string) {
  let items: Lead[] = [];
  if (existsSync(file)) {
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8")) as { leads?: Lead[] } | Lead[];
      items = Array.isArray(parsed) ? parsed : Array.isArray(parsed.leads) ? parsed.leads : [];
    } catch {
      items = [];
    }
  }
  let chain: Promise<unknown> = Promise.resolve();
  function persist(): void {
    chain = chain.then(() => {
      mkdirSync(dirname(file), { recursive: true });
      const tmp = file + ".tmp";
      writeFileSync(tmp, JSON.stringify({ version: 1, leads: items }, null, 2), "utf8");
      renameSync(tmp, file);
    }).catch((error) => console.error("lead file write failed", error));
  }
  return {
    async add(lead: Lead): Promise<Lead> {
      items.push(lead);
      persist();
      return lead;
    },
    async list(filters: LeadFilters = {}): Promise<LeadPage> {
      return pageOf(items, normalizeFilters(filters), countLeads(items));
    },
    async get(id: string): Promise<Lead | null> {
      return items.find((item) => item.id === id) ?? null;
    },
    async update(id: string, patch: LeadPatch, now = new Date().toISOString()): Promise<Lead | null> {
      const lead = items.find((item) => item.id === id);
      if (!lead) return null;
      if (patch.status) lead.status = patch.status;
      if (patch.note !== undefined) lead.note = patch.note;
      if (patch.noteKind !== undefined) lead.noteKind = patch.noteKind;
      if (patch.owner !== undefined) lead.owner = patch.owner;
      lead.updatedAt = now;
      persist();
      return lead;
    },
    async remove(id: string): Promise<boolean> {
      const index = items.findIndex((item) => item.id === id);
      if (index < 0) return false;
      items.splice(index, 1);
      persist();
      return true;
    },
    async all(): Promise<Lead[]> {
      return [...items].sort(sortNewestFirst);
    },
    async flush(): Promise<void> {
      await chain;
    },
  };
}

interface LeadRow {
  id: string;
  name: string;
  contact: string;
  contact_type: string;
  company: string;
  role: string;
  interest: string;
  message: string;
  source: string;
  page: string;
  utm: LeadUtm | null;
  user_id: string | null;
  user_email: string | null;
  status: string;
  owner: string;
  note: string;
  note_kind: string | null;
  ip_hash: string;
  ua: string;
  created_at: string | Date;
  updated_at: string | Date;
}

function stamp(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function rowToLead(row: LeadRow): Lead {
  return {
    id: row.id,
    name: row.name,
    contact: row.contact,
    contactType: oneOf(row.contact_type, LEAD_CONTACT_TYPES, "other"),
    company: row.company,
    role: row.role,
    interest: oneOf(row.interest, LEAD_INTERESTS, "other"),
    message: row.message,
    source: row.source,
    page: row.page,
    utm: row.utm ?? {},
    userId: row.user_id,
    userEmail: row.user_email,
    status: oneOf(row.status, LEAD_STATUSES, "new"),
    owner: row.owner,
    note: row.note,
    noteKind: oneOf(row.note_kind ?? "note", LEAD_NOTE_KINDS, "note"),
    ipHash: row.ip_hash,
    ua: row.ua,
    createdAt: stamp(row.created_at),
    updatedAt: stamp(row.updated_at),
  };
}

const LEAD_COLUMNS = "id, name, contact, contact_type, company, role, interest, message, source, page, utm, user_id, user_email, status, owner, note, note_kind, ip_hash, ua, created_at, updated_at";

/** Postgres 版：表随服务启动自建，过滤与分页都在 SQL 里做，超过几万条也不用全量读内存。 */
function createPgLeadStore(pool: pg.Pool) {
  let schema: Promise<void> | null = null;
  function ready(): Promise<void> {
    schema ??= (async () => {
      await pool.query(
        "create table if not exists leads (id text primary key, name text not null default '', contact text not null, contact_type text not null default 'other', company text not null default '', role text not null default '', interest text not null default 'other', message text not null default '', source text not null default '', page text not null default '', utm jsonb not null default '{}', user_id text, user_email text, status text not null default 'new', owner text not null default '', note text not null default '', ip_hash text not null default '', ua text not null default '', created_at timestamptz not null default now(), updated_at timestamptz not null default now())",
      );
      // 备注类别是后加的列：老库补列，新库建表时也带着。
      await pool.query("alter table leads add column if not exists note_kind text not null default 'note'");
      await pool.query("create index if not exists leads_created_idx on leads (created_at desc)");
      await pool.query("create index if not exists leads_status_idx on leads (status)");
    })();
    return schema;
  }

  async function countsNow(): Promise<Record<LeadStatus | "all", number>> {
    const counts = { new: 0, contacted: 0, qualified: 0, won: 0, closed: 0, all: 0 } as Record<LeadStatus | "all", number>;
    const rows = (await pool.query("select status, count(*)::int as n from leads group by status")).rows as Array<{ status: string; n: number }>;
    for (const row of rows) {
      const status = oneOf(row.status, LEAD_STATUSES, "new");
      counts[status] += Number(row.n);
      counts.all += Number(row.n);
    }
    return counts;
  }

  return {
    async add(lead: Lead): Promise<Lead> {
      await ready();
      await pool.query(
        "insert into leads (" + LEAD_COLUMNS + ") values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)",
        [lead.id, lead.name, lead.contact, lead.contactType, lead.company, lead.role, lead.interest, lead.message, lead.source, lead.page, JSON.stringify(lead.utm), lead.userId, lead.userEmail, lead.status, lead.owner, lead.note, lead.noteKind, lead.ipHash, lead.ua, lead.createdAt, lead.updatedAt],
      );
      return lead;
    },
    async list(filters: LeadFilters = {}): Promise<LeadPage> {
      await ready();
      const f = normalizeFilters(filters);
      const where: string[] = [];
      const values: unknown[] = [];
      if (f.status && f.status !== "all") { values.push(f.status); where.push("status = $" + values.length); }
      if (f.interest && f.interest !== "all") { values.push(f.interest); where.push("interest = $" + values.length); }
      if (f.q) {
        values.push("%" + f.q + "%");
        const at = "$" + values.length;
        where.push("(lower(name) like " + at + " or lower(contact) like " + at + " or lower(company) like " + at + " or lower(role) like " + at + " or lower(message) like " + at + " or lower(note) like " + at + " or lower(owner) like " + at + " or lower(coalesce(user_email,'')) like " + at + " or lower(source) like " + at + " or lower(page) like " + at + ")");
      }
      const clause = where.length ? " where " + where.join(" and ") : "";
      const totalRow = (await pool.query("select count(*)::int as n from leads" + clause, values)).rows[0] as { n: number } | undefined;
      values.push(f.pageSize, (f.page - 1) * f.pageSize);
      const rows = (await pool.query("select " + LEAD_COLUMNS + " from leads" + clause + " order by created_at desc limit $" + (values.length - 1) + " offset $" + values.length, values)).rows as LeadRow[];
      return { items: rows.map(rowToLead), total: Number(totalRow?.n ?? 0), page: f.page, pageSize: f.pageSize, counts: await countsNow() };
    },
    async get(id: string): Promise<Lead | null> {
      await ready();
      const row = (await pool.query("select " + LEAD_COLUMNS + " from leads where id = $1", [id])).rows[0] as LeadRow | undefined;
      return row ? rowToLead(row) : null;
    },
    async update(id: string, patch: LeadPatch): Promise<Lead | null> {
      await ready();
      const sets: string[] = ["updated_at = now()"];
      const values: unknown[] = [];
      if (patch.status) { values.push(patch.status); sets.push("status = $" + values.length); }
      if (patch.note !== undefined) { values.push(patch.note); sets.push("note = $" + values.length); }
      if (patch.noteKind !== undefined) { values.push(patch.noteKind); sets.push("note_kind = $" + values.length); }
      if (patch.owner !== undefined) { values.push(patch.owner); sets.push("owner = $" + values.length); }
      values.push(id);
      const row = (await pool.query("update leads set " + sets.join(", ") + " where id = $" + values.length + " returning " + LEAD_COLUMNS, values)).rows[0] as LeadRow | undefined;
      return row ? rowToLead(row) : null;
    },
    async remove(id: string): Promise<boolean> {
      await ready();
      const result = await pool.query("delete from leads where id = $1", [id]);
      return Number(result.rowCount ?? 0) > 0;
    },
    async all(): Promise<Lead[]> {
      await ready();
      const rows = (await pool.query("select " + LEAD_COLUMNS + " from leads order by created_at desc")).rows as LeadRow[];
      return rows.map(rowToLead);
    },
    async flush(): Promise<void> {
      if (schema) await schema;
    },
  };
}

export type LeadStore = ReturnType<typeof createFileLeadStore>;

export function createLeadStore(options: { file: string; pool?: pg.Pool | null }): LeadStore | ReturnType<typeof createPgLeadStore> {
  return options.pool ? createPgLeadStore(options.pool) : createFileLeadStore(options.file);
}

/** 导出的 CSV：带 UTF-8 BOM（Excel 双击直接是中文），状态与意向写中文，客服不用查表。 */
export function leadsToCsv(items: Lead[]): string {
  const head = ["创建时间", "姓名", "联系方式", "联系方式类型", "公司", "职位", "意向", "留言", "来源", "页面", "账号邮箱", "状态", "跟进人", "备注类别", "备注"];
  const cell = (value: string): string => '"' + String(value ?? "").replace(/"/g, '""') + '"';
  const lines = items.map((lead) => [
    lead.createdAt,
    lead.name,
    lead.contact,
    LEAD_CONTACT_LABELS[lead.contactType],
    lead.company,
    lead.role,
    LEAD_INTEREST_LABELS[lead.interest],
    lead.message,
    lead.source,
    lead.page,
    lead.userEmail ?? "",
    LEAD_STATUS_LABELS[lead.status],
    lead.owner,
    LEAD_NOTE_KIND_LABELS[lead.noteKind] ?? "",
    lead.note,
  ].map(cell).join(","));
  return "\ufeff" + [head.map(cell).join(","), ...lines].join("\r\n") + "\r\n";
}
