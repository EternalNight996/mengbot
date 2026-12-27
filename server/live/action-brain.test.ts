import { describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../config.ts";
import { parseModelsDirectory, pricingFromApi } from "../model-catalog/model-directory.ts";
import { liveConfigSchema } from "./live-config.ts";
import { liveSettingsFor } from "./live-settings.ts";
import {
  ACTION_BRAIN_MODEL_ID, ACTION_BRAIN_MODEL_IDS, ACTION_BRAIN_MODELS, actionBrainMode, actionBrainOffersUrl, actionBrainTurnDecision, createActionBrainDirectorySource, formatActionBrainPrice,
  parseActionBrainOffer, resolveActionBrain, setActionBrainSnapshotForTesting, type ActionBrainDirectorySnapshot,
} from "./action-brain.ts";

// Snapshot of the public https://apikey.mengbot.com.cn/api/v1/models?include=all row read on 2026-12-27 (14:37 CST).
const MODEL_ROW = {
  id: ACTION_BRAIN_MODEL_ID, object: "model", owned_by: "bytedance", capabilities: ["chat"], x_capability: "chat", x_protocol: "openai-chat",
  x_upstream: { vendor: "bytedance", model: ACTION_BRAIN_MODEL_ID },
  pricing: {
    currency: "CNY", unit: "1M_tokens", official: true, markup_percent: 0, billing_mode: undefined,
    current: { input_cache_miss: 3, input_cache_hit: 0.15, output: 15, audio_input: 45, audio_cache_hit: 2.25, cache_storage_per_m_hour: 0.017 },
    standard: { official: true, markup_percent: 0, currency: "CNY", billing_mode: "official_tokens" },
    components: [
      { meter: "input", label: "非音频输入", price_cny: 3, unit: "1M_tokens" },
      { meter: "audio_input", label: "音频输入", price_cny: 45, unit: "1M_tokens" },
      { meter: "cache_read", label: "非音频缓存命中", price_cny: 0.15, unit: "1M_tokens" },
      { meter: "audio_cache_read", label: "音频缓存命中", price_cny: 2.25, unit: "1M_tokens" },
      { meter: "output", label: "文本输出", price_cny: 15, unit: "1M_tokens" },
      { meter: "cache_storage", label: "缓存存储/小时", price_cny: 0.017, unit: "1M_tokens_hour" },
    ],
  },
};
const OFFER = { modelId: ACTION_BRAIN_MODEL_ID, capability: "chat", listed: true, deprecated: false, available: true, availabilityReason: null, markupPercent: 0 };
const MODELS = parseModelsDirectory({ data: [MODEL_ROW] });
const SNAP: ActionBrainDirectorySnapshot = { models: MODELS, offer: parseActionBrainOffer({ items: [OFFER] })!, loaded: true };
const PRICE = "官方原价（0 加价）：非音频输入 ¥3/百万 tokens · 音频输入 ¥45/百万 tokens · 非音频缓存命中 ¥0.15/百万 tokens · 音频缓存命中 ¥2.25/百万 tokens · 文本输出 ¥15/百万 tokens · 缓存存储/小时 ¥0.017/百万 tokens·小时；按实际 tokens 扣余额";
const cfg = (over: { live?: Record<string, unknown>; account?: Record<string, unknown> } = {}) => ({
  live: { provider: "mengbot", ...over.live },
  mengbotAccount: { connected: true, token: "mb-test-token", baseUrl: "https://apikey.mengbot.com.cn/api/v1", ...over.account },
} as unknown as AppConfig);

describe("desktop-control model selection: Seed2.2 / 2.1 Pro / Evolving / 2.1 Lite", () => {
  it("selects any of the four Seed chat models, reports each availability and never falls back from an unavailable pick", () => {
    const rows = ACTION_BRAIN_MODELS.map((model) => ({ ...MODEL_ROW, id: model.id, x_upstream: { vendor: "bytedance", model: model.id } }));
    const offers = ACTION_BRAIN_MODELS.map((model) => ({ ...OFFER, modelId: model.id, available: model.id !== ACTION_BRAIN_MODEL_IDS[2] }));
    const snapshot: ActionBrainDirectorySnapshot = {
      models: parseModelsDirectory({ data: rows }),
      offers: new Map(offers.map((offer) => [offer.modelId, parseActionBrainOffer({ items: [offer] }, offer.modelId)!])),
      loaded: true,
    };
    const pro = resolveActionBrain(cfg({ live: { actionBrainModel: ACTION_BRAIN_MODEL_IDS[1] } }), snapshot);
    expect(pro).toMatchObject({ model: ACTION_BRAIN_MODEL_IDS[1], label: "doubao-seed-2-1-pro", available: true, selection: { instanceId: "mengbotAccount", model: ACTION_BRAIN_MODEL_IDS[1] } });
    expect(pro.models?.map((model) => [model.model, model.available])).toEqual(ACTION_BRAIN_MODELS.map((model) => [model.id, model.id !== ACTION_BRAIN_MODEL_IDS[2]]));
    const evolving = resolveActionBrain(cfg({ live: { actionBrainModel: ACTION_BRAIN_MODEL_IDS[2] } }), snapshot);
    expect(evolving).toMatchObject({ model: ACTION_BRAIN_MODEL_IDS[2], available: false, reason: "网关当前未开放该模型" });
    expect(evolving.selection).toBeUndefined();
    expect(liveConfigSchema.parse({ actionBrainModel: ACTION_BRAIN_MODEL_IDS[3] }).actionBrainModel).toBe(ACTION_BRAIN_MODEL_IDS[3]);
    // The schema accepts bounded gateway model tokens; membership is resolved against the live directory, not a frozen list.
    expect(liveConfigSchema.parse({ actionBrainModel: "doubao-seed-future-270101" }).actionBrainModel).toBe("doubao-seed-future-270101");
    for (const bad of ["", "bad model id", "a".repeat(81), 12, null]) expect(liveConfigSchema.safeParse({ actionBrainModel: bad }).success, JSON.stringify(bad)).toBe(false);
  });

  it("keeps qwen4-35b-a3b as a multi-protocol model: selectable for desktop control and still a chat model", () => {
    const qwen = { ...MODEL_ROW, id: "qwen4-35b-a3b", owned_by: "qwen", x_upstream: { vendor: "qwen", model: "qwen4-35b-a3b" }, x_use_cases: [{ id: "general_chat", title: "通用对话", kind: "chat", order: 4, role: "chat_model", primary: true }] };
    const snapshot: ActionBrainDirectorySnapshot = {
      models: parseModelsDirectory({ data: [MODEL_ROW, qwen] }),
      offers: new Map([
        [ACTION_BRAIN_MODEL_ID, parseActionBrainOffer({ items: [OFFER] }, ACTION_BRAIN_MODEL_ID)!],
        ["qwen4-35b-a3b", parseActionBrainOffer({ items: [{ ...OFFER, modelId: "qwen4-35b-a3b", capability: "chat", available: true }] }, "qwen4-35b-a3b")!],
      ]),
      loaded: true,
    };
    const picked = resolveActionBrain(cfg({ live: { actionBrainModel: "qwen4-35b-a3b" } }), snapshot);
    expect(picked).toMatchObject({ model: "qwen4-35b-a3b", available: true, selection: { instanceId: "mengbotAccount", model: "qwen4-35b-a3b" } });
    expect(picked.models?.map((option) => option.model)).toContain("qwen4-35b-a3b");
    expect(snapshot.models.get("qwen4-35b-a3b")?.capability).toBe("chat");
  });

  it("derives the desktop-control list from gateway x_use_cases, so a newly published action model works without a client release", () => {
    const ids = [...ACTION_BRAIN_MODEL_IDS, "doubao-seed-future-270101"];
    const rows = ids.map((id) => ({
      ...MODEL_ROW, id, x_upstream: { vendor: "bytedance", model: id },
      x_use_cases: [{ id: "voice_assistant_desktop_control", title: "实时语音助手切换桌面控制", kind: "voice_assistant_with_action_models", order: 2, role: "desktop_action_model", primary: true }],
    }));
    const snapshot = {
      models: parseModelsDirectory({ data: rows }),
      offers: new Map(ids.map((id) => [id, parseActionBrainOffer({ items: [{ ...OFFER, modelId: id }] }, id)!])),
      useCases: [{ id: "voice_assistant_desktop_control", order: 2, title: "实时语音助手切换桌面控制", kind: "voice_assistant_with_action_models", models: ids }],
      loaded: true,
    } as ActionBrainDirectorySnapshot;
    const picked = resolveActionBrain(cfg({ live: { actionBrainModel: "doubao-seed-future-270101" } }), snapshot);
    expect(picked).toMatchObject({ model: "doubao-seed-future-270101", available: true, selection: { instanceId: "mengbotAccount", model: "doubao-seed-future-270101" } });
    expect(picked.models?.map((option) => option.model)).toEqual(ids);
  });
});

describe("Seed2.2 action brain: live directory id, protocol, availability and official CNY breakdown", () => {
  it("reads the exact id/protocol and all directory-declared official CNY components with zero markup", () => {
    const entry = MODELS.get(ACTION_BRAIN_MODEL_ID)!;
    expect(entry).toMatchObject({ id: ACTION_BRAIN_MODEL_ID, capability: "chat", xProtocol: "openai-chat" });
    expect(entry.pricing).toMatchObject({ currency: "CNY", unit: "1M_tokens", official: true, markupPercent: 0 });
    expect(entry.pricing?.components.map((row) => [row.label, row.priceCny, row.unit])).toEqual([
      ["非音频输入", 3, "1M_tokens"], ["音频输入", 45, "1M_tokens"], ["非音频缓存命中", 0.15, "1M_tokens"],
      ["音频缓存命中", 2.25, "1M_tokens"], ["文本输出", 15, "1M_tokens"], ["缓存存储/小时", 0.017, "1M_tokens_hour"],
    ]);
    expect(formatActionBrainPrice(entry.pricing)).toBe(PRICE);
    // Nested standard metadata is understood even when top-level official/currency are absent.
    const nested = pricingFromApi({ currency: "CNY", unit: "1M_tokens", standard: { official: true, markup_percent: 0 }, components: MODEL_ROW.pricing.components.slice(0, 1) });
    expect(nested).toMatchObject({ official: true, markupPercent: 0 });
    expect(formatActionBrainPrice(nested)).toContain("官方原价（0 加价）：非音频输入 ¥3/百万 tokens");
  });

  it("only trusts an explicit available:true chat offer; missing, unlisted, deprecated, wrong capability or available:false are unavailable with reasons", () => {
    expect(parseActionBrainOffer({ items: [OFFER] })).toEqual({ model: ACTION_BRAIN_MODEL_ID, capability: "chat", available: true });
    expect(parseActionBrainOffer({ items: [] })).toBeUndefined();
    expect(parseActionBrainOffer({ items: [{ ...OFFER, available: false, availabilityReason: "上游未开通" }] })).toMatchObject({ available: false, reason: "上游未开通" });
    expect(parseActionBrainOffer({ items: [{ ...OFFER, available: false }] })).toMatchObject({ available: false, reason: "网关当前未开放该模型" });
    expect(parseActionBrainOffer({ items: [{ ...OFFER, listed: false }] })).toMatchObject({ available: false, reason: expect.stringContaining("尚未上架") });
    expect(parseActionBrainOffer({ items: [{ ...OFFER, deprecated: true }] })).toMatchObject({ available: false, reason: expect.stringContaining("已弃用") });
    expect(parseActionBrainOffer({ items: [{ ...OFFER, capability: "realtime" }] })).toMatchObject({ available: false, reason: expect.stringContaining("不是可执行的 chat") });
  });

  it("ships default auto with the exact gateway chat selection, and off explicitly opts out without exposing a selection", () => {
    const auto = resolveActionBrain(cfg(), SNAP);
    expect(auto).toMatchObject({
      mode: "auto", model: ACTION_BRAIN_MODEL_ID, available: true, protocol: "openai-chat", price: PRICE, official: true, markupPercent: 0,
      selection: { instanceId: "mengbotAccount", model: ACTION_BRAIN_MODEL_ID },
    });
    expect(auto.components).toHaveLength(6);
    expect(actionBrainMode({ live: {} } as AppConfig)).toBe("auto");
    const off = resolveActionBrain(cfg({ live: { actionBrain: "off" } }), SNAP);
    expect(off).toMatchObject({ mode: "off", available: true, model: ACTION_BRAIN_MODEL_ID });
    expect(off.selection).toBeUndefined();
  });

  it("never substitutes another model when the account, directory, protocol, pricing or offer is missing/unavailable", () => {
    expect(resolveActionBrain(cfg({ account: { connected: false } }), SNAP)).toMatchObject({ available: false, model: ACTION_BRAIN_MODEL_ID, price: PRICE, reason: expect.stringContaining("连接 MengBot 聚合账号") });
    expect(resolveActionBrain(cfg(), { ...SNAP, loaded: false, reason: "网关销售目录暂时无法读取" })).toMatchObject({ available: false, reason: "网关销售目录暂时无法读取" });
    const noModel = resolveActionBrain(cfg(), { ...SNAP, models: new Map() });
    expect(noModel).toMatchObject({ available: false, reason: expect.stringContaining("未发布行动模型") });
    expect(noModel.selection).toBeUndefined();
    const wrongProtocolModels = parseModelsDirectory({ data: [{ ...MODEL_ROW, x_protocol: "openai-responses" }] });
    expect(resolveActionBrain(cfg(), { ...SNAP, models: wrongProtocolModels })).toMatchObject({ available: false, protocol: "openai-responses", reason: expect.stringContaining("当前客户端无法执行") });
    expect(resolveActionBrain(cfg(), { ...SNAP, offer: undefined })).toMatchObject({ available: false, reason: expect.stringContaining("销售目录未返回") });
    const unavailable = resolveActionBrain(cfg(), { ...SNAP, offer: { model: ACTION_BRAIN_MODEL_ID, capability: "chat", available: false, reason: "上游未开通" } });
    expect(unavailable).toMatchObject({ available: false, reason: "上游未开通" });
    expect(unavailable.selection).toBeUndefined();
    const usd = parseModelsDirectory({ data: [{ ...MODEL_ROW, pricing: { ...MODEL_ROW.pricing, currency: "USD" } }] });
    expect(resolveActionBrain(cfg(), { ...SNAP, models: usd })).toMatchObject({ available: false, reason: expect.stringContaining("人民币（CNY）") });
    const emptyPrice = parseModelsDirectory({ data: [{ ...MODEL_ROW, pricing: { ...MODEL_ROW.pricing, components: [] } }] });
    expect(resolveActionBrain(cfg(), { ...SNAP, models: emptyPrice })).toMatchObject({ available: false, reason: expect.stringContaining("分项价格") });
    expect(resolveActionBrain(cfg({ live: { actionBrain: "seed22" } }), SNAP).mode).toBe("auto"); // unknown stored values normalize to auto, never a custom model id
  });

  it("persists only auto/off in the live config schema; missing defaults to auto and arbitrary model ids are rejected", () => {
    expect(liveConfigSchema.parse({}).actionBrain).toBeUndefined();
    expect(actionBrainMode({ live: liveConfigSchema.parse({}) } as AppConfig)).toBe("auto");
    expect(liveConfigSchema.parse({ actionBrain: "auto" }).actionBrain).toBe("auto");
    expect(liveConfigSchema.parse({ actionBrain: "off" }).actionBrain).toBe("off");
    for (const bad of ["seed22", "doubao-seed-2-2-turbo-261215", "", true, 1, null]) expect(liveConfigSchema.safeParse({ actionBrain: bad }).success, JSON.stringify(bad)).toBe(false);
  });
});

describe("action brain public directory source", () => {
  it("joins /models with the offers table without credentials, caches within TTL and keeps last-good on a temporary failure", async () => {
    let ok = true; let clock = 1000; let calls = 0;
    const fetchImpl = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => { calls += 1; if (!ok) return { ok: false, status: 503, json: async () => ({}) } as Response; return { ok: true, status: 200, json: async () => ({ items: [OFFER] }) } as Response; });
    const source = createActionBrainDirectorySource({ models: { models: async () => MODELS, peek: () => MODELS }, fetchImpl, offersUrl: "https://example.test/offers?capability=chat", now: () => clock, ttlMs: 1000, failureTtlMs: 100 });
    expect(source.peek().loaded).toBe(false);
    const first = await source.refresh();
    expect(first.loaded).toBe(true);
    expect(resolveActionBrain(cfg(), first)).toMatchObject({ available: true, selection: { model: ACTION_BRAIN_MODEL_ID } });
    expect(calls).toBe(1);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe("https://example.test/offers?capability=chat");
    await source.refresh();
    expect(calls).toBe(1); // TTL hit
    clock += 1000; ok = false;
    const stale = await source.refresh();
    expect(calls).toBe(2);
    expect(stale.loaded).toBe(true); // last good answer kept during a short outage
    expect(resolveActionBrain(cfg(), stale).available).toBe(true);
    await source.refresh();
    expect(calls).toBe(2); // failure cached briefly
    clock += 1000; ok = true;
    expect((await source.refresh()).loaded).toBe(true);
    expect(calls).toBe(3);
  });

  it("reports unavailable when no good offers answer exists, and only accepts https or loopback offers URLs", async () => {
    const source = createActionBrainDirectorySource({ models: { models: async () => MODELS, peek: () => MODELS }, fetchImpl: async () => { throw new Error("offline"); } });
    const snapshot = await source.refresh();
    expect(snapshot).toMatchObject({ loaded: false, reason: "网关销售目录暂时无法读取" });
    expect(resolveActionBrain(cfg(), snapshot)).toMatchObject({ available: false, reason: "网关销售目录暂时无法读取" });
    const emptyTable = createActionBrainDirectorySource({ models: { models: async () => MODELS, peek: () => MODELS }, fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ items: [] }) }) as Response });
    const none = await emptyTable.refresh();
    expect(none.loaded).toBe(true);
    expect(resolveActionBrain(cfg(), none)).toMatchObject({ available: false, reason: expect.stringContaining("销售目录未返回") });
    expect(actionBrainOffersUrl({})).toBe("https://apikey.mengbot.com.cn/api/mb/offers?capability=chat");
    expect(actionBrainOffersUrl({ MB_ACTION_BRAIN_OFFERS_URL: "http://evil.example/offers" })).toBe("https://apikey.mengbot.com.cn/api/mb/offers?capability=chat");
    expect(actionBrainOffersUrl({ MB_ACTION_BRAIN_OFFERS_URL: "http://127.0.0.1:9999/offers" })).toBe("http://127.0.0.1:9999/offers");
  });
});

