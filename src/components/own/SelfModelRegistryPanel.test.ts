// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadLocale, setLocale } from "@/lib/i18n";
import { MODEL_TYPES_CHANGED_EVENT } from "@/lib/model-types";
import { SELF_MODEL_TYPES, type SelfModelRecord, type SelfModelRegistry, type SelfModelRegistryState, type SelfModelType } from "@/lib/self-models";

const fixture = vi.hoisted(() => ({
  store: { config: { registryTest: 1 } as unknown, instances: [] as unknown[] },
  fetch: vi.fn(),
}));
vi.mock("@/state/store", () => ({ useStore: () => ({ state: fixture.store, dispatch: vi.fn() }) }));

const { SelfModelRegistryPanel, SelfModelRegistryView } = await import("./SelfModelRegistryPanel");

function rec(type: SelfModelType, patch: Partial<SelfModelRecord> = {}): SelfModelRecord {
  return {
    id: `id:${type}`, scope: "self", connectionId: `instance:${type}`, providerId: `provider-${type}`, providerLabel: `Provider ${type}`,
    source: "instance", upstreamModel: `vendor/${type}-model`, displayName: `Display ${type}`, type, typeSource: "adapter",
    allowedTypes: [type], typeEditable: false, routeId: `own:${type}`, routable: true, enabled: true, ready: true, ...patch,
  };
}

const EMPTY_COUNTS = { chat: 0, image: 0, video: 0, tts: 0, asr: 0, realtime: 0, decision: 0 };
function registry(models: SelfModelRecord[]): SelfModelRegistry {
  const counts = { ...EMPTY_COUNTS };
  const readyCounts = { ...EMPTY_COUNTS };
  for (const model of models) { counts[model.type] += 1; if (model.ready) readyCounts[model.type] += 1; }
  return { version: 1, generatedAt: "2026-12-20T04:00:00.000Z", models, counts, readyCounts };
}

const SEVEN = registry([
  rec("chat", {
    typeSource: "declared", declaredType: "chat", allowedTypes: ["chat", "realtime"], typeEditable: true,
    displayName: "My Chat Model", upstreamModel: "vendor/very-long-chat-model-name", providerLabel: "My Gateway",
    connectionId: "instance:gateway", routeId: "own:gateway/vendor/very-long-chat-model-name", protocol: "openai-compat", meta: { custom: true },
  }),
  rec("image", { source: "native-adapter", connectionId: "adapter:custom", providerId: "custom", providerLabel: "Custom endpoint", displayName: "Image Maker", upstreamModel: "image-model-v2", protocol: "custom", meta: { custom: true } }),
  rec("video", { source: "native-adapter", connectionId: "adapter:video", providerId: "video", providerLabel: "Video endpoint", displayName: "Video Maker", upstreamModel: "seedance-video-1", enabled: false, ready: false, reason: "Provider is switched off.", protocol: "ark-task" }),
  rec("tts", { source: "native-adapter", connectionId: "adapter:fish", providerId: "fish", providerLabel: "Fish Audio", displayName: "Fish Audio", upstreamModel: "fish-speech-1", protocol: "fish", meta: { voice: "voice-1", voicesCount: 2 } }),
  rec("asr", { source: "native-adapter", connectionId: "adapter:openai-compatible", providerId: "openai-compatible", providerLabel: "OpenAI-compatible", displayName: "Voice Input", upstreamModel: "gpt-4o-transcribe", ready: false, reason: "Speech transcription endpoint credentials are not ready.", protocol: "openai-compatible" }),
  rec("realtime", { source: "native-adapter", connectionId: "adapter:openai", providerId: "openai", providerLabel: "OpenAI", displayName: "GPT Realtime", upstreamModel: "gpt-realtime", protocol: "openai" }),
  rec("decision", { source: "native-adapter", connectionId: "adapter:jev", providerId: "jev", providerLabel: "Jev", displayName: "Jev Decider", upstreamModel: "jev-decision-1", protocol: "jev" }),
]);

let host: HTMLDivElement;
let root: Root;
const rows = () => [...host.querySelectorAll<HTMLElement>("[data-self-model-id]")];
const row = (id: string) => host.querySelector<HTMLElement>(`[data-self-model-id="${id}"]`)!;
const filter = (type: string) => host.querySelector<HTMLButtonElement>(`[data-self-model-filter="${type}"]`)!;
const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });

