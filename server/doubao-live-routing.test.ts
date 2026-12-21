import { afterEach, describe, expect, it } from "vitest";
import type { AppConfig } from "./config.ts";
import { aggregateEntries, resolveAiModel, setAiCatalogForTesting } from "./ai-model-resolver.ts";
import { VENDOR_BUNDLES, type VendorBundle } from "./model-catalog/capability-bundles.ts";
import { remoteBundleFromCatalog } from "./model-catalog/bundles-remote.ts";
import { liveCallSettings, liveDomesticSettings, liveSettingsFor, liveSetupProblem } from "./live/live-settings.ts";

const MODELS = ["Doubao-Seed-Realtime-1.0", "doubao-seed-duplex-1.2.6.1", "1.2.6.1", "moss-vl-realtime-1.0"];

function catalog(realtime: Record<string, unknown> = {}): VendorBundle[] {
  return [{
    id: "mengbot", name: "MengBot", keyUrl: "", docsUrl: "",
    capabilities: {
      realtime: {
        baseUrl: "wss://gw.example/api/v1/realtime", model: "Doubao-Seed-Realtime-1.0", auth: "bearer",
        models: MODELS, ...realtime,
      },
    },
  }, ...VENDOR_BUNDLES];
}

const cfgFor = (modelId: string | null, extra: Record<string, unknown> = {}) => ({
  mengbotAccount: { connected: true, token: "mb-gateway-secret", baseUrl: "https://gw.example/api/v1" },
  ai: {
    takeover: false,
    caps: modelId ? { call: { mode: "fixed" as const, modelId } } : {},
  },
  ...extra,
}) as unknown as AppConfig;

afterEach(() => setAiCatalogForTesting(VENDOR_BUNDLES, "static"));

describe("managed calls route by the resolved model", () => {
  it.each([
    ["Doubao-Seed-Realtime-1.0", "doubao-realtime", "wss://gw.example/api/v1/realtime/volc-realtime"],
    ["doubao-seed-duplex-1.2.6.1", "doubao-duplex", "wss://gw.example/api/v1/realtime/volc-duplex"],
    ["1.2.6.1", "doubao-duplex", "wss://gw.example/api/v1/realtime/volc-duplex"],
    ["moss-vl-realtime-1.0", "mengbot", "wss://gw.example/api/v1/realtime"],
  ] as const)("%s → provider %s at %s", (model, provider, endpoint) => {
    setAiCatalogForTesting(catalog({ protocol: "doubao-realtime" }), "aggregate");
    const cfg = cfgFor(`mb:${model}`);
    const resolved = resolveAiModel(cfg, "call", "call");
    expect(resolved).toMatchObject({ ok: true, source: "mb", model });
    expect(liveDomesticSettings(cfg)).toMatchObject({ provider, endpoint, model });
    const settings = liveCallSettings(cfg);
    expect(settings).toMatchObject({ provider, liveModel: model, liveEndpoint: endpoint, key: "mb-gateway-secret", keySource: "live", configured: true });
    expect(liveSetupProblem(cfg)).toBeNull();
    // The gateway token is never part of the non-secret settings the page receives.
    expect(JSON.stringify(liveSettingsFor(cfg))).not.toContain("mb-gateway-secret");
  });

  it("uses the canonical new audio+video model and its wire-only duplex alias on the auto path too", () => {
    setAiCatalogForTesting(catalog(), "aggregate");
    // Auto with the first advertised model = Doubao-Seed-Realtime-1.0.
    const realtimeCfg = { ...cfgFor(null), ai: { takeover: true, caps: {} } } as unknown as AppConfig;
    expect(liveDomesticSettings(realtimeCfg)).toMatchObject({ provider: "doubao-realtime", endpoint: "wss://gw.example/api/v1/realtime/volc-realtime", model: "Doubao-Seed-Realtime-1.0" });
    // Even when the gateway labels the capability with its own transport, the canonical model decides the driver.
    setAiCatalogForTesting(catalog({ protocol: "doubao-duplex" }), "aggregate");
    expect(liveDomesticSettings(realtimeCfg)).toMatchObject({ provider: "doubao-realtime", endpoint: "wss://gw.example/api/v1/realtime/volc-realtime", model: "Doubao-Seed-Realtime-1.0" });
  });

  it("keeps legacy MOSS as the default when the catalogue's first realtime model is the old relay", () => {
    setAiCatalogForTesting(catalog({ model: "moss-vl-realtime-1.0", models: ["moss-vl-realtime-1.0", ...MODELS], protocol: "openai-ws" }), "aggregate");
    const cfg = { ...cfgFor(null), ai: { takeover: true, caps: {} } } as unknown as AppConfig;
    const resolved = resolveAiModel(cfg, "call", "call");
    expect(resolved).toMatchObject({ ok: true, source: "mb", model: "moss-vl-realtime-1.0" });
    expect(liveDomesticSettings(cfg)).toMatchObject({ provider: "mengbot", endpoint: "wss://gw.example/api/v1/realtime", model: "moss-vl-realtime-1.0" });
    expect(liveSettingsFor(cfg)).toMatchObject({ provider: "mengbot", liveEndpoint: "wss://gw.example/api/v1/realtime", liveModel: "moss-vl-realtime-1.0" });
  });
});

describe("catalogue model metadata keeps the right driver", () => {
  it("annotates each Doubao model with its own protocol and preserves the resolver's protocol field", () => {
    setAiCatalogForTesting(catalog({ protocol: "doubao-realtime" }), "aggregate");
    const entries = aggregateEntries("call");
    const protocolOf = (model: string) => entries.find((entry) => entry.model === model)?.protocol;
    expect(protocolOf("Doubao-Seed-Realtime-1.0")).toBe("doubao-realtime");
    expect(protocolOf("doubao-seed-duplex-1.2.6.1")).toBe("doubao-duplex");
    expect(protocolOf("1.2.6.1")).toBe("doubao-duplex");
    const cfg = cfgFor("mb:doubao-seed-duplex-1.2.6.1");
    expect(resolveAiModel(cfg, "call", "call")).toMatchObject({ ok: true, source: "mb", model: "doubao-seed-duplex-1.2.6.1", protocol: "doubao-duplex" });
    expect(resolveAiModel(cfgFor("mb:Doubao-Seed-Realtime-1.0"), "call", "call")).toMatchObject({ protocol: "doubao-realtime" });
  });

  it("recognises both new protocol names in the remote catalogue whitelist", () => {
    const bundle = (protocol: string) => remoteBundleFromCatalog({
      vendors: [{ id: "mengbot", name: "MengBot", capabilities: { realtime: {
        base_url: "wss://gw.example/api/v1/realtime", model: "Doubao-Seed-Realtime-1.0", protocol, models: MODELS,
      } } }],
    })?.capabilities.realtime;
    expect(bundle("doubao-realtime")).toMatchObject({ protocol: "doubao-realtime", models: MODELS });
    expect(bundle("doubao-duplex")).toMatchObject({ protocol: "doubao-duplex" });
    // Unknown transports are still dropped, never written as a setting.
    expect(bundle("openai-realtime-experimental")?.protocol).toBeUndefined();
  });
});
