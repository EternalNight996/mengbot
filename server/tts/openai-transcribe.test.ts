import { describe, expect, it, vi } from "vitest";
import { DEFAULT_OPENAI_ASR_MODEL, transcribeOpenAiCompatible, transcriptionUrl } from "./openai-transcribe.ts";

const audio = new Uint8Array([0x52, 0x49, 0x46, 0x46]);
const endpoint = { baseUrl: "https://apikey.mengbot.com.cn/api/v1", key: "sk-gl-x", model: "wand-asr-v1" };

describe("OpenAI 兼容的转写", () => {
  it("拼地址时不会拼成 /v1/v1，也不会重复路径", () => {
    expect(transcriptionUrl("https://apikey.mengbot.com.cn/api/v1")).toBe("https://apikey.mengbot.com.cn/api/v1/audio/transcriptions");
    expect(transcriptionUrl("https://apikey.mengbot.com.cn/api/v1/")).toBe("https://apikey.mengbot.com.cn/api/v1/audio/transcriptions");
    expect(transcriptionUrl("https://apikey.mengbot.com.cn/api/v1/audio/transcriptions")).toBe("https://apikey.mengbot.com.cn/api/v1/audio/transcriptions");
  });

  it("用 multipart 打 /audio/transcriptions，带上钥匙与模型", async () => {
    const send = vi.fn(async () => new Response(JSON.stringify({ text: " 你好 " }), { status: 200, headers: { "content-type": "application/json" } }));
    const result = await transcribeOpenAiCompatible(audio, "audio/wav", endpoint, send as never);
    expect(result).toEqual({ text: "你好" });
    const [url, init] = send.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://apikey.mengbot.com.cn/api/v1/audio/transcriptions");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer sk-gl-x");
    const form = init.body as FormData;
    expect(form.get("model")).toBe("wand-asr-v1");
    expect(form.get("file")).toBeInstanceOf(Blob);
  });

  it("没配模型时用默认的转写模型", async () => {
    const send = vi.fn(async () => new Response(JSON.stringify({ text: "x" }), { status: 200 }));
    await transcribeOpenAiCompatible(audio, "audio/wav", { baseUrl: endpoint.baseUrl, key: endpoint.key }, send as never);
    const form = (send.mock.calls[0] as unknown as [string, RequestInit])[1].body as FormData;
    expect(form.get("model")).toBe(DEFAULT_OPENAI_ASR_MODEL);
  });

  it("额度不足说成充值那句话，并带上结构化原因", async () => {
    const send = vi.fn(async () => new Response(JSON.stringify({ error: "insufficient_balance", needed: { points: 5, unit: "asr" } }), { status: 402 }));
    await expect(transcribeOpenAiCompatible(audio, "audio/wav", endpoint, send as never)).rejects.toThrow(/Not enough dreamcoin/);
    try {
      await transcribeOpenAiCompatible(audio, "audio/wav", endpoint, send as never);
    } catch (error) {
      expect((error as { failure?: { kind: string } }).failure?.kind).toBe("insufficient_balance");
    }
  });

  it("超时与连不上各有各的人话", async () => {
    const timeout = vi.fn(async () => { const error = new Error("aborted"); error.name = "TimeoutError"; throw error; });
    await expect(transcribeOpenAiCompatible(audio, "audio/wav", endpoint, timeout as never)).rejects.toThrow(/超时/);
    const offline = vi.fn(async () => { throw new Error("ECONNREFUSED"); });
    await expect(transcribeOpenAiCompatible(audio, "audio/wav", endpoint, offline as never)).rejects.toThrow(/连不上/);
  });

  it("返回体读不懂时说清楚，不把空文字当成成功", async () => {
    const send = vi.fn(async () => new Response("not json", { status: 200 }));
    await expect(transcribeOpenAiCompatible(audio, "audio/wav", endpoint, send as never)).rejects.toThrow(/读不懂/);
  });
});
