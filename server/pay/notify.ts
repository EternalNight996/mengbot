// Tell the seller that someone claims to have paid: email, Feishu and WeCom group robots.
import { createHmac } from "node:crypto";

import {
  decodeRecipientCursor,
  loadRecipientPage,
  normalizeRecipientPageSize,
  normalizeSearch,
  sendBatchNotice,
  type BatchNoticeResult,
  type InboxNotice,
  type InboxRecipient,
  type RecipientPage,
} from "./batch-notify.ts";
import type { PayOrder } from "./orders.ts";
import type { Queryable } from "./oidc-clients.ts";
import type { PaySettings } from "./settings.ts";

export interface ClaimNotice {
  order: Pick<PayOrder, "id" | "sku" | "kind" | "priceFen" | "phone">;
  at?: Date;
}

export function claimText(notice: ClaimNotice): string {
  const kind = notice.order.kind === "subscription" ? "订阅" : "解锁";
  const amount = "¥" + (notice.order.priceFen / 100).toFixed(2);
  const at = (notice.at ?? new Date()).toLocaleString("zh-CN", { hour12: false });
  return [
    "【MengBot】有新的支付待确认",
    "订单：" + notice.order.id,
    "类型：" + kind + " · " + notice.order.sku,
    "金额：" + amount,
    "手机号：" + (notice.order.phone || "未填写"),
    "时间：" + at,
    "请到 https://admin.mengbot.com.cn 核对账单后确认收款。",
  ].join("\n");
}

/** Feishu's custom-bot signature: base64(HMAC-SHA256(key = timestamp + "\n" + secret, data = "")). */
export function feishuSign(timestamp: number, secret: string): string {
  return createHmac("sha256", String(timestamp) + "\n" + secret).update("").digest("base64");
}

async function postJson(url: string, body: unknown): Promise<Record<string, unknown>> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  const answer = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) throw new Error("webhook HTTP " + response.status + " " + String(answer.message ?? ""));
  return answer;
}

export async function sendEmail(settings: PaySettings["notify"]["email"], subject: string, text: string): Promise<void> {
  if (!settings.enabled || !settings.host || !settings.to) return;
  const nodemailer = (await import("nodemailer")).default;
  const transport = nodemailer.createTransport({
    host: settings.host,
    port: settings.port,
    secure: settings.secure,
    auth: settings.user ? { user: settings.user, pass: settings.pass } : undefined,
  });
  await transport.sendMail({ from: settings.from || settings.user, to: settings.to, subject, text });
}

export async function sendMailTo(emailSettings: PaySettings["notify"]["email"], to: string, subject: string, text: string, html?: string): Promise<void> {
  if (!emailSettings.enabled || !emailSettings.host) throw new Error("邮件通知未启用");
  const nodemailer = (await import("nodemailer")).default;
  const transport = nodemailer.createTransport({
    host: emailSettings.host,
    port: emailSettings.port,
    secure: emailSettings.secure,
    auth: emailSettings.user ? { user: emailSettings.user, pass: emailSettings.pass } : undefined,
  });
  await transport.sendMail({ from: emailSettings.from || emailSettings.user, to, subject, text, ...(html ? { html } : {}) });
}

/** Sends to every channel that is switched on; a broken channel never blocks the others. */

/** 把一段文本推送到所有已启用的渠道（飞书/企业微信/钉钉）。运营告警与订单提醒共用。 */
export async function sendNotifyText(settings: PaySettings, text: string, log: (line: string) => void = (line) => console.warn(line)): Promise<void> {
  const jobs: Array<Promise<void>> = [];
  const failures: string[] = [];
  const failed = (name: string) => (error: unknown) => {
    log(name + " notify failed: " + String(error));
    failures.push(name + "：" + (error instanceof Error ? error.message : String(error)));
  };
  if (settings.notify.feishu.enabled && settings.notify.feishu.url) {
    const timestamp = Math.floor(Date.now() / 1000);
    const payload: Record<string, unknown> = { msg_type: "text", content: { text } };
    if (settings.notify.feishu.secret) {
      payload.timestamp = String(timestamp);
      payload.sign = feishuSign(timestamp, settings.notify.feishu.secret);
    }
    jobs.push(postJson(settings.notify.feishu.url, payload).then((answer) => {
      if (answer.code !== 0) throw new Error("Feishu " + String(answer.code) + ": " + String(answer.msg ?? ""));
    }).catch(failed("飞书")));
  }
  if (settings.notify.wecom.enabled && settings.notify.wecom.url) {
    jobs.push(postJson(settings.notify.wecom.url, { msgtype: "text", text: { content: text } }).then((answer) => {
      if (answer.errcode !== 0) throw new Error("WeCom " + String(answer.errcode) + ": " + String(answer.errmsg ?? ""));
    }).catch(failed("企业微信")));
  }
  if (settings.notify.dingtalk.enabled && settings.notify.dingtalk.url) {
    jobs.push(postJson(settings.notify.dingtalk.url, { msgtype: "text", text: { content: text } }).then((answer) => {
      if (answer.errcode !== 0) throw new Error("DingTalk " + String(answer.errcode) + ": " + String(answer.errmsg ?? ""));
    }).catch(failed("钉钉")));
  }
  await Promise.all(jobs);
  if (failures.length) log("notify failures: " + failures.join("; "));
}

