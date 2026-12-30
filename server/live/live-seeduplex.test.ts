import { describe, expect, it } from "vitest";
import { DOMESTIC_LIVE_PROVIDERS, domesticLiveProvider } from "../../shared/live-providers.ts";
import { sanitizeUpstreamDetail, liveRefusalText } from "./live-contract.ts";
import { decodeSeeduplexAudio, readSeeduplexEvent, seeduplexAudioAppend, seeduplexCancel, seeduplexGreetingCommit, seeduplexMuteFrame, seeduplexSessionClose, seeduplexSessionCreate, seeduplexVoice } from "./live-seeduplex.ts";

describe("Seeduplex native wire contract", () => {
  it("pins the published catalog endpoint, model, 16k input and 24k output", () => {
    const p = domesticLiveProvider("volcengine")!;
    expect(DOMESTIC_LIVE_PROVIDERS.filter(x => x.protocol === "seeduplex")).toHaveLength(1);
    expect(p.endpoint).toBe("wss://openspeech.bytedance.com/api/v3/duplex/realtime/dialogue");
    expect(p.model).toBe("1.2.6.1");
    expect([p.inputRate, p.outputRate]).toEqual([16000, 24000]);
    expect(p.unavailable).toBeUndefined();
  });
  it("creates an audio-only session with explicit PCM output, never MOSS UUID voices or unknown fields", () => {
    const frame = seeduplexSessionCreate({ voice: "not-a-seeduplex-voice", instructions: "  你好\n   " }, "evt-test");
    expect(frame).toEqual({ type: "session.create", event_id: "evt-test", session: { model: "1.2.6.1", instructions: "你好", audio: { input: { format: { type: "pcm", rate: 16000 } }, output: { format: { type: "pcm_s16le", rate: 24000 }, voice: "zh_female_xiaohe_jupiter_bigtts", speed: 0, loudness: 0 } } } });
    expect(seeduplexVoice("zh_male_xiaotian_jupiter_bigtts")).toBe("zh_male_xiaotian_jupiter_bigtts");
    expect(JSON.stringify(frame)).not.toMatch(/sample_rate|tools|modalities|video/);
  });
  it("appends base64 PCM only as a compact JSON text frame and drops empty audio", () => {
    const pcm = Buffer.from([1, 0, 255, 127, 0, 128]);
    expect(seeduplexAudioAppend(pcm)).toBe(JSON.stringify({ type: "input_audio_buffer.append", audio: pcm.toString("base64") }));
    expect(seeduplexAudioAppend(Buffer.alloc(0))).toBeNull();
    expect(decodeSeeduplexAudio(pcm.toString("base64"))).toEqual(pcm);
  });
  it("uses separate UUIDs for greeting events and speech, and separate controls for cancel/mute/unmute/close", () => {
    const a = JSON.parse(seeduplexGreetingCommit(" 你好 ")!) as Record<string, string>;
    const b = JSON.parse(seeduplexGreetingCommit("你好")!) as Record<string, string>;
    expect(a).toMatchObject({ type: "speech_text_buffer.commit", text: "你好" });
    expect(a.speech_id).not.toBe(b.speech_id); expect(a.event_id).not.toBe(a.speech_id);
    expect(seeduplexGreetingCommit("   ")).toBeNull();
    expect(JSON.parse(seeduplexCancel("e"))).toEqual({ type: "response.cancel", event_id: "e" });
    expect(JSON.parse(seeduplexMuteFrame(true, "e"))).toEqual({ type: "input_audio_mute.commit", event_id: "e" });
    expect(JSON.parse(seeduplexMuteFrame(false, "e"))).toEqual({ type: "input_audio_unmute.commit", event_id: "e" });
    expect(JSON.parse(seeduplexSessionClose("e"))).toEqual({ type: "session.close", event_id: "e" });
  });
  it("requires session.created for readiness and ignores updated or binary-like noise", () => {
    expect(readSeeduplexEvent(JSON.stringify({ type: "session.created", session: { id: "s1" } }))).toEqual({ kind: "ready", session: "s1" });
    expect(readSeeduplexEvent(JSON.stringify({ type: "session.updated" }))).toEqual({ kind: "ignored", type: "session.updated" });
    expect(readSeeduplexEvent(JSON.stringify({ type: "response.audio.delta", delta: "AAAA" }))).toEqual({ kind: "ignored", type: "response.audio.delta" });
    expect(readSeeduplexEvent(Buffer.from([1, 2, 3]))).toBeNull();
    expect(readSeeduplexEvent("not-json")).toBeNull();
  });
  it("maps audio, captions, interruption, close and errors without trusting malformed payloads", () => {
    const pcm = Buffer.from([5, 0, 6, 0]);
    expect(readSeeduplexEvent(JSON.stringify({ type: "response.output_audio.delta", delta: pcm.toString("base64"), response_id: "r1" }))).toEqual({ kind: "audio", pcm, responseId: "r1" });
    expect(readSeeduplexEvent(JSON.stringify({ type: "response.output_audio.delta", delta: "%%%%" }))).toMatchObject({ kind: "ignored" });
    expect(decodeSeeduplexAudio("AQ==")).toBeNull(); // odd byte length is not mono PCM16
    expect(readSeeduplexEvent(JSON.stringify({ type: "conversation.item.input_audio_transcription.delta", delta: "你" }))).toMatchObject({ role: "user", text: "你", final: false });
    expect(readSeeduplexEvent(JSON.stringify({ type: "conversation.item.input_audio_transcription.completed", transcript: "你好" }))).toMatchObject({ role: "user", text: "你好", final: true });
    expect(readSeeduplexEvent(JSON.stringify({ type: "response.output_text.delta", delta: "在", response_id: "r2" }))).toMatchObject({ role: "assistant", text: "在", final: false, responseId: "r2" });
    expect(readSeeduplexEvent(JSON.stringify({ type: "response.output_text.done", text: "在的", response_id: "r2" }))).toMatchObject({ role: "assistant", text: "在的", final: true, responseId: "r2" });
    expect(readSeeduplexEvent(JSON.stringify({ type: "response.output_audio.started", response_id: "r2" }))).toEqual({ kind: "response-start", responseId: "r2" });
    expect(readSeeduplexEvent(JSON.stringify({ type: "response.canceled" }))).toEqual({ kind: "interrupted" });
    expect(readSeeduplexEvent(JSON.stringify({ type: "session.closed" }))).toEqual({ kind: "closed" });
    const err = readSeeduplexEvent(JSON.stringify({ type: "error", event_id: "secret-event", error: { code: 55000001, message: "bad\n thing", phase: "dialog" }, payload: "secret-audio" }));
    expect(err).toEqual({ kind: "error", code: "55000001", message: "bad thing", phase: "dialog" });
  });
});

describe("live upstream refusal diagnostics", () => {
  it("redacts credentials and strips control characters before surfacing a bounded detail", () => {
    const detail = sanitizeUpstreamDetail("Authorization: Bearer abc.def\nX-Api-Key: super-secret-value token=abcdefghi token:foobar123\u0000 " + "x".repeat(500));
    expect(detail).toBeDefined();
    expect(detail).not.toMatch(/abc\.def|super-secret-value|abcdefghi|foobar123/);
    expect([...detail!].every((character) => character.charCodeAt(0) > 0x1f)).toBe(true);
    expect(detail!.length).toBeLessThanOrEqual(300);
  });
  it("explains a 401 as a speech credential/permission problem without inventing a successful call", () => {
    const text = liveRefusalText(401, undefined, { provider: "火山引擎 豆包 Seeduplex", detail: "Unauthorized" });
    expect(text).toContain("API Key");
    expect(text).toContain("Unauthorized");
    expect(liveRefusalText(429, 2, { provider: "火山引擎 豆包 Seeduplex" })).toMatch(/2 秒|并发|限流|额度/);
    expect(liveRefusalText(503, undefined, { provider: "火山引擎 豆包 Seeduplex" })).toMatch(/暂时|不可用|稍后/);
  });
});
