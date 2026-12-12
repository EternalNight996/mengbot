#!/usr/bin/env node
// contract-offline.mjs —— 离线校验：hosts.yaml 声明 vs 生成的 Caddyfile / routes.json 是否一致。
// 与 gateway-contract.mjs 的分工：那个需要网络（探测真实响应），这个完全离线（CI 可用）。
// 用法: node refactor/contract-offline.mjs [--src refactor/hosts.yaml] [--out refactor/out]
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const arg = (n, d) => { const i = args.indexOf("--" + n); return i >= 0 ? args[i + 1] ?? d : d; };
const src = path.resolve(arg("src", path.join(here, "hosts.yaml")));
const outDir = path.resolve(arg("out", path.join(here, "out")));

// 1) 先重渲染（保证比较的是最新产物）
execFileSync(process.execPath, [path.join(here, "ops-render.mjs"), "--src", src, "--out", outDir], { stdio: "pipe" });

const routes = JSON.parse(fs.readFileSync(path.join(outDir, "routes.json"), "utf8"));
const caddy = fs.readFileSync(path.join(outDir, "Caddyfile"), "utf8");

const failures = [];
const notes = [];

// 2) 每个 host 必须在 Caddyfile 里有站点块
for (const h of routes.hosts) {
  if (!caddy.includes(h.host)) failures.push("Caddyfile 缺少 host 块: " + h.host);
}
// 3) host 不许重复声明
const hostNames = routes.hosts.map((h) => h.host);
const dup = hostNames.filter((n, i) => hostNames.indexOf(n) !== i);
if (dup.length) failures.push("routes.json 里 host 重复: " + [...new Set(dup)].join(", "));

// 4) 非兜底路由必须在生成的 Caddyfile 里能找到对应 path 片段
let checked = 0;
for (const h of routes.hosts) {
  for (const r of h.routes) {
    if (r.fallback) continue;
    const needle = r.match.replace(/\*.*$/, "").replace(/^\/+/, "/");
    if (needle === "/") continue;
    checked++;
    if (!caddy.includes(needle)) failures.push(`Caddyfile 缺少路由 ${h.host} ${r.match}`);
  }
}

// 5) api.* 必须保留 404 兜底（不许掉进官网壳）
const apiHosts = routes.hosts.filter((h) => /^api\./.test(h.host));
for (const h of apiHosts) {
  if (!h.routes.some((r) => r.kind === "reject")) failures.push("api host 缺少 reject 兜底: " + h.host);
}

// 6) 统计
const totalRoutes = routes.hosts.reduce((s, h) => s + h.routes.length, 0);
const mustNotFallback = routes.hosts.flatMap((h) => h.routes.filter((r) => !r.fallback && r.kind !== "redirect")).length;
notes.push("hosts: " + routes.hosts.length);
notes.push("routes: " + totalRoutes);
notes.push("必须不落兜底壳: " + mustNotFallback);
notes.push("抽查 path 片段: " + checked);
notes.push("api host: " + apiHosts.length);

console.log(notes.join(" | "));
if (failures.length) {
  console.log("FAIL (" + failures.length + ")");
  for (const f of failures.slice(0, 25)) console.log("  ✗ " + f);
  process.exit(1);
}
console.log("PASS —— hosts.yaml 与生成产物一致");
