import { afterEach, describe, expect, it, vi } from "vitest";

import type { AppConfig } from "./config.ts";
import { setAiCatalogForTesting } from "./ai-model-resolver.ts";
import { createMediaGenerator } from "./media-generation.ts";
import * as tts from "./tts/index.ts";
import { createTranscribeRoutes } from "./routes/transcribe.ts";
import { createDecider } from "./decider/index.ts";
import { liveCallSettings, liveDomesticSettings } from "./live/live-settings.ts";
import { VENDOR_BUNDLES, type VendorBundle } from "./model-catalog/capability-bundles.ts";

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);

function catalog(): VendorBundle[] {
  return [{
    id: "mengbot", name: "MengBot", keyUrl: "", docsUrl: "",
    capabilities: {
      image: { baseUrl: "https://gw.example/v1", model: "image-default", auth: "bearer", tiers: [{ id: "fast", label: "Fast", model: "image-fast", points: 1 }] },
      video: { baseUrl: "https://gw.example/v1", model: "video-one", auth: "bearer", protocol: "openai-video" },
      tts: { baseUrl: "https://gw.example/v1", model: "tts-one", auth: "bearer" },
      asr: { baseUrl: "https://gw.example/v1", model: "asr-one", auth: "bearer" },
      realtime: { baseUrl: "wss://gw.example/v1/realtime", model: "live-one", auth: "bearer" },
      decision: { baseUrl: "https://gw.example/v1", model: "judge-one", auth: "bearer" },
    },
  }, ...VENDOR_BUNDLES];
}

const base = {
  mengbotAccount: { connected: true, token: "mb-test", baseUrl: "https://gw.example/v1" },
  ai: { takeover: true, caps: {} },
  imageGen: { enabled: true, chat: true },
  videoGen: { enabled: true },
  live: { voice: "sol" },
  decider: { enabled: true, jobs: { roomRouting: true } },
  tts: { voice: "alloy" },
} as unknown as AppConfig;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

afterEach(() => {
  setAiCatalogForTesting(VENDOR_BUNDLES, "static");
  vi.unstubAllGlobals();
});

describe("the five real calls use the resolver's model", () => {
  it("pictures", async () => {
    setAiCatalogForTesting(catalog(), "aggregate");
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    const fetcher = (async (input: string | URL, init?: RequestInit) => {
      calls.push({ url: String(input), body: JSON.parse(String(init?.body)) as Record<string, unknown> });
      return json({ data: [{ b64_json: PNG.toString("base64") }] });
    }) as unknown as typeof fetch;
    const result = await createMediaGenerator({ config: () => base, fetch: fetcher }).generate({ kind: "image", prompt: "a cat" });
    expect(result.ok).toBe(true);
    expect(calls[0]!.url).toBe("https://gw.example/v1/images/generations");
    expect(calls[0]!.body.model).toBe("image-fast");
  });

  it("video", async () => {
    setAiCatalogForTesting(catalog(), "aggregate");
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    const fetcher = (async (input: string | URL, init?: RequestInit) => {
      calls.push({ url: String(input), body: init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {} });
      return calls.length === 1 ? json({ id: "task-1" }) : json({ status: "failed" });
    }) as unknown as typeof fetch;
    await createMediaGenerator({ config: () => base, fetch: fetcher }).generate({ kind: "video", prompt: "a clip" });
    expect(calls[0]!.url).toBe("https://gw.example/v1/videos");
    expect(calls[0]!.body.model).toBe("video-one");
  });

  it("speech", async () => {
    setAiCatalogForTesting(catalog(), "aggregate");
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal("fetch", (async (input: string | URL, init?: RequestInit) => {
      calls.push({ url: String(input), body: JSON.parse(String(init?.body)) as Record<string, unknown> });
      return new Response(Buffer.from("ID3audio"), { headers: { "content-type": "audio/mpeg" } });
    }) as unknown as typeof fetch);
    const audio = await tts.speak(base, "hello");
    expect(audio.mime).toBe("audio/mpeg");
    expect(calls[0]!.url).toBe("https://gw.example/v1/audio/speech");
    expect(calls[0]!.body.model).toBe("tts-one");
  });

  it("transcription", async () => {
    setAiCatalogForTesting(catalog(), "aggregate");
    const captured: Array<{ baseUrl: string; key: string; model?: string }> = [];
    const handler = createTranscribeRoutes({
      config: () => base,
      transcribeCompatible: async (_audio, _mime, endpoint) => {
        captured.push(endpoint);
        return { text: "hello", seconds: 1 };
      },
    });
    const sent: { status?: number; body?: unknown } = {};
    await handler({
      req: { headers: {} } as never, res: { setHeader: () => undefined } as never,
      path: "/api/transcribe", method: "POST", url: new URL("http://local/api/transcribe"), auth: {} as never,
      json: (_r: never, status: number, payload: unknown) => { sent.status = status; sent.body = payload; return payload; },
      readBody: async () => ({ audio: Buffer.from("RIFF").toString("base64"), mime: "audio/wav" }),
      readInternalBody: async () => ({}),
    } as never);
    expect(sent.status).toBe(200);
    expect(captured[0]).toMatchObject({ baseUrl: "https://gw.example/v1", key: "mb-test", model: "asr-one" });
  });

  it("judgement", async () => {
    setAiCatalogForTesting(catalog(), "aggregate");
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    const fetcher = (async (input: string | URL, init?: RequestInit) => {
      calls.push({ url: String(input), body: JSON.parse(String(init?.body)) as Record<string, unknown> });
      return json({ choices: [{ message: { content: JSON.stringify({ answers: { answer: { noul: 0.91 } } }) } }] });
    }) as unknown as typeof fetch;
    const decider = createDecider({ config: () => base, fetch: fetcher });
    const result = await decider.yesNo("inboxTriage", { text: "x" }, "Is this important?");
    expect(result.ok).toBe(true);
    expect(calls[0]!.url).toBe("https://gw.example/v1/chat/completions");
    expect(calls[0]!.body.model).toBe("judge-one");
  });

  it("live calls", () => {
    setAiCatalogForTesting(catalog(), "aggregate");
    expect(liveCallSettings(base)).toMatchObject({ provider: "mengbot", key: "mb-test", liveModel: "live-one" });
    expect(liveDomesticSettings(base)).toMatchObject({ provider: "mengbot", model: "live-one" });
  });
});
