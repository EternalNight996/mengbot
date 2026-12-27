// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { resetSpeechRoutingCacheForTests, useSpeechRouting, type SpeechConfigLike } from "@/lib/speech-routing";
import { SpeechRoutingSummary } from "./SpeechRoutingSummary";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const MB_ROUTING = {
  tts: {
    capability: "tts", configured: true, ready: true, source: "mb", provider: "mengbot", platformLabel: "MengBot 聚合",
    model: "minimax-speech-2.8-hd", modelLabel: "MiniMax Speech 2.8 HD", voice: "female-shaonv",
    voices: [{ id: "female-shaonv", label: "少女音" }], price: "¥0.10/千字",
  },
  asr: { capability: "asr", configured: true, ready: true, source: "mb", provider: "mengbot", platformLabel: "MengBot 聚合", label: "MengBot 聚合", model: "wand-asr-v1", modelLabel: "Wand ASR", price: "¥0.02/分钟" },
  call: { capability: "realtime", configured: true, ready: true, source: "mb", provider: "mengbot", platformLabel: "MengBot 聚合", model: "doubao-seed-duplex-1.2.6.1", modelLabel: "Seeduplex", price: "官方 tokens 原价：文本入 ¥10/M · 音频入 ¥80/M · 缓存 ¥5/M · 文本出 ¥80/M · 音频出 ¥300/M；按实际用量扣余额" },
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const settle = async () => { for (let i = 0; i < 12; i += 1) await Promise.resolve(); };

function Harness({ config }: { config?: SpeechConfigLike | null }) {
  const routing = useSpeechRouting(config);
  return createElement(SpeechRoutingSummary, { routing });
}

let host: HTMLDivElement;
let root: Root;
const render = async (config?: SpeechConfigLike | null) => {
  await act(async () => {
    root.render(createElement(Harness, { config }));
    await settle();
  });
};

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

describe("SpeechRoutingSummary with live routing", () => {
  it("shows all three effective routes with platform badges, full model ids, voice, prices and the MengBot note", async () => {
    const fetcher = vi.fn(async () => json(MB_ROUTING));
    vi.stubGlobal("fetch", fetcher);
    await render({ tts: { configured: true, ready: true, provider: "elevenlabs", voice: "v" } });
    await vi.waitFor(() => expect(host.querySelector("[data-speech-routing]")?.getAttribute("data-speech-routing-live")).toBe("true"));
    expect(fetcher).toHaveBeenCalledWith("/api/speech/routing", { method: "GET", headers: { accept: "application/json" }, cache: "no-store" });
    const tts = host.querySelector('[data-speech-route="tts"]')!;
    const asr = host.querySelector('[data-speech-route="asr"]')!;
    const call = host.querySelector('[data-speech-route="call"]')!;
    expect(tts.textContent).toContain("Read aloud / Speech synthesis");
    expect(tts.textContent).toContain("MengBot 聚合");
    expect(tts.textContent).toContain("minimax-speech-2.8-hd");
    expect(tts.textContent).toContain("Ready");
    expect(tts.textContent).toContain("少女音 (female-shaonv)");
    expect(tts.textContent).toContain("¥0.10/千字");
    expect(tts.getAttribute("data-route-source")).toBe("mb");
    expect(asr.textContent).toContain("Voice input / Transcription");
    expect(asr.textContent).toContain("wand-asr-v1");
    expect(asr.textContent).toContain("¥0.02/分钟");
    expect(call.textContent).toContain("Realtime call");
    expect(call.textContent).toContain("doubao-seed-duplex-1.2.6.1");
    expect(call.textContent).toContain("Seeduplex");
    expect(call.textContent).toContain("官方 tokens 原价：文本入 ¥10/M · 音频入 ¥80/M · 缓存 ¥5/M · 文本出 ¥80/M · 音频出 ¥300/M；按实际用量扣余额");
    expect(call.textContent).not.toContain("moss-vl-realtime-1.0");
    expect(call.textContent).not.toContain("¥0.35/分钟");
    expect(host.querySelector('[data-speech-model]')?.getAttribute("dir")).toBe("ltr");
    expect(host.textContent).toContain("no separate API key is needed");
    expect(host.textContent).toContain("Explicitly choosing a self-configured model still routes to that provider");
  });

  it("falls back quietly to effective config fields when routing fails, marking non-MengBot sources neutral", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "not found" }, 404)));
    const config: SpeechConfigLike = {
      tts: { configured: true, ready: true, provider: "elevenlabs", voice: "rachel", model: "eleven_multilingual_v2" },
      transcribe: { provider: "moss", configured: true },
      live: { configured: true, provider: "azure", azureDeployment: "deploy-1", voice: "v", readTypedReplies: false, idleMinutes: 5 },
    };
    await render(config);
    expect(host.querySelector("[data-speech-routing]")?.getAttribute("data-speech-routing-live")).toBe("false");
    expect(host.querySelector('[data-speech-route="tts"]')?.textContent).toContain("ElevenLabs");
    expect(host.querySelector('[data-speech-route="tts"]')?.textContent).toContain("eleven_multilingual_v2");
    expect(host.querySelector('[data-speech-route="tts"]')?.getAttribute("data-route-source")).toBe("own");
    expect(host.querySelector('[data-speech-route="asr"]')?.textContent).toContain("moss-transcribe-1.0");
    expect(host.querySelector('[data-speech-route="call"]')?.textContent).toContain("deploy-1");
  });

  it("shows not-configured reasons and refreshes on window focus and config change", async () => {
    const down = {
      tts: { ...MB_ROUTING.tts, configured: false, ready: false, source: "none", provider: "moss", platformLabel: "MOSS", reason: "还没有配置语音合成" },
      asr: { ...MB_ROUTING.asr, configured: false, ready: false, source: "none", reason: "语音转写还没有密钥" },
      call: { ...MB_ROUTING.call, configured: false, ready: false, source: "none", reason: "实时通话还没有配置好" },
    };
    const fetcher = vi.fn()
      .mockResolvedValueOnce(json(MB_ROUTING))
      .mockResolvedValueOnce(json(down))
      .mockResolvedValueOnce(json(MB_ROUTING));
    vi.stubGlobal("fetch", fetcher);
    await render();
    await vi.waitFor(() => expect(host.textContent).toContain("minimax-speech-2.8-hd"));
    await act(async () => { window.dispatchEvent(new Event("focus")); await settle(); });
    await vi.waitFor(() => expect(host.textContent).toContain("还没有配置语音合成"));
    expect(host.querySelector('[data-speech-route="asr"]')?.textContent).toContain("Not configured");
    expect(host.querySelector('[data-speech-route="asr"]')?.textContent).toContain("语音转写还没有密钥");
    expect(host.querySelector('[data-speech-route="call"]')?.textContent).toContain("实时通话还没有配置好");
    expect(fetcher).toHaveBeenCalledTimes(2);
    await act(async () => {
      root.render(createElement(Harness, { config: { tts: { configured: true, ready: true, provider: "fish", voice: "v1" } } }));
      await settle();
    });
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3));
    await vi.waitFor(() => expect(host.textContent).toContain("minimax-speech-2.8-hd"));
  });
});
