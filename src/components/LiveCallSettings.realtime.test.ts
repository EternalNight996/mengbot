// @vitest-environment happy-dom
// Call settings popover: the MengBot aggregate resolves its voice line from the catalogue, so the picker must offer
// that line's voices, name the commercial model in status and show the directory's own price sentence.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { resetSpeechRoutingCacheForTests } from "@/lib/speech-routing";
import { StoreContext } from "@/state/store";
import type { LiveSettings } from "../../shared/wire";
import { LiveCallSettings } from "./LiveCallSettings";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TOKENS_PRICE = "官方 tokens 原价：文本入 ¥10/M · 音频入 ¥80/M · 缓存 ¥5/M · 文本出 ¥80/M · 音频出 ¥300/M；按实际用量扣余额";
const MOSS_PRICE = "活跃 ¥0.25/分钟";
const DUPLEX_MODEL = "doubao-seed-duplex-1.2.6.1";
const MOSS_MODEL = "moss-vl-realtime-1.0";
const SEED_VOICES = [
  { id: "zh_female_xiaohe_jupiter_bigtts", label: "小何 2.0（女声）" },
  { id: "zh_male_xiaotian_jupiter_bigtts", label: "小天 2.0（男声）" },
  { id: "zh_female_vv_jupiter_bigtts", label: "Vivi 2.0（女声）" },
];
const MOSS_VOICES = [
  { id: "6c3152b1-1d4f-4e49-ade3-09f447712fec", label: "暖暖（女声）" },
  { id: "6cc93520-3207-4f7a-bca9-2d560b9c306b", label: "沐沐（男声）" },
];

const routing = (call: Record<string, unknown>) => ({
  tts: { capability: "tts", configured: true, ready: true, source: "mb", provider: "mengbot", platformLabel: "MengBot 聚合", model: "minimax-speech-2.8-hd", modelLabel: "MiniMax Speech", voice: "female-shaonv" },
  asr: { capability: "asr", configured: true, ready: true, source: "mb", provider: "mengbot", platformLabel: "MengBot 聚合", model: "wand-asr-v1", modelLabel: "Wand ASR" },
  call: { capability: "realtime", configured: true, ready: true, provider: "mengbot", platformLabel: "MengBot 聚合", ...call },
});
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const settle = async () => { for (let i = 0; i < 16; i += 1) await Promise.resolve(); };

const baseLive: LiveSettings = { configured: true, keySource: "live", provider: "mengbot", readTypedReplies: true, idleMinutes: 5, voice: "" };
let host: HTMLDivElement;
let root: Root;
const render = async (live: LiveSettings, callRoute: Record<string, unknown>) => {
  vi.stubGlobal("fetch", vi.fn(async () => json(routing(callRoute))));
  const store = { state: { config: { live, cloudHome: false } }, dispatch: vi.fn(), flushBotPatches: vi.fn(), refreshInstances: vi.fn(), refreshModels: vi.fn() } as never;
  await act(async () => {
    root.render(createElement(StoreContext.Provider, { value: store }, createElement(LiveCallSettings, { onClose: () => {} })));
    await settle();
  });
};
const optionValues = () => [...host.querySelectorAll("option")].map((option) => option.getAttribute("value"));

beforeEach(() => {
  setLocale("en");
  resetSpeechRoutingCacheForTests();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  resetSpeechRoutingCacheForTests();
});

