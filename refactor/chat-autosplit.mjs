// refactor/chat-autosplit.mjs —— 把 chat.ts 的叶子小簇按前缀自动拆成 server/runtime/chat-<token>.ts
// 用法: node refactor/chat-autosplit.mjs --repo mengbot --limit 6 [--dry]
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

const args = process.argv.slice(2);
const repoArg = args.includes("--repo") ? args[args.indexOf("--repo") + 1] : "mengbot";
const limit = args.includes("--limit") ? Number(args[args.indexOf("--limit") + 1]) : 6;
const srcRel = args.includes("--src") ? args[args.indexOf("--src") + 1] : "server/runtime/chat.ts";
const dry = args.includes("--dry");
const maxClosure = args.includes("--max-closure") ? Number(args[args.indexOf("--max-closure") + 1]) : 6;
const minLines = args.includes("--min-lines") ? Number(args[args.indexOf("--min-lines") + 1]) : 12;
const repo = path.resolve(repoArg);
const SRC = path.join(repo, srcRel);
const ts = createRequire(path.join(repo, "package.json"))("typescript");

const text = fs.readFileSync(SRC, "utf8");
const sf = ts.createSourceFile("chat.ts", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
const imports = new Set();
const nodes = new Map();
const addBind = (n, acc) => { if (ts.isIdentifier(n)) acc.push(n.text); else if (ts.isObjectBindingPattern(n) || ts.isArrayBindingPattern(n)) for (const el of n.elements) if (ts.isBindingElement(el)) addBind(el.name, acc); };
for (const st of sf.statements) {
  if (ts.isImportDeclaration(st) && st.importClause) {
    const ic = st.importClause; if (ic.name) imports.add(ic.name.text);
    const nb = ic.namedBindings;
    if (nb && ts.isNamespaceImport(nb)) imports.add(nb.name.text);
    else if (nb && ts.isNamedImports(nb)) for (const el of nb.elements) imports.add((el.name || el.propertyName).text);
    continue;
  }
  let names = [];
  if (ts.isFunctionDeclaration(st) && st.name) names = [st.name.text];
  else if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) addBind(d.name, names);
  else if ((ts.isClassDeclaration(st) || ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st) || ts.isEnumDeclaration(st)) && st.name) names = [st.name.text];
  if (!names.length) continue;
  const free = new Set();
  const visit = (node) => {
    if (ts.isIdentifier(node)) {
      const p = node.parent;
      const isProp = (ts.isPropertyAccessExpression(p) && p.name === node) || (ts.isPropertyAssignment(p) && p.name === node) || (ts.isMethodDeclaration(p) && p.name === node) || (ts.isPropertySignature(p) && p.name === node);
      if (!isProp) {
        let cur = p, isLocal = false;
        while (cur && cur !== st) {
          if ((ts.isVariableDeclaration(cur) && cur.name === node) || (ts.isParameter(cur) && cur.name === node) || ((ts.isFunctionDeclaration(cur) || ts.isClassDeclaration(cur)) && cur.name === node)) { isLocal = true; break; }
          if (ts.isBlock(cur)) break;
          cur = cur.parent;
        }
        if (!isLocal) free.add(node.text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(st);
  const rec = { names, free: [...free], lines: text.slice(st.getStart(sf), st.getEnd()).split("\n").length };
  for (const n of names) nodes.set(n, rec);
}
const closure = (seed) => { const out = new Set(); const q = [seed]; while (q.length) { const n = q.pop(); if (out.has(n) || !nodes.has(n)) continue; out.add(n); for (const e of nodes.get(n).free) if (nodes.has(e) && !imports.has(e)) q.push(e); } return out; };
const leaves = [...nodes.keys()].filter((n) => closure(n).size <= maxClosure);
const groups = new Map();
for (const n of leaves) { const tok = (n.match(/^([a-z]+)/) || [])[1] || "misc"; if (!groups.has(tok)) groups.set(tok, []); groups.get(tok).push(n); }
const cand = [...groups.entries()]
  .map(([tok, names]) => ({ tok, names, lines: names.reduce((s, n) => s + (nodes.get(n)?.lines ?? 0), 0) }))
  .filter((g) => g.names.length >= 2 && g.lines >= minLines)
  .sort((a, b) => b.lines - a.lines);
console.log("候选组:", cand.map((g) => g.tok + "(" + g.names.length + "/" + g.lines + ")").join(", ") || "无");
if (!cand.length) process.exit(0);
const picked = cand.slice(0, limit);
const used = new Set();
const batches = [];
for (const g of picked) {
  const names = g.names.filter((n) => !used.has(n));
  if (names.length < 2) continue;
  names.forEach((n) => used.add(n));
  const mod = "chat-" + g.tok + ".ts";
  batches.push({ module: mod, header: ["// server/runtime/" + mod, "// chat.ts 的 " + g.tok + " 域小簇。"], names });
}
if (dry) { console.log("dry:", batches.map((b) => b.module + "(" + b.names.length + ")").join(", ")); process.exit(0); }
for (const b of batches) {
  const specPath = path.join(repo, "..", "refactor", "out", "spec-auto-" + b.module.replace(/\.ts$/, "") + ".json");
  fs.writeFileSync(specPath, JSON.stringify(b, null, 2), "utf8");
  try {
    const out = execFileSync(process.execPath, [path.join(repo, "..", "refactor", "leaf-extract.mjs"), specPath, "--repo", repoArg, "--src", srcRel, "--reexport"], { encoding: "utf8" });
    process.stdout.write(out);
  } catch (e) { console.log("失败 " + b.module + ": " + String(e.stdout || e.message).slice(0, 160)); }
}
