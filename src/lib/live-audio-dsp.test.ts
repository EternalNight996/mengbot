import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_NOISE_SUPPRESSION_LEVEL,
  DEFAULT_PLAYBACK_SETTINGS,
  MAX_PENDING_UPLINK_FRAMES,
  NOISE_SUPPRESSION_LEVELS,
  NearFieldVoiceGate,
  Pcm16FramePacketizer,
  StreamingLinearResampler,
  UPLINK_FRAME_MS,
  UplinkFramePacer,
  applyUplinkGain,
  clampMicGain,
  clampMicGainPercent,
  clampPlaybackVolume,
  clampPlaybackVolumePercent,
  createPlaybackLevelChain,
  dbToLinearGain,
  liveCaptureAudioConstraints,
  liveCaptureConstraints,
  micGainToLinear,
  micGainToPercent,
  nearFieldGateProfile,
  normalizeNoiseSuppressionLevel,
  playbackVolumeToLinear,
  playbackVolumeToPercent,
  resolvePlaybackSettings,
  uplinkFrameBytes,
  uplinkFrameSamples,
  type PcmFrame,
} from "./live-audio-dsp";

function concatenate(chunks: Float32Array[]): number[] {
  const result: number[] = [];
  for (const chunk of chunks) result.push(...chunk);
  return result;
}

describe("streaming capture resampling", () => {
  it("converts an actual 48 kHz microphone to the declared 16 kHz rate, keeping phase across uneven blocks", () => {
    const input = Float32Array.from({ length: 48_001 }, (_, index) => Math.sin(index * 0.013) * 0.8);
    const resampler = new StreamingLinearResampler(48_000, 16_000);
    const oneShot = resampler.process(input);
    expect(oneShot.length).toBe(16_001);
    for (let k = 0; k < oneShot.length; k++) expect(oneShot[k]).toBe(input[3 * k]);

    const chunked = new StreamingLinearResampler(48_000, 16_000);
    const sizes = [1, 7, 333, 1000, 1024, 17, 4096, 512];
    const output: Float32Array[] = [];
    let offset = 0;
    let sizeIndex = 0;
    while (offset < input.length) {
      const size = sizes[sizeIndex++ % sizes.length]!;
      output.push(chunked.process(input.subarray(offset, offset + size)));
      offset += size;
    }
    expect(concatenate(output)).toEqual(Array.from(oneShot));
  });

  it("interpolates fractional ratios without drifting from the absolute sample position", () => {
    const inputRate = 44_100;
    const outputRate = 16_000;
    const input = Float32Array.from({ length: 44_100 }, (_, index) => Math.sin(index * 0.071) * 0.7);
    const reference: number[] = [];
    for (let k = 0; ; k++) {
      const position = (k * inputRate) / outputRate;
      const left = Math.floor(position);
      const fraction = position - left;
      const right = fraction === 0 ? left : left + 1;
      if (right >= input.length) break;
      reference.push(fraction === 0 ? input[left]! : input[left]! + (input[right]! - input[left]!) * fraction);
    }
    expect(reference.length).toBe(16_000);
    const resampler = new StreamingLinearResampler(inputRate, outputRate);
    const oneShot = Array.from(resampler.process(input));
    expect(oneShot.length).toBe(reference.length);
    for (let index = 0; index < reference.length; index++) expect(oneShot[index]).toBeCloseTo(reference[index]!, 6);

    const chunked = new StreamingLinearResampler(inputRate, outputRate);
    const sizes = [1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610, 987, 1024];
    const output: Float32Array[] = [];
    let offset = 0;
    let sizeIndex = 0;
    while (offset < input.length) {
      const size = sizes[sizeIndex++ % sizes.length]!;
      output.push(chunked.process(input.subarray(offset, offset + size)));
      offset += size;
    }
    const pieces = concatenate(output);
    expect(pieces.length).toBe(reference.length);
    for (let index = 0; index < reference.length; index++) {
      expect(pieces[index]).toBeCloseTo(reference[index]!, 6);
      expect(pieces[index]).toBe(oneShot[index]);
    }
  });

  it("carries the previous sample into an upsample across single-sample blocks", () => {
    const resampler = new StreamingLinearResampler(8_000, 16_000);
    const output: number[] = [];
    for (const sample of [0, 1, 2, 3]) output.push(...resampler.process(Float32Array.of(sample)));
    expect(output).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3]);
  });

  it("ignores empty blocks, resets without old history, and passes equal rates through unchanged", () => {
    const resampler = new StreamingLinearResampler(8_000, 16_000);
    expect(Array.from(resampler.process(Float32Array.of(0, 1)))).toEqual([0, 0.5, 1]);
    expect(Array.from(resampler.process(new Float32Array(0)))).toEqual([]);
    expect(Array.from(resampler.process(Float32Array.of(2, 3)))).toEqual([1.5, 2, 2.5, 3]);
    resampler.reset();
    expect(Array.from(resampler.process(Float32Array.of(2, 3)))).toEqual([2, 2.5, 3]);

    const equal = new StreamingLinearResampler(16_000, 16_000);
    const first = Float32Array.of(-1, -0.25, 0.125, 1);
    const second = Float32Array.of(0.5, 0.75);
    expect(Array.from(equal.process(first))).toEqual(Array.from(first));
    expect(Array.from(equal.process(second))).toEqual(Array.from(second));
  });

  it("rejects rates that are not positive integers", () => {
    for (const bad of [0, -16_000, 16_000.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => new StreamingLinearResampler(bad, 16_000)).toThrow(RangeError);
      expect(() => new StreamingLinearResampler(48_000, bad)).toThrow(RangeError);
    }
  });
});

