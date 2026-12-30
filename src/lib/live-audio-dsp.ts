// Pure audio plumbing for the page half of a China-hosted Live call.
// Nothing here touches the DOM or a socket, so the timing and sample math can be tested directly.

/** Provider-facing microphone audio is sent in 20 ms PCM16 frames. */
export const UPLINK_FRAME_MS = 20;

/** At most 100 ms waits for a timer tick. Older microphone frames are dropped rather than building latency. */
export const MAX_PENDING_UPLINK_FRAMES = 5;

const EMPTY_AUDIO = new Float32Array(0);

function assertSampleRate(value: number, name: string): void {
  if (!Number.isInteger(value) || value <= 0) throw new RangeError(`${name} must be a positive integer sample rate`);
}

/**
 * Streaming linear interpolation from a capture context's actual rate to the rate the provider declared.
 * The fractional position lives across calls to process(), so block boundaries neither reset the phase nor
 * accumulate rounding drift. Integer arithmetic is used for the phase. Output covers positions from the
 * first sample through the last input sample; no synthetic samples are appended after the stream ends.
 */
export class StreamingLinearResampler {
  readonly inputRate: number;
  readonly outputRate: number;
  // Position of the next output, measured in units of 1/outputRate input samples relative to the next block.
  private nextNumerator = 0;
  private hasLastSample = false;
  private lastSample = 0;

  constructor(inputRate: number, outputRate: number) {
    assertSampleRate(inputRate, "inputRate");
    assertSampleRate(outputRate, "outputRate");
    this.inputRate = inputRate;
    this.outputRate = outputRate;
  }

  /** Forget the previous block. The next process() call starts a new, independent stream. */
  reset(): void {
    this.nextNumerator = 0;
    this.hasLastSample = false;
    this.lastSample = 0;
  }

  /** Resample one capture block. The returned array is exactly the samples produced by this block. */
  process(samples: Float32Array): Float32Array<ArrayBuffer> {
    const inputLength = samples.length;
    if (inputLength === 0) return EMPTY_AUDIO.slice();
    const denominator = this.outputRate;
    let capacity = Math.max(4, Math.ceil((inputLength * this.outputRate) / this.inputRate) + 4);
    let output = new Float32Array(capacity);
    let written = 0;
    let position = this.nextNumerator;
    for (;;) {
      const leftIndex = Math.floor(position / denominator);
      const fraction = position - leftIndex * denominator;
      const rightIndex = fraction === 0 ? leftIndex : leftIndex + 1;
      // A fractional position at the final sample needs the first sample of the next block.
      if (rightIndex >= inputLength) break;
      let left: number;
      if (leftIndex >= 0) left = samples[leftIndex]!;
      else if (leftIndex === -1 && this.hasLastSample) left = this.lastSample;
      else break; // Only reachable with a corrupted internal phase.
      const value = fraction === 0 ? left : left + (samples[rightIndex]! - left) * (fraction / denominator);
      if (written === capacity) {
        const grown = new Float32Array(capacity * 2);
        grown.set(output);
        output = grown;
        capacity *= 2;
      }
      output[written++] = value;
      position += this.inputRate;
    }
    this.nextNumerator = position - inputLength * denominator;
    this.lastSample = samples[inputLength - 1]!;
    this.hasLastSample = true;
    return output.slice(0, written);
  }
}

/** Number of PCM16 samples in one provider-facing frame at a sample rate. */
export function uplinkFrameSamples(inputRate: number, frameMs = UPLINK_FRAME_MS): number {
  assertSampleRate(inputRate, "inputRate");
  if (!Number.isFinite(frameMs) || frameMs <= 0) throw new RangeError("frameMs must be positive");
  return Math.round((inputRate * frameMs) / 1000);
}

/** Bytes in one frame. At 16 kHz a 20 ms frame is 320 samples, i.e. 640 bytes. */
export function uplinkFrameBytes(inputRate: number, frameMs = UPLINK_FRAME_MS): number {
  return uplinkFrameSamples(inputRate, frameMs) * 2;
}

/** A complete frame always owns a buffer of exactly the configured size. */
export type PcmFrame = Uint8Array<ArrayBuffer>;

/**
 * Cuts a stream of signed PCM16 samples into fixed-size little-endian frames. Incomplete frames wait for the
 * next push. flush() emits the final partial frame once, zero-padded so every frame keeps its fixed size.
 */
