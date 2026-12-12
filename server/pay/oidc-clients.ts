// 外部厂商的 OIDC 客户端：存在数据库里，后台可增删改，不再改代码。
//
// 安全约束（别放宽）：
//   - redirect_uri 必须预登记、精确匹配；只允许 https，回环地址允许 http。
//   - client_secret 只在创建/轮换时明文返回一次；库里存 AES-256-GCM 密文，密钥来自 env。
//     （OIDC 机密客户端在 token 端点要用明文校验，所以不能只存 hash；加密存储是行业做法。）
//   - 停用后下次加载即从 provider 的客户端列表消失。
import { randomBytes } from "node:crypto";

import { openSecret, randomSecret, sealSecret } from "./secret-box.ts";

/** 只依赖 query，方便测试注入。 */
export interface Queryable {
  query(sql: string, values?: unknown[]): Promise<{ rows: unknown[] }>;
}

export interface OidcClientRecord {
  clientId: string;
  name: string;
  /** 这个客户端归属的商户账号（从 merchants.owner_email 按名称前缀关联）。列表里要显示"谁在用"，不是只看 client 名。 */
  ownerEmail: string | null;
  redirectUris: string[];
  scopes: string[];
  enabled: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface CreatedOidcClient extends OidcClientRecord {
  /** 仅此一次返回明文，之后无法再取。 */
  clientSecret: string;
}

/** provider clients 数组的元素形状（只描述用到的字段）。 */
export interface ProviderClient {
  client_id: string;
  client_secret: string;
  redirect_uris: string[];
  grant_types: string[];
  response_types: string[];
  token_endpoint_auth_method: string;
  scope: string;
}

const LOOPBACK = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//;
const HTTPS = /^https:\/\/[^\s]+$/;

/** redirect_uri 白名单规则：https 任意；回环地址允许 http；不许带 fragment。 */
export function validateRedirectUri(value: string): string | null {
  const uri = value.trim();
  if (!uri) return "不能为空";
  if (uri.includes("#")) return "不能带 fragment";
  if (uri.length > 500) return "过长";
  if (HTTPS.test(uri)) return null;
  if (LOOPBACK.test(uri)) return null;
  return "必须是 https（回环地址可用 http）";
}

const SCOPE_ORDER = ["openid", "profile", "email", "offline_access"] as const;

/** 固定顺序输出，便于 diff 与断言；openid 永远在第一位，非法 scope 直接丢弃。 */
export function normalizeScopes(input: readonly string[] | undefined): string[] {
  const requested = new Set(
    (input && input.length ? input : ["openid", "profile", "email"]).map((scope) => String(scope).trim()),
  );
  requested.add("openid");
  return SCOPE_ORDER.filter((scope) => requested.has(scope));
}

/** 保持对外名字不变，内部复用 secret-box（OIDC 客户端与 webhook 同一套加解密）。 */
export const encryptClientSecret = sealSecret;
export const decryptClientSecret = openSecret;

export function newClientId(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32) || "partner";
  return slug + "-" + randomBytes(3).toString("hex");
}

export function newClientSecret(): string {
  return randomSecret("mbo_");
}

export async function ensureOidcClientsSchema(pool: Queryable): Promise<void> {
  await pool.query(
    "create table if not exists oidc_clients (" +
      "client_id text primary key, name text not null, secret_enc text not null, " +
      "redirect_uris text[] not null, scopes text[] not null default '{openid,profile,email}', " +
      "enabled boolean not null default true, created_at timestamptz not null default now(), " +
      "last_used_at timestamptz)",
  );
  // 设备码授权（RFC 8628）：桌面/无浏览器/手机跨设备的接入方都靠它，默认给外部客户端开放。
  await pool.query(
    "alter table oidc_clients add column if not exists grant_types text[] not null default " +
      "'{authorization_code,refresh_token,urn:ietf:params:oauth:grant-type:device_code}'",
  );
}

function toRecord(row: Record<string, unknown>): OidcClientRecord {
  return {
    clientId: String(row.client_id),
    name: String(row.name),
    ownerEmail: row.owner_email ? String(row.owner_email) : null,
    redirectUris: (row.redirect_uris as string[]) ?? [],
    scopes: (row.scopes as string[]) ?? ["openid", "profile", "email"],
    enabled: Boolean(row.enabled),
    createdAt: String(row.created_at),
    lastUsedAt: row.last_used_at ? String(row.last_used_at) : null,
  };
}

export async function listOidcClients(pool: Queryable): Promise<OidcClientRecord[]> {
  await ensureOidcClientsSchema(pool);
  const result = await pool.query(
    "select c.client_id, c.name, c.redirect_uris, c.scopes, c.enabled, c.created_at, c.last_used_at, " +
      "(select m.owner_email from merchants m where c.name like m.id || '%' order by length(m.id) desc limit 1) as owner_email " +
      "from oidc_clients c order by c.created_at desc",
  );
  return (result.rows as Record<string, unknown>[]).map(toRecord);
}

