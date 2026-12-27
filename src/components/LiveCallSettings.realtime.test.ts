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
const CAMERA_PRICE = "仅语音 ¥0.20/分钟；视频含语音 ¥0.40/分钟";
const SEED_REALTIME_MODEL = "doubao-seed-realtime-1.0";
let host: HTMLDivElement;
let root: Root;
let settingsPatches: Array<Record<string, unknown>> = [];
const render = async (live: LiveSettings, callRoute: Record<string, unknown>) => {
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "/api/live/settings" && init?.method === "PATCH") {
      const patch = JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>;
      settingsPatches.push(patch);
      return json({ live: { ...live, ...patch } });
    }
    return json(routing(callRoute));
  }));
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
  settingsPatches = [];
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

describe("camera mode switch: default off, directory-gated, explicit opt-in", () => {
  const seeduplexLive: LiveSettings = {
    ...baseLive, liveEndpoint: "wss://apikey.mengbot.com.cn/api/v1/realtime/volc-duplex", liveModel: DUPLEX_MODEL, voice: SEED_VOICES[0]!.id,
    activeVoice: { track: "seeduplex", providerName: "MengBot 聚合 · Seeduplex", model: DUPLEX_MODEL, voices: SEED_VOICES },
    camera: { model: SEED_REALTIME_MODEL, available: true, price: CAMERA_PRICE },
  };

  it("is off by default for the aggregate, enabled only when available, and shows the directory camera price", async () => {
    await render(seeduplexLive, { source: "mb", model: DUPLEX_MODEL, modelLabel: DUPLEX_MODEL, price: TOKENS_PRICE });
    const toggle = host.querySelector<HTMLInputElement>("[data-live-camera-toggle]")!;
    expect(toggle).not.toBeNull();
    expect(toggle.checked).toBe(false);
    expect(toggle.disabled).toBe(false);
    const wrap = host.querySelector("[data-live-camera-mode]")!;
    expect(wrap.getAttribute("data-camera-available")).toBe("true");
    expect(host.querySelector("[data-live-camera-status]")?.getAttribute("data-live-camera-status")).toBe("off");
    expect(wrap.textContent).toContain("默认关闭");
    const price = host.querySelector("[data-live-camera-price]")?.textContent ?? "";
    expect(price).toContain(CAMERA_PRICE);
    expect(price).toContain("按实际收到的画面帧计");
    // Turning it on is an explicit PATCH; cameraMode is the only field written by this switch.
    await act(async () => { toggle.click(); await settle(); });
    await vi.waitFor(() => expect(settingsPatches).toEqual([{ cameraMode: true }]));
  });

  it("disables the switch and names the directory reason when SeedRealtime is unavailable, never offering MOSS as video", async () => {
    const live: LiveSettings = { ...seeduplexLive, camera: { model: SEED_REALTIME_MODEL, available: false, reason: "上游未授权", price: CAMERA_PRICE } };
    await render(live, { source: "mb", model: DUPLEX_MODEL, modelLabel: DUPLEX_MODEL, price: TOKENS_PRICE });
    const toggle = host.querySelector<HTMLInputElement>("[data-live-camera-toggle]")!;
    expect(toggle.checked).toBe(false);
    expect(toggle.disabled).toBe(true);
    expect(host.querySelector("[data-live-camera-mode]")?.getAttribute("data-camera-available")).toBe("false");
    const status = host.querySelector("[data-live-camera-status]")?.textContent ?? "";
    expect(status).toContain("不可用");
    expect(status).toContain("上游未授权");
    expect(status).toContain("不会建连或采集画面");
    toggle.click();
    await act(async () => { await settle(); });
    expect(settingsPatches).toEqual([]);
    // MOSS remains the explicit pure-voice fallback, not a pretend camera provider.
    expect(host.textContent).not.toContain(MOSS_MODEL);
  });

  it("shows the enabled state for a persisted cameraMode call on the SeedRealtime active line, and still allows turning it off", async () => {
    const live: LiveSettings = {
      ...seeduplexLive, cameraMode: true, liveEndpoint: "wss://apikey.mengbot.com.cn/api/v1/realtime/volc-realtime", liveModel: SEED_REALTIME_MODEL,
      activeVoice: { track: "seeduplex", providerName: "MengBot 聚合 · SeedRealtime", model: SEED_REALTIME_MODEL, voices: SEED_VOICES, video: true },
    };
    await render(live, { source: "mb", model: SEED_REALTIME_MODEL, modelLabel: SEED_REALTIME_MODEL, price: CAMERA_PRICE });
    const toggle = host.querySelector<HTMLInputElement>("[data-live-camera-toggle]")!;
    expect(toggle.checked).toBe(true);
    expect(toggle.disabled).toBe(false);
    expect(host.querySelector("[data-live-camera-status]")?.getAttribute("data-live-camera-status")).toBe("on");
    expect(host.querySelector("[data-live-camera-mode]")?.textContent).toContain("已开启");
    expect(host.querySelector("[data-live-active-voice]")?.textContent).toContain("MengBot 聚合 · SeedRealtime");
    expect(host.querySelector("[data-live-active-model]")?.textContent).toBe(SEED_REALTIME_MODEL);
    expect(host.querySelector("[data-live-camera-price]")?.textContent).toContain(CAMERA_PRICE);
    await act(async () => { toggle.click(); await settle(); });
    await vi.waitFor(() => expect(settingsPatches).toEqual([{ cameraMode: false }]));
  });

  it("hides the camera switch for a vendor-direct Seeduplex provider: camera mode is aggregate-only", async () => {
    const live: LiveSettings = {
      ...baseLive, provider: "volcengine", voice: SEED_VOICES[0]!.id,
      activeVoice: { track: "seeduplex", providerName: "火山引擎 豆包 Seeduplex", model: "1.2.6.1", voices: SEED_VOICES },
      camera: { model: SEED_REALTIME_MODEL, available: true, price: CAMERA_PRICE },
    };
    await render(live, { source: "own", provider: "volcengine", model: "1.2.6.1", modelLabel: "1.2.6.1" });
    expect(host.querySelector("[data-live-camera-mode]")).toBeNull();
    expect(host.querySelector("[data-live-camera-toggle]")).toBeNull();
  });
});