export class Pcm16FramePacketizer {
  readonly frameBytes: number;
  private readonly frame: PcmFrame;
  private filled = 0;

  constructor(frameBytes: number) {
    if (!Number.isInteger(frameBytes) || frameBytes < 2 || frameBytes % 2 !== 0) {
      throw new RangeError("frameBytes must be a positive even integer");
    }
    this.frameBytes = frameBytes;
    this.frame = new Uint8Array(frameBytes);
  }

  /** Bytes held in the not-yet-complete frame. */
  get pendingBytes(): number { return this.filled; }

  /** Append mono PCM16 samples. Caller keeps ownership of the input; returned frames are independent copies. */
  push(samples: Int16Array): PcmFrame[] {
    const frames: PcmFrame[] = [];
    for (let index = 0; index < samples.length; index++) {
      const sample = samples[index]!;
      this.frame[this.filled++] = sample & 0xff;
      this.frame[this.filled++] = (sample >>> 8) & 0xff;
      if (this.filled === this.frameBytes) {
        const complete = new Uint8Array(this.frameBytes);
        complete.set(this.frame);
        frames.push(complete);
        this.filled = 0;
      }
    }
    return frames;
  }

  /** Finish the stream: zero-fill and return a trailing partial frame, or null when already aligned. */
  flush(): PcmFrame | null {
    if (this.filled === 0) return null;
    const complete = new Uint8Array(this.frameBytes);
    complete.set(this.frame.subarray(0, this.filled));
    this.filled = 0;
    return complete;
  }

  /** Discard a partial frame without emitting it (mute, resume, hang-up). */
  reset(): void { this.filled = 0; }
}

export interface UplinkTimerApi {
  setInterval(callback: () => void, intervalMs: number): unknown;
  clearInterval(handle: unknown): void;
}

const defaultTimerApi: UplinkTimerApi = {
  setInterval(callback, intervalMs) {
    const handle = globalThis.setInterval(callback, intervalMs);
    // Browser timers are numbers and have no unref; Node timers do. Cleanup is always explicit in stop()/pause().
    (handle as unknown as { unref?: () => void }).unref?.();
    return handle;
  },
  clearInterval(handle) {
    globalThis.clearInterval(handle as ReturnType<typeof setInterval>);
  },
};

export interface UplinkFramePacerOptions {
  /** Deliver one frame. Return false or throw if the transport did not accept it; it is then not counted as sent. */
  send(frame: PcmFrame): boolean | void;
  /** Time between ticks, 20 ms by default. */
  intervalMs?: number;
  /** Bounded FIFO depth, 5 frames by default. Overflow drops the oldest frames, never growing without bound. */
  maxPendingFrames?: number;
  timers?: UplinkTimerApi;
}

/**
 * A bounded queue drained by a timer: one frame per tick, never a burst when capture delivers a large block.
 * pause()/stop() clear the queue and the interval; resume() starts again with only newly captured audio.
 */
export class UplinkFramePacer {
  readonly intervalMs: number;
  readonly maxPendingFrames: number;
  private readonly sendFrame: UplinkFramePacerOptions["send"];
  private readonly timers: UplinkTimerApi;
  private readonly queue: PcmFrame[] = [];
  private timer: unknown = null;
  private paused = false;
  private stopped = false;
  private sent = 0;

  constructor(options: UplinkFramePacerOptions) {
    if (!Number.isFinite(options.intervalMs ?? UPLINK_FRAME_MS) || (options.intervalMs ?? UPLINK_FRAME_MS) <= 0) {
      throw new RangeError("intervalMs must be positive");
    }
    const maxPending = options.maxPendingFrames ?? MAX_PENDING_UPLINK_FRAMES;
    if (!Number.isInteger(maxPending) || maxPending <= 0) throw new RangeError("maxPendingFrames must be a positive integer");
    this.intervalMs = options.intervalMs ?? UPLINK_FRAME_MS;
    this.maxPendingFrames = maxPending;
    this.sendFrame = options.send;
    this.timers = options.timers ?? defaultTimerApi;
  }

  get pendingFrames(): number { return this.queue.length; }
  /** Frames accepted by send() since construction. */
  get sentFrames(): number { return this.sent; }

