// 商城的投稿与审核：作者提交，管理员审核，通过后才进入上架流程。
// 与商场上架（market item*）分开：这里只管"有人想上架什么"，上架本身仍走管理端原有端点。
//
// 员工模板（type=staff）额外承载：岗位定位、提示词正文、来源仓库、质量标注。
// 状态机：draft → pending → approved（上架）/ rejected；draft 只有作者本人可见、可改。
import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import type { Pool } from "pg";

import { MARKET_REGIONS, MARKET_TYPES, type MarketRegion } from "./market-api.ts";
import type { MarketType } from "./market.ts";

export type SubmissionStatus = "draft" | "pending" | "approved" | "rejected";
export type SubmissionQuality = "A" | "unscored";

export interface UploadFile {
  name: string;
  type?: string;
  /** base64, optionally a data URL; never stored in the database. */
  data: string;
}

export interface SubmissionInput {
  type: MarketType;
  region: MarketRegion;
  title: string;
  summary: string;
  payload: Record<string, unknown>;
  files?: UploadFile[];
  authorId?: string;
  authorEmail?: string;
  /** draft = 只保存；pending = 进入审核队列。 */
  status: "draft" | "pending";
  /** 幂等键：同来源仓库 / 同来源链接不重复建稿。 */
  sourceKey: string;
}

export interface SubmissionOptions {
  /** 保存草稿时允许尚未填完；进入审核仍走全部必填校验。 */
  draft?: boolean;
}

const MAX_TITLE = 120;
const MIN_SUMMARY = 10;
const MIN_DETAIL = 20;
const MAX_SUMMARY = 600;
const MAX_PAYLOAD_BYTES = 1_500_000;
const MAX_PROMPT_CHARS = 80_000;
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const MAX_FILES_BYTES = 8 * 1024 * 1024;
const FILE_EXTENSIONS = new Set([".md", ".zip", ".json", ".yaml", ".yml", ".txt", ".png", ".jpg", ".jpeg", ".webp", ".svg"]);

function text(value: unknown, limit: number): string {
  return typeof value === "string" ? value.trim().slice(0, limit) : "";
}

const REQUIRED_BY_TYPE: Record<string, string[]> = {
  skills: ["path"],
  apps: ["homepage"],
  mcp: ["endpoint"],
  teams: ["members"],
  workflows: ["steps"],
  staff: ["role"], // 提示词正文在下面单独校验（staff 才必填）
};

function cleanFileName(value: string): string {
  const name = basename(value || "file").replace(/[^\w.-]+/gu, "_").replace(/_+/gu, "_").slice(-100);
  return name && name !== "." && name !== ".." ? name : "file";
}

function decodeFile(file: UploadFile): Buffer {
  const raw = String(file.data ?? "");
  const body = raw.includes(",") ? raw.slice(raw.indexOf(",") + 1) : raw;
  const buffer = Buffer.from(body, "base64");
  if (!buffer.length) throw new Error("上传的文件是空的：" + file.name);
  if (buffer.length > MAX_FILE_BYTES) throw new Error("单个文件不能超过 4 MB：" + file.name);
  const ext = cleanFileName(file.name).toLowerCase().match(/\.[a-z0-9]+$/u)?.[0] ?? "";
  if (!FILE_EXTENSIONS.has(ext)) throw new Error("不支持这个文件类型：" + (ext || "无扩展名"));
  return buffer;
}

function qualityOf(fields: Record<string, unknown>): { quality: SubmissionQuality; qualityNote: string } {
  const raw = text(fields.quality, 20).toLowerCase().replace(/\s+/gu, "");
  if (raw === "a" || raw === "a级" || raw === "a级96" || raw === "a级-96") {
    // 不替作者补分数：没写 qualityNote 就只写“A级”，不能默认成 96。
    return { quality: "A", qualityNote: text(fields.qualityNote, 40) || "A级" };
  }
  return { quality: "unscored", qualityNote: "未评分" };
}

