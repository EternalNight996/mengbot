#!/usr/bin/env node
// 网关冒烟：验证 LiteLLM 已起来、能列模型、能补全一次。不依赖仓库代码。
// 用法：node smoke.mjs [baseUrl] [key]
const base = (process.argv[2] || process.env.LITELLM_BASE || "http://127.0.0.1:4000").replace(/\/$/, "");
const key = process.argv[3] || process.env.LITELLM_MASTER_KEY || "";
if (!key) {
  console.error("缺少 key：LITELLM_MASTER_KEY 或第二个参数");
  process.exit(2);
}
const headers = { "content-type": "application/json", authorization: `Bearer ${key}` };

const modelsRes = await fetch(`${base}/v1/models`, { headers });
if (!modelsRes.ok) throw new Error(`/v1/models ${modelsRes.status}: ${await modelsRes.text()}`);
const models = (await modelsRes.json()).data.map((m) => m.id);
console.log("models:", models.join(", "));
const model = process.env.LITELLM_SMOKE_MODEL || models[0];
if (!model) throw new Error("网关没有可用模型");

const started = Date.now();
const chatRes = await fetch(`${base}/v1/chat/completions`, {
  method: "POST",
  headers,
  body: JSON.stringify({ model, messages: [{ role: "user", content: "ping" }], max_tokens: 16 }),
});
if (!chatRes.ok) throw new Error(`completion ${chatRes.status}: ${await chatRes.text()}`);
const body = await chatRes.json();
const text = body.choices?.[0]?.message?.content ?? "";
console.log(`completion ok in ${Date.now() - started}ms model=${body.model} usage=${JSON.stringify(body.usage)}`);
console.log("reply:", String(text).slice(0, 120));
