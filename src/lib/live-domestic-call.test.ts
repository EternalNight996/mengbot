import { afterEach, describe, expect, it, vi } from "vitest";

interface RecordedEdge { from: unknown; to: unknown; kind: string }

function createPlayer(options: { withCompressor?: boolean; failAtCompressor?: boolean } = {}) {
  const edges: RecordedEdge[] = [];
  const buffers: Array<{ numberOfChannels: number; length: number; sampleRate: number; duration: number; data: Float32Array }> = [];
  const bufferSources: Array<Record<string, any>> = [];
  const gainNodes: Array<Record<string, any>> = [];
  const compressors: Array<Record<string, any>> = [];
  const destination = { name: "player.destination" };
  const resume = vi.fn(async () => {});
  const close = vi.fn(async () => {});
  const context: Record<string, any> = {
    state: "suspended",
    currentTime: 0,
    sampleRate: 48_000,
    destination,
    resume,
    close,
    createBuffer: vi.fn((numberOfChannels: number, length: number, sampleRate: number) => {
      const data = new Float32Array(length);
      const buffer = {
        numberOfChannels, length, sampleRate, duration: length / sampleRate, data,
        copyToChannel: vi.fn((values: Float32Array, channel: number) => {
          if (channel !== 0) throw new RangeError("this test plays mono only");
          data.set(values.subarray(0, length));
        }),
      };
      buffers.push(buffer);
      return buffer;
    }),
    createBufferSource: vi.fn(() => {
      const node: Record<string, any> = { buffer: null, startedAt: null as number | null, stopped: 0, onended: null as null | (() => void) };
      node.connect = vi.fn((to: unknown) => { edges.push({ from: node, to, kind: "buffer-source" }); });
      node.disconnect = vi.fn();
      node.start = vi.fn((when: number) => { node.startedAt = when; });
      node.stop = vi.fn(() => { node.stopped += 1; });
      bufferSources.push(node);
      return node;
    }),
    createGain: vi.fn(() => {
      const node: Record<string, any> = { kind: "leveling-gain", gain: { value: 1 }, connectedTo: null as unknown };
      node.connect = vi.fn((to: unknown) => { node.connectedTo = to; edges.push({ from: node, to, kind: "leveling-gain" }); });
      node.disconnect = vi.fn();
      gainNodes.push(node);
      return node;
    }),
  };
  if (options.withCompressor !== false) {
    context.createDynamicsCompressor = vi.fn(() => {
      const node: Record<string, any> = {
        kind: "compressor",
        threshold: { value: -24 }, knee: { value: 30 }, ratio: { value: 12 }, attack: { value: 0.003 }, release: { value: 0.25 },
        connectedTo: null as unknown,
      };
      node.connect = vi.fn((to: unknown) => {
        edges.push({ from: node, to, kind: "compressor" });
        if (options.failAtCompressor) throw new Error("destination refused limiter");
        node.connectedTo = to;
      });
      node.disconnect = vi.fn();
      compressors.push(node);
      return node;
    });
  }
  return { context: context as unknown as AudioContext, destination, resume, close, edges, buffers, bufferSources, gainNodes, compressors };
}

