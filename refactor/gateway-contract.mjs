#!/usr/bin/env node
// gateway-contract —— 把「网关路由不许掉进兜底壳」变成可执行断言。
// 输入：out/routes.json（由 ops-render 从 hosts.yaml 生成）
// 用法：
//   node gateway-contract.mjs --dry-run                 只打印探测矩阵
//   node gateway-contract.mjs --base https://staging...  对线上跑一遍，写 baseline
//   node gateway-contract.mjs --compare baseline.json    与基线对比，报告变化
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const arg = (n, d) => { const i = args.indexOf("--" + n); return i >= 0 ? args[i + 1] ?? d : d; };
const has = (n) => args.includes("--" + n);

const routes = JSON.parse(fs.readFileSync(path.join(here, "out", "routes.json"), "utf8"));

// 兜底壳的特征：出现过就说明“本应被某条路由接管的请求掉进了 catch-all”
const SHELL_MARKERS = ["正在连接你的机器人", "正在连接", "mengbot-shell"];

function probesFor(match) {
  if (match === "*") return ["/"];
  const m = match.replace(/\*+$/, "");
  if (match.endsWith("/*")) return [m + "x", m + "a/b"];
  if (match.endsWith("*")) return [m, m + "sub"];
  return [match];
}

const matrix = [];
for (const h of routes.hosts) {
  for (const r of h.routes) {
    for (const p of probesFor(r.match)) {
      matrix.push({ host: h.host, unit: h.unit, match: r.match, path: p, kind: r.kind, target: r.target, fallback: r.fallback });
    }
  }
}

if (has("dry-run") || !has("base") && !has("compare")) {
  console.log("探测矩阵：" + matrix.length + " 条（" + routes.hosts.length + " 个 host）");
  const byHost = matrix.reduce((m, x) => (m[x.host] = (m[x.host] || 0) + 1, m), {});
  for (const [h, n] of Object.entries(byHost)) console.log("  " + h.padEnd(26) + n + " probe(s)");
  const mustNotFallback = matrix.filter((x) => !x.fallback && x.kind !== "redirect");
  console.log("\n其中「必须不能掉进兜底壳」的断言：" + mustNotFallback.length + " 条");
  console.log("\n样例：");
  for (const x of mustNotFallback.slice(0, 8)) console.log("  " + x.host + x.path + "  → " + x.kind + " (" + x.target + ")");
  process.exit(0);
}

const baseOverride = arg("base", "");
const urlFor = (host) => (baseOverride && baseOverride.includes("{host}") ? baseOverride.replace("{host}", host) : baseOverride || "https://" + host);

const sha = (s) => createHash("sha1").update(s).digest("hex").slice(0, 12);
const results = [];
for (const x of matrix) {
  const url = urlFor(x.host) + x.path;
  let rec = { host: x.host, path: x.path, match: x.match, kind: x.kind, fallback: x.fallback, url };
  try {
    const res = await fetch(url, { redirect: "manual", headers: { "user-agent": "repoclinic-contract/1" }, signal: AbortSignal.timeout(8000) });
    const body = await res.text();
    const ct = res.headers.get("content-type") || "";
    const shell = SHELL_MARKERS.some((s) => body.includes(s));
    rec = { ...rec, status: res.status, contentType: ct.split(";")[0], bytes: Buffer.byteLength(body), shell, sha: sha(body.slice(0, 4096)) };
    const fail = [];
    if (!x.fallback && x.kind !== "redirect" && x.kind !== "reject" && shell) fail.push("掉进兜底壳");
    if (x.kind === "reject" && res.status !== 404) fail.push("应为 404，实际 " + res.status);
    if (x.kind === "redirect" && !(res.status >= 300 && res.status < 400)) fail.push("应为 3xx，实际 " + res.status);
    rec.fail = fail;
  } catch (e) {
    rec.error = String(e.message || e).slice(0, 120);
  }
  results.push(rec);
}

const failed = results.filter((r) => (r.fail && r.fail.length) || r.error);
fs.writeFileSync(path.join(here, "out", "baseline.json"), JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2), "utf8");

if (has("compare")) {
  const prev = JSON.parse(fs.readFileSync(path.resolve(arg("compare")), "utf8"));
  const key = (r) => r.host + " " + r.path;
  const before = new Map(prev.results.map((r) => [key(r), r]));
  let changed = 0;
  for (const now of results) {
    const old = before.get(key(now));
    if (!old) { console.log("+ 新增 " + key(now)); changed++; continue; }
    if (old.status !== now.status || old.sha !== now.sha) {
      console.log("~ 变化 " + key(now) + "  " + old.status + "/" + old.sha + " → " + now.status + "/" + now.sha);
      changed++;
    }
  }
  console.log("\n对比完成：变化 " + changed + " 条");
}

console.log("结果：" + results.length + " 条，失败 " + failed.length + " 条");
for (const f of failed.slice(0, 12)) console.log("  ✗ " + f.host + f.path + "  " + (f.error || f.fail.join("/")));
if (failed.length) process.exit(1);
