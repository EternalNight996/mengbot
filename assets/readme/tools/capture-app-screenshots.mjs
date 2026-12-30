#!/usr/bin/env node
// Rebuild the real-UI README screenshots for MengBot.
//
// What is real: the packaged server bundle (dist-server) and built client (dist) run unchanged in an
// isolated throwaway workspace, driven through the Chrome DevTools Protocol. All buttons, cards,
// bubbles and the unified registry are rendered by the actual application. After each capture, this script
// composites a small dashed "演示工作区 · 演示数据" stamp onto the PNG itself; it is an external disclaimer,
// not a button, badge or any other element of the product UI. Product source and DOM are never modified.
//
// What is demo data: every bot, task, message, model id, price, balance and credential sees only this
// script's loopback catalogue stub and throwaway .tmp workspace. The synthetic keys are deliberately
// invalid-looking demo strings. Conversations are injected illustrative copy, not real agent runs, user
// messages, test results, research findings or growth metrics. Do not present these screenshots as live
// account, billing or vendor data. Nothing under the user's home directory, the installed app or its 8799/8800 ports is read or
// written. Override CHROME_PATH if Chrome/Edge is installed elsewhere.
//
// Run from the repository root after `pnpm build` (dist + dist-server must exist):
//   node assets/readme/tools/capture-app-screenshots.mjs
// Requires the existing pnpm install (for sharp, used only for the post-capture disclaimer stamp).
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../../..");
const WORK = join(ROOT, ".tmp", "readme-v2-capture");
const RUNTIME = join(WORK, "runtime");
const DATA = join(RUNTIME, "data");
const HOME_DIR = join(WORK, "home");
const TMP_DIR = join(RUNTIME, "tmp");
const PROFILE = join(RUNTIME, "chrome-profile");
const OUT = join(ROOT, "assets", "readme", "screenshots");
const ORIGIN = "http://127.0.0.1:8798";
const GATEWAY_PORT = 8796;
const CDP_PORT = 9227;
const TARGET = { width: 1600, height: 900 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...args) => console.log(...args);
const require = createRequire(import.meta.url);
let sharp;
for (const candidate of [join(ROOT, "node_modules/.pnpm/node_modules/sharp"), "sharp"]) { try { sharp = require(candidate); break; } catch {} }
if (!sharp) throw new Error("sharp is required for the external demo-data stamp (expected in the existing pnpm install)");
// External annotation only: dashed outline + plain text in unused bottom-left gutter, away from product controls.
const DEMO_STAMP_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="${TARGET.width}" height="${TARGET.height}"><g><rect x="194" y="853" width="143" height="24" rx="5" fill="#17131f" fill-opacity="0.94" stroke="#c7b8ff" stroke-opacity="0.6" stroke-width="1" stroke-dasharray="2.5 2.5"/><text x="265.5" y="869.2" text-anchor="middle" font-family="Microsoft YaHei, Segoe UI, sans-serif" font-size="11.5" font-weight="500" letter-spacing="0.1" fill="#eee7ff" fill-opacity="0.96">演示工作区 · 演示数据</text></g></svg>`;

// ---------------------------------------------------------------- demo-only loopback catalogue
function createDemoGateway() {
  const base = `http://127.0.0.1:${GATEWAY_PORT}/api/v1`;
  const chatModels = ["deepseek-v4.1-flash", "kimi-k2.7-code", "glm-5.3", "mengbot-deepseek-pro", "qwen3-coder-plus"];
  const ownModels = [{ id: "qwen3-coder-plus", object: "model", owned_by: "demo-local" }, { id: "deepseek-v4.1-flash", object: "model", owned_by: "demo-local" }, { id: "kimi-k2.7-code", object: "model", owned_by: "demo-local" }, { id: "glm-5.3", object: "model", owned_by: "demo-local" }];
  const catalog = { vendors: [{ id: "mengbot", name: "MengBot 聚合模型", capabilities: {
    chat: { base_url: base, model: "deepseek-v4.1-flash", protocol: "openai-chat", auth: "bearer", models: chatModels, note: "演示目录 · 文本对话" },
    decision: { base_url: base, model: "deepseek-v4.1-flash", protocol: "openai-chat", auth: "bearer", models: ["deepseek-v4.1-flash", "glm-5.3"], note: "演示目录 · JSON 判断与提取" },
    image: { base_url: base, model: "seedream-image-v5.0-flash", protocol: "openai-images", auth: "bearer", models: ["seedream-image-v5.0-flash", "hy-image-v3.5-preview", "gpt-image-2"], price: { unit: "image", points: 20, cny: 0.2, chargedOn: "成功响应" }, tiers: [{ id: "economy", label: "经济档", model: "seedream-image-v5.0-flash", points: 20, cny: 0.2 }, { id: "quality", label: "画质档", model: "hy-image-v3.5-preview", points: 25, cny: 0.25 }] },
    video: { base_url: base, model: "seedance-2.0-pro", protocol: "openai-video", auth: "bearer", models: ["seedance-2.0-pro", "kling-v3-pro"], price: { unit: "次", points: 80, cny: 0.8 } },
    realtime: { base_url: base, model: "moss-live-1.0", protocol: "openai-ws", auth: "bearer", models: ["moss-live-1.0", "qwen3-omni-flash-realtime"], price: { unit: "minute", points: 35, cny: 0.35 } },
    tts: { base_url: base, model: "minimax-speech-2.8-hd", protocol: "openai-speech", auth: "bearer", models: ["minimax-speech-2.8-hd", "moss-tts-1.5-flash", "qwen-tts"], voices: [{ id: "female-shaonv", label: "女声·少女" }, { id: "female-wenrou", label: "女声·温柔" }, { id: "male-qingnian", label: "男声·青年" }, { id: "male-wenzhong", label: "男声·沉稳" }], price: { unit: "1k_chars", points: 10, cny: 0.1, chargedOn: "成功响应" } },
    asr: { base_url: base, model: "moss-transcribe-1.0", protocol: "openai-transcribe", auth: "bearer", models: ["moss-transcribe-1.0", "qwen3-asr-flash"], price: { unit: "minute", points: 2, cny: 0.02 } },
  } }] };
  const offer = (modelId, capability, displayName, vendor, price, weight) => ({ modelId, capability, displayName, vendor, available: true, listed: true, sortWeight: weight, price: { priced: true, ...price } });
  const items = [
    offer("deepseek-v4.1-flash", "chat", "DeepSeek V4.1 Flash", "DeepSeek", { retailCny: { input: 0.5, output: 2 } }, 100),
    offer("kimi-k2.7-code", "chat", "Kimi K2.7 Code", "Moonshot AI", { retailCny: { input: 1, output: 4 } }, 90),
    offer("glm-5.3", "chat", "GLM-5.3", "Zhipu AI", { retailCny: { input: 0.8, output: 3 } }, 80),
    offer("mengbot-deepseek-pro", "chat", "DeepSeek Pro", "DeepSeek", { retailCny: { input: 2, output: 8 } }, 70),
    offer("seedream-image-v5.0-flash", "image", "Seedream 5.0 Flash", "ByteDance", { cny: 0.2, unit: "image" }, 100),
    offer("hy-image-v3.5-preview", "image", "Hunyuan Image 3.5", "Tencent", { cny: 0.25, unit: "image" }, 90),
    offer("gpt-image-2", "image", "GPT Image 2", "OpenAI", { cny: 0.3, unit: "image" }, 80),
    offer("seedance-2.0-pro", "video", "Seedance 2.0 Pro", "ByteDance", { cny: 0.8, unit: "次" }, 100),
    offer("kling-v3-pro", "video", "Kling V3 Pro", "Kuaishou", { cny: 0.6, unit: "次" }, 90),
    offer("moss-live-1.0", "realtime", "MOSS Live 1.0", "MOSS", { cny: 0.35, unit: "minute" }, 100),
    offer("qwen3-omni-flash-realtime", "realtime", "Qwen3 Omni Realtime", "Alibaba Qwen", { cny: 0.3, unit: "minute" }, 90),
    offer("minimax-speech-2.8-hd", "tts", "MiniMax Speech 2.8 HD", "MiniMax", { cny: 0.1, unit: "1k_chars" }, 100),
    offer("moss-tts-1.5-flash", "tts", "MOSS TTS 1.5 Flash", "MOSS", { cny: 0.06, unit: "1k_chars" }, 90),
    offer("moss-transcribe-1.0", "asr", "MOSS Transcribe 1.0", "MOSS", { cny: 0.02, unit: "minute" }, 100),
    offer("qwen3-asr-flash", "asr", "Qwen3 ASR Flash", "Alibaba Qwen", { cny: 0.01, unit: "minute" }, 90),
    offer("deepseek-v4.1-flash", "decision", "DeepSeek V4.1 Flash", "DeepSeek", { retailCny: { input: 0.3, output: 0.8 } }, 100),
  ];
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://127.0.0.1"); const future = new Date(Date.now() + 30 * 86400000).toISOString();
    let body = { ok: true, data: {}, items: [], balance: 0 };
    if (u.pathname === "/api/v1/catalog") body = catalog;
    else if (u.pathname === "/api/v1/entitlements") body = { plan: "MengBot 演示工作区", active_until: future, caps: { chat: true, decision: true, image: true, video: true, tts: true, asr: true, realtime: true }, unavailable: [], balance: { dreamcoin: 1280, cny: 128.00 }, period: { used_cny: 12.8, limit_cny: 200, reset_at: future } };
    else if (u.pathname === "/api/v1/usage") body = { items: [{ capability: "chat", requests: 128 }, { capability: "tts", requests: 46 }, { capability: "asr", requests: 31 }] };
    else if (u.pathname === "/api/mb/offers") body = { items };
    else if (/\/models$/.test(u.pathname)) { const rows = u.pathname.includes("/lab/") ? [{ id: "glm-5.3", object: "model", owned_by: "demo-local" }] : u.pathname.includes("/team/") ? [{ id: "qwen3-coder-plus", object: "model", owned_by: "demo-local" }, { id: "deepseek-v4.1-flash", object: "model", owned_by: "demo-local" }] : ownModels; body = { object: "list", data: rows }; }
    else if (u.pathname === "/api/v1/me" || u.pathname === "/api/v1/account") body = { id: "demo-workspace", name: "MengBot 演示工作区" };
    res.writeHead(200, { "content-type": "application/json; charset=utf-8" }); res.end(req.method === "HEAD" ? undefined : JSON.stringify(body));
  });
  return new Promise((resolveServer, reject) => { server.once("error", reject); server.listen(GATEWAY_PORT, "127.0.0.1", () => resolveServer(server)); });
}