  /** Begin ticking. Sends nothing until frames are enqueued. */
  start(): void {
    if (this.stopped || this.paused || this.timer !== null) return;
    this.timer = this.timers.setInterval(() => this.tick(), this.intervalMs);
  }

  /** Add captured frames. While paused or finished new frames are ignored. */
  enqueue(frames: Iterable<PcmFrame>): void {
    if (this.paused || this.stopped) return;
    for (const frame of frames) {
      this.queue.push(frame);
      while (this.queue.length > this.maxPendingFrames) this.queue.shift();
    }
  }

  /** Mute: stop the clock, discard queued and in-flight audio, ignore newly captured frames. */
  pause(): void {
    if (this.stopped || this.paused) return;
    this.paused = true;
    this.clearTimer();
    this.queue.length = 0;
  }

  /** Unmute: start a new cadence. Any stale queue is discarded before ticking again. */
  resume(): void {
    if (this.stopped || !this.paused) return;
    this.queue.length = 0;
    this.paused = false;
    this.start();
  }

  /** End of call: idempotent; release the interval and all pending audio. */
  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.paused = false;
    this.clearTimer();
    this.queue.length = 0;
  }

  private clearTimer(): void {
    if (this.timer === null) return;
    this.timers.clearInterval(this.timer);
    this.timer = null;
  }

  private tick(): void {
    if (this.paused || this.stopped) return;
    const frame = this.queue.shift();
    if (!frame) return;
    try {
      if (this.sendFrame(frame) !== false) this.sent += 1;
    } catch {
      // A closing socket can reject send(). The transport's error/close event owns ending the call.
    }
  }
}

// ── Uplink capture: near-field voice gate and microphone gain ────────────────────────────────────────────────

/** Strength of the local near-field voice gate applied to microphone audio before it is sent. */
export type NoiseSuppressionLevel = "off" | "weak" | "standard" | "strong";

/** Selectable strengths. `standard` is the default. */
export const NOISE_SUPPRESSION_LEVELS: readonly NoiseSuppressionLevel[] = Object.freeze(["off", "weak", "standard", "strong"]);
export const DEFAULT_NOISE_SUPPRESSION_LEVEL: NoiseSuppressionLevel = "standard";

/** Accepts only a known level; anything else (missing, wrong type, unknown string) returns `fallback`. */
export function normalizeNoiseSuppressionLevel(value: unknown, fallback: NoiseSuppressionLevel = DEFAULT_NOISE_SUPPRESSION_LEVEL): NoiseSuppressionLevel {
  return typeof value === "string" && (NOISE_SUPPRESSION_LEVELS as readonly string[]).includes(value) ? (value as NoiseSuppressionLevel) : fallback;
}

/** Resolved parameters of one gate strength. Levels are RMS dBFS; attenuation is negative dB. */
export interface NearFieldGateProfile {
  /** Smoothed input level at which a closed gate opens. */
  readonly openThresholdDb: number;
  /** Lower level at which an open gate may close; the gap is hysteresis so speech does not chatter. */
  readonly closeThresholdDb: number;
  /** Gain applied while fully closed (negative dB). Far-field sound is made quiet, not erased. */
  readonly attenuationDb: number;
  /** Smoothing time constant for the gate opening. Short enough to keep word onsets. */
  readonly attackMs: number;
  /** How long the gate stays open after the level falls below the closing threshold. */
  readonly holdMs: number;
  /** Smoothing time constant for the gate closing. Slow so word tails are not chopped. */
  readonly releaseMs: number;
  /** Level-detector rise time constant. Brief clicks barely move an RMS estimate. */
  readonly detectorAttackMs: number;
  /** Level-detector fall time constant. */
  readonly detectorReleaseMs: number;
}

