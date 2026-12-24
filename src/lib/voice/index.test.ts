import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VoiceProbeSample } from "../../../shared/voice-latency-probe";

import { Speaker } from "./index";
import { DEFAULT_PLAYBACK_SETTINGS, dbToLinearGain, resolvePlaybackSettings } from "../live-audio-dsp";

class FakeAudio {
  static latest: FakeAudio | null = null;
  static instances: FakeAudio[] = [];
  static rejectNextPlay = false;

  src: string;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  pause = vi.fn();
  play = vi.fn(async () => {
    if (FakeAudio.rejectNextPlay) {
      FakeAudio.rejectNextPlay = false;
      throw new Error("play was refused");
    }
  });

  constructor(src: string) {
    this.src = src;
    FakeAudio.latest = this;
    FakeAudio.instances.push(this);
  }
}

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

describe("Speaker lifecycle", () => {
  beforeEach(() => {
    FakeAudio.latest = null;
    vi.restoreAllMocks();
    vi.stubGlobal("Audio", FakeAudio);
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:voice-test");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  });

  it("settles an in-progress speak when stop interrupts audio", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) =>
        String(input).endsWith("/prepare")
          ? json({ ready: true, utterances: ["Hello there."] })
          : new Response(new Blob(["mp3"]), { status: 200 }),
      ),
    );
    const speaker = new Speaker();
    const speaking = speaker.speak("Hello there.");
    await vi.waitFor(() => expect(FakeAudio.latest).not.toBeNull());

    speaker.stop();

    await expect(speaking).resolves.toBeUndefined();
    expect(FakeAudio.latest!.pause).toHaveBeenCalled();
    expect(speaker.state).toEqual({ status: "idle" });
  });

  it("aborts preparation when stopped instead of leaving a request alive", async () => {
    let signal: AbortSignal | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn((_input: string | URL | Request, init?: RequestInit) => {
        signal = init?.signal ?? undefined;
        return new Promise<Response>((_resolve, reject) => {
          signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        });
      }),
    );
    const speaker = new Speaker();
    const speaking = speaker.speak("A long response");

    speaker.stop();

    await expect(speaking).resolves.toBeUndefined();
    expect(signal?.aborted).toBe(true);
    expect(speaker.state).toEqual({ status: "idle" });
  });

  it("passes a per-bot voice through preparation and synthesis", async () => {
    const bodies: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body)));
        return String(input).endsWith("/prepare")
          ? json({ ready: true, utterances: ["Distinct voice."] })
          : new Response(new Blob(["mp3"]), { status: 200 });
      }),
    );
    const speaker = new Speaker();
    const speaking = speaker.speak("Distinct voice.", { voiceId: "voice-bot" });
    await vi.waitFor(() => expect(FakeAudio.latest).not.toBeNull());
    FakeAudio.latest!.onended?.();
    await speaking;

    expect(bodies).toEqual([
      { text: "Distinct voice.", voiceId: "voice-bot" },
      { text: "Distinct voice.", voiceId: "voice-bot" },
    ]);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:voice-test");
  });

  it.each([
    ["http", "splitter unavailable"],
    ["network", "connection lost"],
    ["unconfigured", "Set up a voice provider in an agent profile on this computer, then pick a voice for the agent."],
  ])("leaves preparation with an error after a %s failure", async (failure, error) => {
    let signal: AbortSignal | undefined;
    vi.stubGlobal("fetch", async (_input: unknown, init?: RequestInit) => {
      signal = init?.signal ?? undefined;
      if (failure === "network") throw new Error(error);
      return failure === "http"
        ? new Response(JSON.stringify({ error }), { status: 503 })
        : json({ ready: false });
    });
    const speaker = new Speaker();

    await speaker.speak("Fixture reply", { botId: "bot", messageId: "reply" });

    expect(speaker.state).toEqual({ status: "idle", error });
    expect(speaker.isSpeaking("reply")).toBe(false);
    expect(signal?.aborted).toBe(true);
  });

  it("does not publish an old preparation failure over a newer stream", async () => {
    const response = deferredResponse();
    vi.stubGlobal("fetch", () => response.promise);
    const speaker = new Speaker();
    const old = speaker.speak("Old reply", { messageId: "old" });
    const current = speaker.begin({ messageId: "current" });

    response.resolve(new Response(JSON.stringify({ error: "old failure" }), { status: 503 }));
    await old;

    expect(speaker.state).toEqual({ status: "preparing", messageId: "current" });
    current.cancel();
  });

  it("stops active audio before publishing a stream failure", async () => {
    vi.stubGlobal("fetch", async () => new Response(new Blob(["mp3"])));
    const speaker = new Speaker();
    const stream = speaker.begin({ messageId: "reply" });
    stream.push("Playing block.");
    await vi.waitFor(() => expect(FakeAudio.latest).not.toBeNull());
    const audio = FakeAudio.latest!;
    let sourceAtFailure: string | undefined;
    speaker.subscribe(snapshot => {
      if (snapshot.error) sourceAtFailure = audio.src;
    });

    stream.fail("splitter unavailable");
    await stream.end();

    expect(sourceAtFailure).toBe("");
    expect(audio.pause).toHaveBeenCalled();
    expect(audio.onended).toBeNull();
    expect(audio.onerror).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:voice-test");
    expect(speaker.state).toEqual({ status: "idle", error: "splitter unavailable" });
  });

  it("does not stop a newer stream's audio when an old stream fails", async () => {
    vi.stubGlobal("fetch", async () => new Response(new Blob(["mp3"])));
    const speaker = new Speaker();
    const old = speaker.begin({ messageId: "old" });
    const current = speaker.begin({ messageId: "current" });
    current.push("Current block.");
    await vi.waitFor(() => expect(FakeAudio.latest).not.toBeNull());
    const audio = FakeAudio.latest!;

    old.fail("old failure");
    await old.end();

    expect(audio.src).toBe("blob:voice-test");
    expect(audio.pause).not.toHaveBeenCalled();
    expect(speaker.state).toMatchObject({ status: "speaking", messageId: "current" });
    audio.onended?.();
    await current.end();
  });
});