describe("LiveSettings exposes the action brain readout without internal routing or credentials", () => {
  it("reports auto Seed2.2, protocol, official price and available through the public settings object, and never leaks the token or selection", () => {
    setActionBrainSnapshotForTesting(SNAP);
    try {
      const settings = liveSettingsFor(cfg());
      expect(settings.actionBrain).toMatchObject({ mode: "auto", model: ACTION_BRAIN_MODEL_ID, protocol: "openai-chat", available: true, official: true, markupPercent: 0, price: PRICE });
      expect(settings.actionBrain?.components).toHaveLength(6);
      const wire = JSON.stringify(settings);
      expect(wire).not.toContain("mb-test-token");
      expect(wire).not.toContain("mengbotAccount");
      expect((settings.actionBrain as unknown as { selection?: unknown }).selection).toBeUndefined();
      // Explicit off remains visible as off while the directory availability/price still describe the target.
      const off = liveSettingsFor(cfg({ live: { actionBrain: "off" } }));
      expect(off.actionBrain).toMatchObject({ mode: "off", model: ACTION_BRAIN_MODEL_ID, available: true, price: PRICE });
      expect((off.actionBrain as unknown as { selection?: unknown }).selection).toBeUndefined();
      // No aggregate credential: no catalogue-backed action brain row, same backward-compatible shape as camera.
      expect(liveSettingsFor({ live: {} } as AppConfig).actionBrain).toBeUndefined();
    } finally { setActionBrainSnapshotForTesting(null); }
  });
});


