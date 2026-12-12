#!/usr/bin/env node
// run-tests.mjs —— 从清单文件读测试路径并调用 vitest（避免 PowerShell 传参/转义问题）
// 用法: node refactor/run-tests.mjs <list.txt> [--repo mengbot] [--timeout 30000]
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const listFile = args.includes("--domain") ? null : args[0];
const repo = path.resolve(args.includes("--repo") ? args[args.indexOf("--repo") + 1] : "mengbot");
const timeout = args.includes("--timeout") ? args[args.indexOf("--timeout") + 1] : "15000";
const DOMAINS = {
  client: ["src", "electron", "companion", "connector"],
  server: ["server", "cloudflare", "deploy"],
  web: ["apps"],
  shared: ["shared", "packages"],
  tools: ["scripts"],
};

let files;
if (args.includes("--domain")) {
  const name = args[args.indexOf("--domain") + 1];
  const roots = DOMAINS[name];
  if (!roots) { console.error("未知域: " + name + "（可选: " + Object.keys(DOMAINS).join(", ") + "）"); process.exit(2); }
  const found = [];
  const walk = (d) => {
    let ents; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (["node_modules", ".git", "dist", ".next", ".source", "out", "release", "coverage"].includes(e.name)) continue;
      const q = path.join(d, e.name);
      if (e.isDirectory()) { walk(q); continue; }
      if (/\.test\.(ts|tsx|mts|mjs|js)$/.test(e.name)) found.push(path.relative(repo, q).split(path.sep).join("/"));
    }
  };
  for (const r of roots) { const p = path.join(repo, r); if (fs.existsSync(p)) walk(p); }
  // web 域额外包含 pay 里的页面测试
  if (name === "web") {
    const pay = path.join(repo, "server", "pay");
    if (fs.existsSync(pay)) for (const f of fs.readdirSync(pay)) if (/\.test\.(ts|js)$/.test(f)) found.push("server/pay/" + f);
    // apps/* 没有 vitest，Web 的判定是 UI e2e + 各站点 build
    const uiDir = path.join(repo, "scripts", "testing");
    if (fs.existsSync(uiDir)) for (const f of fs.readdirSync(uiDir)) if (f.endsWith(".ui.e2e.test.ts")) found.push("scripts/testing/" + f);
    console.log("提示: apps/* 无 vitest；Web 域的完整验收还要跑各站点 build（apps/docs: next build、apps/market: node scripts/build.mjs）");
  }
  files = found;
  console.log("域 " + name + " → " + files.length + " 个测试文件");
} else {
  files = fs.readFileSync(path.resolve(listFile), "utf8").split("\n").map((s) => s.trim()).filter(Boolean);
}
const vitest = path.join(repo, "node_modules", "vitest", "vitest.mjs");

// Windows 命令行上限 32767 字符：文件一多就 ENAMETOOLONG，spawnSync 只给出 exit 1 + 空输出（静默失败）。
// 所以分块跑，并显式区分「真失败」与「命令行过长」。
const CHUNK = Number(process.env.TEST_CHUNK || 120);
const chunks = [];
for (let i = 0; i < files.length; i += CHUNK) chunks.push(files.slice(i, i + CHUNK));
if (chunks.length > 1) console.log("分 " + chunks.length + " 块跑（每块 ≤" + CHUNK + " 个文件）");

let lastCode = 0;
const failedChunks = [];
for (const [i, chunk] of chunks.entries()) {
  if (chunks.length > 1) console.log("\n--- 块 " + (i + 1) + "/" + chunks.length + "（" + chunk.length + " 文件）---");
  const r = spawnSync(process.execPath, [vitest, "run", ...chunk, "--reporter=dot", "--testTimeout=" + timeout, "--hookTimeout=" + timeout], { cwd: repo, encoding: "utf8", maxBuffer: 128 * 1024 * 1024 });
  const out = (r.stdout || "") + (r.stderr || "");
  const keep = out.split("\n").filter((l) => /^ FAIL|Test Files|Tests /.test(l));
  if (out.trim().length < 40) {
    // 空输出几乎总是命令行过长或进程起不来 —— 不许当成通过
    console.error("块 " + (i + 1) + " 无输出（exit " + r.status + "）。极可能是 ENAMETOOLONG：把 TEST_CHUNK 调小再跑。");
    failedChunks.push(i + 1);
    lastCode = 1;
    continue;
  }
  console.log(keep.join("\n") || out.slice(-500));
  lastCode = r.status ?? 1;
  if (lastCode !== 0) failedChunks.push(i + 1);
}
if (failedChunks.length) console.log("\n失败块: " + failedChunks.join(",") + " / 共 " + chunks.length);
process.exit(lastCode);