// ---------------------------------------------------------------- isolated demo backend
let backend = null; let chrome = null; let gateway = null; let logFd = null;
function killTree(child) { if (!child?.pid) return; if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }); else { try { child.kill("SIGTERM"); } catch {} } }
async function startBackend() {
  const env = { SystemRoot: process.env.SystemRoot, ComSpec: process.env.ComSpec, PATH: process.env.PATH, HOME: HOME_DIR, USERPROFILE: HOME_DIR, TEMP: TMP_DIR, TMP: TMP_DIR, MB_DATA_DIR: DATA, MB_STATIC_DIR: join(ROOT, "dist"), MB_PORT: "8798", MB_WEBHOOK_PORT: "8797", MB_LOOPBACK_TRUST: "owner", MB_SERVER_COMPILE_CACHE: join(RUNTIME, "compile-cache"), MB_ACCOUNT_TOKEN: "demo-account-token-not-real", MB_CAPABILITY_CATALOG_URL: `http://127.0.0.1:${GATEWAY_PORT}/api/v1/catalog`, MB_GATEWAY_HOSTS: "127.0.0.1,localhost" };
  logFd = openSync(join(RUNTIME, "server.log"), "a");
  backend = spawn(process.execPath, [join(ROOT, "dist-server", "desktop-entry.mjs")], { cwd: ROOT, env, stdio: ["ignore", logFd, logFd], windowsHide: true });
  const end = Date.now() + 35000;
  while (Date.now() < end) { if (backend.exitCode !== null) throw new Error("demo backend exited during startup"); try { const r = await fetch(`${ORIGIN}/api/health`, { signal: AbortSignal.timeout(1200) }); if (r.ok) return; } catch {} await sleep(250); }
  throw new Error("demo backend did not become healthy");
}
async function stopBackend() { if (!backend) return; killTree(backend); backend = null; await sleep(1000); }
async function api(method, path, body) { const r = await fetch(ORIGIN + path, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined }); const text = await r.text(); let parsed; try { parsed = JSON.parse(text); } catch { parsed = text; } if (!r.ok) throw new Error(`${method} ${path} -> ${r.status}: ${String(parsed?.error ?? text).slice(0, 300)}`); return parsed; }

