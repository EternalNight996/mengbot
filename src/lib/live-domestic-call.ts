// The page's half of a China-hosted Live call: microphone audio goes up the local bridge socket,
// the provider's speech comes back as PCM and is played as it arrives. Nothing here holds a key:
// the server opens the vendor connection and only audio and captions cross this socket.

export interface DomesticAudioInfo {
  provider: string;
  inputRate: number;
  outputRate: number;
}

export interface DomesticAudioHandlers {
  onReady(info: DomesticAudioInfo): void;
  onCaption(role: "user" | "assistant", text: string): void;
  onInterrupted(): void;
  onEnded(reason: string): void;
  /** Something the call should say about itself while it stays open: silent reception, for one. */
  onNotice?(text: string): void;
}

export interface DomesticAudio {
  /** Microphone audio stops going up while muted; the provider keeps the session open. */
  mute(muted: boolean): void;
  /** The person interrupted: drop what is queued and tell the provider. */
  interrupt(): void;
  /** Downlink playback gain only (never microphone capture): clamped to the safe range. */
  setPlaybackGain(gain: number): void;
  hangUp(): void;
}

export interface DomesticAudioDeps {
  getUserMedia?(constraints: MediaStreamConstraints): Promise<MediaStream>;
  audioContext?(options?: AudioContextOptions): AudioContext;
  socket?(url: string): WebSocket;
  /** Where the bridge lives; the same origin as the page by default. */
  path?: string;
  /** Downlink playback gain. Default 1.6 (~+4.1 dB), clamped to [0.5, 2]. */
  playbackGain?: number;
}

/** Conservative playback boost for the quiet downlink. Upstream still applies its own loudness setting. */
export const PLAYBACK_GAIN_DEFAULT = 1.6;
export const PLAYBACK_GAIN_MIN = 0.5;
export const PLAYBACK_GAIN_MAX = 2;
/** DynamicsCompressor settings used as a safety limiter after the playback gain, before the destination. */
export const PLAYBACK_LIMITER = Object.freeze({ threshold: -8, knee: 6, ratio: 12, attack: 0.003, release: 0.25 });

export function normalizePlaybackGain(value: unknown): number {
  if (value === undefined || value === null) return PLAYBACK_GAIN_DEFAULT;
  const gain = Number(value);
  if (!Number.isFinite(gain)) return PLAYBACK_GAIN_DEFAULT;
  return Math.min(PLAYBACK_GAIN_MAX, Math.max(PLAYBACK_GAIN_MIN, gain));
}

/** Float samples to the signed 16-bit little-endian bytes both protocols carry. */
export function toPcm16(samples: Float32Array): Int16Array<ArrayBuffer> {
  const out = new Int16Array(new ArrayBuffer(samples.length * 2));
  for (let index = 0; index < samples.length; index++) {
    const clamped = Math.max(-1, Math.min(1, samples[index]!));
    out[index] = Math.round(clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff);
  }
  return out;
}

/** Signed 16-bit PCM back to float samples the player takes. */
export function toFloat32(bytes: Int16Array): Float32Array<ArrayBuffer> {
  const out = new Float32Array(new ArrayBuffer(bytes.length * 4));
  for (let index = 0; index < bytes.length; index++) out[index] = bytes[index]! / 0x8000;
  return out;
}

export function domesticBridgeUrl(target: { botId: string; threadId: string }, path = "/api/live/domestic"): string {
  const base = typeof location === "undefined" ? "ws://127.0.0.1" : `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}`;
  const query = new URLSearchParams({ botId: target.botId, threadId: target.threadId });
  return `${base}${path}?${query.toString()}`;
}

