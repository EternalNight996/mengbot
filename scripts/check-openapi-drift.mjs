#!/usr/bin/env node
// OpenAPI 与实现的一致性检查：双向比对"spec 里写的路径"和"server/pay/server.ts 里真实处理的路由"。
//
// 手写 spec 最大的风险不是写错，是半年后改了路由没人回来改 spec——那比没有 spec 更坏。
//   1) spec → 源码：spec 每个 path 的非参数段必须都能在源码里找到；
//   2) 源码 → spec：源码里出现的 /api/v1/* 与 /api/cloud/desktop/* 路由必须在 spec 登记。
// 不属于对外契约的内部路由写进 IGNORED。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parse } from "yaml";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const source = readFileSync(join(root, "server/pay/server.ts"), "utf8");
const spec = parse(readFileSync(join(root, "docs/openapi/mengbot-cloud-api.yaml"), "utf8"));

const IGNORED = [
  // 只是 startsWith 前缀，不是真实路由
  "/api/v1",
  "/api/cloud/desktop",
  "/api/v1/stats",
  "/api/v1/health",
  "/api/v1/market",
  "/api/v1/orders",
];

const escapeRe = (s) => s.replace(/[.*+?^$()|[\]\\]/g, "\\$&");
const segs = (path) => path.split("/").filter(Boolean);
const isParam = (seg) => seg.startsWith("{") && seg.endsWith("}");

function specToRegex(path) {
  const body = segs(path).map((seg) => (isParam(seg) ? "[^/]+" : escapeRe(seg))).join("/");
  return new RegExp("^/" + body + "$");
}

const problems = [];
const specPaths = Object.keys(spec.paths || {});

// 1) spec → 源码：每个非参数段都要在源码里出现
for (const path of specPaths) {
  const missing = segs(path).filter((seg) => !isParam(seg) && !source.includes(seg));
  if (missing.length) problems.push("spec 有、源码找不到: " + path + "（缺 " + missing.join(", ") + "）");
}

// 2) 源码 → spec：提取字符串字面量里的路由
const documented = specPaths.map(specToRegex);
const found = new Set();
const literal = /["\x60]((?:\/api\/(?:v1|cloud\/desktop)\/)[A-Za-z0-9_\-/{}:.]*)/g;
for (const match of source.matchAll(literal)) {
  const raw = match[1];
  if (raw.includes("${")) continue;
  found.add(raw.replace(/\/+$/, ""));
}
for (const path of found) {
  if (IGNORED.some((ignored) => path === ignored || path.startsWith(ignored + "/"))) continue;
  if (documented.some((re) => re.test(path))) continue;
  problems.push("源码有、spec 未登记: " + path);
}

if (problems.length) {
  console.error("OpenAPI 漂移检查失败:");
  for (const problem of problems) console.error("  - " + problem);
  process.exit(1);
}
console.log("OpenAPI 与实现一致（" + specPaths.length + " 个对外路径）");