function seedConfig() {
  const now = Date.now(); const fixed = (modelId) => ({ mode: "fixed", modelId, updatedAt: now });
  const config = {
    onboarding: { completedAt: "2026-12-19T08:00:00.000Z", version: 1, reelSeen: true, hintsSeen: ["met-chief-v1", "guided-tour-finished-v1", "grok-move-2026-11"] },
    profile: { name: "MengBot 演示团队", aboutMe: "把目标交给团队，把过程留在眼前。" },
    mengbotAccount: { connected: true, userId: "demo-workspace", baseUrl: `http://127.0.0.1:${GATEWAY_PORT}/api/v1`, connectedAt: now, defaultModel: "deepseek-v4.1-flash" },
    instances: {
      mengbotAccount: { driver: "openai-compat", displayName: "MengBot 账号", access: "api", enabled: true, hidden: false, config: { url: `http://127.0.0.1:${GATEWAY_PORT}/api/v1`, apiKeyEnv: "MB_ACCOUNT_TOKEN", exclusiveKeyEnv: true } },
      openaiCompat: { driver: "openai-compat", displayName: "团队自配 · Qwen", access: "api", enabled: true, config: { url: `http://127.0.0.1:${GATEWAY_PORT}/v1/team`, key: "demo-local-key", model: "qwen3-coder-plus" }, extraModels: ["qwen3-omni-realtime"], modelTypes: { "qwen3-omni-realtime": "realtime" } },
      labGateway: { driver: "openai-compat", displayName: "实验室自配 · GLM", access: "api", enabled: true, config: { url: `http://127.0.0.1:${GATEWAY_PORT}/v1/lab`, key: "demo-lab-key", model: "glm-5.3" } },
    },
    tts: { provider: "elevenlabs", key: "demo-elevenlabs-key", voice: "Rachel" },
    transcribe: { provider: "openai-compatible", baseUrl: `http://127.0.0.1:${GATEWAY_PORT}/v1`, key: "demo-asr-key", model: "whisper-1" },
    imageGen: { provider: "openai", enabled: true, chat: true, key: "demo-image-key" },
    videoGen: { enabled: true, protocol: "openai-video", apiKey: "demo-video-key", baseUrl: `http://127.0.0.1:${GATEWAY_PORT}/v1`, model: "seedance-2.0-pro" },
    decider: { provider: "jev", enabled: true, key: "demo-judge-key" },
    ai: { takeover: false, forceTakeover: false, migrationVersion: 1, migratedAt: now, revision: 2, caps: { chat: fixed("mb:deepseek-v4.1-flash"), image: fixed("mb:seedream-image-v5.0-flash"), video: fixed("mb:seedance-2.0-pro"), call: fixed("mb:moss-live-1.0"), tts: fixed("own:elevenlabs"), asr: fixed("own:whisper-1"), judge: fixed("mb:deepseek-v4.1-flash") }, assigned: {}, disabled: [], capsBeforeForce: {}, advanced: { reasoning: "auto", fallbackOrder: ["mengbot", "own", "error"] } },
  };
  mkdirSync(DATA, { recursive: true }); writeFileSync(join(DATA, "config.json"), JSON.stringify(config, null, 2) + "\n");
}

