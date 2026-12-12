#!/usr/bin/env node
// handoff-check —— 交接包覆盖率自检：只读 HANDOFF.md + STATE.json，能答出几个必答问题。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const bag = [fs.readFileSync(path.join(here, "..", "HANDOFF.md"), "utf8"), fs.readFileSync(path.join(here, "..", "STATE.json"), "utf8")].join("\n");
const Q = [
  ["定稿方案是哪个", /H（选定）|"plan": "H"/],
  ["为什么不拆仓", /CODEOWNERS|split tax|净亏/],
  ["第一步做什么", /清工作区|release\/.*GB|移出/],
  ["核心病灶文件", /server\/index\.ts/],
  ["枢纽函数个数", /11 个枢纽|"hubs": 11/],
  ["网关手写 handle 数", /31 个 handle|"gatewayHandles": 31/],
  ["兜底壳怎么识别", /SHELL_MARKERS|正在连接你的机器人/],
  ["哪些是生成物不许手改", /不手改|生成的|refactor\/out/],
  ["验收命令", /--fail-on high|ops-render\.mjs --check|gateway-contract\.mjs --dry-run/],
  ["禁区", /不把 .*pay.* 拆成微服务|禁区/]
];
let hit = 0;
for (const [q, re] of Q) {
  const ok = re.test(bag);
  if (ok) hit++;
  console.log((ok ? "  ✓ " : "  ✗ ") + q);
}
const pct = Math.round(hit / Q.length * 100);
console.log("\n交接包覆盖率: " + hit + "/" + Q.length + " (" + pct + "%)");
if (pct < 100) process.exit(1);
