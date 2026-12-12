// refactor/leaf-extract.mjs —— 把 index.ts 里的叶子声明搬进 server/runtime/<module>.ts
// 用法: node refactor/leaf-extract.mjs spec.json [--repo mengbot] [--dry]
// spec.json: { "module": "turns.ts", "header": ["// 说明"], "names": ["a","b"] }
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const args = process.argv.slice(2);
const specPath = args[0];
const repoArg = args.includes("--repo") ? args[args.indexOf("--repo") + 1] : "mengbot";
const dry = args.includes("--dry");
const repo = path.resolve(repoArg);
const srcArg = args.includes("--src") ? args[args.indexOf("--src") + 1] : "server/index.ts";
const FILE = path.join(repo, srcArg);
const SRC_DIR = path.posix.dirname(srcArg.split(path.sep).join("/"));
const ts = createRequire(path.join(repo, "package.json"))("typescript");
const posix = path.posix;

const spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
const stateFields = new Set([...fs.readFileSync(path.join(repo, "server/runtime/state.ts"), "utf8").matchAll(/^  (\w+):/gm)].map((m) => m[1]));

function analyze(text) {
  const sf = ts.createSourceFile("index.ts", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const imports = new Map();
  const nodes = new Map();
  const addBind = (n, acc) => {
    if (ts.isIdentifier(n)) { acc.push(n.text); return; }
    if (ts.isObjectBindingPattern(n) || ts.isArrayBindingPattern(n)) for (const el of n.elements) if (ts.isBindingElement(el)) addBind(el.name, acc);
  };
  for (const st of sf.statements) {
    if (ts.isImportDeclaration(st) && st.importClause) {
      const ic = st.importClause; const sp = st.moduleSpecifier.text;
      if (ic.name) imports.set(ic.name.text, { spec: sp, kind: "default", imported: "default" });
      const nb = ic.namedBindings;
      if (nb && ts.isNamespaceImport(nb)) imports.set(nb.name.text, { spec: sp, kind: "namespace", imported: nb.name.text });
      else if (nb && ts.isNamedImports(nb)) for (const el of nb.elements) imports.set((el.name || el.propertyName).text, { spec: sp, kind: "named", imported: (el.propertyName || el.name).text });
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
    const rec = { names, free: [...free], start: st.getStart(sf), end: st.getEnd(), text: text.slice(st.getStart(sf), st.getEnd()) };
    for (const n of names) nodes.set(n, rec);
  }
  return { sf, imports, nodes };
}

function prune(src) {
  return src.replace(/import \{([^}]*)\} from "([^"]+)";/g, (all, body, sp) => {
    const keep = body.split(",").map((x) => x.trim()).filter(Boolean).filter((p) => {
      const local = p.includes(" as ") ? p.split(" as ")[1].trim() : p.replace(/^type\s+/, "").trim();
      return (src.match(new RegExp("\\b" + local.replace(/\$/g, "\\$") + "\\b", "g")) || []).length > 1;
    });
    return keep.length ? `import { ${keep.join(", ")} } from "${sp}";` : "";
  });
}

let text = fs.readFileSync(FILE, "utf8");
const A = analyze(text);
const set = new Set();
const queue = [...spec.names];
while (queue.length) {
  const n = queue.pop();
  if (set.has(n) || !A.nodes.has(n)) continue;
  set.add(n);
  for (const e of A.nodes.get(n).free) if (A.nodes.has(e) && !A.imports.has(e) && !stateFields.has(e)) queue.push(e);
}
const stmts = new Map();
for (const n of set) { const r = A.nodes.get(n); stmts.set(r.start + ":" + r.end, r); }
const items = [...stmts.values()].sort((a, b) => a.start - b.start);
if (!items.length) { console.log("没有可搬的声明"); process.exit(1); }

