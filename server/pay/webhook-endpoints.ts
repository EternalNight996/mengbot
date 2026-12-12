// Webhook 接收方：一家厂商一个端点，各自一份 secret，各自订阅事件。
//
// 与 OIDC 客户端同一套风格：DB 存配置、后台可增删改、secret 加密存储、停用即不再投递。
// 投递失败只记录 last_error，不重试到这里（notifier 内部已有 1s/5s/30s 三次）。
import { randomBytes } from "node:crypto";

import { openSecret, randomSecret, sealSecret } from "./secret-box.ts";
import type { Queryable } from "./oidc-clients.ts";

export const WEBHOOK_EVENTS = ["entitlement.updated", "subscription.canceled", "subscription.expired"] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

export interface WebhookEndpointRecord {
  id: string;
  name: string;
  url: string;
  events: WebhookEvent[];
  enabled: boolean;
  createdAt: string;
  lastDeliveredAt: string | null;
  lastError: string | null;
}

export interface LoadedEndpoint extends WebhookEndpointRecord {
  secret: string;
}

const HTTPS = /^https:\/\/[^\s]+$/;
const LOOPBACK = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//;

export function validateWebhookUrl(value: string): string | null {
  const url = value.trim();
  if (!url) return "不能为空";
  if (url.length > 500) return "过长";
  if (HTTPS.test(url)) return null;
  if (LOOPBACK.test(url)) return null;
  return "必须是 https（回环地址可用 http 调试）";
}

export function normalizeEvents(input: readonly string[] | undefined): WebhookEvent[] {
  const requested = new Set((input && input.length ? input : WEBHOOK_EVENTS).map(String));
  return WEBHOOK_EVENTS.filter((event) => requested.has(event));
}

export async function ensureWebhookSchema(pool: Queryable): Promise<void> {
  await pool.query(
    "create table if not exists webhook_endpoints (" +
      "id text primary key, name text not null, url text not null, secret_enc text not null, " +
      "events text[] not null default '{entitlement.updated,subscription.canceled,subscription.expired}', " +
      "enabled boolean not null default true, created_at timestamptz not null default now(), " +
      "last_delivered_at timestamptz, last_error text)",
  );
}

function toRecord(row: Record<string, unknown>): WebhookEndpointRecord {
  return {
    id: String(row.id),
    name: String(row.name),
    url: String(row.url),
    events: ((row.events as string[]) ?? [...WEBHOOK_EVENTS]) as WebhookEvent[],
    enabled: Boolean(row.enabled),
    createdAt: String(row.created_at),
    lastDeliveredAt: row.last_delivered_at ? String(row.last_delivered_at) : null,
    lastError: row.last_error ? String(row.last_error) : null,
  };
}

export async function listWebhookEndpoints(pool: Queryable): Promise<WebhookEndpointRecord[]> {
  await ensureWebhookSchema(pool);
  const result = await pool.query(
    "select id, name, url, events, enabled, created_at, last_delivered_at, last_error from webhook_endpoints order by created_at desc",
  );
  return (result.rows as Record<string, unknown>[]).map(toRecord);
}

export async function createWebhookEndpoint(
  pool: Queryable,
  masterKey: string,
  input: { name: string; url: string; events?: string[] },
): Promise<{ ok: true; endpoint: WebhookEndpointRecord; secret: string } | { ok: false; error: string }> {
  await ensureWebhookSchema(pool);
  const name = String(input.name ?? "").trim();
  const url = String(input.url ?? "").trim();
  if (!name) return { ok: false, error: "请填写名称" };
  const problem = validateWebhookUrl(url);
  if (problem) return { ok: false, error: url + "：" + problem };
  const id = "wh_" + randomBytes(6).toString("hex");
  const secret = randomSecret("mwhsec_");
  const events = normalizeEvents(input.events);
  const result = await pool.query(
    "insert into webhook_endpoints (id, name, url, secret_enc, events) values ($1,$2,$3,$4,$5) " +
      "returning id, name, url, events, enabled, created_at, last_delivered_at, last_error",
    [id, name, url, sealSecret(masterKey, secret), events],
  );
  return { ok: true, endpoint: toRecord(result.rows[0] as Record<string, unknown>), secret };
}