async function createDemoRoster() {
  const before = await api("GET", "/api/bots"); const chief = before.bots.find((b) => b.chiefOfStaff); if (!chief) throw new Error("initial demo bot missing");
  await api("PATCH", `/api/bots/${chief.id}`, { name: "小梦", title: "指挥官", description: "拆解目标、分配任务、跟进交付，让每件事都有回音。", color: "orange", mascotBody: "deer", modelSelection: { instanceId: "mengbotAccount", model: "deepseek-v4.1-flash" } });
  const roster = [
    { name: "阿码", title: "工程师", description: "写代码、修 Bug、跑测试，对交付质量负责。", soul: "务实、严谨，先复现再修复，交付前一定跑测试。", look: { color: "purple", mascotBody: "drop" }, modelSelection: { instanceId: "openaiCompat", model: "qwen3-coder-plus" } },
    { name: "小满", title: "运营", description: "写发布说明、整理反馈、准备上线物料。", soul: "擅长把复杂功能讲清楚，关注用户价值和发布节奏。", look: { color: "pink", mascotBody: "hexagon" }, modelSelection: { instanceId: "labGateway", model: "glm-5.3" } },
    { name: "知夏", title: "客服", description: "回答常见问题，整理工单，把用户声音带回团队。", soul: "耐心、温和，回答简洁准确，重视用户感受。", look: { color: "red", mascotBody: "squircle" }, modelSelection: { instanceId: "mengbotAccount", model: "deepseek-v4.1-flash" } },
    { name: "明理", title: "研究员", description: "查资料、读文档、对比方案，给出有依据的结论。", soul: "客观、好奇，先查证再下结论，输出结构化洞察。", look: { color: "blue", mascotBody: "capsule" }, modelSelection: { instanceId: "openaiCompat", model: "deepseek-v4.1-flash" } },
  ];
  for (const entry of roster) { const made = await api("POST", "/api/bots", { name: entry.name, title: entry.title, description: entry.description, soul: entry.soul, modelSelection: entry.modelSelection }); const id = made.bot?.id; if (!id) throw new Error(`bot creation returned no id for ${entry.name}`); await api("PATCH", `/api/bots/${id}`, entry.look); }
  const after = await api("GET", "/api/bots"); const ids = Object.fromEntries(after.bots.map((b) => [b.name, b.id]));
  const created = await api("POST", "/api/groups", { name: "新品发布作战室", memberIds: [ids["小梦"], ids["阿码"], ids["小满"], ids["知夏"], ids["明理"]], leadBotId: ids["小梦"], setup: { defaultResponder: { kind: "mentions" }, bulletin: "本周目标：完成新版本发布。小梦统筹节奏，阿码保障质量，小满准备发布物料，知夏同步用户关注点，明理整理竞品参考。" } });
  if (!created.group?.threadId) throw new Error("demo room creation failed");
}

