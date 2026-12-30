import { describe, expect, it } from "vitest";
import { DOMESTIC_LIVE_PROVIDERS, domesticLiveProvider, isDomesticLiveProvider } from "./live-providers.ts";

describe("domestic realtime providers", () => {
  it("marks the MengBot aggregate as catalogue-driven while keeping its legacy MOSS fallback values for old sessions", () => {
    const aggregate = domesticLiveProvider("mengbot")!;
    expect(aggregate).toMatchObject({
      id: "mengbot", catalogDriven: true, protocol: "moss",
      endpoint: "wss://apikey.mengbot.com.cn/api/v1/realtime", model: "moss-vl-realtime-1.0", outputRate: 48_000,
    });
    expect(aggregate.voices.map((voice) => voice.id)).toEqual(["6c3152b1-1d4f-4e49-ade3-09f447712fec", "6cc93520-3207-4f7a-bca9-2d560b9c306b"]);
    // Only the aggregate is catalogue-driven; vendor-direct providers keep their published pins.
    expect(DOMESTIC_LIVE_PROVIDERS.filter((provider) => provider.catalogDriven).map((provider) => provider.id)).toEqual(["mengbot"]);
  });

  it("keeps the direct Volcengine Seeduplex provider separate with its vendor endpoint, wire model and own voices", () => {
    expect(domesticLiveProvider("volcengine")).toMatchObject({
      id: "volcengine", name: "火山引擎 豆包 Seeduplex", protocol: "seeduplex",
      endpoint: "wss://openspeech.bytedance.com/api/v3/duplex/realtime/dialogue", model: "1.2.6.1", inputRate: 16_000, outputRate: 24_000,
    });
    expect(domesticLiveProvider("volcengine")?.voices.map((voice) => voice.id)).toEqual(["zh_female_xiaohe_jupiter_bigtts", "zh_male_xiaotian_jupiter_bigtts", "zh_female_vv_jupiter_bigtts"]);
    expect(domesticLiveProvider("volcengine")?.catalogDriven).toBeUndefined();
    expect(isDomesticLiveProvider("seed-realtime")).toBe(false);
  });
});
