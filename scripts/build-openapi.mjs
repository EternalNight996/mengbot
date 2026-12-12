#!/usr/bin/env node
// 把 docs/openapi/*.yaml 转成 API 进程可直接对外提供的 JSON。
//
// 为什么要有这一步：pay 镜像只 COPY server/pay，docs/ 不进镜像。生成物必须提交，
// 并让 --check 在 CI 里拦住"改了 yaml 忘了重新生成"。
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parse } from "yaml";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const check = process.argv.includes("--check");

const targets = [
  { yaml: "docs/openapi/mengbot-cloud-api.yaml", json: "server/pay/openapi.cloud.json" },
  { yaml: "docs/openapi/mengbot-oidc.yaml", json: "server/pay/openapi.oidc.json" },
];

let failed = false;
for (const target of targets) {
  const source = readFileSync(join(root, target.yaml), "utf8");
  const spec = parse(source);
  if (!spec || !spec.openapi) {
    console.error(target.yaml + ": 缺少 openapi 版本字段");
    process.exit(1);
  }
  const next = JSON.stringify(spec, null, 2) + "\n";
  const outPath = join(root, target.json);
  const current = existsSync(outPath) ? readFileSync(outPath, "utf8") : "";
  if (check) {
    if (current !== next) {
      console.error(target.json + " 与 " + target.yaml + " 不一致，请运行 pnpm openapi:build");
      failed = true;
    }
  } else if (current !== next) {
    writeFileSync(outPath, next);
    console.log("written " + target.json);
  }
}
if (check) {
  if (failed) process.exit(1);
  console.log("openapi json 与 yaml 一致");
}