function seedTranscripts() {
  const bots = JSON.parse(readFileSync(join(DATA, "bots.json"), "utf8")); const groups = JSON.parse(readFileSync(join(DATA, "groups.json"), "utf8")); const byName = Object.fromEntries(bots.map((b) => [b.name, b]));
  const today = new Date(); const at = (h, m, s = 0) => new Date(today.getFullYear(), today.getMonth(), today.getDate(), h, m, s).getTime();
  const db = new DatabaseSync(join(DATA, "messages.db")); db.exec("PRAGMA busy_timeout=5000");
  const insert = db.prepare("INSERT INTO messages (thread_id,id,at,role,kind,text,json) VALUES (?,?,?,?,?,?,?)"); const state = db.prepare("INSERT INTO thread_state (thread_id,active_leaf_id) VALUES (?,?) ON CONFLICT(thread_id) DO UPDATE SET active_leaf_id=excluded.active_leaf_id");
  function seedThread(threadId, lines) { db.prepare("DELETE FROM messages WHERE thread_id=?").run(threadId); db.prepare("DELETE FROM thread_state WHERE thread_id=?").run(threadId); let parentId = null; let lastAt = 0; for (const line of lines) { const msg = { id: randomUUID(), at: line.at, parentId, role: line.role, kind: "text", text: line.text, ...(line.from ? { from: line.from } : {}) }; insert.run(threadId, msg.id, msg.at, msg.role, msg.kind, msg.text, JSON.stringify(msg)); parentId = msg.id; lastAt = msg.at; } state.run(threadId, parentId); return lastAt; }
  // Illustrative coordination copy only. Deliberately contains no test counts, pass rates, percentages, sample sizes,
  // customer totals, growth figures, performance claims or real research findings; none of these were run or measured.
  const convos = {
    小梦: { title: "新版本发布统筹", lines: [
      { at: at(7, 10, 12), role: "user", text: "新版本明天发布，帮我盯一下各条线的准备情况。" },
      { at: at(7, 10, 48), role: "bot", text: "收到，我来统筹。请各岗位同步进展与风险。\n\n- 阿码（工程师）：确认登录校验修复与回归验收\n- 小满（运营）：审阅发布说明与上线物料\n- 知夏（客服）：核对高频问题与回复草稿\n- 明理（研究员）：复核竞品差异要点\n\n对外发布前统一由我们验收。" },
    ] },
    阿码: { title: "修复登录校验", lines: [
      { at: at(7, 12, 6), role: "user", text: "登录校验偶尔失败，帮忙排查并补上回归测试。" },
      { at: at(7, 13, 24), role: "bot", text: "登录校验的竞态已修复，回归用例已补，结果待验收。\n\n根因是令牌刷新与表单提交之间存在竞态；修复后同一会话的刷新请求会去重，过期令牌自动重试。请安排复核后再进入发布窗口。" },
    ] },
    小满: { title: "撰写发布说明", lines: [
      { at: at(7, 14, 2), role: "user", text: "给新版本写一版发布说明，语气轻松一点。" },
      { at: at(7, 16, 38), role: "bot", text: "发布说明初稿已完成，请审阅口径与措辞。\n\n标题暂定《MengBot 新版本：把模型选择权交还给你》，内容围绕体验升级展开：\n- 统一模型路由：常用能力集中配置\n- 独立语音槽：朗读与语音输入分别选择\n- 自配模型注册表：模型来源与状态更清楚\n\n配图稍后补上。" },
    ] },
    知夏: { title: "整理回复草稿", lines: [
      { at: at(7, 17, 5), role: "user", text: "整理一下近期用户常问的问题。" },
      { at: at(7, 19, 42), role: "bot", text: "已整理本周高频问题与回复草稿，待你确认。\n\n目前大家比较关心：\n- 旧配置如何平滑迁移\n- 自配语音为什么没有声音\n- 如何只为某项能力指定模型\n- 机器人之间如何分工协作\n- 桌面端与手机如何同步\n\n每条都附了简短答复，可直接补进发布说明的 FAQ。" },
    ] },
    明理: { title: "整理竞品差异要点", lines: [
      { at: at(7, 20, 11), role: "user", text: "对比一下最近的同类产品更新，给我们一些发布建议。" },
      { at: at(7, 22, 56), role: "bot", text: "已整理竞品差异要点，供发布说明参考。\n\n近期同类产品多在强调多模型聚合，但把朗读与语音输入拆成独立槽位的做法并不常见。建议围绕「统一选择，灵活自配」讲清差异化，不引用未经核实的数据做宣传。" },
    ] },
  };
  for (const bot of bots) { const c = convos[bot.name]; if (!c) continue; const lastAt = seedThread(bot.threadId, c.lines); bot.tasks = bot.tasks?.length ? bot.tasks.map((t, i) => i === 0 ? { ...t, title: c.title, updatedAt: lastAt, lastThreadOrderAt: lastAt, unread: false } : t) : [{ threadId: bot.threadId, title: c.title, createdAt: lastAt, updatedAt: lastAt, resumeCursors: {}, unread: false, lastThreadOrderAt: lastAt }]; bot.unread = false; }
  writeFileSync(join(DATA, "bots.json"), JSON.stringify(bots, null, 2));
  const group = groups.find((g) => g.name === "新品发布作战室"); if (!group) throw new Error("demo room missing before transcript seed");
  const member = (name) => { const b = byName[name]; return { botId: b.id, name: b.name, color: b.color }; };
  // The same neutral demo copy shown in the room screenshots. No test counts, pass rates, percentages, sample sizes,
  // customer totals, growth statistics, promised deadlines or measured outcomes appear here or in derived previews.
  const roomLines = [
    { at: at(7, 25, 0), role: "user", text: "新版本明天上线。请各岗位同步准备进展，有风险现在提。" },
    { at: at(7, 25, 32), role: "bot", from: member("小梦"), text: "收到。发布节奏按计划推进：先冻结代码，再灰度放量。请阿码先报质量，小满同步说明。" },
    { at: at(7, 26, 28), role: "bot", from: member("阿码"), text: "登录校验的竞态已修复，回归用例已补，结果待验收。" },
    { at: at(7, 27, 25), role: "bot", from: member("小满"), text: "发布说明初稿已完成，请审阅口径与措辞。重点呈现统一模型路由，以及朗读与语音输入可分别配置的体验。" },
    { at: at(7, 28, 25), role: "bot", from: member("明理"), text: "已整理竞品差异要点，供发布说明参考。建议把「统一模型选择」作为主线，语音能力的独立配置可以作为差异化重点。" },
    { at: at(7, 29, 30), role: "bot", from: member("知夏"), text: "已整理本周高频问题与回复草稿，待你确认。用户比较关心旧配置迁移，以及如何选择自配语音服务。" },
    { at: at(7, 30, 30), role: "bot", from: member("小梦"), text: "好，请继续推进；对外发布前统一由我们验收。阿码负责质量确认，小满完善发布说明，知夏核对回复口径，明理复核参考依据。" },
  ];
  const roomLast = seedThread(group.threadId, roomLines); group.tasks = group.tasks?.length ? group.tasks.map((t, i) => i === 0 ? { ...t, title: "新版本发布准备", updatedAt: roomLast } : t) : group.tasks; group.unread = false; writeFileSync(join(DATA, "groups.json"), JSON.stringify(groups, null, 2));
  // Guard the source copy itself: the illustrative dialogue must stay free of digits, percentages and fabricated evidence.
  const demoCopy = [...Object.values(convos).flatMap((c) => c.lines.map((l) => l.text)), ...roomLines.map((l) => l.text), group.bulletin];
  const suspicious = demoCopy.filter((text) => /[0-9０-９%％]|通过率|测试通过|全量测试|声量上涨|典型问答|Top\s*\d/i.test(text));
  if (suspicious.length) throw new Error("demo dialogue contains quantified evidence or a digit: " + suspicious[0]);
  db.exec("PRAGMA wal_checkpoint(TRUNCATE)"); db.close();
}