beforeEach(() => {
  setLocale("en");
  fixture.store = { config: { registryTest: 1 }, instances: [] };
  fixture.fetch.mockReset();
  vi.stubGlobal("fetch", fixture.fetch);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  setLocale("en");
});

function renderView(state: SelfModelRegistryState) {
  flushSync(() => root.render(createElement(SelfModelRegistryView, { state })));
}
function renderPanel() {
  flushSync(() => root.render(createElement(SelfModelRegistryPanel)));
}

describe("unified self-model registry overview", () => {
  it("shows all seven types with counts and filters the rows by type", () => {
    renderView({ status: "ready", registry: SEVEN });
    expect(host.querySelector("[data-self-model-title]")?.textContent).toBe("Self-configured models · unified registry");
    expect(host.querySelector("[data-self-model-subtitle]")?.textContent).toContain("read-only");
    expect(host.querySelector("[data-self-model-total]")?.textContent).toBe("7 models");
    expect(host.querySelector("[data-self-model-registry]")?.hasAttribute("open")).toBe(true);
    expect(host.querySelectorAll("[data-self-model-filter]")).toHaveLength(8);
    expect(host.querySelector('[data-self-model-count="all"]')?.textContent).toBe("7");
    const labels: Record<SelfModelType, string> = { chat: "Chat", image: "Image generation", video: "Video generation", tts: "Read aloud", asr: "Voice input", realtime: "Realtime call", decision: "Judgement & extraction" };
    for (const type of SELF_MODEL_TYPES) {
      expect(filter(type).textContent).toContain(labels[type]);
      expect(host.querySelector(`[data-self-model-count="${type}"]`)?.textContent).toBe("1");
      expect(row(`id:${type}`).querySelector(`[data-self-model-type-badge="${type}"]`)?.textContent).toBe(labels[type]);
    }
    expect(rows().map((entry) => entry.dataset.selfModelId)).toEqual(SELF_MODEL_TYPES.map((type) => `id:${type}`));
    flushSync(() => filter("image").click());
    expect(filter("image").getAttribute("aria-pressed")).toBe("true");
    expect(filter("all").getAttribute("aria-pressed")).toBe("false");
    expect(rows().map((entry) => entry.dataset.selfModelId)).toEqual(["id:image"]);
    flushSync(() => filter("tts").click());
    expect(rows().map((entry) => entry.dataset.selfModelId)).toEqual(["id:tts"]);
    flushSync(() => filter("all").click());
    expect(rows()).toHaveLength(7);
  });

  it("shows names, provider/source, type source, readiness, reasons and only marks genuinely editable instance rows", () => {
    renderView({ status: "ready", registry: SEVEN });
    const chat = row("id:chat");
    expect(chat.querySelector("[data-self-model-name]")?.textContent).toBe("My Chat Model");
    expect(chat.querySelector("[data-self-model-upstream]")?.textContent).toBe("vendor/very-long-chat-model-name");
    expect(chat.querySelector("[data-self-model-provider]")?.textContent).toBe("My Gateway");
    expect(chat.textContent).toContain("instance:gateway");
    expect(chat.querySelector("[data-self-model-source]")?.textContent).toBe("Instance discovery");
    expect(chat.querySelector("[data-self-model-type-source]")?.textContent).toBe("Manually declared");
    expect(chat.querySelector("[data-self-model-status]")?.textContent).toBe("Ready");
    expect(chat.querySelector("[data-self-model-edit-hint]")?.textContent).toBe("Set its type in the model list below.");
    expect(chat.querySelector("[data-self-model-protocol]")?.textContent).toBe("openai-compat");
    expect(chat.querySelector("[data-self-model-route]")?.getAttribute("title")).toBe("own:gateway/vendor/very-long-chat-model-name");
    const image = row("id:image");
    expect(image.querySelector("[data-self-model-source]")?.textContent).toBe("Dedicated adapter");
    expect(image.querySelector("[data-self-model-type-source]")?.textContent).toBe("Detected by adapter");
    expect(image.querySelector("[data-self-model-edit-hint]")).toBeNull();
    expect(row("id:video").querySelector("[data-self-model-status]")?.textContent).toBe("Disabled");
    expect(row("id:video").dataset.selfModelReady).toBe("false");
    const asr = row("id:asr");
    expect(asr.querySelector("[data-self-model-status]")?.textContent).toBe("Not ready");
    expect(asr.querySelector("[data-self-model-reason]")?.textContent).toBe("Speech transcription endpoint credentials are not ready.");
    expect(asr.dataset.selfModelReady).toBe("false");
    expect(row("id:tts").querySelector("[data-self-model-reason]")).toBeNull();
  });

  it("flags a legacy row as such and warns when an enabled model is not routable", () => {
    const mixed = registry([
      rec("chat", { id: "legacy-chat", connectionId: "instance:old", providerLabel: "Old Gateway", typeSource: "legacy" }),
      rec("realtime", { id: "stale-realtime", connectionId: "instance:chat-only", providerLabel: "Chat-only gateway", typeSource: "declared", declaredType: "realtime", allowedTypes: ["chat"], routable: false, enabled: true, ready: false, reason: "Model type \"realtime\" is not supported by this provider." }),
    ]);
    renderView({ status: "ready", registry: mixed });
    const legacy = row("legacy-chat");
    expect(legacy.querySelector("[data-self-model-type-source]")?.textContent).toBe("Legacy compatibility");
    expect(legacy.querySelector("[data-self-model-edit-hint]")).toBeNull();
    const stale = row("stale-realtime");
    expect(stale.querySelector("[data-self-model-status]")?.textContent).toBe("Not ready");
    expect(stale.querySelector("[data-self-model-reason]")?.textContent).toContain("is not supported by this provider");
    const unroutable = stale.querySelector<HTMLElement>("[data-self-model-unroutable]")!;
    expect(unroutable.textContent).toBe("Not routable");
    expect(unroutable.getAttribute("title")).toBe("This connection cannot run the assigned model type.");
    expect(unroutable.className).toContain("text-danger");
    expect(stale.querySelector("[data-self-model-edit-hint]")).toBeNull();
  });

  it("uses the requested Chinese labels and compact empty state", async () => {
    await loadLocale("zh");
    renderView({ status: "ready", registry: SEVEN });
    expect(host.querySelector("[data-self-model-title]")?.textContent).toBe("自配模型 · 统一注册表");
    expect(host.querySelector("[data-self-model-subtitle]")?.textContent).toContain("只读总览");
    const labels: Record<SelfModelType, string> = { chat: "对话", image: "图片生成", video: "视频生成", tts: "朗读", asr: "语音输入", realtime: "实时通话", decision: "判断与提取" };
    for (const type of SELF_MODEL_TYPES) expect(host.querySelector(`[data-self-model-type-badge="${type}"]`)?.textContent).toBe(labels[type]);
    expect(row("id:chat").querySelector("[data-self-model-type-source]")?.textContent).toBe("手动声明");
    expect(row("id:image").querySelector("[data-self-model-type-source]")?.textContent).toBe("适配器识别");
    expect(row("id:video").querySelector("[data-self-model-status]")?.textContent).toBe("已停用");
    expect(row("id:asr").querySelector("[data-self-model-status]")?.textContent).toBe("未就绪");
    expect(row("id:chat").querySelector("[data-self-model-edit-hint]")?.textContent).toBe("可在下方模型列表设置类型");
    renderView({ status: "ready", registry: registry([]) });
    expect(host.querySelector("[data-self-model-empty]")?.textContent).toBe("还没有配置自配模型；添加供应商或自定义 OpenAI 兼容端点后会在这里统一归类。");
    expect(host.querySelectorAll("[data-self-model-filter]")).toHaveLength(0);
    expect(rows()).toHaveLength(0);
  });

  it("shows neutral loading, initial-failure and stale-snapshot hints without blocking the page", () => {
    renderView({ status: "loading", registry: null });
    expect(host.querySelector("[data-self-model-loading]")?.textContent).toBe("Reading the unified registry…");
    expect(host.querySelector("[data-self-model-empty]")).toBeNull();
    renderView({ status: "error", registry: null });
    expect(host.querySelector('[data-self-model-notice="error"]')?.textContent).toBe("The unified registry is temporarily unavailable. The settings below are unaffected.");
    expect(rows()).toHaveLength(0);
    renderView({ status: "error", registry: SEVEN });
    expect(host.querySelector('[data-self-model-notice="stale"]')?.textContent).toBe("Could not refresh just now; showing the last registry snapshot.");
    expect(rows()).toHaveLength(7);
    renderView({ status: "unsupported", registry: null });
    expect(host.innerHTML).toBe("");
  });
});