describe("external voice claims", () => {
  beforeEach(() => {
    FakeAudio.latest = null;
    vi.restoreAllMocks();
    vi.stubGlobal("Audio", FakeAudio);
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:voice-test");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  });

  it("a new claim pauses the previous holder, and a stale release cannot clear the newer claim", () => {
    const speaker = new Speaker();
    const first = vi.fn();
    const releaseFirst = speaker.claimExternalVoice(first);
    const second = vi.fn();

    speaker.claimExternalVoice(second);

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
    releaseFirst();
    speaker.stop();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("a stale release cannot clear a newer claim that reuses the same callback", () => {
    const speaker = new Speaker();
    const pause = vi.fn();
    const releaseFirst = speaker.claimExternalVoice(pause);

    speaker.claimExternalVoice(pause);

    expect(pause).toHaveBeenCalledTimes(1);
    releaseFirst();
    speaker.stop();
    expect(pause).toHaveBeenCalledTimes(2);
  });

  it("starting an utterance pauses the holder — call mode takes the voice", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) =>
        String(input).endsWith("/prepare")
          ? json({ ready: true, utterances: ["Incoming."] })
          : new Response(new Blob(["mp3"]), { status: 200 }),
      ),
    );
    const speaker = new Speaker();
    const pause = vi.fn();
    speaker.claimExternalVoice(pause);

    const speaking = speaker.speak("Incoming.");

    expect(pause).toHaveBeenCalledTimes(1);
    speaker.stop();
    await speaking;
  });

  it("claiming during an utterance stops the utterance — a note takes the voice", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) =>
        String(input).endsWith("/prepare")
          ? json({ ready: true, utterances: ["Talking."] })
          : new Response(new Blob(["mp3"]), { status: 200 }),
      ),
    );
    const speaker = new Speaker();
    const speaking = speaker.speak("Talking.");
    await vi.waitFor(() => expect(FakeAudio.latest).not.toBeNull());

    speaker.claimExternalVoice(vi.fn());

    await expect(speaking).resolves.toBeUndefined();
    expect(FakeAudio.latest!.pause).toHaveBeenCalled();
    expect(speaker.state).toEqual({ status: "idle" });
  });

  it("release clears the claim, and releasing twice is safe", () => {
    const speaker = new Speaker();
    const pause = vi.fn();
    const release = speaker.claimExternalVoice(pause);

    release();
    release();
    speaker.stop();

    expect(pause).not.toHaveBeenCalled();
  });
});

function deferredResponse(): { promise: Promise<Response>; resolve: (response: Response) => void } {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((settled) => {
    resolve = settled;
  });
  return { promise, resolve };
}

interface SynthGate {
  settled: boolean;
  signal: AbortSignal | undefined;
  respond: (response: Response) => void;
}