// ---------------------------------------------------------------- tiny CDP client
class CDP {
  constructor(wsUrl) { this.wsUrl = wsUrl; this.seq = 0; this.pending = new Map(); }
  async open() { this.ws = new WebSocket(this.wsUrl); await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error("CDP open timeout")), 8000); this.ws.onopen = () => { clearTimeout(t); res(); }; this.ws.onerror = () => { clearTimeout(t); rej(new Error("CDP websocket error")); }; }); this.ws.onmessage = (event) => { const m = JSON.parse(event.data); if (!m.id) return; const p = this.pending.get(m.id); if (!p) return; this.pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); }; return this; }
  send(method, params = {}, timeout = 20000) { const id = ++this.seq; return new Promise((resolve, reject) => { const timer = setTimeout(() => { this.pending.delete(id); reject(new Error("CDP timeout " + method)); }, timeout); this.pending.set(id, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async evaluate(expression, timeout = 20000) { const r = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true }, timeout); if (r.exceptionDetails) throw new Error("evaluate: " + (r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)); return r.result.value; }
  async waitFor(expression, timeout = 20000) { const end = Date.now() + timeout; for (;;) { try { if (await this.evaluate(expression)) return true; } catch {} if (Date.now() > end) throw new Error("waitFor timeout: " + expression); await sleep(200); } }
  async navigate(url, settle = 1200) { await this.send("Page.navigate", { url }, 10000); await sleep(300); const u = new URL(url); await this.waitFor(`location.origin === ${JSON.stringify(u.origin)} && document.readyState === "complete"`); await sleep(settle); }
  async screenshot(path) { const r = await this.send("Page.captureScreenshot", { format: "png", fromSurface: true, captureBeyondViewport: false }, 30000); writeFileSync(path, Buffer.from(r.data, "base64")); }
  async close() { try { this.ws.close(); } catch {} if (this.targetId) { try { await fetch(`http://127.0.0.1:${CDP_PORT}/json/close/${this.targetId}`); } catch {} } }
}
async function openPage() { const target = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/new?about:blank`, { method: "PUT" })).json(); const c = await new CDP(target.webSocketDebuggerUrl).open(); c.targetId = target.id; await c.send("Page.enable"); await c.send("Runtime.enable"); await c.send("Emulation.setDeviceMetricsOverride", { width: TARGET.width, height: TARGET.height, deviceScaleFactor: 1, mobile: false }); return c; }
async function launchChrome() {
  const exe = [process.env.CHROME_PATH, "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].filter(Boolean).find((p) => existsSync(p)); if (!exe) throw new Error("Chrome/Edge not found; set CHROME_PATH");
  const args = [`--remote-debugging-port=${CDP_PORT}`, "--remote-allow-origins=*", `--user-data-dir=${PROFILE}`, "--headless=new", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync", "--disable-background-networking", "--disable-component-update", "--window-size=1600,900", "--force-device-scale-factor=1", "--hide-scrollbars", "--lang=zh-CN", "--accept-lang=zh-CN", "about:blank"];
  chrome = spawn(exe, args, { stdio: "ignore", windowsHide: true });
  for (let i = 0; i < 120; i++) { try { const v = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`)).json(); if (v.webSocketDebuggerUrl) return; } catch {} await sleep(150); } throw new Error("headless browser did not open its debugging port");
}
async function pairBrowser() {
  const minted = await api("POST", "/api/auth/pairing", { label: "README screenshot capture browser", scopes: ["admin", "client"] }); if (!minted.code) throw new Error("could not mint demo pairing code");
  const cdp = await openPage(); try { await cdp.navigate(`${ORIGIN}/pair#code=${encodeURIComponent(minted.code)}`, 1500); const ok = await cdp.evaluate("(()=>{const b=Array.from(document.querySelectorAll('button')).find(b=>b.innerText.trim()==='连接'); if(!b)return false;b.click();return true;})()"); if (!ok) throw new Error("pairing button missing"); await cdp.waitFor("location.origin === 'http://127.0.0.1:8798' && document.body.innerText.includes('收件箱')", 18000); } finally { await cdp.close(); }
  const session = await fetch(`${ORIGIN}/api/auth/session`); if (!session.ok) throw new Error("browser pairing did not settle");
}