function createCapture(sampleRate: number) {
  const edges: RecordedEdge[] = [];
  const resume = vi.fn(async () => {});
  const close = vi.fn(async () => {});
  const destination = { name: "capture.destination" };
  let receivedStream: MediaStream | null = null;
  const processor: Record<string, any> = { onaudioprocess: null as null | ((event: { inputBuffer: { getChannelData(channel: number): Float32Array } }) => void) };
  processor.connect = vi.fn((to: unknown) => { edges.push({ from: processor, to, kind: "script-processor" }); });
  processor.disconnect = vi.fn();
  const sourceNode: Record<string, any> = { connect: vi.fn((to: unknown) => { edges.push({ from: sourceNode, to, kind: "microphone-source" }); }), disconnect: vi.fn() };
  const sink: Record<string, any> = { kind: "capture-mute-sink", gain: { value: 1 }, connectedTo: null as unknown };
  sink.connect = vi.fn((to: unknown) => { sink.connectedTo = to; edges.push({ from: sink, to, kind: "capture-mute-sink" }); });
  sink.disconnect = vi.fn();
  const context: Record<string, any> = {
    state: "suspended", currentTime: 0, sampleRate, destination, resume, close,
    createMediaStreamSource: vi.fn((stream: MediaStream) => { receivedStream = stream; return sourceNode; }),
    createScriptProcessor: vi.fn((_bufferSize: number, _inputs: number, _outputs: number) => processor),
    createGain: vi.fn(() => sink),
  };
  return {
    context: context as unknown as AudioContext, resume, close, destination, processor, sourceNode, sink, edges,
    get receivedStream() { return receivedStream; },
    emit(samples: Float32Array | number[]) {
      const data = samples instanceof Float32Array ? samples : Float32Array.from(samples);
      processor.onaudioprocess?.({ inputBuffer: { getChannelData: (_channel: number) => data } });
    },
  };
}

class TestSocket {
  static readonly OPEN = 1;
  // Browsers expose WebSocket.OPEN on both the constructor and each instance.
  readonly OPEN = TestSocket.OPEN;
  readyState = TestSocket.OPEN;
  binaryType = "";
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  readonly sent: Array<string | ArrayBuffer> = [];
  readonly send = vi.fn((data: string | ArrayBuffer) => {
    if (this.readyState !== TestSocket.OPEN) throw new Error("socket is not open");
    this.sent.push(data);
  });
  readonly close = vi.fn((_code?: number, _reason?: string) => { this.readyState = 3; });
  deliver(message: unknown) { this.onmessage?.({ data: JSON.stringify(message) }); }
  deliverBinary(samples: Int16Array) {
    const copy = samples.slice();
    this.onmessage?.({ data: copy.buffer });
  }
  get binaries(): ArrayBuffer[] { return this.sent.filter((entry): entry is ArrayBuffer => entry instanceof ArrayBuffer); }
  get messages(): Array<Record<string, unknown>> {
    return this.sent.filter((entry): entry is string => typeof entry === "string").map(entry => JSON.parse(entry) as Record<string, unknown>);
  }
}

function decodeLittleEndian(buffer: ArrayBuffer): number[] {
  const view = new DataView(buffer);
  const samples: number[] = [];
  for (let offset = 0; offset < view.byteLength; offset += 2) samples.push(view.getInt16(offset, true));
  return samples;
}

function tone(length: number, frequency = 220, amplitude = 0.7): Float32Array {
  return Float32Array.from({ length }, (_, index) => Math.sin((index * 2 * Math.PI * frequency) / 48_000) * amplitude);
}

async function flushMicrotasks(): Promise<void> {
  for (let turn = 0; turn < 10; turn++) await Promise.resolve();
}

