#!/usr/bin/env node
// arch-guard.mjs —— 把重构后的架构不变量变成可执行断言（第 7 道门）。
// 用法: node refactor/arch-guard.mjs [--repo mengbot] [--write-baseline]
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const repo = path.resolve(args.includes("--repo") ? args[args.indexOf("--repo") + 1] : "mengbot");
const writeBaseline = args.includes("--write-baseline");
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const baselineFile = path.join(here, "arch-baseline.json");
const runtimeDir = path.join(repo, "server", "runtime");
const indexFile = path.join(repo, "server", "index.ts");

const failures = [];
const notes = [];
const read = (p) => fs.readFileSync(p, "utf8");

// 1) index.ts 顶层 let 必须为 0
const indexSrc = read(indexFile);
const indexLets = (indexSrc.match(/^(export\s+)?let\s+/gm) || []).length;
notes.push("index.ts 行数 " + indexSrc.split("\n").length + " / 顶层 let " + indexLets);
if (indexLets > 0) failures.push("index.ts 又出现 " + indexLets + " 个顶层 let（状态应由 state.ts 承载）");

// 2) runtime 模块不许 export let
const modules = fs.readdirSync(runtimeDir).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
const LET_EXEMPT = { "routines.ts": "recoveredRoutineGoalRunsCache：惰性缓存，避免构造期读未初始化的 state.routines" };
const moduleLets = [];
for (const f of modules) {
  if (LET_EXEMPT[f]) continue;
  const src = read(path.join(runtimeDir, f));
  const n = (src.match(/^(export\s+)?let\s+/gm) || []).length;
  if (n) moduleLets.push(f + "(" + n + ")");
}
if (moduleLets.length) failures.push("runtime 模块出现模块级 let: " + moduleLets.join(", "));

// 3) 单文件上限（chat.ts 单独给更高的天花板）
const LIMIT = 400;
const CHAT_LIMIT = 6000;
// 重构前就存在的大文件，不在本守卫的管辖内（避免把既有债算成新违规）。
const SIZE_EXEMPT = new Set(["runtime.ts", "envelope.ts", "store.ts", "types.ts", "tree.ts", "import-legacy.ts"]);
const sizes = modules.map((f) => ({ f, lines: read(path.join(runtimeDir, f)).split("\n").length })).sort((a, b) => b.lines - a.lines);
for (const s of sizes) {
  if (SIZE_EXEMPT.has(s.f)) continue;
  const limit = s.f === "chat.ts" ? CHAT_LIMIT : LIMIT;
  if (s.lines > limit) failures.push(s.f + " 有 " + s.lines + " 行，超过上限 " + limit);
}
notes.push("最大模块 " + sizes[0].f + " " + sizes[0].lines + " 行；模块数 " + modules.length);

// 4) 不许向上依赖：runtime/ 不能 import index.ts 或 ./index.ts
for (const f of modules) {
  const src = read(path.join(runtimeDir, f));
  if (/from\s+"\.\.?\/index\.ts"/.test(src)) failures.push(f + " 反向 import 了 index.ts");
}

// 5) 状态写入必须走 state.*（粗检：runtime 里不许出现裸的变量赋值给已搬走的名字）
const stateSrc = read(path.join(runtimeDir, "state.ts"));
const stateFields = [...stateSrc.matchAll(/^  (\w+):/gm)].map((m) => m[1]);
let bareAssign = [];
for (const f of modules) {
  if (f === "state.ts") continue;
  const src = read(path.join(runtimeDir, f));
  for (const field of stateFields) {
    for (const line of src.split("\n")) {
      if (!new RegExp("(^|[^\\w.])" + field + "\\s*=(?!=)").test(line)) continue;
      // 声明语句（const/let/var field = …）与对象字面量属性（field: …）不算裸赋值
      if (new RegExp("(const|let|var)\\s+" + field + "\\s*=").test(line)) continue;
      bareAssign.push(f + ":" + field);
      break;
    }
  }
}
if (bareAssign.length) failures.push("有代码直接给 state 字段赋值（应写 state.x）: " + bareAssign.slice(0, 6).join(", "));

const snapshot = { indexLines: indexSrc.split("\n").length, indexLets, modules: modules.length, sizes: Object.fromEntries(sizes.map((s) => [s.f, s.lines])) };
if (writeBaseline) {
  fs.writeFileSync(baselineFile, JSON.stringify(snapshot, null, 2) + "\n", "utf8");
  console.log("已写基线 arch-baseline.json");
}

console.log(notes.join(" | "));
if (failures.length) {
  console.log("FAIL (" + failures.length + ")");
  for (const f of failures.slice(0, 15)) console.log("  ✗ " + f);
  process.exit(1);
}
console.log("PASS —— 架构不变量成立");
