#!/usr/bin/env node
// electron-coupling-scan.mjs —— 数 src/ 对 electron/ 的直接依赖，并按模块给出体质（纯 / IPC 工厂 / 碰 node）。
// 用法: node refactor/electron-coupling-scan.mjs [--json]
// 只读，不改任何文件。口径：
//   - 静态 import: from "...electron/<mod>"；import 子句以 type 开头算 type-only，否则算运行时。
//   - 类型位引用: import("...electron/<mod>")（只出现在 .d.ts / 类型注解里），一律算 type-only。
import fs from "node:fs";
import path from "node:path";

const json = process.argv.includes("--json");
const repo = path.resolve("mengbot");
const src = path.join(repo, "src");
const files = [];
const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const q = path.join(d, e.name); if (e.isDirectory()) walk(q); else if (/\.(ts|tsx)$/.test(e.name)) files.push(q); } };
walk(src);

const perModule = {};
const refs = [];
const add = (target, file, isTest, typeOnly, symbols) => {
  const m = perModule[target] ??= { total: 0, type: 0, value: 0, prodFiles: new Set(), testFiles: new Set(), symbols: new Set() };
  m.total++;
  if (typeOnly) m.type++; else m.value++;
  (isTest ? m.testFiles : m.prodFiles).add(file);
  symbols.forEach((s) => m.symbols.add(s));
  refs.push({ target, file, isTest, typeOnly, symbols });
};
for (const f of files) {
  const text = fs.readFileSync(f, "utf8");
  const rel = path.relative(repo, f).split(path.sep).join("/");
  const isTest = /\.test\.(ts|tsx)$/.test(f);
  const re = /from\s+"([^"]*electron\/([^"]+))"/g;
  let m;
  while ((m = re.exec(text))) {
    const before = text.slice(0, m.index);
    const li = before.lastIndexOf("import");
    if (li < 0) continue;
    const clause = text.slice(li + 6, m.index).replace(/\s+/g, " ").trim();
    if (clause.includes("(")) continue; // import(...) 由下面的类型位规则收
    const typeOnly = /^type\b/.test(clause);
    const braces = clause.match(/\{([\s\S]*)\}/);
    const symbols = braces ? braces[1].split(",").map((p) => p.trim().split(/\s+as\s+/)[0].trim().replace(/^type\s+/, "")).filter(Boolean) : [clause.trim()];
    add(m[2], rel, isTest, typeOnly, symbols);
  }
  const re2 = /import\("([^"]*electron\/([^"]+))"\)/g;
  while ((m = re2.exec(text))) add(m[2], rel, isTest, true, []);
}
const facts = {};
for (const mod of Object.keys(perModule)) {
  const p = path.join(repo, "electron", mod);
  let text = ""; try { text = fs.readFileSync(p, "utf8"); } catch {}
  const dts = p.replace(/\.mjs$/, ".d.mts");
  facts[mod] = {
    lines: text ? text.split("\n").length : 0,
    hasTypes: fs.existsSync(dts),
    ipcMain: (text.match(/ipcMain/g) || []).length,
    browserWindow: /BrowserWindow/.test(text),
    nodeCore: [...new Set((text.match(/from\s+"node:(\w+)"/g) || []).map((s) => s.replace(/.*node:(\w+)"/, "$1")))],
  };
}
const rows = Object.entries(perModule)
  .map(([mod, v]) => ({ mod, total: v.total, type: v.type, value: v.value, prodFiles: v.prodFiles.size, testFiles: v.testFiles.size, symbols: [...v.symbols].sort(), ...facts[mod] }))
  .sort((a, b) => b.total - a.total);
const summary = {
  refs: refs.length,
  prodRefs: refs.filter((r) => !r.isTest).length,
  testRefs: refs.filter((r) => r.isTest).length,
  prodFiles: new Set(refs.filter((r) => !r.isTest).map((r) => r.file)).size,
  testFiles: new Set(refs.filter((r) => r.isTest).map((r) => r.file)).size,
  prodRuntime: refs.filter((r) => !r.isTest && !r.typeOnly).length,
  modules: rows.length,
};
if (json) { console.log(JSON.stringify({ summary, rows, runtime: refs.filter((r) => !r.typeOnly) }, null, 1)); process.exit(0); }
console.log("引用 " + summary.refs + " 条（生产 " + summary.prodRefs + " / 测试 " + summary.testRefs + "），生产文件 " + summary.prodFiles + " 个，测试文件 " + summary.testFiles + " 个，模块 " + summary.modules + " 个，其中生产运行时依赖 " + summary.prodRuntime + " 条");
console.log("模块\t总\t类型\t运行时\tipcMain\tnode\t行数");
for (const r of rows) console.log(r.mod + "\t" + r.total + "\t" + r.type + "\t" + r.value + "\t" + r.ipcMain + "\t" + (r.nodeCore.join("+") || "-") + "\t" + r.lines);
console.log("\n生产运行时依赖明细:");
for (const r of refs.filter((x) => !x.typeOnly && !x.isTest)) console.log("  " + r.file + " → " + r.target + " (" + r.symbols.join(", ") + ")");
