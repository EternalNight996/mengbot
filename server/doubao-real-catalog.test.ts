import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import type { AppConfig } from "./config.ts";
import { aggregateEntries, resolveAiModel, setAiCatalogForTesting } from "./ai-model-resolver.ts";
import { VENDOR_BUNDLES, type VendorBundle } from "./model-catalog/capability-bundles.ts";
import { mergeBundles, remoteBundleFromCatalog } from "./model-catalog/bundles-remote.ts";
import { liveDomesticSettings, liveSettingsFor, liveSetupProblem } from "./live/live-settings.ts";
import { capabilityWiring } from "./vendor-bundles.ts";
import { DOUBAO_DUPLEX_ROUTE, DOUBAO_REALTIME_ROUTE, canonicalLiveProtocol, doubaoLivRouteFor, isDoubaoLiveProtocol } from "../shared/live-providers.ts";

/** Shaped like GET https://apikey.mengbot.com.cn/api/v1/catalog: the gateway labels the capability openai-ws
 * but publishes the real transports per model under relays[] as moss-live / seeduplex / seed-realtime. */
const fixture = JSON.parse(readFileSync(new URL("./model-catalog/fixtures/mengbot-catalog.realtime.json", import.meta.url), "utf8")) as unknown;

const cfgFor = (modelId: string | null, takeover = false) => ({
  mengbotAccount: { connected: true, token: "mb-gateway-secret", baseUrl: "https://gw.example/api/v1" },
  ai: { takeover, caps: modelId ? { call: { mode: "fixed" as const, modelId } } : {} },
}) as unknown as AppConfig;

afterEach(() => setAiCatalogForTesting(VENDOR_BUNDLES, "static"));

describe("real main-gateway protocol names", () => {
  it("accepts moss-live / seeduplex / seed-realtime as aliases of the desktop's driver names", () => {
    expect(canonicalLiveProtocol("moss-live")).toBe("moss");
    expect(canonicalLiveProtocol("seeduplex")).toBe("doubao-duplex");
    expect(canonicalLiveProtocol("seed-realtime")).toBe("doubao-realtime");
    expect(canonicalLiveProtocol("doubao-duplex")).toBe("doubao-duplex");
    expect(canonicalLiveProtocol("doubao-realtime")).toBe("doubao-realtime");
    expect(canonicalLiveProtocol("openai-ws")).toBe("openai-ws");
    expect(canonicalLiveProtocol("not-a-protocol")).toBeUndefined();
    expect(canonicalLiveProtocol("")).toBeUndefined();
    expect(canonicalLiveProtocol(null)).toBeUndefined();
    expect(isDoubaoLiveProtocol("seed-realtime")).toBe(true);
    expect(isDoubaoLiveProtocol("seeduplex")).toBe(true);
    expect(doubaoLivRouteFor("gateway-model-name", "seed-realtime")).toEqual(DOUBAO_REALTIME_ROUTE);
    expect(doubaoLivRouteFor("gateway-model-name", "seeduplex")).toEqual(DOUBAO_DUPLEX_ROUTE);
    expect(doubaoLivRouteFor("moss-vl-realtime-1.0", "seeduplex")).toBeNull();
  });

  it("reads the real catalog fixture: relay transports are kept canonically instead of becoming undefined", () => {
    const remote = remoteBundleFromCatalog(fixture);
    expect(remote).not.toBeNull();
    const realtime = remote!.capabilities.realtime!;
    expect(realtime.protocol).toBe("openai-ws");
    expect(realtime.models).toEqual(["moss-vl-realtime-1.0", "doubao-seed-duplex-1.2.6.1", "Doubao-Seed-Realtime-1.0"]);
    expect(realtime.relays).toEqual([
      { model: "moss-vl-realtime-1.0", protocol: "moss", path: "/api/v1/realtime", engine: "moss", available: true },
      { model: "doubao-seed-duplex-1.2.6.1", protocol: "doubao-duplex", path: "/api/v1/realtime/volc", engine: "volc", available: true },
      { model: "Doubao-Seed-Realtime-1.0", protocol: "doubao-realtime", path: "/api/v1/realtime/volc-realtime", engine: "volc", available: true },
    ]);
  });

  it.each([
    ["moss-live", "moss"],
    ["seeduplex", "doubao-duplex"],
    ["seed-realtime", "doubao-realtime"],
  ] as const)("accepts a capability-level protocol %s from the gateway and stores it as %s", (wireName, canonical) => {
    const bundle = remoteBundleFromCatalog({
      vendors: [{ id: "mengbot", name: "MengBot", capabilities: { realtime: {
        base_url: "wss://apikey.mengbot.com.cn/api/v1/realtime", model: "Doubao-Seed-Realtime-1.0", auth: "bearer", protocol: wireName,
      } } }],
    });
    expect(bundle?.capabilities.realtime?.protocol).toBe(canonical);
  });
});