describe("the live call's capture and playback audio", () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    for (const cleanup of cleanups.splice(0).reverse()) { try { cleanup(); } catch { /* a test may already have closed everything */ } }
    vi.useRealTimers();
  });

  async function startHarness(options: { withCompressor?: boolean; failAtCompressor?: boolean; captureRate?: number; micMode?: "resolve" | "reject" | "pending"; playback?: { enabled?: boolean; gainDb?: number; thresholdDb?: number; kneeDb?: number; ratio?: number; attackSeconds?: number; releaseSeconds?: number } } = {}) {
    vi.useFakeTimers();
    const player = createPlayer(options);
    const capture = createCapture(options.captureRate ?? 48_000);
    const contexts: AudioContext[] = [player.context, capture.context];
    const audioContext = vi.fn((_options?: AudioContextOptions) => {
      const next = contexts.shift();
      if (!next) throw new Error("the renderer opened an unexpected AudioContext");
      return next;
    });
    const tracks = [{ stop: vi.fn() }, { stop: vi.fn() }];
    const stream = { getTracks: vi.fn(() => tracks) } as unknown as MediaStream;
    let resolvePending!: (value: MediaStream) => void;
    const pendingMedia = new Promise<MediaStream>(resolve => { resolvePending = resolve; });
    const micMode = options.micMode ?? "resolve";
    const getUserMedia = vi.fn((_constraints: MediaStreamConstraints): Promise<MediaStream> => {
      if (micMode === "pending") return pendingMedia;
      if (micMode === "reject") return Promise.reject(new Error("NotAllowedError: microphone denied"));
      return Promise.resolve(stream);
    });
    let socket!: TestSocket;
    const socketFactory = vi.fn((_url: string) => { socket = new TestSocket(); return socket as unknown as WebSocket; });
    const handlers = { onReady: vi.fn(), onCaption: vi.fn(), onInterrupted: vi.fn(), onEnded: vi.fn(), onNotice: vi.fn() };
    const { openDomesticAudio } = await import("./live-domestic-call");
    const audio = await openDomesticAudio(
      { botId: "bot1", threadId: "t1" }, handlers,
      {
        socket: socketFactory, audioContext, getUserMedia,
        ...(options.playback ? { playback: options.playback } : {}),
      },
    );
    cleanups.push(() => audio.hangUp());
    const connectMicrophone = async () => {
      socket.deliver({ kind: "ready", provider: "MOSS-Live", inputRate: 16_000, outputRate: 24_000 });
      await flushMicrotasks();
    };
    return { audio, socket, player, capture, tracks, stream, audioContext, socketFactory, getUserMedia, handlers, connectMicrophone, resolvePending };
  }

  it("keeps the negotiated 16 kHz rate when capture runs at 48 kHz and sends one complete 640-byte frame per 20 ms", async () => {
    const harness = await startHarness();
    const { audio, socket, player, capture, handlers } = harness;
    await harness.connectMicrophone();

    expect(socketFactoryUrl(harness.socketFactory)).toContain("/api/live/domestic?");
    expect(socket.binaryType).toBe("arraybuffer");
    expect(handlers.onReady).toHaveBeenCalledWith({ provider: "MOSS-Live", inputRate: 16_000, outputRate: 24_000 });
    expect(harness.getUserMedia).toHaveBeenCalledWith({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    expect(harness.audioContext).toHaveBeenCalledTimes(2);
    expect(harness.audioContext.mock.calls[0]).toEqual([]);
    expect(harness.audioContext.mock.calls[1]?.[0]).toEqual({ sampleRate: 16_000 });
    expect(capture.context.sampleRate).toBe(48_000);
    expect(capture.context.createScriptProcessor).toHaveBeenCalledWith(512, 1, 1);
    expect(capture.receivedStream).toBe(harness.stream);
    expect(capture.sink.gain.value).toBe(0);
    expect(capture.edges).toEqual([
      { from: capture.sourceNode, to: capture.processor, kind: "microphone-source" },
      { from: capture.processor, to: capture.sink, kind: "script-processor" },
      { from: capture.sink, to: capture.destination, kind: "capture-mute-sink" },
    ]);
    expect(player.resume).toHaveBeenCalledTimes(1);
    expect(capture.resume).toHaveBeenCalledTimes(1);

    // A second ready message cannot retune the encoder while this microphone pipeline is alive.
    socket.deliver({ kind: "ready", provider: "MOSS-Live", inputRate: 24_000, outputRate: 48_000 });
    await flushMicrotasks();
    expect(handlers.onReady).toHaveBeenLastCalledWith({ provider: "MOSS-Live", inputRate: 16_000, outputRate: 48_000 });
    expect(harness.audioContext).toHaveBeenCalledTimes(2);
    expect(harness.getUserMedia).toHaveBeenCalledTimes(1);

    const actual = tone(4096); // 85.33 ms from a 48 kHz capture context
    capture.emit(actual);
    expect(socket.binaries.length).toBe(0); // enqueue only; no unsized burst leaves synchronously
    for (let expected = 1; expected <= 4; expected++) {
      vi.advanceTimersByTime(20);
      expect(socket.binaries.length).toBe(expected);
      expect(socket.binaries.every(buffer => buffer.byteLength === 640)).toBe(true);
    }
    vi.advanceTimersByTime(200);
    expect(socket.binaries.length).toBe(4); // 1366 samples = 4 frames + one 86-sample partial frame still held
    const decoded = socket.binaries.flatMap(decodeLittleEndian);
    const resampled = Float32Array.from({ length: 1366 }, (_, index) => actual[index * 3]!);
    expect(decoded).toEqual(Array.from(toPcm16(resampled)).slice(0, 1280)); // the remaining 86 samples are held, not padded
    expect(decoded.length).toBe(1280);
    expect(handlers.onEnded).not.toHaveBeenCalled();
    audio.hangUp();
  });

  it("drops queued, partial and muted microphone audio, then resumes with only fresh frames", async () => {
    const harness = await startHarness();
    const { audio, socket, capture } = harness;
    await harness.connectMicrophone();

    capture.emit(tone(4800, 330, 0.5)); // 1600 resampled samples = 5 full 20 ms frames waiting in the pacer
    expect(socket.binaries.length).toBe(0);
    audio.mute(true);
    audio.mute(true);
    vi.advanceTimersByTime(100);
    expect(socket.binaries.length).toBe(0);

    capture.emit(tone(4800, 660, 0.9));
    vi.advanceTimersByTime(100);
    expect(socket.binaries.length).toBe(0);

    audio.mute(false);
    vi.advanceTimersByTime(20); // the previously full queue must not leak after unmuting
    expect(socket.binaries.length).toBe(0);
    capture.emit(new Float32Array(4800).fill(0.25));
    expect(socket.binaries.length).toBe(0);
    vi.advanceTimersByTime(20);
    expect(socket.binaries.length).toBe(1);
    expect(socket.binaries[0]!.byteLength).toBe(640);
    expect(decodeLittleEndian(socket.binaries[0]!)).toEqual(new Array(320).fill(Math.round(0.25 * 0x7fff)));
    vi.advanceTimersByTime(80); // four more ticks deliver the remaining fresh frames
    expect(socket.binaries.length).toBe(5);
    expect(socket.binaries.every(buffer => buffer.byteLength === 640)).toBe(true);
    vi.advanceTimersByTime(100);
    expect(socket.binaries.length).toBe(5);
    expect(harness.capture.processor.onaudioprocess).not.toBeNull();
    audio.hangUp();
  });

  it("hangs up idempotently: one close request, all resources released once, no later frames or callbacks", async () => {
    const harness = await startHarness();
    const { audio, socket, player, capture, tracks, handlers } = harness;
    await harness.connectMicrophone();
    capture.emit(tone(4800));
    socket.deliverBinary(Int16Array.from([100, -100]));
    const downlink = player.bufferSources[0]!;

    audio.hangUp();
    audio.hangUp();
    expect(socket.messages).toEqual([{ type: "close" }]);
    expect(socket.send).toHaveBeenCalledTimes(1);
    expect(socket.close).toHaveBeenCalledTimes(1);
    expect(socket.close).toHaveBeenCalledWith(1000, "hung up");
    for (const track of tracks) expect(track.stop).toHaveBeenCalledTimes(1);
    expect(capture.processor.onaudioprocess).toBeNull();
    expect(capture.processor.disconnect).toHaveBeenCalledTimes(1);
    expect(capture.sourceNode.disconnect).toHaveBeenCalledTimes(1);
    expect(capture.sink.disconnect).toHaveBeenCalledTimes(1);
    expect(capture.close).toHaveBeenCalledTimes(1);
    expect(player.close).toHaveBeenCalledTimes(1);
    expect(downlink.stop).toHaveBeenCalledTimes(1);
    expect(player.gainNodes[0]!.disconnect).toHaveBeenCalledTimes(1);
    expect(player.compressors[0]!.disconnect).toHaveBeenCalledTimes(1);
    expect(handlers.onEnded).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(1000);
    expect(socket.send).toHaveBeenCalledTimes(1);
    expect(handlers.onEnded).not.toHaveBeenCalled();
  });

  it("reports a provider end once, releases audio, and ignores the following close", async () => {
    const harness = await startHarness();
    const { audio, socket, player, capture, tracks, handlers } = harness;
    await harness.connectMicrophone();
    capture.emit(tone(4800));
    socket.deliverBinary(Int16Array.from([100, -100])); // two samples heard = four bytes

    socket.deliver({ kind: "ended", reason: "provider hung up" });
    expect(handlers.onEnded).toHaveBeenCalledTimes(1);
    expect(handlers.onEnded).toHaveBeenCalledWith("provider hung up — recording the microphone (sent 0 · heard 4 bytes)");
    expect(player.close).toHaveBeenCalledTimes(1);
    expect(capture.close).toHaveBeenCalledTimes(1);
    expect(player.bufferSources[0]!.stop).toHaveBeenCalledTimes(1);
    for (const track of tracks) expect(track.stop).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);

    socket.onclose?.();
    socket.onerror?.();
    socket.deliver({ kind: "ended", reason: "again" });
    socket.deliver({ kind: "transcript", role: "assistant", text: "late" });
    audio.hangUp();
    audio.mute(true);
    vi.advanceTimersByTime(1000);
    expect(handlers.onEnded).toHaveBeenCalledTimes(1);
    expect(handlers.onCaption).not.toHaveBeenCalled();
    expect(player.close).toHaveBeenCalledTimes(1);
    expect(capture.close).toHaveBeenCalledTimes(1);
    expect(socket.close).not.toHaveBeenCalled();
  });

  it("turns a socket error into one ended notice and releases the call", async () => {
    const harness = await startHarness();
    const { audio, socket, player, capture, tracks, handlers } = harness;
    await harness.connectMicrophone();

    socket.onerror?.();
    expect(handlers.onEnded).toHaveBeenCalledTimes(1);
    expect(handlers.onEnded).toHaveBeenCalledWith("The call's audio connection failed — recording the microphone (sent 0 · heard 0 bytes)");
    expect(player.close).toHaveBeenCalledTimes(1);
    expect(capture.close).toHaveBeenCalledTimes(1);
    expect(socket.close).toHaveBeenCalledTimes(1);
    expect(socket.close).toHaveBeenCalledWith();
    for (const track of tracks) expect(track.stop).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);

    socket.onclose?.();
    socket.onerror?.();
    audio.hangUp();
    vi.advanceTimersByTime(1000);
    expect(handlers.onEnded).toHaveBeenCalledTimes(1);
    expect(player.close).toHaveBeenCalledTimes(1);
    expect(capture.close).toHaveBeenCalledTimes(1);
    expect(socket.close).toHaveBeenCalledTimes(1);
    expect(socket.messages).toEqual([]);
  });

  it("ends once and closes the player when the microphone is denied", async () => {
    const harness = await startHarness({ micMode: "reject" });
    const { audio, socket, player, capture, handlers } = harness;
    socket.deliver({ kind: "ready", provider: "MOSS-Live", inputRate: 16_000, outputRate: 24_000 });
    await flushMicrotasks();

    expect(handlers.onReady).toHaveBeenCalledTimes(1);
    expect(handlers.onEnded).toHaveBeenCalledTimes(1);
    expect(handlers.onEnded).toHaveBeenCalledWith("NotAllowedError: microphone denied");
    expect(player.close).toHaveBeenCalledTimes(1);
    expect(harness.audioContext).toHaveBeenCalledTimes(1);
    expect(capture.resume).not.toHaveBeenCalled();
    expect(socket.close).toHaveBeenCalledTimes(1);
    expect(socket.close).toHaveBeenCalledWith(1000, "microphone unavailable");
    expect(socket.messages).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    socket.onclose?.();
    audio.hangUp();
    expect(handlers.onEnded).toHaveBeenCalledTimes(1);
    expect(player.close).toHaveBeenCalledTimes(1);
    expect(socket.close).toHaveBeenCalledTimes(1);
  });

  it("stops a microphone that resolves after the user already hung up", async () => {
    const harness = await startHarness({ micMode: "pending" });
    const { audio, socket, player, capture, tracks, handlers } = harness;
    socket.deliver({ kind: "ready", provider: "MOSS-Live", inputRate: 16_000, outputRate: 24_000 });
    await flushMicrotasks();
    expect(harness.getUserMedia).toHaveBeenCalledTimes(1);
    expect(harness.audioContext).toHaveBeenCalledTimes(1);

    audio.hangUp();
    expect(socket.messages).toEqual([{ type: "close" }]);
    expect(socket.close).toHaveBeenCalledTimes(1);
    expect(player.close).toHaveBeenCalledTimes(1);
    expect(capture.context.createMediaStreamSource).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);

    harness.resolvePending(harness.stream);
    await flushMicrotasks();
    for (const track of tracks) expect(track.stop).toHaveBeenCalledTimes(1);
    expect(capture.context.createMediaStreamSource).not.toHaveBeenCalled();
    expect(capture.resume).not.toHaveBeenCalled();
    expect(harness.audioContext).toHaveBeenCalledTimes(1);
    expect(handlers.onEnded).not.toHaveBeenCalled();
    expect(player.close).toHaveBeenCalledTimes(1);
    expect(socket.close).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("inserts one shared +8 dB gain and soft limiter in the playback path without altering samples or acks", async () => {
    const harness = await startHarness();
    const { audio, socket, player, capture, handlers } = harness;
    await harness.connectMicrophone();
    const first = Int16Array.from([0, 16_384, -16_384, 32_767, -32_768]);
    socket.deliverBinary(first);

    expect(player.gainNodes.length).toBe(1);
    expect(player.compressors.length).toBe(1);
    const leveling = player.gainNodes[0]!;
    const limiter = player.compressors[0]!;
    expect(leveling.gain.value).toBeCloseTo(2.5118864315, 8);
    expect(limiter.threshold.value).toBe(-8);
    expect(limiter.knee.value).toBe(6);
    expect(limiter.ratio.value).toBe(20);
    expect(limiter.attack.value).toBeCloseTo(0.003, 8);
    expect(limiter.release.value).toBeCloseTo(0.15, 8);
    const nodeName = (node: unknown) => node === player.bufferSources[0] ? "source" : node === leveling ? "leveling" : node === limiter ? "limiter" : node === player.destination ? "destination" : "other";
    expect(player.edges.map(edge => ({ from: nodeName(edge.from), to: nodeName(edge.to), kind: edge.kind }))).toEqual([
      { from: "leveling", to: "limiter", kind: "leveling-gain" },
      { from: "limiter", to: "destination", kind: "compressor" },
      { from: "source", to: "leveling", kind: "buffer-source" }, // graph is built before the first chunk is attached
    ]);
    expect(player.buffers.length).toBe(1);
    expect(player.buffers[0]!.sampleRate).toBe(24_000);
    expect(player.buffers[0]!.numberOfChannels).toBe(1);
    expect(Array.from(player.buffers[0]!.data)).toEqual(Array.from(toFloat32(first)));
    expect(player.bufferSources[0]!.startedAt).toBeCloseTo(0.02, 8);
    // The microphone-side zero gain is a separate sink and leaves playback leveling untouched.
    expect(capture.sink.gain.value).toBe(0);
    expect(leveling.gain.value).not.toBe(0);

    const second = Int16Array.from([8192, -8192]);
    socket.deliverBinary(second);
    expect(player.gainNodes.length).toBe(1); // reused, not rebuilt per provider chunk
    expect(player.compressors.length).toBe(1);
    expect(player.bufferSources.length).toBe(2);
    expect(player.bufferSources[1]!.connect).toHaveBeenCalledWith(leveling);
    expect(player.buffers[1]!.sampleRate).toBe(24_000);
    expect(Array.from(player.buffers[1]!.data)).toEqual(Array.from(toFloat32(second)));
    const firstEnd = 0.02 + first.length / 24_000;
    expect(player.bufferSources[1]!.startedAt).toBeCloseTo(firstEnd, 8);

    player.bufferSources[0]!.onended?.();
    expect(socket.messages).toEqual([{ type: "ack" }]);
    audio.interrupt();
    expect(socket.messages).toEqual([{ type: "ack" }, { type: "interrupt" }]);
    expect(player.bufferSources[1]!.stop).toHaveBeenCalledTimes(1);
    expect(player.bufferSources[0]!.stop).toHaveBeenCalledTimes(0); // already finished and acknowledged
    expect(handlers.onInterrupted).not.toHaveBeenCalled(); // a local barge-in is sent to the provider, not reported back as a provider event
    socket.deliver({ kind: "interrupted" });
    expect(handlers.onInterrupted).toHaveBeenCalledTimes(1);
    audio.hangUp();
  });

  it("passes explicit playback overrides through to the shared gain and compressor", async () => {
    const harness = await startHarness({ playback: { enabled: true, gainDb: 12, thresholdDb: -10, kneeDb: 3, ratio: 4, attackSeconds: 0.01, releaseSeconds: 0.2 } });
    await harness.connectMicrophone();
    harness.socket.deliverBinary(Int16Array.from([1000, -1000]));
    const { player } = harness;
    expect(player.gainNodes.length).toBe(1);
    expect(player.gainNodes[0]!.gain.value).toBeCloseTo(10 ** (12 / 20), 8);
    const limiter = player.compressors[0]!;
    expect(limiter.threshold.value).toBe(-10);
    expect(limiter.knee.value).toBe(3);
    expect(limiter.ratio.value).toBe(4);
    expect(limiter.attack.value).toBeCloseTo(0.01, 8);
    expect(limiter.release.value).toBeCloseTo(0.2, 8);
    harness.audio.hangUp();
  });

  it("keeps direct playback when enhancement is disabled or the compressor is unavailable", async () => {
    for (const options of [{ playback: { enabled: false } }, { withCompressor: false }]) {
      const harness = await startHarness(options);
      await harness.connectMicrophone();
      harness.socket.deliverBinary(Int16Array.from([1234, -2345]));
      const { player } = harness;
      expect(player.gainNodes.length).toBe(0); // never apply an ungated boost
      expect(player.compressors.length).toBe(0);
      expect(player.bufferSources.length).toBe(1);
      expect(player.edges).toEqual([{ from: player.bufferSources[0], to: player.destination, kind: "buffer-source" }]);
      expect(Array.from(player.buffers[0]!.data)).toEqual(Array.from(toFloat32(Int16Array.from([1234, -2345]))));
      harness.socket.deliverBinary(Int16Array.from([100]));
      expect(player.bufferSources[1]!.connect).toHaveBeenCalledWith(player.destination);
      harness.audio.hangUp();
    }
  });

  it("falls back to direct playback if wiring the limiter throws, without leaking a half-built graph", async () => {
    const harness = await startHarness({ failAtCompressor: true });
    await harness.connectMicrophone();
    harness.socket.deliverBinary(Int16Array.from([100, 200]));
    const { player, socket } = harness;
    expect(player.gainNodes.length).toBe(1);
    expect(player.compressors.length).toBe(1);
    expect(player.gainNodes[0]!.disconnect).toHaveBeenCalledTimes(1);
    expect(player.compressors[0]!.disconnect).toHaveBeenCalledTimes(1);
    expect(player.bufferSources[0]!.connect).toHaveBeenCalledWith(player.destination);
    socket.deliverBinary(Int16Array.from([300, 400]));
    expect(player.gainNodes.length).toBe(1); // the fallback is cached too
    expect(player.bufferSources[1]!.connect).toHaveBeenCalledWith(player.destination);
    expect(Array.from(player.buffers[1]!.data)).toEqual(Array.from(toFloat32(Int16Array.from([300, 400]))));
    harness.audio.hangUp();
  });
});

