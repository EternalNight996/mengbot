#!/usr/bin/env node
// apikey 账号与余额服务（国内版）：点数 1 点 = ¥0.01，Postgres 存账，gpt-load 当执行器。
//
// 职责边界：
//   · 身份：只认 OIDC 的 sub（本服务不存口令）；用户由 /api/admin/user 或 OIDC 回调创建
//   · 钱：ledger 是唯一真相；accounts.balance_micro 是缓存，每次写入后必须等于账本之和
//   · 网关：每小时把 gpt-load 的累计成本增量折成点数入账，再把余额同步成 AccessKey 的 cost_limit
import { createServer } from "node:http";
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import pg from "pg";
import { fenToMicroPoints, spendDeltaMicro, refundableMicro, balanceOf, microPointsToPoints, formatPoints, USD_CNY, POINT_CNY, MICRO_PER_POINT } from "./ledger.mjs";

const PORT = Number(process.env.ACCOUNT_PORT ?? 17900);
const BIND = process.env.ACCOUNT_BIND ?? "127.0.0.1";
const ADMIN_TOKEN = process.env.ACCOUNT_ADMIN_TOKEN ?? "";
const WEBHOOK_SECRET = process.env.PAY_WEBHOOK_SECRET ?? "";
const GL_ADMIN = (process.env.GPTLOAD_ADMIN_URL ?? "http://127.0.0.1:3001").replace(/\/$/, "");
const GL_AUTH = process.env.GPTLOAD_AUTH ?? "";
const SETTLE_MS = Number(process.env.SETTLE_INTERVAL_MS ?? 3600_000);
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 5 });

// ── OIDC RP：MengBot 是 IdP，本服务只存 sub 与影子用户 ─────────────────────────
const OIDC = {
  issuer: (process.env.OIDC_ISSUER ?? "https://accounts.mengbot.com.cn").replace(/\/$/, ""),
  clientId: process.env.OIDC_CLIENT_ID ?? "",
  clientSecret: process.env.OIDC_CLIENT_SECRET ?? "",
  redirect: process.env.OIDC_REDIRECT ?? "https://apikey.mengbot.com.cn/sso/callback",
  sessionSecret: process.env.SESSION_SECRET ?? "",
};
const WELCOME_POINTS = Number(process.env.WELCOME_POINTS ?? 500);
const b64u = (buf) => Buffer.from(buf).toString("base64url");
const signSession = (payload) => {
  const body = b64u(JSON.stringify(payload));
  return body + "." + createHmac("sha256", OIDC.sessionSecret).update(body).digest("base64url");
};
const readSession = (cookieHeader, name) => {
  const raw = String(cookieHeader ?? "").split(";").map((c) => c.trim()).find((c) => c.startsWith(name + "="));
  if (!raw) return null;
  const value = decodeURIComponent(raw.slice(name.length + 1));
  const [body, mac] = value.split(".");
  if (!body || !mac) return null;
  const expect = createHmac("sha256", OIDC.sessionSecret).update(body).digest("base64url");
  if (mac.length !== expect.length || !timingSafeEqual(Buffer.from(mac), Buffer.from(expect))) return null;
  try { const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")); return p.exp > Date.now() ? p : null; } catch { return null; }
};

const json = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
};
const bad = (res, status, message) => json(res, status, { error: message });

async function body(req) {
  let raw = "";
  for await (const chunk of req) { raw += chunk; if (raw.length > 64_000) throw new Error("body too large"); }
  try { return raw ? JSON.parse(raw) : {}; } catch { throw new Error("invalid json"); }
}

function adminOk(req) {
  const given = String(req.headers["x-admin-token"] ?? "");
  return ADMIN_TOKEN.length > 0 && given.length === ADMIN_TOKEN.length && timingSafeEqual(Buffer.from(given), Buffer.from(ADMIN_TOKEN));
}

function webhookOk(raw, signature) {
  if (!WEBHOOK_SECRET) return false;
  const expect = createHmac("sha256", WEBHOOK_SECRET).update(raw).digest("hex");
  return typeof signature === "string" && signature.length === expect.length && timingSafeEqual(Buffer.from(signature), Buffer.from(expect));
}

