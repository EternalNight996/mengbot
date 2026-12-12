import { describe, expect, it } from "vitest";
import { isDeepSeekVoice, listVoices, transcribe } from "./deepseek.ts";

describe("DeepSeek 语音", () => {
  it("官方两个音色：stella 与 tide；没钥匙不给列表", async () => {
    expect(await listVoices("")).toEqual([]);
    expect((await listVoices("sk-ds")).map((voice) => voice.id)).toEqual(["stella", "tide"]);
    expect(isDeepSeekVoice("tide")).toBe(true);
    expect(isDeepSeekVoice("Kore")).toBe(false);
    expect(isDeepSeekVoice(undefined)).toBe(false);
  });

  it("只收 WAV / Ogg Opus：WebM 在发请求之前就说清楚", async () => {
    const wav = new Uint8Array([82, 73, 70, 70]);
    await expect(transcribe(wav, "audio/webm", "sk-ds")).rejects.toThrow(/WAV 或 Ogg Opus/);
  });
});