// ---------------------------------------------------------------- capture real UI
function pngSize(path) { const b = readFileSync(path); if (b.toString("ascii", 1, 4) !== "PNG") throw new Error("not PNG: " + path); return { width: b.readUInt32BE(16), height: b.readUInt32BE(20), bytes: statSync(path).size }; }
async function stampDemoNotice(path) {
  // The stamp is composited after Chrome has captured the untouched real UI. It is intentionally dashed and sits in a blank
  // gutter, so it reads as an external disclaimer rather than a product control. Output stays opaque sRGB PNG.
  const stamped = await sharp(path).composite([{ input: Buffer.from(DEMO_STAMP_SVG) }]).png({ compressionLevel: 9, adaptiveFiltering: true, effort: 10 }).toBuffer();
  writeFileSync(path, stamped);
}
async function save(cdp, name) { const path = resolve(OUT, name); await cdp.screenshot(path); await stampDemoNotice(path); const info = pngSize(path); if (info.width !== TARGET.width || info.height !== TARGET.height) throw new Error(`unexpected dimensions for ${name}`); const meta = await sharp(path).metadata(); if (meta.hasAlpha || meta.width !== TARGET.width || meta.height !== TARGET.height) throw new Error(`unexpected encoded PNG for ${name}`); log(`  ${name.padEnd(28)} ${info.width}x${info.height}  ${info.bytes} bytes  (external demo-data stamp included)`); }
async function dismissInstall(cdp) { for (let i = 0; i < 2; i++) { const hit = await cdp.evaluate("(()=>{const b=Array.from(document.querySelectorAll('button')).find(b=>b.innerText.trim()==='关闭'&&b.offsetParent!==null); if(!b)return false;b.click();return true;})()"); if (!hit) break; await sleep(250); } }
async function setAdvanced(cdp, value) { const p = await openPage(); try { await p.navigate(ORIGIN + "/", 1800); await p.evaluate(`localStorage.setItem("mengbot-advanced-mode","${value}")`); } finally { await p.close(); } }
async function openAI(cdp) {
  await cdp.navigate(ORIGIN + "/", 2400); await dismissInstall(cdp);
  await cdp.evaluate("(()=>{const e=Array.from(document.querySelectorAll('[data-sidebar-bot-row]')).find(e=>e.innerText.trim().startsWith('小满')); if(e)e.click();})()"); await sleep(900);
  for (const label of ["MengBot 演示团队", "设置", "AI"]) { const ok = await cdp.evaluate(`(()=>{const b=Array.from(document.querySelectorAll('button')).filter(b=>b.innerText.trim()===${JSON.stringify(label)}||b.getAttribute('aria-label')===${JSON.stringify(label)}).at(-1); if(!b)return false;b.click();return true;})()`); if (!ok) throw new Error("control not found: " + label); await sleep(label === "AI" ? 4500 : 1000); }
  const text = await cdp.evaluate("document.querySelector('[role=dialog]')?.innerText||''"); if (!text.includes("MengBot 聚合模型") || !text.includes("已连接") || !text.includes("朗读 / 语音合成")) throw new Error("AI settings did not hydrate with the demo catalog");
}
async function capture() {
  await setAdvanced(null, "0");
  log("Capturing AI routing and unified registry...");
  { const cdp = await openPage(); try { await openAI(cdp);
      // The home summary has a known copy glitch in this build ("已获取 {18} 个模型"). Scroll the real pane down just enough
      // that the complete self-model card starts at the top of the viewport: the glitch line moves out of view while all
      // seven fixed capability rows (5 aggregate + 2 self-configured) stay fully visible. No DOM, CSS or product code is altered.
      const routingView = await cdp.evaluate("(()=>{const dlg=document.querySelector('[role=dialog]'); const pane=Array.from(dlg.querySelectorAll('*')).find(e=>e.scrollHeight>e.clientHeight+40&&['auto','scroll'].includes(getComputedStyle(e).overflowY)); const card=Array.from(dlg.querySelectorAll('button')).find(b=>b.innerText.trim().startsWith('自配模型')); if(!pane||!card)return null; let pr=pane.getBoundingClientRect(); pane.scrollTop += card.getBoundingClientRect().top-pr.top-10; pr=pane.getBoundingClientRect(); const leaf=Array.from(dlg.querySelectorAll('*')).filter(e=>e.children.length===0); const placeholder=leaf.find(e=>e.textContent.includes('{18}')); const glitchRect=placeholder?.getBoundingClientRect(); const labels=['语言与对话','图片','视频','通话','朗读 / 语音合成','语音输入 / 录音转写','判断与提取']; const rows=labels.map(label=>{const el=Array.from(dlg.querySelectorAll('button')).find(b=>b.innerText.trim().startsWith(label)); const r=el?.getBoundingClientRect(); return r?{label,top:Math.round(r.top),bottom:Math.round(r.bottom),visible:r.top>=pr.top-1&&r.bottom<=pr.bottom+1}:{label,visible:false};}); return {scrollTop:Math.round(pane.scrollTop),pane:{top:Math.round(pr.top),bottom:Math.round(pr.bottom)},glitchHidden:!glitchRect||glitchRect.bottom<=pr.top||glitchRect.top>=pr.bottom,rows};})()");
      await sleep(800); log("  routing view:", JSON.stringify(routingView)); if (!routingView?.glitchHidden || routingView.rows.length !== 7 || routingView.rows.some(r=>!r.visible)) throw new Error("model-routing composition did not show all seven rows with the summary glitch out of view"); await save(cdp, "model-routing.png");
      const ok = await cdp.evaluate("(()=>{const b=Array.from(document.querySelectorAll('[role=dialog] button')).find(b=>b.innerText.trim().startsWith('自配模型')); if(!b)return false;b.click();return true;})()"); if (!ok) throw new Error("self-model entry not found"); await sleep(3600);
      const info = await cdp.evaluate("(()=>{const reg=document.querySelector('[data-self-model-registry]'); if(!reg)return null; const pane=reg.closest('[class*=overflow-y-auto]'); const rr=reg.getBoundingClientRect(); const pr=pane.getBoundingClientRect(); pane.scrollTop += rr.top - pr.top - 10; const list=reg.querySelector('[data-self-model-list]'); list.scrollTop=260; return {rows:list.children.length,ready:reg.querySelectorAll('[data-self-model-status=ready]').length,types:reg.querySelectorAll('[data-self-model-count]').length};})()"); log("  registry view:", JSON.stringify(info)); if (!info || info.rows !== 9 || info.ready !== 9 || info.types !== 8) throw new Error("unexpected self-model registry"); await sleep(700); await save(cdp, "self-models.png"); } finally { await cdp.close(); } }
  log("Capturing independent speech routing and TTS pricing...");
  { const cdp = await openPage(); try { await openAI(cdp); const ok = await cdp.evaluate("(()=>{const b=Array.from(document.querySelectorAll('[role=dialog] button')).find(b=>b.innerText.trim().startsWith('朗读 / 语音合成')); if(!b)return false;b.click();return true;})()"); if (!ok) throw new Error("TTS card not found"); await sleep(1900);
      await cdp.evaluate("(()=>{const d=document.querySelector('[data-ai-capability-config]'); if(d&&!d.open)d.querySelector('summary').click();})()"); await sleep(1800);
      const scrollPane = "(()=>{const p=Array.from(document.querySelectorAll('[role=dialog] *')).find(e=>e.scrollHeight>e.clientHeight+40&&['auto','scroll'].includes(getComputedStyle(e).overflowY)); return p;})()";
      await cdp.evaluate(`(()=>{const p=${scrollPane}; p.scrollTop=845; return p.scrollTop})()`); await sleep(700); const shown = await cdp.evaluate("document.querySelector('[role=dialog]').innerText"); if (!shown.includes("音色：Rachel") || !shown.includes("¥0.35/minute")) throw new Error("speech routing details missing"); await save(cdp, "voice-settings.png");
      await cdp.evaluate(`(()=>{const p=${scrollPane}; p.scrollTop=0; return p.scrollTop})()`); await sleep(700); await save(cdp, "voice-pricing.png"); } finally { await cdp.close(); } }
  async function roomShot(name, advanced) { await setAdvanced(null, advanced); const cdp = await openPage(); try { await cdp.navigate(ORIGIN + "/", 2600); await dismissInstall(cdp); const ok = await cdp.evaluate("(()=>{const e=document.querySelector('[data-sidebar-group-row]'); if(!e)return false;(e.querySelector('button')||e).click();return true;})()"); if (!ok) throw new Error("demo room missing in sidebar"); await sleep(2000); await dismissInstall(cdp); await sleep(900); await dismissInstall(cdp); const txt = await cdp.evaluate("document.body.innerText"); if (!txt.includes("回归用例已补，结果待验收") || !txt.includes("对外发布前统一由我们验收")) throw new Error("demo room transcript not rendered"); const forbidden = ["12 个回归用例", "486 / 486", "486/486", "声量上涨", "38%", "Top 5", "6 个典型问答", "21:00", "20:00", "10:00", "v2.4"]; if (forbidden.some((phrase) => txt.includes(phrase))) throw new Error("invented metric or deadline leaked into room UI"); const rows = await cdp.evaluate("document.querySelectorAll('[data-message-id]').length"); if (rows !== 7) throw new Error("expected seven real room message rows, got " + rows); await save(cdp, name); } finally { await cdp.close(); } }
  log("Capturing the real multi-bot room...");
  await roomShot("team-chat.png", "0");
  await roomShot("team-room-advanced.png", "1");
  await setAdvanced(null, "0");
}

