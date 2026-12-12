#!/usr/bin/env node
// run-tests-report.mjs —— 分块跑一个域的 vitest，每块产出 JSON 报告 + 汇总，供基线归类。
// 与 run-tests.mjs 的区别：(1) 分块（Windows 命令行上限）；(2) 结果落盘为 JSON，失败用例名与错误消息可追溯；
// (3) 每块结束立即 appendFileSync 到汇总文件，进程中途死掉也不丢已完成部分。
// 用法: node refactor/run-tests-report.mjs --domain client --repo mengbot [--chunk 150]
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const pick = (n, d) => args.includes(n) ? args[args.indexOf(n) + 1] : d;
const repo = path.resolve(pick("--repo", "mengbot"));
const domain = pick("--domain", "client");
const chunkSize = Number(pick("--chunk", "150"));
const DOMAINS = {
  client: ["src", "electron", "companion", "connector"],
  server: ["server", "cloudflare", "deploy"],
  web: ["apps"], shared: ["shared", "packages"], tools: ["scripts"],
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

const outDir = path.resolve("refactor", "out");
fs.mkdirSync(outDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const summaryPath = path.join(outDir, "baseline-" + domain + "-" + stamp + ".txt");
fs.writeFileSync(summaryPath, "# baseline " + domain + " " + new Date().toISOString() + " files=" + files.length + " chunk=" + chunkSize + "\n");
console.log("域 " + domain + " → " + files.length + " 个测试文件，每块 " + chunkSize + " → " + Math.ceil(files.length / chunkSize) + " 块");
console.log("汇总文件: " + summaryPath);

const vitest = path.join(repo, "node_modules", "vitest", "vitest.mjs");
let passed = 0, failed = 0, skipped = 0;
const failures = [];
for (let i = 0, n = 1; i < files.length; i += chunkSize, n++) {
  const batch = files.slice(i, i + chunkSize);
  const jsonPath = path.join(outDir, domain + "-chunk" + n + ".json");
  const r = spawnSync(process.execPath, [vitest, "run", ...batch, "--reporter=json", "--outputFile=" + jsonPath, "--testTimeout=30000", "--hookTimeout=30000"], { cwd: repo, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  let pass = 0, fail = 0, skip = 0;
  try {
    const report = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
    pass = report.numPassedTests ?? 0; fail = report.numFailedTests ?? 0; skip = report.numPendingTests ?? 0;
    for (const suite of report.testResults ?? []) {
      for (const a of suite.assertionResults ?? []) {
        if (a.status !== "failed") continue;
        failures.push({ file: path.relative(repo, suite.name).split(path.sep).join("/"), test: [...(a.ancestorTitles ?? []), a.title].join(" > "), message: (a.failureMessages ?? []).join("\n").split("\n").slice(0, 6).join("\n") });
      }
    }
  } catch (e) {
    fs.appendFileSync(summaryPath, "chunk " + n + " REPORT UNREADABLE: " + e.message + " (spawn status " + r.status + ")\n");
  }
  passed += pass; failed += fail; skipped += skip;
  const line = "chunk " + n + "/" + Math.ceil(files.length / chunkSize) + " files=" + batch.length + " passed=" + pass + " failed=" + fail + " skipped=" + skip + " spawn=" + r.status;
  console.log(line);
  fs.appendFileSync(summaryPath, line + "\n");
}
const totalLine = "TOTAL passed=" + passed + " failed=" + failed + " skipped=" + skipped;
console.log(totalLine);
fs.appendFileSync(summaryPath, totalLine + "\n");
fs.writeFileSync(path.join(outDir, "baseline-" + domain + "-" + stamp + "-failures.json"), JSON.stringify(failures, null, 1));
console.log("失败用例 " + failures.length + " 条，明细: " + path.join(outDir, "baseline-" + domain + "-" + stamp + "-failures.json"));
process.exit(failed > 0 ? 1 : 0);