const typeNames = new Set();
for (const it of items) { if (/^(export\s+)?(interface|type)\b/.test(it.text.trim())) for (const n of it.names) typeNames.add(n); }
const usedIds = new Set();
for (const it of items) for (const mm of it.text.matchAll(/[A-Za-z_$][\w$]*/g)) usedIds.add(mm[0]);
const needState = [...stateFields].some((f) => usedIds.has(f) && !set.has(f));
const needed = new Map();
for (const id of usedIds) {
  const m = A.imports.get(id);
  if (!m || m.kind === "namespace") continue;
  if (m.spec.endsWith("state.ts")) continue;
  const key = m.spec;
  if (!needed.has(key)) needed.set(key, new Map());
  needed.get(key).set(m.imported, id);
}
const nsNeeded = [];
const seenNs = new Set();
for (const id of usedIds) {
  const m = A.imports.get(id);
  if (!m || m.kind !== "namespace") continue;
  if (seenNs.has(m.imported)) continue;
  seenNs.add(m.imported);
  nsNeeded.push(m);
}
const relSpec = (sp) => {
  if (!sp.startsWith(".")) return sp;
  const abs = posix.normalize(posix.join(SRC_DIR, sp));
  const rel = posix.relative("server/runtime", abs);
  return rel.startsWith(".") ? rel : "./" + rel;
};
const out = [...(spec.header || [])];
for (const [sp, m] of needed) {
  const entries = [...m.entries()];
  const def = entries.find(([imp]) => imp === "default");
  if (def) out.push(`import ${def[1]} from "${relSpec(sp)}";`);
  const named = entries.filter(([imp]) => imp !== "default").map(([imp, local]) => (imp === local ? imp : `${imp} as ${local}`));
  if (named.length) out.push(`import { ${named.join(", ")} } from "${relSpec(sp)}";`);
}
for (const m of nsNeeded) out.push(`import * as ${m.imported} from "${relSpec(m.spec)}";`);
if (needState) out.push('import { state } from "./state.ts";');
for (const it of items) {
  let src = it.text;
  if (!/^export\b/.test(src)) src = src.replace(/^(async function|function|const|let|var|class|interface|type|enum)\b/, "export $1");
  out.push("", src);
}
const mod = prune(out.join("\n") + "\n");
const edits = items.map((it) => { let e = it.end; while (text[e] === "\n" || text[e] === "\r") e++; return { start: it.start, end: e, text: "" }; }).sort((a, b) => b.start - a.start);
for (const e of edits) text = text.slice(0, e.start) + e.text + text.slice(e.end);
const moved = [...new Set([...set].filter((n) => A.nodes.get(n) && items.some((it) => it.names.includes(n))))];
const A2 = analyze(text);
let at = 0;
for (const st of A2.sf.statements) if (ts.isImportDeclaration(st)) at = Math.max(at, st.getEnd());
const reexport = args.includes("--reexport");
const backRef = path.posix.relative(SRC_DIR, "server/runtime/" + spec.module);
const backSpec = backRef.startsWith(".") ? backRef : "./" + backRef;
const typeMoved = moved.filter((n) => typeNames.has(n));
  const valueMoved = moved.filter((n) => !typeNames.has(n));
  let backLine = "";
  if (reexport) {
    backLine = "\nimport { " + moved.join(", ") + " } from \"" + backSpec + "\";";
    if (valueMoved.length) backLine += "\nexport { " + valueMoved.join(", ") + " };";
    if (typeMoved.length) backLine += "\nexport type { " + typeMoved.join(", ") + " };";
  } else {
    backLine = "\nimport { " + moved.join(", ") + " } from \"" + backSpec + "\";";
  }
text = text.slice(0, at) + backLine + text.slice(at);
text = prune(text);
if (dry) { console.log("dry-run:", items.length, "语句 /", moved.length, "声明"); process.exit(0); }
fs.mkdirSync(path.join(repo, "server", "runtime"), { recursive: true });
fs.writeFileSync(path.join(repo, "server", "runtime", spec.module), mod, "utf8");
fs.writeFileSync(FILE, text, "utf8");
console.log(`→ ${spec.module}: ${items.length} 语句 / ${moved.length} 声明 / ${mod.split("\n").length} 行 | state: ${needState} | index: ${text.split("\n").length} 行`);
