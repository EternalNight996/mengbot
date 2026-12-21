import { describe, expect, it, vi } from "vitest";
import { openDomesticAudio, PLAYBACK_GAIN_DEFAULT, PLAYBACK_GAIN_MAX, PLAYBACK_GAIN_MIN, PLAYBACK_LIMITER, normalizePlaybackGain, toPcm16 } from "./live-domestic-call";

function audioParam(initial = 0) {
  const value = { value: initial, setTargetAtTime: vi.fn() };
  value.setTargetAtTime.mockImplementation((next: number) => { value.value = next; });
  return value;
}

function trackedContext(state: AudioContextState = "running") {
  const gains: any[] = [];
  const compressors: any[] = [];
  const sources: any[] = [];
  const processors: any[] = [];
  const constants: any[] = [];
  const destination = { name: "destination" };
  const context: any = {
    state, currentTime: 2.5, sampleRate: 16_000, destination,
    resume: vi.fn(async () => { context.state = "running"; }),
    close: vi.fn(async () => {}),
    createGain: vi.fn(() => {
      const node: any = { kind: "gain", gain: audioParam(1), outputs: [], connect: vi.fn((target: any) => { node.outputs.push(target); return target; }), disconnect: vi.fn() };
      gains.push(node);
      return node;
    }),
    createDynamicsCompressor: vi.fn(() => {
      const node: any = {
        kind: "compressor", threshold: audioParam(0), knee: audioParam(0), ratio: audioParam(1), attack: audioParam(0), release: audioParam(0),
        outputs: [], connect: vi.fn((target: any) => { node.outputs.push(target); return target; }), disconnect: vi.fn(),
      };
      compressors.push(node);
      return node;
    }),
    createBuffer: vi.fn((channels: number, length: number, sampleRate: number) => {
      const buffer: any = { numberOfChannels: channels, length, sampleRate, duration: length / sampleRate, data: null, copyToChannel: vi.fn((data: Float32Array) => { buffer.data = data; }) };
      return buffer;
    }),
    createBufferSource: vi.fn(() => {
      const node: any = { kind: "source", buffer: null, outputs: [], connect: vi.fn((target: any) => { node.outputs.push(target); return target; }), start: vi.fn(), stop: vi.fn(), onended: null };
      sources.push(node);
      return node;
    }),
    createMediaStreamSource: vi.fn(() => {
      const node: any = { kind: "mic-source", outputs: [], connect: vi.fn((target: any) => { node.outputs.push(target); return target; }), disconnect: vi.fn() };
      constants.push(node);
      return node;
    }),
    createScriptProcessor: vi.fn(() => {
      const node: any = { kind: "processor", onaudioprocess: null, outputs: [], connect: vi.fn((target: any) => { node.outputs.push(target); return target; }), disconnect: vi.fn() };
      processors.push(node);
      return node;
    }),
  };
  return { context, gains, compressors, sources, processors, micSources: constants, destination };
}

class FakeSocket {
  readonly OPEN = 1;
  readyState = 1;
  binaryType = "arraybuffer";
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  readonly sent: unknown[] = [];
  send(data: unknown) { this.sent.push(data); }
  close() { this.readyState = 3; }
  json(message: unknown) { this.onmessage?.({ data: JSON.stringify(message) }); }
  binary(data: ArrayBuffer) { this.onmessage?.({ data }); }
}

function micStream() {
  const track = { stop: vi.fn() };
  return { stream: { getTracks: () => [track], getAudioTracks: () => [track] } as unknown as MediaStream, track };
}

