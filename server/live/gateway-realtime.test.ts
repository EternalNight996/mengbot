import { describe, expect, it } from "vitest";
import { classifyGatewayRealtime, gatewayRelayUrl, gatewayRealtimeDriver, gatewayWsOrigin } from "./gateway-realtime.ts";

const MOSS = { protocol: "moss-live", path: "/api/v1/realtime", available: true } as const;
const DUPLEX = { protocol: "seeduplex", path: "/api/v1/realtime/volc-duplex", wireModel: "1.2.6.1", available: true } as const;
const SEED_REALTIME = { protocol: "seed-realtime", driver: "volc-realtime", engine: "volc-realtime", path: "/api/v1/realtime/volc-realtime", wireModel: "1.3.0.0", supportsVideo: true, billing: "official_voice_video", available: true } as const;

const source = {
  model: "moss-vl-realtime-1.0",
  protocol: "moss-live",
  modelRoutes: {
    "moss-vl-realtime-1.0": MOSS,
    "doubao-seed-duplex-1.2.6.1": DUPLEX,
    "doubao-seed-realtime-1.0": SEED_REALTIME,
  },
};

describe("which gateway realtime relays this client can drive", () => {
  it("maps only the protocols with a client driver, including the SeedRealtime AV line", () => {
    expect(gatewayRealtimeDriver("moss-live")).toBe("moss");
    expect(gatewayRealtimeDriver("moss")).toBe("moss");
    expect(gatewayRealtimeDriver("seeduplex")).toBe("seeduplex");
    expect(gatewayRealtimeDriver("seed-realtime")).toBe("seed-realtime");
    // The catalogue's declared driver id disambiguates a relay whose protocol spelling differs or was omitted.
    expect(gatewayRealtimeDriver("volc-realtime")).toBe("seed-realtime");
    expect(gatewayRealtimeDriver("unknown-wire", "volc-realtime")).toBe("seed-realtime");
    expect(gatewayRealtimeDriver("", "seeduplex")).toBe("seeduplex");
    for (const other of ["openai-ws", "seed-asr-realtime", "", undefined]) expect(gatewayRealtimeDriver(other), String(other)).toBeNull();
  });

  it("keeps MOSS-Live on the MOSS driver, with its declared path", () => {
    expect(classifyGatewayRealtime(source, "moss-vl-realtime-1.0")).toEqual({
      protocol: "moss-live", driver: "moss", path: "/api/v1/realtime", available: true, executable: true,
    });
  });

  it("routes the Seeduplex model to the Seeduplex driver with its wire model and relay path", () => {
    expect(classifyGatewayRealtime(source, "doubao-seed-duplex-1.2.6.1")).toEqual({
      protocol: "seeduplex", driver: "seeduplex", path: "/api/v1/realtime/volc-duplex", wireModel: "1.2.6.1", available: true, executable: true,
    });
  });

  it("routes an available SeedRealtime relay to its AV driver with path, wire model and declared camera support", () => {
    expect(classifyGatewayRealtime(source, "doubao-seed-realtime-1.0")).toEqual({
      protocol: "seed-realtime", driver: "seed-realtime", path: "/api/v1/realtime/volc-realtime", wireModel: "1.3.0.0", supportsVideo: true, available: true, executable: true,
    });
  });

  it("refuses protocols this build has no driver for — even when the gateway marks them available", () => {
    const asrLike = classifyGatewayRealtime({ ...source, modelRoutes: { "seed-asr-realtime-2.0": { protocol: "openai-ws", path: "/api/v1/realtime/asr", available: true } } }, "seed-asr-realtime-2.0");
    expect(asrLike).toMatchObject({ protocol: "openai-ws", available: true, executable: false });
    expect(asrLike.driver).toBeUndefined();
    expect(asrLike.reason).toContain("openai-ws");
  });

  it("keeps an unavailable, incomplete or audio-only SeedRealtime declaration non-executable with a clear reason", () => {
    const denied = classifyGatewayRealtime({ ...source, modelRoutes: { "doubao-seed-realtime-1.0": { ...SEED_REALTIME, available: false, reason: "上游未授权" } } }, "doubao-seed-realtime-1.0");
    expect(denied).toMatchObject({ protocol: "seed-realtime", driver: "seed-realtime", available: false, executable: false });
    expect(denied.reason).toContain("上游未授权");
    const missing = classifyGatewayRealtime({ ...source, modelRoutes: { "doubao-seed-realtime-1.0": { driver: "volc-realtime", protocol: "seed-realtime", available: true } } }, "doubao-seed-realtime-1.0");
    expect(missing).toMatchObject({ driver: "seed-realtime", available: true, executable: false });
    expect(missing.reason).toContain("SeedRealtime");
    const audioOnly = classifyGatewayRealtime({ ...source, modelRoutes: { "doubao-seed-realtime-1.0": { ...SEED_REALTIME, supportsVideo: false } } }, "doubao-seed-realtime-1.0");
    expect(audioOnly).toMatchObject({ driver: "seed-realtime", available: true, executable: false, supportsVideo: false });
    expect(audioOnly.reason).toContain("不支持摄像头");
  });

  it("honours an availability=false route for a protocol that does have a driver", () => {
    const denied = classifyGatewayRealtime({ ...source, modelRoutes: { "doubao-seed-duplex-1.2.6.1": { ...DUPLEX, available: false, reason: "上游线路未授权" } } }, "doubao-seed-duplex-1.2.6.1");
    expect(denied).toMatchObject({ protocol: "seeduplex", driver: "seeduplex", available: false, executable: false });
    expect(denied.reason).toContain("上游线路未授权");
  });

  it("does not treat a model missing from the declared routes as routable", () => {
    const missing = classifyGatewayRealtime(source, "doubao-seed-asr-realtime-2.0");
    expect(missing).toMatchObject({ protocol: "", available: false, executable: false });
    expect(missing.driver).toBeUndefined();
    expect(missing.reason).toBeTruthy();
  });

  it("fills missing Seeduplex route fields only for the exact known model id", () => {
    // Older/partial metadata: declares the protocol but omits wire_model/path.
    const partial = classifyGatewayRealtime({ model: "doubao-seed-duplex-1.2.6.1", modelRoutes: { "doubao-seed-duplex-1.2.6.1": { protocol: "seeduplex", available: true } } }, "doubao-seed-duplex-1.2.6.1");
    expect(partial).toMatchObject({ driver: "seeduplex", path: "/api/v1/realtime/volc-duplex", wireModel: "1.2.6.1", available: true, executable: true });
    // The fallback never overrides an explicit refusal.
    const refused = classifyGatewayRealtime({ model: "doubao-seed-duplex-1.2.6.1", modelRoutes: { "doubao-seed-duplex-1.2.6.1": { protocol: "seeduplex", available: false } } }, "doubao-seed-duplex-1.2.6.1");
    expect(refused).toMatchObject({ available: false, executable: false });
    // No prefix guessing: a different model with incomplete Seeduplex metadata is not wired.
    const other = classifyGatewayRealtime({ model: "x", modelRoutes: { "doubao-seed-duplex-9.9.9": { protocol: "seeduplex", available: true } } }, "doubao-seed-duplex-9.9.9");
    expect(other).toMatchObject({ protocol: "seeduplex", available: true, executable: false });
    expect(other.wireModel).toBeUndefined();
    expect(other.reason).toContain("Seeduplex");
  });

  it("keeps the pre-relay catalogue shape working for MOSS only", () => {
    // The oldest gateway entries carried no protocol at all: the aggregate relay was only MOSS-Live then.
    expect(classifyGatewayRealtime({ model: "live-one" }, "live-one")).toMatchObject({ driver: "moss", executable: true });
    // A capability-level protocol describes its default relay; an old entry naming an unsupported protocol is not executable.
    expect(classifyGatewayRealtime({ model: "x", protocol: "openai-ws" }, "x")).toMatchObject({ protocol: "openai-ws", executable: false });
    expect(classifyGatewayRealtime({ model: "x", protocol: "openai-ws" }, "x").driver).toBeUndefined();
    // Pre-relay catalogues labelled their one MOSS relay "openai-ws"; the exact relay model id still maps to MOSS there.
    expect(classifyGatewayRealtime({ model: "moss-vl-realtime-1.0", protocol: "openai-ws" }, "moss-vl-realtime-1.0")).toMatchObject({ driver: "moss", executable: true });
    // But a per-model route that explicitly says seeduplex/seed-realtime for that id is obeyed, never overridden.
    expect(classifyGatewayRealtime({ model: "moss-vl-realtime-1.0", protocol: "openai-ws", modelRoutes: { "moss-vl-realtime-1.0": { protocol: "seed-realtime", available: true } } }, "moss-vl-realtime-1.0")).toMatchObject({ protocol: "seed-realtime", executable: false });
    // A route-less or partial catalogue that lists the known Seeduplex model must never hand it to the MOSS relay.
    for (const legacy of [
      { model: "doubao-seed-duplex-1.2.6.1" },
      { model: "doubao-seed-duplex-1.2.6.1", protocol: "moss-live" },
      { model: "doubao-seed-duplex-1.2.6.1", protocol: "moss" },
    ]) {
      expect(classifyGatewayRealtime(legacy, "doubao-seed-duplex-1.2.6.1")).toEqual({
        protocol: "seeduplex", driver: "seeduplex", path: "/api/v1/realtime/volc-duplex", wireModel: "1.2.6.1", available: true, executable: true,
      });
    }
  });
});

