// The page's half of a China-hosted Live call: microphone audio goes up the local bridge socket,
// the provider's speech comes back as PCM and is played as it arrives. Nothing here holds a key:
// the server opens the vendor connection and only audio and captions cross this socket.

import {
  MAX_PENDING_UPLINK_FRAMES,
  Pcm16FramePacketizer,
  StreamingLinearResampler,
  UPLINK_FRAME_MS,
  UplinkFramePacer,
  dbToLinearGain,
  resolvePlaybackSettings,
  uplinkFrameBytes,
  type DomesticPlaybackSettings,
} from "./live-audio-dsp";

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
  hangUp(): void;
}

export interface DomesticAudioDeps {
  getUserMedia?(constraints: MediaStreamConstraints): Promise<MediaStream>;
  audioContext?(options?: AudioContextOptions): AudioContext;
  socket?(url: string): WebSocket;
  /** Where the bridge lives; the same origin as the page by default. */
  path?: string;
  /** Optional downlink level overrides. Omitted values use the conservative defaults in live-audio-dsp. */
  playback?: DomesticPlaybackSettings;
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

function announcedRate(value: unknown, fallback: number): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? Math.round(numeric) : fallback;
}

/** Opens the call: one socket to the server, one microphone, one player. */
export async function openDomesticAudio(
  target: { botId: string; threadId: string },
  handlers: DomesticAudioHandlers,
  deps: DomesticAudioDeps = {},
): Promise<DomesticAudio> {
  const socket = (deps.socket ?? ((url: string) => new WebSocket(url)))(domesticBridgeUrl(target, deps.path));
  socket.binaryType = "arraybuffer";
  // inputRate is the provider-facing protocol rate, never the capture hardware's rate. Capture is resampled to it.
  let inputRate = 16_000;
  let outputRate = 24_000;
  let muted = false;
  let providerReady = false;
  let finished = false;
  let shutDown = false;
  let microphoneStarted = false;
  // What a failed call can say about itself: a notice with the stage beats a silent dead line.
  let stage = "opening the connection";
  let sentFrames = 0;
  let receivedBytes = 0;
  const where = () => `${stage} (sent ${sentFrames} · heard ${receivedBytes} bytes)`;

  const makeContext = deps.audioContext ?? ((options?: AudioContextOptions) => new AudioContext(options));
  const player = makeContext();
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
  let muteSink: GainNode | null = null;
  let noticeTimer: ReturnType<typeof setTimeout> | null = null;
  let resampler: StreamingLinearResampler | null = null;
  let packetizer: Pcm16FramePacketizer | null = null;
  let uplink: UplinkFramePacer | null = null;

  // One optional loudness stage per player, shared by every assistant chunk so its gain detector stays continuous.
  // source -> leveling gain -> compressor acting as a soft limiter -> destination.
  const playbackLevels = resolvePlaybackSettings(deps.playback);
  const playbackNodes: AudioNode[] = [];
  let playbackInput: AudioNode | null = null;
  const playbackInputNode = (): AudioNode => {
    if (playbackInput) return playbackInput;
    const destination = player.destination;
    if (playbackLevels.enabled && typeof player.createGain === "function" && typeof player.createDynamicsCompressor === "function") {
      try {
        const leveling = player.createGain();
        leveling.gain.value = dbToLinearGain(playbackLevels.gainDb);
        const limiter = player.createDynamicsCompressor();
        limiter.threshold.value = playbackLevels.thresholdDb;
        limiter.knee.value = playbackLevels.kneeDb;
        limiter.ratio.value = playbackLevels.ratio;
        limiter.attack.value = playbackLevels.attackSeconds;
        limiter.release.value = playbackLevels.releaseSeconds;
        // Track both before wiring, so a throw halfway through is undone by the catch below.
        playbackNodes.push(leveling, limiter);
        leveling.connect(limiter);
        limiter.connect(destination);
        playbackInput = leveling;
        return playbackInput;
      } catch {
        // Never trade the call's audio for a failed enhancement: undo partial wiring and use the legacy path.
        for (const node of playbackNodes) { try { node.disconnect(); } catch { /* already detached */ } }
        playbackNodes.length = 0;
      }
    }
    playbackInput = destination;
    return playbackInput;
  };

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
    node.connect(playbackInputNode());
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

  const stopMicrophone = (stream: MediaStream | null) => {
    for (const track of stream?.getTracks() ?? []) { try { track.stop(); } catch { /* already stopped */ } }
  };
  const disconnectQuietly = (node: { disconnect?(): void } | null | undefined) => {
    try { node?.disconnect?.(); } catch { /* already detached */ }
  };
  const closeQuietly = (context: AudioContext | null | undefined) => {
    if (!context) return;
    try { void Promise.resolve(context.close?.()).catch(() => undefined); } catch { /* already closed */ }
  };

  const startMicrophone = async () => {
    stage = "asking for the microphone";
    const getUserMedia = deps.getUserMedia ?? ((constraints: MediaStreamConstraints) => navigator.mediaDevices.getUserMedia(constraints));
    const stream = await getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    if (finished) { stopMicrophone(stream); return; }
    microphone = stream;
    stage = "recording the microphone";
    const captureContext = makeContext({ sampleRate: inputRate });
    capture = captureContext;
    await Promise.resolve(captureContext.resume?.()).catch(() => undefined);
    if (finished) return;
    const actualCaptureRate = Number.isInteger(captureContext.sampleRate) && captureContext.sampleRate > 0 ? captureContext.sampleRate : inputRate;
    // The context may refuse the requested rate. Keep the protocol rate and convert the hardware rate to it.
    resampler = new StreamingLinearResampler(actualCaptureRate, inputRate);
    packetizer = new Pcm16FramePacketizer(uplinkFrameBytes(inputRate));
    uplink = new UplinkFramePacer({
      intervalMs: UPLINK_FRAME_MS,
      maxPendingFrames: MAX_PENDING_UPLINK_FRAMES,
      send: (frame) => {
        if (finished || muted || socket.readyState !== socket.OPEN) return false;
        socket.send(frame.buffer);
        sentFrames += 1;
        return true;
      },
    });
    source = captureContext.createMediaStreamSource(microphone);
    processor = captureContext.createScriptProcessor(512, 1, 1);
    processor.onaudioprocess = (event) => {
      if (muted || finished || !resampler || !packetizer || !uplink || socket.readyState !== socket.OPEN) return;
      const resampled = resampler.process(event.inputBuffer.getChannelData(0));
      const frames = packetizer.push(toPcm16(resampled));
      if (frames.length) uplink.enqueue(frames);
    };
    source.connect(processor);
    // A processor node only runs while it reaches the destination; a silent gain keeps it alive unheard.
    muteSink = captureContext.createGain();
    muteSink.gain.value = 0;
    processor.connect(muteSink);
    muteSink.connect(captureContext.destination);
    if (muted) uplink.pause(); else uplink.start();
  };

  const armSilenceNotice = () => {
    if (noticeTimer !== null) clearTimeout(noticeTimer);
    // A call that connects and then hears nothing must say so, or it looks like a dead line.
    noticeTimer = setTimeout(() => {
      noticeTimer = null;
      if (finished || receivedBytes > 0) return;
      handlers.onNotice?.(`连上了，但 25 秒内没有收到任何语音（上行已发 ${sentFrames} 帧，${muted ? "麦克风静音中" : "麦克风开着"}）`);
    }, 25_000);
    (noticeTimer as unknown as { unref?: () => void }).unref?.();
  };

  socket.onmessage = (event: MessageEvent) => {
    if (finished) return;
    if (event.data instanceof ArrayBuffer) { play(new Int16Array(event.data)); return; }
    if (typeof event.data !== "string") return;
    let message: { kind?: unknown; provider?: unknown; inputRate?: unknown; outputRate?: unknown; role?: unknown; text?: unknown; reason?: unknown };
    try { message = JSON.parse(event.data); } catch { return; }
    if (message.kind === "ready") {
      stage = "connected, waiting for a reply";
      outputRate = announcedRate(message.outputRate, outputRate);
      // The first ready negotiates the uplink rate. Later ready frames cannot retune an already-running encoder.
      if (!microphoneStarted) inputRate = announcedRate(message.inputRate, inputRate);
      // Mute can be chosen while the provider is still opening. Tell the provider once it is listening.
      if (!providerReady) {
        providerReady = true;
        if (muted && socket.readyState === socket.OPEN) socket.send(JSON.stringify({ type: "mute", muted: true }));
      }
      armSilenceNotice();
      wakeAll();
      handlers.onReady({ provider: String(message.provider ?? ""), inputRate, outputRate });
      if (microphoneStarted) return;
      microphoneStarted = true;
      void startMicrophone().catch((error: unknown) => {
        if (finished) return;
        const reason = error instanceof Error ? error.message : String(error);
        shutdown();
        try { socket.close(1000, "microphone unavailable"); } catch { /* already gone */ }
        handlers.onEnded(reason);
      });
    } else if (message.kind === "transcript") {
      handlers.onCaption(message.role === "user" ? "user" : "assistant", String(message.text ?? ""));
    } else if (message.kind === "interrupted") {
      silence();
      handlers.onInterrupted();
    } else if (message.kind === "ended") {
      if (finished) return;
      const reason = `${String(message.reason ?? "The provider ended the call.")} — ${where()}`;
      shutdown();
      handlers.onEnded(reason);
    }
  };
  socket.onerror = () => {
    if (finished) return;
    const reason = `The call's audio connection failed — ${where()}`;
    shutdown();
    try { socket.close(); } catch { /* already gone */ }
    handlers.onEnded(reason);
  };
  // Browsers only start a suspended context from inside a gesture.
  if (typeof window !== "undefined") {
    window.addEventListener("pointerdown", wakeAll);
    window.addEventListener("keydown", wakeAll);
  }

  /** Release every resource exactly once, whether the call ended normally, failed, or was hung up. */
  const shutdown = () => {
    if (shutDown) return;
    shutDown = true;
    finished = true;
    if (typeof window !== "undefined") {
      window.removeEventListener("pointerdown", wakeAll);
      window.removeEventListener("keydown", wakeAll);
    }
    if (noticeTimer !== null) { clearTimeout(noticeTimer); noticeTimer = null; }
    uplink?.stop();
    packetizer?.reset();
    resampler?.reset();
    silence();
    stopMicrophone(microphone);
    microphone = null;
    if (processor) processor.onaudioprocess = null;
    disconnectQuietly(processor);
    disconnectQuietly(source);
    disconnectQuietly(muteSink);
    processor = null;
    source = null;
    muteSink = null;
    closeQuietly(capture);
    capture = null;
    for (const node of playbackNodes) disconnectQuietly(node);
    playbackNodes.length = 0;
    playbackInput = null;
    closeQuietly(player);
  };
  socket.onclose = () => {
    if (finished) { shutdown(); return; }
    const reason = `The call ended — ${where()}`;
    shutdown();
    handlers.onEnded(reason);
  };

  return {
    mute(next: boolean) {
      if (finished || next === muted) return;
      muted = next;
      // Seeduplex ends a call whose microphone goes silent without a mute commit; other providers ignore the control.
      if (providerReady && socket.readyState === socket.OPEN) socket.send(JSON.stringify({ type: "mute", muted: next }));
      if (next) {
        uplink?.pause();
      } else {
        uplink?.resume();
      }
      // Never let a partial pre-mute or pre-resume frame bridge into the next unmuted stretch.
      resampler?.reset();
      packetizer?.reset();
    },
    interrupt() {
      silence();
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify({ type: "interrupt" }));
    },
    hangUp() {
      if (finished) return;
      try {
        if (socket.readyState === socket.OPEN) socket.send(JSON.stringify({ type: "close" }));
      } catch { /* closing anyway */ }
      shutdown();
      try { socket.close(1000, "hung up"); } catch { /* already gone */ }
    },
  };
}
