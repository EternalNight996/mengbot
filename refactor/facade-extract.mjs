#!/usr/bin/env node
// facade-extract —— 为一个包生成搬运计划（新文件内容 + index.ts 补丁步骤）。只生成，不修改。
// 用法: node facade-extract.mjs --file <god> --pack browser --keywords browser,chrome
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] ?? d : d; };
const FILE = path.resolve(String(arg("file", path.join(here, "..", "mengbot", "server", "index.ts"))));
const PACK = String(arg("pack", "browser"));
const KW = String(arg("keywords", "browser,chrome")).split(",").map((s) => s.trim()).filter(Boolean);
const lines = fs.readFileSync(FILE, "utf8").split("\n");

const defs = [];
lines.forEach((l, i) => {
  let m = l.match(/^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+(\w+)/);
  if (!m) m = l.match(/^(?:export\s+)?const\s+(\w+)\s*=\s*(?:async\s*)?\(/);
  if (m) defs.push({ name: m[1], start: i });
});
for (let i = 0; i < defs.length; i++) {
  defs[i].end = i + 1 < defs.length ? defs[i + 1].start - 1 : lines.length - 1;
  defs[i].lines = defs[i].end - defs[i].start + 1;
}
const picked = defs.filter((d) => KW.some((k) => d.name.toLowerCase().includes(k.toLowerCase())));
if (!picked.length) { console.log("没有匹配的函数，关键词：" + KW.join(",")); process.exit(1); }

const importNames = new Set();
for (const l of lines) {
  const m = l.match(/^import\s+(?:type\s+)?\{([^}]+)\}/);
  if (m) m[1].split(",").forEach((s) => { const n = s.trim().split(/\s+as\s+/).pop(); if (n) importNames.add(n); });
}
const stateNames = new Set();
for (const l of lines) {
  const a = l.match(/^let\s+(\w+)/); if (a) stateNames.add(a[1]);
  const b = l.match(/^const\s+(\w+)\s*=\s*new\s+(?:Map|Set|WeakMap|WeakSet)/); if (b) stateNames.add(b[1]);
}
const body = picked.map((d) => lines.slice(d.start, d.end + 1).join("\n")).join("\n\n");
const tokens = new Set(body.split(/[^A-Za-z0-9_$]+/));
const usedImports = [...importNames].filter((n) => tokens.has(n)).sort();
const usedState = [...stateNames].filter((n) => tokens.has(n)).sort();

const header = [
  "// 由 facade-extract 生成：来自 server/index.ts 的 " + picked.length + " 个函数（" + picked.reduce((a, d) => a + d.lines, 0) + " 行）。",
  "// 规则：本模块不 import index.ts；状态从 runtime/state.ts 取；业务包依赖单向。",
  usedState.length ? 'import { state } from "../runtime/state.ts";' : "// 本包不依赖模块级状态",
  usedImports.length ? "// TODO 从 index.ts 的 import 表补全这些符号： " + usedImports.join(", ") : "",
  ""
].filter(Boolean).join("\n");

const moduleFile = header + "\n" + body.replace(/^(?:export\s+)?async function /gm, "export async function ").replace(/^(?:export\s+)?function /gm, "export function ") + "\n";

const ranges = picked.map((d) => "- L" + (d.start + 1) + "-L" + (d.end + 1) + " (" + d.name + ", " + d.lines + " 行)");
const F = String.fromCharCode(96, 96, 96);
const plan = [
  "# 搬运计划：" + PACK,
  "",
  "## 1. 新建 server/" + PACK + "/index.ts",
  "",
  F + "ts",
  moduleFile.trimEnd(),
  F,
  "",
  "## 2. 在 server/index.ts 删除",
  "",
  ranges.join("\n"),
  "",
  "## 3. 在 server/index.ts 的 import 区加入",
  "",
  F + "ts",
  'import { ' + picked.map((d) => d.name).join(", ") + ' } from "./' + PACK + '/index.ts";',
  F,
  "",
  "## 4. 验证（缺一不可）",
  "",
  F + "bash",
  "pnpm exec tsc -p tsconfig.server.json --noEmit   # 基线 79 s",
  "node refactor/facade-plan.mjs --file mengbot/server/index.ts",
  "node refactor/gateway-contract.mjs --dry-run",
  "pnpm test",
  F,
  "",
  "## 5. 回滚",
  "",
  F + "bash",
  "git checkout -- server/index.ts && rm -rf server/" + PACK,
  F
].join("\n");

fs.mkdirSync(path.join(here, "out"), { recursive: true });
fs.writeFileSync(path.join(here, "out", "extract-" + PACK + ".md"), plan + "\n", "utf8");
fs.writeFileSync(path.join(here, "out", "extract-" + PACK + ".ts"), moduleFile, "utf8");
console.log("包 " + PACK + ": " + picked.length + " 函数 / " + picked.reduce((a, d) => a + d.lines, 0) + " 行");
for (const d of picked) console.log("  L" + (d.start + 1) + "-L" + (d.end + 1) + "  " + d.name + " (" + d.lines + " 行)");
console.log("状态依赖: " + (usedState.length ? usedState.join(", ") : "无"));
console.log("待补 import: " + (usedImports.length ? usedImports.slice(0, 6).join(", ") + (usedImports.length > 6 ? " …+" + (usedImports.length - 6) : "") : "无"));
console.log("→ out/extract-" + PACK + ".md / .ts");
