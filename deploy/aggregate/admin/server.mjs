#!/usr/bin/env node
// 独立发钥匙后台（B 模式）：不经过 MengBot 账号，自己管客户、额度、充值。
//
// 设计：
//   · 钥匙值 = HMAC(KEY_SECRET, alias)，可随时重算 —— 充值(patch max_budget)、撤销、查用量都不需要存明文；
//   · 客户元数据（名称/邮箱/撤销状态）落本地 ledger.json，用量仍以网关 Postgres 为准；
//   · 只监听回环，由 Caddy 的 /admin 路径反代；鉴权用 x-admin-token（env ADMIN_TOKEN）。
//
//   GET  /                       管理页（page.html）
//   GET  /api/keys               列表（含已用/额度，人民币）
//   POST /api/keys               { alias,name,email,budgetCny,days } → 返回钥匙一次
//   POST /api/keys/:alias/topup  { cny } 追加额度
//   POST /api/keys/:alias/revoke 撤销（立即失效）
//   GET  /health
import { createHmac, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.ADMIN_PORT ?? 4100);
const ADMIN_TOKEN = process.env.ADMIN_TOKEN ?? "";
const LITELLM_URL = (process.env.LITELLM_ADMIN_URL ?? "http://127.0.0.1:4000").replace(/\/$/, "");
const MASTER = process.env.LITELLM_MASTER_KEY ?? "";
const KEY_SECRET = process.env.KEY_SECRET ?? "";
const RATE = Number(process.env.MB_USD_CNY ?? 7.2) || 7.2;
const MODELS = (process.env.ADMIN_MODELS ?? "mengbot-hunyuan,mengbot-deepseek-flash,mengbot-deepseek-pro,mengbot-qwen-plus,mengbot-qwen-max")
  .split(",").map((m) => m.trim()).filter(Boolean);
const LEDGER = process.env.ADMIN_LEDGER ?? join(HERE, "ledger.json");
const PAGE = readFileSync(join(HERE, "page.html"), "utf8");

if (!ADMIN_TOKEN || !MASTER || !KEY_SECRET) {
  console.error("缺少 ADMIN_TOKEN / LITELLM_MASTER_KEY / KEY_SECRET");
  process.exit(2);
}

const json = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
};
const bad = (res, status, message) => json(res, status, { error: message });

function loadLedger() {
  try { return existsSync(LEDGER) ? JSON.parse(readFileSync(LEDGER, "utf8")) : { keys: {} }; }
  catch { return { keys: {} }; }
}
function saveLedger(ledger) {
  mkdirSync(dirname(LEDGER), { recursive: true });
  writeFileSync(LEDGER, JSON.stringify(ledger, null, 2));
}
const deriveKey = (alias) => "sk-mb-" + createHmac("sha256", KEY_SECRET).update(alias).digest("base64url").slice(0, 40);
const aliasOk = (alias) => /^[a-z0-9][a-z0-9-]{2,39}$/.test(alias);

async function gateway(method, path, body) {
  const response = await fetch(LITELLM_URL + path, {
    method,
    headers: { "content-type": "application/json", authorization: "Bearer " + MASTER },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text.slice(0, 300) }; }
  return { status: response.status, data };
}

function authorized(req) {
  const given = String(req.headers["x-admin-token"] ?? "");
  if (!given || given.length !== ADMIN_TOKEN.length) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(ADMIN_TOKEN));
}