function sourceKeyOf(type: MarketType, fields: Record<string, unknown>, id: string): string {
  const raw = text(fields.sourceKey, 300) || text(fields.sourceRepo, 300) || text(fields.sourceUrl, 500);
  const normalized = raw.replace(/^https?:\/\/github\.com\//i, "").replace(/\/+$/, "").toLowerCase();
  return normalized || (type + ":" + id).toLowerCase();
}

/** 校验并规整一份投稿；抛错即拒绝，调用方把 message 直接给前端。 */
export function parseSubmission(body: unknown, options: SubmissionOptions = {}): SubmissionInput {
  if (body === null || typeof body !== "object" || Array.isArray(body)) throw new Error("投稿内容必须是 JSON 对象。");
  const input = body as Record<string, unknown>;
  if (!MARKET_TYPES.includes(input.type as MarketType)) throw new Error("投稿类型不合法。");
  if (input.region !== undefined && !MARKET_REGIONS.includes(input.region as MarketRegion)) throw new Error("投稿区域不合法。");
  const type = input.type as MarketType;
  const askedStatus = input.status === "draft" ? "draft" : "pending";
  const draft = options.draft === true || askedStatus === "draft";

  const title = text(input.title, MAX_TITLE);
  const minTitle = type === "staff" ? 2 : 4;
  if (!title) throw new Error("请填写标题。");
  if (!draft && title.length < minTitle) throw new Error("标题至少 " + minTitle + " 个字。");

  const summary = text(input.summary, MAX_SUMMARY);
  if (!draft && summary.length < MIN_SUMMARY) throw new Error("摘要至少 " + MIN_SUMMARY + " 个字。");

  const payload = input.payload;
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) throw new Error("请提供条目内容（payload）。");
  const rawFields = payload as Record<string, unknown>;
  const fields: Record<string, unknown> = { ...rawFields };

  const id = text(fields.id, 80);
  if (!id && !draft) throw new Error("请填写条目 ID。");
  if (id && !/^[a-z0-9][a-z0-9._-]*$/i.test(id)) throw new Error("条目 ID 只能包含字母、数字、点、下划线和短横线。");

  if (!text(fields.category, 40) && !draft) throw new Error("请填写分类。");
  if (text(fields.detail, 4000).length < MIN_DETAIL && !draft) throw new Error("详细说明至少 " + MIN_DETAIL + " 个字。");

  for (const key of REQUIRED_BY_TYPE[type] ?? []) {
    const value = fields[key];
    const count = Array.isArray(value)
      ? value.filter((entry) => typeof entry === "string" && entry.trim()).length
      : text(value, 2000).length;
    if (!count && !draft) throw new Error("请填写 " + type + " 的必填项：" + key);
    if (type === "teams" && count && count < 2) throw new Error("请至少填写 2 个成员 / 角色。");
    if (type === "workflows" && count && count < 2) throw new Error("请至少填写 2 步工作流步骤。");
  }

  const prompt = text(fields.prompt, MAX_PROMPT_CHARS);
  if (type === "staff") {
    // 岗位定位是审核和检索的主字段；提示词正文是员工真正干活的内容，进入审核时不能为空。
    if (!text(fields.role, 2000) && !text(fields.position, 200) && !draft) throw new Error("请填写岗位定位。");
    if (!prompt && !draft) throw new Error("请填写提示词正文。");
    if (!fields.position && fields.role) fields.position = fields.role;
    if (!fields.role && fields.position) fields.role = fields.position;
    if (prompt) fields.prompt = prompt;
    const quality = qualityOf(fields);
    fields.quality = quality.quality;
    fields.qualityNote = quality.qualityNote;
  }

  const sourceKey = sourceKeyOf(type, fields, id);
  fields.sourceKey = sourceKey;
  if (!fields.sourceRepo && fields.sourceUrl) fields.sourceRepo = text(fields.sourceUrl, 300);

  const rawFiles = Array.isArray(input.files) ? input.files : [];
  if (rawFiles.length > 4) throw new Error("一次最多上传 4 个文件。");
  const files: UploadFile[] = [];
  let total = 0;
  for (const entry of rawFiles) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new Error("上传文件格式不合法。");
    const file = entry as Record<string, unknown>;
    const name = cleanFileName(String(file.name ?? ""));
    const data = typeof file.data === "string" ? file.data : "";
    if (!data) throw new Error("上传文件缺少内容：" + name);
    const size = Buffer.byteLength(data.includes(",") ? data.slice(data.indexOf(",") + 1) : data, "base64");
    if (size > MAX_FILE_BYTES) throw new Error("单个文件不能超过 4 MB：" + name);
    total += size;
    if (total > MAX_FILES_BYTES) throw new Error("上传文件总大小不能超过 8 MB。");
    files.push({ name, type: text(file.type, 100) || "application/octet-stream", data });
  }
  const size = Buffer.byteLength(JSON.stringify(fields));
  if (size > MAX_PAYLOAD_BYTES) throw new Error("条目内容过大（上限 1.5 MB）。");
  return {
    type,
    region: (input.region as MarketRegion | undefined) ?? "cn",
    title,
    summary,
    payload: fields,
    files,
    authorId: typeof input.authorId === "string" ? input.authorId.slice(0, 64) : undefined,
    authorEmail: typeof input.authorEmail === "string" ? input.authorEmail.trim().slice(0, 200) : undefined,
    status: draft ? "draft" : "pending",
    sourceKey,
  };
}