describe("prefetch window", () => {
  let gates: SynthGate[] = [];
  let synthOrder: string[] = [];
  let playedUrls: string[] = [];
  let peakSynthesis = 0;

  const clip = () => new Response(new Blob(["mp3"]), { status: 200 });

  beforeEach(() => {
    FakeAudio.latest = null;
    gates = [];
    synthOrder = [];
    playedUrls = [];
    peakSynthesis = 0;
    vi.restoreAllMocks();
    vi.stubGlobal("Audio", FakeAudio);
    let urlCount = 0;
    vi.spyOn(URL, "createObjectURL").mockImplementation(() => {
      urlCount += 1;
      const url = `blob:block-${urlCount}`;
      playedUrls.push(url);
      return url;
    });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  });

  function installTts(utterances: string[]): void {
    let synthesizing = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: string | URL | Request, init?: RequestInit) => {
        if (String(input).endsWith("/prepare")) {
          return Promise.resolve(json({ ready: true, utterances }));
        }
        // The Speaker serializes { text, voiceId } itself; the cast reads back what it sent.
        const body = JSON.parse(String(init?.body)) as { text: string };
        synthOrder.push(body.text);
        synthesizing += 1;
        peakSynthesis = Math.max(peakSynthesis, synthesizing);
        const deferred = deferredResponse();
        const gate: SynthGate = {
          settled: false,
          signal: init?.signal ?? undefined,
          respond: (response: Response) => {
            gate.settled = true;
            synthesizing -= 1;
            deferred.resolve(response);
          },
        };
        gates.push(gate);
        return deferred.promise;
      }),
    );
  }

  it("keeps at most three blocks in flight, starting block j+3 only after block j has played", async () => {
    installTts(["B0", "B1", "B2", "B3", "B4"]);
    const speaker = new Speaker();
    const speaking = speaker.speak("five blocks");
    await vi.waitFor(() => expect(synthOrder).toEqual(["B0", "B1", "B2"]));

    gates[0]!.respond(clip());
    await vi.waitFor(() => expect(playedUrls).toEqual(["blob:block-1"]));
    expect(synthOrder).toEqual(["B0", "B1", "B2"]);

    FakeAudio.latest!.onended?.();
    await vi.waitFor(() => expect(synthOrder).toEqual(["B0", "B1", "B2", "B3"]));

    gates[1]!.respond(clip());
    await vi.waitFor(() => expect(playedUrls).toEqual(["blob:block-1", "blob:block-2"]));
    FakeAudio.latest!.onended?.();
    await vi.waitFor(() => expect(synthOrder).toEqual(["B0", "B1", "B2", "B3", "B4"]));

    gates[2]!.respond(clip());
    await vi.waitFor(() => expect(playedUrls).toHaveLength(3));
    FakeAudio.latest!.onended?.();
    gates[3]!.respond(clip());
    await vi.waitFor(() => expect(playedUrls).toHaveLength(4));
    FakeAudio.latest!.onended?.();
    gates[4]!.respond(clip());
    await vi.waitFor(() => expect(playedUrls).toHaveLength(5));
    FakeAudio.latest!.onended?.();
    await speaking;

    expect(peakSynthesis).toBe(3);
    expect(playedUrls).toEqual([
      "blob:block-1",
      "blob:block-2",
      "blob:block-3",
      "blob:block-4",
      "blob:block-5",
    ]);
    expect(speaker.state).toEqual({ status: "idle" });
  });

  it("synthesizes blocks j+1 and j+2 while block j is still playing", async () => {
    installTts(["B0", "B1", "B2", "B3"]);
    const speaker = new Speaker();
    const speaking = speaker.speak("four blocks");
    await vi.waitFor(() => expect(synthOrder).toEqual(["B0", "B1", "B2"]));

    gates[0]!.respond(clip());
    await vi.waitFor(() => expect(playedUrls).toEqual(["blob:block-1"]));
    FakeAudio.latest!.onended?.();
    await vi.waitFor(() => expect(synthOrder).toEqual(["B0", "B1", "B2", "B3"]));
    gates[1]!.respond(clip());
    await vi.waitFor(() => expect(playedUrls).toEqual(["blob:block-1", "blob:block-2"]));

    expect(gates[2]!.settled).toBe(false);
    expect(gates[3]!.settled).toBe(false);

    gates[2]!.respond(clip());
    gates[3]!.respond(clip());
    FakeAudio.latest!.onended?.();
    await vi.waitFor(() => expect(playedUrls).toHaveLength(3));
    FakeAudio.latest!.onended?.();
    await vi.waitFor(() => expect(playedUrls).toHaveLength(4));
    FakeAudio.latest!.onended?.();
    await speaking;

    expect(speaker.state).toEqual({ status: "idle" });
    expect(playedUrls).toEqual(["blob:block-1", "blob:block-2", "blob:block-3", "blob:block-4"]);
  });

  it("plays prefetched blocks in order even when synthesis completes out of order", async () => {
    installTts(["B0", "B1", "B2"]);
    const speaker = new Speaker();
    const captions: string[] = [];
    speaker.subscribe((snapshot) => {
      if (snapshot.caption) captions.push(snapshot.caption);
    });
    const speaking = speaker.speak("three blocks");
    await vi.waitFor(() => expect(synthOrder).toEqual(["B0", "B1", "B2"]));

    gates[2]!.respond(clip());
    gates[1]!.respond(clip());
    expect(playedUrls).toEqual([]);

    gates[0]!.respond(clip());
    await vi.waitFor(() => expect(playedUrls).toEqual(["blob:block-1"]));
    FakeAudio.latest!.onended?.();
    await vi.waitFor(() => expect(playedUrls).toEqual(["blob:block-1", "blob:block-2"]));
    FakeAudio.latest!.onended?.();
    await vi.waitFor(() => expect(playedUrls).toEqual(["blob:block-1", "blob:block-2", "blob:block-3"]));
    FakeAudio.latest!.onended?.();
    await speaking;

    expect(captions).toEqual(["B0", "B1", "B2"]);
    expect(speaker.state).toEqual({ status: "idle" });
  });

  it("surfaces a prefetched block's error only after earlier blocks finish playing", async () => {
    installTts(["B0", "B1", "B2"]);
    const speaker = new Speaker();
    const speaking = speaker.speak("fails midway");
    await vi.waitFor(() => expect(synthOrder).toEqual(["B0", "B1", "B2"]));

    gates[0]!.respond(clip());
    gates[1]!.respond(
      new Response(JSON.stringify({ error: "voice exploded" }), {
        status: 500,
        headers: { "content-type": "application/json" },
      }),
    );
    gates[2]!.respond(clip());
    await vi.waitFor(() => expect(playedUrls).toEqual(["blob:block-1"]));
    expect(speaker.state).toEqual({ status: "speaking", caption: "B0" });

    FakeAudio.latest!.onended?.();
    await expect(speaking).resolves.toBeUndefined();
    expect(speaker.state).toEqual({ status: "idle", error: "voice exploded" });
    expect(playedUrls).toEqual(["blob:block-1"]);
  });

  it("aborts the prefetched syntheses left in flight when a block fails to render", async () => {
    installTts(["B0", "B1", "B2"]);
    const speaker = new Speaker();
    const speaking = speaker.speak("fails on the first block");
    await vi.waitFor(() => expect(synthOrder).toEqual(["B0", "B1", "B2"]));

    gates[0]!.respond(
      new Response(JSON.stringify({ error: "voice exploded" }), {
        status: 500,
        headers: { "content-type": "application/json" },
      }),
    );
    await expect(speaking).resolves.toBeUndefined();

    expect(speaker.state).toEqual({ status: "idle", error: "voice exploded" });
    expect(gates[1]!.signal?.aborted).toBe(true);
    expect(gates[2]!.signal?.aborted).toBe(true);
    expect(playedUrls).toEqual([]);
  });

  it("aborts the prefetched syntheses left in flight when playback fails", async () => {
    installTts(["B0", "B1", "B2"]);
    const speaker = new Speaker();
    const speaking = speaker.speak("fails to play");
    await vi.waitFor(() => expect(synthOrder).toEqual(["B0", "B1", "B2"]));

    gates[0]!.respond(clip());
    await vi.waitFor(() => expect(playedUrls).toEqual(["blob:block-1"]));
    FakeAudio.latest!.onerror?.();
    await expect(speaking).resolves.toBeUndefined();

    expect(speaker.state).toEqual({ status: "idle", error: "The generated voice clip couldn't be played." });
    expect(gates[1]!.signal?.aborted).toBe(true);
    expect(gates[2]!.signal?.aborted).toBe(true);
    expect(playedUrls).toEqual(["blob:block-1"]);
  });
});