async function readJson(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 32_000) throw new Error("请求体太大");
  }
  try { return raw ? JSON.parse(raw) : {}; } catch { throw new Error("请求体不是 JSON"); }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  if (url.pathname === "/health") return json(res, 200, { ok: true });
  if (url.pathname === "/" || url.pathname === "/index.html") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    return res.end(PAGE);
  }
  if (!authorized(req)) return bad(res, 401, "管理令牌不对");

  try {
    if (url.pathname === "/api/keys" && req.method === "GET") {
      const listed = await gateway("GET", "/key/list?return_full_object=true");
      if (listed.status >= 300) return bad(res, 502, "网关列表失败");
      const ledger = loadLedger();
      const rows = (listed.data?.keys ?? [])
        .filter((k) => String(k.key_alias ?? "").startsWith("mb-"))
        .map((k) => ({
          alias: k.key_alias,
          name: ledger.keys[k.key_alias]?.name ?? "",
          email: ledger.keys[k.key_alias]?.email ?? "",
          revoked: Boolean(ledger.keys[k.key_alias]?.revoked),
          spendCny: Number(k.spend ?? 0) * RATE,
          budgetCny: k.max_budget == null ? null : Number(k.max_budget) * RATE,
          models: k.models ?? [],
          resetAt: k.budget_reset_at ?? null,
        }));
      return json(res, 200, { keys: rows });
    }

    if (url.pathname === "/api/keys" && req.method === "POST") {
      const body = await readJson(req);
      const alias = String(body.alias ?? "").trim().toLowerCase();
      const budgetCny = Number(body.budgetCny ?? 0);
      const days = Math.min(365, Math.max(1, Number(body.days ?? 30)));
      if (!aliasOk(alias)) return bad(res, 400, "别名只能用小写字母、数字、连字符（3–40 位）");
      if (!(budgetCny > 0)) return bad(res, 400, "额度必须大于 0");
      const key = deriveKey(alias);
      const created = await gateway("POST", "/key/generate", {
        key,
        key_alias: alias,
        user_id: alias,
        max_budget: budgetCny / RATE,
        budget_duration: days + "d",
        models: MODELS,
        metadata: { issuer: "mengbot-standalone", name: body.name ?? "", email: body.email ?? "" },
      });
      if (created.status >= 300) return bad(res, 502, "网关发钥匙失败：" + JSON.stringify(created.data).slice(0, 200));
      const ledger = loadLedger();
      ledger.keys[alias] = { name: String(body.name ?? ""), email: String(body.email ?? ""), createdAt: new Date().toISOString(), revoked: false };
      saveLedger(ledger);
      return json(res, 200, { alias, key, budgetCny, days, models: MODELS });
    }

    const topup = /^\/api\/keys\/([a-z0-9-]{3,40})\/topup$/.exec(url.pathname);
    if (topup && req.method === "POST") {
      const alias = topup[1];
      const body = await readJson(req);
      const addCny = Number(body.cny ?? 0);
      if (!(addCny > 0)) return bad(res, 400, "充值金额必须大于 0");
      const key = deriveKey(alias);
      const info = await gateway("GET", "/key/info?key=" + encodeURIComponent(key));
      if (info.status >= 300) return bad(res, 404, "没有这个别名");
      const current = Number(info.data?.info?.max_budget ?? 0);
      const next = current + addCny / RATE;
      const updated = await gateway("POST", "/key/update", { key, max_budget: next });
      if (updated.status >= 300) return bad(res, 502, "网关更新失败：" + JSON.stringify(updated.data).slice(0, 200));
      return json(res, 200, { alias, budgetCny: next * RATE });
    }

    const revoke = /^\/api\/keys\/([a-z0-9-]{3,40})\/revoke$/.exec(url.pathname);
    if (revoke && req.method === "POST") {
      const alias = revoke[1];
      const deleted = await gateway("POST", "/key/delete", { keys: [deriveKey(alias)] });
      const ledger = loadLedger();
      ledger.keys[alias] = { ...(ledger.keys[alias] ?? {}), revoked: true, revokedAt: new Date().toISOString() };
      saveLedger(ledger);
      return json(res, 200, { alias, deleted: deleted.status < 300 });
    }

    return bad(res, 404, "not found");
  } catch (error) {
    return bad(res, 400, error instanceof Error ? error.message : "bad request");
  }
});

const BIND = process.env.ADMIN_BIND ?? "127.0.0.1";
server.listen(PORT, BIND, () => console.log("aggregate admin on http://" + BIND + ":" + PORT));
