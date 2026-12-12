#!/usr/bin/env node
// 虚拟钥匙管理：给云端发钥匙用，也是运维排障的手。走 LiteLLM 管理端点，需要 master key。
//
//   LITELLM_ADMIN_URL=http://127.0.0.1:4000 LITELLM_MASTER_KEY=sk-... \
//     node keys.mjs create --alias mb-acct123 --user acct123 --budget 30 --days 30 --models mengbot-deepseek-flash,mengbot-qwen-plus
//   node keys.mjs list --user acct123
//   node keys.mjs info --key sk-...
//   node keys.mjs revoke --key sk-...
//
// 约定：alias 用 `mb-<账号ID>`；**--budget 单位是人民币元**（30 = ¥30/月），
// 网关按 MB_USD_CNY（默认 7.2）折美元记账；钥匙只在 create 时返回一次，云端或客户端存好。
const base = (process.env.LITELLM_ADMIN_URL ?? process.env.LITELLM_BASE ?? "http://127.0.0.1:4000").replace(/\/$/, "");
const master = process.env.LITELLM_MASTER_KEY ?? "";
if (!master) { console.error("缺少 LITELLM_MASTER_KEY（网关 master key）"); process.exit(2); }

const [command, ...rest] = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = rest.indexOf("--" + name);
  return i >= 0 ? rest[i + 1] : fallback;
};
const admin = { "content-type": "application/json", authorization: `Bearer ${master}` };
const call = async (method, path, body) => {
  const res = await fetch(base + path, { method, headers: admin, ...(body ? { body: JSON.stringify(body) } : {}) });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  if (!res.ok) { console.error(`${method} ${path} ${res.status}: ${typeof json === "string" ? json : JSON.stringify(json)}`); process.exitCode = 1; return null; }
  return json;
};

if (command === "create") {
  const alias = arg("alias");
  const user = arg("user");
  // --budget 是人民币；网关记美元，换算后写 max_budget
  const budgetCny = Number(arg("budget", "0"));
  const rate = Number(process.env.MB_USD_CNY ?? "7.2");
  const usdRate = Number.isFinite(rate) && rate > 0 ? rate : 7.2;
  const budgetUsd = budgetCny / usdRate;
  const days = Number(arg("days", "30"));
  const models = String(arg("models", "")).split(",").map((m) => m.trim()).filter(Boolean);
  if (!alias || !user || !(budgetCny > 0)) { console.error("用法：create --alias mb-x --user u --budget 30（人民币元） [--days 30] [--models a,b]"); process.exit(2); }
  const created = await call("POST", "/key/generate", {
    key_alias: alias,
    user_id: user,
    max_budget: budgetUsd,
    budget_duration: `${days}d`,
    ...(models.length ? { models } : {}),
    metadata: { issuer: "mengbot-cloud", alias },
  });
  if (created) {
    console.log(JSON.stringify({ alias, key: created.key, budgetCny, budgetUsd: Number(budgetUsd.toFixed(4)), rate: usdRate, days, models }, null, 2));
    console.error("注意：key 只在这里出现一次，交给云端/客户端存好；库里只有哈希与 alias。");
  }
} else if (command === "list") {
  const user = arg("user");
  const query = new URLSearchParams({ return_full_object: "true" });
  if (user) query.set("user_id", user);
  const listed = await call("GET", "/key/list?" + query.toString());
  if (listed) console.log(JSON.stringify(listed, null, 2));
} else if (command === "info") {
  const key = arg("key");
  if (!key) { console.error("用法：info --key sk-..."); process.exit(2); }
  const info = await call("GET", "/key/info?key=" + encodeURIComponent(key));
  if (info) console.log(JSON.stringify(info.info ?? info, null, 2));
} else if (command === "revoke") {
  const key = arg("key");
  if (!key) { console.error("用法：revoke --key sk-..."); process.exit(2); }
  const deleted = await call("POST", "/key/delete", { keys: [key] });
  if (deleted) console.log(JSON.stringify(deleted, null, 2));
} else {
  console.error("命令：create | list | info | revoke（见文件头注释）");
  process.exitCode = 2;
}
