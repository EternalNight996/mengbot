#!/usr/bin/env node
// load-smoke.mjs —— 真实模块加载冒烟：抓 tsc/单测都发现不了的运行期问题。
//   · 类型导入未加 type（Node strip-types 下 TypeError/SyntaxError）
//   · 循环 import 的 TDZ（Cannot access 'x' before initialization）
//   · 模块求值期读未初始化的单例（Cannot read properties of null）
// 用法: node refactor/load-smoke.mjs [--repo mengbot] [--entry server/runtime/chat.ts ...]
import { execFileSync } from "node:child_process";
import path from "node:path";

const args = process.argv.slice(2);
const repo = path.resolve(args.includes("--repo") ? args[args.indexOf("--repo") + 1] : "mengbot");
const entries = args.includes("--entry")
  ? args.slice(args.indexOf("--entry") + 1)
  : [
      "server/runtime/chat.ts", "server/runtime/context.ts", "server/runtime/state.ts",
      "server/runtime/skills.ts", "server/runtime/routines.ts", "server/runtime/computers.ts",
      "server/runtime/answers.ts", "server/runtime/cards.ts",
      "server/routes/table.ts", "server/routes/cloud-sync.ts", "server/routes/web-panels.ts", "server/routes/own-mcp-http.ts",
    ];

let failed = 0;
for (const entry of entries) {
  const code = `const m = await import('./${entry}'); console.log('exports:', Object.keys(m).length)`;
  try {
    const out = execFileSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", code], { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    console.log("PASS " + entry + " — " + out.trim().split("\n").pop());
  } catch (e) {
    failed++;
    const msg = String((e.stderr || e.stdout || e.message)).split("\n").filter((l) => /Error|error/.test(l)).slice(0, 3).join(" / ");
    console.log("FAIL " + entry + " — " + msg.slice(0, 300));
  }
}
if (failed) { console.log("加载冒烟失败: " + failed + "/" + entries.length); process.exit(1); }
console.log("加载冒烟全部通过: " + entries.length + " 个入口");
