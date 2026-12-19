import { afterEach, describe, expect, it, vi } from "vitest";
import * as chatterbox from "./chatterbox.ts";

/** This provider calls the global fetch, so the stub goes there; every test restores it. */
afterEach(() => {
  vi.unstubAllGlobals();
});

const audio = () => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "content-type": "audio/wav" } });
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

function stub(answer: (url: string) => Response) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return answer(url);
  });
  vi.stubGlobal("fetch", fn);
  return calls;
}

const authOf = (call: { init?: RequestInit }) => (call.init?.headers as Record<string, string> | undefined)?.authorization;

describe("the OpenAI-compatible speech endpoint", () => {
  it("sends the saved key to that address only", async () => {
    const calls = stub(audio);
    await chatterbox.synthesizeChatterbox("hello", "v1", "https://gateway.example.com/v1", "mengbot-tts", "sk-gl-1");
    expect(calls[0]!.url).toBe("https://gateway.example.com/v1/audio/speech");
    expect(authOf(calls[0]!)).toBe("Bearer sk-gl-1");
  });

  it("sends no key when none is saved, so a local server still works", async () => {
    const calls = stub(audio);
    await chatterbox.synthesizeChatterbox("hello", "v1", "https://local.example.com", "chatterbox-turbo");
    expect(calls[0]!.url).toBe("https://local.example.com/v1/audio/speech");
    expect(authOf(calls[0]!)).toBeUndefined();
  });

  it("reads the audio type from the answer and keeps the bytes", async () => {
    stub(audio);
    const spoken = await chatterbox.synthesizeChatterbox("hello", "v1", "https://gateway.example.com/v1");
    expect(spoken.mime).toBe("audio/wav");
    expect(spoken.bytes.length).toBe(3);
  });

  it("lists voices with the same key", async () => {
    const calls = stub(() => json({ data: [{ id: "alloy" }, { id: "verse" }] }));
    const voices = await chatterbox.listChatterboxVoices("https://gateway.example.com/v1", "sk-gl-1");
    expect(voices.map((voice) => voice.id)).toEqual(["alloy", "verse"]);
    expect(authOf(calls[0]!)).toBe("Bearer sk-gl-1");
  });

  it("takes our gateway's own voice labels, and never puts its model list in the voice picker", async () => {
    const calls = stub((url) => url.endsWith("/audio/voices")
      ? json({ voices: [{ id: "female-shaonv", label: "女声·少女" }, { id: "male-qn-badao", label: "男声·霸道" }], models: ["minimax-speech-2.8-hd"] })
      : json({ data: [{ id: "mengbot-deepseek-flash" }, { id: "mengbot-image" }] }));
    const voices = await chatterbox.listChatterboxVoices("https://apikey.mengbot.com.cn/api/v1", "sk-gl-1");
    expect(voices).toEqual([{ id: "female-shaonv", label: "女声·少女" }, { id: "male-qn-badao", label: "男声·霸道" }]);
    // 只问了音色清单：对话/图片模型不该出现在这里。
    expect(calls.map((call) => call.url)).toEqual(["https://apikey.mengbot.com.cn/api/v1/audio/voices"]);
  });

  it("still serves a Chatterbox server that only publishes models", async () => {
    stub((url) => url.endsWith("/audio/voices") ? new Response("nope", { status: 404 }) : json({ data: [{ id: "alex" }, { id: "Emily.wav" }] }));
    const voices = await chatterbox.listChatterboxVoices("http://127.0.0.1:8000");
    expect(voices).toEqual([{ id: "alex", label: "alex" }, { id: "Emily.wav", label: "Emily.wav" }]);
  });

  it("falls back to the built-in voice when the endpoint refuses", async () => {
    stub(() => new Response("nope", { status: 401 }));
    const voices = await chatterbox.listChatterboxVoices("https://gateway.example.com/v1");
    expect(voices).toEqual(chatterbox.FALLBACK_VOICES);
  });
});