describe("stream identification", () => {
  beforeEach(() => {
    FakeAudio.latest = null;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.stubGlobal("Audio", FakeAudio);
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:voice-test");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  });

  it("adopts the completed message id into the snapshot and probe records", async () => {
    const probe: VoiceProbeSample[] = [];
    vi.stubGlobal("window", { __mengbotVoiceProbe: probe });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) =>
        String(input).endsWith("/prepare")
          ? json({ ready: true, utterances: ["Hello.", "Bye."] })
          : new Response(new Blob(["mp3"]), { status: 200 }),
      ),
    );
    const captions: string[] = [];
    const speaker = new Speaker();
    const stream = speaker.begin({ botId: "bot" });
    expect(speaker.state).toEqual({ status: "preparing", botId: "bot" });
    expect(speaker.isSpeaking("m9")).toBe(false);
    speaker.subscribe((snapshot) => {
      if (snapshot.caption) captions.push(snapshot.caption);
    });
    stream.identify("m9");
    expect(speaker.state).toEqual({ status: "preparing", botId: "bot", messageId: "m9" });
    expect(speaker.isSpeaking("m9")).toBe(true);
    for (const block of await stream.prepare("Hello. Bye.")) stream.push(block);
    for (const caption of ["Hello.", "Bye."]) {
      await vi.waitFor(() => expect(captions).toContain(caption));
      FakeAudio.latest!.onended?.();
    }
    await stream.end();
    expect(speaker.state).toEqual({ status: "idle" });
    const sample = probe.find((entry) => entry.messageId === "m9");
    expect(sample?.blockCount).toBe(2);
    expect(sample?.blocks).toHaveLength(2);
    expect(sample?.blocks[0]?.renderStartAt).toBeDefined();
  });

  it("cancel tears down only the stream that is still current", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) =>
        String(input).endsWith("/prepare")
          ? json({ ready: true, utterances: ["Old."] })
          : new Response(new Blob(["mp3"]), { status: 200 }),
      ),
    );
    const speaker = new Speaker();
    const first = speaker.begin({});
    first.push("Old.");
    const second = speaker.begin({});

    first.cancel();
    expect(speaker.state).toEqual({ status: "preparing" });

    second.cancel();
    expect(speaker.state).toEqual({ status: "idle" });
  });
});

describe("local system voice stream", () => {
  const makeSynth = () => ({
    speak: vi.fn(),
    cancel: vi.fn(),
    getVoices: (): SpeechSynthesisVoice[] => [],
  });
  let synth = makeSynth();
  let spoken: FakeUtterance[] = [];

  class FakeUtterance {
    text: string;
    voice: SpeechSynthesisVoice | null = null;
    onstart: (() => void) | null = null;
    onend: (() => void) | null = null;
    onerror: ((event: { error: string }) => void) | null = null;

    constructor(text: string) {
      this.text = text;
      spoken.push(this);
    }
  }

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    synth = makeSynth();
    spoken = [];
    vi.stubGlobal("window", {
      ogb: { remoteClient: { active: true }, platform: "darwin" },
      speechSynthesis: synth,
      SpeechSynthesisUtterance: FakeUtterance,
    });
  });

  it("resets the preparing state when nothing was ever pushed", async () => {
    const speaker = new Speaker();
    const stream = speaker.begin({ botId: "bot" });
    expect(speaker.state).toEqual({ status: "preparing", botId: "bot" });
    expect(speaker.isSpeaking()).toBe(true);

    await stream.end();

    expect(speaker.state).toEqual({ status: "idle" });
    expect(speaker.isSpeaking()).toBe(false);
  });

  it("does not speak a block queued before a newer stream took over", async () => {
    const speaker = new Speaker();
    const first = speaker.begin({ botId: "bot" });
    first.push("Stale words.");
    const second = speaker.begin({ botId: "bot" });
    second.identify("m2");

    await first.end();
    expect(synth.speak).not.toHaveBeenCalled();

    second.push("Fresh words.");
    await vi.waitFor(() => expect(spoken.map((utterance) => utterance.text)).toEqual(["Fresh words."]));
    spoken[0]!.onstart?.();
    expect(speaker.state).toEqual({ status: "speaking", botId: "bot", messageId: "m2", caption: "Fresh words." });
    spoken[0]!.onend?.();
    await second.end();
    expect(speaker.state).toEqual({ status: "idle" });
  });

  it("surfaces a failure and resets a live stream", () => {
    const speaker = new Speaker();
    const stream = speaker.begin({ botId: "bot" });

    stream.fail("splitter down");

    expect(speaker.state).toEqual({ status: "idle", error: "splitter down" });
  });

  it("cancel silences only a stream that is still current", () => {
    const speaker = new Speaker();
    const first = speaker.begin({ botId: "bot" });
    const second = speaker.begin({ botId: "bot" });
    const cancelsBefore = synth.cancel.mock.calls.length;

    first.cancel();
    expect(speaker.state).toEqual({ status: "preparing", botId: "bot" });
    expect(synth.cancel.mock.calls.length).toBe(cancelsBefore);

    second.cancel();
    expect(speaker.state).toEqual({ status: "idle" });
    expect(synth.cancel.mock.calls.length).toBe(cancelsBefore + 1);
  });
});

type FakeMethodMode = "ok" | "missing" | "throw";

interface FakeVoiceContextOptions {
  state?: string;
  resumeMode?: FakeMethodMode;
  resume?: (context: FakeVoiceAudioContext) => Promise<void>;
  gainMode?: FakeMethodMode;
  compressorMode?: FakeMethodMode;
  mediaSourceMode?: FakeMethodMode;
  limiterConnectThrows?: boolean;
  sourceConnectThrows?: boolean;
  closeRejects?: boolean;
}

class FakeGainNode {
  gain = { value: 1 };
  connectedTo: unknown = null;
  connect = vi.fn((to: unknown) => { this.connectedTo = to; });
  disconnect = vi.fn();
}