describe("action brain settings: Seed2.2 from directory, default auto, explicit off", () => {
  const ACTION_MODEL = "doubao-seed-2-2-turbo-261215";
  const ACTION_PRICE = "官方原价（0 加价）：非音频输入 ¥3/百万 tokens · 音频输入 ¥45/百万 tokens · 非音频缓存命中 ¥0.15/百万 tokens · 音频缓存命中 ¥2.25/百万 tokens · 文本输出 ¥15/百万 tokens · 缓存存储/小时 ¥0.017/百万 tokens·小时；按实际 tokens 扣余额";
  const withBrain = (actionBrain: NonNullable<LiveSettings["actionBrain"]>): LiveSettings => ({
    ...baseLive, liveEndpoint: "wss://apikey.mengbot.com.cn/api/v1/realtime/volc-duplex", liveModel: DUPLEX_MODEL, voice: SEED_VOICES[0]!.id,
    activeVoice: { track: "seeduplex", providerName: "MengBot 聚合 · Seeduplex", model: DUPLEX_MODEL, voices: SEED_VOICES }, actionBrain,
  });
  it("defaults to auto, shows the current action model/protocol, official CNY breakdown and calls only actionBrain=off when switched off", async () => {
    await render(withBrain({ mode: "auto", model: ACTION_MODEL, protocol: "openai-chat", available: true, price: ACTION_PRICE, official: true, markupPercent: 0 }), { source: "mb", model: DUPLEX_MODEL, modelLabel: DUPLEX_MODEL, price: TOKENS_PRICE });
    const wrap = host.querySelector("[data-live-action-brain]")!;
    expect(wrap.getAttribute("data-action-brain-mode")).toBe("auto");
    expect(wrap.getAttribute("data-action-brain-model")).toBe(ACTION_MODEL);
    expect(wrap.getAttribute("data-action-brain-available")).toBe("true");
    const toggle = host.querySelector<HTMLInputElement>("[data-live-action-brain-toggle]")!;
    expect(toggle.checked).toBe(true);
    expect(toggle.disabled).toBe(false);
    expect(host.querySelector("[data-live-action-brain-status]")?.getAttribute("data-live-action-brain-status")).toBe("on");
    const text = wrap.textContent ?? "";
    expect(text).toContain("语音仍走 Seeduplex");
    expect(text).toContain(ACTION_MODEL);
    expect(text).toContain("openai-chat");
    expect(text).toContain("现有本地工具");
    expect(text).toContain("审批");
    expect(host.querySelector("[data-live-action-brain-price]")?.textContent).toBe(ACTION_PRICE);
    await act(async () => { toggle.click(); await settle(); });
    await vi.waitFor(() => expect(settingsPatches).toEqual([{ actionBrain: "off" }]));
  });
  it("shows unavailable with the directory reason and price, never claims another model, while still allowing the explicit opt-out", async () => {
    await render(withBrain({ mode: "auto", model: ACTION_MODEL, protocol: "openai-chat", available: false, reason: "上游未开通", price: ACTION_PRICE }), { source: "mb", model: DUPLEX_MODEL, modelLabel: DUPLEX_MODEL, price: TOKENS_PRICE });
    expect(host.querySelector("[data-live-action-brain]")?.getAttribute("data-action-brain-available")).toBe("false");
    const status = host.querySelector("[data-live-action-brain-status]")!;
    expect(status.getAttribute("data-live-action-brain-status")).toBe("unavailable");
    expect(status.textContent).toContain("不可用：上游未开通");
    expect(status.textContent).toContain("不会改用其他模型执行");
    expect(status.textContent).not.toContain("已开启");
    expect(host.querySelector("[data-live-action-brain-price]")?.textContent).toBe(ACTION_PRICE);
    const toggle = host.querySelector<HTMLInputElement>("[data-live-action-brain-toggle]")!;
    expect(toggle.checked).toBe(true);
    expect(toggle.disabled).toBe(false);
    await act(async () => { toggle.click(); await settle(); });
    await vi.waitFor(() => expect(settingsPatches).toEqual([{ actionBrain: "off" }]));
  });
  it("off explicitly keeps the bot's own selected model and can be turned back to auto", async () => {
    await render(withBrain({ mode: "off", model: ACTION_MODEL, protocol: "openai-chat", available: true, price: ACTION_PRICE }), { source: "mb", model: DUPLEX_MODEL, modelLabel: DUPLEX_MODEL, price: TOKENS_PRICE });
    const status = host.querySelector("[data-live-action-brain-status]")!;
    expect(status.getAttribute("data-live-action-brain-status")).toBe("off");
    expect(status.textContent).toContain("沿用机器人当前选择的模型");
    expect(status.textContent).not.toContain("已开启");
    const toggle = host.querySelector<HTMLInputElement>("[data-live-action-brain-toggle]")!;
    expect(toggle.checked).toBe(false);
    await act(async () => { toggle.click(); await settle(); });
    await vi.waitFor(() => expect(settingsPatches).toEqual([{ actionBrain: "auto" }]));
  });
});
