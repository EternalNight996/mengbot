#!/usr/bin/env node
// ops-switch —— 把生成物切到仓库（受控、可回滚）。默认 dry-run。
//   node ops-switch.mjs            只报告差异
//   node ops-switch.mjs --verify   差异必须全部落在 allowlist 里，否则 exit 1（apply 前强制）
//   node ops-switch.mjs --apply    先跑 --verify，通过后备份原文件再覆盖
//
// 为什么要 allowlist：生成物与生产 Caddyfile 的写法不可能逐字节相同（片段复用 vs 展开、
// 缩进块、target 默认端口）。所以用「已知无害差异」清单兜住它们；一旦出现清单外的差异
// （= 行为可能变了），就拒绝覆盖。清单在 refactor/gateway-diff-allowlist.txt。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const apply = process.argv.includes("--apply");
const verifyOnly = process.argv.includes("--verify");
const pairs = [
  { from: path.join(here, "out", "Caddyfile"), to: path.resolve(here, "..", "deploy", "edge", "Caddyfile"), allow: path.join(here, "gateway-diff-allowlist.txt") }
];

const norm = (text) => text.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));

let failed = false;
for (const p of pairs) {
  if (!fs.existsSync(p.from)) { console.log("missing generated: " + p.from); failed = true; continue; }
  const next = fs.readFileSync(p.from, "utf8");
  const prev = fs.existsSync(p.to) ? fs.readFileSync(p.to, "utf8") : "";
  if (prev === next) { console.log("= " + path.relative(path.join(here, ".."), p.to) + "（逐字节一致）"); continue; }

  const genSet = new Set(norm(next));
  const curSet = new Set(norm(prev));
  const onlyProd = norm(prev).filter((l) => !genSet.has(l));
  const onlyGen = norm(next).filter((l) => !curSet.has(l));
  const allow = fs.existsSync(p.allow)
    ? new Set(fs.readFileSync(p.allow, "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")))
    : new Set();
  const unexpected = [...onlyProd.map((l) => "P " + l), ...onlyGen.map((l) => "G " + l)].filter((l) => !allow.has(l));

  console.log("~ " + path.relative(path.join(here, ".."), p.to));
  console.log("  生产独有 " + onlyProd.length + " 行 / 生成独有 " + onlyGen.length + " 行 / allowlist " + allow.size + " 条");
  if (unexpected.length) {
    failed = true;
    console.log("  ✗ 清单外差异 " + unexpected.length + " 行（行为可能变了，拒绝覆盖）：");
    for (const l of unexpected.slice(0, 30)) console.log("    " + l);
    if (unexpected.length > 30) console.log("    …还有 " + (unexpected.length - 30) + " 行");
  } else {
    console.log("  ✓ 全部差异都在 allowlist 内");
    if (apply) {
      const bak = p.to + ".bak-" + new Date().toISOString().replace(/[:.]/g, "-");
      if (prev) fs.writeFileSync(bak, prev, "utf8");
      fs.writeFileSync(p.to, next, "utf8");
      console.log("  applied（备份 " + path.basename(bak) + "）");
    }
  }
}

if (verifyOnly) {
  console.log(failed ? "\n✗ verify 失败：存在清单外差异，先更新 schema 或 allowlist。" : "\n✓ verify 通过：差异全部已知。");
  process.exit(failed ? 1 : 0);
}
if (failed) { console.log("\n拒绝 apply。"); process.exit(1); }
if (!apply) console.log("\n这是 dry-run。确认后加 --apply（会先跑同样的校验）。");