class FakeLimiterNode {
  threshold = { value: -24 };
  knee = { value: 30 };
  ratio = { value: 12 };
  attack = { value: 0.003 };
  release = { value: 0.25 };
  connectedTo: unknown = null;
  connect = vi.fn((to: unknown) => {
    if (FakeVoiceAudioContext.options.limiterConnectThrows) throw new Error("limiter wiring failed");
    this.connectedTo = to;
  });
  disconnect = vi.fn();
}

class FakeMediaSourceNode {
  connectedTo: unknown = null;
  connect = vi.fn((to: unknown) => {
    if (FakeVoiceAudioContext.options.sourceConnectThrows) throw new Error("media source wiring failed");
    this.connectedTo = to;
  });
  disconnect = vi.fn();
  constructor(readonly media: unknown) {}
}

/** An AudioContext stand-in that records the real graph shape and can fail at each individual browser step. */
class FakeVoiceAudioContext {
  static options: FakeVoiceContextOptions = {};
  static instances: FakeVoiceAudioContext[] = [];
  state: string;
  readonly destination = { kind: "destination" };
  readonly gains: FakeGainNode[] = [];
  readonly limiters: FakeLimiterNode[] = [];
  readonly mediaSources: FakeMediaSourceNode[] = [];
  resume: ReturnType<typeof vi.fn> | undefined;
  close: ReturnType<typeof vi.fn>;
  createGain: ReturnType<typeof vi.fn> | undefined;
  createDynamicsCompressor: ReturnType<typeof vi.fn> | undefined;
  createMediaElementSource: ReturnType<typeof vi.fn> | undefined;
  sampleRate = 48_000;
  currentTime = 0;

  constructor() {
    const options = FakeVoiceAudioContext.options;
    this.state = options.state ?? "running";
    this.resume = vi.fn(() => {
      if (options.resumeMode === "throw") throw new Error("resume failed");
      return options.resume ? options.resume(this) : Promise.resolve();
    });
    this.close = vi.fn(async () => {
      this.state = "closed";
      if (options.closeRejects) throw new Error("close failed");
    });
    this.createGain = vi.fn(() => {
      if (options.gainMode === "throw") throw new Error("createGain failed");
      const node = new FakeGainNode();
      this.gains.push(node);
      return node;
    });
    this.createDynamicsCompressor = vi.fn(() => {
      if (options.compressorMode === "throw") throw new Error("createDynamicsCompressor failed");
      const node = new FakeLimiterNode();
      this.limiters.push(node);
      return node;
    });
    this.createMediaElementSource = vi.fn((media: unknown) => {
      if (options.mediaSourceMode === "throw") throw new Error("createMediaElementSource failed");
      const node = new FakeMediaSourceNode(media);
      this.mediaSources.push(node);
      return node;
    });
    if (options.resumeMode === "missing") this.resume = undefined;
    if (options.gainMode === "missing") this.createGain = undefined;
    if (options.compressorMode === "missing") this.createDynamicsCompressor = undefined;
    if (options.mediaSourceMode === "missing") this.createMediaElementSource = undefined;
    FakeVoiceAudioContext.instances.push(this);
  }
}

