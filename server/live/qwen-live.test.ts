import { describe, expect, it } from "vitest";
import { classifyGatewayRealtime, gatewayRealtimeDriver } from "./gateway-realtime.ts";
import { domesticAddressProblem, domesticAudioFrame, domesticEndpoint, domesticHeaders, domesticModel, domesticOpeningFrame, domesticUrl } from "./live-domestic.ts";
import { qwenLiveAudioAppend, qwenLiveMuteFrame, qwenLiveSessionClose, qwenLiveSessionUpdate, readQwenLiveEvent, QWEN_LIVE_DEFAULT_FRONT_MODEL } from "../../shared/qwen-live-wire.ts";

describe("Qwen-Audio-Live native client wire", () => {
  it("classifies the MengBot qwen-live relay as executable only with path and front wire model", () => {
    expect(gatewayRealtimeDriver("qwen-live", "qwen-live")).toBe("qwen-live");
    const source = { model: "qwen-audio-3.1-live", protocol: "qwen-live", modelRoutes: {
      "qwen-audio-3.1-live": { protocol: "qwen-live", driver: "qwen-live", path: "/api/v1/realtime/qwen-live", wireModel: QWEN_LIVE_DEFAULT_FRONT_MODEL, available: true },
    } };
    expect(classifyGatewayRealtime(source, "qwen-audio-3.1-live")).toEqual({ protocol: "qwen-live", driver: "qwen-live", path: "/api/v1/realtime/qwen-live", wireModel: QWEN_LIVE_DEFAULT_FRONT_MODEL, available: true, executable: true });
    const partial = { ...source, modelRoutes: { "qwen-audio-3.1-live": { protocol: "qwen-live", path: "/api/v1/realtime/qwen-live", available: true } } };
    expect(classifyGatewayRealtime(partial, "qwen-audio-3.1-live").executable).toBe(false);
  });

  it("maps gateway sessions to Bearer gateway key, declared path and front model; never MOSS query or X-Api-Key", () => {
    const config = { provider: "mengbot" as const, key: "sk-gl-test", instructions: "Be brief.", gateway: { protocol: "qwen-live" as const, endpoint: "wss://apikey.mengbot.com.cn/api/v1/realtime/qwen-live", wireModel: QWEN_LIVE_DEFAULT_FRONT_MODEL, name: "MengBot 聚合 · 千问语音" } };
    expect(domesticEndpoint(config)).toBe("wss://apikey.mengbot.com.cn/api/v1/realtime/qwen-live");
    expect(domesticUrl(config)).toBe("wss://apikey.mengbot.com.cn/api/v1/realtime/qwen-live");
    expect(domesticModel(config)).toBe(QWEN_LIVE_DEFAULT_FRONT_MODEL);
    expect(domesticHeaders(config)).toEqual({ authorization: "Bearer sk-gl-test" });
    expect(domesticAddressProblem(config)).toBeNull();
    const opened = JSON.parse(domesticOpeningFrame(config));
    expect(opened.type).toBe("session.update"); expect(opened.event_id).toBeTruthy(); expect(opened.session.model).toBe(QWEN_LIVE_DEFAULT_FRONT_MODEL); expect(opened.session.turn_detection).toEqual({ type: "duplex" }); expect(opened.session.delegation).toEqual({ type: "client" }); expect(opened.session.instructions).toBe("Be brief.");
  });

  it("encodes raw PCM append/mute/close without leaking OpenAI names; audio frame remains valid JSON", () => {
    const pcm = Buffer.from([0, 1, 2, 3, 4, 5]);
    const append = JSON.parse(qwenLiveAudioAppend(pcm)!); expect(append).toEqual({ type: "session.input_audio.append", audio: pcm.toString("base64") });
    expect(qwenLiveAudioAppend(Buffer.alloc(0))).toBeNull(); expect(domesticAudioFrame("qwen-live", pcm)).toBe(JSON.stringify(append));
    expect(JSON.parse(qwenLiveMuteFrame(true)).type).toBe("session.input_audio.mute"); expect(JSON.parse(qwenLiveSessionClose()).type).toBe("session.close");
  });

  it("decodes official audio/transcript/usage/closed events and ignores malformed/binary/unknown", () => {
    const pcm = Buffer.from([1, 0, 2, 0]);
    expect(readQwenLiveEvent(JSON.stringify({ type: "session.output_audio.delta", delta: pcm.toString("base64") }))).toEqual({ kind: "audio", pcm });
    expect(readQwenLiveEvent(JSON.stringify({ type: "session.input_transcript.delta", delta: "你好" }))).toEqual({ kind: "transcript", role: "user", delta: "你好" });
    expect(readQwenLiveEvent(JSON.stringify({ type: "session.output_transcript.delta", delta: "收到" }))).toEqual({ kind: "transcript", role: "assistant", delta: "收到" });
    expect(readQwenLiveEvent(JSON.stringify({ type: "session.usage.updated", usage: { seconds: 7.742 } }))).toEqual({ kind: "usage", seconds: 7.742 });
    expect(readQwenLiveEvent(JSON.stringify({ type: "session.closed", reason: "close_requested", usage: { seconds: 7.742 } }))).toEqual({ kind: "closed", reason: "close_requested", seconds: 7.742 });
    expect(readQwenLiveEvent(JSON.stringify({ type: "session.created", session: { id: "s1", model: QWEN_LIVE_DEFAULT_FRONT_MODEL } }))).toEqual({ kind: "created", session: "s1", model: QWEN_LIVE_DEFAULT_FRONT_MODEL });
    expect(readQwenLiveEvent(JSON.stringify({ type: "error", error: { code: "invalid_event_state", message: "bad state" } }))).toEqual({ kind: "error", code: "invalid_event_state", message: "bad state" });
    expect(readQwenLiveEvent("not-json")).toBeNull(); expect(readQwenLiveEvent(Buffer.from([1, 2]))).toBeNull(); expect(readQwenLiveEvent(JSON.stringify({ type: "session.commentary.appended" }))).toEqual({ kind: "ignored" });
    expect(qwenLiveSessionUpdate({ model: "m", instructions: "x" }, "evt")).toContain('"event_id":"evt"');
  });
});
