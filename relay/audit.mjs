#!/usr/bin/env node
// audit.mjs —— 主管每日审计：把「今天改了哪些目录」和「沟通记录里提到了什么」对起来。
// 用法: node relay/audit.mjs [--repo mengbot] [--json] [--write]
import { readFileSync, existsSync, writeFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const repo = join(here, "..", args.includes("--repo") ? args[args.indexOf("--repo") + 1] : "mengbot");
const DATA = join(here, "data", "messages.jsonl");

const msgs = existsSync(DATA)
  ? readFileSync(DATA, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean)
  : [];

const status = execFileSync("git", ["status", "--porcelain"], { cwd: repo, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 })
  .split("\n").filter(Boolean).map((l) => l.slice(3).trim().replace(/^"|"$/g, ""));

const dirs = new Map();
for (const p of status) {
  const top = p.split("/").slice(0, 2).join("/");
  dirs.set(top, (dirs.get(top) ?? 0) + 1);
}

const today = new Date().toISOString().slice(0, 10);
const todayMsgs = msgs.filter((m) => String(m.at ?? "").startsWith(today));
const mentioned = new Set();
for (const m of todayMsgs) for (const w of String(m.body ?? "").matchAll(/([a-z][a-z0-9-]*\/[a-z][a-z0-9-]*)/g)) mentioned.add(w[1]);

const reported = [...dirs.entries()].filter(([d]) => [...mentioned].some((m) => d.startsWith(m) || m.startsWith(d)));
const reportedDirs = new Set(reported.map(([d]) => d));
const unlogged = [...dirs.entries()].filter(([d]) => !reportedDirs.has(d)).sort((a, b) => b[1] - a[1]);

const report = {
  date: today,
  changedDirs: dirs.size,
  changedFiles: status.length,
  todayMessages: todayMsgs.length,
  byKind: todayMsgs.reduce((acc, m) => ((acc[m.kind] = (acc[m.kind] ?? 0) + 1), acc), {}),
  reported: reported.length,
  unlogged: unlogged.slice(0, 20),
};

if (args.includes("--json")) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log("=== relay 审计 " + today + " ===");
  console.log("改动：" + report.changedFiles + " 个文件 / " + report.changedDirs + " 个目录");
  console.log("今日沟通：" + report.todayMessages + " 条 " + JSON.stringify(report.byKind));
  console.log("有沟通记录的目录：" + report.reported + " / " + report.changedDirs);
  if (unlogged.length) {
    console.log("\n⚠ 改了但沟通里没提到（前 20）：");
    for (const [d, n] of unlogged.slice(0, 20)) console.log("  " + String(d).padEnd(34) + n + " 文件");
  } else {
    console.log("\n✓ 所有改动都有对应沟通记录");
  }
}

if (args.includes("--write")) {
  const outDir = join(here, "reports");
  mkdirSync(outDir, { recursive: true });
  const f = join(outDir, "audit-" + today + ".json");
  writeFileSync(f, JSON.stringify(report, null, 2) + "\n", "utf8");
  console.log("\n已写日报：" + f);
}
