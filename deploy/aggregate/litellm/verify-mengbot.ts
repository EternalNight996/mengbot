#!/usr/bin/env -S node --experimental-strip-types
// 验收：MengBot 真的能通过 LiteLLM 网关对话（不是只验网关本身）。
// 起一个隔离的验证服务器（临时数据目录、假引擎），把 openaiCompat 指向网关，
// 建机器人 → 发一句 → 打印回复与用量。网关必须已在跑。
//
//   node --experimental-strip-types deploy/aggregate/litellm/verify-mengbot.ts
//   LITELLM_BASE=http://10.0.0.5:4000 LITELLM_MASTER_KEY=... node ... verify-mengbot.ts
//
// 退出码 0 = 用网关拿到了回复；1 = 失败（看打印的错误）。
import { launchVerificationServer, runControlMb } from "../../../scripts/control-mengbot.ts";

const gateway = (process.env.LITELLM_BASE ?? "http://127.0.0.1:4000").replace(/\/$/, "");
const key = process.env.LITELLM_MASTER_KEY ?? "";
const model = process.env.LITELLM_SMOKE_MODEL ?? "mengbot-deepseek-flash";
if (!key) {
  console.error("缺少 LITELLM_MASTER_KEY（网关 master_key）");
  process.exit(2);
}

const server = await launchVerificationServer();
const control = (args: string[]) => runControlMb([...args, "--url", server.info.url]) as Promise<any>;
const api = async (method: string, path: string, body?: unknown) => {
  const response = await fetch(`${server.info.url}${path}`, {
    method,
    headers: { "content-type": "application/json", origin: server.info.url },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const result = await response.json() as any;
  if (!response.ok) throw new Error(`${method} ${path} ${response.status}: ${JSON.stringify(result)}`);
  return result;
};

try {
  await api("PATCH", "/api/config", { openaiCompat: { key, url: `${gateway}/v1`, model } });
  const { bot } = await control(["new-bot", "--name", "GatewayProbe"]);
  await control(["set-model", "--bot", bot.id, "--instance", "openaiCompat", "--model", model]);
  await control(["send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", "ping：只回一句 ok"]);
  const waited = await control(["wait", "--bot", bot.id, "--task", bot.activeTaskId, "--timeout", "120"]);
  const { messages } = await api("GET", `/api/threads/${bot.activeTaskId}/messages?limit=50`);
  const reply = messages.filter((m: any) => m.role === "bot" && m.kind === "text").map((m: any) => m.text).at(-1) ?? "";
  const tasks = waited?.target?.tasks ?? waited?.bot?.tasks ?? [];
  const usage = tasks.find((t: any) => t.taskId === bot.activeTaskId)?.usage;
  console.log(JSON.stringify({ gateway, model, server: server.info.url, state: waited?.job?.state, reply, usage }, null, 2));
  if (!reply.trim()) throw new Error("机器人没有产生文本回复");
} finally {
  await server.close();
}