describe("MengBot aggregate call settings follow the resolved voice line", () => {
  it("shows Seeduplex voices, the commercial model in status and the official token price sentence", async () => {
    const live: LiveSettings = {
      ...baseLive, liveEndpoint: "wss://apikey.mengbot.com.cn/api/v1/realtime/volc-duplex", liveModel: DUPLEX_MODEL, voice: SEED_VOICES[0]!.id,
      activeVoice: { track: "seeduplex", providerName: "MengBot 聚合 · Seeduplex", model: DUPLEX_MODEL, voices: SEED_VOICES },
    };
    await render(live, { source: "mb", model: DUPLEX_MODEL, modelLabel: DUPLEX_MODEL, price: TOKENS_PRICE });
    await vi.waitFor(() => expect(host.querySelector("[data-live-cost]")?.getAttribute("data-live-price-source")).toBe("directory"));
    const cost = host.querySelector("[data-live-cost]")!;
    expect(cost.textContent).toContain(TOKENS_PRICE);
    expect(cost.textContent).not.toMatch(/¥1(\/分钟|\.00)|¥0\.35/);
    const values = optionValues();
    for (const voice of SEED_VOICES) { expect(values).toContain(voice.id); expect(host.textContent).toContain(voice.label); }
    for (const voice of MOSS_VOICES) expect(values).not.toContain(voice.id);
    // The status line names the ledger's commercial model id, never the gateway's internal wire model.
    expect(host.querySelector("[data-live-active-voice]")?.textContent).toContain("MengBot 聚合 · Seeduplex");
    expect(host.querySelector("[data-live-active-model]")?.textContent).toBe(DUPLEX_MODEL);
  });

  it("keeps the explicit MOSS choice on its own voices and active per-minute directory price", async () => {
    const live: LiveSettings = {
      ...baseLive, liveEndpoint: "wss://apikey.mengbot.com.cn/api/v1/realtime", liveModel: MOSS_MODEL, voice: MOSS_VOICES[0]!.id,
      activeVoice: { track: "moss", providerName: "MengBot 聚合实时语音", model: MOSS_MODEL, voices: MOSS_VOICES },
    };
    await render(live, { source: "mb", model: MOSS_MODEL, modelLabel: MOSS_MODEL, price: MOSS_PRICE });
    await vi.waitFor(() => expect(host.querySelector("[data-live-cost]")?.getAttribute("data-live-price-source")).toBe("directory"));
    expect(host.querySelector("[data-live-cost]")?.textContent).toContain(MOSS_PRICE);
    expect(host.querySelector("[data-live-cost]")?.textContent).not.toContain("¥0.35");
    const values = optionValues();
    for (const voice of MOSS_VOICES) expect(values).toContain(voice.id);
    for (const voice of SEED_VOICES) expect(values).not.toContain(voice.id);
    expect(host.querySelector("[data-live-active-voice]")?.textContent).toContain("MengBot 聚合实时语音");
    expect(host.querySelector("[data-live-active-model]")?.textContent).toBe(MOSS_MODEL);
  });

  it("leaves the vendor-direct Volcengine Seeduplex provider on its own line, voices and generic provider billing", async () => {
    const live: LiveSettings = {
      ...baseLive, provider: "volcengine", voice: SEED_VOICES[0]!.id,
      activeVoice: { track: "seeduplex", providerName: "火山引擎 豆包 Seeduplex", model: "1.2.6.1", voices: SEED_VOICES },
    };
    await render(live, { source: "own", provider: "volcengine", model: "1.2.6.1", modelLabel: "1.2.6.1" });
    expect(host.querySelector("[data-live-cost]")?.getAttribute("data-live-price-source")).toBe("provider");
    expect(host.querySelector("[data-live-cost]")?.textContent).not.toContain("官方 tokens 原价");
    expect(host.querySelector("[data-live-cost]")?.textContent).not.toContain("活跃 ¥0.25");
    expect(host.querySelector("[data-live-active-voice]")).toBeNull();
    const native = host.querySelector("[data-live-provider=\"volcengine\"]");
    expect(native?.textContent).toContain("wss://openspeech.bytedance.com/api/v3/duplex/realtime/dialogue");
    expect(native?.textContent).toContain("1.2.6.1");
    expect(native?.textContent).not.toContain("mengbot.com.cn");
    const values = optionValues();
    for (const voice of SEED_VOICES) expect(values).toContain(voice.id);
    for (const voice of MOSS_VOICES) expect(values).not.toContain(voice.id);
  });
});