describe("fixed-size PCM16 uplink framing", () => {
  it("makes 640-byte frames at 16 kHz and 960-byte frames at 24 kHz", () => {
    expect(UPLINK_FRAME_MS).toBe(20);
    expect(uplinkFrameSamples(16_000)).toBe(320);
    expect(uplinkFrameBytes(16_000)).toBe(640);
    expect(uplinkFrameSamples(24_000)).toBe(480);
    expect(uplinkFrameBytes(24_000)).toBe(960);
    for (const bad of [0, -1, 16_000.5, Number.NaN]) expect(() => uplinkFrameBytes(bad)).toThrow(RangeError);
    expect(() => uplinkFrameSamples(16_000, 0)).toThrow(RangeError);
  });

  it("writes signed samples in little-endian order without depending on the machine", () => {
    const packetizer = new Pcm16FramePacketizer(8);
    const frames = packetizer.push(Int16Array.from([0x1234, -0x8000, 0x7fff, -1]));
    expect(frames.length).toBe(1);
    expect(Array.from(frames[0]!)).toEqual([0x34, 0x12, 0x00, 0x80, 0xff, 0x7f, 0xff, 0xff]);
  });

  it("accumulates uneven pushes into independent complete frames", () => {
    const packetizer = new Pcm16FramePacketizer(6);
    expect(packetizer.push(Int16Array.from([0x0102, 0x0304]))).toEqual([]);
    expect(packetizer.pendingBytes).toBe(4);
    const first = packetizer.push(Int16Array.from([0x0506, 0x0708, 0x090a, 0x0b0c]));
    expect(first.map(frame => Array.from(frame))).toEqual([
      [0x02, 0x01, 0x04, 0x03, 0x06, 0x05],
      [0x08, 0x07, 0x0a, 0x09, 0x0c, 0x0b],
    ]);
    expect(packetizer.pendingBytes).toBe(0);
    for (const frame of first) expect(frame.byteLength).toBe(6);
  });

  it("emits a partial final frame once with zero padding, and reset discards it", () => {
    const packetizer = new Pcm16FramePacketizer(8);
    packetizer.push(Int16Array.from([0x0102, 0x0304, 0x0506]));
    expect(Array.from(packetizer.flush()!)).toEqual([0x02, 0x01, 0x04, 0x03, 0x06, 0x05, 0, 0]);
    expect(packetizer.flush()).toBeNull();
    expect(packetizer.pendingBytes).toBe(0);
    const next = packetizer.push(Int16Array.from([7, 8, 9, 10]));
    expect(next.map(frame => Array.from(frame))).toEqual([[7, 0, 8, 0, 9, 0, 10, 0]]);

    packetizer.push(Int16Array.from([-1, -1, -1]));
    packetizer.reset();
    expect(packetizer.pendingBytes).toBe(0);
    expect(packetizer.flush()).toBeNull();
    const fresh = packetizer.push(Int16Array.from([1, 2, 3, 4]));
    expect(Array.from(fresh[0]!)).toEqual([1, 0, 2, 0, 3, 0, 4, 0]);
  });

  it("splits 640 samples into two full 640-byte frames, and rejects malformed frame sizes", () => {
    const packetizer = new Pcm16FramePacketizer(640);
    const frames = packetizer.push(new Int16Array(640).fill(0x1234));
    expect(frames.length).toBe(2);
    expect(frames.every(frame => frame.byteLength === 640)).toBe(true);
    expect(packetizer.pendingBytes).toBe(0);
    for (const bad of [0, -2, 1, 3, 2.5, Number.NaN]) expect(() => new Pcm16FramePacketizer(bad)).toThrow(RangeError);
  });
});