export async function notifyClaim(settings: PaySettings, notice: ClaimNotice, log: (line: string) => void = (line) => console.warn(line), strict = false): Promise<void> {
  const text = claimText(notice);
  const jobs: Array<Promise<void>> = [];
  const failures: string[] = [];
  const failed = (name: string) => (error: unknown) => {
    log(name + " notify failed: " + String(error));
    failures.push(name + "：" + (error instanceof Error ? error.message : String(error)));
  };
  if (settings.notify.feishu.enabled && settings.notify.feishu.url) {
    const timestamp = Math.floor(Date.now() / 1000);
    const payload: Record<string, unknown> = { msg_type: "text", content: { text } };
    if (settings.notify.feishu.secret) {
      payload.timestamp = String(timestamp);
      payload.sign = feishuSign(timestamp, settings.notify.feishu.secret);
    }
    jobs.push(postJson(settings.notify.feishu.url, payload).then((answer) => {
      if (answer.code !== 0) throw new Error("Feishu " + String(answer.code) + ": " + String(answer.msg ?? ""));
    }).catch(failed("飞书")));
  }
  if (settings.notify.wecom.enabled && settings.notify.wecom.url) {
    jobs.push(postJson(settings.notify.wecom.url, { msgtype: "text", text: { content: text } }).then((answer) => {
      if (answer.errcode !== 0) throw new Error("WeCom " + String(answer.errcode) + ": " + String(answer.errmsg ?? ""));
    }).catch(failed("企业微信")));
  }
  if (settings.notify.dingtalk.enabled && settings.notify.dingtalk.url) {
    jobs.push(postJson(settings.notify.dingtalk.url, { msgtype: "text", text: { content: text } }).then((answer) => {
      if (answer.errcode !== 0) throw new Error("DingTalk " + String(answer.errcode) + ": " + String(answer.errmsg ?? ""));
    }).catch(failed("钉钉")));
  }
  if (settings.notify.pushplus.enabled && settings.notify.pushplus.url) {
    jobs.push(postJson("https://www.pushplus.plus/send", { token: settings.notify.pushplus.url, title: "MengBot 支付待确认", content: text, template: "txt" }).then((answer) => {
      if (answer.code !== 200) throw new Error("PushPlus: " + String(answer.msg ?? answer.code));
    }).catch(failed("PushPlus")));
  }
  if (settings.notify.telegram.enabled && settings.notify.telegram.botToken && settings.notify.telegram.chatId) {
    const url = "https://api.telegram.org/bot" + settings.notify.telegram.botToken + "/sendMessage";
    jobs.push(postJson(url, { chat_id: settings.notify.telegram.chatId, text, disable_web_page_preview: true }).then((answer) => {
      if (answer.ok !== true) throw new Error("Telegram: " + String(answer.description ?? "failed"));
    }).catch(failed("Telegram")));
  }
  if (settings.notify.qq.enabled) {
    jobs.push(sendQq(settings.notify.qq, text).catch(failed("QQ")));
  }
  if (settings.notify.email.enabled) {
    jobs.push(sendEmail(settings.notify.email, "MengBot 新的支付待确认", text).catch(failed("邮件")));
  }
  await Promise.all(jobs);
  if (strict && failures.length) throw new Error(failures.join("；"));
}
/** QQ has no plain webhook. qmsg is a personal push key; official is the QQ open-platform bot. */
export async function sendQq(qq: PaySettings["notify"]["qq"], text: string): Promise<void> {
  if (!qq.enabled) return;
  if (qq.mode === "qmsg") {
    if (!qq.key) throw new Error("缺少 Qmsg 酱 Key");
    const url = "https://qmsg.zendee.cn/send/" + encodeURIComponent(qq.key);
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ msg: text, ...(qq.qq ? { qq: qq.qq } : {}) }).toString(),
    });
    const answer = await response.json().catch(() => ({})) as { success?: boolean; reason?: string };
    if (!response.ok || answer.success === false) throw new Error("Qmsg 推送失败：" + (answer.reason ?? "HTTP " + response.status));
    return;
  }
  if (!qq.appId || !qq.secret) throw new Error("缺少官方机器人 AppID / Secret");
  const tokenResponse = await fetch("https://bots.qq.com/app/getAppAccessToken", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ appId: qq.appId, clientSecret: qq.secret }),
  });
  const token = await tokenResponse.json().catch(() => ({})) as { access_token?: string; message?: string };
  if (!token.access_token) throw new Error("获取 QQ access_token 失败：" + (token.message ?? "HTTP " + tokenResponse.status));
  if (!qq.groupOpenId) throw new Error("缺少群 OpenID（group_openid）");
  const send = await fetch("https://api.sgroup.qq.com/v2/groups/" + encodeURIComponent(qq.groupOpenId) + "/messages", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "QQBot " + token.access_token },
    body: JSON.stringify({ content: text, msg_type: 0 }),
  });
  if (!send.ok) throw new Error("QQ 官方机器人发送失败：HTTP " + send.status + " " + (await send.text()).slice(0, 160));
}