/** 写一条账本并同步缓存余额；idem_key 冲突时视为已入账。 */
async function writeEntry(client, { userId, deltaMicro, kind, ref, idemKey }) {
  await client.query("insert into ledger(user_id, delta_micro, kind, ref, idem_key) values ($1,$2,$3,$4,$5) on conflict (idem_key) do nothing", [userId, deltaMicro, kind, ref, idemKey ?? null]);
  await client.query("update accounts set balance_micro = (select coalesce(sum(delta_micro),0) from ledger where user_id = $1), updated_at = now() where user_id = $1", [userId]);
  const { rows } = await client.query("select balance_micro from accounts where user_id = $1", [userId]);
  return Number(rows[0]?.balance_micro ?? 0);
}

/** 余额（微点）→ 网关的美元额度上限。 */
const microPointsToUsd = (micro) => ((Number(micro) / MICRO_PER_POINT) * POINT_CNY) / USD_CNY;

async function syncGatewayLimit(userId) {
  const { rows } = await pool.query("select a.balance_micro, k.gl_key_id from accounts a join api_keys k on k.user_id = a.user_id where a.user_id = $1 and k.status = 'active'", [userId]);
  if (!rows.length) return;
  const usd = microPointsToUsd(rows[0].balance_micro);
  const limit = Math.max(0, usd).toFixed(4);
  for (const row of rows) {
    const res = await fetch(GT_ADMIN + "/api/access-keys/" + row.gl_key_id, {
      method: "PUT",
      headers: { authorization: "Bearer " + GL_AUTH, "content-type": "application/json", "idempotency-key": randomUUID() },
      body: JSON.stringify({ cost_limit_rules: [{ kind: "total", limit_usd: limit }] }),
    }).catch(() => null);
    if (!res || res.status >= 300) console.error("sync limit failed", row.gl_key_id, res?.status);
  }
}
const GT_ADMIN = GL_ADMIN;

/** 结算一次：拉每把钥匙的累计成本，扣增量。 */
export async function settleOnce() {
  const { rows: keys } = await pool.query("select id, user_id, gl_key_id, last_cost_nano_usd from api_keys where gl_key_id is not null and status = 'active'");
  if (!keys.length) return { settled: 0 };
  const list = await fetch(GL_ADMIN + "/api/access-keys?page=1&page_size=100", { headers: { authorization: "Bearer " + GL_AUTH } }).then((r) => r.json()).catch(() => null);
  const items = list?.data?.items ?? [];
  let settled = 0;
  for (const key of keys) {
    const item = items.find((i) => Number(i.id) === Number(key.gl_key_id));
    if (!item) continue;
    const current = Number(item.usage?.estimated_cost_nano_usd ?? 0);
    const micro = spendDeltaMicro(key.last_cost_nano_usd, current);
    if (micro <= 0) continue;
    const client = await pool.connect();
    try {
      await client.query("begin");
      const now = new Date();
      await writeEntry(client, { userId: key.user_id, deltaMicro: -micro, kind: "spend", ref: "settle:" + key.gl_key_id + ":" + now.toISOString(), idemKey: "settle:" + key.id + ":" + current });
      await client.query("update api_keys set last_cost_nano_usd = $2 where id = $1", [key.id, current]);
      await client.query("insert into settlements(user_id, api_key_id, window_from, window_to, cost_nano_usd, points_micro) values ($1,$2,$3,$4,$5,$6) on conflict do nothing", [key.user_id, key.id, new Date(key.last_cost_nano_usd ? Date.now() - SETTLE_MS : now), now, current, micro]);
      await client.query("commit");
      settled++;
    } catch (error) {
      await client.query("rollback");
      console.error("settle failed", key.id, error.message);
    } finally {
      client.release();
    }
    await syncGatewayLimit(key.user_id);
  }
  return { settled };
}
void MICRO_PER_POINT;
void balanceOf;
void fenToMicroPoints;
void formatPoints;
void microPointsToPoints;