describe("paced uplink delivery", () => {
  const frame = (value: number): PcmFrame => Uint8Array.of(value);

  afterEach(() => { vi.useRealTimers(); });

  it("sends at most one queued frame per 20 ms interval, in FIFO order", () => {
    vi.useFakeTimers();
    const sent: number[] = [];
    expect(MAX_PENDING_UPLINK_FRAMES).toBe(5);
    const pacer = new UplinkFramePacer({ maxPendingFrames: 13, send: (bytes) => { sent.push(bytes[0]!); return true; } });
    try {
      expect(pacer.intervalMs).toBe(20);
      expect(pacer.maxPendingFrames).toBe(13);
      pacer.start();
      pacer.enqueue(Array.from({ length: 13 }, (_, index) => frame(index)));
      expect(sent).toEqual([]);
      vi.advanceTimersByTime(19);
      expect(sent).toEqual([]);
      vi.advanceTimersByTime(1);
      expect(sent).toEqual([0]);
      vi.advanceTimersByTime(19);
      expect(sent).toEqual([0]);
      vi.advanceTimersByTime(221);
      expect(sent).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
      expect(pacer.pendingFrames).toBe(0);
      expect(pacer.sentFrames).toBe(13);
      vi.advanceTimersByTime(200);
      expect(sent.length).toBe(13);
    } finally { pacer.stop(); }
    expect(vi.getTimerCount()).toBe(0);
  });

  it("bounds the queue by dropping its oldest frames", () => {
    vi.useFakeTimers();
    const sent: number[] = [];
    const pacer = new UplinkFramePacer({ maxPendingFrames: 3, send: (bytes) => { sent.push(bytes[0]!); } });
    try {
      pacer.start();
      pacer.enqueue([0, 1, 2, 3, 4, 5].map(frame));
      expect(pacer.pendingFrames).toBe(3);
      vi.advanceTimersByTime(60);
      expect(sent).toEqual([3, 4, 5]);
      vi.advanceTimersByTime(100);
      expect(sent).toEqual([3, 4, 5]);
    } finally { pacer.stop(); }
    expect(vi.getTimerCount()).toBe(0);
  });

  it("pause clears the timer and stale audio; resume only sends newly captured frames", () => {
    vi.useFakeTimers();
    const sent: number[] = [];
    const pacer = new UplinkFramePacer({ send: (bytes) => { sent.push(bytes[0]!); } });
    try {
      pacer.start();
      pacer.enqueue([0, 1, 2, 3, 4].map(frame));
      pacer.pause();
      pacer.pause();
      expect(pacer.pendingFrames).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
      pacer.enqueue([6, 7].map(frame));
      vi.advanceTimersByTime(100);
      expect(sent).toEqual([]);
      pacer.resume();
      expect(pacer.pendingFrames).toBe(0);
      expect(vi.getTimerCount()).toBe(1);
      pacer.enqueue([8].map(frame));
      vi.advanceTimersByTime(19);
      expect(sent).toEqual([]);
      vi.advanceTimersByTime(1);
      expect(sent).toEqual([8]);
      vi.advanceTimersByTime(100);
      expect(sent).toEqual([8]);
      pacer.resume(); // already running: must not create a second interval
      pacer.enqueue([9].map(frame));
      vi.advanceTimersByTime(20);
      expect(sent).toEqual([8, 9]);
    } finally { pacer.stop(); }
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stop is final, cancels the interval and ignores later enqueue or resume", () => {
    vi.useFakeTimers();
    const sent: number[] = [];
    const pacer = new UplinkFramePacer({ send: (bytes) => { sent.push(bytes[0]!); } });
    pacer.start();
    pacer.enqueue([1, 2].map(frame));
    pacer.stop();
    pacer.stop();
    pacer.resume();
    pacer.enqueue([3].map(frame));
    vi.advanceTimersByTime(200);
    expect(sent).toEqual([]);
    expect(pacer.pendingFrames).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not count rejected frames and keeps ticking after a transport error", () => {
    vi.useFakeTimers();
    const attempts: number[] = [];
    const pacer = new UplinkFramePacer({
      send: (bytes) => {
        const value = bytes[0]!;
        attempts.push(value);
        if (value === 1) return false;
        if (value === 2) throw new Error("socket closing");
        return true;
      },
    });
    try {
      pacer.start();
      pacer.enqueue([1, 2, 3].map(frame));
      expect(() => vi.advanceTimersByTime(60)).not.toThrow();
      expect(attempts).toEqual([1, 2, 3]);
      expect(pacer.sentFrames).toBe(1);
    } finally { pacer.stop(); }
    expect(vi.getTimerCount()).toBe(0);
  });

  it("rejects malformed pacing options and supports injected timers", () => {
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => new UplinkFramePacer({ send() {}, intervalMs: bad })).toThrow(RangeError);
    for (const bad of [0, -1, 1.5, Number.NaN]) expect(() => new UplinkFramePacer({ send() {}, maxPendingFrames: bad })).toThrow(RangeError);
    let callback: (() => void) | null = null;
    const clearInterval = vi.fn();
    const pacer = new UplinkFramePacer({
      send() {},
      timers: { setInterval(next) { callback = next; return "timer-handle"; }, clearInterval },
    });
    pacer.start();
    expect(callback).not.toBeNull();
    pacer.stop();
    expect(clearInterval).toHaveBeenCalledWith("timer-handle");
    expect(clearInterval).toHaveBeenCalledTimes(1);
  });
});

describe("downlink loudness settings", () => {
  it("starts with a fixed +8 dB leveling gain into a -8 dBFS, 20:1 soft-knee limiter", () => {
    expect(DEFAULT_PLAYBACK_SETTINGS).toEqual({
      enabled: true,
      volume: 1,
      gainDb: 8,
      thresholdDb: -8,
      kneeDb: 6,
      ratio: 20,
      attackSeconds: 0.003,
      releaseSeconds: 0.15,
    });
    expect(Object.isFrozen(DEFAULT_PLAYBACK_SETTINGS)).toBe(true);
    expect(resolvePlaybackSettings()).toEqual(DEFAULT_PLAYBACK_SETTINGS);
    expect(dbToLinearGain(8)).toBeCloseTo(2.5118864315, 8);
    expect(dbToLinearGain(0)).toBe(1);
    expect(dbToLinearGain(-6)).toBeCloseTo(0.501187, 5);
    // Static full-scale estimate, before attack overshoot: 0 dBFS + 8 dB boost, 16 dB over threshold at 20:1.
    const predictedOutputDb = DEFAULT_PLAYBACK_SETTINGS.thresholdDb + (DEFAULT_PLAYBACK_SETTINGS.gainDb - DEFAULT_PLAYBACK_SETTINGS.thresholdDb) / DEFAULT_PLAYBACK_SETTINGS.ratio;
    expect(predictedOutputDb).toBeCloseTo(-7.2, 8);
  });

  it("applies overrides, clamps unsafe values, and falls back on non-finite values", () => {
    expect(resolvePlaybackSettings({ enabled: false, gainDb: 12, thresholdDb: -12, kneeDb: 3, ratio: 4, attackSeconds: 0.01, releaseSeconds: 0.25 })).toEqual({
      enabled: false,
      volume: 1,
      gainDb: 12,
      thresholdDb: -12,
      kneeDb: 3,
      ratio: 4,
      attackSeconds: 0.01,
      releaseSeconds: 0.25,
    });
    expect(resolvePlaybackSettings({ gainDb: 999, thresholdDb: 5, kneeDb: 99, ratio: 99, attackSeconds: 9, releaseSeconds: 9 })).toEqual({
      enabled: true, volume: 1, gainDb: 24, thresholdDb: 0, kneeDb: 40, ratio: 20, attackSeconds: 1, releaseSeconds: 1,
    });
    expect(resolvePlaybackSettings({ gainDb: -999, thresholdDb: -999, kneeDb: -1, ratio: -1, attackSeconds: -1, releaseSeconds: -1 })).toEqual({
      enabled: true, volume: 1, gainDb: -24, thresholdDb: -100, kneeDb: 0, ratio: 1, attackSeconds: 0, releaseSeconds: 0,
    });
    expect(resolvePlaybackSettings({ gainDb: Number.NaN, thresholdDb: Number.POSITIVE_INFINITY, kneeDb: Number.NaN, ratio: Number.NEGATIVE_INFINITY, attackSeconds: Number.NaN, releaseSeconds: Number.NaN })).toEqual(DEFAULT_PLAYBACK_SETTINGS);
  });
});