// Thresholds are RMS dBFS of the raw microphone signal. The default (standard) sits below close-talk speech
// and above typical fan/room rumble; strong asks for a louder nearby voice. These are starting points for
// real-device listening tests, not calibrated per-microphone values.
const NEAR_FIELD_GATE_PROFILES: Readonly<Record<Exclude<NoiseSuppressionLevel, "off">, NearFieldGateProfile>> = Object.freeze({
  weak: Object.freeze({ openThresholdDb: -48, closeThresholdDb: -54, attenuationDb: -10, attackMs: 4, holdMs: 80, releaseMs: 120, detectorAttackMs: 4, detectorReleaseMs: 40 }),
  standard: Object.freeze({ openThresholdDb: -38, closeThresholdDb: -44, attenuationDb: -24, attackMs: 8, holdMs: 140, releaseMs: 180, detectorAttackMs: 5, detectorReleaseMs: 60 }),
  strong: Object.freeze({ openThresholdDb: -30, closeThresholdDb: -36, attenuationDb: -40, attackMs: 12, holdMs: 200, releaseMs: 260, detectorAttackMs: 6, detectorReleaseMs: 80 }),
});

/** Parameters for a strength, or null for `off` (the processor is a plain passthrough). Unknown values use the default strength. */
export function nearFieldGateProfile(level: NoiseSuppressionLevel): NearFieldGateProfile | null {
  const normalized = normalizeNoiseSuppressionLevel(level);
  return normalized === "off" ? null : NEAR_FIELD_GATE_PROFILES[normalized];
}

/** One-pole smoothing step for a time constant in milliseconds. */
function smoothingStep(tauMs: number, sampleRate: number): number {
  if (!(tauMs > 0)) return 1;
  return 1 - Math.exp(-1000 / (tauMs * sampleRate));
}

/**
 * Level-threshold noise gate / downward expander for near-field speech. It estimates the short-term RMS of
 * the raw microphone signal, opens when that level reaches the profile's open threshold, stays open through
 * the hold time and hysteresis band, and otherwise fades to the profile's attenuation. Gain changes are
 * smoothed with one-pole attack/release, so quiet background is faded rather than hard-switched and word
 * onsets and tails are not chopped. RMS detection plus a short attack also blunts brief keyboard transients.
 *
 * `process()` transforms a capture block in place and returns it. It is deterministic and DOM-free so the
 * exact behaviour can be unit-tested; the call pipeline owns one instance per call and feeds every block.
 */
export class NearFieldVoiceGate {
  private level: NoiseSuppressionLevel;
  private profile: NearFieldGateProfile | null = null;
  private readonly sampleRate: number;
  private meanSquare = 0;
  private gain = 1;
  private open = false;
  private holdRemaining = 0;
  private openPower = 0;
  private closePower = 0;
  private floorGain = 1;
  private attackStep = 1;
  private releaseStep = 1;
  private detectorAttackStep = 1;
  private detectorReleaseStep = 1;
  private holdSamples = 0;

  constructor(level: NoiseSuppressionLevel = DEFAULT_NOISE_SUPPRESSION_LEVEL, sampleRate = 48_000) {
    if (!Number.isFinite(sampleRate) || sampleRate <= 0) throw new RangeError("sampleRate must be positive");
    this.sampleRate = sampleRate;
    this.level = normalizeNoiseSuppressionLevel(level);
    this.applyProfile();
  }

  /** The strength currently in use. */
  get currentLevel(): NoiseSuppressionLevel { return this.level; }
  /** Linear gate gain applied to the most recent sample. */
  get currentGain(): number { return this.gain; }
  /** True while the gate is passing the signal at (or fading towards) unity gain. */
  get isOpen(): boolean { return this.open; }

  /** Switch strength mid-call. Changing it resets the envelope so the new threshold starts cleanly; off is a passthrough. */
  setLevel(level: NoiseSuppressionLevel): void {
    const normalized = normalizeNoiseSuppressionLevel(level, this.level);
    if (normalized === this.level) return;
    this.level = normalized;
    this.applyProfile();
  }

  /** Start a fresh stream (mute, resume, teardown): envelope and gain return to the closed state. */
  reset(): void {
    this.meanSquare = 0;
    this.open = false;
    this.holdRemaining = 0;
    this.gain = this.profile ? dbToLinearGain(this.profile.attenuationDb) : 1;
  }

