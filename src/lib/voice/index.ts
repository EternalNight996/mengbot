// Audio comes from the harness, which holds the voice keys: the renderer never sees them or calls a voice provider.

import { localSystemVoiceActive, remoteSystemVoice, resolveLocalSystemVoice } from "@/lib/local-voice";
import { recordBlockTiming, recordPrepared, recordSpeakEnter } from "../voice-latency-probe";
import { createPlaybackLevelChain, type PlaybackLevelChain } from "../live-audio-dsp";

export type SpeechStatus = "idle" | "preparing" | "speaking";

export interface SpeechSnapshot {
  status: SpeechStatus;
  botId?: string;
  messageId?: string;
  caption?: string;
  error?: string;
}

interface SpeakOptions {
  voiceId?: string;
  botId?: string;
  messageId?: string;
}

/** One spoken reply, fed block by block: blocks come from the committed
 * splitter (`/api/tts/prepare`), the caller decides when each one is closed,
 * and `end` settles after the last queued block has played. */
export interface SpeechStream {
  /** Queue one utterance block; empty blocks are dropped. */
  push(block: string): void;
  /** No further blocks; resolves when everything queued has played. */
  end(): Promise<void>;
  /** Split text through the server's committed splitter; rejects like `speak`. */
  prepare(text: string): Promise<string[]>;
  /** Adopt the completed reply's message id: the snapshot and the probe
   * records carry it from here on. */
  identify(messageId: string | undefined): void;
  /** Tear down this stream's audio, but only while it is still the speaker's
   * current stream: a superseded stream must not silence its successor. */
  cancel(): void;
  /** Surface a fatal error and kill the stream. */
  fail(error: string): void;
}

type TtsPrepareBody = { ready?: boolean; utterances?: string[]; error?: string };
type TtsErrorBody = { error?: string };

const IDLE: SpeechSnapshot = { status: "idle" };
const PREFETCH_WINDOW = 3;
/** A suspended context that cannot resume promptly falls back to untouched native audio instead of staying silent. */
const RESUME_TIMEOUT_MS = 250;

type AudioContextConstructor = new (options?: AudioContextOptions) => AudioContext;

function audioContextConstructor(): AudioContextConstructor | null {
  const scope = globalThis as typeof globalThis & { webkitAudioContext?: AudioContextConstructor };
  if (typeof scope.AudioContext === "function") return scope.AudioContext;
  if (typeof window !== "undefined" && typeof window.AudioContext === "function") return window.AudioContext;
  return typeof scope.webkitAudioContext === "function" ? scope.webkitAudioContext : null;
}

/** Waits for a suspended AudioContext to start, but never leaves speech waiting forever on a blocked resume. */
function resumePlaybackContext(context: AudioContext): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error("The audio output did not resume in time."));
    }, RESUME_TIMEOUT_MS);
    const ok = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve();
    };
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    };
    try {
      Promise.resolve(context.resume()).then(ok, fail);
    } catch (error) {
      fail(error);
    }
  });
}

export class Speaker {
  private snapshot: SpeechSnapshot = IDLE;
  private watchers = new Set<(s: SpeechSnapshot) => void>();
  private token = 0;
  private audio: HTMLAudioElement | null = null;
  private objectUrl: string | null = null;
  private playbackSource: MediaElementAudioSourceNode | null = null;
  private playbackChain: PlaybackLevelChain | null = null;
  private playbackContext: AudioContext | null = null;
  private settlePlayback: ((finished: boolean) => void) | null = null;
  private request: AbortController | null = null;
  private localUtterance: SpeechSynthesisUtterance | null = null;
  private settleLocalSpeech: ((finished: boolean) => void) | null = null;
  /** Identity is the claim object, not the callback, so an older release cannot clear a newer claim. */
  private externalClaim: { pause: () => void } | null = null;

  subscribe(fn: (s: SpeechSnapshot) => void): () => void {
    this.watchers.add(fn);
    fn(this.snapshot);
    return () => this.watchers.delete(fn);
  }

  get state(): SpeechSnapshot {
    return this.snapshot;
  }

  private set(next: SpeechSnapshot) {
    this.snapshot = next;
    for (const watcher of Array.from(this.watchers)) watcher(next);
  }

  isSpeaking(messageId?: string): boolean {
    if (this.snapshot.status === "idle") return false;
    return messageId ? this.snapshot.messageId === messageId : true;
  }