describe("shared playback level chain", () => {
  function fakeLevelContext(options: { failGain?: boolean; failCompressor?: boolean; failLimiterConnect?: boolean } = {}) {
    const events: string[] = [];
    const destination = { name: "destination" };
    const gain: Record<string, any> = { gain: { value: 0 } };
    const limiter: Record<string, any> = {
      threshold: { value: 0 }, knee: { value: 0 }, ratio: { value: 0 }, attack: { value: 0 }, release: { value: 0 },
    };
    gain.connect = vi.fn((to: unknown) => { events.push("connect:gain"); gain.to = to; });
    gain.disconnect = vi.fn(() => { events.push("disconnect:gain"); });
    limiter.connect = vi.fn((to: unknown) => {
      events.push("connect:limiter");
      if (options.failLimiterConnect) throw new Error("limiter wiring failed");
      limiter.to = to;
    });
    limiter.disconnect = vi.fn(() => { events.push("disconnect:limiter"); });
    const context: Record<string, any> = {
      destination,
      createGain: vi.fn(() => {
        events.push("create:gain");
        if (options.failGain) throw new Error("gain failed");
        return gain;
      }),
      createDynamicsCompressor: vi.fn(() => {
        events.push("create:limiter");
        if (options.failCompressor) throw new Error("limiter failed");
        return limiter;
      }),
    };
    return { context: context as unknown as AudioContext, gain, limiter, destination, events };
  }

  it("wires gain → limiter → destination with the same defaults as the live call and disposes idempotently", () => {
    const { context, gain, limiter, destination, events } = fakeLevelContext();
    const chain = createPlaybackLevelChain(context);
    expect(chain).not.toBeNull();
    expect(chain!.input).toBe(gain);
    expect(chain!.nodes).toEqual([gain, limiter]);
    expect(gain.gain.value).toBeCloseTo(2.5118864315, 8);
    expect(gain.gain.value).toBeCloseTo(dbToLinearGain(DEFAULT_PLAYBACK_SETTINGS.gainDb), 10);
    expect(limiter.threshold.value).toBe(DEFAULT_PLAYBACK_SETTINGS.thresholdDb);
    expect(limiter.knee.value).toBe(DEFAULT_PLAYBACK_SETTINGS.kneeDb);
    expect(limiter.ratio.value).toBe(DEFAULT_PLAYBACK_SETTINGS.ratio);
    expect(limiter.attack.value).toBe(DEFAULT_PLAYBACK_SETTINGS.attackSeconds);
    expect(limiter.release.value).toBe(DEFAULT_PLAYBACK_SETTINGS.releaseSeconds);
    expect([limiter.threshold.value, limiter.knee.value, limiter.ratio.value, limiter.attack.value, limiter.release.value]).toEqual([-8, 6, 20, 0.003, 0.15]);
    expect(gain.to).toBe(limiter);
    expect(limiter.to).toBe(destination);
    expect(events).toEqual(["create:gain", "create:limiter", "connect:gain", "connect:limiter"]);

    chain!.dispose();
    chain!.dispose();
    expect(gain.disconnect).toHaveBeenCalledTimes(1);
    expect(limiter.disconnect).toHaveBeenCalledTimes(1);
    expect(events.slice(4)).toEqual(["disconnect:limiter", "disconnect:gain"]);
  });

  it("applies explicit overrides and builds nothing when loudness processing is disabled", () => {
    const custom = fakeLevelContext();
    const chain = createPlaybackLevelChain(custom.context, {
      gainDb: 12, thresholdDb: -10, kneeDb: 3, ratio: 4, attackSeconds: 0.01, releaseSeconds: 0.2,
    });
    expect(chain).not.toBeNull();
    expect(custom.gain.gain.value).toBeCloseTo(10 ** (12 / 20), 8);
    expect(custom.limiter.threshold.value).toBe(-10);
    expect(custom.limiter.knee.value).toBe(3);
    expect(custom.limiter.ratio.value).toBe(4);
    expect(custom.limiter.attack.value).toBe(0.01);
    expect(custom.limiter.release.value).toBe(0.2);

    const disabled = fakeLevelContext();
    expect(createPlaybackLevelChain(disabled.context, { enabled: false })).toBeNull();
    expect(disabled.context.createGain).not.toHaveBeenCalled();
    expect(disabled.context.createDynamicsCompressor).not.toHaveBeenCalled();
    expect(disabled.events).toEqual([]);
  });

  it("returns null without touching missing Web Audio factories", () => {
    const missingGain = { destination: {}, createDynamicsCompressor: vi.fn() } as unknown as AudioContext;
    expect(createPlaybackLevelChain(missingGain)).toBeNull();
    expect((missingGain as unknown as { createDynamicsCompressor: ReturnType<typeof vi.fn> }).createDynamicsCompressor).not.toHaveBeenCalled();
    const missingCompressor = { destination: {}, createGain: vi.fn() } as unknown as AudioContext;
    expect(createPlaybackLevelChain(missingCompressor)).toBeNull();
    expect((missingCompressor as unknown as { createGain: ReturnType<typeof vi.fn> }).createGain).not.toHaveBeenCalled();
  });

  it("disconnects already-created nodes and returns null when a factory or wiring step throws", () => {
    const gainThrows = fakeLevelContext({ failGain: true });
    expect(createPlaybackLevelChain(gainThrows.context)).toBeNull();
    expect(gainThrows.gain.disconnect).not.toHaveBeenCalled();
    expect(gainThrows.limiter.disconnect).not.toHaveBeenCalled();

    const limiterThrows = fakeLevelContext({ failCompressor: true });
    expect(createPlaybackLevelChain(limiterThrows.context)).toBeNull();
    expect(limiterThrows.gain.disconnect).toHaveBeenCalledTimes(1);
    expect(limiterThrows.limiter.disconnect).not.toHaveBeenCalled();

    const wiringThrows = fakeLevelContext({ failLimiterConnect: true });
    expect(createPlaybackLevelChain(wiringThrows.context)).toBeNull();
    expect(wiringThrows.gain.disconnect).toHaveBeenCalledTimes(1);
    expect(wiringThrows.limiter.disconnect).toHaveBeenCalledTimes(1);
    expect(wiringThrows.events.slice(-2)).toEqual(["disconnect:limiter", "disconnect:gain"]);
  });

  it("scales the leveling gain by the user playback volume, live and within 0–1.5, without adding nodes", () => {
    const { context, gain, limiter, destination } = fakeLevelContext();
    const chain = createPlaybackLevelChain(context, { volume: 1.5 });
    expect(chain).not.toBeNull();
    expect(chain!.nodes).toEqual([gain, limiter]);
    expect(context.createGain).toHaveBeenCalledTimes(1);
    expect(gain.to).toBe(limiter);
    expect(limiter.to).toBe(destination);
    const base = dbToLinearGain(DEFAULT_PLAYBACK_SETTINGS.gainDb);
    expect(gain.gain.value).toBeCloseTo(base * 1.5, 10);

    chain!.setVolume(0.5);
    expect(gain.gain.value).toBeCloseTo(base * 0.5, 10);
    chain!.setVolume(0);
    expect(gain.gain.value).toBe(0);
    chain!.setVolume(99); // clamped to 1.5x
    expect(gain.gain.value).toBeCloseTo(base * 1.5, 10);
    chain!.setVolume(-3); // clamped to silence
    expect(gain.gain.value).toBe(0);
    chain!.setVolume(Number.NaN); // invalid values return to the neutral 100%
    expect(gain.gain.value).toBeCloseTo(base, 10);
    expect(context.createGain).toHaveBeenCalledTimes(1); // same node throughout
    expect(context.createDynamicsCompressor).toHaveBeenCalledTimes(1);

    chain!.setVolume(0.75);
    const last = gain.gain.value;
    chain!.dispose();
    chain!.setVolume(1.5); // ignored after teardown
    expect(gain.gain.value).toBe(last);
  });
});

