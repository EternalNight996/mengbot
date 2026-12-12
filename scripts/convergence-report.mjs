#!/usr/bin/env node
// Convergence report: reads what the app actually recorded and prints the figures MENGBOT-FIX-PLAN is judged by.
//
//   node scripts/convergence-report.mjs                 # the live data dir (~/.mengbot or MB_DATA_DIR)
//   node scripts/convergence-report.mjs --data DIR      # another data dir
//   node scripts/convergence-report.mjs --log FILE      # also summarize MB_METRICS_JSON=1 lines in a log
//
// It never writes and never starts a server. Handoffs from both shapes are counted: the old 30 KB transcript copy
// (starts with "# Handoff") and the 2 KB work item (starts with "# Work item").
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: { data: { type: "string" }, log: { type: "string" }, json: { type: "boolean", default: false } },
  allowPositionals: true,
});

const dataDir = values.data ?? process.env.MB_DATA_DIR ?? join(homedir(), ".mengbot");
const out = { dataDir, handoffs: null, metrics: null };

// ── handoffs ────────────────────────────────────────────────────────────────────────────────────────────────────
const handoffDir = join(dataDir, "handoffs");
if (existsSync(handoffDir)) {
  const files = readdirSync(handoffDir).filter((name) => name.endsWith(".md"));
  const shapes = { workItem: 0, transcript: 0, other: 0 };
  const reasons = new Map();
  let bytes = 0, overCap = 0;
  for (const name of files) {
    const path = join(handoffDir, name);
    const size = statSync(path).size;
    bytes += size;
    if (size > 4_000) overCap += 1;
    const text = readFileSync(path, "utf8");
    if (text.startsWith("# Work item")) shapes.workItem += 1;
    else if (text.startsWith("# Handoff")) shapes.transcript += 1;
    else shapes.other += 1;
    // Old shape: "- Stop reason: …". New 2 KB shape: the first bullet under "## Left".
    const stop = /^- Stop reason: (.{0,160})$/m.exec(text) ?? /^## Left\s*\n\s*\n- (.{0,160})$/m.exec(text);
    const reason = stop ? stop[1].replace(/\s+/g, " ").trim() : "(no stop line)";
    reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
  }
  out.handoffs = {
    files: files.length,
    shapes,
    totalBytes: bytes,
    oversizedOver4KB: overCap,
    topReasons: [...reasons.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8),
  };
}

// ── metrics lines (MB_METRICS_JSON=1) ───────────────────────────────────────────────────────────────────────────
if (values.log) {
  const turns = [];
  for (const line of readFileSync(values.log, "utf8").split("\n")) {
    const at = line.indexOf("[metrics] ");
    if (at < 0) continue;
    try { turns.push(JSON.parse(line.slice(at + "[metrics] ".length))); } catch { /* a torn line is not a turn */ }
  }
  const attempts = turns.map((turn) => turn.attempts ?? 1);
  const median = (numbers) => {
    if (!numbers.length) return null;
    const sorted = [...numbers].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
  };
  out.metrics = {
    turns: turns.length,
    failed: turns.filter((turn) => !turn.ok).length,
    delivered: turns.filter((turn) => turn.delivered).length,
    acceptancePass: turns.filter((turn) => turn.acceptance === "pass").length,
    acceptanceFail: turns.filter((turn) => turn.acceptance === "fail").length,
    acceptancePending: turns.filter((turn) => turn.acceptance === "pending").length,
    tokensIn: turns.reduce((sum, turn) => sum + (turn.usage?.input ?? 0), 0),
    tokensOut: turns.reduce((sum, turn) => sum + (turn.usage?.output ?? 0), 0),
    attemptsMedian: median(attempts),
    attemptsMax: attempts.length ? Math.max(...attempts) : null,
    toolCallsMedian: median(turns.map((turn) => turn.toolCalls ?? 0)),
  };
}

if (values.json) {
  console.log(JSON.stringify(out, null, 2));
  process.exit(0);
}

console.log(`data dir: ${out.dataDir}`);
if (!out.handoffs) {
  console.log("handoffs: none (no handoffs/ directory)");
} else {
  const h = out.handoffs;
  console.log(`handoffs: ${h.files} files · ${(h.totalBytes / 1024).toFixed(1)} KB total · ` +
    `workItem ${h.shapes.workItem} / transcript ${h.shapes.transcript} / other ${h.shapes.other} · over 4 KB: ${h.oversizedOver4KB}`);
  for (const [reason, count] of h.topReasons) console.log(`  ${count}× ${reason}`);
}
if (!out.metrics) {
  console.log("metrics: pass --log FILE to summarize MB_METRICS_JSON=1 lines from a server log");
} else {
  const m = out.metrics;
  console.log(`turns: ${m.turns} · failed ${m.failed} · delivered ${m.delivered} · acceptance pass/fail/pending ${m.acceptancePass}/${m.acceptanceFail}/${m.acceptancePending}`);
  console.log(`attempts: median ${m.attemptsMedian} · max ${m.attemptsMax} · tool calls (median) ${m.toolCallsMedian}`);
  console.log(`tokens: ${m.tokensIn} in / ${m.tokensOut} out`);
}