  private applyProfile(): void {
    this.profile = nearFieldGateProfile(this.level);
    const profile = this.profile;
    if (!profile) { this.reset(); return; }
    this.openPower = dbToLinearGain(profile.openThresholdDb) ** 2;
    this.closePower = dbToLinearGain(profile.closeThresholdDb) ** 2;
    this.floorGain = dbToLinearGain(profile.attenuationDb);
    this.attackStep = smoothingStep(profile.attackMs, this.sampleRate);
    this.releaseStep = smoothingStep(profile.releaseMs, this.sampleRate);
    this.detectorAttackStep = smoothingStep(profile.detectorAttackMs, this.sampleRate);
    this.detectorReleaseStep = smoothingStep(profile.detectorReleaseMs, this.sampleRate);
    this.holdSamples = Math.max(0, Math.round((profile.holdMs / 1000) * this.sampleRate));
    this.reset();
  }

  /** Gate one block of mono float samples in place. The same array is returned for convenient chaining. */
  process(samples: Float32Array): Float32Array {
    if (!this.profile) return samples;
    let meanSquare = this.meanSquare;
    let gain = this.gain;
    let open = this.open;
    let holdRemaining = this.holdRemaining;
    const { openPower, closePower, floorGain, attackStep, releaseStep, holdSamples } = this;
    const detectorAttackStep = this.detectorAttackStep;
    const detectorReleaseStep = this.detectorReleaseStep;
    for (let index = 0; index < samples.length; index++) {
      const sample = samples[index]!;
      const power = sample * sample;
      meanSquare += (power - meanSquare) * (power > meanSquare ? detectorAttackStep : detectorReleaseStep);
      if (!open) {
        if (meanSquare >= openPower) { open = true; holdRemaining = holdSamples; }
      } else if (meanSquare >= closePower) {
        holdRemaining = holdSamples;
      } else {
        if (holdRemaining > 0) holdRemaining -= 1;
        if (holdRemaining <= 0) open = false;
      }
      const target = open ? 1 : floorGain;
      gain += (target - gain) * (target > gain ? attackStep : releaseStep);
      samples[index] = sample * gain;
    }
    this.meanSquare = meanSquare;
    this.gain = gain;
    this.open = open;
    this.holdRemaining = holdRemaining;
    return samples;
  }
}

// ── User-facing gain and volume scales ──────────────────────────────────────────────────────────────────────
// Percent values are what sliders and local preferences store; linear values are what audio math consumes.

export const MIC_GAIN_PERCENT_MIN = 50;
export const MIC_GAIN_PERCENT_MAX = 200;
export const MIC_GAIN_PERCENT_DEFAULT = 100;
export const MIC_GAIN_MIN = MIC_GAIN_PERCENT_MIN / 100;
export const MIC_GAIN_MAX = MIC_GAIN_PERCENT_MAX / 100;
export const MIC_GAIN_DEFAULT = MIC_GAIN_PERCENT_DEFAULT / 100;
export const PLAYBACK_VOLUME_PERCENT_MIN = 0;
export const PLAYBACK_VOLUME_PERCENT_MAX = 150;
export const PLAYBACK_VOLUME_PERCENT_DEFAULT = 100;
export const PLAYBACK_VOLUME_MIN = PLAYBACK_VOLUME_PERCENT_MIN / 100;
export const PLAYBACK_VOLUME_MAX = PLAYBACK_VOLUME_PERCENT_MAX / 100;
export const PLAYBACK_VOLUME_DEFAULT = PLAYBACK_VOLUME_PERCENT_DEFAULT / 100;

/** Non-finite input falls back to the neutral default; finite input is clamped to [min, max]. */
function boundedGain(value: number, fallback: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, typeof value === "number" && Number.isFinite(value) ? value : fallback));
}

/** Clamp a microphone gain multiplier to 0.5–2.0. Invalid values become 1.0. */
export function clampMicGain(gain: number): number {
  return boundedGain(gain, MIC_GAIN_DEFAULT, MIC_GAIN_MIN, MIC_GAIN_MAX);
}

/** Clamp a playback volume multiplier to 0–1.5. Invalid values become 1.0 (100%). */
export function clampPlaybackVolume(volume: number): number {
  return boundedGain(volume, PLAYBACK_VOLUME_DEFAULT, PLAYBACK_VOLUME_MIN, PLAYBACK_VOLUME_MAX);
}

/** Clamp a microphone gain slider percentage to a whole number in 50–200. Invalid values become 100. */
export function clampMicGainPercent(percent: number): number {
  return Math.round(boundedGain(percent, MIC_GAIN_PERCENT_DEFAULT, MIC_GAIN_PERCENT_MIN, MIC_GAIN_PERCENT_MAX));
}

