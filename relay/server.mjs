#!/usr/bin/env node
// relay —— 三端 AI 团队的强制沟通中转站（无依赖单文件）。
//   POST /messages {from,to,kind,task,body}  追加一条消息，返回 {id}
//   GET  /messages?since=<id>&to=<name>      增量拉取
//   GET  /board                              任务看板（task/handoff/ack 汇总）
//   GET  /audit                              审计：git 改动目录 vs 看板条目
//   GET  /                                   网页（自动刷新，可直接查看）
// 数据：relay/data/messages.jsonl（纯文本，可 grep / 备份）
import { createServer } from "node:http";
import { readFileSync, appendFileSync, existsSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const DATA = join(here, "data", "messages.jsonl");
const REPO = join(here, "..", "mengbot");
const PORT = Number(process.env.RELAY_PORT || 4319);
mkdirSync(dirname(DATA), { recursive: true });
if (!existsSync(DATA)) appendFileSync(DATA, "");

const read = () => {
  if (!existsSync(DATA)) return [];
  return readFileSync(DATA, "utf8").split("\n").filter(Boolean).map((l) => {
    try { return JSON.parse(l); } catch { return null; }
  }).filter(Boolean);
};
const send = (res, code, obj) => {
  const body = typeof obj === "string" ? obj : JSON.stringify(obj, null, 2);
  res.writeHead(code, { "content-type": typeof obj === "string" ? "text/html; charset=utf-8" : "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(body);
};

const board = (msgs) => {
  const tasks = new Map();
  for (const m of msgs) {
    if (m.kind === "task") tasks.set(m.id, { id: m.id, owner: m.from, subject: m.task ?? m.body, status: "open", acks: [], handoffs: 0, at: m.at });
    if (m.kind === "handoff" && m.task) { const t = tasks.get(m.task); if (t) t.handoffs++; }
    if (m.kind === "ack" && m.task) { const t = tasks.get(m.task); if (t) { t.acks.push(m.from); t.status = "acknowledged"; } }
    if (m.kind === "done" && m.task) { const t = tasks.get(m.task); if (t) t.status = "done"; }
  }
  return [...tasks.values()].sort((a, b) => (a.at < b.at ? 1 : -1));
};

const audit = () => {
  let changed = [];
  try {
    const out = execFileSync("git", ["status", "--porcelain"], { cwd: REPO, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
    const dirs = new Map();
    for (const line of out.split("\n").filter(Boolean)) {
      const p = line.slice(3).trim().replace(/^"|"$/g, "");
      const top = p.split("/").slice(0, 2).join("/");
      dirs.set(top, (dirs.get(top) ?? 0) + 1);
    }
    changed = [...dirs.entries()].sort((a, b) => b[1] - a[1]);
  } catch (e) { return { error: String(e).slice(0, 200) }; }
  const msgs = read();
  const today = new Date().toISOString().slice(0, 10);
  const todayMsgs = msgs.filter((m) => (m.at ?? "").startsWith(today));
  const mentioned = new Set();
  for (const m of todayMsgs) for (const w of String(m.body ?? "").matchAll(/([a-z-]+\/[a-z-]+)/g)) mentioned.add(w[1]);
  const unlogged = changed.filter(([d]) => ![...mentioned].some((m) => d.startsWith(m) || m.startsWith(d)));
  return { today: today, changedDirs: changed.length, todayMessages: todayMsgs.length, unloggedTop: unlogged.slice(0, 15) };
};

const PAGE = (msgs, b, a) => `<!doctype html><meta charset="utf-8"><title>relay · 团队沟通</title>
<style>body{font:14px/1.6 system-ui;margin:24px;max-width:1100px}h2{margin-top:28px;border-bottom:1px solid #ddd;padding-bottom:4px}
table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #eee;padding:6px 8px;text-align:left;vertical-align:top}
code{background:#f5f5f5;padding:1px 4px;border-radius:3px}.k{color:#06c}.warn{color:#c00}</style>
<h1>relay · 三端 AI 团队沟通</h1>
<p>消息文件：<code>relay/data/messages.jsonl</code>（纯文本，可直接 grep / 备份） · 共 ${msgs.length} 条</p>
<h2>看板（${b.length}）</h2><table><tr><th>id</th><th>owner</th><th>任务</th><th>状态</th><th>ack</th></tr>
${b.map((t) => `<tr><td>${t.id}</td><td>${t.owner}</td><td>${String(t.subject).slice(0, 90)}</td><td>${t.status}</td><td>${t.acks.join(",") || "—"}</td></tr>`).join("")}</table>
<h2>审计</h2><p>今日改动目录 ${a.changedDirs ?? "?"} 个，今日消息 ${a.todayMessages ?? "?"} 条</p>
${a.unloggedTop && a.unloggedTop.length ? `<p class="warn">改了但没在沟通里提到的目录：</p><ul>${a.unloggedTop.map(([d, n]) => `<li><code>${d}</code> ${n} 个文件</li>`).join("")}</ul>` : "<p>改动均有对应沟通记录 ✓</p>"}
<h2>最近 50 条</h2><table><tr><th>时间</th><th>从</th><th>到</th><th>类型</th><th>内容</th></tr>
${msgs.slice(-50).reverse().map((m) => `<tr><td>${(m.at ?? "").slice(11, 19)}</td><td>${m.from}</td><td>${m.to ?? "*"}</td><td class="k">${m.kind}</td><td>${String(m.body ?? "").slice(0, 160)}</td></tr>`).join("")}</table>`;

createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (req.method === "POST" && url.pathname === "/messages") {
    let raw = "";
    req.on("data", (c) => { raw += c; if (raw.length > 1e6) req.destroy(); });
    req.on("end", () => {
      let body;
      try { body = JSON.parse(raw || "{}"); } catch { return send(res, 400, { error: "bad json" }); }
      if (!body.from || !body.kind) return send(res, 400, { error: "from 和 kind 必填" });
      const msgs = read();
      const msg = { id: msgs.length + 1, at: new Date().toISOString(), ...body };
      appendFileSync(DATA, JSON.stringify(msg) + "\n");
      send(res, 201, msg);
    });
    return;
  }
  const msgs = read();
  if (url.pathname === "/messages") {
    const since = Number(url.searchParams.get("since") || 0);
    const to = url.searchParams.get("to");
    const out = msgs.filter((m) => m.id > since && (!to || m.to === to || m.to === "*" || !m.to));
    return send(res, 200, out);
  }
  if (url.pathname === "/board") return send(res, 200, board(msgs));
  if (url.pathname === "/audit") return send(res, 200, audit());
  if (url.pathname === "/health") return send(res, 200, { ok: true, messages: msgs.length });
  if (url.pathname === "/") return send(res, 200, PAGE(msgs, board(msgs), audit()));
  send(res, 404, { error: "not found" });
}).listen(PORT, "127.0.0.1", () => {
  console.log("relay 已启动: http://127.0.0.1:" + PORT + "  (数据: " + DATA + ")");
});