async function setup(options: { playbackGain?: number; ready?: boolean } = {}) {
  const player = trackedContext("suspended");
  const capture = trackedContext();
  const socket = new FakeSocket();
  const microphone = micStream();
  const getUserMedia = vi.fn(async (_constraints: MediaStreamConstraints) => microphone.stream);
  const onReady = vi.fn();
  const onEnded = vi.fn();
  const onInterrupted = vi.fn();
  const onCaption = vi.fn();
  const audio = await openDomesticAudio(
    { botId: "bot1", threadId: "t1" },
    { onReady, onCaption, onInterrupted, onEnded },
    {
      socket: () => socket as unknown as WebSocket,
      audioContext: ((ctxOptions?: AudioContextOptions) => (ctxOptions?.sampleRate ? capture.context : player.context)) as never,
      getUserMedia,
      ...(options.playbackGain !== undefined ? { playbackGain: options.playbackGain } : {}),
    },
  );
  if (options.ready !== false) {
    socket.json({ kind: "ready", provider: "Doubao-Seed-Realtime", inputRate: 16_000, outputRate: 24_000 });
    await vi.waitFor(() => expect(capture.gains.length).toBe(1));
  }
  return { audio, player, capture, socket, microphone, getUserMedia, onReady, onEnded, onInterrupted, onCaption };
}