/** Clamp a playback volume slider percentage to a whole number in 0–150. Invalid values become 100. */
export function clampPlaybackVolumePercent(percent: number): number {
  return Math.round(boundedGain(percent, PLAYBACK_VOLUME_PERCENT_DEFAULT, PLAYBACK_VOLUME_PERCENT_MIN, PLAYBACK_VOLUME_PERCENT_MAX));
}

/** Microphone gain slider percentage (50–200) to the linear multiplier used before PCM16 conversion. */
export function micGainToLinear(percent: number): number { return clampMicGainPercent(percent) / 100; }

/** Linear microphone gain multiplier to the slider percentage a UI shows. */
export function micGainToPercent(gain: number): number { return Math.round(clampMicGain(gain) * 100); }

/** Playback volume slider percentage (0–150) to the linear playback multiplier. */
export function playbackVolumeToLinear(percent: number): number { return clampPlaybackVolumePercent(percent) / 100; }

/** Linear playback multiplier to the slider percentage a UI shows. */
export function playbackVolumeToPercent(volume: number): number { return Math.round(clampPlaybackVolume(volume) * 100); }

/**
 * Scale one block of gated microphone samples by the user's microphone gain in place. The multiplier is clamped
 * to 0.5–2.0 and every output sample is hard-limited to [-1, 1], so boosting a loud voice saturates safely
 * instead of wrapping around when it becomes PCM16. Returns the same array.
 */
export function applyUplinkGain(samples: Float32Array, gain: number): Float32Array {
  const linear = clampMicGain(gain);
  for (let index = 0; index < samples.length; index++) {
    const scaled = samples[index]! * linear;
    samples[index] = scaled > 1 ? 1 : scaled < -1 ? -1 : scaled;
  }
  return samples;
}

/**
 * The browser's own voice cleanup requested for every microphone capture (domestic and WebRTC calls).
 * Echo cancellation, noise suppression and automatic gain control already remove much room noise before
 * the page's near-field gate and microphone gain see the signal. An optional device id is a preference,
 * not a hard requirement, so a vanished device falls back to the system default rather than failing the call.
 */
export function liveCaptureAudioConstraints(microphoneDeviceId?: string): MediaTrackConstraints {
  return {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    ...(microphoneDeviceId ? { deviceId: { ideal: microphoneDeviceId } } : {}),
  };
}

/** Complete getUserMedia constraints for a live call's microphone. */
export function liveCaptureConstraints(microphoneDeviceId?: string): MediaStreamConstraints {
  return { audio: liveCaptureAudioConstraints(microphoneDeviceId) };
}

/** Downlink level controls. Gain is fixed broadband gain; the compressor only turns peaks down. */
export interface DomesticPlaybackSettings {
  /** Set false to keep the legacy direct-to-destination playback graph. */
  enabled?: boolean;
  /** User playback volume as a linear multiplier (0–1.5, default 1 = 100%). It scales the leveling gain before the limiter, so boosting stays inside the limiter instead of clipping at the destination. */
  volume?: number;
  /** Fixed gain before the limiter, in dB. Default +8 dB is about 2.51x amplitude. */
  gainDb?: number;
  /** Limiter threshold in dBFS. Default -8 dBFS. */
  thresholdDb?: number;
  /** Soft-knee width in dB. Default 6 dB. */
  kneeDb?: number;
  /** Compression ratio above the threshold. Default 20:1; Web Audio's maximum is 20. */
  ratio?: number;
  /** How quickly gain reduction engages, in seconds. Default 3 ms. */
  attackSeconds?: number;
  /** How quickly gain reduction recovers, in seconds. Default 150 ms. */
  releaseSeconds?: number;
}

export interface ResolvedDomesticPlaybackSettings {
  readonly enabled: boolean;
  readonly volume: number;
  readonly gainDb: number;
  readonly thresholdDb: number;
  readonly kneeDb: number;
  readonly ratio: number;
  readonly attackSeconds: number;
  readonly releaseSeconds: number;
}

/**
 * Starting point for quiet speech, not a mastered loudness target. +8 dB lifts low-level speech without touching
 * pitch or timing. At 0 dBFS input the boosted signal is +8 dBFS; a -8 dBFS threshold at 20:1 predicts about
 * -7.2 dBFS at the compressor output, leaving headroom for attack overshoot. This is a compressor, not a brickwall.
 */