export async function createOidcClient(
  pool: Queryable,
  masterKey: string,
  input: { name: string; redirectUris: string[]; scopes?: string[] },
): Promise<{ ok: true; client: CreatedOidcClient } | { ok: false; error: string }> {
  await ensureOidcClientsSchema(pool);
  const name = String(input.name ?? "").trim();
  if (!name) return { ok: false, error: "请填写名称" };
  const uris = (input.redirectUris ?? []).map((uri) => String(uri).trim()).filter(Boolean);
  if (!uris.length) return { ok: false, error: "至少一个 redirect_uri" };
  for (const uri of uris) {
    const problem = validateRedirectUri(uri);
    if (problem) return { ok: false, error: uri + "：" + problem };
  }
  const clientId = newClientId(name);
  const clientSecret = newClientSecret();
  const scopes = normalizeScopes(input.scopes);
  const result = await pool.query(
    "insert into oidc_clients (client_id, name, secret_enc, redirect_uris, scopes) values ($1,$2,$3,$4,$5) " +
      "returning client_id, name, redirect_uris, scopes, enabled, created_at, last_used_at",
    [clientId, name, encryptClientSecret(masterKey, clientSecret), uris, scopes],
  );
  return { ok: true, client: { ...toRecord(result.rows[0] as Record<string, unknown>), clientSecret } };
}

export async function updateOidcClient(
  pool: Queryable,
  clientId: string,
  patch: { name?: string; redirectUris?: string[]; scopes?: string[]; enabled?: boolean },
): Promise<{ ok: true } | { ok: false; error: string }> {
  await ensureOidcClientsSchema(pool);
  const sets: string[] = [];
  const values: unknown[] = [];
  if (patch.name !== undefined) {
    const name = String(patch.name).trim();
    if (!name) return { ok: false, error: "名称不能为空" };
    values.push(name);
    sets.push("name = $" + values.length);
  }
  if (patch.redirectUris !== undefined) {
    const uris = patch.redirectUris.map((uri) => String(uri).trim()).filter(Boolean);
    if (!uris.length) return { ok: false, error: "至少一个 redirect_uri" };
    for (const uri of uris) {
      const problem = validateRedirectUri(uri);
      if (problem) return { ok: false, error: uri + "：" + problem };
    }
    values.push(uris);
    sets.push("redirect_uris = $" + values.length);
  }
  if (patch.scopes !== undefined) {
    values.push(normalizeScopes(patch.scopes));
    sets.push("scopes = $" + values.length);
  }
  if (patch.enabled !== undefined) {
    values.push(Boolean(patch.enabled));
    sets.push("enabled = $" + values.length);
  }
  if (!sets.length) return { ok: false, error: "没有要改的字段" };
  values.push(clientId);
  const result = await pool.query("update oidc_clients set " + sets.join(", ") + " where client_id = $" + values.length + " returning client_id", values);
  if (!result.rows.length) return { ok: false, error: "客户端不存在" };
  return { ok: true };
}

export async function rotateOidcClientSecret(
  pool: Queryable,
  masterKey: string,
  clientId: string,
): Promise<{ ok: true; clientSecret: string } | { ok: false; error: string }> {
  await ensureOidcClientsSchema(pool);
  const clientSecret = newClientSecret();
  const result = await pool.query("update oidc_clients set secret_enc = $1 where client_id = $2 returning client_id", [
    encryptClientSecret(masterKey, clientSecret),
    clientId,
  ]);
  if (!result.rows.length) return { ok: false, error: "客户端不存在" };
  return { ok: true, clientSecret };
}

/** 查看当前 secret（需管理员密码二次确认；后台用它核对已发给厂商的值）。 */
export async function revealOidcClientSecret(
  pool: Queryable,
  masterKey: string,
  clientId: string,
): Promise<{ ok: true; secret: string } | { ok: false; error: string }> {
  await ensureOidcClientsSchema(pool);
  const result = await pool.query("select secret_enc from oidc_clients where client_id = $1", [clientId]);
  const row = result.rows[0] as { secret_enc?: string } | undefined;
  if (!row || !row.secret_enc) return { ok: false, error: "客户端不存在" };
  try {
    return { ok: true, secret: openSecret(masterKey, String(row.secret_enc)) };
  } catch {
    return { ok: false, error: "密钥无法解密（主密钥可能已更换）" };
  }
}

export async function deleteOidcClient(pool: Queryable, clientId: string): Promise<boolean> {
  await ensureOidcClientsSchema(pool);
  const result = await pool.query("delete from oidc_clients where client_id = $1 returning client_id", [clientId]);
  return result.rows.length > 0;
}

/** 启动时读一次：只返回启用的客户端，secret 解密后交给 provider。 */
export async function loadProviderClients(pool: Queryable, masterKey: string): Promise<ProviderClient[]> {
  await ensureOidcClientsSchema(pool);
  const result = await pool.query(
    "select client_id, secret_enc, redirect_uris, scopes from oidc_clients where enabled = true order by client_id",
  );
  const clients: ProviderClient[] = [];
  for (const row of result.rows as Record<string, unknown>[]) {
    let secret = "";
    try {
      secret = decryptClientSecret(masterKey, String(row.secret_enc));
    } catch {
      // 解不开（换了密钥）就跳过这家，别让它把整个 provider 拖挂。
      console.error("[oidc] client secret 解密失败，已跳过:", String(row.client_id));
      continue;
    }
    clients.push({
      client_id: String(row.client_id),
      client_secret: secret,
      redirect_uris: (row.redirect_uris as string[]) ?? [],
      grant_types: ((row.grant_types as string[]) ?? []).length
        ? (row.grant_types as string[])
        : ["authorization_code", "refresh_token", "urn:ietf:params:oauth:grant-type:device_code"],
      response_types: ["code"],
      token_endpoint_auth_method: "client_secret_basic",
      scope: ((row.scopes as string[]) ?? ["openid"]).join(" "),
    });
  }
  return clients;
}
