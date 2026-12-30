import { describe, expect, it } from "vitest";
import { createLiveLatencyTrace, formatLiveLatencyLine, liveLatencyTag } from "./live-latency";

describe("live latency trace", () => {
  it("records step, anchor and detail timings from an injected clock", () => {
    let clock = 1_000;
    const lines: string[] = [];
    const trace = createLiveLatencyTrace({ tag: "web", now: () => clock, emit: (line) => lines.push(line) });
    const final = trace.mark("asr.user_final", { fields: { chars: 12 } });
    expect(final).toMatchObject({ tag: "web", stage: "asr.user_final", at: 1_000, stepMs: null, previous: null, since: {}, fields: { chars: 12 } });
    clock = 1_250;
    trace.mark("tts.first_audio_received", { since: ["asr.user_final", "call.ready"], fields: { bytes: 1920, sampleRate: 24000 } });
    clock = 1_270;
    const played = trace.mark("tts.first_audio_played", { since: ["tts.first_audio_received"], fields: { queued: true } });
    expect(played.stepMs).toBe(20);
    expect(played.previous).toBe("tts.first_audio_received");
    expect(played.since).toEqual({ "tts.first_audio_received": 20 });
    expect(lines[1]).toBe("[live-latency] tag=web stage=tts.first_audio_received at=1250 stepMs=250 prev=asr.user_final since.asr.user_final=250 bytes=1920 sampleRate=24000");
    expect(lines[2]).toContain("stage=tts.first_audio_played at=1270 stepMs=20 prev=tts.first_audio_received since.tts.first_audio_received=20 queued=1");
  });

  it("reports elapsed time only for stages it has seen", () => {
    let clock = 100;
    const trace = createLiveLatencyTrace({ now: () => clock });
    expect(trace.elapsed("tool.call_received")).toBeUndefined();
    trace.mark("tool.call_received");
    clock = 163;
    expect(trace.elapsed("tool.call_received")).toBe(63);
  });

  it("never lets fields, tags or a throwing sink leak content or break the call", () => {
    const line = formatLiveLatencyLine({
      tag: "bad tag with spaces", stage: "asr.user_final", at: 5, stepMs: null, previous: null, since: {},
      fields: { chars: 3, ok: true, 'bad-field': 1, 'UPPER': 2, stage: 9, text: "spoken words" as unknown as number, ratio: Number.NaN, ms: 12.345 },
    });
    expect(line).toBe("[live-latency] tag=live stage=asr.user_final at=5 chars=3 ok=1 ms=12.35");
    expect(line).not.toContain("spoken");
    expect(liveLatencyTag("bridge:1a2b3c4d")).toBe("bridge:1a2b3c4d");
    expect(liveLatencyTag("x".repeat(200))).toBe("live");
    const trace = createLiveLatencyTrace({ tag: "bridge:abc", emit: () => { throw new Error("sink down"); } });
    expect(() => trace.mark("call.ready")).not.toThrow();
  });
});