// ---------------------------------------------------------------------------
// 站内弹窗通知（管理后台「通知用户弹窗」按钮）
//
// 和上面那些群机器人不同：站内弹窗是写给某一个账号的，存在 user_inbox 里，
// 用户下次打开客户端 / 账号页由读接口取走并弹出来。
//   - 表结构与 SQL 只在本文件声明一次，server.ts 启动时调 ensureInboxPopupSchema，
//     路由与前台读接口复用 readInboxPopups / markInboxPopupsRead，不再各写一份 SQL；
//   - 批量规则（分页、去重、上限、重试）在 batch-notify.ts，这里只做单条落库与入口。
// 后台没有数据库（自建无库模式）时 pool 为空，server.ts 直接回 400「未启用数据库」。
// ---------------------------------------------------------------------------

/** 表结构：一条弹窗一行。kind 预留，以后加续费提醒/活动公告不必改表。 */
export const INBOX_POPUP_SCHEMA_SQL: readonly string[] = [
  "create table if not exists user_inbox (" +
    "id bigserial primary key, user_id text not null, title text not null, body text not null, " +
    "sender text not null default '', kind text not null default 'popup', " +
    "created_at timestamptz not null default now(), read_at timestamptz)",
  "create index if not exists user_inbox_user_idx on user_inbox (user_id, created_at desc)",
];

export async function ensureInboxPopupSchema(pool: Queryable): Promise<void> {
  for (const sql of INBOX_POPUP_SCHEMA_SQL) await pool.query(sql);
}

export interface InboxPopupPush {
  recipientId: string;
  notice: InboxNotice;
  /** 同一批共用一个时间戳，用户看到的「发送时间」一致。 */
  at: Date;
}

/** 单条投递落点：抽成接口，测试与自建无库模式各给一个实现。 */
export interface InboxPopupSink {
  push(input: InboxPopupPush): Promise<void>;
}

export function createPgInboxSink(pool: Queryable): InboxPopupSink {
  return {
    async push({ recipientId, notice, at }: InboxPopupPush): Promise<void> {
      await pool.query(
        "insert into user_inbox (user_id, title, body, sender, kind, created_at) values ($1,$2,$3,$4,'popup',$5)",
        [recipientId, notice.title, notice.body, notice.sender, at.toISOString()],
      );
    },
  };
}

export interface InboxPopupRequest {
  /** 后台选中的收件人：用户 id 或邮箱，数组或逗号分隔字符串都收，重复与非法值由 batch-notify 处理。 */
  recipientIds: unknown;
  title: string;
  body: string;
  /** 发送人（管理员邮箱），显示在弹窗落款上。 */
  sender: string;
}

export interface InboxPopupOptions {
  log?: (line: string) => void;
  sleep?: (ms: number) => Promise<void>;
  /** 失败重试次数，默认 1。 */
  retries?: number;
  /** 单次上限，默认 500。 */
  limit?: number;
  concurrency?: number;
  /** 时间戳注入，便于测试与同批一致。 */
  now?: () => Date;
}