  stop() {
    this.token += 1;
    const external = this.externalClaim;
    this.externalClaim = null;
    external?.pause();
    this.request?.abort();
    this.request = null;
    this.settleLocalSpeech?.(false);
    this.settleLocalSpeech = null;
    this.localUtterance = null;
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
    // Pausing or removing an <audio> source does not reliably fire `ended` or `error`.
    if (this.settlePlayback) this.settlePlayback(false);
    else this.teardownAudio();
    if (this.snapshot.status !== "idle" || this.snapshot.error) this.set(IDLE);
  }

  claimExternalVoice(pause: () => void): () => void {
    this.stop();
    const claim = { pause };
    this.externalClaim = claim;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (this.externalClaim === claim) this.externalClaim = null;
    };
  }

  /** Detach only the Web Audio graph. The speaker owns this context, so it is closed here exactly once. */
  private releasePlaybackGraph() {
    const source = this.playbackSource;
    this.playbackSource = null;
    if (source) {
      try { source.disconnect(); } catch { /* already detached */ }
    }
    const chain = this.playbackChain;
    this.playbackChain = null;
    chain?.dispose();
    const context = this.playbackContext;
    this.playbackContext = null;
    if (context) {
      try {
        const closing = context.close?.();
        void Promise.resolve(closing).catch(() => undefined);
      } catch { /* already closed */ }
    }
  }

  private teardownAudio() {
    const audio = this.audio;
    this.audio = null;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      try { audio.pause(); } catch { /* already stopped */ }
      try { audio.src = ""; } catch { /* already detached */ }
    }
    this.releasePlaybackGraph();
    if (this.objectUrl) {
      const url = this.objectUrl;
      this.objectUrl = null;
      URL.revokeObjectURL(url);
    }
  }

  async speak(text: string, opts: SpeakOptions = {}): Promise<void> {
    const stream = this.begin(opts);
    let utterances: string[];
    try {
      utterances = await stream.prepare(text);
    } catch (e) {
      stream.fail(e instanceof Error ? e.message : String(e));
      return;
    }
    for (const utterance of utterances) stream.push(utterance);
    await stream.end();
  }

  begin(opts: SpeakOptions = {}): SpeechStream {
    recordSpeakEnter(opts.messageId);
    this.stop();
    const mine = this.token;
    const controller = new AbortController();
    this.request = controller;
    const live = () => this.token === mine && !controller.signal.aborted;

    this.set({ status: "preparing", botId: opts.botId, messageId: opts.messageId });
    return localSystemVoiceActive()
      ? this.localStream(opts, live, controller)
      : this.networkStream(opts, live, controller);
  }

  /** The completed frame's message id must reach the snapshot and the probe
   * records, which read `opts.messageId` when they fire. */
  private adoptMessageId(opts: SpeakOptions, live: () => boolean, messageId: string | undefined): void {
    opts.messageId = messageId;
    if (live() && this.snapshot.status !== "idle") this.set({ ...this.snapshot, messageId });
  }

  /** The system voice has no splitter round trip: one utterance per block, the
   * whole text for a completed reply, so streaming degrades to speaking at the
   * authoritative frame. */
  private localStream(opts: SpeakOptions, live: () => boolean, controller: AbortController): SpeechStream {
    let chain: Promise<void> = Promise.resolve();
    let closed = false;
    let pushed = false;
    return {
      push: (block) => {
        if (closed || !block || !live()) return;
        pushed = true;
        chain = chain.then(() => (live() ? this.speakWithLocalSystem(block, opts, live) : undefined));
      },
      end: async () => {
        closed = true;
        await chain;
        if (!pushed && live()) this.set(IDLE);
        if (this.request === controller) this.request = null;
      },
      prepare: async (text) => [text],
      identify: (messageId) => this.adoptMessageId(opts, live, messageId),
      cancel: () => { if (live()) this.stop(); },
      fail: (error) => {
        closed = true;
        if (live()) {
          controller.abort();
          this.set({ ...IDLE, error });
        }
        if (this.request === controller) this.request = null;
      },
    };
  }

  private networkStream(opts: SpeakOptions, live: () => boolean, controller: AbortController): SpeechStream {
    type Rendered = { blob: Blob; error?: never } | { blob?: never; error: unknown };
    const pending: string[] = [];
    let closed = false;
    let finished = false;
    let running = false;
    let wake: (() => void) | null = null;
    let settleDrained: () => void = () => {};
    const drained = new Promise<void>((resolve) => { settleDrained = resolve; });
    const finish = () => {
      if (finished) return;
      finished = true;
      closed = true;
      wake?.();
      settleDrained();
    };
    const render = (utterance: string, block: number): Promise<Rendered> => {
      recordBlockTiming(opts.messageId, block, "renderStart");
      return this.render(utterance, opts.voiceId, controller.signal).then(
        (blob) => {
          recordBlockTiming(opts.messageId, block, "renderDone");
          return { blob };
        },
        (error: unknown) => ({ error }),
      );
    };
    const run = async (): Promise<void> => {
      const inFlight: Promise<Rendered>[] = [];
      let index = 0;
      let playedAll = false;
      for (;;) {
        while (inFlight.length < PREFETCH_WINDOW && index + inFlight.length < pending.length) {
          const block = index + inFlight.length;
          inFlight.push(render(pending[block]!, block));
        }
        if (!inFlight.length) {
          if (closed || !live()) {
            playedAll = closed;
            break;
          }
          await new Promise<void>((resolve) => { wake = resolve; });
          wake = null;
          continue;
        }
        const current = inFlight.shift()!;
        const at = index;
        index += 1;
        const rendered = await current;
        if ("error" in rendered) {
          if (live()) {
            this.set({ ...IDLE, error: rendered.error instanceof Error ? rendered.error.message : String(rendered.error) });
          }
          controller.abort();
          return;
        }
        if (!live()) {
          controller.abort();
          return;
        }
        this.set({ status: "speaking", botId: opts.botId, messageId: opts.messageId, caption: pending[at]! });
        const played = await this.play(rendered.blob, live, opts.messageId, at);
        if (!played || !live()) {
          if (live()) this.set({ ...IDLE, error: "The generated voice clip couldn't be played." });
          controller.abort();
          return;
        }
      }
      if (playedAll && live() && !finished) this.set(IDLE);
      if (this.request === controller) this.request = null;
    };
    const kick = () => {
      if (finished) return;
      wake?.();
      if (running || (!pending.length && !closed)) return;
      // A microtask lets one batch of pushes fill the prefetch window before
      // the first render starts, the way the whole-text path always did.
      running = true;
      void Promise.resolve().then(run).finally(() => {
        running = false;
        finish();
      });
    };
    return {
      push: (block) => {
        if (finished || !block) return;
        pending.push(block);
        kick();
      },
      end: () => {
        closed = true;
        kick();
        return drained;
      },
      prepare: async (text) => {
        const utterances = await this.prepare(text, opts.voiceId, controller.signal);
        recordPrepared(opts.messageId, utterances.length);
        return utterances;
      },
      identify: (messageId) => this.adoptMessageId(opts, live, messageId),
      cancel: () => { if (live()) this.stop(); },
      fail: (error) => {
        if (finished) return;
        const wasLive = live();
        controller.abort();
        if (wasLive) {
          if (this.settlePlayback) this.settlePlayback(false);
          else this.teardownAudio();
          this.set({ ...IDLE, error });
        }
        if (this.request === controller) this.request = null;
        finish();
      },
    };
  }

  private speakWithLocalSystem(
    text: string,
    opts: SpeakOptions,
    live: () => boolean,
  ): Promise<void> {
    if (!live()) return Promise.resolve();
    const value = text.trim();
    if (!value) {
      this.set(IDLE);
      return Promise.resolve();
    }

    const synth = window.speechSynthesis;
    const utterance = new window.SpeechSynthesisUtterance(value);
    const selected = resolveLocalSystemVoice(remoteSystemVoice(opts.botId));
    if (selected) utterance.voice = selected;
    this.localUtterance = utterance;

    return new Promise((resolve) => {
      let settled = false;
      const finish = (finished: boolean, error?: string) => {
        if (settled) return;
        settled = true;
        utterance.onstart = null;
        utterance.onend = null;
        utterance.onerror = null;
        if (this.localUtterance === utterance) this.localUtterance = null;
        if (this.settleLocalSpeech === finish) this.settleLocalSpeech = null;
        if (live()) this.set(finished ? IDLE : { ...IDLE, ...(error ? { error } : {}) });
        resolve();
      };
      this.settleLocalSpeech = finish;
      utterance.onstart = () => {
        if (live()) {
          this.set({
            status: "speaking",
            botId: opts.botId,
            messageId: opts.messageId,
            caption: value,
          });
        }
      };
      utterance.onend = () => finish(true);
      utterance.onerror = (event) => {
        const interrupted = event.error === "canceled" || event.error === "interrupted";
        finish(false, interrupted ? undefined : "This Mac could not play its selected voice.");
      };
      try {
        synth.speak(utterance);
      } catch {
        finish(false, "This Mac could not start its selected voice.");
      }
    });
  }

  private async prepare(text: string, voiceId: string | undefined, signal: AbortSignal): Promise<string[]> {
    const res = await fetch("/api/tts/prepare", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text, voiceId }),
      signal,
    });
    const body: TtsPrepareBody = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error ?? `the voice service returned ${res.status}`);
    if (!body.ready) {
      throw new Error("Set up a voice provider in an agent profile on this computer, then pick a voice for the agent.");
    }
    return body.utterances ?? [];
  }

  private async render(text: string, voiceId: string | undefined, signal: AbortSignal): Promise<Blob> {
    const res = await fetch("/api/tts/speak", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text, voiceId }),
      signal,
    });
    if (!res.ok) {
      const body: TtsErrorBody = await res.json().catch(() => ({}));
      throw new Error(body.error ?? `the voice service returned ${res.status}`);
    }
    return res.blob();
  }

  private play(blob: Blob, live: () => boolean, probeMessageId?: string, probeBlock?: number): Promise<boolean> {
    return new Promise((resolve) => {
      if (!live()) return resolve(false);
      this.teardownAudio();
      const url = URL.createObjectURL(blob);
      this.objectUrl = url;
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        if (probeMessageId !== undefined && probeBlock !== undefined) {
          recordBlockTiming(probeMessageId, probeBlock, "audioEnd");
        }
        const wasCurrent = this.settlePlayback === done;
        if (wasCurrent) this.settlePlayback = null;
        if (wasCurrent) this.teardownAudio();
        resolve(ok);
      };
      this.settlePlayback = done;
      const started = () => {
        if (!settled && probeMessageId !== undefined && probeBlock !== undefined) {
          recordBlockTiming(probeMessageId, probeBlock, "audioStart");
        }
      };
      const wire = (audio: HTMLAudioElement) => {
        audio.onended = () => done(true);
        audio.onerror = () => done(false);
      };
      const discard = (audio: HTMLAudioElement | null) => {
        if (!audio) return;
        audio.onended = null;
        audio.onerror = null;
        try { audio.pause(); } catch { /* already stopped */ }
        try { audio.src = ""; } catch { /* already detached */ }
      };
      /** The untouched native element: used when Web Audio is unavailable or its graph could not be completed. */
      const startDirect = () => {
        if (settled || !live()) return;
        let direct: HTMLAudioElement;
        try {
          direct = new Audio(url);
        } catch {
          done(false);
          return;
        }
        this.audio = direct;
        wire(direct);
        let playing: Promise<void>;
        try {
          playing = Promise.resolve(direct.play());
        } catch {
          done(false);
          return;
        }
        playing.then(started, () => done(false));
      };
      /**
       * A media element handed to createMediaElementSource can never output directly again. If anything after that
       * point fails, discard it and its context, then start a fresh, untouched Audio element on the same object URL.
       */
      const fallbackToDirect = () => {
        if (settled) return;
        const candidate = this.audio;
        this.audio = null;
        discard(candidate);
        this.releasePlaybackGraph();
        startDirect();
      };
      const startEnhanced = async () => {
        try {
          const Context = audioContextConstructor();
          if (!Context) {
            startDirect();
            return;
          }
          const context = new Context();
          this.playbackContext = context;
          const state = context.state as string | undefined;
          if (state === "closed") throw new Error("The audio context is closed.");
          // Build the exact same +8 dB → soft limiter chain as the live call before touching the media element.
          const chain = createPlaybackLevelChain(context);
          if (!chain) throw new Error("Audio processing is unavailable.");
          this.playbackChain = chain;
          if (typeof context.createMediaElementSource !== "function") throw new Error("Audio processing is unavailable.");
          if (state === "suspended" || state === "interrupted") {
            if (typeof context.resume !== "function") throw new Error("Audio output cannot resume.");
            await resumePlaybackContext(context);
            if (settled || !live()) return;
          }
          const candidate = new Audio(url);
          this.audio = candidate;
          wire(candidate);
          const source = context.createMediaElementSource(candidate);
          this.playbackSource = source;
          source.connect(chain.input);
          await Promise.resolve(candidate.play());
          started();
        } catch {
          if (settled || !live()) return;
          fallbackToDirect();
        }
      };
      void startEnhanced();
    });
  }
}

export const speaker = new Speaker();
