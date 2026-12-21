import { describe, expect, it, vi } from "vitest";
import { fetchSelfModelRegistry, parseSelfModelRegistry, type SelfModelRecord, type SelfModelRegistry } from "./self-models";

function record(type: SelfModelRecord["type"], patch: Partial<SelfModelRecord> = {}): SelfModelRecord {
  return {
    id: `id:${type}`, scope: "self", connectionId: `instance:${type}`, providerId: `provider-${type}`, providerLabel: `Provider ${type}`,
    source: "instance", upstreamModel: `upstream-${type}`, displayName: `Display ${type}`, type, typeSource: "adapter",
    allowedTypes: [type], typeEditable: false, routeId: `own:${type}`, routable: true, enabled: true, ready: true, ...patch,
  };
}

const fixture = (): SelfModelRegistry => ({
  version: 1,
  generatedAt: "2026-12-20T04:00:00.000Z",
  models: [
    record("chat", { typeSource: "declared", declaredType: "chat", allowedTypes: ["chat", "realtime"], typeEditable: true, protocol: "openai-compat", routeId: "own:gateway/gpt-chat", meta: { custom: true } }),
    record("image", { source: "native-adapter", connectionId: "adapter:custom", providerId: "custom", providerLabel: "Custom endpoint", typeSource: "adapter", typeEditable: false, protocol: "custom", meta: { custom: true } }),
    record("video", { source: "native-adapter", typeSource: "adapter", enabled: false, ready: false, reason: "Provider is switched off.", protocol: "ark-task" }),
    record("tts", { source: "native-adapter", connectionId: "adapter:fish", providerId: "fish", providerLabel: "Fish Audio", meta: { voice: "voice-1", voicesCount: 2 } }),
    record("asr", { source: "native-adapter", ready: false, reason: "Speech transcription endpoint credentials are not ready.", protocol: "openai-compatible" }),
    record("realtime", { typeSource: "declared", declaredType: "realtime", allowedTypes: ["chat", "realtime"], typeEditable: true }),
    record("decision", { source: "native-adapter", typeSource: "adapter", providerLabel: "Jev", protocol: "jev" }),
  ],
  counts: { chat: 1, image: 1, video: 1, tts: 1, asr: 1, realtime: 1, decision: 1 },
  readyCounts: { chat: 1, image: 1, video: 0, tts: 1, asr: 0, realtime: 1, decision: 1 },
});

