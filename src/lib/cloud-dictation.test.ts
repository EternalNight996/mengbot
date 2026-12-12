import { describe, expect, it, vi } from "vitest";

const api = vi.fn();
vi.mock("@/state/store", () => ({ api: (...args: unknown[]) => api(...args) }));

describe("云端听写", () => {
  it("有 MOSS 密钥时才在输入框显示麦克风", async () => {
    const { cloudDictationAvailable } = await import("./cloud-dictation");
    expect(cloudDictationAvailable(null)).toBe(false);
    expect(cloudDictationAvailable({ savedKeys: {} } as never)).toBe(false);
    expect(cloudDictationAvailable({ savedKeys: { mossTtsKey: { configured: true } } } as never)).toBe(true);
    expect(cloudDictationAvailable({ tts: { provider: "moss", configured: true } } as never)).toBe(true);
    // 新服务端直说走哪条路：DeepSeek 钥匙在就显示，不在就不显示。
    expect(cloudDictationAvailable({ transcribe: { provider: "deepseek", configured: true } } as never)).toBe(true);
    expect(cloudDictationAvailable({ transcribe: { provider: "deepseek", configured: false } } as never)).toBe(false);
  });

  it("把录音的 base64 交给 /api/transcribe，返回文字", async () => {
    api.mockResolvedValue({ text: "  你好，帮我看下订阅  " });
    const { transcribeAudio } = await import("./cloud-dictation");
    const blob = new Blob([new Uint8Array([82, 73, 70, 70])], { type: "audio/wav" });
    expect(await transcribeAudio(blob)).toBe("你好，帮我看下订阅");
    const [path, options] = api.mock.calls[0] as [string, { method: string; body: string }];
    expect(path).toBe("/api/transcribe");
    const body = JSON.parse(options.body) as { audio: string; mime: string };
    expect(body.mime).toBe("audio/wav");
    // data URI 的前缀不要，只送纯 base64。
    expect(body.audio.startsWith("data:")).toBe(false);
  });

  it("没有 MediaRecorder 的机器直接拒绝，而不是静默失败", async () => {
    const { startCloudRecording } = await import("./cloud-dictation");
    await expect(startCloudRecording()).rejects.toThrow("recording-unsupported");
  });

  it("gives a 402 the top-up link it came with, and nothing for other failures", async () => {
    const { dictationTopUpUrl } = await import("./cloud-dictation");
    expect(dictationTopUpUrl({ body: { failure: "insufficient_balance", topup_url: "https://pay.mengbot.com.cn/account" } }))
      .toBe("https://pay.mengbot.com.cn/account");
    // 服务端没带链接时用常量，不从错误文本里猜 URL。
    expect(dictationTopUpUrl({ body: { failure: "insufficient_balance" } })).toBe("https://pay.mengbot.com.cn/account");
    expect(dictationTopUpUrl({ body: { failure: "capability_unavailable" } })).toBeNull();
    expect(dictationTopUpUrl(new Error("nope"))).toBeNull();
    expect(dictationTopUpUrl(null)).toBeNull();
  });
});