describe("downlink playback gain and clipping protection", () => {
  it("routes every remote PCM source through Gain(default 1.6) → DynamicsCompressor limiter → destination", async () => {
    const ctx = await setup();
    expect(PLAYBACK_GAIN_DEFAULT).toBeGreaterThanOrEqual(1.5);
    expect(PLAYBACK_GAIN_DEFAULT).toBeLessThanOrEqual(1.8);
    expect(ctx.player.gains).toHaveLength(1);
    const gain = ctx.player.gains[0];
    expect(gain.gain.value).toBe(PLAYBACK_GAIN_DEFAULT);
    expect(ctx.player.compressors).toHaveLength(1);
    const limiter = ctx.player.compressors[0];
    expect(limiter.threshold.value).toBe(PLAYBACK_LIMITER.threshold);
    expect(limiter.knee.value).toBe(PLAYBACK_LIMITER.knee);
    expect(limiter.ratio.value).toBe(PLAYBACK_LIMITER.ratio);
    expect(limiter.attack.value).toBe(PLAYBACK_LIMITER.attack);
    expect(limiter.release.value).toBe(PLAYBACK_LIMITER.release);
    expect(limiter.threshold.value).toBeLessThan(0);
    expect(limiter.ratio.value).toBeGreaterThan(1);
    // gain → limiter → destination, and never straight to the destination.
    expect(gain.connect).toHaveBeenCalledWith(limiter);
    expect(limiter.connect).toHaveBeenCalledWith(ctx.player.destination);
    expect(gain.connect).not.toHaveBeenCalledWith(ctx.player.destination);

    const pcm = new Int16Array([16384, -16384, 8192, -8192]);
    ctx.socket.binary(pcm.buffer.slice(0) as ArrayBuffer);
    expect(ctx.player.sources).toHaveLength(1);
    const source = ctx.player.sources[0];
    expect(source.connect).toHaveBeenCalledWith(gain);
    expect(source.connect).not.toHaveBeenCalledWith(ctx.player.destination);
    expect(source.connect).not.toHaveBeenCalledWith(limiter);
    expect(source.start).toHaveBeenCalledTimes(1);
    expect(source.buffer.sampleRate).toBe(24000);
    expect(source.buffer.copyToChannel).toHaveBeenCalledTimes(1);
    const floats: Float32Array = source.buffer.data;
    expect(floats[0]).toBeCloseTo(0.5, 4);
    expect(floats[1]).toBeCloseTo(-0.5, 4);
    // The boosted copy is gain × sample; the limiter after it catches peaks (structural check above).
    expect(floats[0]! * gain.gain.value).toBeCloseTo(0.8, 4);
    expect(floats[1]! * gain.gain.value).toBeCloseTo(-0.8, 4);
    ctx.audio.hangUp();
  });

  it("never touches the capture sink: it stays at gain 0 and only drives the processor; uplink PCM is unchanged", async () => {
    const ctx = await setup();
    expect(ctx.getUserMedia).toHaveBeenCalledWith({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    // A second, independent AudioContext: its only GainNode is the silent capture sink.
    expect(ctx.capture.gains).toHaveLength(1);
    const sink = ctx.capture.gains[0];
    expect(sink.gain.value).toBe(0);
    expect(sink).not.toBe(ctx.player.gains[0]);
    expect(ctx.capture.compressors).toHaveLength(0);
    expect(sink.connect).toHaveBeenCalledWith(ctx.capture.destination);
    const processor = ctx.capture.processors[0];
    const micSource = ctx.capture.micSources[0];
    expect(processor.gain).toBeUndefined();
    expect(micSource.outputs).toEqual([processor]);
    expect(processor.outputs).toEqual([sink]);
    expect(ctx.player.gains[0]!.gain.value).toBe(PLAYBACK_GAIN_DEFAULT);
    // Uplink reads inputBuffer directly: the boosted playback gain does not scale what the microphone sends.
    const input = new Float32Array([0.5, -0.5, 1, -1]);
    processor.onaudioprocess({ inputBuffer: { getChannelData: () => input } });
    const pcmFrames = ctx.socket.sent.filter((item) => item instanceof ArrayBuffer);
    expect(pcmFrames).toHaveLength(1);
    expect(Array.from(new Int16Array(pcmFrames[0] as ArrayBuffer))).toEqual(Array.from(toPcm16(input)));
    expect(sink.gain.value).toBe(0);
    expect(ctx.player.gains[0]!.gain.value).toBe(PLAYBACK_GAIN_DEFAULT);
    ctx.audio.hangUp();
  });

  it("is configurable within bounds, including live changes via setTargetAtTime", async () => {
    const custom = await setup({ playbackGain: 1.25 });
    expect(custom.player.gains[0]!.gain.value).toBe(1.25);
    custom.audio.setPlaybackGain(1.9);
    expect(custom.player.gains[0]!.gain.setTargetAtTime).toHaveBeenCalledWith(1.9, 2.5, 0.015);
    expect(custom.player.gains[0]!.gain.value).toBe(1.9);
    custom.audio.setPlaybackGain(99);
    expect(custom.player.gains[0]!.gain.value).toBe(PLAYBACK_GAIN_MAX);
    custom.audio.setPlaybackGain(0.01);
    expect(custom.player.gains[0]!.gain.value).toBe(PLAYBACK_GAIN_MIN);
    expect(custom.capture.gains[0]!.gain.value).toBe(0);
    custom.audio.hangUp();

    const over = await setup({ playbackGain: 50 });
    expect(over.player.gains[0]!.gain.value).toBe(PLAYBACK_GAIN_MAX);
    expect(PLAYBACK_GAIN_MAX).toBeLessThanOrEqual(2);
    over.audio.hangUp();
    expect(normalizePlaybackGain(undefined)).toBe(PLAYBACK_GAIN_DEFAULT);
    expect(normalizePlaybackGain(Number.NaN)).toBe(PLAYBACK_GAIN_DEFAULT);
    expect(normalizePlaybackGain(0)).toBe(PLAYBACK_GAIN_MIN);
    expect(normalizePlaybackGain(1.7)).toBe(1.7);
  });

  it("is audio-only: reports the provider's rates and exposes no camera switch or video capability", async () => {
    const ctx = await setup();
    expect("setCamera" in ctx.audio).toBe(false);
    expect(ctx.onReady).toHaveBeenCalledWith({ provider: "Doubao-Seed-Realtime", inputRate: 16000, outputRate: 24000 });
    expect(ctx.onReady.mock.calls[0]![0]).not.toHaveProperty("video");
    expect(ctx.getUserMedia).toHaveBeenCalledTimes(1);
    expect(ctx.getUserMedia.mock.calls[0]![0]).not.toHaveProperty("video");
    ctx.audio.hangUp();
  });
});