describe("parseSelfModelRegistry", () => {
  it("keeps every registry field, all seven types, counts and ready counts", () => {
    const parsed = parseSelfModelRegistry(fixture())!;
    expect(parsed).not.toBeNull();
    expect(parsed.version).toBe(1);
    expect(parsed.generatedAt).toBe("2026-12-20T04:00:00.000Z");
    expect(parsed.models).toHaveLength(7);
    expect(parsed.models.map((model) => model.type)).toEqual(["chat", "image", "video", "tts", "asr", "realtime", "decision"]);
    expect(parsed.counts).toEqual({ chat: 1, image: 1, video: 1, tts: 1, asr: 1, realtime: 1, decision: 1 });
    expect(parsed.readyCounts).toEqual({ chat: 1, image: 1, video: 0, tts: 1, asr: 0, realtime: 1, decision: 1 });
    expect(parsed.models[0]).toMatchObject({
      id: "id:chat", scope: "self", connectionId: "instance:chat", providerId: "provider-chat", providerLabel: "Provider chat",
      source: "instance", upstreamModel: "upstream-chat", displayName: "Display chat", typeSource: "declared", declaredType: "chat",
      allowedTypes: ["chat", "realtime"], typeEditable: true, routable: true, enabled: true, ready: true, protocol: "openai-compat", routeId: "own:gateway/gpt-chat",
    });
    expect(parsed.models[0]!.meta).toEqual({ custom: true });
    expect(parsed.models[3]!.meta).toEqual({ voice: "voice-1", voicesCount: 2 });
    expect(parsed.models[2]).toMatchObject({ enabled: false, ready: false, reason: "Provider is switched off." });
  });

  it("ignores unknown types and malformed rows, tolerates missing lists and counts, and drops unknown meta keys", () => {
    const parsed = parseSelfModelRegistry({
      version: 1,
      generatedAt: 123,
      models: [
        { ...record("chat"), id: " good ", meta: { voice: "v", custom: true, token: "must-not-survive", url: "https://secret.example" } },
        { ...record("chat"), id: "good" },
        { ...record("chat"), id: "future", type: "embedding" },
        { ...record("chat"), id: "" }, null, "bad",
        { id: "minimal", type: "asr" },
      ],
    })!;
    expect(parsed.models.map((model) => model.id)).toEqual(["good", "minimal"]);
    expect(parsed.counts).toEqual({ chat: 1, image: 0, video: 0, tts: 0, asr: 1, realtime: 0, decision: 0 });
    expect(parsed.readyCounts).toEqual({ chat: 1, image: 0, video: 0, tts: 0, asr: 0, realtime: 0, decision: 0 });
    expect(parsed.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(parsed.models[0]!.meta).toEqual({ voice: "v", custom: true });
    expect(JSON.stringify(parsed)).not.toContain("must-not-survive");
    expect(parsed.models[1]).toMatchObject({ id: "minimal", scope: "self", upstreamModel: "minimal", displayName: "minimal", typeSource: "legacy", enabled: true, ready: false, routable: false, allowedTypes: [] });
    expect(parsed.models[1]).not.toHaveProperty("reason");
    const missing = parseSelfModelRegistry({ version: 1 })!;
    expect(missing.models).toEqual([]);
    expect(missing.readyCounts).toEqual({ chat: 0, image: 0, video: 0, tts: 0, asr: 0, realtime: 0, decision: 0 });
  });

  it("rejects a non-object, a wrong version or a non-array model list", () => {
    expect(parseSelfModelRegistry(null)).toBeNull();
    expect(parseSelfModelRegistry("nope")).toBeNull();
    expect(parseSelfModelRegistry({ version: 2, models: [] })).toBeNull();
    expect(parseSelfModelRegistry({ version: 1, models: "not-an-array" })).toMatchObject({ models: [] });
  });
});

describe("fetchSelfModelRegistry", () => {
  const answer = (status: number, body: unknown) => vi.fn(async () => ({ status, ok: status >= 200 && status < 300, json: async () => body })) as unknown as typeof fetch;

  it("GETs the public catalogue without credentials and returns the parsed snapshot", async () => {
    const fetchImpl = answer(200, fixture());
    const result = await fetchSelfModelRegistry(fetchImpl);
    expect(result).toEqual({ status: "ready", registry: fixture() });
    expect(fetchImpl).toHaveBeenCalledWith("/api/self-models", { method: "GET", headers: { accept: "application/json" }, cache: "no-store" });
    expect(JSON.stringify((fetchImpl as unknown as { mock: { calls: unknown[] } }).mock.calls)).not.toMatch(/authorization|bearer|api[_-]?key|token/i);
  });

  it("distinguishes an old server without the route from a failed or malformed response", async () => {
    expect(await fetchSelfModelRegistry(answer(404, {}))).toEqual({ status: "unsupported" });
    expect(await fetchSelfModelRegistry(answer(500, {}))).toEqual({ status: "error" });
    expect(await fetchSelfModelRegistry(answer(200, { version: 2, models: [] }))).toEqual({ status: "error" });
    const broken = vi.fn(async () => { throw new Error("offline"); }) as unknown as typeof fetch;
    expect(await fetchSelfModelRegistry(broken)).toEqual({ status: "error" });
    const badJson = vi.fn(async () => ({ status: 200, ok: true, json: async () => { throw new SyntaxError("not json"); } })) as unknown as typeof fetch;
    expect(await fetchSelfModelRegistry(badJson)).toEqual({ status: "error" });
  });
});