/** Opens the call: one socket to the server, one microphone, one player. */
export async function openDomesticAudio(
  target: { botId: string; threadId: string },
  handlers: DomesticAudioHandlers,
  deps: DomesticAudioDeps = {},
): Promise<DomesticAudio> {
  const socket = (deps.socket ?? ((url: string) => new WebSocket(url)))(domesticBridgeUrl(target, deps.path));
  socket.binaryType = "arraybuffer";
  let inputRate = 16_000;
  let outputRate = 24_000;
  let muted = false;
  let finished = false;
  // What a failed call can say about itself: a notice with the stage beats a silent dead line.
  let stage = "opening the connection";
  let sentFrames = 0;
  let receivedBytes = 0;
  const where = () => `${stage} (sent ${sentFrames} · heard ${receivedBytes} bytes)`;

  const makeContext = deps.audioContext ?? ((options?: AudioContextOptions) => new AudioContext(options));
  const player = makeContext();
  // Downlink playback only: every remote PCM chunk runs through this gain, then a compressor used as a
  // safety limiter, then the speakers. The capture context's silent sink below is a different GainNode and is
  // never touched by playback settings; uplink samples are read before that sink and stay unchanged.
  const playbackGain = player.createGain();
  playbackGain.gain.value = normalizePlaybackGain(deps.playbackGain);
  let playbackLimiter: DynamicsCompressorNode | null = null;
  if (typeof player.createDynamicsCompressor === "function") {
    playbackLimiter = player.createDynamicsCompressor();
    playbackLimiter.threshold.value = PLAYBACK_LIMITER.threshold;
    playbackLimiter.knee.value = PLAYBACK_LIMITER.knee;
    playbackLimiter.ratio.value = PLAYBACK_LIMITER.ratio;
    playbackLimiter.attack.value = PLAYBACK_LIMITER.attack;
    playbackLimiter.release.value = PLAYBACK_LIMITER.release;
    playbackGain.connect(playbackLimiter);
    playbackLimiter.connect(player.destination);
  } else {
    playbackGain.connect(player.destination);
  }
  // A page that opens a call without a gesture gets a suspended context: no microphone frames and no sound.
  // Resume whenever the platform allows it, and again on the next pointer or key press.
  const wake = (context: AudioContext | null | undefined) => {
    if (!context || context.state !== "suspended") return;
    void Promise.resolve(context.resume?.()).catch(() => undefined);
  };
  const wakeAll = () => {
    wake(player);
    wake(capture ?? undefined);
  };
  let nextAt = player.currentTime;
  const playing = new Set<AudioBufferSourceNode>();
  let microphone: MediaStream | null = null;
  let capture: AudioContext | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let processor: ScriptProcessorNode | null = null;
  const silence = () => {
    for (const node of playing) { try { node.stop(); } catch { /* already stopped */ } }
    playing.clear();
    nextAt = player.currentTime;
  };

  const play = (pcm: Int16Array) => {
    if (!pcm.length) return;
    receivedBytes += pcm.length * 2;
    const buffer = player.createBuffer(1, pcm.length, outputRate);
    buffer.copyToChannel(toFloat32(pcm), 0);
    const node = player.createBufferSource();
    node.buffer = buffer;
    node.connect(playbackGain);
    const startAt = Math.max(player.currentTime + 0.02, nextAt);
    node.start(startAt);
    nextAt = startAt + buffer.duration;
    playing.add(node);
    node.onended = () => {
      playing.delete(node);
      if (finished || socket.readyState !== socket.OPEN) return;
      // The provider frees a reply once it has been heard, so acknowledge after it plays.
      socket.send(JSON.stringify({ type: "ack" }));
    };
  };

  const startMicrophone = async () => {
    stage = "asking for the microphone";
    const getUserMedia = deps.getUserMedia ?? ((constraints: MediaStreamConstraints) => navigator.mediaDevices.getUserMedia(constraints));
    microphone = await getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    stage = "recording the microphone";
    capture = makeContext({ sampleRate: inputRate });
    await Promise.resolve(capture.resume?.()).catch(() => undefined);
    if (capture.sampleRate !== inputRate) {
      // The platform refused the rate: the bridge takes 16 kHz, so keep the platform's and let it be.
      inputRate = capture.sampleRate;
    }
    source = capture.createMediaStreamSource(microphone);
    processor = capture.createScriptProcessor(4096, 1, 1);
    processor.onaudioprocess = (event) => {
      if (muted || finished || socket.readyState !== socket.OPEN) return;
      const pcm = toPcm16(event.inputBuffer.getChannelData(0));
      if (pcm.length) { socket.send(pcm.buffer); sentFrames += 1; }
    };
    source.connect(processor);
    // A processor node only runs while it reaches the destination; a silent gain keeps it alive unheard.
    const sink = capture.createGain();
    sink.gain.value = 0;
    processor.connect(sink);
    sink.connect(capture.destination);
  };

  socket.onmessage = (event: MessageEvent) => {
    if (finished) return;
    if (event.data instanceof ArrayBuffer) { play(new Int16Array(event.data)); return; }
    if (typeof event.data !== "string") return;
    let message: { kind?: unknown; provider?: unknown; inputRate?: unknown; outputRate?: unknown; role?: unknown; text?: unknown; reason?: unknown };
    try { message = JSON.parse(event.data); } catch { return; }
    if (message.kind === "ready") {
      stage = "connected, waiting for a reply";
      outputRate = Number(message.outputRate) || outputRate;
      inputRate = Number(message.inputRate) || inputRate;
      // A call that connects and then hears nothing must say so, or it looks like a dead line.
      setTimeout(() => {
        if (finished || receivedBytes > 0) return;
        handlers.onNotice?.(`连上了，但 25 秒内没有收到任何语音（上行已发 ${sentFrames} 帧，${muted ? "麦克风静音中" : "麦克风开着"}）`);
      }, 25_000).unref?.();
      wakeAll();
      handlers.onReady({ provider: String(message.provider ?? ""), inputRate, outputRate });
      void startMicrophone().catch((error: unknown) => {
        finished = true;
        handlers.onEnded(error instanceof Error ? error.message : String(error));
      });
    } else if (message.kind === "transcript") {
      handlers.onCaption(message.role === "user" ? "user" : "assistant", String(message.text ?? ""));
    } else if (message.kind === "interrupted") {
      silence();
      handlers.onInterrupted();
    } else if (message.kind === "ended") {
      finished = true;
      handlers.onEnded(`${String(message.reason ?? "The provider ended the call.")} — ${where()}`);
    }
  };
  socket.onerror = () => {
    if (finished) return;
    finished = true;
    handlers.onEnded(`The call's audio connection failed — ${where()}`);
  };
  // Browsers only start a suspended context from inside a gesture.
  if (typeof window !== "undefined") {
    window.addEventListener("pointerdown", wakeAll);
    window.addEventListener("keydown", wakeAll);
  }

  const shutdown = () => {
    finished = true;
    if (typeof window !== "undefined") {
      window.removeEventListener("pointerdown", wakeAll);
      window.removeEventListener("keydown", wakeAll);
    }
    // Hang-up and a dropped socket both pass here: remote playback and microphone capture are released.
    silence();
    for (const track of microphone?.getTracks() ?? []) track.stop();
    microphone = null;
    processor?.disconnect();
    source?.disconnect();
    try { playbackGain.disconnect(); } catch { /* already disconnected */ }
    try { playbackLimiter?.disconnect(); } catch { /* already disconnected */ }
    void capture?.close().catch(() => undefined);
    void player.close().catch(() => undefined);
  };
  socket.onclose = () => {
    if (finished) { shutdown(); return; }
    finished = true;
    shutdown();
    handlers.onEnded(`The call ended — ${where()}`);
  };

  return {
    mute(next: boolean) {
      muted = next;
    },
    interrupt() {
      silence();
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify({ type: "interrupt" }));
    },
    setPlaybackGain(next: number) {
      const value = normalizePlaybackGain(next);
      const param = playbackGain.gain;
      if (typeof param.setTargetAtTime === "function") param.setTargetAtTime(value, player.currentTime, 0.015);
      else param.value = value;
    },
    hangUp() {
      if (finished) return;
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify({ type: "close" }));
      finished = true;
      shutdown();
      try { socket.close(1000, "hung up"); } catch { /* already gone */ }
    },
  };
}