function newId(): string {
  return "sub_" + randomBytes(12).toString("hex");
}

export function createMarketSubmissions(pool: () => Pool | null, uploadRoot = process.env.MARKET_UPLOAD_DIR || "/opt/mengbot/market/uploads/submissions") {
  async function duplicates(title: string): Promise<Array<{ id: string; title: string; status: string }>> {
    const db = pool();
    if (!db) return [];
    const { rows } = await db.query(
      "select id, title, status from market_submissions where lower(title) = lower($1) and status in ('pending','approved') order by created_at desc limit 5",
      [title],
    );
    return rows as Array<{ id: string; title: string; status: string }>;
  }

  /** 同来源不重复建：pending/approved 的记录优先返回，调用方按 duplicate 处理。 */
  async function sourceDuplicate(sourceKey: string): Promise<{ id: string; title: string; status: string } | null> {
    const db = pool();
    if (!db || !sourceKey) return null;
    const { rows } = await db.query(
      "select id, title, status from market_submissions where lower(payload->>'sourceKey') = lower($1) and status in ('pending','approved') order by created_at desc limit 1",
      [sourceKey],
    );
    return (rows[0] as { id: string; title: string; status: string } | undefined) ?? null;
  }

  async function checkTitle(title: string): Promise<{ taken: boolean; matches: string[] }> {
    const matches = await duplicates(title);
    return { taken: matches.length > 0, matches: matches.map((entry) => entry.title + " (" + entry.status + ")") };
  }

  async function saveFiles(id: string, files: UploadFile[]): Promise<Array<{ name: string; size: number; url: string }>> {
    if (!files.length) return [];
    const dir = join(uploadRoot, id);
    await mkdir(dir, { recursive: true });
    const saved = [];
    for (const file of files) {
      const name = cleanFileName(file.name);
      const buffer = decodeFile(file);
      await writeFile(join(dir, name), buffer);
      saved.push({ name, size: buffer.length, url: "/uploads/submissions/" + encodeURIComponent(id) + "/" + encodeURIComponent(name) });
    }
    return saved;
  }

  async function submit(input: SubmissionInput): Promise<{ id: string; duplicate: boolean; status: string }> {
    const db = pool();
    if (!db) throw Object.assign(new Error("需要数据库"), { status: 503 });
    if (input.status !== "draft") {
      const sameSource = await sourceDuplicate(input.sourceKey);
      if (sameSource) return { id: sameSource.id, duplicate: true, status: sameSource.status };
      const duplicate = await duplicates(input.title);
      if (duplicate.length) throw Object.assign(new Error("标题已存在，请换一个标题。"), { status: 409 });
    }
    const id = newId();
    const uploaded = await saveFiles(id, input.files ?? []);
    const payload = uploaded.length ? { ...input.payload, files: uploaded } : input.payload;
    await db.query(
      `insert into market_submissions (id, type, region, title, summary, payload, author_id, author_email, status) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [id, input.type, input.region, input.title, input.summary, JSON.stringify(payload), input.authorId ?? null, input.authorEmail ?? null, input.status],
    );
    return { id, duplicate: false, status: input.status };
  }

  async function update(id: string, authorId: string, input: SubmissionInput): Promise<{ id: string; status: string } | null> {
    const db = pool();
    if (!db) throw Object.assign(new Error("需要数据库"), { status: 503 });
    if (input.status !== "draft") {
      const sameSource = await sourceDuplicate(input.sourceKey);
      if (sameSource && sameSource.id !== id) throw Object.assign(new Error("同来源的投稿已存在，不能重复建。"), { status: 409 });
      const duplicate = await duplicates(input.title);
      if (duplicate.some((entry) => entry.id !== id)) throw Object.assign(new Error("标题已存在，请换一个标题。"), { status: 409 });
    }
    const uploaded = await saveFiles(id, input.files ?? []);
    const payload = uploaded.length ? { ...input.payload, files: uploaded } : input.payload;
    const { rowCount } = await db.query(
      `update market_submissions set type=$3, region=$4, title=$5, summary=$6, payload=$7, status=$8, review_note='', reviewed_by=null, reviewed_at=null
       where id=$1 and author_id=$2 and status in ('draft','pending','rejected')`,
      [id, authorId, input.type, input.region, input.title, input.summary, JSON.stringify(payload), input.status],
    );
    return rowCount ? { id, status: input.status } : null;
  }

  async function mine(authorId: string): Promise<Array<Record<string, unknown>>> {
    const db = pool();
    if (!db) return [];
    const { rows } = await db.query(
      "select id, type, region, title, summary, payload, status, review_note, created_at, reviewed_at from market_submissions where author_id = $1 order by created_at desc limit 100",
      [authorId],
    );
    return rows;
  }

  async function list(status: SubmissionStatus | "all"): Promise<Array<Record<string, unknown>>> {
    const db = pool();
    if (!db) throw Object.assign(new Error("需要数据库"), { status: 503 });
    const where = status === "all" ? "" : "where status = $1";
    const params = status === "all" ? [] : [status];
    const { rows } = await db.query(
      `select id, type, region, title, summary, payload, author_id, author_email, status, review_note, reviewed_by, reviewed_at, created_at,
        (select count(*) from market_submissions d where lower(d.title) = lower(market_submissions.title) and d.status in ('pending','approved')) as duplicate_count
       from market_submissions ${where} order by created_at desc limit 200`,
      params,
    );
    return rows;
  }

  /** 通过后仍要管理员去上架：审核只决定"可以上架"，不替人决定条目细节。 */
  async function review(id: string, decision: "approved" | "rejected", by: string, note: string): Promise<{ ok: true } | null> {
    const db = pool();
    if (!db) throw Object.assign(new Error("需要数据库"), { status: 503 });
    const { rowCount } = await db.query(
      "update market_submissions set status = $2, review_note = $3, reviewed_by = $4, reviewed_at = now() where id = $1 and status = 'pending'",
      [id, decision, note.slice(0, 500), by],
    );
    return rowCount ? { ok: true } : null;
  }

  return { submit, update, mine, list, review, parseSubmission, checkTitle, sourceDuplicate };
}

export type MarketSubmissions = ReturnType<typeof createMarketSubmissions>;