describe("SelfModelRegistryPanel data loading", () => {
  it("loads on mount and refreshes on focus, visibility, model-type events and config/instance changes without sending credentials", async () => {
    fixture.fetch.mockResolvedValue(ok(SEVEN));
    renderPanel();
    await vi.waitFor(() => expect(rows()).toHaveLength(7));
    expect(fixture.fetch).toHaveBeenCalledTimes(1);
    expect(fixture.fetch).toHaveBeenCalledWith("/api/self-models", { method: "GET", headers: { accept: "application/json" }, cache: "no-store" });
    expect(JSON.stringify(fixture.fetch.mock.calls)).not.toMatch(/authorization|bearer|api[_-]?key|token/i);
    window.dispatchEvent(new Event("focus"));
    await vi.waitFor(() => expect(fixture.fetch).toHaveBeenCalledTimes(2));
    window.dispatchEvent(new Event(MODEL_TYPES_CHANGED_EVENT));
    await vi.waitFor(() => expect(fixture.fetch).toHaveBeenCalledTimes(3));
    if (document.visibilityState === "visible") {
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.waitFor(() => expect(fixture.fetch).toHaveBeenCalledTimes(4));
    }
    fixture.store = { config: { registryTest: 2 }, instances: [] };
    renderPanel();
    await vi.waitFor(() => expect(fixture.fetch.mock.calls.length).toBeGreaterThanOrEqual(document.visibilityState === "visible" ? 5 : 4));
    const beforeInstances = fixture.fetch.mock.calls.length;
    fixture.store = { config: fixture.store.config, instances: [{ instanceId: "new-provider" }] };
    renderPanel();
    await vi.waitFor(() => expect(fixture.fetch.mock.calls.length).toBe(beforeInstances + 1));
    expect(rows()).toHaveLength(7);
  });

  it("keeps the last good snapshot when a refresh fails and reports only a light stale hint", async () => {
    fixture.fetch.mockResolvedValueOnce(ok(SEVEN)).mockRejectedValueOnce(new Error("network down"));
    renderPanel();
    await vi.waitFor(() => expect(rows()).toHaveLength(7));
    window.dispatchEvent(new Event("focus"));
    await vi.waitFor(() => expect(host.querySelector('[data-self-model-notice="stale"]')).not.toBeNull());
    expect(fixture.fetch).toHaveBeenCalledTimes(2);
    expect(rows()).toHaveLength(7);
    expect(host.querySelector('[data-self-model-notice="error"]')).toBeNull();
  });

  it("hides the overview on an older server whose route is 404, leaving the rest of the page untouched", async () => {
    fixture.fetch.mockResolvedValueOnce({ ok: false, status: 404, json: async () => { throw new Error("not found"); } });
    renderPanel();
    await vi.waitFor(() => expect(fixture.fetch).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(host.innerHTML).toBe(""));
  });

  it("shows a non-blocking hint when the first fetch fails or returns malformed data", async () => {
    fixture.fetch.mockRejectedValueOnce(new Error("offline"));
    renderPanel();
    await vi.waitFor(() => expect(host.querySelector('[data-self-model-notice="error"]')).not.toBeNull());
    expect(host.querySelector("[data-self-model-registry]")).not.toBeNull();
    fixture.fetch.mockResolvedValueOnce(ok({ version: 1, generatedAt: "x", models: [{ id: "future", type: "embedding" }] }));
    window.dispatchEvent(new Event("focus"));
    await vi.waitFor(() => expect(host.querySelector("[data-self-model-empty]")).not.toBeNull());
    expect(host.querySelector('[data-self-model-notice="stale"]')).toBeNull();
  });
});