describe("microphone gain and playback volume scales", () => {
  it("converts between slider percentages and linear multipliers at the documented defaults", () => {
    expect(micGainToLinear(100)).toBe(1);
    expect(micGainToLinear(50)).toBe(0.5);
    expect(micGainToLinear(200)).toBe(2);
    expect(micGainToPercent(1)).toBe(100);
    expect(micGainToPercent(0.75)).toBe(75);
    expect(micGainToPercent(1.25)).toBe(125);
    expect(playbackVolumeToLinear(100)).toBe(1);
    expect(playbackVolumeToLinear(0)).toBe(0);
    expect(playbackVolumeToLinear(150)).toBe(1.5);
    expect(playbackVolumeToPercent(1.25)).toBe(125);
    expect(playbackVolumeToPercent(0)).toBe(0);
  });

  it("clamps every scale to its safe range and sends invalid numbers to the neutral default", () => {
    expect(clampMicGain(0.1)).toBe(0.5);
    expect(clampMicGain(9)).toBe(2);
    expect(clampMicGain(Number.NaN)).toBe(1);
    expect(clampMicGain(Number.POSITIVE_INFINITY)).toBe(1);
    expect(clampMicGainPercent(1)).toBe(50);
    expect(clampMicGainPercent(999)).toBe(200);
    expect(clampMicGainPercent(100.4)).toBe(100);
    expect(clampMicGainPercent(Number.NaN)).toBe(100);
    expect(micGainToLinear(999)).toBe(2);
    expect(micGainToLinear(1)).toBe(0.5);
    expect(micGainToLinear(Number.NaN)).toBe(1);
    expect(micGainToPercent(99)).toBe(200);
    expect(micGainToPercent(Number.NaN)).toBe(100);

    expect(clampPlaybackVolume(-1)).toBe(0);
    expect(clampPlaybackVolume(99)).toBe(1.5);
    expect(clampPlaybackVolume(Number.NaN)).toBe(1);
    expect(clampPlaybackVolumePercent(-20)).toBe(0);
    expect(clampPlaybackVolumePercent(999)).toBe(150);
    expect(clampPlaybackVolumePercent(120.6)).toBe(121);
    expect(clampPlaybackVolumePercent(Number.NaN)).toBe(100);
    expect(playbackVolumeToLinear(-10)).toBe(0);
    expect(playbackVolumeToLinear(1000)).toBe(1.5);
    expect(playbackVolumeToLinear(Number.NaN)).toBe(1);
    expect(playbackVolumeToPercent(99)).toBe(150);
    expect(playbackVolumeToPercent(-1)).toBe(0);
    expect(playbackVolumeToPercent(Number.NaN)).toBe(100);
  });

  it("resolves playback volume in the shared downlink settings and reports it as a percent", () => {
    expect(resolvePlaybackSettings({ volume: 1.5 }).volume).toBe(1.5);
    expect(resolvePlaybackSettings({ volume: 0 }).volume).toBe(0);
    expect(resolvePlaybackSettings({ volume: 5 }).volume).toBe(1.5);
    expect(resolvePlaybackSettings({ volume: -1 }).volume).toBe(0);
    expect(resolvePlaybackSettings({ volume: Number.NaN }).volume).toBe(DEFAULT_PLAYBACK_SETTINGS.volume);
    expect(DEFAULT_PLAYBACK_SETTINGS.volume).toBe(1);
  });

  it("scales uplink samples by the microphone gain in place and hard-limits clipping at full scale", () => {
    const samples = Float32Array.from([0.25, -0.25, 0.8, -0.8, 0.1, -0.1]);
    const result = applyUplinkGain(samples, 2);
    expect(result).toBe(samples);
    for (const [actual, expected] of Array.from(samples).map((value, index) => [value, [0.5, -0.5, 1, -1, 0.2, -0.2][index]!] as const)) {
      expect(actual).toBeCloseTo(expected, 6); // Float32 storage rounds 0.1 * 2 slightly
    }
    expect(samples[2]).toBe(1); // hard-limited at full scale
    expect(samples[3]).toBe(-1);
    const quiet = Float32Array.from([0.8, -0.8]);
    applyUplinkGain(quiet, 0.5);
    expect(quiet[0]).toBeCloseTo(0.4, 6);
    expect(quiet[1]).toBeCloseTo(-0.4, 6);
    const clampedLow = Float32Array.from([0.8, -0.8]);
    applyUplinkGain(clampedLow, 0.01); // below 0.5x is clamped to 0.5x
    expect(clampedLow[0]).toBeCloseTo(0.4, 6);
    expect(clampedLow[1]).toBeCloseTo(-0.4, 6);
    const clampedHigh = Float32Array.from([0.6, -0.6]);
    applyUplinkGain(clampedHigh, 99); // above 2.0x is clamped to 2.0x and then to full scale
    expect(Array.from(clampedHigh)).toEqual([1, -1]);
    const neutral = Float32Array.from([0.3, -0.3]);
    applyUplinkGain(neutral, Number.NaN); // invalid gain means 1.0x, not silence or blow-up
    expect(neutral[0]).toBeCloseTo(0.3, 6); // invalid gain means 1.0x: unity passes the signal through
    expect(neutral[1]).toBeCloseTo(-0.3, 6);
    expect(applyUplinkGain(new Float32Array(0), 2).length).toBe(0);
  });
});