function socketFactoryUrl(factory: ReturnType<typeof vi.fn>): string {
  return String(factory.mock.calls[0]?.[0] ?? "");
}

import { domesticBridgeUrl, toFloat32, toPcm16 } from "./live-domestic-call";

describe("PCM for a China-hosted call", () => {
  it("turns float samples into signed 16-bit bytes and back", () => {
    const pcm = toPcm16(new Float32Array([0, 0.5, -0.5, 1, -1]));
    expect(Array.from(pcm)).toEqual([0, Math.round(0.5 * 0x7fff), Math.round(-0.5 * 0x8000), 0x7fff, -0x8000]);
    const back = toFloat32(pcm);
    expect(back.length).toBe(5);
    expect(back[0]).toBe(0);
    expect(back[1]).toBeCloseTo(0.5, 3);
  });

  it("clamps rather than wrapping a loud sample", () => {
    expect(Array.from(toPcm16(new Float32Array([2, -2])))).toEqual([0x7fff, -0x8000]);
  });

  it("keeps an empty buffer empty", () => {
    expect(toPcm16(new Float32Array(0)).length).toBe(0);
    expect(toFloat32(new Int16Array(0)).length).toBe(0);
  });
});

describe("the bridge address", () => {
  it("points at the same origin's audio channel with the bot and chat", () => {
    const url = new URL(domesticBridgeUrl({ botId: "bot1", threadId: "t1" }, "/api/live/domestic"));
    expect(url.pathname).toBe("/api/live/domestic");
    expect(url.searchParams.get("botId")).toBe("bot1");
    expect(url.searchParams.get("threadId")).toBe("t1");
    expect(url.protocol).toBe("ws:");
  });
});

