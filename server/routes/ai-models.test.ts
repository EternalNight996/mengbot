import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { DATA_DIR } from "../config.ts";
import { catalogOfferRow, createAiModelRoutes, priceUnitLabel, staticCatalogRow } from "./ai-models.ts";

describe("the word after a price", () => {
  it("names the unit the gateway declared, and falls back to 次", () => {
    expect(priceUnitLabel("image")).toBe("张");
    expect(priceUnitLabel("1k_chars")).toBe("千字");
    expect(priceUnitLabel("minute")).toBe("分钟");
    expect(priceUnitLabel("second")).toBe("秒");
    for (const other of ["call", "video", "", undefined, null, 3]) expect(priceUnitLabel(other), String(other)).toBe("次");
  });
});

describe("the model catalogue without a gateway credential", () => {
  const configPath = () => join(DATA_DIR, "config.json");
  const callModels = async (options: Parameters<typeof createAiModelRoutes>[0] = {}) => {
    const route = createAiModelRoutes(options);
    let status = 0;
    let body: Record<string, unknown> | null = null;
    const headers: Record<string, string> = {};
    const ctx = {
      req: {} as never,
      res: { setHeader: (name: string, value: string) => { headers[name] = value; } } as never,
      url: new URL("http://127.0.0.1/api/ai-models"),
      path: "/api/ai-models",
      method: "GET",
      auth: {} as never,
      json: ((_res: unknown, code: number, value: Record<string, unknown>) => { status = code; body = value; return Promise.resolve(); }) as never,
      readBody: (async () => "") as never,
    };
    await route(ctx);
    return { status, body: body as unknown as { origin: string; capabilities: { chat: Array<Record<string, unknown>>; image: unknown[]; video: unknown[]; call: Array<Record<string, unknown>>; voice: { tts: unknown[]; asr: unknown[] }; judge: unknown[] }; recent: unknown[] }, headers };
  };

  it("returns no aggregate offers or cache when signed out, but keeps the person's own chat instance", async () => {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(configPath(), JSON.stringify({
      mengbotAccount: { connected: false },
      instances: {
        mine: { driver: "openai-compat", displayName: "My own gateway", access: "api", enabled: true, config: { model: "my-own-chat" } },
        // The app-managed account instance is account data: even if still enabled it must not leak out.
        mengbotAccount: { driver: "openai-compat", displayName: "MengBot account", access: "api", enabled: true, config: { model: "account-chat" } },
        off: { driver: "openai-compat", displayName: "Disabled own", access: "api", enabled: false, config: { model: "disabled-chat" } },
      },
    }));
    try {
      const { status, body, headers } = await callModels();
      expect(status).toBe(200);
      expect(headers["cache-control"]).toBe("no-store");
      expect(body.origin).toBe("aggregate");
      expect(body.capabilities.chat).toEqual([{ id: "own:mine/my-own-chat", model: "my-own-chat", label: "My own gateway · my-own-chat", provider: "mine", operation: "chat", source: "own", connected: true, modelType: "chat", typeSource: "adapter", availableTypes: ["chat", "realtime"], routable: true }]);
      expect(body.capabilities.image).toEqual([]);
      expect(body.capabilities.video).toEqual([]);
      expect(body.capabilities.call).toEqual([]);
      expect(body.capabilities.voice).toEqual({ tts: [], asr: [] });
      expect(body.capabilities.judge).toEqual([]);
      expect(body.recent).toEqual([]);
      const serialized = JSON.stringify(body);
      expect(serialized).not.toContain("mb:");
      expect(serialized).not.toContain("account-chat");
      expect(serialized).not.toContain("disabled-chat");
    } finally {
      rmSync(configPath(), { force: true });
    }
  });

  it("answers with empty aggregate buckets when there is no config at all", async () => {
    rmSync(configPath(), { force: true });
    const { status, body } = await callModels();
    expect(status).toBe(200);
    expect(body.capabilities.chat).toEqual([]);
    expect(body.capabilities.image).toEqual([]);
    expect(body.capabilities.judge).toEqual([]);
    expect(body.recent).toEqual([]);
  });

  it("advertises a registry-discovered realtime model saved in typedModels only while the live catalog still offers it", async () => {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(configPath(), JSON.stringify({
      mengbotAccount: { connected: false },
      instances: {
        mine: {
          driver: "openai-compat", displayName: "Mine", access: "api", enabled: true, config: { model: "plain-default" },
          typedModels: ["dyn-rt"], modelTypes: { "dyn-rt": "realtime", "ghost-rt": "realtime" },
        },
      },
    }));
    let live = ["plain-default", "dyn-rt"];
    try {
      const present = await callModels({ liveModels: () => live });
      expect(present.status).toBe(200);
      expect(present.body.capabilities.call.map((row) => row.id)).toEqual(["own:mine/dyn-rt"]);
      expect(present.body.capabilities.call[0]).toMatchObject({ model: "dyn-rt", operation: "call", source: "own", connected: true, modelType: "realtime", declaredType: "realtime", typeSource: "declared", routable: true });
      // Not an extra/default, so it is never advertised as ordinary chat and its realtime declaration does not touch config.model.
      expect(present.body.capabilities.chat.map((row) => row.id)).toEqual(["own:mine/plain-default"]);
      expect(JSON.stringify(present.body)).not.toContain("ghost-rt");

      // Registry refresh drops the discovered model: the persisted snapshot no longer advertises a callable row.
      live = ["plain-default"];
      const removed = await callModels({ liveModels: () => live });
      expect(removed.status).toBe(200);
      expect(removed.body.capabilities.call).toEqual([]);
      const serialized = JSON.stringify(removed.body);
      expect(serialized).not.toContain("dyn-rt");
      expect(serialized).not.toContain("ghost-rt");
    } finally {
      rmSync(configPath(), { force: true });
    }
  });

  it("lists only effective chat models under chat and puts routable realtime-typed own models under call with type metadata", async () => {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(configPath(), JSON.stringify({
      mengbotAccount: { connected: false },
      instances: {
        mine: {
          driver: "openai-compat", displayName: "Mine", access: "api", enabled: true, config: { model: "chat-main" },
          extraModels: ["rt-main", "rt-extra"], disabledModels: ["disabled-rt"],
          modelTypes: { "chat-main": "chat", "rt-main": "realtime", "rt-extra": "realtime", "disabled-rt": "realtime", "ghost-rt": "realtime" },
        },
        rtDefault: { driver: "openai-compat", displayName: "RT only", access: "api", enabled: true, config: { model: "only-rt" }, modelTypes: { "only-rt": "realtime" } },
        plain: { driver: "openai-compat", displayName: "Plain", access: "api", enabled: true, config: { model: "plain-chat" } },
        hiddenRt: { driver: "openai-compat", displayName: "Hidden", access: "api", enabled: true, hidden: true, config: { model: "hidden-rt" }, modelTypes: { "hidden-rt": "realtime" } },
        offRt: { driver: "openai-compat", displayName: "Off", access: "api", enabled: false, config: { model: "off-rt" }, modelTypes: { "off-rt": "realtime" } },
        claudeish: { driver: "claudeAgent", displayName: "Claude", access: "subscription", enabled: true, config: { model: "c-rt" }, modelTypes: { "c-rt": "realtime" } },
      },
    }));
    try {
      const { status, body } = await callModels();
      expect(status).toBe(200);
      expect(body.capabilities.chat.map((row) => row.id)).toEqual(["own:mine/chat-main", "own:plain/plain-chat"]);
      expect(body.capabilities.chat.find((row) => row.id === "own:mine/chat-main")).toMatchObject({
        modelType: "chat", declaredType: "chat", typeSource: "declared", availableTypes: ["chat", "realtime"], routable: true, operation: "chat", source: "own", connected: true,
      });
      const plain = body.capabilities.chat.find((row) => row.id === "own:plain/plain-chat")!;
      expect(plain).toMatchObject({ modelType: "chat", typeSource: "adapter", availableTypes: ["chat", "realtime"], routable: true });
      expect(plain).not.toHaveProperty("declaredType");
      expect(body.capabilities.call.map((row) => row.id)).toEqual(["own:mine/rt-extra", "own:mine/rt-main", "own:rtDefault/only-rt"]);
      for (const row of body.capabilities.call) {
        expect(row).toMatchObject({ operation: "call", source: "own", connected: true, modelType: "realtime", declaredType: "realtime", typeSource: "declared", availableTypes: ["chat", "realtime"], routable: true });
      }
      expect(body.capabilities.call.find((row) => row.id === "own:mine/rt-main")).toMatchObject({ model: "rt-main", label: "Mine · rt-main", provider: "mine" });
      const serialized = JSON.stringify(body);
      for (const hidden of ["disabled-rt", "ghost-rt", "hidden-rt", "off-rt", "c-rt", "account-chat"]) expect(serialized).not.toContain(hidden);
      expect(body.capabilities.call.some((row) => row.id === "own:rtDefault/only-rt")).toBe(true);
      expect(body.capabilities.chat.some((row) => row.id === "own:rtDefault/only-rt")).toBe(false);
      expect(body.capabilities.chat.some((row) => row.id === "own:mine/rt-main")).toBe(false);
    } finally {
      rmSync(configPath(), { force: true });
    }
  });
});