export async function updateWebhookEndpoint(
  pool: Queryable,
  id: string,
  patch: { name?: string; url?: string; events?: string[]; enabled?: boolean },
): Promise<{ ok: true } | { ok: false; error: string }> {
  await ensureWebhookSchema(pool);
  const sets: string[] = [];
  const values: unknown[] = [];
  if (patch.name !== undefined) {
    const name = String(patch.name).trim();
    if (!name) return { ok: false, error: "名称不能为空" };
    values.push(name);
    sets.push("name = $" + values.length);
  }
  if (patch.url !== undefined) {
    const url = String(patch.url).trim();
    const problem = validateWebhookUrl(url);
    if (problem) return { ok: false, error: url + "：" + problem };
    values.push(url);
    sets.push("url = $" + values.length);
    sets.push("last_error = null");
  }
  if (patch.events !== undefined) {
    values.push(normalizeEvents(patch.events));
    sets.push("events = $" + values.length);
  }
  if (patch.enabled !== undefined) {
    values.push(Boolean(patch.enabled));
    sets.push("enabled = $" + values.length);
  }
  if (!sets.length) return { ok: false, error: "没有要改的字段" };
  values.push(id);
  const result = await pool.query("update webhook_endpoints set " + sets.join(", ") + " where id = $" + values.length + " returning id", values);
  if (!result.rows.length) return { ok: false, error: "接收方不存在" };
  return { ok: true };
}

export async function rotateWebhookSecret(
  pool: Queryable,
  masterKey: string,
  id: string,
): Promise<{ ok: true; secret: string } | { ok: false; error: string }> {
  await ensureWebhookSchema(pool);
  const secret = randomSecret("mwhsec_");
  const result = await pool.query("update webhook_endpoints set secret_enc = $1 where id = $2 returning id", [sealSecret(masterKey, secret), id]);
  if (!result.rows.length) return { ok: false, error: "接收方不存在" };
  return { ok: true, secret };
}

export async function deleteWebhookEndpoint(pool: Queryable, id: string): Promise<boolean> {
  await ensureWebhookSchema(pool);
  const result = await pool.query("delete from webhook_endpoints where id = $1 returning id", [id]);
  return result.rows.length > 0;
}

/** 投递前读启用端点；解不开的 secret 跳过，不让一家配置错误拖垮全部投递。 */
export async function loadEnabledEndpoints(pool: Queryable, masterKey: string): Promise<LoadedEndpoint[]> {
  await ensureWebhookSchema(pool);
  const result = await pool.query(
    "select id, name, url, secret_enc, events, enabled, created_at, last_delivered_at, last_error from webhook_endpoints where enabled = true order by id",
  );
  const endpoints: LoadedEndpoint[] = [];
  for (const row of result.rows as Record<string, unknown>[]) {
    let secret = "";
    try {
      secret = openSecret(masterKey, String(row.secret_enc));
    } catch {
      console.error("[webhook] secret 解密失败，已跳过:", String(row.id));
      continue;
    }
    endpoints.push({ ...toRecord(row), secret });
  }
  return endpoints;
}

export async function markWebhookDelivered(pool: Queryable, id: string): Promise<void> {
  await pool.query("update webhook_endpoints set last_delivered_at = now(), last_error = null where id = $1", [id]).catch(() => {});
}

export async function markWebhookFailed(pool: Queryable, id: string, error: string): Promise<void> {
  await pool.query("update webhook_endpoints set last_error = $2 where id = $1", [id, error.slice(0, 300)]).catch(() => {});
}