/** 赠送额度 30 天到期：按「先花赠送」口径，把过期后仍未消费的部分收回（写一条 spend）。 */
export async function expireGrants(days = 30) {
  const { rows } = await pool.query(
    "select user_id, sum(case when kind='grant' then delta_micro else 0 end) as granted," +
    " sum(case when kind='spend' then -delta_micro else 0 end) as spent," +
    " sum(case when kind='grant' and at < now() - ($1 || ' days')::interval then delta_micro else 0 end) as expired_grant" +
    " from ledger group by user_id",
    [String(days)],
  );
  let expired = 0;
  for (const row of rows) {
    const unused = Math.max(0, Number(row.granted) - Number(row.spent));
    const amount = Math.min(unused, Number(row.expired_grant));
    if (amount <= 0) continue;
    const client = await pool.connect();
    try {
      await client.query("begin");
      await writeEntry(client, { userId: row.user_id, deltaMicro: -amount, kind: "spend", ref: "grant-expire:" + new Date().toISOString().slice(0, 10), idemKey: "grant-expire:" + row.user_id + ":" + new Date().toISOString().slice(0, 10) });
      await client.query("commit");
      expired++;
    } catch (error) { await client.query("rollback"); console.error("expire failed", row.user_id, error.message); }
    finally { client.release(); }
  }
  return { expired };
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  if (url.pathname === "/health") return json(res, 200, { ok: true });

  // 登录入口：跳到 MengBot 的授权端点（PKCE + state）
  if (url.pathname === "/sso/login") {
    if (!OIDC.clientId) return bad(res, 503, "OIDC 未配置");
    const verifier = b64u(randomBytes(32));
    const challenge = b64u(createHash("sha256").update(verifier).digest());
    const state = b64u(randomBytes(16));
    const cookie = "mb_sso=" + encodeURIComponent(signSession({ v: verifier, s: state, exp: Date.now() + 600_000 })) + "; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=600";
    const target = new URL(OIDC.issuer + "/auth");
    target.searchParams.set("client_id", OIDC.clientId);
    target.searchParams.set("redirect_uri", OIDC.redirect);
    target.searchParams.set("response_type", "code");
    target.searchParams.set("scope", "openid profile email");
    target.searchParams.set("state", state);
    target.searchParams.set("code_challenge", challenge);
    target.searchParams.set("code_challenge_method", "S256");
    res.writeHead(302, { location: target.toString(), "set-cookie": cookie });
    res.end();
    return;
  }

  // 回调：换 token → 取 /me → 建/取影子用户 → 首登送 500 梦币 → 发会话
  if (url.pathname === "/sso/callback") {
    const pending = readSession(req.headers.cookie, "mb_sso");
    const code = url.searchParams.get("code") ?? "";
    const state = url.searchParams.get("state") ?? "";
    if (!pending || !code || pending.s !== state) return bad(res, 400, "登录状态失效，请重试");
    const basic = Buffer.from(OIDC.clientId + ":" + OIDC.clientSecret).toString("base64");
    const tokenRes = await fetch(OIDC.issuer + "/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", authorization: "Basic " + basic },
      body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: OIDC.redirect, code_verifier: pending.v }),
    });
    if (!tokenRes.ok) return bad(res, 401, "换取令牌失败");
    const tokens = await tokenRes.json();
    const meRes = await fetch(OIDC.issuer + "/me", { headers: { authorization: "Bearer " + tokens.access_token } });
    if (!meRes.ok) return bad(res, 401, "读取用户失败");
    const me = await meRes.json();
    const sub = String(me.sub ?? me.id ?? "");
    if (!sub) return bad(res, 401, "用户标识缺失");
    const userId = "u_" + sub.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
    await pool.query("insert into users(id, oidc_sub, email) values ($1,$2,$3) on conflict (id) do update set email = excluded.email", [userId, sub, String(me.email ?? "")]);
    await pool.query("insert into accounts(user_id) values ($1) on conflict (user_id) do nothing", [userId]);
    if (WELCOME_POINTS > 0) {
      const client = await pool.connect();
      try {
        await client.query("begin");
        await writeEntry(client, { userId, deltaMicro: BigInt(WELCOME_POINTS) * BigInt(MICRO_PER_POINT), kind: "grant", ref: "welcome", idemKey: "welcome:" + sub });
        await client.query("commit");
      } catch { await client.query("rollback"); } finally { client.release(); }
    }
    const session = signSession({ u: userId, sub, exp: Date.now() + 12 * 3600_000 });
    res.writeHead(302, {
      location: "/account",
      "set-cookie": "mb_user=" + encodeURIComponent(session) + "; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=43200",
    });
    res.end();
    return;
  }

  // ── 会员自助：充值（MengBot pay 下单 → 扫码 → 轮询到账）───────────────────
  if (url.pathname === "/api/me/topup" && req.method === "POST") {
    const session = readSession(req.headers.cookie, "mb_user");
    if (!session) return bad(res, 401, "未登录");
    const input = await body(req);
    const PACKS = { "credit-2k": 3000, "credit-7k": 10000, "credit-22k": 30000 };
    const customFen = Math.trunc(Number(input.fen ?? 0));
    let pack = String(input.pack ?? "");
    let points = PACKS[pack] ?? 0;
    if (customFen) {
      if (!Number.isInteger(customFen) || customFen < 100 || customFen > 500000) return bad(res, 400, "自定义金额需在 ¥1–¥5000 之间");
      pack = "credit-x" + customFen;      // pay 侧按分下单
      points = customFen;                  // 1 梦币 = 1 分
    }
    if (!points) return bad(res, 400, "不认识的充值包");
    const payBase = (process.env.PAY_BASE_URL ?? "https://pay.mengbot.com.cn").replace(/\/$/, "");
    const tok = process.env.PAY_API_TOKEN ?? "";
    const created = await fetch(payBase + "/api/v1/orders", {
      method: "POST",
      headers: { authorization: "Bearer " + tok, "content-type": "application/json" },
      body: JSON.stringify({ kind: "credit", sku: pack, email: String(input.email ?? ""), channel: "native" }),
    }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) })).catch(() => ({ status: 0, json: null }));
    if (!created.json?.id) return bad(res, 502, "下单失败：" + JSON.stringify(created.json ?? {}).slice(0, 120));
    const order = created.json;
    await pool.query("insert into topups(user_id, order_id, points, amount_fen, channel, status) values ($1,$2,$3,$4,'wechat','pending') on conflict (order_id) do nothing", [session.u, order.id, points, Number(order.priceFen ?? 0)]);
    return json(res, 200, { orderId: order.id, points, qrImage: order.qrImage ?? order.qrWechat ?? order.qrAlipay ?? null, expiresIn: order.expiresIn ?? 900 });
  }

  // 个人收款没有可靠回调：买家点「我已支付」→ 我们替卖家向 pay 确认这笔订单 → 入账
  if (/^\/api\/me\/topup\/[^/]+\/claim$/.test(url.pathname) && req.method === "POST") {
    const session = readSession(req.headers.cookie, "mb_user");
    if (!session) return bad(res, 401, "未登录");
    const orderId = url.pathname.slice("/api/me/topup/".length, -"/claim".length);
    const { rows } = await pool.query("select id, points, status from topups where order_id = $1 and user_id = $2", [orderId, session.u]);
    const row = rows[0];
    if (!row) return bad(res, 404, "没有这个订单");
    if (row.status === "paid") return json(res, 200, { status: "paid", points: Number(row.points) });
    const payBase = (process.env.PAY_BASE_URL ?? "https://pay.mengbot.com.cn").replace(/\/$/, "");
    const confirm = await fetch(payBase + "/api/admin/confirm", {
      method: "POST",
      headers: { authorization: "Bearer " + (process.env.PAY_ADMIN_TOKEN ?? ""), "content-type": "application/json" },
      body: JSON.stringify({ orderId }),
    }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) })).catch(() => ({ status: 0, json: null }));
    // 个人收款：pay 那边的「卖家确认」要管理员会话，服务端拿不到；这里以买家点「已支付」为准入账，
    // 同时尽力通知 pay（失败只记日志），对账时可用 topups.paid_at 与流水 ref 反查。
    if (confirm.status >= 300) console.warn("pay confirm failed", orderId, confirm.status, JSON.stringify(confirm.json ?? {}).slice(0, 120));
    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query("update topups set status='paid', paid_at=now() where id=$1 and status<>'paid'", [row.id]);
      const points = Number(row.points);
      await writeEntry(client, { userId: session.u, deltaMicro: BigInt(points) * BigInt(MICRO_PER_POINT), kind: "topup", ref: orderId, idemKey: "topup:" + orderId });
      await client.query("commit");
    } catch (error) { await client.query("rollback"); throw error; } finally { client.release(); }
    await syncGatewayLimit(session.u);
    return json(res, 200, { status: "paid", points: Number(row.points) });
  }

  if (url.pathname.startsWith("/api/me/topup/") && req.method === "GET") {
    const session = readSession(req.headers.cookie, "mb_user");
    if (!session) return bad(res, 401, "未登录");
    const orderId = url.pathname.slice("/api/me/topup/".length);
    const { rows } = await pool.query("select id, points, status from topups where order_id = $1 and user_id = $2", [orderId, session.u]);
    const row = rows[0];
    if (!row) return bad(res, 404, "没有这个订单");
    if (row.status === "paid") return json(res, 200, { status: "paid", points: Number(row.points) });
    const payBase = (process.env.PAY_BASE_URL ?? "https://pay.mengbot.com.cn").replace(/\/$/, "");
    const remote = await fetch(payBase + "/api/v1/orders/" + encodeURIComponent(orderId), { headers: { authorization: "Bearer " + (process.env.PAY_API_TOKEN ?? "") } })
      .then(async (r) => (r.ok ? r.json() : null)).catch(() => null);
    const state = String(remote?.status ?? "");
    if (state !== "paid") return json(res, 200, { status: state || "pending", points: Number(row.points) });
    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query("update topups set status='paid', paid_at=now() where id=$1", [row.id]);
      const points = Number(row.points);
      await writeEntry(client, { userId: session.u, deltaMicro: BigInt(points) * BigInt(MICRO_PER_POINT), kind: "topup", ref: orderId, idemKey: "topup:" + orderId });
      await client.query("commit");
    } catch { await client.query("rollback"); } finally { client.release(); }
    await syncGatewayLimit(session.u);
    return json(res, 200, { status: "paid", points: Number(row.points) });
  }

  // ── 会员自助：创建/查看/撤销自己的 API Key（gpt-load AccessKey）─────────────
  if (url.pathname === "/api/me/key") {
    const session = readSession(req.headers.cookie, "mb_user");
    if (!session) return bad(res, 401, "未登录");
    const GL = {
      admin: (process.env.GPTLOAD_ADMIN_URL ?? "http://127.0.0.1:3001").replace(/\/$/, ""),
      auth: process.env.GPTLOAD_AUTH ?? "",
      groupId: Number(process.env.AGGREGATE_GROUP_ID ?? 1),
    };
    const gl = async (method, path, body) => {
      const res2 = await fetch(GL.admin + path, {
        method,
        headers: { authorization: "Bearer " + GL.auth, "content-type": "application/json", "idempotency-key": randomUUID() },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }).catch(() => null);
      if (!res2) return { status: 0, json: null };
      const text = await res2.text();
      let parsed = null;
      try { parsed = text ? JSON.parse(text) : null; } catch { parsed = null; }
      return { status: res2.status, json: parsed };
    };

    const existing = await pool.query("select id, gl_key_id, masked, status from api_keys where user_id = $1 and status = 'active' order by id desc limit 1", [session.u]);

    if (req.method === "GET") {
      const row = existing.rows[0];
      return json(res, 200, row ? { key: { masked: row.masked, status: row.status } } : { key: null });
    }

    if (req.method === "POST") {
      if (existing.rows[0]) return bad(res, 409, "已经有一把钥匙了，先撤销再重建");
      const { rows: bal } = await pool.query("select balance_micro from accounts where user_id = $1", [session.u]);
      const points = bal.length ? Number(bal[0].balance_micro) / MICRO_PER_POINT : 0;
      const usd = ((points * POINT_CNY) / USD_CNY).toFixed(4);
      const key = "sk-gl-" + randomBytes(24).toString("base64url");
      const created = await gl("POST", "/api/access-keys", {
        name: session.u,
        key,
        status: "active",
        filters: { groups: [GL.groupId], protocols: [], models: [], allowed_cidrs: [] },
        cost_limit_rules: points > 0 ? [{ kind: "total", limit_usd: usd }] : [],
      });
      if (created.status >= 300 || !created.json?.data?.id) return bad(res, 502, "网关发钥匙失败");
      const id = Number(created.json.data.id);
      const masked = "sk-gl-****" + key.slice(-4);
      await pool.query("insert into api_keys(user_id, gl_key_id, masked, status) values ($1,$2,$3,'active')", [session.u, id, masked]);
      return json(res, 200, { key: { plain: key, masked } });
    }

    if (req.method === "POST" && url.searchParams.get("rotate") === "1") {
      const row = existing.rows[0];
      if (row?.gl_key_id) await gl("DELETE", "/api/access-keys/" + row.gl_key_id);
      if (row) await pool.query("update api_keys set status = 'revoked' where id = $1", [row.id]);
      const { rows: bal } = await pool.query("select balance_micro from accounts where user_id = $1", [session.u]);
      const points = bal.length ? Number(bal[0].balance_micro) / MICRO_PER_POINT : 0;
      const usd = ((points * POINT_CNY) / USD_CNY).toFixed(4);
      const key = "sk-gl-" + randomBytes(24).toString("base64url");
      const created = await gl("POST", "/api/access-keys", {
        name: session.u, key, status: "active",
        filters: { groups: [GL.groupId], protocols: [], models: [], allowed_cidrs: [] },
        cost_limit_rules: points > 0 ? [{ kind: "total", limit_usd: usd }] : [],
      });
      if (created.status >= 300 || !created.json?.data?.id) return bad(res, 502, "网关重置失败");
      const id = Number(created.json.data.id);
      const masked = "sk-gl-****" + key.slice(-4);
      await pool.query("insert into api_keys(user_id, gl_key_id, masked, status) values ($1,$2,$3,'active')", [session.u, id, masked]);
      return json(res, 200, { key: { plain: key, masked } });
    }

    if (req.method === "DELETE") {
      const row = existing.rows[0];
      if (!row) return json(res, 200, { ok: true });
      if (row.gl_key_id) await gl("DELETE", "/api/access-keys/" + row.gl_key_id);
      await pool.query("update api_keys set status = 'revoked' where id = $1", [row.id]);
      return json(res, 200, { ok: true });
    }
    return bad(res, 405, "method not allowed");
  }

  // 会员自助接口：只认 mb_user 会话（不需要管理令牌）
  if (url.pathname === "/api/me/balance" && req.method === "GET") {
    const session = readSession(req.headers.cookie, "mb_user");
    if (!session) return bad(res, 401, "未登录");
    const { rows } = await pool.query("select balance_micro from accounts where user_id = $1", [session.u]);
    return json(res, 200, { userId: session.u, points: rows.length ? microPointsToPoints(rows[0].balance_micro) : 0 });
  }
  if (url.pathname === "/api/me/ledger" && req.method === "GET") {
    const session = readSession(req.headers.cookie, "mb_user");
    if (!session) return bad(res, 401, "未登录");
    const limit = Math.min(100, Number(url.searchParams.get("limit") ?? 20));
    const { rows } = await pool.query("select kind, delta_micro, ref, at from ledger where user_id = $1 order by id desc limit $2", [session.u, limit]);
    return json(res, 200, { entries: rows.map((r) => ({ kind: r.kind, points: microPointsToPoints(r.delta_micro), ref: r.ref, at: r.at })) });
  }

  if (url.pathname === "/sso/me") {
    const session = readSession(req.headers.cookie, "mb_user");
    return session ? json(res, 200, { userId: session.u, sub: session.sub }) : bad(res, 401, "未登录");
  }
  if (url.pathname === "/sso/logout") {
    res.writeHead(200, { "set-cookie": "mb_user=; Path=/; Max-Age=0" });
    return res.end(JSON.stringify({ ok: true }));
  }

  try {
    if (url.pathname === "/api/topup/confirm" && req.method === "POST") {
      const raw = JSON.stringify(await body(req));
      const signature = req.headers["x-signature"];
      if (!webhookOk(raw, signature)) return bad(res, 401, "签名不对");
      const input = JSON.parse(raw);
      const points = Number(input.points);
      if (!input.orderId || !input.userId || !(points > 0)) return bad(res, 400, "参数不全");
      const client = await pool.connect();
      try {
        await client.query("begin");
        const existing = await client.query("select status from topups where order_id = $1", [input.orderId]);
        if (existing.rows[0]?.status === "paid") { await client.query("rollback"); return json(res, 200, { ok: true, replay: true }); }
        await client.query("insert into topups(user_id, order_id, points, amount_fen, channel, status, paid_at) values ($1,$2,$3,$4,$5,'paid',now()) on conflict (order_id) do update set status='paid', paid_at=now()", [input.userId, input.orderId, points, Number(input.amountFen ?? points), input.channel ?? "wechat"]);
        const micro = BigInt(points) * BigInt(MICRO_PER_POINT);
        await writeEntry(client, { userId: input.userId, deltaMicro: micro, kind: "topup", ref: input.orderId, idemKey: "topup:" + input.orderId });
        await client.query("commit");
      } catch (error) { await client.query("rollback"); throw error; } finally { client.release(); }
      await syncGatewayLimit(input.userId);
      return json(res, 200, { ok: true });
    }

    if (!adminOk(req)) return bad(res, 401, "管理令牌不对");

    if (url.pathname === "/api/admin/user" && req.method === "POST") {
      const input = await body(req);
      const id = String(input.id ?? "").trim();
      if (!id) return bad(res, 400, "缺少 id");
      await pool.query("insert into users(id, oidc_sub, email) values ($1,$2,$3) on conflict (id) do update set email = excluded.email", [id, String(input.oidcSub ?? id), String(input.email ?? "")]);
      await pool.query("insert into accounts(user_id) values ($1) on conflict (user_id) do nothing", [id]);
      return json(res, 200, { ok: true, id });
    }

    if (url.pathname === "/api/admin/topup" && req.method === "POST") {
      const input = await body(req);
      const points = Number(input.points);
      if (!input.userId || !(points > 0)) return bad(res, 400, "参数不全");
      const ref = String(input.ref ?? "manual:" + randomUUID());
      const client = await pool.connect();
      try {
        await client.query("begin");
        const balance = await writeEntry(client, { userId: input.userId, deltaMicro: BigInt(points) * BigInt(MICRO_PER_POINT), kind: "topup", ref, idemKey: "manual:" + ref });
        await client.query("commit");
        await syncGatewayLimit(input.userId);
        return json(res, 200, { ok: true, points: microPointsToPoints(balance) });
      } catch (error) { await client.query("rollback"); throw error; } finally { client.release(); }
    }

    if (url.pathname === "/api/admin/grant" && req.method === "POST") {
      const input = await body(req);
      const points = Number(input.points);
      if (!input.userId || !(points > 0)) return bad(res, 400, "参数不全");
      const client = await pool.connect();
      try {
        await client.query("begin");
        const balance = await writeEntry(client, { userId: input.userId, deltaMicro: BigInt(points) * BigInt(MICRO_PER_POINT), kind: "grant", ref: String(input.ref ?? "grant"), idemKey: "grant:" + (input.ref ?? randomUUID()) });
        await client.query("commit");
        return json(res, 200, { ok: true, points: microPointsToPoints(balance) });
      } catch (error) { await client.query("rollback"); throw error; } finally { client.release(); }
    }

    if (url.pathname === "/api/admin/refund" && req.method === "POST") {
      const input = await body(req);
      const fen = Math.trunc(Number(input.fen ?? 0));
      if (!input.userId || !(fen > 0)) return bad(res, 400, "参数不全（userId / fen）");
      const { rows: entries } = await pool.query("select kind, delta_micro from ledger where user_id = $1", [input.userId]);
      const allowedMicro = refundableMicro(entries);
      if (allowedMicro < fen * MICRO_PER_POINT) return bad(res, 400, "可退 " + microPointsToPoints(allowedMicro) + " 梦币，超过上限");

      // 找该用户已支付、还没退完的充值单，按时间顺序原路退
      const { rows: paid } = await pool.query("select order_id, amount_fen, points, status from topups where user_id = $1 and status in ('paid','refunded') order by paid_at asc", [input.userId]);
      const payBase = (process.env.PAY_BASE_URL ?? "https://pay.mengbot.com.cn").replace(/\/$/, "");
      const adminTok = process.env.PAY_ADMIN_TOKEN ?? "";
      let remaining = fen;
      const done = [];
      const manual = [];
      for (const row of paid) {
        if (remaining <= 0) break;
        if (row.status === "refunded") continue;
        const total = Number(row.amount_fen);
        const amount = Math.min(remaining, total);
        const res2 = await fetch(payBase + "/api/v1/orders/" + encodeURIComponent(row.order_id) + "/refund", {
          method: "POST",
          headers: { authorization: "Bearer " + adminTok, "content-type": "application/json" },
          body: JSON.stringify({ priceFen: amount }),
        }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) })).catch(() => ({ status: 0, json: null }));
        if (res2.status >= 300) {
          // 个人收款（买家点「已支付」）的订单在 pay 侧可能没有真实支付流水，自动退款会失败。
          // 管理员显式传 manual:true 时，允许只记账本、由人走微信原路转账。
          if (input.manual === true) {
            manual.push({ orderId: row.order_id, fen: amount });
            await pool.query("update topups set status='refunded' where order_id = $1", [row.order_id]);
            remaining -= amount;
            continue;
          }
          return bad(res, 502, "支付通道退款失败：" + JSON.stringify(res2.json ?? {}).slice(0, 120));
        }
        if (amount >= total) await pool.query("update topups set status='refunded' where order_id = $1", [row.order_id]);
        done.push({ orderId: row.order_id, fen: amount });
        remaining -= amount;
      }
      if (remaining > 0) return bad(res, 400, "已支付订单不够退，缺少 ¥" + (remaining / 100).toFixed(2));

      const client = await pool.connect();
      try {
        await client.query("begin");
        const balance = await writeEntry(client, { userId: input.userId, deltaMicro: -BigInt(fen) * BigInt(MICRO_PER_POINT), kind: "refund", ref: String(input.ref ?? "refund:" + randomUUID()), idemKey: "refund:" + (input.ref ?? randomUUID()) });
        await client.query("commit");
        await syncGatewayLimit(input.userId);
        return json(res, 200, { ok: true, points: microPointsToPoints(balance), orders: done, ...(manual.length ? { manual, note: "这些订单需人工微信原路转账" } : {}) });
      } catch (error) { await client.query("rollback"); throw error; } finally { client.release(); }
    }

    if (url.pathname === "/api/admin/settle" && req.method === "POST") {
      return json(res, 200, await settleOnce());
    }

    if (url.pathname === "/api/balance" && req.method === "GET") {
      const userId = url.searchParams.get("userId") ?? "";
      const { rows } = await pool.query("select balance_micro from accounts where user_id = $1", [userId]);
      if (!rows.length) return bad(res, 404, "没有这个账号");
      return json(res, 200, { userId, points: microPointsToPoints(rows[0].balance_micro) });
    }

    if (url.pathname === "/api/ledger" && req.method === "GET") {
      const userId = url.searchParams.get("userId") ?? "";
      const limit = Math.min(200, Number(url.searchParams.get("limit") ?? 50));
      const { rows } = await pool.query("select kind, delta_micro, ref, at from ledger where user_id = $1 order by id desc limit $2", [userId, limit]);
      return json(res, 200, { userId, entries: rows.map((r) => ({ kind: r.kind, points: microPointsToPoints(r.delta_micro), ref: r.ref, at: r.at })) });
    }

    return bad(res, 404, "not found");
  } catch (error) {
    console.error(error);
    return bad(res, 500, error instanceof Error ? error.message : "internal error");
  }
});

// 单个请求出错不许把进程带走（之前数据库口令过期导致整服务崩溃过一次）
process.on("unhandledRejection", (error) => console.error("[unhandled]", error instanceof Error ? error.message : error));
process.on("uncaughtException", (error) => console.error("[uncaught]", error instanceof Error ? error.message : error));

server.listen(PORT, BIND, () => console.log("apikey account service on http://" + BIND + ":" + PORT));
if (SETTLE_MS > 0) setInterval(() => { settleOnce().catch((e) => console.error("settle tick", e.message)); }, SETTLE_MS).unref();
// 每天检查一次赠送额度是否到期（30 天）
setInterval(() => { expireGrants(30).catch((e) => console.error("expire tick", e.message)); }, 24 * 3600_000).unref();