describe("aggregate offer rows keep sales state and real-traffic readiness separate", () => {
  const base = {
    modelId: "deepseek-v4-1-flash-261214",
    displayName: "DeepSeek V4.1 Flash",
    vendor: "deepseek",
    available: true,
    availabilityReason: null,
    availabilityScope: "catalog",
    upstreamHealth: { status: "ok", healthChecked: true, checkedAt: "2026-12-21T00:00:00Z" },
  };
  const verified = { state: "verified", routeReady: true, reason: null, reasonCodes: [], recent: { windowHours: 24, success: 12, error: 0 }, observedAt: "2026-12-21T05:00:00Z", stale: false, source: "traffic" };

  it("explicit true stays boolean true and passes readiness/health structures through untouched", () => {
    const row = catalogOfferRow({ ...base, readiness: verified }, "chat");
    expect(row).toMatchObject({ id: "mb:deepseek-v4-1-flash-261214", model: "deepseek-v4-1-flash-261214", operation: "chat", available: true, availabilityReason: null, reason: null });
    expect(row.readiness).toBe(verified);
    expect(row.upstreamHealth).toBe(base.upstreamHealth);
    expect(row.availabilityScope).toBe("catalog");
  });

  it.each([
    ["degraded", true, "近期真实调用失败"],
    ["unavailable", false, "当前账号未获模型授权"],
    ["unknown", true, "尚无近期真实调用样本"],
  ] as const)("%s readiness is preserved without turning it into verified", (state, routeReady, reason) => {
    const readiness = { state, routeReady, reason, source: "traffic" };
    const row = catalogOfferRow({ ...base, readiness }, "chat");
    expect(row.available).toBe(true);
    expect(row.readiness).toBe(readiness);
    expect((row.readiness as { state: string }).state).not.toBe("verified");
  });

  it("passes a non-applicable readiness object through intact (routeReady:null, source/reasonCodes retained)", () => {
    const readiness = { state: "unknown", applicable: false, routeReady: null, reason: null, reasonCodes: ["not_gateway_routed"], recent: { windowHours: 24, success: null, error: null }, observedAt: null, stale: false, source: "not_applicable" };
    const row = catalogOfferRow({ ...base, readiness }, "image");
    expect(row.available).toBe(true);
    expect(row.availabilityReason).toBeNull();
    expect(row.reason).toBeNull();
    expect(row.readiness).toBe(readiness);
    expect(row.readiness).toMatchObject({ applicable: false, routeReady: null, source: "not_applicable", reasonCodes: ["not_gateway_routed"] });
  });

  it("explicit false carries the exact same reason in both compatibility fields", () => {
    const row = catalogOfferRow({ ...base, available: false, availabilityReason: "待定价", reason: "ignored alias" }, "chat");
    expect(row).toMatchObject({ available: false, availabilityReason: "待定价", reason: "待定价" });
  });

  it("missing available is never defaulted to healthy", () => {
    const { available: _omit, ...legacyWithoutState } = base;
    const row = catalogOfferRow({ ...legacyWithoutState, availabilityReason: undefined }, "chat");
    expect(row.available).toBe(false);
    expect(row.availabilityReason).toBe("网关未提供可用性状态");
    expect(row.reason).toBe(row.availabilityReason);
    expect(row.readiness).toBeUndefined();
  });

  it("legacy apikey true without readiness remains sellable but carries no verified readiness", () => {
    const row = catalogOfferRow({ modelId: "legacy-model", available: true }, "chat");
    expect(row).toMatchObject({ available: true, availabilityReason: null, reason: null });
    expect(row.readiness).toBeUndefined();
  });

  it("static fallback is explicitly unverified/unavailable and never pretends it probed upstream", () => {
    const row = staticCatalogRow({ id: "mb:old", model: "old", label: "Old", available: true }, "chat", "¥1/次");
    expect(row).toMatchObject({ id: "mb:old", available: false, availabilityReason: "离线目录，可用性尚未确认", reason: "离线目录，可用性尚未确认", price: "¥1/次" });
    expect(row.readiness).toMatchObject({ state: "unknown", routeReady: false, source: "static" });
  });
});
