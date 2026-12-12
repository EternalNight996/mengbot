#!/usr/bin/env node
// run-tests-chunked.mjs —— 域的测试清单分块跑 vitest。
// 为什么分块：Windows 命令行上限 32767 字符，client 域 900+ 条路径一次性传给 spawnSync 会 ENAMETOOLONG，
// 原 run-tests.mjs 在这种规模下静默失败（stdout 空、exit 1）。
// 用法: node refactor/run-tests-chunked.mjs --domain client --repo mengbot [--chunk 120]
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const pick = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback;
const repo = path.resolve(pick("--repo", "mengbot"));
const domain = pick("--domain", "client");
const chunkSize = Number(pick("--chunk", "120"));
const timeout = pick("--timeout", "30000");
const DOMAINS = {
  client: ["src", "electron", "companion", "connector"],
  server: ["server", "cloudflare", "deploy"],
  web: ["apps"],
  shared: ["shared", "packages"],
  tools: ["scripts"],
};
const roots = DOMAINS[domain];
if (!roots) { console.error("未知域: " + domain); process.exit(2); }

const files = [];
const walk = (dir) => {
  let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    if (["node_modules", ".git", "dist", ".next", ".source", "out", "release", "coverage"].includes(e.name)) continue;
    const q = path.join(dir, e.name);
    if (e.isDirectory()) { walk(q); continue; }
    if (/\.test\.(ts|tsx|mts|mjs|js)$/.test(e.name)) files.push(path.relative(repo, q).split(path.sep).join("/"));
  }
};
for (const r of roots) { const p = path.join(repo, r); if (fs.existsSync(p)) walk(p); }
files.sort();
console.log("域 " + domain + " → " + files.length + " 个测试文件，每块 " + chunkSize + " → " + Math.ceil(files.length / chunkSize) + " 块");

const vitest = path.join(repo, "node_modules", "vitest", "vitest.mjs");
const outDir = path.resolve("refactor", "out");
fs.mkdirSync(outDir, { recursive: true });
const logPath = path.join(outDir, "run-" + domain + "-" + Date.now() + ".log");
const log = fs.createWriteStream(logPath, { flags: "a" });

let passed = 0, failedTests = 0, failedFiles = [], chunks = 0;
for (let i = 0; i < files.length; i += chunkSize) {
  const batch = files.slice(i, i + chunkSize);
  chunks++;
  const r = spawnSync(process.execPath, [vitest, "run", ...batch, "--reporter=dot", "--testTimeout=" + timeout, "--hookTimeout=" + timeout], { cwd: repo, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  const out = (r.stdout || "") + (r.stderr || "");
  log.write("\n===== chunk " + chunks + " (files " + (i + 1) + "-" + (i + batch.length) + ") status=" + (r.status ?? "spawn-error") + " =====\n" + out + "\n");
  if (r.error) log.write("SPAWN ERROR: " + r.error.message + "\n");
  const mFiles = out.match(/^\s*Test Files\s+(.+)$/m);
  const mTests = out.match(/^\s*Tests\s+(.+)$/m);
  const filesLine = mFiles ? mFiles[1] : "";
  const testsLine = mTests ? mTests[1] : "";
  const num = (s) => { const m = s.match(/(\d+)\s+passed/); return m ? Number(m[1]) : 0; };
  const nf = (s) => { const m = s.match(/(\d+)\s+failed/); return m ? Number(m[1]) : 0; };
  passed += num(testsLine);
  failedTests += nf(testsLine);
  if (nf(filesLine) > 0 || (r.status ?? 1) !== 0) {
    for (const line of out.split("\n")) if (/^\s*FAIL\s/.test(line)) failedFiles.push(line.trim());
  }
  console.log("chunk " + chunks + "/" + Math.ceil(files.length / chunkSize) + " → status " + (r.status ?? "?") + " | " + (testsLine.trim() || "(no summary)"));
}
log.end();
console.log("\n合计: passed " + passed + ", failed tests " + failedTests + ", 失败文件 " + failedFiles.length);
console.log("日志: " + logPath);
for (const f of failedFiles.slice(0, 60)) console.log("  " + f);
process.exit(failedTests > 0 ? 1 : 0);
