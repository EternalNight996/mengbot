import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_MOSS_TTS_MODEL, listVoices, synthesize } from "./moss.ts";

afterEach(() => { vi.unstubAllGlobals(); });

describe("MOSS speech", () => {
  it("reads the console's own voice ids", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: [{ id: "v1", name: "温柔" }] }), {
      status: 200, headers: { "content-type": "application/json" },
    })));
    expect(await listVoices("k")).toEqual([{ id: "v1", label: "温柔" }]);
  });

  it("asks for WAV with the vendor's own field names and the default model", async () => {
    const seen: { url?: string; body?: string } = {};
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      seen.url = String(url);
      seen.body = String(init.body);
      return new Response(new Uint8Array([82, 73, 70, 70]), { status: 200, headers: { "content-type": "audio/wav" } });
    }));
    const audio = await synthesize("你好", "v1", "k");
    expect(seen.url).toBe("https://api.mosi.cn/v1/audio/speech");
    expect(JSON.parse(seen.body!)).toMatchObject({ model: DEFAULT_MOSS_TTS_MODEL, input: "你好", voice: "v1", response_format: "wav" });
    expect(audio).toMatchObject({ mime: "audio/wav" });
    expect(audio.bytes.byteLength).toBe(4);
  });

  it("turns a refusal into words, never the vendor's own body", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { message: "voice_id is invalid: Cherry", trace: "k-secret" } }), {
      status: 400, headers: { "content-type": "application/json" },
    })));
    await expect(synthesize("hi", "Cherry", "k")).rejects.toThrow(/HTTP 400/);
    await expect(synthesize("hi", "Cherry", "k")).rejects.not.toThrow(/k-secret/);
  });
});
