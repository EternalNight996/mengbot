import { describe, expect, it, vi } from "vitest";
import { PASS } from "./table.ts";
import { createTranscribeRoutes } from "./transcribe.ts";

const cfgWith = (mossKey?: string) => ({ tts: mossKey ? { mossKey } : {} }) as never;

function call(body: unknown, deps: Partial<Parameters<typeof createTranscribeRoutes>[0]> = {}) {
  const handler = createTranscribeRoutes({ config: () => cfgWith("sk-moss"), ...deps });
  const sent: { status?: number; body?: unknown } = {};
  return Promise.resolve(handler({
    req: { headers: {} } as never, res: { setHeader: () => undefined } as never,
    path: "/api/transcribe", method: "POST", url: new URL("http://local/api/transcribe"), auth: {} as never,
    json: (_r: never, status: number, payload: unknown) => { sent.status = status; sent.body = payload; return payload; },
    readBody: async () => body, readInternalBody: async () => ({}),
  } as never)).then((result) => ({ result, sent }));
}

describe("语音转文字", () => {
  it("把 base64 录音交给 MOSS 并回文字", async () => {
    const transcribe = vi.fn(async () => ({ text: "你好，帮我看看订阅", seconds: 3.6 }));
    const { sent } = await call({ audio: Buffer.from("RIFFwav").toString("base64"), mime: "audio/wav" }, { transcribe });
    expect(transcribe).toHaveBeenCalled();
    expect(sent.body).toEqual({ text: "你好，帮我看看订阅", seconds: 3.6 });
  });

  it("没有密钥时直说，不去猜别的厂商", async () => {
    const handler = createTranscribeRoutes({ config: () => cfgWith(), transcribe: vi.fn() });
    const sent: { status?: number; body?: unknown } = {};
    await handler({
      req: { headers: {} } as never, res: { setHeader: () => undefined } as never,
      path: "/api/transcribe", method: "POST", url: new URL("http://local/api/transcribe"), auth: {} as never,
      json: (_r: never, status: number, payload: unknown) => { sent.status = status; sent.body = payload; return payload; },
      readBody: async () => ({ audio: "AA" }), readInternalBody: async () => ({}),
    } as never);
    expect(sent.status).toBe(409);
  });

  it("空音频与过大音频都被挡在调用之前", async () => {
    const transcribe = vi.fn();
    expect((await call({ audio: "" }, { transcribe })).sent.status).toBe(400);
    expect((await call({ audio: Buffer.alloc(30 * 1024 * 1024).toString("base64") }, { transcribe })).sent.status).toBe(413);
    expect(transcribe).not.toHaveBeenCalled();
  });

  it("厂商失败时说人话", async () => {
    const { sent } = await call({ audio: "AA" }, { transcribe: vi.fn(async () => { throw new Error("MOSS voice failed (HTTP 500). Try again later."); }) });
    expect(sent.status).toBe(502);
    expect(String((sent.body as { error: string }).error)).toContain("HTTP 500");
  });

  it("别的路径原样放行", async () => {
    const handler = createTranscribeRoutes({ config: () => cfgWith("k") });
    const result = await handler({
      req: { headers: {} } as never, res: { setHeader: () => undefined } as never,
      path: "/api/config", method: "GET", url: new URL("http://local/api/config"), auth: {} as never,
      json: (_r: never, _s: number, p: unknown) => p, readBody: async () => ({}), readInternalBody: async () => ({}),
    } as never);
    expect(result).toBe(PASS);
  });
});

