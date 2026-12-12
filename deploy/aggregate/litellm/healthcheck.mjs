#!/usr/bin/env node
// 网关判活：/health/liveliness 200 且 /v1/models 至少一个模型，否则退出码 1 并可 POST 告警。
// 用法：LITELLM_MASTER_KEY=... node healthcheck.mjs
// 环境：LITELLM_BASE 默认 http://127.0.0.1:4000；ALERT_WEBHOOK 可选；TIMEOUT_MS 默认 5000。
// 退出码走 process.exitCode，不调 process.exit：Windows 上带未关闭连接硬退会触发 libuv 断言。
const base = (process.env.LITELLM_BASE ?? "http://127.0.0.1:4000").replace(/\/$/, "");
const key = process.env.LITELLM_MASTER_KEY ?? "";
const timeout = Number(process.env.TIMEOUT_MS ?? 5000);

const problems = [];
const get = async (path, withKey) => fetch(base + path, {
  headers: withKey ? { authorization: `Bearer ${key}` } : undefined,
  signal: AbortSignal.timeout(timeout),
});

try {
  const alive = await get("/health/liveliness", false);
  if (!alive.ok) problems.push(`liveliness ${alive.status}`);
  if (!key) problems.push("LITELLM_MASTER_KEY 未设置，无法校验模型列表");
  else {
    const models = await get("/v1/models", true);
    if (!models.ok) problems.push(`models ${models.status}`);
    else {
      const list = (await models.json()).data ?? [];
      if (!list.length) problems.push("模型列表为空");
    }
  }
} catch (error) {
  problems.push(`请求失败: ${error instanceof Error ? error.message : String(error)}`);
}

if (!problems.length) {
  console.log(`ok ${base}`);
  process.exitCode = 0;
} else {
  const message = `LiteLLM 网关异常（${base}）：${problems.join("；")}`;
  console.error(message);
  const hook = process.env.ALERT_WEBHOOK;
  if (hook) {
    await fetch(hook, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: message, source: "litellm-healthcheck", at: new Date().toISOString() }),
      signal: AbortSignal.timeout(timeout),
    }).catch(() => {});
  }
  process.exitCode = 1;
}
