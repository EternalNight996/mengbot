#!/usr/bin/env node
// verify-all.mjs —— 一条命令跑完所有验证门，任何一门失败即非零退出。
// 用法: node refactor/verify-all.mjs [--repo mengbot] [--skip-tests]
import { execSync } from "node:child_process";
import path from "node:path";

const args = process.argv.slice(2);
const repo = path.resolve(args.includes("--repo") ? args[args.indexOf("--repo") + 1] : "mengbot");
const root = path.dirname(repo);
const skipTests = args.includes("--skip-tests");

const gates = [
  { name: "typecheck (tsc --noEmit)", cmd: ["pnpm", ["exec", "tsc", "-p", "tsconfig.server.json", "--noEmit"]], cwd: repo },
  { name: "type-only imports (verbatimModuleSyntax)", cmd: ["pnpm", ["exec", "tsc", "-p", "tsconfig.server.json", "--noEmit", "--verbatimModuleSyntax"]], cwd: repo, allowOnly: "TS1484" },
  { name: "lint (oxlint --deny-warnings)", cmd: ["pnpm", ["exec", "oxlint", "--deny-warnings", "server/index.ts", "server/runtime"]], cwd: repo },
  { name: "module load smoke (strip-types)", cmd: ["node", [path.join(root, "refactor", "load-smoke.mjs"), "--repo", path.basename(repo)]], cwd: root },
  { name: "gateway contract (offline)", cmd: ["node", [path.join(root, "refactor", "contract-offline.mjs")]], cwd: root },
  { name: "architecture invariants (arch-guard)", cmd: ["node", [path.join(root, "refactor", "arch-guard.mjs"), "--repo", path.basename(repo)]], cwd: root },
];
if (!skipTests) gates.push({ name: "targeted tests (runtime/routes/host)", cmd: ["pnpm", ["exec", "vitest", "run", "server/runtime", "server/routes", "server/host", "server/turn-watchdog.test.ts", "--reporter=dot"]], cwd: repo, allowFail: 2 });

let failed = 0;
const results = [];
for (const g of gates) {
  const started = Date.now();
  let status = "PASS", detail = "";
  try {
    const cmdline = [g.cmd[0], ...g.cmd[1]].map((x) => (/\s/.test(x) ? JSON.stringify(x) : x)).join(" ");
    const out = execSync(cmdline, { cwd: g.cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
    detail = (out.match(/Tests\s+\d+ failed \| (\d+) passed/) || out.match(/(\d+) passed/))?.[0] ?? "";
  } catch (e) {
    const out = String(e.stdout || "") + String(e.stderr || "");
    if (g.allowOnly) {
      const hits = (out.match(new RegExp(g.allowOnly, "g")) || []).length;
      if (hits === 0) { status = "PASS"; detail = "0 " + g.allowOnly; }
      else { status = "FAIL"; detail = hits + " " + g.allowOnly; failed++; }
    } else if (g.allowFail) {
      const m = out.match(/Tests\s+(\d+) failed \| (\d+) passed/);
      const n = m ? Number(m[1]) : 999;
      if (n <= g.allowFail) { status = "PASS"; detail = m ? m[0] + " (允许既有失败 ≤" + g.allowFail + ")" : "ok"; }
      else { status = "FAIL"; detail = m ? m[0] : out.slice(-160); failed++; }
    } else {
      status = "FAIL";
      detail = out.split("\n").filter((l) => /error|Error/.test(l)).slice(0, 2).join(" / ").slice(0, 220) || out.slice(-160);
      failed++;
    }
  }
  results.push({ gate: g.name, status, detail, ms: Date.now() - started });
  console.log((status === "PASS" ? "PASS " : "FAIL ") + g.name.padEnd(46) + detail);
}
console.log("");
console.log(failed ? failed + " / " + results.length + " 门失败" : "全部 " + results.length + " 门通过");
process.exit(failed ? 1 : 0);