export const DEFAULT_PLAYBACK_SETTINGS: Readonly<ResolvedDomesticPlaybackSettings> = Object.freeze({
  enabled: true,
  volume: 1,
  gainDb: 8,
  thresholdDb: -8,
  kneeDb: 6,
  ratio: 20,
  attackSeconds: 0.003,
  releaseSeconds: 0.15,
});

function boundedSetting(value: number | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

/** Resolve optional call-site overrides into safe Web Audio parameter values. Invalid values use the default. */
export function resolvePlaybackSettings(settings: DomesticPlaybackSettings = {}): ResolvedDomesticPlaybackSettings {
  const defaults = DEFAULT_PLAYBACK_SETTINGS;
  return {
    enabled: settings.enabled ?? defaults.enabled,
    volume: clampPlaybackVolume(settings.volume ?? defaults.volume),
    gainDb: boundedSetting(settings.gainDb, defaults.gainDb, -24, 24),
    thresholdDb: boundedSetting(settings.thresholdDb, defaults.thresholdDb, -100, 0),
    kneeDb: boundedSetting(settings.kneeDb, defaults.kneeDb, 0, 40),
    ratio: boundedSetting(settings.ratio, defaults.ratio, 1, 20),
    attackSeconds: boundedSetting(settings.attackSeconds, defaults.attackSeconds, 0, 1),
    releaseSeconds: boundedSetting(settings.releaseSeconds, defaults.releaseSeconds, 0, 1),
  };
}

/** Decibels to linear amplitude. */
export function dbToLinearGain(db: number): number { return 10 ** (db / 20); }

/** One built loudness stage: feed `input`, and call `dispose()` when the player that owns it is torn down. */
export interface PlaybackLevelChain {
  /** The leveling gain every source connects to. */
  readonly input: AudioNode;
  /** The nodes this stage created (leveling gain and limiter), disconnected together by `dispose()`. */
  readonly nodes: readonly AudioNode[];
  /** Change the user playback volume live, without rebuilding the graph or touching the sample rate. Clamped to 0–1.5; ignored after `dispose()`. */
  setVolume(volume: number): void;
  /** Disconnect every node in this stage. Idempotent; never touches the caller's AudioContext or sources. */
  dispose(): void;
}

/**
 * Builds the same downlink loudness path for every spoken voice:
 * source → leveling gain ((+8 dB by default) × user playback volume) → DynamicsCompressor acting as a soft limiter → context.destination.
 *
 * The caller owns the context and every source feeding `input`. Returns null when the stage is disabled,
 * the context cannot build it, or any wiring step throws; in that case every node already created is disconnected
 * and the caller must fall back to direct playback instead of connecting a source to a half-built chain.
 */
export function createPlaybackLevelChain(context: AudioContext, settings: DomesticPlaybackSettings = {}): PlaybackLevelChain | null {
  const levels = resolvePlaybackSettings(settings);
  if (!levels.enabled) return null;
  if (!context || typeof context.createGain !== "function" || typeof context.createDynamicsCompressor !== "function") return null;
  const nodes: AudioNode[] = [];
  const disconnectAll = () => {
    for (const node of [...nodes].reverse()) { try { node.disconnect(); } catch { /* already detached */ } }
  };
  try {
    const leveling = context.createGain();
    nodes.push(leveling);
    const levelingGain = dbToLinearGain(levels.gainDb);
    let disposed = false;
    const applyVolume = (volume: number) => {
      if (disposed) return;
      leveling.gain.value = levelingGain * clampPlaybackVolume(volume);
    };
    applyVolume(levels.volume);
    const limiter = context.createDynamicsCompressor();
    nodes.push(limiter);
    limiter.threshold.value = levels.thresholdDb;
    limiter.knee.value = levels.kneeDb;
    limiter.ratio.value = levels.ratio;
    limiter.attack.value = levels.attackSeconds;
    limiter.release.value = levels.releaseSeconds;
    leveling.connect(limiter);
    limiter.connect(context.destination);
    return {
      input: leveling,
      nodes,
      setVolume(volume: number) {
        applyVolume(volume);
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        disconnectAll();
      },
    };
  } catch {
    disconnectAll();
    return null;
  }
}
