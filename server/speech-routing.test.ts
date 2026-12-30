import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { AppConfig } from "./config.ts";
import { setAiCatalogForTesting } from "./ai-model-resolver.ts";
import { VENDOR_BUNDLES, type VendorBundle } from "./model-catalog/capability-bundles.ts";
import { setModelDirectoryForTesting } from "./model-catalog/model-directory.ts";
import * as tts from "./tts/index.ts";
import * as gateway from "./tts/gateway.ts";
import * as systemVoices from "./tts/system-voices.ts";
import { createTtsRoutes, type TtsRouteDeps } from "./routes/tts.ts";
import { createTranscribeRoutes } from "./routes/transcribe.ts";
import { flushUsageLedger } from "./usage/usage-ledger.ts";

const TOKEN = "mb-secret-token-do-not-leak";
const GW = "https://gw.example/api/v1";

function mengbotCatalog(): VendorBundle[] {
  return [{
    id: "mengbot", name: "MengBot 聚合", keyUrl: "", docsUrl: "",
    capabilities: {
      tts: {
        baseUrl: GW, model: "minimax-speech-2.8-hd", auth: "bearer", protocol: "openai-speech",
        price: { unit: "1k_chars", points: 10, cny: 0.1 },
        tiers: [
          { id: "hd", label: "MiniMax Speech 2.8 HD", model: "minimax-speech-2.8-hd", points: 10, cny: 0.1 },
          { id: "turbo", label: "MiniMax Speech Turbo", model: "minimax-speech-turbo", points: 5, cny: 0.05 },
        ],
        models: ["minimax-speech-2.8-hd", "minimax-speech-turbo", "minimax-speech-02-hd"],
        voices: [
          { id: "female-shaonv", label: "少女" },
          { id: "male-qn-qingse", label: "清色青年" },
          { id: "male-qn-badao", label: "霸道青年" },
        ],
      },
      asr: { baseUrl: GW, model: "wand-asr-v1", auth: "bearer", protocol: "openai-transcribe", price: { unit: "min", points: 2, cny: 0.02 }, models: ["wand-asr-v1"] },
      realtime: { baseUrl: "wss://gw.example/api/v1", model: "moss-vl-realtime-1.0", auth: "bearer", protocol: "openai-ws" },
    },
  }, ...VENDOR_BUNDLES];
}

const connectedCfg = (over: Record<string, unknown> = {}) => ({
  mengbotAccount: { connected: true, token: TOKEN, baseUrl: GW },
  ai: { takeover: false, forceTakeover: false, caps: {} },
  tts: { provider: "elevenlabs", voice: "alloy" },
  ...over,
}) as unknown as AppConfig;

const fixed = (modelId: string) => ({ voice: { mode: "fixed" as const, modelId } });

