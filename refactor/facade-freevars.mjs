#!/usr/bin/env node
// facade-freevars —— 用 TypeScript AST 判定「哪些顶层函数可以零依赖搬走」。
// 为什么不用正则：index.ts 有多声明行（const a = f(), b: T = g({...})）、解构、多行 import 块、
// 局部 type 别名——三种正则判据实测都会漏，导致搬完 tsc 报 Cannot find name。
// 用法: node facade-freevars.mjs --file <ts> [--max-deps 2]
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] ?? d : d; };
const FILE = path.resolve(String(arg("file", path.join(here, "..", "mengbot", "server", "index.ts"))));
const MAXDEPS = Number(arg("max-deps", 2));
const repoRoot = path.resolve(path.dirname(FILE), "..");
const ts = createRequire(path.join(repoRoot, "package.json"))("typescript");

const text = fs.readFileSync(FILE, "utf8");
const sf = ts.createSourceFile(FILE, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
const topNames = new Set();
const funcs = [];
const addBinding = (name) => {
  if (ts.isIdentifier(name)) topNames.add(name.text);
  else if (ts.isObjectBindingPattern(name) || ts.isArrayBindingPattern(name))
    for (const el of name.elements) if (ts.isBindingElement(el)) addBinding(el.name);
};
for (const st of sf.statements) {
  if (ts.isFunctionDeclaration(st) && st.name) { funcs.push(st); topNames.add(st.name.text); continue; }
  if (ts.isVariableStatement(st)) { for (const d of st.declarationList.declarations) addBinding(d.name); continue; }
  if ((ts.isClassDeclaration(st) || ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st) || ts.isEnumDeclaration(st)) && st.name) { topNames.add(st.name.text); continue; }
  if (ts.isImportDeclaration(st) && st.importClause) {
    const ic = st.importClause;
    if (ic.name) topNames.add(ic.name.text);
    if (ic.namedBindings) {
      if (ts.isNamespaceImport(ic.namedBindings)) topNames.add(ic.namedBindings.name.text);
      else for (const el of ic.namedBindings.elements) topNames.add((el.name || el.propertyName).text);
    }
  }
}

function freeRefs(fn) {
  const local = new Set();
  const used = new Set();
  const addLocal = (n) => {
    if (ts.isIdentifier(n)) { local.add(n.text); return; }
    if (ts.isObjectBindingPattern(n) || ts.isArrayBindingPattern(n))
      for (const el of n.elements) if (ts.isBindingElement(el)) addLocal(el.name);
  };
  const visit = (node) => {
    if (node !== fn && (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node) || ts.isMethodDeclaration(node))) {
      for (const p of node.parameters) if (p.name) addLocal(p.name);
      if (node.name && ts.isIdentifier(node.name)) local.add(node.name.text);
    }
    if (ts.isVariableDeclaration(node) && node.name) addLocal(node.name);
    if (ts.isParameter(node) && node.name) addLocal(node.name);
    if (ts.isIdentifier(node)) {
      const p = node.parent;
      const isProp = p && ((ts.isPropertyAccessExpression(p) && p.name === node) || (ts.isPropertyAssignment(p) && p.name === node) || (ts.isMethodDeclaration(p) && p.name === node));
      if (!isProp) used.add(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(fn);
  return [...used].filter((u) => !local.has(u) && topNames.has(u) && u !== (fn.name && fn.name.text));
}

const rows = funcs.map((node) => {
  const s = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  const e = sf.getLineAndCharacterOfPosition(node.getEnd()).line + 1;
  return { name: node.name.text, start: s, end: e, lines: e - s + 1, deps: freeRefs(node) };
});
const safe = rows.filter((r) => r.deps.length === 0).sort((a, b) => b.lines - a.lines);
const near = rows.filter((r) => r.deps.length > 0 && r.deps.length <= MAXDEPS).sort((a, b) => a.deps.length - b.deps.length);

console.log("file: " + path.relative(process.cwd(), FILE));
console.log("顶层声明+导入名: " + topNames.size + " | 顶层 function: " + funcs.length + " | 文件行数: " + text.split("\n").length);
console.log("零依赖函数: " + safe.length + " 个 / " + safe.reduce((a, r) => a + r.lines, 0) + " 行");
for (const r of safe.slice(0, 20)) console.log("  L" + r.start + "-L" + r.end + "  " + r.name + " (" + r.lines + ")");
console.log("依赖 ≤" + MAXDEPS + " 个符号的近叶子: " + near.length + " 个（下一批候选）");
for (const r of near.slice(0, 12)) console.log("  " + r.name + " ← " + r.deps.join(", "));

fs.mkdirSync(path.join(here, "out"), { recursive: true });
fs.writeFileSync(path.join(here, "out", "freevars.json"), JSON.stringify({ file: FILE, topNames: topNames.size, functions: funcs.length, safe, near: near.slice(0, 200) }, null, 2), "utf8");
console.log("→ refactor/out/freevars.json");