describe("near-field voice gate strengths", () => {
  it("offers off, weak, standard and strong, defaulting to standard and rejecting unknown levels", () => {
    expect(NOISE_SUPPRESSION_LEVELS).toEqual(["off", "weak", "standard", "strong"]);
    expect(DEFAULT_NOISE_SUPPRESSION_LEVEL).toBe("standard");
    for (const level of NOISE_SUPPRESSION_LEVELS) expect(normalizeNoiseSuppressionLevel(level)).toBe(level);
    for (const bad of [null, undefined, "", "STANDARD", "aggressive", 3, {}, [], Number.NaN]) {
      expect(normalizeNoiseSuppressionLevel(bad)).toBe("standard");
    }
    expect(normalizeNoiseSuppressionLevel("nope", "weak")).toBe("weak");
    expect(normalizeNoiseSuppressionLevel("strong", "weak")).toBe("strong");
  });

  it("maps each strength to a progressively stricter profile and gives off no processing at all", () => {
    expect(nearFieldGateProfile("off")).toBeNull();
    const weak = nearFieldGateProfile("weak")!;
    const standard = nearFieldGateProfile("standard")!;
    const strong = nearFieldGateProfile("strong")!;
    for (const profile of [weak, standard, strong]) {
      expect(Object.isFrozen(profile)).toBe(true);
      expect(profile.closeThresholdDb).toBeLessThan(profile.openThresholdDb);
      expect(profile.openThresholdDb).toBeLessThan(0);
      expect(profile.attenuationDb).toBeLessThan(0);
      expect(profile.attackMs).toBeGreaterThan(0);
      expect(profile.releaseMs).toBeGreaterThan(profile.attackMs);
      expect(profile.holdMs).toBeGreaterThan(0);
      expect(profile.detectorReleaseMs).toBeGreaterThan(0);
    }
    // Stronger settings demand a louder nearby voice and push far-field sound further down.
    expect(weak.openThresholdDb).toBeLessThan(standard.openThresholdDb);
    expect(standard.openThresholdDb).toBeLessThan(strong.openThresholdDb);
    expect(weak.openThresholdDb).toBeLessThan(strong.openThresholdDb);
    expect(weak.attenuationDb).toBeGreaterThan(standard.attenuationDb);
    expect(standard.attenuationDb).toBeGreaterThan(strong.attenuationDb);
    expect(weak.attenuationDb).toBeCloseTo(-10, 8);
    expect(standard.attenuationDb).toBeCloseTo(-24, 8);
    expect(strong.attenuationDb).toBeCloseTo(-40, 8);
    // Mapping is total for every selectable value.
    for (const level of NOISE_SUPPRESSION_LEVELS) expect(nearFieldGateProfile(level) === null).toBe(level === "off");
  });
});