describe("gateway relay URLs come only from gateway origin + declared relative path", () => {
  it("builds ws/wss URLs and never keeps the API base's own path", () => {
    expect(gatewayWsOrigin("https://apikey.mengbot.com.cn/api/v1")).toBe("wss://apikey.mengbot.com.cn");
    expect(gatewayWsOrigin("http://127.0.0.1:8787/api/v1")).toBe("ws://127.0.0.1:8787");
    expect(gatewayRelayUrl("https://apikey.mengbot.com.cn/api/v1", "/api/v1/realtime/volc-duplex")).toBe("wss://apikey.mengbot.com.cn/api/v1/realtime/volc-duplex");
    expect(gatewayRelayUrl("http://127.0.0.1:8787/api/v1", "/api/v1/realtime/volc-duplex")).toBe("ws://127.0.0.1:8787/api/v1/realtime/volc-duplex");
  });

  it("refuses absolute, protocol-relative, query or traversal paths", () => {
    for (const bad of [undefined, "", "//evil.example/x", "https://evil.example/x", "wss://evil.example/x", "/api/../x", "/api/v1/realtime?x=1", "/api/v1/realtime#x", "api/v1/realtime"]) {
      expect(gatewayRelayUrl("https://apikey.mengbot.com.cn/api/v1", bad), String(bad)).toBeNull();
    }
    expect(gatewayRelayUrl("not a url", "/api/v1/realtime")).toBeNull();
  });
});