describe("Web Audio loudness for network speech", () => {
  beforeEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    FakeAudio.latest = null;
    FakeAudio.instances.length = 0;
    FakeAudio.rejectNextPlay = false;
    FakeVoiceAudioContext.instances = [];
    FakeVoiceAudioContext.options = {};
    vi.stubGlobal("Audio", FakeAudio);
    vi.stubGlobal("AudioContext", FakeVoiceAudioContext);
    let urlCount = 0;
    vi.spyOn(URL, "createObjectURL").mockImplementation(() => {
      urlCount += 1;
      return `blob:voice-${urlCount}`;
    });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function installSpeech(utterances: string[] = ["Hello."]): void {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) =>
        String(input).endsWith("/prepare")
          ? json({ ready: true, utterances })
          : new Response(new Blob(["mp3"]), { status: 200 }),
      ),
    );
  }

  function expectGraphDisposed(context: FakeVoiceAudioContext): void {
    expect(context.close).toHaveBeenCalledTimes(1);
    for (const node of [...context.gains, ...context.limiters, ...context.mediaSources]) {
      expect(node.disconnect).toHaveBeenCalledTimes(1);
    }
  }

  it("routes network speech through the live call's +8 dB gain and soft limiter, then disconnects and closes on natural end", async () => {
    installSpeech();
    const speaker = new Speaker();
    const speaking = speaker.speak("Hello.");
    await vi.waitFor(() => expect(FakeAudio.latest).not.toBeNull());
    const context = FakeVoiceAudioContext.instances[0]!;
    const audio = FakeAudio.latest!;
    const gain = context.gains[0]!;
    const limiter = context.limiters[0]!;
    const source = context.mediaSources[0]!;
    const defaults = resolvePlaybackSettings();

    // Exactly the same DSP defaults and values as a China-hosted Live call.
    expect(defaults).toEqual(DEFAULT_PLAYBACK_SETTINGS);
    expect(gain.gain.value).toBeCloseTo(2.5118864315, 8);
    expect(gain.gain.value).toBeCloseTo(dbToLinearGain(defaults.gainDb), 10);
    expect(limiter.threshold.value).toBe(defaults.thresholdDb);
    expect(limiter.knee.value).toBe(defaults.kneeDb);
    expect(limiter.ratio.value).toBe(defaults.ratio);
    expect(limiter.attack.value).toBe(defaults.attackSeconds);
    expect(limiter.release.value).toBe(defaults.releaseSeconds);
    expect([limiter.threshold.value, limiter.knee.value, limiter.ratio.value, limiter.attack.value, limiter.release.value]).toEqual([-8, 6, 20, 0.003, 0.15]);

    // audio element → media source → leveling gain → soft limiter → destination, with no direct bypass.
    expect(source.media).toBe(audio);
    expect(context.createMediaElementSource).toHaveBeenCalledTimes(1);
    expect(context.createMediaElementSource).toHaveBeenCalledWith(audio);
    expect(source.connect).toHaveBeenCalledTimes(1);
    expect(source.connect).toHaveBeenCalledWith(gain);
    expect(gain.connect).toHaveBeenCalledTimes(1);
    expect(gain.connect).toHaveBeenCalledWith(limiter);
    expect(limiter.connect).toHaveBeenCalledTimes(1);
    expect(limiter.connect).toHaveBeenCalledWith(context.destination);
    expect(context.gains).toHaveLength(1);
    expect(context.limiters).toHaveLength(1);
    expect(context.mediaSources).toHaveLength(1);
    expect(context.resume).not.toHaveBeenCalled(); // already running
    expect(audio.src).toBe("blob:voice-1");
    expect(audio.play).toHaveBeenCalledTimes(1);
    expect(FakeAudio.instances).toEqual([audio]); // enhanced directly, no fallback element

    const ended = audio.onended;
    ended?.();
    await expect(speaking).resolves.toBeUndefined();
    expect(speaker.state).toEqual({ status: "idle" });
    expect(audio.onended).toBeNull();
    expect(audio.onerror).toBeNull();
    expect(audio.pause).toHaveBeenCalledTimes(1);
    expect(audio.src).toBe("");
    expect(source.disconnect).toHaveBeenCalledTimes(1);
    expect(gain.disconnect).toHaveBeenCalledTimes(1);
    expect(limiter.disconnect).toHaveBeenCalledTimes(1);
    expect(context.close).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:voice-1");

    // A duplicated or late callback cannot settle or tear down twice.
    ended?.();
    audio.onerror?.();
    expect(context.close).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
  });

  it("attempts resume on a suspended context and uses the enhanced graph once it is running", async () => {
    FakeVoiceAudioContext.options = {
      state: "suspended",
      resume: async (context) => {
        context.state = "running";
      },
    };
    installSpeech();
    const speaker = new Speaker();
    const speaking = speaker.speak("Hello.");
    await vi.waitFor(() => expect(FakeAudio.latest).not.toBeNull());
    const context = FakeVoiceAudioContext.instances[0]!;
    expect(context.resume).toHaveBeenCalledTimes(1);
    expect(context.mediaSources).toHaveLength(1);
    expect(context.mediaSources[0]!.media).toBe(FakeAudio.latest);
    expect(context.mediaSources[0]!.connect).toHaveBeenCalledWith(context.gains[0]);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    FakeAudio.latest!.onended?.();
    await expect(speaking).resolves.toBeUndefined();
    expect(speaker.state).toEqual({ status: "idle" });
    expectGraphDisposed(context);
  });

  it("falls back to untouched native audio when context.resume rejects, closing the unused graph", async () => {
    FakeVoiceAudioContext.options = { state: "suspended", resume: () => Promise.reject(new Error("NotAllowedError")) };
    installSpeech();
    const speaker = new Speaker();
    const speaking = speaker.speak("Hello.");
    await vi.waitFor(() => expect(FakeAudio.latest).not.toBeNull());
    const context = FakeVoiceAudioContext.instances[0]!;
    const direct = FakeAudio.latest!;
    expect(context.resume).toHaveBeenCalledTimes(1);
    expect(context.createMediaElementSource).not.toHaveBeenCalled();
    expect(FakeAudio.instances).toEqual([direct]);
    expect(direct.src).toBe("blob:voice-1");
    expect(direct.play).toHaveBeenCalledTimes(1);
    expectGraphDisposed(context);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();

    direct.onended?.();
    await expect(speaking).resolves.toBeUndefined();
    expect(speaker.state).toEqual({ status: "idle" });
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:voice-1");
    expect(context.close).toHaveBeenCalledTimes(1);
  });

  it("falls back to native audio when a suspended context never resumes promptly", async () => {
    FakeVoiceAudioContext.options = { state: "suspended", resume: () => new Promise<void>(() => {}) };
    installSpeech();
    const speaker = new Speaker();
    const speaking = speaker.speak("Hello.");
    await vi.waitFor(() => expect(FakeAudio.latest).not.toBeNull(), { timeout: 1_500 });
    const context = FakeVoiceAudioContext.instances[0]!;
    const direct = FakeAudio.latest!;
    expect(context.resume).toHaveBeenCalledTimes(1);
    expect(context.createMediaElementSource).not.toHaveBeenCalled();
    expect(direct.src).toBe("blob:voice-1");
    expect(direct.play).toHaveBeenCalledTimes(1);
    expectGraphDisposed(context);
    direct.onended?.();
    await expect(speaking).resolves.toBeUndefined();
    expect(speaker.state).toEqual({ status: "idle" });
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
  });

  it("discards a captured media element and starts a fresh direct Audio element when wiring after takeover throws", async () => {
    FakeVoiceAudioContext.options = { sourceConnectThrows: true };
    installSpeech();
    const speaker = new Speaker();
    const speaking = speaker.speak("Hello.");
    await vi.waitFor(() => expect(FakeAudio.instances).toHaveLength(2));
    const context = FakeVoiceAudioContext.instances[0]!;
    const [captured, direct] = FakeAudio.instances as [FakeAudio, FakeAudio];
    expect(context.createMediaElementSource).toHaveBeenCalledTimes(1);
    expect(context.createMediaElementSource).toHaveBeenCalledWith(captured);
    expect(context.mediaSources[0]!.media).toBe(captured);
    expect(context.mediaSources[0]!.disconnect).toHaveBeenCalledTimes(1);
    expect(captured.pause).toHaveBeenCalledTimes(1);
    expect(captured.src).toBe("");
    expect(captured.onended).toBeNull();
    expect(captured.onerror).toBeNull();
    expect(direct).toBe(FakeAudio.latest);
    expect(direct.src).toBe("blob:voice-1");
    expect(direct.play).toHaveBeenCalledTimes(1);
    expect(context.gains[0]!.disconnect).toHaveBeenCalledTimes(1);
    expect(context.limiters[0]!.disconnect).toHaveBeenCalledTimes(1);
    expect(context.close).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();

    direct.onended?.();
    await expect(speaking).resolves.toBeUndefined();
    expect(speaker.state).toEqual({ status: "idle" });
    expect(captured.play).not.toHaveBeenCalled(); // wiring failed before the captured element was ever started
    expect(captured.onended).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(context.close).toHaveBeenCalledTimes(1);
  });

  it("rebuilds an untouched direct Audio element when play() rejects in the Web Audio path", async () => {
    FakeAudio.rejectNextPlay = true;
    installSpeech();
    const speaker = new Speaker();
    const speaking = speaker.speak("Hello.");
    await vi.waitFor(() => expect(FakeAudio.instances).toHaveLength(2));
    const context = FakeVoiceAudioContext.instances[0]!;
    const [enhanced, direct] = FakeAudio.instances as [FakeAudio, FakeAudio];
    expect(enhanced.play).toHaveBeenCalledTimes(1);
    expect(enhanced.pause).toHaveBeenCalledTimes(1);
    expect(enhanced.src).toBe("");
    expect(enhanced.onended).toBeNull();
    expect(direct).toBe(FakeAudio.latest);
    expect(direct.src).toBe("blob:voice-1");
    expect(direct.play).toHaveBeenCalledTimes(1);
    expect(context.createMediaElementSource).toHaveBeenCalledWith(enhanced);
    expectGraphDisposed(context);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();

    direct.onended?.();
    await expect(speaking).resolves.toBeUndefined();
    expect(speaker.state).toEqual({ status: "idle" });
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(context.close).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["AudioContext is unavailable", () => { vi.stubGlobal("AudioContext", undefined); }],
    ["AudioContext construction throws", () => { vi.stubGlobal("AudioContext", class { constructor() { throw new Error("construction failed"); } }); }],
    ["createGain is missing", () => { FakeVoiceAudioContext.options = { gainMode: "missing" }; }],
    ["createDynamicsCompressor is missing", () => { FakeVoiceAudioContext.options = { compressorMode: "missing" }; }],
    ["createGain throws", () => { FakeVoiceAudioContext.options = { gainMode: "throw" }; }],
    ["createDynamicsCompressor throws", () => { FakeVoiceAudioContext.options = { compressorMode: "throw" }; }],
    ["limiter wiring throws", () => { FakeVoiceAudioContext.options = { limiterConnectThrows: true }; }],
    ["createMediaElementSource is missing", () => { FakeVoiceAudioContext.options = { mediaSourceMode: "missing" }; }],
    ["createMediaElementSource throws", () => { FakeVoiceAudioContext.options = { mediaSourceMode: "throw" }; }],
    ["resume throws synchronously", () => { FakeVoiceAudioContext.options = { state: "suspended", resumeMode: "throw" }; }],
    ["closing the failed context rejects", () => { FakeVoiceAudioContext.options = { sourceConnectThrows: true, closeRejects: true }; }],
  ])("still plays direct native audio when %s", async (_failure, prepare) => {
    prepare();
    installSpeech();
    const speaker = new Speaker();
    const speaking = speaker.speak("Hello.");
    await vi.waitFor(() => expect(FakeAudio.latest).not.toBeNull());
    const direct = FakeAudio.latest!;
    expect(direct.src).toBe("blob:voice-1");
    expect(direct.play).toHaveBeenCalledTimes(1);
    for (const context of FakeVoiceAudioContext.instances) {
      expect(context.close).toHaveBeenCalledTimes(1);
      expect(context.createMediaElementSource?.mock.calls.every(([media]) => media !== direct) ?? true).toBe(true);
      for (const node of [...context.gains, ...context.limiters, ...context.mediaSources]) {
        expect(node.disconnect).toHaveBeenCalledTimes(1);
      }
    }
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    direct.onended?.();
    await expect(speaking).resolves.toBeUndefined();
    expect(speaker.state).toEqual({ status: "idle" });
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:voice-1");
  });

  it("stop silences and disposes the enhanced graph once while resolving the original speak promise", async () => {
    installSpeech();
    const speaker = new Speaker();
    const speaking = speaker.speak("Hello.");
    await vi.waitFor(() => expect(FakeAudio.latest).not.toBeNull());
    const context = FakeVoiceAudioContext.instances[0]!;
    const audio = FakeAudio.latest!;
    const ended = audio.onended;
    const errored = audio.onerror;

    speaker.stop();
    await expect(speaking).resolves.toBeUndefined();
    expect(speaker.state).toEqual({ status: "idle" });
    expect(audio.onended).toBeNull();
    expect(audio.onerror).toBeNull();
    expect(audio.pause).toHaveBeenCalledTimes(1);
    expect(audio.src).toBe("");
    expectGraphDisposed(context);
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);

    // Late callbacks from the stopped element and repeated stop() are inert.
    ended?.();
    errored?.();
    speaker.stop();
    expect(context.close).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(audio.pause).toHaveBeenCalledTimes(1);
  });

  it("an audio error disposes the enhanced graph once and keeps the original failure result", async () => {
    installSpeech();
    const speaker = new Speaker();
    const speaking = speaker.speak("Hello.");
    await vi.waitFor(() => expect(FakeAudio.latest).not.toBeNull());
    const context = FakeVoiceAudioContext.instances[0]!;
    const audio = FakeAudio.latest!;
    const ended = audio.onended;
    const errored = audio.onerror;

    errored?.();
    await expect(speaking).resolves.toBeUndefined();
    expect(speaker.state).toEqual({ status: "idle", error: "The generated voice clip couldn't be played." });
    expect(audio.pause).toHaveBeenCalledTimes(1);
    expect(audio.src).toBe("");
    expectGraphDisposed(context);
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);

    errored?.();
    ended?.();
    expect(context.close).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(speaker.state).toEqual({ status: "idle", error: "The generated voice clip couldn't be played." });
  });

  it("gives every streamed block its own graph and closes the previous one before playing the next", async () => {
    installSpeech(["First block.", "Second block."]);
    const speaker = new Speaker();
    const stream = speaker.begin({ messageId: "reply" });
    stream.push("First block.");
    stream.push("Second block.");
    const drained = stream.end();
    await vi.waitFor(() => expect(FakeAudio.instances).toHaveLength(1));
    const firstAudio = FakeAudio.instances[0]!;
    const firstContext = FakeVoiceAudioContext.instances[0]!;
    firstAudio.onended?.();
    await vi.waitFor(() => expect(FakeAudio.instances).toHaveLength(2));
    const secondAudio = FakeAudio.instances[1]!;
    const secondContext = FakeVoiceAudioContext.instances[1]!;
    expect(secondContext).not.toBe(firstContext);
    expectGraphDisposed(firstContext);
    expect(firstAudio.src).toBe("");
    expect(secondContext.close).not.toHaveBeenCalled();
    expect(secondContext.gains[0]!.gain.value).toBeCloseTo(dbToLinearGain(8), 8);
    expect(secondContext.mediaSources[0]!.media).toBe(secondAudio);
    expect(secondContext.gains[0]!.connect).toHaveBeenCalledWith(secondContext.limiters[0]);
    expect(secondContext.limiters[0]!.connect).toHaveBeenCalledWith(secondContext.destination);
    expect(secondContext.mediaSources[0]!.connect).toHaveBeenCalledWith(secondContext.gains[0]);

    secondAudio.onended?.();
    await drained;
    expect(speaker.state).toEqual({ status: "idle" });
    expect(FakeVoiceAudioContext.instances).toEqual([firstContext, secondContext]); // one fresh context per block, no accumulation
    expectGraphDisposed(secondContext);
    expect(secondAudio.src).toBe("");
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
    expect(URL.revokeObjectURL).toHaveBeenNthCalledWith(1, "blob:voice-1");
    expect(URL.revokeObjectURL).toHaveBeenNthCalledWith(2, "blob:voice-2");
  });

  it("a newer speak stops and disposes the previous block before starting enhanced playback", async () => {
    installSpeech(["Clip."]);
    const speaker = new Speaker();
    const first = speaker.speak("First.");
    await vi.waitFor(() => expect(FakeAudio.instances).toHaveLength(1));
    const firstAudio = FakeAudio.instances[0]!;
    const firstContext = FakeVoiceAudioContext.instances[0]!;

    const second = speaker.speak("Second.");
    await expect(first).resolves.toBeUndefined();
    await vi.waitFor(() => expect(FakeAudio.instances).toHaveLength(2));
    const secondAudio = FakeAudio.latest!;
    const secondContext = FakeVoiceAudioContext.instances[1]!;
    expect(secondAudio).not.toBe(firstAudio);
    expect(secondContext).not.toBe(firstContext);
    expect(firstAudio.pause).toHaveBeenCalledTimes(1);
    expect(firstAudio.src).toBe("");
    expectGraphDisposed(firstContext);
    expect(secondContext.close).not.toHaveBeenCalled();
    expect(secondAudio.play).toHaveBeenCalledTimes(1);
    expect(secondContext.mediaSources[0]!.media).toBe(secondAudio);
    expect(speaker.state).toMatchObject({ status: "speaking", caption: "Clip." });

    secondAudio.onended?.();
    await expect(second).resolves.toBeUndefined();
    expect(speaker.state).toEqual({ status: "idle" });
    expectGraphDisposed(secondContext);
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
  });

  it("claimExternalVoice disposes the current enhanced playback before taking the voice", async () => {
    installSpeech();
    const speaker = new Speaker();
    const speaking = speaker.speak("Hello.");
    await vi.waitFor(() => expect(FakeAudio.latest).not.toBeNull());
    const context = FakeVoiceAudioContext.instances[0]!;
    const audio = FakeAudio.latest!;
    const pauseHolder = vi.fn();

    speaker.claimExternalVoice(pauseHolder);
    await expect(speaking).resolves.toBeUndefined();
    expect(speaker.state).toEqual({ status: "idle" });
    expect(pauseHolder).not.toHaveBeenCalled();
    expect(audio.pause).toHaveBeenCalledTimes(1);
    expect(audio.src).toBe("");
    expectGraphDisposed(context);
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
  });

  it("stopping while resume is pending releases the graph and never creates late audio", async () => {
    let resume!: () => void;
    const pending = new Promise<void>((resolve) => { resume = resolve; });
    FakeVoiceAudioContext.options = { state: "suspended", resume: () => pending };
    installSpeech();
    const speaker = new Speaker();
    const speaking = speaker.speak("Hello.");
    await vi.waitFor(() => expect(FakeVoiceAudioContext.instances).toHaveLength(1));
    const context = FakeVoiceAudioContext.instances[0]!;
    expect(FakeAudio.latest).toBeNull(); // no element is touched while waiting to resume
    expect(context.resume).toHaveBeenCalledTimes(1);

    speaker.stop();
    await expect(speaking).resolves.toBeUndefined();
    expect(speaker.state).toEqual({ status: "idle" });
    expect(context.createMediaElementSource).not.toHaveBeenCalled();
    expectGraphDisposed(context);
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
    resume();
    await Promise.resolve();
    await Promise.resolve();
    expect(FakeAudio.latest).toBeNull();
    expect(context.close).toHaveBeenCalledTimes(1);
    expect(context.gains[0]!.disconnect).toHaveBeenCalledTimes(1);
  });
});