describe("near-field voice gate processing", () => {
  const RATE = 8_000;
  const constant = (length: number, value: number) => new Float32Array(length).fill(value);

  it("attenuates steady low-level room noise by each profile's floor, leaving a quiet residue rather than a hard cut", () => {
    for (const level of ["weak", "standard", "strong"] as const) {
      const profile = nearFieldGateProfile(level)!;
      const floor = dbToLinearGain(profile.attenuationDb);
      const gate = new NearFieldVoiceGate(level, RATE);
      expect(gate.currentLevel).toBe(level);
      const quiet = constant(4_000, 0.001); // -60 dBFS, below every open threshold
      expect(gate.process(quiet)).toBe(quiet);
      expect(gate.isOpen).toBe(false);
      expect(gate.currentGain).toBeCloseTo(floor, 10);
      expect(quiet[0]).toBeCloseTo(0.001 * floor, 9); // Float32 storage of input and output accounts for ~1e-8
      expect(quiet[quiet.length - 1]).toBeCloseTo(0.001 * floor, 9);
      // The residue is real sound, never zero, and is strictly quieter than the input.
      expect(Math.abs(quiet[quiet.length - 1]!)).toBeGreaterThan(0);
      expect(Math.abs(quiet[quiet.length - 1]!)).toBeLessThan(0.001);
    }
    // The default standard gate turns a -60 dBFS hum inaudible under normal speech (-24 dB).
    expect(dbToLinearGain(nearFieldGateProfile("standard")!.attenuationDb)).toBeLessThan(0.1);
  });

  it("opens smoothly on nearby speech and then passes it at unity gain without eating the words", () => {
    const gate = new NearFieldVoiceGate("standard", RATE);
    const floor = dbToLinearGain(nearFieldGateProfile("standard")!.attenuationDb);
    const speech = constant(2_000, 0.3); // about -10.5 dBFS RMS, normal close-talk level
    gate.process(speech);
    const ratios = [0, 1, 8, 32, 64, 200, 400, 1_999].map((index) => speech[index]! / 0.3);
    expect(ratios[0]).toBeLessThan(0.1); // starts faded, not switched
    expect(ratios[0]!).toBeGreaterThan(floor); // first sample already starts rising
    for (let index = 1; index < ratios.length; index++) expect(ratios[index]!).toBeGreaterThan(ratios[index - 1]!);
    expect(ratios[4]!).toBeGreaterThan(0.5); // well open after about one attack time constant
    expect(ratios[5]!).toBeGreaterThan(0.95); // about 25 ms in: nearly full level, a soft onset rather than a click
    expect(ratios[6]!).toBeGreaterThan(0.995); // about 50 ms in
    expect(ratios[7]!).toBeGreaterThan(0.999);
    expect(ratios[7]!).toBeLessThanOrEqual(1 + 1e-6); // no overshoot beyond Float32 rounding
    expect(gate.isOpen).toBe(true);
    expect(gate.currentGain).toBeGreaterThan(0.999);
    expect(speech[1_999]).toBeCloseTo(0.3 * gate.currentGain, 6);
  });

  it("holds through short gaps between syllables and then closes with a slow fade instead of chopping word tails", () => {
    const gate = new NearFieldVoiceGate("standard", RATE);
    const floor = dbToLinearGain(nearFieldGateProfile("standard")!.attenuationDb);
    gate.process(constant(2_000, 0.3)); // speak
    expect(gate.isOpen).toBe(true);
    expect(gate.currentGain).toBeGreaterThan(0.999);
    const quiet = constant(24_000, 0.0005); // 3 s of quiet after the word
    gate.process(quiet);
    const ratios = Float32Array.from(quiet, (value) => value / 0.0005);
    expect(ratios[0]).toBeGreaterThan(0.999); // no instant drop at the boundary
    expect(ratios[400]!).toBeGreaterThan(0.99); // still held open 50 ms into the pause
    let largestDrop = 0;
    let midway = 0;
    for (let index = 1; index < ratios.length; index++) {
      const ratio = ratios[index]!;
      largestDrop = Math.max(largestDrop, ratios[index - 1]! - ratio);
      if (ratio > floor + 0.05 && ratio < 0.9) midway += 1;
    }
    expect(largestDrop).toBeLessThan(0.003); // one-pole release, never a cliff
    expect(midway).toBeGreaterThan(20); // spends real time fading through intermediate gains
    expect(ratios[ratios.length - 1]!).toBeCloseTo(floor, 3);
    expect(gate.isOpen).toBe(false);
    expect(gate.currentGain).toBeCloseTo(floor, 3);
  });

  it("uses hysteresis: a level between close and open does not open a closed gate but sustains an open one", () => {
    const standard = nearFieldGateProfile("standard")!;
    const midLevel = 10 ** (-41 / 20); // between close (-44 dBFS) and open (-38 dBFS)
    expect(midLevel).toBeLessThan(dbToLinearGain(standard.openThresholdDb));
    expect(midLevel).toBeGreaterThan(dbToLinearGain(standard.closeThresholdDb));
    const floor = dbToLinearGain(standard.attenuationDb);

    const closed = new NearFieldVoiceGate("standard", RATE);
    const alone = constant(4_000, midLevel);
    closed.process(alone);
    expect(closed.isOpen).toBe(false);
    expect(alone[3_999]! / midLevel).toBeCloseTo(floor, 3);

    const opened = new NearFieldVoiceGate("standard", RATE);
    opened.process(constant(2_000, 0.3));
    expect(opened.isOpen).toBe(true);
    const sustained = constant(4_000, midLevel);
    opened.process(sustained);
    expect(opened.isOpen).toBe(true); // hysteresis keeps it open rather than chattering at the threshold
    expect(sustained[3_999]! / midLevel).toBeGreaterThan(0.99);
  });

  it("softens a 1 ms keyboard-like click to a small residue while sustained nearby speech still opens fully", () => {
    const gate = new NearFieldVoiceGate("standard", RATE);
    const withClick = constant(4_000, 0.001);
    withClick.fill(0.8, 320, 328); // 8 samples at 8 kHz = 1 ms transient well above the threshold
    gate.process(withClick);
    let peakResidue = 0;
    for (let index = 320; index < 328; index++) peakResidue = Math.max(peakResidue, Math.abs(withClick[index]!) / 0.8);
    expect(peakResidue).toBeGreaterThan(0);
    expect(peakResidue).toBeLessThan(0.25); // at least 12 dB down, because the RMS detector and attack are slow

    const speech = new NearFieldVoiceGate("standard", RATE);
    const sustained = constant(4_000, 0.8);
    speech.process(sustained);
    expect(sustained[3_999]! / 0.8).toBeGreaterThan(0.999);
    expect(peakResidue).toBeLessThan(sustained[3_999]! / 0.8 / 4);
  });

  it("switches strengths live: off is a bit-exact passthrough and any change resets to a clean closed state", () => {
    const gate = new NearFieldVoiceGate("standard", RATE);
    gate.process(constant(2_000, 0.3));
    expect(gate.currentGain).toBeGreaterThan(0.999);

    gate.setLevel("off");
    expect(gate.currentLevel).toBe("off");
    const passthrough = Float32Array.from([0.001, -0.25, 0.75, -1, 1]);
    const original = passthrough.slice();
    expect(gate.process(passthrough)).toBe(passthrough);
    expect(Array.from(passthrough)).toEqual(Array.from(original));
    expect(gate.currentGain).toBe(1);

    gate.setLevel("strong");
    expect(gate.currentLevel).toBe("strong");
    expect(gate.isOpen).toBe(false); // the loud history from before "off" cannot leak into the new profile
    expect(gate.currentGain).toBeCloseTo(dbToLinearGain(-40), 10);
    const quiet = constant(100, 0.001);
    gate.process(quiet);
    expect(quiet[99]).toBeCloseTo(0.001 * dbToLinearGain(-40), 9);
    gate.process(constant(2_000, 0.3));
    expect(gate.currentGain).toBeGreaterThan(0.999);

    gate.setLevel("strong"); // same strength: no reset, the open state stays open
    expect(gate.currentGain).toBeGreaterThan(0.999);
    gate.setLevel("not-a-level" as never); // unknown values keep the current strength
    expect(gate.currentLevel).toBe("strong");
    expect(gate.currentGain).toBeGreaterThan(0.999);
  });

  it("defaults to the standard strength at a real capture rate and rejects unusable sample rates", () => {
    expect(new NearFieldVoiceGate().currentLevel).toBe("standard");
    expect(new NearFieldVoiceGate("bogus" as never).currentLevel).toBe("standard");
    const gate = new NearFieldVoiceGate(undefined, 48_000);
    const hum = constant(4_800, 0.001);
    gate.process(hum);
    expect(hum[4_799]).toBeCloseTo(0.001 * dbToLinearGain(-24), 9);
    for (const bad of [0, -8_000, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => new NearFieldVoiceGate("standard", bad)).toThrow(RangeError);
  });
});

describe("browser capture constraints", () => {
  it("requests echo cancellation, noise suppression and automatic gain control, with an optional preferred microphone", () => {
    expect(liveCaptureConstraints()).toEqual({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    expect(liveCaptureAudioConstraints("")).toEqual({ echoCancellation: true, noiseSuppression: true, autoGainControl: true });
    expect(liveCaptureAudioConstraints("mic-2")).toEqual({
      echoCancellation: true, noiseSuppression: true, autoGainControl: true, deviceId: { ideal: "mic-2" },
    });
  });
});