function audioStub(calls: Array<{ url: string; body: Record<string, unknown>; authorization: string | null }>) {
  const fetcher = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({
      url: String(input),
      body: init?.body && typeof init.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : {},
      authorization: headers.authorization ?? headers.Authorization ?? null,
    });
    return new Response(Buffer.from("ID3audio"), { status: 200, headers: { "content-type": "audio/mpeg" } });
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

async function callTts(method: string, path: string, body: unknown, cfg: AppConfig, extra: Partial<Omit<TtsRouteDeps, "config">> = {}) {
  const answers: Array<[number, unknown]> = [];
  await createTtsRoutes({ config: () => cfg, ...extra })({
    req: {} as never, res: { writeHead: () => undefined, end: () => undefined } as never, url: new URL(`http://x${path}`), path: new URL(`http://x${path}`).pathname, method,
    auth: { kind: "loopback", scopes: ["admin", "client"] },
    json: ((_res: unknown, status: number, value: unknown) => { answers.push([status, value]); return value; }) as never,
    readBody: (async () => body) as never,
  });
  return answers;
}

async function callTranscribe(cfg: AppConfig, body: Record<string, unknown>, transcribeCompatible: (audio: Uint8Array, mime: string, endpoint: { baseUrl: string; key: string; model?: string }) => Promise<{ text: string; seconds?: number }>, extra: Partial<Omit<Parameters<typeof createTranscribeRoutes>[0], "config" | "transcribeCompatible">> = {}) {
  const sent: { status?: number; body?: unknown } = {};
  const handler = createTranscribeRoutes({ config: () => cfg, transcribeCompatible, ...extra });
  await handler({
    req: { headers: {} } as never, res: { setHeader: () => undefined } as never,
    path: "/api/transcribe", method: "POST", url: new URL("http://local/api/transcribe"), auth: {} as never,
    json: (_r: never, status: number, payload: unknown) => { sent.status = status; sent.body = payload; return payload; },
    readBody: async () => body, readInternalBody: async () => ({}),
  } as never);
  return sent;
}

afterEach(() => {
  setAiCatalogForTesting(VENDOR_BUNDLES, "static");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("reading aloud defaults to the connected MengBot catalogue", () => {
  it("reports ready and speaks through /audio/speech with the catalogue model and a legal default voice", async () => {
    setAiCatalogForTesting(mengbotCatalog(), "aggregate");
    const cfg = connectedCfg();
    expect(tts.providerConfigured(cfg)).toBe(true);
    expect(tts.voiceConfigured(cfg)).toBe(true);
    expect(tts.voiceReady(cfg)).toBe(true);
    const described = tts.describeVoice(cfg);
    expect(described).toMatchObject({
      configured: true, ready: true, source: "mb", provider: "mengbot", platformLabel: "MengBot 聚合",
      model: "minimax-speech-2.8-hd", modelLabel: "MiniMax Speech 2.8 HD", voice: "female-shaonv", price: "¥0.10/千字",
    });
    expect(described.voices).toEqual([
      { id: "female-shaonv", label: "少女" },
      { id: "male-qn-qingse", label: "清色青年" },
      { id: "male-qn-badao", label: "霸道青年" },
    ]);
    expect(JSON.stringify(described)).not.toContain(TOKEN);
    expect(await tts.listVoices(cfg)).toEqual([
      { id: "female-shaonv", label: "少女" },
      { id: "male-qn-qingse", label: "清色青年" },
      { id: "male-qn-badao", label: "霸道青年" },
    ]);
    const calls: Array<{ url: string; body: Record<string, unknown>; authorization: string | null }> = [];
    audioStub(calls);
    const audio = await tts.speak(cfg, "你好，世界");
    expect(audio.mime).toBe("audio/mpeg");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`${GW}/audio/speech`);
    expect(calls[0]!.authorization).toBe(`Bearer ${TOKEN}`);
    expect(calls[0]!.body).toEqual({ model: "minimax-speech-2.8-hd", input: "你好，世界", voice: "female-shaonv", response_format: "mp3" });
  });

  it("a fixed mb TTS model controls TTS only; ASR and its status still use wand-asr-v1", async () => {
    setAiCatalogForTesting(mengbotCatalog(), "aggregate");
    const cfg = connectedCfg({ ai: { takeover: false, forceTakeover: false, caps: fixed("mb:minimax-speech-2.8-hd") } });
    expect(tts.describeVoice(cfg)).toMatchObject({ ready: true, source: "mb", model: "minimax-speech-2.8-hd", voice: "female-shaonv" });
    const asr = tts.describeTranscribe(cfg);
    expect(asr).toMatchObject({
      capability: "asr", configured: true, ready: true, source: "mb", provider: "mengbot", platformLabel: "MengBot 聚合",
      label: "MengBot 聚合", model: "wand-asr-v1", modelLabel: "wand-asr-v1", price: "¥0.02/min",
    });
    expect(asr).not.toHaveProperty("reason");
    expect(tts.describeSpeechRouting(cfg).asr).toEqual(asr);
    expect(JSON.stringify(asr)).not.toContain(TOKEN);
    const calls: Array<{ url: string; body: Record<string, unknown>; authorization: string | null }> = [];
    audioStub(calls);
    await tts.speak(cfg, "hello");
    expect(calls[0]!.body.model).toBe("minimax-speech-2.8-hd");
    expect(calls[0]!.body.voice).toBe("female-shaonv");
    expect(calls[0]!.url).toBe(`${GW}/audio/speech`);
    // The same catalog also survives the reverse pin: an ASR model never becomes the TTS model.
    const asrPinned = connectedCfg({ ai: { takeover: false, caps: fixed("mb:wand-asr-v1") } });
    expect(tts.describeTtsRouting(asrPinned)).toMatchObject({ ready: true, source: "mb", model: "minimax-speech-2.8-hd", voice: "female-shaonv" });
    expect(tts.describeTranscribe(asrPinned)).toMatchObject({ ready: true, source: "mb", model: "wand-asr-v1" });
  });

  it("new independent tts/asr slots choose different aggregate models for status and real requests; tts-only leaves asr automatic", async () => {
    const catalog = mengbotCatalog();
    catalog[0]!.capabilities.asr = { ...catalog[0]!.capabilities.asr!, models: ["wand-asr-v1", "wand-asr-v2"] };
    setAiCatalogForTesting(catalog, "aggregate");
    const split = connectedCfg({ ai: { takeover: false, forceTakeover: false, caps: { tts: { mode: "fixed", modelId: "mb:minimax-speech-turbo" }, asr: { mode: "fixed", modelId: "mb:wand-asr-v2" } } } });
    expect(tts.describeVoice(split)).toMatchObject({ ready: true, source: "mb", model: "minimax-speech-turbo" });
    expect(tts.describeTranscribe(split)).toMatchObject({ ready: true, source: "mb", model: "wand-asr-v2" });
    const calls: Array<{ url: string; body: Record<string, unknown>; authorization: string | null }> = [];
    audioStub(calls);
    await tts.speak(split, "hello");
    expect(calls[0]!.body.model).toBe("minimax-speech-turbo");
    const captured: Array<{ baseUrl: string; key: string; model?: string }> = [];
    const sent = await callTranscribe(split, { audio: Buffer.from("RIFFwav").toString("base64"), mime: "audio/wav", model: "minimax-speech-turbo" }, async (_audio, _mime, endpoint) => {
      captured.push(endpoint); return { text: "你好", seconds: 1 };
    });
    expect(sent.status).toBe(200);
    expect(captured).toEqual([{ baseUrl: GW, key: TOKEN, model: "wand-asr-v2" }]);

    const ttsOnly = connectedCfg({ ai: { takeover: false, caps: { tts: { mode: "fixed", modelId: "mb:minimax-speech-turbo" } } } });
    expect(tts.describeVoice(ttsOnly)).toMatchObject({ ready: true, source: "mb", model: "minimax-speech-turbo" });
    expect(tts.describeTranscribe(ttsOnly)).toMatchObject({ ready: true, source: "mb", model: "wand-asr-v1" });
    // The new explicit slot is strict: a structurally ASR-only aggregate model cannot be pinned as TTS.
    const wrong = connectedCfg({ ai: { takeover: false, caps: { tts: { mode: "fixed", modelId: "mb:wand-asr-v1" } } } });
    expect(tts.describeTtsRouting(wrong)).toMatchObject({ capability: "tts", ready: false });
    expect(tts.describeTranscribe(wrong)).toMatchObject({ ready: true, source: "mb", model: "wand-asr-v1" });
  });

  it("keeps a legal incoming/bot/config voice, and replaces missing, unknown or alloy voices with the first catalogue voice", async () => {
    setAiCatalogForTesting(mengbotCatalog(), "aggregate");
    const alloy = connectedCfg({ tts: { provider: "elevenlabs", voice: "alloy" } });
    expect(tts.gatewayVoiceChoice(alloy)).toMatchObject({ id: "female-shaonv" });
    expect(tts.gatewayVoiceChoice(alloy, "not-a-voice")).toMatchObject({ id: "female-shaonv" });
    expect(tts.gatewayVoiceChoice(alloy, "alloy")).toMatchObject({ id: "female-shaonv" });
    const configured = connectedCfg({ tts: { provider: "elevenlabs", voice: "male-qn-qingse" } });
    expect(tts.describeVoice(configured)).toMatchObject({ voice: "male-qn-qingse" });
    expect(tts.gatewayVoiceChoice(configured)).toMatchObject({ id: "male-qn-qingse" });
    expect(tts.gatewayVoiceChoice(configured, "alloy")).toMatchObject({ id: "male-qn-qingse" });
    expect(tts.gatewayVoiceChoice(configured, "male-qn-badao")).toMatchObject({ id: "male-qn-badao" });
    const calls: Array<{ url: string; body: Record<string, unknown>; authorization: string | null }> = [];
    audioStub(calls);
    await tts.speak(alloy, "one");
    await tts.speak(alloy, "two", "male-qn-badao");
    await tts.speak(configured, "three", "alloy");
    expect(calls.map((call) => call.body.voice)).toEqual(["female-shaonv", "male-qn-badao", "male-qn-qingse"]);
  });

  it("uses the selected TTS model's own voice list and per-model price instead of another model's timbres", async () => {
    const catalog = mengbotCatalog();
    catalog[0] = {
      ...catalog[0]!,
      capabilities: {
        ...catalog[0]!.capabilities,
        tts: {
          ...catalog[0]!.capabilities.tts!,
          models: ["minimax-speech-2.8-hd", "doubao-seed-tts-3.0"],
          modelPrices: { "doubao-seed-tts-3.0": { unit: "1k_chars", points: 15, cny: 0.15 } },
          modelVoices: { "doubao-seed-tts-3.0": [{ id: "zh_female_seed", label: "小何 2.0（女声）" }, { id: "zh_male_seed", label: "小天 2.0（男声）" }] },
        },
      },
    };
    setAiCatalogForTesting(catalog, "aggregate");
    const seed = connectedCfg({ ai: { takeover: false, caps: { tts: { mode: "fixed", modelId: "mb:doubao-seed-tts-3.0" } } }, tts: { provider: "elevenlabs", voice: "female-shaonv" } });
    const described = tts.describeVoice(seed);
    expect(described).toMatchObject({ model: "doubao-seed-tts-3.0", price: "¥0.15/千字" });
    expect(described.voices?.map((voice) => voice.id)).toEqual(["zh_female_seed", "zh_male_seed"]);
    // A MiniMax voice saved in config is not legal for Seed TTS: the first Seed voice is used instead.
    expect(described.voice).toBe("zh_female_seed");
    expect(tts.gatewayVoiceChoice(seed, "female-shaonv")).toMatchObject({ id: "zh_female_seed" });
    // The same route reports the MiniMax model's own voice list and default capability price after switching back.
    const minimax = connectedCfg({ ai: { takeover: false, caps: { tts: { mode: "fixed", modelId: "mb:minimax-speech-2.8-hd" } } }, tts: { provider: "elevenlabs", voice: "female-shaonv" } });
    expect(tts.describeVoice(minimax)).toMatchObject({ model: "minimax-speech-2.8-hd", voice: "female-shaonv" });
    expect(tts.describeVoice(minimax).voices?.some((voice) => voice.id === "zh_female_seed")).toBe(false);
    expect(tts.describeVoice(minimax).voices?.map((voice) => voice.id)).toContain("female-shaonv");
  });


  it("the gateway itself never falls back to OpenAI alloy", async () => {
    const voices: unknown[] = [];
    const fetcher = vi.fn(async (_input: string | URL, init?: RequestInit) => {
      voices.push((JSON.parse(String(init?.body)) as { voice?: unknown }).voice);
      return new Response(Buffer.from("ID3audio"), { status: 200, headers: { "content-type": "audio/mpeg" } });
    }) as unknown as typeof fetch;
    await gateway.synthesizeGateway("hi", "", "minimax-speech-2.8-hd", { baseUrl: GW, token: TOKEN }, fetcher);
    await gateway.synthesizeGateway("hi", "alloy", "minimax-speech-2.8-hd", { baseUrl: GW, token: TOKEN }, fetcher);
    expect(voices).toEqual(["female-shaonv", "female-shaonv"]);
  });

  it("an explicit self-configured own pin still runs its own adapter and never touches the aggregate", async () => {
    setAiCatalogForTesting(mengbotCatalog(), "aggregate");
    const chatterbox = connectedCfg({
      ai: { takeover: false, forceTakeover: false, caps: fixed("own:chatterbox") },
      tts: { provider: "chatterbox", baseUrl: "https://own.example/v1", voice: "alex" },
    });
    expect(tts.describeVoice(chatterbox)).toMatchObject({ configured: true, ready: true, provider: "chatterbox", voice: "alex" });
    expect(tts.describeTtsRouting(chatterbox)).toMatchObject({ configured: true, ready: true, source: "own", provider: "chatterbox", platformLabel: "Chatterbox", voice: "alex" });
    const calls: Array<{ url: string; body: Record<string, unknown>; authorization: string | null }> = [];
    audioStub(calls);
    const audio = await tts.speak(chatterbox, "hello");
    expect(audio.mime).toBe("audio/mpeg");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://own.example/v1/audio/speech");
    expect(calls[0]!.url).not.toContain("gw.example");
    expect(calls[0]!.authorization).toBeNull();
    expect(calls[0]!.body).toMatchObject({ input: "hello", voice: "alex", response_format: "wav" });
    // ElevenLabs is also reported as own (not re-labelled MengBot) when explicitly pinned and keyed.
    const eleven = connectedCfg({ ai: { takeover: false, caps: fixed("own:elevenlabs") }, tts: { provider: "elevenlabs", key: "sk-own-secret", voice: "v-1" } });
    expect(tts.describeVoice(eleven)).toMatchObject({ configured: true, ready: true, provider: "elevenlabs", voice: "v-1" });
    expect(tts.describeTtsRouting(eleven)).toMatchObject({ configured: true, ready: true, source: "own", provider: "elevenlabs", platformLabel: "ElevenLabs", voice: "v-1" });
    expect(JSON.stringify(tts.describeSpeechRouting(eleven))).not.toContain("sk-own-secret");
  });

  it("an unavailable explicit own pin fails explicitly instead of silently sending its traffic to MengBot", async () => {
    setAiCatalogForTesting(mengbotCatalog(), "aggregate");
    const cfg = connectedCfg({ ai: { takeover: false, caps: fixed("own:elevenlabs") }, tts: { provider: "elevenlabs", voice: "v-1" } });
    const described = tts.describeVoice(cfg);
    expect(described).toMatchObject({ configured: false, ready: false, provider: "elevenlabs", reason: "固定的语音模型当前不可用；请换一个模型或改回自动适配。" });
    expect(described).not.toHaveProperty("source");
    expect(tts.providerConfigured(cfg)).toBe(false);
    expect(tts.voiceConfigured(cfg)).toBe(false);
    expect(tts.voiceReady(cfg)).toBe(false);
    expect(tts.describeTtsRouting(cfg)).toMatchObject({ capability: "tts", configured: false, ready: false, source: "none", provider: "elevenlabs" });
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    expect(() => tts.speak(cfg, "hello")).toThrow(tts.NoVoiceConfigured);
    expect(fetcher).not.toHaveBeenCalled();
    expect(await tts.listVoices(cfg)).toEqual([]);
  });

  it("an explicit local system voice stays offline even while MengBot is connected", async () => {
    const cfg = connectedCfg({ tts: { provider: "system", voice: "Albert" } });
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    const calls: string[][] = [];
    const fakeRun = async (_file: string, args: string[], _timeout: number, env?: NodeJS.ProcessEnv) => {
      calls.push(args);
      const out = env?.MB_TTS_OUT ?? args[args.indexOf("-o") + 1];
      await writeFile(out!, Buffer.from("RIFF....WAVEfmt "));
      return { stdout: "" };
    };
    if (systemVoices.systemVoicesAvailable()) {
      expect(tts.describeTtsRouting(cfg)).toMatchObject({ capability: "tts", configured: true, ready: true, source: "local", provider: "system", platformLabel: "本机语音", model: "system-voice", voice: "Albert" });
      expect(tts.describeVoice(cfg)).toMatchObject({ configured: true, ready: true, provider: "system", voice: "Albert" });
      expect(JSON.stringify(tts.describeSpeechRouting(cfg))).not.toContain(TOKEN);
    }
    const audio = await tts.speak(cfg, "hello", "Albert", fakeRun);
    expect(audio.mime).toBe("audio/wav");
    expect(calls.length).toBeGreaterThan(0);
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("missing configuration is reported honestly instead of guessing", () => {
  it("no MengBot and no own key: TTS and ASR are not ready, with a reason and no network call", async () => {
    const cfg = { ai: { takeover: false, caps: {} }, tts: { provider: "elevenlabs" } } as unknown as AppConfig;
    expect(tts.providerConfigured(cfg)).toBe(false);
    expect(tts.voiceConfigured(cfg)).toBe(false);
    expect(tts.voiceReady(cfg, "v-1")).toBe(false);
    expect(tts.describeVoice(cfg)).toMatchObject({ configured: false, ready: false, provider: "elevenlabs", voice: "" });
    const routing = tts.describeSpeechRouting(cfg);
    expect(routing.tts).toMatchObject({ capability: "tts", configured: false, ready: false, source: "none", provider: "elevenlabs" });
    expect(routing.tts.reason).toContain("还没有配置语音合成");
    expect(routing.asr).toMatchObject({ capability: "asr", configured: false, ready: false, source: "none", provider: "moss", model: "moss-transcribe-1.0", label: "MOSS" });
    expect(routing.asr.reason).toContain("语音转写还没有");
    expect(routing.call).toMatchObject({ capability: "realtime", ready: false, source: "none" });
    expect(routing.call.reason).toBeTruthy();
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    expect(() => tts.speak(cfg, "hello")).toThrow(tts.NoVoiceConfigured);
    expect(await tts.listVoices(cfg)).toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("an own key without a picked voice is configured but not ready, and says what is missing", () => {
    const cfg = { ai: { takeover: false, caps: {} }, tts: { provider: "elevenlabs", key: "sk-own-secret" } } as unknown as AppConfig;
    expect(tts.describeVoice(cfg)).toMatchObject({ configured: true, ready: false, provider: "elevenlabs" });
    expect(tts.describeTtsRouting(cfg)).toMatchObject({ configured: true, ready: false, source: "own", provider: "elevenlabs" });
    expect(tts.describeTtsRouting(cfg).reason).toContain("音色");
    expect(JSON.stringify(tts.describeSpeechRouting(cfg))).not.toContain("sk-own-secret");
  });
});

describe("read-only effective routing route", () => {
  it("returns mb / own / none snapshots with real platform, model and voice, and never a secret", async () => {
    setAiCatalogForTesting(mengbotCatalog(), "aggregate");
    const mb = await callTts("GET", "/api/speech/routing", {}, connectedCfg());
    expect(mb[0]![0]).toBe(200);
    const mbBody = mb[0]![1] as { tts: Record<string, unknown>; asr: Record<string, unknown>; call: Record<string, unknown> };
    expect(mbBody.tts).toMatchObject({ capability: "tts", configured: true, ready: true, source: "mb", provider: "mengbot", platformLabel: "MengBot 聚合", model: "minimax-speech-2.8-hd", modelLabel: "MiniMax Speech 2.8 HD", voice: "female-shaonv", price: "¥0.10/千字" });
    expect(mbBody.tts.voices).toEqual([{ id: "female-shaonv", label: "少女" }, { id: "male-qn-qingse", label: "清色青年" }, { id: "male-qn-badao", label: "霸道青年" }]);
    expect(mbBody.asr).toMatchObject({ capability: "asr", configured: true, ready: true, source: "mb", provider: "mengbot", platformLabel: "MengBot 聚合", model: "wand-asr-v1", modelLabel: "wand-asr-v1", price: "¥0.02/min" });
    expect(mbBody.asr).not.toHaveProperty("voice");
    expect(mbBody.call).toMatchObject({ capability: "realtime", ready: true, source: "mb", provider: "mengbot", platformLabel: "MengBot 聚合", model: "moss-vl-realtime-1.0", endpoint: "wss://gw.example/api/v1/realtime" });
    const mbText = JSON.stringify(mbBody);
    for (const forbidden of [TOKEN, "Bearer", "Authorization", "authorization", "gateway", "apiKey", "sk-"]) expect(mbText).not.toContain(forbidden);
    // Stable aliases return the same contract.
    expect(await callTts("GET", "/api/tts/routing", {}, connectedCfg())).toEqual(mb);
    expect(await callTts("GET", "/api/voice/status", {}, connectedCfg())).toEqual(mb);

    const ownCfg = {
      ai: { takeover: false, caps: fixed("own:chatterbox") },
      tts: { provider: "chatterbox", baseUrl: "https://own.example/v1", voice: "alex" },
      transcribe: { provider: "openai-compatible", baseUrl: "https://asr.own.example/v1", key: "sk-asr-own-secret", model: "asr-own" },
      live: { provider: "openai", key: "sk-live-own-secret", voice: "sol" },
    } as unknown as AppConfig;
    const own = await callTts("GET", "/api/speech/routing", {}, ownCfg);
    expect(own[0]![0]).toBe(200);
    const ownBody = own[0]![1] as { tts: Record<string, unknown>; asr: Record<string, unknown>; call: Record<string, unknown> };
    expect(ownBody.tts).toMatchObject({ capability: "tts", configured: true, ready: true, source: "own", provider: "chatterbox", platformLabel: "Chatterbox", voice: "alex" });
    expect(ownBody.tts.voices).toEqual([]);
    expect(ownBody.asr).toMatchObject({ capability: "asr", configured: true, ready: true, source: "own", provider: "openai-compatible", platformLabel: "OpenAI 兼容", model: "asr-own", modelLabel: "asr-own" });
    expect(ownBody.call).toMatchObject({ capability: "realtime", ready: true, source: "own", provider: "openai", platformLabel: "OpenAI", model: "gpt-live-1" });
    const ownText = JSON.stringify(ownBody);
    for (const secret of ["sk-asr-own-secret", "sk-live-own-secret", "Bearer", "Authorization", "authorization", "gateway"]) expect(ownText).not.toContain(secret);

    const none = await callTts("GET", "/api/speech/routing", {}, { ai: { takeover: false, caps: {} }, tts: { provider: "elevenlabs" } } as unknown as AppConfig);
    expect(none[0]![0]).toBe(200);
    const noneBody = none[0]![1] as { tts: Record<string, unknown>; asr: Record<string, unknown>; call: Record<string, unknown> };
    expect(noneBody.tts).toMatchObject({ capability: "tts", configured: false, ready: false, source: "none" });
    expect(noneBody.asr).toMatchObject({ capability: "asr", configured: false, ready: false, source: "none" });
    expect(noneBody.tts.reason).toBeTruthy();
    expect(noneBody.asr.reason).toBeTruthy();
    expect(noneBody.call).toMatchObject({ capability: "realtime", ready: false, source: "none" });
    expect(noneBody.call.reason).toBeTruthy();
    expect(JSON.stringify(noneBody)).not.toMatch(/token|secret|sk-/i);
  });

  it("prepare reports ready exactly when the effective TTS route can speak", async () => {
    setAiCatalogForTesting(mengbotCatalog(), "aggregate");
    const cfg = connectedCfg();
    const prepared = await callTts("POST", "/api/tts/prepare", { text: "Hello there. This is readable." }, cfg);
    expect(prepared[0]![0]).toBe(200);
    const body = prepared[0]![1] as { ready: boolean; utterances: string[] };
    expect(body.ready).toBe(true);
    expect(body.utterances.join(" ")).toContain("Hello there");
    const none = await callTts("POST", "/api/tts/prepare", { text: "Hello." }, { tts: {} } as AppConfig);
    expect((none[0]![1] as { ready: boolean }).ready).toBe(false);
  });

  it("a successful speak records an honest local usage row with the actual aggregate model and spoken character count", async () => {
    setAiCatalogForTesting(mengbotCatalog(), "aggregate");
    const dir = await mkdtemp(join(tmpdir(), "mengbot-tts-usage-"));
    try {
      const calls: Array<{ url: string; body: Record<string, unknown>; authorization: string | null }> = [];
      audioStub(calls);
      await callTts("POST", "/api/tts/speak", { text: "你好 hi" }, connectedCfg(), { dataDir: dir });
      expect(calls).toHaveLength(1);
      await flushUsageLedger(dir);
      const months = await readdir(join(dir, "usage"));
      expect(months).toHaveLength(1);
      const rows = (await readFile(join(dir, "usage", months[0]!), "utf8")).trim().split("\n").map((line) => JSON.parse(line) as Record<string, unknown>);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ botId: "local-tts", botName: "Speech", threadId: "speech", instanceId: "tts", driverKind: "tts", model: "minimax-speech-2.8-hd", input: 0, output: 0, unit: "character", units: 5, costUsd: null, trigger: { kind: "owner" } });
      expect(rows[0]).not.toHaveProperty("costSource");
      expect(JSON.stringify(rows[0])).not.toContain(TOKEN);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("sends the audio response before the ledger write settles and swallows a rejected ledger write", async () => {
    setAiCatalogForTesting(mengbotCatalog(), "aggregate");
    const calls: Array<{ url: string; body: Record<string, unknown>; authorization: string | null }> = [];
    audioStub(calls);
    const events: string[] = [];
    let release!: (ok: boolean) => void;
    const pending = new Promise<boolean>((resolve) => { release = resolve; });
    const recordUsage = vi.fn(() => { events.push("audit"); return pending; });
    const handler = createTtsRoutes({ config: () => connectedCfg(), dataDir: "unused-in-test", recordUsage: recordUsage as unknown as TtsRouteDeps["recordUsage"] });
    const running = handler({
      req: {} as never, res: { writeHead: () => events.push("head"), end: () => events.push("end") } as never,
      url: new URL("http://x/api/tts/speak"), path: "/api/tts/speak", method: "POST", auth: {} as never,
      json: (() => undefined) as never, readBody: (async () => ({ text: "hello" })) as never,
    });
    const settled = await Promise.race([Promise.resolve(running).then(() => "done"), new Promise((resolve) => setTimeout(() => resolve("timeout"), 300))]);
    expect(settled).toBe("done");
    expect(events).toEqual(["head", "end", "audit"]);
    expect(recordUsage).toHaveBeenCalledTimes(1);
    release(true);
    await pending;

    events.length = 0;
    const rejecting = vi.fn(() => { events.push("audit-reject"); return Promise.reject(new Error("disk full")); });
    const handler2 = createTtsRoutes({ config: () => connectedCfg(), dataDir: "unused-in-test", recordUsage: rejecting as unknown as TtsRouteDeps["recordUsage"] });
    const second = handler2({
      req: {} as never, res: { writeHead: () => events.push("head"), end: () => events.push("end") } as never,
      url: new URL("http://x/api/tts/speak"), path: "/api/tts/speak", method: "POST", auth: {} as never,
      json: (() => undefined) as never, readBody: (async () => ({ text: "hello again" })) as never,
    });
    await expect(Promise.race([Promise.resolve(second).then(() => "done"), new Promise((resolve) => setTimeout(() => resolve("timeout"), 300))])).resolves.toBe("done");
    expect(events).toEqual(["head", "end", "audit-reject"]);
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
});

describe("gateway failures are mapped without leaking credentials or raw upstream bodies", () => {
  it.each([401, 402])("HTTP %i becomes a short actionable error and the speak route keeps its status", async (status) => {
    setAiCatalogForTesting(mengbotCatalog(), "aggregate");
    const cfg = connectedCfg();
    const raw = status === 401 ? { error: { message: `bad key ${TOKEN}` } } : { error: "insufficient_balance", message: "raw upstream sk-sensitive-detail", topup_url: "https://topup.example/" };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(raw), { status, headers: { "content-type": "application/json" } })));
    const error = await tts.speak(cfg, "hello").catch((reason: unknown) => reason as { status?: number; message?: string; failure?: { kind?: string } }) as unknown as { status?: number; message?: string; failure?: { kind?: string } } | undefined;
    expect(error?.status).toBe(status);
    expect(error?.message).toBeTruthy();
    expect(error?.message).not.toContain(TOKEN);
    expect(error?.message).not.toContain("sk-sensitive-detail");
    expect(error?.message).not.toContain("raw upstream");
    if (status === 401) expect(error?.message).toContain("重新登录 MengBot");
    if (status === 402) {
      expect(error?.message).toContain("梦币不足");
      expect(error?.failure?.kind).toBe("insufficient_balance");
    }
    const answers = await callTts("POST", "/api/tts/speak", { text: "hello" }, cfg);
    expect(answers).toHaveLength(1);
    expect(answers[0]![0]).toBe(status);
    const body = answers[0]![1] as Record<string, unknown>;
    const text = JSON.stringify(body);
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain("sk-sensitive-detail");
    expect(text).not.toContain("raw upstream");
    expect(text).not.toContain("Bearer");
    if (status === 402) {
      expect(body.failure).toBe("insufficient_balance");
      expect(body.topup_url).toBe("https://topup.example/");
    }
  });

  it("other upstream statuses use a fixed sentence with no upstream prose, model trace or credential", async () => {
    setAiCatalogForTesting(mengbotCatalog(), "aggregate");
    const cfg = connectedCfg();
    const raw = { error: { message: "upstream trace for sk-internal-model-trace", code: "vendor_secret_code", prompt: "private prompt" } };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(raw), { status: 500, headers: { "content-type": "application/json" } })));
    const error = await tts.speak(cfg, "hello").catch((reason: unknown) => reason) as { status?: number; message?: string } | undefined;
    expect(error?.status).toBe(500);
    expect(error?.message).toBe("MengBot 聚合成语音失败（HTTP 500）。");
    const answers = await callTts("POST", "/api/tts/speak", { text: "hello" }, cfg);
    expect(answers[0]![0]).toBe(502);
    expect(answers[0]![1]).toEqual({ error: "MengBot 聚合成语音失败（HTTP 500）。" });
    const text = JSON.stringify(answers[0]![1]);
    for (const forbidden of ["upstream trace", "sk-internal-model-trace", "vendor_secret_code", "private prompt", TOKEN]) expect(text).not.toContain(forbidden);
  });
});

describe("speech-to-text calls and status share one resolver", () => {
  it("with a fixed mb TTS model the transcribe route still sends wand-asr-v1 to the aggregate, ignoring a TTS-shaped body.model", async () => {
    setAiCatalogForTesting(mengbotCatalog(), "aggregate");
    const cfg = connectedCfg({ ai: { takeover: false, forceTakeover: false, caps: fixed("mb:minimax-speech-2.8-hd") } });
    const captured: Array<{ baseUrl: string; key: string; model?: string }> = [];
    const sent = await callTranscribe(cfg, { audio: Buffer.from("RIFFwav").toString("base64"), mime: "audio/wav", model: "minimax-speech-2.8-hd" }, async (_audio, _mime, endpoint) => {
      captured.push(endpoint);
      return { text: "你好", seconds: 1.5 };
    });
    expect(sent.status).toBe(200);
    expect(sent.body).toEqual({ text: "你好", seconds: 1.5 });
    expect(captured).toEqual([{ baseUrl: GW, key: TOKEN, model: "wand-asr-v1" }]);
    expect(JSON.stringify(sent.body)).not.toContain(TOKEN);
    expect(tts.describeTranscribe(cfg)).toMatchObject({ configured: sent.status === 200, ready: true, source: "mb", provider: "mengbot", model: "wand-asr-v1" });
  });

  it("an explicit self-configured ASR route stays on its own endpoint and model", async () => {
    setAiCatalogForTesting(mengbotCatalog(), "aggregate");
    const cfg = connectedCfg({
      ai: { takeover: false, caps: fixed("own:chatterbox") },
      tts: { provider: "chatterbox", baseUrl: "https://own.example/v1", voice: "alex" },
      transcribe: { provider: "openai-compatible", baseUrl: "https://asr.own.example/v1", key: "sk-asr-own-secret", model: "asr-own" },
    });
    const captured: Array<{ baseUrl: string; key: string; model?: string }> = [];
    const sent = await callTranscribe(cfg, { audio: Buffer.from("RIFFwav").toString("base64"), mime: "audio/wav" }, async (_audio, _mime, endpoint) => {
      captured.push(endpoint);
      return { text: "own transcript", seconds: 1 };
    });
    expect(sent.status).toBe(200);
    expect(captured).toEqual([{ baseUrl: "https://asr.own.example/v1", key: "sk-asr-own-secret", model: "asr-own" }]);
    expect(tts.describeTranscribe(cfg)).toMatchObject({ capability: "asr", configured: true, ready: true, source: "own", provider: "openai-compatible", model: "asr-own" });
    const routing = tts.describeSpeechRouting(cfg);
    expect(routing.asr).toMatchObject({ source: "own", provider: "openai-compatible", model: "asr-own", ownAvailable: true, ownOptions: [{ id: "own:asr-own", provider: "openai-compatible", label: "OpenAI 兼容", model: "asr-own", ready: true }] });
    expect(routing.tts).toMatchObject({ source: "own", provider: "chatterbox" });
    expect(JSON.stringify(routing)).not.toContain("sk-asr-own-secret");
  });
});

describe("explicit self-configured speech is preferred to MengBot and stays selectable", () => {
  it("a legacy Fish TTS configuration on a connected aggregate stays own, while ASR without own config still defaults to MengBot", async () => {
    setAiCatalogForTesting(mengbotCatalog(), "aggregate");
    const cfg = connectedCfg({ tts: { provider: "fish", fishKey: "sk-fish-only-secret", voice: "fish-voice" } });
    expect(tts.voiceConfigured(cfg)).toBe(true);
    const described = tts.describeVoice(cfg);
    expect(described).toMatchObject({ configured: true, ready: true, provider: "fish", voice: "fish-voice", fishModel: "s2.1-pro" });
    expect(described).not.toHaveProperty("source");
    const routing = tts.describeSpeechRouting(cfg);
    expect(routing.tts).toMatchObject({ capability: "tts", configured: true, ready: true, source: "own", provider: "fish", platformLabel: "Fish Audio", model: "s2.1-pro", voice: "fish-voice", ownAvailable: true });
    expect(routing.tts.ownOptions).toEqual([{ id: "own:fish-audio", provider: "fish", label: "Fish Audio", model: "fish-audio", ready: true }]);
    expect(routing.asr).toMatchObject({ capability: "asr", configured: true, ready: true, source: "mb", provider: "mengbot", model: "wand-asr-v1", price: "¥0.02/min", ownAvailable: false, ownOptions: [] });
    expect(routing.asr.ownReason).toBeTruthy();
    expect(JSON.stringify(routing)).not.toContain("sk-fish-only-secret");
    const calls: Array<{ url: string; body: Record<string, unknown>; authorization: string | null }> = [];
    audioStub(calls);
    const audio = await tts.speak(cfg, "hello fish");
    expect(audio.mime).toBe("audio/mpeg");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).not.toContain("gw.example");
    expect(calls[0]!.authorization).toBe("Bearer sk-fish-only-secret");
    expect(calls[0]!.body).toMatchObject({ text: "hello fish", reference_id: "fish-voice" });
  });

  it.each([
    ["elevenlabs", { tts: { provider: "elevenlabs", key: "sk-eleven-only-secret", voice: "v-1" } }, "elevenlabs", "elevenlabs", "own:elevenlabs", "mb", "mengbot"],
    ["gemini", { tts: { provider: "gemini", geminiKey: "sk-gemini-only-secret", voice: "Kore" } }, "gemini", "gemini-3.8-flash-lite-tts", "own:gemini-tts", "mb", "mengbot"],
    ["moss", { tts: { provider: "moss", mossKey: "sk-moss-only-secret", voice: "v1" } }, "moss", "moss-tts-1.5-flash", "own:moss-tts-1.5-flash", "own", "moss"],
    ["deepseek", { deepseek: { key: "sk-deepseek-only-secret" }, tts: { provider: "deepseek", voice: "stella" } }, "deepseek", "deepseek-tts", "own:deepseek-tts", "own", "deepseek"],
  ] as const)("legacy %s TTS stays own under connected auto; its pin option is listed without secrets", (_name, over, provider, model, optionId, asrSource, asrProvider) => {
    setAiCatalogForTesting(mengbotCatalog(), "aggregate");
    const cfg = connectedCfg(over);
    const routing = tts.describeSpeechRouting(cfg);
    expect(routing.tts).toMatchObject({ capability: "tts", configured: true, ready: true, source: "own", provider, model, ownAvailable: true });
    expect(routing.tts.ownOptions).toEqual([expect.objectContaining({ id: optionId, provider, ready: true })]);
    expect(routing.asr).toMatchObject({ source: asrSource, provider: asrProvider });
    const text = JSON.stringify(routing);
    for (const forbidden of ["sk-eleven-only-secret", "sk-gemini-only-secret", "sk-moss-only-secret", "sk-deepseek-only-secret", TOKEN]) expect(text).not.toContain(forbidden);
  });

  it("while MengBot is effective, routing and config.tts still expose ready self-config pin options, and pinning one works even under force takeover", async () => {
    setAiCatalogForTesting(mengbotCatalog(), "aggregate");
    const ttsConfig = { provider: "elevenlabs", fishKey: "sk-fish-saved-secret", voice: "fish-voice" };
    const cfg = connectedCfg({ tts: ttsConfig });
    const routing = tts.describeSpeechRouting(cfg);
    expect(routing.tts).toMatchObject({ configured: true, ready: true, source: "mb", provider: "mengbot", model: "minimax-speech-2.8-hd", voice: "female-shaonv", ownAvailable: true });
    expect(routing.tts.ownOptions).toEqual([{ id: "own:fish-audio", provider: "fish", label: "Fish Audio", model: "fish-audio", ready: true }]);
    expect(tts.describeVoice(cfg)).toMatchObject({ source: "mb", provider: "mengbot", ownAvailable: true, ownOptions: routing.tts.ownOptions });
    expect(tts.describeTranscribe(cfg)).toEqual(routing.asr);
    expect(JSON.stringify(routing)).not.toContain("sk-fish-saved-secret");
    const pinned = connectedCfg({ tts: ttsConfig, ai: { takeover: true, forceTakeover: true, caps: fixed("own:fish-audio") } });
    expect(tts.describeTtsRouting(pinned)).toMatchObject({ configured: true, ready: true, source: "own", provider: "fish", voice: "fish-voice", ownAvailable: true });
    const calls: Array<{ url: string; body: Record<string, unknown>; authorization: string | null }> = [];
    audioStub(calls);
    await tts.speak(pinned, "pinned fish");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).not.toContain("gw.example");
    expect(calls[0]!.authorization).toBe("Bearer sk-fish-saved-secret");
    expect(calls[0]!.body).toMatchObject({ text: "pinned fish", reference_id: "fish-voice" });
  });

  it("while ASR defaults to MengBot, saved DeepSeek credentials are listed as a pin option, and pinning own:deepseek-asr survives force takeover", async () => {
    setAiCatalogForTesting(mengbotCatalog(), "aggregate");
    const base = { ai: { takeover: false, forceTakeover: false, caps: {} }, tts: { provider: "elevenlabs" }, deepseek: { key: "sk-ds-saved-secret" }, transcribe: { provider: "openai-compatible" } };
    const cfg = connectedCfg(base);
    const routing = tts.describeSpeechRouting(cfg);
    expect(routing.asr).toMatchObject({ capability: "asr", configured: true, ready: true, source: "mb", provider: "mengbot", model: "wand-asr-v1", ownAvailable: true });
    expect(routing.asr.ownOptions).toEqual([{ id: "own:deepseek-asr", provider: "deepseek", label: "DeepSeek", model: "deepseek-asr", ready: true }]);
    expect(tts.describeTranscribe(cfg)).toEqual(routing.asr);
    expect(JSON.stringify(routing)).not.toContain("sk-ds-saved-secret");

    const pinned = connectedCfg({ ...base, ai: { takeover: true, forceTakeover: true, caps: fixed("own:deepseek-asr") } });
    expect(tts.describeTranscribe(pinned)).toMatchObject({ capability: "asr", configured: true, ready: true, source: "own", provider: "deepseek", label: "DeepSeek", model: "deepseek-asr", ownAvailable: true });
    const compatible = vi.fn(async () => ({ text: "WRONG aggregate/compatible" }));
    const deepseek = vi.fn(async (_audio: Uint8Array, _mime: string, _key: string) => ({ text: "own deep transcript", seconds: 1.25 }));
    const sent = await callTranscribe(pinned, { audio: Buffer.from("RIFFwav").toString("base64"), mime: "audio/wav", model: "minimax-speech-2.8-hd" }, compatible, { transcribeDeepSeek: deepseek });
    expect(sent.status).toBe(200);
    expect(sent.body).toEqual({ text: "own deep transcript", seconds: 1.25 });
    expect(compatible).not.toHaveBeenCalled();
    expect(deepseek).toHaveBeenCalledTimes(1);
    expect(deepseek.mock.calls[0]![2]).toBe("sk-ds-saved-secret");
  });

  it("explicit tts.provider=system on an unsupported platform is none/unavailable with a reason and never calls MengBot or any cloud store", async () => {
    setAiCatalogForTesting(mengbotCatalog(), "aggregate");
    const cfg = connectedCfg({ tts: { provider: "system", voice: "Albert" } });
    const descriptor = Object.getOwnPropertyDescriptor(process, "platform")!;
    Object.defineProperty(process, "platform", { value: "linux", configurable: true });
    try {
      const fetcher = vi.fn();
      vi.stubGlobal("fetch", fetcher);
      expect(tts.providerConfigured(cfg)).toBe(false);
      expect(tts.voiceConfigured(cfg)).toBe(false);
      expect(tts.voiceReady(cfg)).toBe(false);
      const described = tts.describeVoice(cfg);
      expect(described).toMatchObject({ configured: false, ready: false, provider: "system", voice: "Albert" });
      expect(described.reason).toContain("本机系统语音");
      const routing = tts.describeSpeechRouting(cfg);
      expect(routing.tts).toMatchObject({ capability: "tts", configured: false, ready: false, source: "none", provider: "system", platformLabel: "本机语音", model: "system-voice", ownAvailable: false, ownOptions: [] });
      expect(routing.tts.reason).toContain("本机系统语音");
      expect(routing.tts.ownReason).toBeTruthy();
      expect(JSON.stringify(routing)).not.toContain(TOKEN);
      expect(await tts.listVoices(cfg)).toEqual([]);
      expect(() => tts.speak(cfg, "hello")).toThrow(tts.NoVoiceConfigured);
      const prepared = await callTts("POST", "/api/tts/prepare", { text: "Hello." }, cfg);
      expect((prepared[0]![1] as { ready: boolean }).ready).toBe(false);
      expect(fetcher).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(process, "platform", descriptor);
    }
  });
});
describe("speech and realtime readouts price from the gateway model directory", () => {
  const DUPLEX_MODEL = "doubao-seed-duplex-1.2.6.1";
  const MOSS_MODEL = "moss-vl-realtime-1.0";
  const TOKENS = "官方 tokens 原价：文本入 ¥10/M · 音频入 ¥80/M · 缓存 ¥5/M · 文本出 ¥80/M · 音频出 ¥300/M；按实际用量扣余额";
  const catalogWithRelays = (): VendorBundle[] => {
    const [mengbot] = mengbotCatalog();
    return [{ ...mengbot!, capabilities: { ...mengbot!.capabilities, realtime: {
      baseUrl: "wss://gw.example/api/v1/realtime", model: MOSS_MODEL, auth: "bearer", protocol: "moss-live",
      models: [DUPLEX_MODEL, MOSS_MODEL],
      modelRoutes: {
        [MOSS_MODEL]: { protocol: "moss-live", driver: "moss-live", engine: "moss", path: "/api/v1/realtime", available: true },
        [DUPLEX_MODEL]: { protocol: "seeduplex", driver: "seeduplex", engine: "volc", path: "/api/v1/realtime/volc-duplex", wireModel: "1.2.6.1", supportsVideo: false, billing: "official_tokens", available: true },
      },
    } } }, ...VENDOR_BUNDLES];
  };
  const DIRECTORY = [
    { id: DUPLEX_MODEL, x_capability: "realtime", x_protocol: "seeduplex",
      pricing: { unit: "1M_tokens", billing_mode: "official_tokens", official: true, components: [
        { meter: "input_text", price_cny: 10, unit: "1M_tokens" }, { meter: "audio_input", price_cny: 80, unit: "1M_tokens" },
        { meter: "cached_input", price_cny: 5, unit: "1M_tokens" }, { meter: "output_text", price_cny: 80, unit: "1M_tokens" },
        { meter: "audio_output", price_cny: 300, unit: "1M_tokens" },
      ] },
      x_realtime: { protocol: "seeduplex", driver: "seeduplex", engine: "volc", path: "/api/v1/realtime/volc-duplex", wire_model: "1.2.6.1", supports_video: false, billing: "official_tokens" } },
    { id: MOSS_MODEL, x_capability: "realtime", x_protocol: "moss-live",
      pricing: { unit: "minute", current: { per_unit: 0.25 }, tiered: { tiers: [{ tier: "active", cny: 0.25, unit: "minute" }] } },
      x_realtime: { protocol: "moss-live", driver: "moss-live", engine: "moss", path: "/api/v1/realtime", supports_video: false, billing: "active_standby" } },
    // Directory prices differ from the capability-level catalogue price on purpose, so the assertion proves which one wins.
    { id: "minimax-speech-2.8-hd", x_capability: "tts", x_protocol: "openai-speech", pricing: { unit: "1k_chars", current: { per_unit: 0.12 } } },
    { id: "wand-asr-v1", x_capability: "asr", x_protocol: "openai-transcribe", pricing: { unit: "minute", current: { per_unit: 0.03 } } },
  ];

  afterEach(() => setModelDirectoryForTesting(null));

  it("prices an automatic call as Seeduplex official tokens and overrides per-model speech prices from the directory", () => {
    setAiCatalogForTesting(catalogWithRelays(), "aggregate");
    setModelDirectoryForTesting(DIRECTORY);
    const routing = tts.describeSpeechRouting(connectedCfg());
    expect(routing.call).toMatchObject({ capability: "realtime", configured: true, ready: true, source: "mb", provider: "mengbot", model: DUPLEX_MODEL, price: TOKENS });
    expect(routing.call).not.toHaveProperty("reason");
    expect(routing.tts).toMatchObject({ source: "mb", model: "minimax-speech-2.8-hd", price: "¥0.12/千字" });
    expect(routing.asr).toMatchObject({ source: "mb", model: "wand-asr-v1", price: "¥0.03/分钟" });
    expect(JSON.stringify(routing)).not.toContain(TOKEN);
    expect(JSON.stringify(routing)).not.toContain("¥1/分钟");
    expect(JSON.stringify(routing)).not.toContain("¥0.35");
  });

  it("keeps the directory price on an explicitly chosen MOSS model and never reports the old flat rates", () => {
    setAiCatalogForTesting(catalogWithRelays(), "aggregate");
    setModelDirectoryForTesting(DIRECTORY);
    const pinnedCfg = connectedCfg({ ai: { takeover: false, caps: { call: { mode: "fixed", modelId: `mb:${MOSS_MODEL}` } } } });
    const routing = tts.describeSpeechRouting(pinnedCfg);
    expect(routing.call).toMatchObject({ configured: true, ready: true, source: "mb", model: MOSS_MODEL, price: "活跃 ¥0.25/分钟" });
    // Without a directory answer the price is omitted rather than invented from a hardcoded rate.
    setModelDirectoryForTesting(null);
    expect(tts.describeSpeechRouting(pinnedCfg).call.price).toBeUndefined();
  });
});