describe("cross-end: real gateway catalog → desktop resolver → live settings", () => {
  function useRealCatalog(): VendorBundle[] {
    const remote = remoteBundleFromCatalog(fixture);
    expect(remote).not.toBeNull();
    const bundles = [...mergeBundles(VENDOR_BUNDLES, remote!)];
    setAiCatalogForTesting(bundles, "aggregate");
    return bundles;
  }

  it("keeps a concrete driver protocol on every realtime model, never undefined", () => {
    useRealCatalog();
    const protocols = Object.fromEntries(aggregateEntries("call").map((entry) => [entry.model, entry.protocol]));
    expect(protocols["moss-vl-realtime-1.0"]).toBe("moss");
    expect(protocols["doubao-seed-duplex-1.2.6.1"]).toBe("doubao-duplex");
    expect(protocols["Doubao-Seed-Realtime-1.0"]).toBe("doubao-realtime");
    expect(Object.values(protocols).every((protocol) => typeof protocol === "string" && protocol.length > 0)).toBe(true);
  });

  it.each([
    ["Doubao-Seed-Realtime-1.0", "doubao-realtime", "doubao-realtime", "wss://gw.example/api/v1/realtime/volc-realtime"],
    ["doubao-seed-duplex-1.2.6.1", "doubao-duplex", "doubao-duplex", "wss://gw.example/api/v1/realtime/volc-duplex"],
    ["moss-vl-realtime-1.0", "moss", "mengbot", "wss://gw.example/api/v1/realtime"],
  ] as const)("fixed mb:%s resolves protocol %s → provider %s at %s", (model, protocol, provider, endpoint) => {
    useRealCatalog();
    const cfg = cfgFor(`mb:${model}`);
    expect(resolveAiModel(cfg, "call", "call")).toMatchObject({ ok: true, source: "mb", model, protocol });
    expect(liveDomesticSettings(cfg)).toMatchObject({ provider, endpoint, model });
    expect(liveSettingsFor(cfg)).toMatchObject({ configured: true, provider, liveEndpoint: endpoint, liveModel: model });
    expect(liveSetupProblem(cfg)).toBeNull();
  });

  it("auto mode still opens the real catalogue's default MOSS relay on the legacy path", () => {
    useRealCatalog();
    const cfg = cfgFor(null, true);
    expect(resolveAiModel(cfg, "call", "call")).toMatchObject({ ok: true, source: "mb", model: "moss-vl-realtime-1.0", protocol: "moss" });
    expect(liveDomesticSettings(cfg)).toMatchObject({ provider: "mengbot", endpoint: "wss://gw.example/api/v1/realtime", model: "moss-vl-realtime-1.0" });
  });

  it("wires the gateway bundle's realtime capability using the canonical transport it actually publishes", () => {
    const bundles = useRealCatalog();
    const own = bundles.find((bundle) => bundle.id === "mengbot")!;
    expect(capabilityWiring(own, "realtime")).toMatchObject({
      status: "wired", slot: "openaiLiveKey",
      patch: { live: { provider: "mengbot", liveEndpoint: "wss://apikey.mengbot.com.cn/api/v1/realtime", liveModel: "moss-vl-realtime-1.0" } },
    });
    for (const [wire, provider, suffix] of [["seeduplex", "doubao-duplex", "/volc-duplex"], ["seed-realtime", "doubao-realtime", "/volc-realtime"]] as const) {
      const model = wire === "seeduplex" ? "doubao-seed-duplex-1.2.6.1" : "Doubao-Seed-Realtime-1.0";
      const handBuilt: VendorBundle = { ...own, capabilities: { realtime: {
        baseUrl: "wss://apikey.mengbot.com.cn/api/v1/realtime", model, auth: "bearer", protocol: wire,
      } } };
      expect(capabilityWiring(handBuilt, "realtime")).toMatchObject({
        status: "wired", slot: "openaiLiveKey",
        patch: { live: { provider, liveEndpoint: `wss://apikey.mengbot.com.cn/api/v1/realtime${suffix}`, liveModel: model } },
      });
    }
  });
});