/**
 * 批量站内弹窗通知：一次推给多人，逐人返回成功/失败。
 *
 * 用法（server.ts 的 POST /api/admin/users/notices）：
 *   const result = await sendInboxPopups(createPgInboxSink(pool), { recipientIds: body.ids, title: body.title, body: body.body, sender: adminEmail });
 *   if (!result.ok) return json(res, 400, { error: result.error });
 *   return json(res, 200, result.report);
 *
 * 抛错：不抛。没选人 / 标题为空返回 { ok: false, error }；部分人写库失败返回 ok: true 与 failed 列表。
 */
export async function sendInboxPopups(
  sink: InboxPopupSink,
  request: InboxPopupRequest,
  options: InboxPopupOptions = {},
): Promise<BatchNoticeResult> {
  const at = (options.now ?? (() => new Date()))();
  return sendBatchNotice({
    recipientIds: request.recipientIds,
    notice: { title: request.title, body: request.body, sender: request.sender },
    deliver: (recipientId, notice) => sink.push({ recipientId, notice, at }),
    ...(options.log ? { log: options.log } : {}),
    ...(options.sleep ? { sleep: options.sleep } : {}),
    ...(options.retries === undefined ? {} : { retries: options.retries }),
    ...(options.limit === undefined ? {} : { limit: options.limit }),
    ...(options.concurrency === undefined ? {} : { concurrency: options.concurrency }),
  });
}

function recipientFromRow(row: Record<string, unknown>): InboxRecipient {
  const createdAt = row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at ?? "");
  return {
    id: String(row.id ?? ""),
    email: String(row.email ?? ""),
    name: String(row.name ?? ""),
    disabled: Boolean(row.disabled),
    createdAt,
  };
}

/** 收件人下拉一页：注册时间倒序，游标 (created_at, id) 保证无限滚动不重不漏。 */
const RECIPIENT_PAGE_SQL =
  "select u.id, u.email, u.name, u.disabled, u.created_at from users u " +
  "where ($1 = '' or u.email ilike '%'||$1||'%' or u.name ilike '%'||$1||'%') " +
  "and ($2::timestamptz is null or (u.created_at, u.id) < ($2::timestamptz, $3::text)) " +
  "order by u.created_at desc, u.id desc limit $4";

export async function listInboxRecipients(
  pool: Queryable,
  query: { search?: unknown; cursor?: unknown; pageSize?: unknown } = {},
): Promise<RecipientPage> {
  const cursor = decodeRecipientCursor(query.cursor);
  return loadRecipientPage(
    async ({ search, cursor: page, limit }) => {
      const result = await pool.query(RECIPIENT_PAGE_SQL, [search, page ? page.createdAt : null, page ? page.id : null, limit]);
      return (result.rows as Record<string, unknown>[]).map(recipientFromRow);
    },
    { search: normalizeSearch(query.search), cursor, limit: normalizeRecipientPageSize(query.pageSize) },
  );
}

export interface InboxPopupRecord {
  id: string;
  title: string;
  body: string;
  sender: string;
  createdAt: string;
  read: boolean;
}

/** 用户自己还没读的弹窗；客户端登录后拉一次，弹完调 markInboxPopupsRead。 */
export async function readInboxPopups(
  pool: Queryable,
  userId: string,
  options: { limit?: unknown; unreadOnly?: unknown } = {},
): Promise<InboxPopupRecord[]> {
  const limit = Math.min(50, Math.max(1, Math.floor(Number(options.limit ?? 20)) || 20));
  const unreadOnly = options.unreadOnly !== false;
  const result = await pool.query(
    "select id, title, body, sender, created_at, read_at from user_inbox where user_id = $1 and ($2 = false or read_at is null) order by created_at desc, id desc limit $3",
    [String(userId), unreadOnly, limit],
  );
  return (result.rows as Record<string, unknown>[]).map((row) => ({
    id: String(row.id),
    title: String(row.title ?? ""),
    body: String(row.body ?? ""),
    sender: String(row.sender ?? ""),
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at ?? ""),
    read: Boolean(row.read_at),
  }));
}

/** 标记已读：只认自己的行，别人的 id 传进来也改不动（返回实际更新条数）。 */
export async function markInboxPopupsRead(pool: Queryable, userId: string, ids: readonly string[] = []): Promise<number> {
  const valid = ids.filter((id) => /^[0-9]{1,19}$/.test(String(id)));
  if (!valid.length) return 0;
  const result = await pool.query(
    "update user_inbox set read_at = now() where user_id = $1 and read_at is null and id = any($2::bigint[]) returning id",
    [String(userId), valid],
  );
  return result.rows.length;
}