describe("actionBrainTurnDecision: enabled aggregate Seeduplex and SeedRealtime AV operate turns route to Seed2.2", () => {
  const context = { tool: "mengbot_operate", gatewayProtocol: "seeduplex", engineReady: () => true };
  it("returns the Seed2.2 per-turn override for a fresh aggregate operate turn", () => {
    expect(actionBrainTurnDecision(cfg(), SNAP, context)).toEqual({ modelOverride: { instanceId: "mengbotAccount", model: ACTION_BRAIN_MODEL_ID } });
  });
  it("explicit off keeps the bot's own model, and other tools/direct providers/MOSS are not affected", () => {
    expect(actionBrainTurnDecision(cfg({ live: { actionBrain: "off" } }), SNAP, context)).toEqual({});
    expect(actionBrainTurnDecision(cfg(), SNAP, { ...context, tool: "mengbot_computer_action" })).toEqual({});
    expect(actionBrainTurnDecision(cfg(), SNAP, { ...context, tool: undefined })).toEqual({});
    expect(actionBrainTurnDecision(cfg(), SNAP, { ...context, gatewayProtocol: undefined })).toEqual({}); // vendor-direct Seeduplex
    expect(actionBrainTurnDecision(cfg(), SNAP, { ...context, gatewayProtocol: "seed-realtime" })).toEqual({ modelOverride: { instanceId: "mengbotAccount", model: ACTION_BRAIN_MODEL_ID } }); // AV now declares tools
    expect(actionBrainTurnDecision(cfg(), SNAP, { ...context, gatewayProtocol: "moss-live" })).toEqual({});
  });
  it("available:false / missing directory or execution engine refuses explicitly and supplies no fallback override", () => {
    const unavailable = actionBrainTurnDecision(cfg(), { ...SNAP, offer: { model: ACTION_BRAIN_MODEL_ID, capability: "chat", available: false, reason: "上游未开通" } }, context);
    expect(unavailable).toEqual({ refusal: "行动大脑当前不可用：上游未开通。没有执行任何操作，也没有改用其他模型。" });
    expect(unavailable.modelOverride).toBeUndefined();
    const noEngine = actionBrainTurnDecision(cfg(), SNAP, { ...context, engineReady: () => false });
    expect(noEngine).toEqual({ refusal: "行动大脑当前不可用：行动模型执行实例尚未就绪。没有执行任何操作，也没有改用其他模型。" });
    expect(noEngine.modelOverride).toBeUndefined();
    expect(actionBrainTurnDecision(cfg({ account: { connected: false } }), SNAP, context).refusal).toContain("需要连接 MengBot 聚合账号");
  });
});