async function cleanup() {
  try { killTree(chrome); } catch {} chrome = null;
  try { if (backend) await stopBackend(); } catch {}
  if (logFd !== null) { try { const { closeSync } = await import("node:fs"); closeSync(logFd); } catch {} logFd = null; }
  if (gateway) { try { await new Promise((r) => gateway.close(r)); } catch {} gateway = null; }
  await sleep(700);
  try { if (existsSync(WORK) && resolve(WORK) === join(ROOT, ".tmp", "readme-v2-capture")) rmSync(WORK, { recursive: true, force: true, maxRetries: 12, retryDelay: 300 }); } catch (error) { console.warn("cleanup note:", error.message); }
}

async function main() {
  for (const required of [join(ROOT, "dist", "index.html"), join(ROOT, "dist-server", "desktop-entry.mjs")]) if (!existsSync(required)) throw new Error("build output missing: " + required + " (run pnpm build first)");
  if (resolve(WORK) !== join(ROOT, ".tmp", "readme-v2-capture")) throw new Error("unsafe demo workspace path");
  rmSync(WORK, { recursive: true, force: true }); for (const dir of [RUNTIME, DATA, HOME_DIR, TMP_DIR, PROFILE, OUT]) mkdirSync(dir, { recursive: true });
  log("Starting demo-only catalogue on 127.0.0.1:8796..."); gateway = await createDemoGateway();
  log("Booting packaged demo backend on 127.0.0.1:8798 (throwaway HOME/data)..."); await startBackend(); await stopBackend(); seedConfig(); await startBackend(); await sleep(1800);
  log("Creating five demo roles and a real multi-bot room through the API..."); await createDemoRoster(); await stopBackend(); seedTranscripts(); await startBackend(); await sleep(1400);
  const models = await api("GET", "/api/ai-models"); const available = ["chat", "image", "video", "call", "judge"].every((k) => (models.capabilities[k] ?? []).length > 0) && models.capabilities.voice.tts.length > 0 && models.capabilities.voice.asr.length > 0; if (!available) throw new Error("demo catalogue did not populate every AI capability");
  const registry = await api("GET", "/api/self-models"); if (registry.models.length !== 9 || registry.models.some((m) => !m.ready)) throw new Error("demo registry is not fully ready");
  log("Launching isolated headless browser and pairing with the demo instance..."); await launchChrome(); await pairBrowser();
  log("Saving real-UI captures to assets/readme/screenshots:"); await capture();
  log("Done. All six PNGs are 1600x900 opaque real-UI captures with illustrative demo data and an external dashed disclaimer stamp.");
}

main().catch((error) => { console.error("capture failed:", error.message ?? error); process.exitCode = 1; }).finally(async () => { await cleanup(); });