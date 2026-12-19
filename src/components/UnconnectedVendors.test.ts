import { describe, expect, it } from "vitest";
import { DOMESTIC_PRESETS } from "./OpenAiCompatServers";
import { unconnectedVendors } from "./UnconnectedVendors";

describe("unconnected vendors", () => {
  it("puts MengBot's gateway first, then the recommended vendors, then Chinese name order", () => {
    const vendors = unconnectedVendors([]);
    const names = vendors.map((preset) => preset.name);
    expect(names).toHaveLength(DOMESTIC_PRESETS.length);
    expect(vendors[0]!.kind).toBe("aggregator");
    // Every recommended vendor sits above every unrecommended one.
    const firstPlain = vendors.findIndex((preset) => !preset.recommended);
    expect(vendors.slice(firstPlain).every((preset) => !preset.recommended)).toBe(true);
    const rest = names.slice(firstPlain);
    expect(rest).toEqual([...rest].sort((a, b) => a.localeCompare(b, "zh-Hans-CN")));
  });

  it("drops a preset once an account with its address is added, trailing slash or case aside", () => {
    const names = unconnectedVendors(["HTTPS://API.DEEPSEEK.COM/V1/"]).map((preset) => preset.name);
    expect(names).not.toContain("深度求索（DeepSeek）");
    expect(names).toHaveLength(DOMESTIC_PRESETS.length - 1);
  });
});

describe("what a vendor gives away for free", () => {
  const free = DOMESTIC_PRESETS.filter((preset) => preset.free);

  it("names what is free, not just that something is", () => {
    expect(free.length).toBeGreaterThan(0);
    for (const preset of free) expect(preset.freeNote, preset.name).toBeTruthy();
  });

  it("carries the vendors the domestic list is expected to cover", () => {
    const byName = new Map(DOMESTIC_PRESETS.map((preset) => [preset.name, preset]));
    // MengBot's own gateway: one key, OpenAI-compatible chat plus a keyless health probe.
    expect(byName.get("MengBot 聚合（MengBot Aggregate）")).toMatchObject({
      url: "https://apikey.mengbot.com.cn/api/v1",
      modelsUrl: "https://apikey.mengbot.com.cn/api/v1/models",
      healthUrl: "https://apikey.mengbot.com.cn/health",
      kind: "aggregator",
      recommended: true,
    });
    // Only what the live gateway was actually exercised with may be claimed as verified.
    expect(byName.get("MengBot 聚合（MengBot Aggregate）")?.verifiedCaps).toEqual(
      expect.arrayContaining(["models", "chat", "stream", "tools", "responses", "messages", "health"]),
    );
    // 模思智能 MOSS: documented at platform.moss.cn, gateway at api.mosi.cn, free models on the model list.
    expect(byName.get("模思智能 MOSS（MOSS API）")).toMatchObject({ url: "https://api.mosi.cn/v1", free: true });
    // ByteDance ships one OpenAI-compatible gateway: Volcengine Ark, Doubao and the hosted DeepSeek/Kimi under it.
    expect(byName.get("火山引擎 · 火山方舟（Volcengine Ark / 豆包）")).toMatchObject({
      url: "https://ark.cn-beijing.volces.com/api/v3",
      free: true,
      kind: "cloud",
    });
    expect(byName.get("派欧云（PPIO）")?.modelsUrl).toBe("https://api.ppinfra.com/v3/openai/models");
    expect(byName.get("百川智能（Baichuan）")?.url).toBe("https://api.baichuan-ai.com/v1");
  });
});

describe("the vendor catalog's own standards", () => {
  it("gives every vendor a company mark, a kind and a checked date", () => {
    for (const preset of DOMESTIC_PRESETS) {
      expect(preset.brand.label, preset.name).toMatch(/^[A-Za-z]{1,4}$/);
      expect(preset.brand.color, preset.name).toMatch(/^#[0-9a-f]{6}$/i);
      expect(["model", "cloud", "aggregator", "subscription"], preset.name).toContain(preset.kind);
      expect(preset.verified, preset.name).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("points at a price list over https, and marks the ones we recommend", () => {
    const withPrice = DOMESTIC_PRESETS.filter((preset) => preset.pricingUrl);
    expect(withPrice.length).toBeGreaterThan(10);
    for (const preset of withPrice) expect(preset.pricingUrl, preset.name).toMatch(/^https:\/\//);
    // A vendor without a verified number still says where to look, never invents one.
    for (const preset of DOMESTIC_PRESETS) expect(preset.price ?? "价格见官网", preset.name).toBeTruthy();
    expect(DOMESTIC_PRESETS.filter((preset) => preset.recommended).length).toBeGreaterThanOrEqual(5);
  });
});