describe("语音转写：我们自己的聚合网关", () => {
  const gatewayCfg = {
    tts: {},
    transcribe: { provider: "openai-compatible", baseUrl: "https://apikey.mengbot.com.cn/api/v1", model: "wand-asr-v1", key: "sk-gl-x" },
  } as never;

  const callOn = (cfg: never, deps: Partial<Parameters<typeof createTranscribeRoutes>[0]> = {}, body: unknown = { audio: Buffer.from("RIFFwav").toString("base64"), mime: "audio/wav" }) => {
    const handler = createTranscribeRoutes({ config: () => cfg, ...deps });
    const sent: { status?: number; body?: unknown } = {};
    return Promise.resolve(handler({
      req: { headers: {} } as never, res: { setHeader: () => undefined } as never,
      path: "/api/transcribe", method: "POST", url: new URL("http://local/api/transcribe"), auth: {} as never,
      json: (_r: never, status: number, payload: unknown) => { sent.status = status; sent.body = payload; return payload; },
      readBody: async () => body, readInternalBody: async () => ({}),
    } as never)).then(() => sent);
  };

  it("配置了地址与钥匙时，走 OpenAI 兼容那条路，并带上配置里的模型", async () => {
    const transcribeCompatible = vi.fn(async () => ({ text: "你好", seconds: 2 }));
    const sent = await callOn(gatewayCfg, { transcribeCompatible });
    expect(transcribeCompatible).toHaveBeenCalledTimes(1);
    const [, , endpoint] = transcribeCompatible.mock.calls[0] as unknown as [Uint8Array, string, { baseUrl: string; key: string; model?: string }];
    expect(endpoint).toMatchObject({ baseUrl: "https://apikey.mengbot.com.cn/api/v1", key: "sk-gl-x", model: "wand-asr-v1" });
    expect(sent.body).toEqual({ text: "你好", seconds: 2 });
  });

  it("provider 明说 moss 时不会被网关的地址抢走", async () => {
    const transcribeCompatible = vi.fn();
    const transcribe = vi.fn(async () => ({ text: "moss 转的" }));
    const cfg = { tts: { mossKey: "sk-moss" }, transcribe: { provider: "moss", baseUrl: "https://apikey.mengbot.com.cn/api/v1", key: "sk-gl-x" } } as never;
    const sent = await callOn(cfg, { transcribeCompatible, transcribe });
    expect(transcribeCompatible).not.toHaveBeenCalled();
    expect(sent.body).toEqual({ text: "moss 转的" });
  });

  it("只填了地址没有钥匙时直说，并指向设置页的模型与能力", async () => {
    const cfg = { tts: {}, transcribe: { provider: "openai-compatible", baseUrl: "https://apikey.mengbot.com.cn/api/v1" } } as never;
    const sent = await callOn(cfg, { transcribeCompatible: vi.fn() });
    expect(sent.status).toBe(409);
    expect(String((sent.body as { error: string }).error)).toContain("模型与能力");
  });
});

describe("语音转写：DeepSeek", () => {
  const cfg = { deepseek: { key: "sk-ds" }, tts: {}, transcribe: { provider: "deepseek" } } as never;

  const callOn = (body: unknown, deps: Partial<Parameters<typeof createTranscribeRoutes>[0]> = {}) => {
    const handler = createTranscribeRoutes({ config: () => cfg, ...deps });
    const sent: { status?: number; body?: unknown } = {};
    return Promise.resolve(handler({
      req: { headers: {} } as never, res: { setHeader: () => undefined } as never,
      path: "/api/transcribe", method: "POST", url: new URL("http://local/api/transcribe"), auth: {} as never,
      json: (_r: never, status: number, payload: unknown) => { sent.status = status; sent.body = payload; return payload; },
      readBody: async () => body, readInternalBody: async () => ({}),
    } as never)).then(() => sent);
  };

  it("把录音交给 DeepSeek ASR，并把账记在 deepseek-asr 上", async () => {
    const transcribeDeepSeek = vi.fn(async () => ({ text: "你好", seconds: 3.2 }));
    const book = vi.fn();
    const sent = await callOn({ audio: Buffer.from("RIFFwav").toString("base64"), mime: "audio/wav", botId: "b", threadId: "t" }, { transcribeDeepSeek, book });
    expect(transcribeDeepSeek).toHaveBeenCalledWith(expect.any(Uint8Array), "audio/wav", "sk-ds");
    expect(book).toHaveBeenCalledWith({ seconds: 3.2, model: "deepseek-asr", botId: "b", threadId: "t" });
    expect(sent.body).toEqual({ text: "你好", seconds: 3.2 });
  });

  it("没填 DeepSeek 钥匙时 409，并指向模型与提供方", async () => {
    const handler = createTranscribeRoutes({ config: () => ({ tts: {}, transcribe: { provider: "deepseek" } } as never), transcribeDeepSeek: vi.fn() });
    const sent: { status?: number; body?: unknown } = {};
    await handler({
      req: { headers: {} } as never, res: { setHeader: () => undefined } as never,
      path: "/api/transcribe", method: "POST", url: new URL("http://local/api/transcribe"), auth: {} as never,
      json: (_r: never, status: number, payload: unknown) => { sent.status = status; sent.body = payload; return payload; },
      readBody: async () => ({ audio: "AA" }), readInternalBody: async () => ({}),
    } as never);
    expect(sent.status).toBe(409);
    expect(String((sent.body as { error: string }).error)).toContain("模型与提供方");
  });
});