describe("starting the audio of a China-hosted call", () => {
  function fakeContext(state: AudioContextState, resume: () => Promise<void>) {
    const node = { connect() {}, disconnect() {}, start() {}, stop() {}, onended: null as null | (() => void) };
    return {
      state,
      currentTime: 0,
      sampleRate: 16_000,
      destination: {},
      resume,
      close: async () => {},
      createBuffer: () => ({ copyToChannel() {}, duration: 0 }),
      createBufferSource: () => node,
      createGain: () => ({ connect() {}, gain: { value: 0 } }),
      createMediaStreamSource: () => ({ connect() {}, disconnect() {} }),
      createScriptProcessor: () => ({ connect() {}, disconnect() {}, onaudioprocess: null }),
    } as unknown as AudioContext;
  }

  class FakeSocket {
    static readonly OPEN = 1;
    readyState = 0;
    binaryType = "arraybuffer";
    onmessage: ((event: { data: unknown }) => void) | null = null;
    onerror: (() => void) | null = null;
    onclose: (() => void) | null = null;
    readonly sent: unknown[] = [];
    send(data: unknown) { this.sent.push(data); }
    close() { this.readyState = 3; }
    deliver(message: unknown) { this.onmessage?.({ data: JSON.stringify(message) }); }
  }

  it("resumes the suspended player when the provider is ready", async () => {
    const { openDomesticAudio } = await import("./live-domestic-call");
    const resume = vi.fn(async () => {});
    const socket = new FakeSocket();
    const audio = await openDomesticAudio(
      { botId: "bot1", threadId: "t1" },
      { onReady() {}, onCaption() {}, onInterrupted() {}, onEnded() {} },
      {
        socket: () => socket as unknown as WebSocket,
        audioContext: () => fakeContext("suspended", resume),
        getUserMedia: async () => ({ getTracks: () => [] }) as unknown as MediaStream,
      },
    );
    socket.readyState = FakeSocket.OPEN;
    socket.deliver({ kind: "ready", provider: "MOSS-Live", inputRate: 16_000, outputRate: 48_000 });
    await Promise.resolve();
    await Promise.resolve();
    expect(resume).toHaveBeenCalled();
    audio.hangUp();
  });
});
