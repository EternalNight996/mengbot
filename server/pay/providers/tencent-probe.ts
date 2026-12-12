#!/usr/bin/env node
// 用真实凭证探一下腾讯云 CVD：只读，不创建任何资源。
// 用法：node --experimental-strip-types server/pay/providers/tencent-probe.ts
import { createTencentCvdProvider, tencentCvdConfig } from "./tencent-cvd.ts";

const config = tencentCvdConfig(process.env as Record<string, string | undefined>);
if (!config) {
  console.error("缺少 TENCENT_SECRET_ID / TENCENT_SECRET_KEY（可写在 pay.env 里）");
  process.exit(1);
}
console.log("region=" + config.region + " host=" + config.host + " version=" + config.version);

const provider = createTencentCvdProvider(config);
try {
  const listed = await (provider as unknown as { get: (id: string) => Promise<unknown> }).get(process.argv[2] ?? "");
  console.log("describe ok:", JSON.stringify(listed).slice(0, 300));
} catch (error) {
  console.log("describe 失败（正常：没传实例 ID 或权限不足）：" + (error instanceof Error ? error.message : String(error)));
}
