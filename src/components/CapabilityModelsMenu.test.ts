// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { resetSpeechRoutingCacheForTests } from "@/lib/speech-routing";

const fx = vi.hoisted(() => ({ config: {} as Record<string, unknown>, api: vi.fn() }));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: (path: string) => fx.api(path),
  useStore: () => ({ state: { config: fx.config } }),
}));

import { CapabilityModelsMenu } from "./CapabilityModelsMenu";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const MB_ROUTING = {
  tts: { capability: "tts", configured: true, ready: true, source: "mb", provider: "mengbot", platformLabel: "MengBot 聚合", model: "minimax-speech-2.8-hd", modelLabel: "MiniMax Speech", voice: "female-shaonv", voices: [{ id: "female-shaonv", label: "少女音" }], price: "¥0.10/千字" },
  asr: { capability: "asr", configured: true, ready: true, source: "mb", provider: "mengbot", platformLabel: "MengBot 聚合", model: "wand-asr-v1", modelLabel: "Wand ASR", price: "¥0.02/分钟" },
  call: { capability: "realtime", configured: true, ready: true, source: "mb", provider: "mengbot", platformLabel: "MengBot 聚合", model: "doubao-seed-duplex-1.2.6.1", modelLabel: "Seeduplex", price: "官方 tokens 原价：文本入 ¥10/M · 音频入 ¥80/M · 缓存 ¥5/M · 文本出 ¥80/M · 音频出 ¥300/M；按实际用量扣余额" },
};

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  setLocale("en");
  resetSpeechRoutingCacheForTests();
  fx.config = {
    tts: { configured: true, ready: true, provider: "mengbot", source: "mb", platformLabel: "MengBot 聚合", model: "minimax-speech-2.8-hd", voice: "female-shaonv" },
    transcribe: { provider: "mengbot", configured: true, source: "mb", platformLabel: "MengBot 聚合", model: "wand-asr-v1" },
    ai: { caps: {}, takeover: false },
  };
  fx.api.mockResolvedValue({ origin: "aggregate", capabilities: { chat: [{ id: "mb:chat-one", model: "chat-one", label: "Chat One" }], image: [], video: [], call: [], judge: [], voice: { tts: [], asr: [] } }, recent: [] });
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(MB_ROUTING), { status: 200, headers: { "content-type": "application/json" } })));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  flushSync(() => root.render(createElement(CapabilityModelsMenu)));
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  resetSpeechRoutingCacheForTests();
});

describe("CapabilityModelsMenu speech rows", () => {
  it("lists actual read-aloud, transcription and realtime call routes with platform and full model ids", async () => {
    flushSync(() => host.querySelector<HTMLButtonElement>("[data-capability-models]")!.click());
    expect(host.querySelectorAll("[data-capability-row]").length).toBeGreaterThan(0);
    await vi.waitFor(() => expect(host.querySelector('[data-capability-row="tts"]')?.textContent).toContain("minimax-speech-2.8-hd"));
    const tts = host.querySelector('[data-capability-row="tts"]')!;
    const asr = host.querySelector('[data-capability-row="asr"]')!;
    const call = host.querySelector('[data-capability-row="call"]')!;
    expect(tts.textContent).toContain("Read aloud");
    expect(tts.textContent).toContain("MengBot 聚合 · minimax-speech-2.8-hd");
    expect(tts.querySelector("svg")?.getAttribute("class")).toMatch(/volume-2/i);
    expect(asr.textContent).toContain("Transcription");
    expect(asr.textContent).toContain("MengBot 聚合 · wand-asr-v1");
    expect(call.textContent).toContain("Realtime call");
    expect(call.textContent).toContain("MengBot 聚合 · doubao-seed-duplex-1.2.6.1");
    expect(call.textContent).not.toContain("moss-vl-realtime-1.0");
    expect(host.querySelector('[data-capability-row="voice"]')).toBeNull();
    expect(host.querySelectorAll('[data-capability-row="tts"]')).toHaveLength(1);
    expect(host.querySelectorAll('[data-capability-row="asr"]')).toHaveLength(1);
    expect(host.querySelector('[data-capability-row="chat"]')).not.toBeNull();
    expect(tts.querySelector("[title]")?.getAttribute("title")).toContain("minimax-speech-2.8-hd");
  });
});
