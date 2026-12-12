#!/usr/bin/env node
// facade-plan —— 读 god file，输出可执行的拆分包清单（不修改任何文件）。
// 依据：先找「被大量引用的枢纽函数」，再按领域关键词给其余函数分桶。
// 这样切割方向是单向的：业务包 → hub，hub 不反向依赖业务包，可增量搬。
// 用法: node facade-plan.mjs [--file <path>] [--hub-refs 20]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const arg = (n, d) => { const i = args.indexOf("--" + n); return i >= 0 ? args[i + 1] ?? d : d; };
const FILE = path.resolve(String(arg("file", path.join(here, "..", "mengbot", "server", "index.ts"))));
const HUB_REFS = Number(arg("hub-refs", 20));

const text = fs.readFileSync(FILE, "utf8");
const lines = text.split("\n");

const defs = [];
lines.forEach((l, i) => {
  let m = l.match(/^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+(\w+)/);
  if (!m) m = l.match(/^(?:export\s+)?const\s+(\w+)\s*=\s*(?:async\s*)?\(/);
  if (m) defs.push({ name: m[1], start: i });
});
for (let i = 0; i < defs.length; i++) {
  defs[i].end = i + 1 < defs.length ? defs[i + 1].start : lines.length - 1;
  defs[i].lines = defs[i].end - defs[i].start;
}
const nameSet = new Set(defs.map((d) => d.name));

const stateNames = [];
lines.forEach((l) => {
  const a = l.match(/^let\s+(\w+)/); if (a) stateNames.push(a[1]);
  const b = l.match(/^const\s+(\w+)\s*=\s*new\s+(?:Map|Set|WeakMap|WeakSet)/); if (b) stateNames.push(b[1]);
});
const stateSet = new Set(stateNames);

// 调用图
const out = new Map(); // fn -> Map(callee -> weight)
const indeg = new Map();
for (const d of defs) {
  const body = lines.slice(d.start, d.end).join("\n");
  const toks = body.split(/[^A-Za-z0-9_$]+/);
  const m = new Map();
  for (const t of toks) if (t && t !== d.name && nameSet.has(t)) m.set(t, (m.get(t) || 0) + 1);
  out.set(d.name, m);
  for (const [callee, w] of m) indeg.set(callee, (indeg.get(callee) || 0) + w);
}

// 枢纽：被引用次数 ≥ HUB_REFS
const hubs = [...indeg.entries()].filter(([, w]) => w >= HUB_REFS).sort((a, b) => b[1] - a[1]).map(([name, w]) => ({ name, refs: w }));
const hubSet = new Set(hubs.map((h) => h.name));

// 领域分桶
const RULES = [
  [/turn|claim|group|reply|followup/i, "turns"],
  [/room|thread|transcript|mention/i, "rooms"],
  [/computer|lent|shared|vm|desktop|screen/i, "computers"],
  [/browser|chrome|cdp|site/i, "browser"],
  [/phone|pair|device|qr/i, "phones"],
  [/pay|order|subscribe|sku|pricing|merchant/i, "pay"],
  [/cloud|tunnel|endpoint|install/i, "cloud"],
  [/model|engine|provider|decider|usage|token/i, "models"],
  [/org|team|member|owner/i, "orgs"],
  [/memory|compact|context|budget|replay/i, "memory"],
  [/request|respond|route|header|cookie|cors/i, "request"],
  [/mail|gmail|smtp|notify/i, "mail"],
  [/avatar|image|file|attach|upload/i, "assets"],
  [/auth|signin|token|secret|permission/i, "auth"]
];
const packOf = (name) => {
  if (hubSet.has(name)) return "hub";
  for (const [re, pack] of RULES) if (re.test(name)) return pack;
  return "misc";
};
const packs = new Map();
for (const d of defs) {
  const p = packOf(d.name);
  if (!packs.has(p)) packs.set(p, { pack: p, members: [], lines: 0, states: new Set() });
  const rec = packs.get(p);
  rec.members.push(d.name); rec.lines += d.lines;
  const body = lines.slice(d.start, d.end).join("\n");
  for (const t of new Set(body.split(/[^A-Za-z0-9_$]+/))) if (stateSet.has(t)) rec.states.add(t);
}

// 耦合度：包内边 / 该包所有出边
const summary = [...packs.values()].map((p) => {
  let inner = 0, total = 0, toHub = 0;
  for (const m of p.members) {
    const targets = out.get(m);
    if (!targets) continue;
    for (const [callee, w] of targets) {
      total += w;
      if (p.members.includes(callee)) inner += w;
      if (hubSet.has(callee)) toHub += w;
    }
  }
  return {
    pack: p.pack, functions: p.members.length, lines: p.lines,
    cohesion: total ? +(inner / total).toFixed(2) : 0,
    hubRefs: toHub, states: [...p.states].slice(0, 10),
    sample: p.members.slice(0, 6)
  };
}).sort((a, b) => b.lines - a.lines);

const plan = {
  file: path.relative(path.join(here, ".."), FILE).split(path.sep).join("/"),
  totalLines: lines.length, definitions: defs.length,
  moduleState: { names: stateNames.length, lets: lines.filter((l) => /^let\s/.test(l)).length, collections: lines.filter((l) => /^const\s+\w+\s*=\s*new\s+(Map|Set)/.test(l)).length },
  hubThreshold: HUB_REFS, hubs, packs: summary
};
fs.mkdirSync(path.join(here, "out"), { recursive: true });
fs.writeFileSync(path.join(here, "out", "facade-plan.json"), JSON.stringify(plan, null, 2), "utf8");

console.log("file: " + plan.file + "  lines=" + plan.totalLines + "  defs=" + plan.definitions + "  state=" + stateNames.length);
console.log("枢纽函数（被引用 ≥" + HUB_REFS + "）：" + hubs.length + " 个 → 先抽成 hub 底座");
for (const h of hubs.slice(0, 10)) console.log("  ←" + String(h.refs).padStart(4) + "  " + h.name);
console.log("\n业务包（按行数降序，cohesion 越高越该整包搬）：");
for (const p of summary) console.log("  " + String(p.lines).padStart(6) + " 行  " + String(p.functions).padStart(3) + " fn  " + p.pack.padEnd(10) + " cohesion=" + String(p.cohesion).padEnd(5) + " →hub=" + String(p.hubRefs).padStart(5) + "  " + p.sample.slice(0, 3).join(", "));
console.log("\n→ out/facade-plan.json");
