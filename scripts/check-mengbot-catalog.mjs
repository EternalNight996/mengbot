// 真打线上目录，走客户端自己的解析路径，把"客户端会看到什么"打出来。
// 用法：node scripts/check-mengbot-catalog.mjs [catalogUrl]
import { createBundleSource, remoteBundleFromCatalog } from "../server/model-catalog/bundles-remote.ts";
import { bundlePlan } from "../server/vendor-bundles.ts";

const url = process.argv[2] ?? "https://apikey.mengbot.com.cn/v1/catalog";

const res = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
if (!res.ok) {
  console.error("catalog 拉取失败：HTTP " + res.status);
  process.exit(1);
}
const catalog = await res.json();
const bundle = remoteBundleFromCatalog(catalog);
if (!bundle) {
  console.error("解析不出 mengbot 这一格");
  process.exit(1);
}

const source = createBundleSource({ url });
const bundles = await source.bundles();
const ours = bundles.find((b) => b.id === "mengbot");

console.log("catalog : " + url);
console.log("vendors : " + bundles.length + " 个（mengbot 在列表里 " + (ours ? "1" : "0") + " 次）");
console.log("");
for (const [cap, entry] of Object.entries(ours.capabilities)) {
  console.log("  " + cap.padEnd(9) + " model=" + String(entry.model).padEnd(28) + " protocol=" + String(entry.protocol ?? "-"));
  console.log("  " + " ".repeat(9) + " baseUrl=" + entry.baseUrl);
  if (entry.price) console.log("  " + " ".repeat(9) + " price=" + JSON.stringify(entry.price));
  if (entry.tiers) console.log("  " + " ".repeat(9) + " tiers=" + entry.tiers.map((t) => t.id + ":" + t.model + "@" + t.points).join("  "));
  if (entry.voices) console.log("  " + " ".repeat(9) + " voices=" + entry.voices.length + " 个");
}
const missing = (catalog.vendors?.[0]?.missing ?? []).join(",") || "(无)";
console.log("");
console.log("网关声明缺的：" + missing + "  → 客户端这里没有对应槽位：" +
  ["video", "tts", "asr", "realtime"].filter((c) => !ours.capabilities[c]).join(","));

// 一键"用这把钥匙填满"的补丁：默认档 / 画质档各来一次，看写进配置的到底是什么。
for (const tier of [null, "quality"]) {
  const planned = bundlePlan("mengbot", tier ? { tiers: { image: tier } } : {}, bundles);
  if (!planned.ok) {
    console.log("\nplan(" + (tier ?? "默认") + ") 失败：" + planned.error);
    continue;
  }
  const image = planned.patch.imageGen ?? {};
  console.log("\nplan(" + (tier ?? "默认") + ") → imageGen.customModel = " + image.customModel +
    "  |  slots = " + planned.slots.map((s) => s.capability + (s.tier ? ":" + s.tier : "")).join(", "));
}
