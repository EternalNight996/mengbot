import { describe, expect, it } from "vitest";
import {
  DOUBAO_DEFAULT_VOICE, DOUBAO_MAX_VIDEO_BYTES, DOUBAO_OUTPUT_LOUDNESS,
  doubaoErrorText, doubaoOpeningFrame, doubaoVoice, readDoubaoEvent,
} from "./live/doubao-realtime.ts";
import { domesticHeaders, domesticOpeningFrame, domesticUrl, openDomesticSession, probeDomesticSession, readDomesticEvent, type DomesticEvent, type DomesticSessionConfig, type DomesticSocket } from "./live/live-domestic.ts";
import { DOUBAO_DUPLEX_ROUTE, DOUBAO_REALTIME_ROUTE, DOMESTIC_LIVE_PROVIDERS, domesticLiveProvider, doubaoLivRouteFor, isManagedLiveProvider } from "../shared/live-providers.ts";

class FakeSocket implements DomesticSocket {
  readyState = 0;
  readonly sent: Array<string | Buffer> = [];
  closed: { code?: number; reason?: string } | null = null;
  private readonly listeners = new Map<string, Array<(...args: unknown[]) => void>>();
  send(data: string | Buffer) { this.sent.push(data); }
  close(code?: number, reason?: string) { this.readyState = 3; this.closed = { code, reason }; }
  on = ((event: string, listener: (...args: unknown[]) => void) => {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
  }) as DomesticSocket["on"];
  emit(event: string, ...args: unknown[]) {
    for (const listener of this.listeners.get(event) ?? []) listener(...args);
  }
  open() { this.readyState = 1; this.emit("open"); }
  json(value: unknown) { this.emit("message", JSON.stringify(value), false); }
  text(value: string) { this.emit("message", Buffer.from(value, "utf8"), false); }
  binary(bytes: Buffer) { this.emit("message", bytes, true); }
}

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const DUPLEX: DomesticSessionConfig = {
  provider: "doubao-duplex", endpoint: "wss://apikey.mengbot.com.cn/api/v1/realtime/volc-duplex", model: "doubao-seed-duplex-1.2.6.1",
  key: "mb-gateway-key", voice: "", instructions: "You are Pepper, the voice of this bot.",
};
const REALTIME: DomesticSessionConfig = {
  provider: "doubao-realtime", endpoint: "wss://apikey.mengbot.com.cn/api/v1/realtime/volc-realtime", model: "Doubao-Seed-Realtime-1.0",
  key: "mb-gateway-key", instructions: "You are Pepper, the voice of this bot.",
};

async function opened(config: DomesticSessionConfig, options: { now?: () => number; closeTimeoutMs?: number; minVideoIntervalMs?: number } = {}) {
  const socket = new FakeSocket();
  const events: DomesticEvent[] = [];
  let dialled: { url: string; headers: Record<string, string> } | null = null;
  const opening = openDomesticSession(config, (event) => events.push(event), {
    connect: (url, headers) => { dialled = { url, headers }; return socket; },
    ...options,
  });
  socket.open();
  const session = await opening;
  return { socket, events, session, dialled: dialled as { url: string; headers: Record<string, string> } | null };
}

const created = (id: string) => ({ type: "session.created", session: { id } });
const sentJson = (socket: FakeSocket, index: number) => JSON.parse(String(socket.sent[index])) as Record<string, unknown>;

describe("managed Doubao providers and protocols", () => {
  it("are their own providers, never disguised as openai-ws, with both official routes mapped by catalogue model", () => {
    expect(domesticLiveProvider("doubao-duplex")?.protocol).toBe("doubao-duplex");
    expect(domesticLiveProvider("doubao-realtime")?.protocol).toBe("doubao-realtime");
    expect(domesticLiveProvider("doubao-realtime")?.endpoint).toBe("wss://apikey.mengbot.com.cn/api/v1/realtime/volc-realtime");
    expect(domesticLiveProvider("doubao-duplex")?.endpoint).toBe("wss://apikey.mengbot.com.cn/api/v1/realtime/volc-duplex");
    expect(DOMESTIC_LIVE_PROVIDERS.filter((provider) => provider.id.startsWith("doubao-")).map((provider) => provider.protocol)).toEqual(["doubao-duplex", "doubao-realtime"]);
    expect(doubaoLivRouteFor("Doubao-Seed-Realtime-1.0")).toEqual(DOUBAO_REALTIME_ROUTE);
    expect(doubaoLivRouteFor("doubao-seed-duplex-1.2.6.1")).toEqual(DOUBAO_DUPLEX_ROUTE);
    expect(doubaoLivRouteFor("1.2.6.1")).toEqual(DOUBAO_DUPLEX_ROUTE);
    // Legacy MOSS keeps its old relay even if a catalogue entry carries a Doubao hint.
    expect(doubaoLivRouteFor("moss-vl-realtime-1.0", "doubao-realtime")).toBeNull();
    expect(doubaoLivRouteFor("some-other-model")).toBeNull();
    expect(isManagedLiveProvider("mengbot")).toBe(true);
    expect(isManagedLiveProvider("doubao-realtime")).toBe(true);
    expect(isManagedLiveProvider("moss")).toBe(false);
  });

  it("keeps the official example voices and marks entitlement as unverified in the shared registry", () => {
    const provider = domesticLiveProvider("doubao-realtime")!;
    expect(provider.voices.map((voice) => voice.id)).toEqual(["zh_female_xiaohe_jupiter_bigtts", "zh_male_xiaotian_jupiter_bigtts"]);
    expect(provider.voices[0]?.label).toContain("官方示例音色");
    expect(doubaoVoice("doubao-realtime", "")).toBe(DOUBAO_DEFAULT_VOICE);
    expect(doubaoVoice("doubao-realtime", "zh_male_xiaotian_jupiter_bigtts")).toBe("zh_male_xiaotian_jupiter_bigtts");
    // A MOSS uuid left in settings is not sent to Doubao as a voice id.
    expect(doubaoVoice("doubao-duplex", "6c3152b1-1d4f-4e49-ade3-09f447712fec")).toBe(DOUBAO_DEFAULT_VOICE);
  });
});

describe("the official session.create handshake", () => {
  it("opens Seeduplex 3.0 with wire model 1.2.6.1, pcm16 in, pcm_s16le 24k out, positive loudness and no video", async () => {
    const { socket, session } = await opened(DUPLEX);
    expect(session.provider.name).toContain("Seeduplex");
    expect(session.model).toBe("1.2.6.1");
    expect(socket.sent).toHaveLength(1);
    expect(typeof socket.sent[0]).toBe("string");
    const frame = sentJson(socket, 0);
    expect(frame.type).toBe("session.create");
    expect(frame.event_id).toBe("event_1");
    const wire = frame.session as Record<string, unknown>;
    expect(wire.model).toBe("1.2.6.1");
    expect(wire.instructions).toBe("You are Pepper, the voice of this bot.");
    expect(wire.tools).toEqual([]);
    expect(wire.audio).toEqual({
      input: { format: { type: "pcm", rate: 16000 } },
      output: { format: { type: "pcm_s16le", rate: 24000 }, voice: DOUBAO_DEFAULT_VOICE, loudness: DOUBAO_OUTPUT_LOUDNESS },
    });
    expect(DOUBAO_OUTPUT_LOUDNESS).toBeGreaterThan(0);
    expect(DOUBAO_OUTPUT_LOUDNESS).toBeLessThanOrEqual(100);
    // extension is a sibling of session, never nested inside it.
    expect(wire).not.toHaveProperty("extension");
    const extension = frame.extension as Record<string, unknown>;
    expect(extension.dialog).toEqual({ extra: { enable_loudness_norm: true } });
    expect(extension).not.toHaveProperty("video");
    expect(Object.keys(frame).sort()).toEqual(["event_id", "extension", "session", "type"]);
  });

  it("opens Doubao-Seed-Realtime-1.0 with wire model 1.3.0.0 and top-level extension.video JPEG at 2 fps", async () => {
    const { socket, session } = await opened(REALTIME);
    expect(session.provider.name).toContain("Realtime");
    expect(session.model).toBe("1.3.0.0");
    const frame = sentJson(socket, 0);
    const wire = frame.session as Record<string, unknown>;
    expect(wire.model).toBe("1.3.0.0");
    expect((wire.audio as { output: { format: Record<string, unknown>; loudness: number } }).output.format).toEqual({ type: "pcm_s16le", rate: 24000 });
    expect((wire.audio as { output: { loudness: number } }).output.loudness).toBe(30);
    expect(wire).not.toHaveProperty("extension");
    expect(frame.extension).toMatchObject({
      asr: { extra: {} }, tts: { extra: {} }, dialog: { extra: { enable_loudness_norm: true } },
      video: { frame_format: "JPEG", frame_rate: 2 },
    });
    expect(Object.keys(frame).sort()).toEqual(["event_id", "extension", "session", "type"]);
  });

  it("never sends the catalogue model id or X-Api-Key; the desktop presents only the gateway Bearer key", async () => {
    const withVoice = { ...REALTIME, voice: "zh_male_xiaotian_jupiter_bigtts" };
    const { socket, dialled } = await opened(withVoice);
    expect(dialled?.url).toBe("wss://apikey.mengbot.com.cn/api/v1/realtime/volc-realtime");
    expect(dialled?.url).not.toContain("model=");
    expect(dialled?.headers).toEqual({ authorization: "Bearer mb-gateway-key" });
    expect(Object.keys(dialled?.headers ?? {}).map((name) => name.toLowerCase())).not.toContain("x-api-key");
    expect(JSON.stringify(dialled)).not.toContain("X-Api-Key");
    const wire = sentJson(socket, 0).session as { model: string; audio: { output: { voice: string } } };
    expect(wire.model).toBe("1.3.0.0");
    expect(wire.model).not.toBe("Doubao-Seed-Realtime-1.0");
    expect(wire.audio.output.voice).toBe("zh_male_xiaotian_jupiter_bigtts");
    // The shared facade sends Doubao through the same builders, even when asked generically.
    expect(domesticHeaders(REALTIME)).toEqual({ authorization: "Bearer mb-gateway-key" });
    expect(domesticUrl(REALTIME)).toBe("wss://apikey.mengbot.com.cn/api/v1/realtime/volc-realtime");
    expect(JSON.parse(domesticOpeningFrame(withVoice))).toEqual(sentJson(socket, 0));
    expect(JSON.parse(doubaoOpeningFrame({ ...DUPLEX, instructions: "  " }))).not.toHaveProperty("session.instructions");
  });
});

describe("JSON text event traffic", () => {
  it("sends nothing until session.created, then appends each base64 PCM chunk as a JSON text frame", async () => {
    const { socket, events, session } = await opened(REALTIME);
    const pcm = Buffer.from([0x34, 0x12, 0xfe, 0xff]);
    session.sendPcm(pcm);
    session.sendVideoFrame(jpeg);
    expect(socket.sent).toHaveLength(1);
    socket.json(created("sess_1"));
    expect(events).toEqual([{ kind: "ready", session: "sess_1" }]);
    session.sendPcm(pcm);
    expect(socket.sent).toHaveLength(2);
    expect(typeof socket.sent[1]).toBe("string");
    expect(JSON.parse(String(socket.sent[1]))).toEqual({ type: "input_audio_buffer.append", audio: pcm.toString("base64") });
    session.sendPcm(Buffer.alloc(0));
    expect(socket.sent).toHaveLength(2);
    socket.emit("close", 1006, Buffer.from("gone"));
  });

  it("decodes response.output_audio.delta base64 as PCM16LE 24k audio and treats audio.done as TTS end only", async () => {
    const { socket, events, session } = await opened(REALTIME);
    socket.json(created("s"));
    const pcm = Buffer.from([0x34, 0x12, 0xfe, 0xff, 0x00, 0x80, 0xff, 0x7f]);
    socket.json({ type: "response.output_audio.delta", response_id: "r1", delta: pcm.toString("base64") });
    expect(events.at(-1)).toEqual({ kind: "audio", pcm });
    // Signed 16-bit little-endian samples, as the 24 kHz player consumes them.
    const decoded = events.at(-1) as { kind: "audio"; pcm: Buffer };
    expect(decoded.pcm.readInt16LE(0)).toBe(0x1234);
    expect(decoded.pcm.readInt16LE(2)).toBe(-2);
    expect(decoded.pcm.readInt16LE(4)).toBe(-32768);
    expect(decoded.pcm.readInt16LE(6)).toBe(32767);
    expect(session.provider.outputRate).toBe(24000);
    const beforeDone = events.length;
    socket.json({ type: "response.output_audio.done", response_id: "r1", status_code: "20000000" });
    expect(readDoubaoEvent(JSON.stringify({ type: "response.output_audio.done" }))).toBeNull();
    expect(events).toHaveLength(beforeDone);
    expect(events.some((event) => event.kind === "interrupted" || event.kind === "ended")).toBe(false);
    expect(socket.closed).toBeNull();
    expect(socket.readyState).toBe(1);
    // It did not quietly become a turn end either: response.done is the event that returns to listening.
    expect(events.some((event) => event.kind === "listening")).toBe(false);
    socket.json({ type: "response.output_audio.delta", delta: pcm.toString("base64") });
    expect(events.at(-1)).toEqual({ kind: "audio", pcm });
  });

  it("drives SPEAKING/listening from response.created and response.done; response.canceled stops and clears playback", async () => {
    const { socket, events, session } = await opened(REALTIME);
    socket.json(created("s"));
    socket.json({ type: "response.created", response_id: "r1" });
    socket.json({ type: "response.output_audio.started", response_id: "r1", tts_type: "chat_tts_text" });
    socket.json({ type: "response.done", response_id: "r1", usage: { total_tokens: 12 } });
    expect(events.map((event) => event.kind)).toEqual(["ready", "speaking", "listening"]);
    socket.json({ type: "response.created", response_id: "r2" });
    socket.json({ type: "response.canceled", response_id: "r2" });
    expect(events.at(-1)).toEqual({ kind: "interrupted" });
    // The bridge cancelled locally: the desktop never sends the deprecated response.cancel.
    expect(session.interrupt()).toBeUndefined();
    expect(socket.sent.some((frame) => String(frame).includes("response.cancel"))).toBe(false);
    expect(readDoubaoEvent(JSON.stringify({ type: "response.canceled" }))).toEqual({ kind: "interrupted" });
    expect(readDoubaoEvent(JSON.stringify({ type: "response.done" }))).toEqual({ kind: "listening" });
  });

  it("accumulates streamed subtitles for the existing assistant/user captions and clears them between turns", async () => {
    const { socket, events } = await opened(REALTIME);
    socket.json(created("s"));
    socket.json({ type: "conversation.item.input_audio_transcription.delta", delta: "今天" });
    socket.json({ type: "conversation.item.input_audio_transcription.delta", delta: "天气" });
    socket.json({ type: "conversation.item.input_audio_transcription.completed", transcript: "今天天气怎么样" });
    expect(events.filter((event) => event.kind === "transcript")).toEqual([
      { kind: "transcript", role: "user", text: "今天" },
      { kind: "transcript", role: "user", text: "今天天气" },
      { kind: "transcript", role: "user", text: "今天天气怎么样" },
    ]);
    socket.json({ type: "response.created", response_id: "r1" });
    socket.json({ type: "response.output_text.delta", delta: "今天" });
    socket.json({ type: "response.output_text.delta", delta: "晴天" });
    socket.json({ type: "response.output_text.done", text: "今天晴天。" });
    expect(events.filter((event) => event.kind === "transcript").slice(-3)).toEqual([
      { kind: "transcript", role: "assistant", text: "今天" },
      { kind: "transcript", role: "assistant", text: "今天晴天" },
      { kind: "transcript", role: "assistant", text: "今天晴天。" },
    ]);
    // A stale incremental after the final text starts a fresh caption, not appended to the old reply.
    socket.json({ type: "response.output_text.delta", delta: "下一句" });
    expect(events.at(-1)).toEqual({ kind: "transcript", role: "assistant", text: "下一句" });
    expect(events.every((event) => event.kind !== "transcript" || !("incremental" in event))).toBe(true);
    expect(readDomesticEvent("doubao-realtime", JSON.stringify({ type: "response.output_text.delta", delta: "你" }))).toEqual({ kind: "transcript", role: "assistant", text: "你", incremental: true });
  });

  it("maps official error events to ended with the vendor code and message", async () => {
    const { socket, events } = await opened(DUPLEX);
    socket.json(created("s"));
    socket.json({ type: "error", error: { type: "invalid_request_error", code: "InvalidParameter", message: "session.model is not supported", param: "session.model", event_id: "evt" } });
    expect(events.at(-1)).toEqual({ kind: "ended", reason: "InvalidParameter: session.model is not supported" });
    expect(doubaoErrorText({ error: { type: "server_error", message: "upstream unavailable" } })).toBe("server_error: upstream unavailable");
    expect(doubaoErrorText({ error: "denied" })).toBe("denied");
    expect(doubaoErrorText({ error: { code: "ResourceNotGranted" } })).toContain("ResourceNotGranted");
    expect(readDoubaoEvent(JSON.stringify({ type: "error", error: { code: "QuotaExceeded", message: "quota exhausted" } }))).toEqual({ kind: "ended", reason: "QuotaExceeded: quota exhausted" });
  });

  it("never treats binary frames or alien JSON as PCM, MOSS actions or playback interrupts", async () => {
    const { socket, events } = await opened(REALTIME);
    socket.json(created("s"));
    const before = events.length;
    socket.binary(Buffer.from([0x34, 0x12, 0xfe, 0xff]));
    socket.text(JSON.stringify({ action: "attach_session", session_id: null }));
    socket.text(JSON.stringify({ action: "response.audio.stop", data: { run_id: "r" } }));
    socket.text("not json at all");
    socket.json({ type: "response.audio.delta", delta: Buffer.from([1, 2]).toString("base64") });
    socket.json({ type: "input_audio_buffer.speech_started" });
    expect(events.slice(before)).toEqual([]);
    // A text frame delivered as a Buffer (ws does this) is still official JSON and is parsed.
    socket.text(JSON.stringify({ type: "response.output_audio.delta", delta: Buffer.from([1, 2]).toString("base64") }));
    expect(events.at(-1)).toEqual({ kind: "audio", pcm: Buffer.from([1, 2]) });
    expect(socket.sent.every((frame) => !Buffer.isBuffer(frame))).toBe(true);
    expect(socket.sent.map(String).join(" ")).not.toMatch(/attach_session|mic_state|playback\./);
  });
});

describe("camera uplink on Doubao-Seed-Realtime-1.0", () => {
  it("sends official input_image_buffer.append JPEG frames only after ready, at most 2 per second, with incrementing frame ids and no timestamp", async () => {
    let clock = 5_000;
    const { socket, session } = await opened(REALTIME, { now: () => clock });
    expect(session.sendVideoFrame(jpeg)).toBe(false);
    expect(socket.sent).toHaveLength(1);
    socket.json(created("s"));
    expect(session.sendVideoFrame(jpeg)).toBe(true);
    const first = sentJson(socket, 1);
    expect(first).toEqual({ type: "input_image_buffer.append", event_id: "event_2", image: jpeg.toString("base64"), frame_id: "frame_1" });
    expect(Object.keys(first).sort()).toEqual(["event_id", "frame_id", "image", "type"]);
    expect(first).not.toHaveProperty("timestamp");
    expect(first).not.toHaveProperty("ts");
    expect(typeof socket.sent[1]).toBe("string");
    // 499 ms later: too fast, the driver refuses to exceed the official ceiling.
    clock += 499;
    expect(session.sendVideoFrame(jpeg)).toBe(false);
    expect(socket.sent).toHaveLength(2);
    // Exactly 500 ms after the last accepted frame and later: accepted with the next ids.
    clock += 500;
    expect(session.sendVideoFrame(jpeg)).toBe(true);
    clock += 700;
    expect(session.sendVideoFrame(jpeg)).toBe(true);
    expect(socket.sent.slice(1).map((frame) => JSON.parse(String(frame)))).toMatchObject([
      { type: "input_image_buffer.append", frame_id: "frame_1", event_id: "event_2" },
      { type: "input_image_buffer.append", frame_id: "frame_2", event_id: "event_3" },
      { type: "input_image_buffer.append", frame_id: "frame_3", event_id: "event_4" },
    ]);
    // Audio and video share the one JSON text socket without interfering with each other.
    session.sendPcm(Buffer.from([1, 2]));
    expect(JSON.parse(String(socket.sent.at(-1)))).toEqual({ type: "input_audio_buffer.append", audio: Buffer.from([1, 2]).toString("base64") });
  });

  it("rejects non-JPEG, oversized frames and Seeduplex video without consuming a frame id", async () => {
    let clock = 1_000;
    const { socket, session } = await opened(REALTIME, { now: () => clock });
    socket.json(created("s"));
    expect(session.sendVideoFrame(Buffer.from("not a jpeg"))).toBe(false);
    expect(session.sendVideoFrame(Buffer.from([0xff, 0xd8, 0xff, ...Array(DOUBAO_MAX_VIDEO_BYTES).fill(1)]))).toBe(false);
    expect(socket.sent).toHaveLength(1);
    expect(session.sendVideoFrame(Buffer.concat([jpeg, Buffer.alloc(DOUBAO_MAX_VIDEO_BYTES - jpeg.length, 7)]))).toBe(true);
    expect(sentJson(socket, 1).frame_id).toBe("frame_1");

    const duplex = await opened(DUPLEX, { now: () => clock });
    duplex.socket.json(created("s2"));
    clock += 10_000;
    expect(duplex.session.sendVideoFrame(jpeg)).toBe(false);
    expect(duplex.socket.sent).toHaveLength(1);
  });

  it("lets the bridge clamp a too-fast interval back up to the official 500 ms", async () => {
    let clock = 0;
    const { socket, session } = await opened(REALTIME, { now: () => clock, minVideoIntervalMs: 10 });
    socket.json(created("s"));
    expect(session.sendVideoFrame(jpeg)).toBe(true);
    clock += 100;
    expect(session.sendVideoFrame(jpeg)).toBe(false);
    clock += 400;
    expect(session.sendVideoFrame(jpeg)).toBe(true);
  });
});

describe("session close", () => {
  it("sends session.close first, keeps the socket until session.closed, and sends no input while closing", async () => {
    let clock = 0;
    const { socket, events, session } = await opened(REALTIME, { now: () => clock });
    socket.json(created("s"));
    clock = 1_000;
    expect(session.sendVideoFrame(jpeg)).toBe(true);
    const before = socket.sent.length;
    let ended = false;
    session.close("hung up");
    expect(socket.closed).toBeNull();
    expect(socket.sent).toHaveLength(before + 1);
    const closeFrame = sentJson(socket, before);
    expect(closeFrame.type).toBe("session.close");
    expect(typeof closeFrame.event_id).toBe("string");
    expect(socket.sent.every((frame) => !Buffer.isBuffer(frame))).toBe(true);
    // Nothing else may be sent after session.close.
    session.close("again");
    clock += 2_000;
    session.sendPcm(Buffer.from([1, 2]));
    expect(session.sendVideoFrame(jpeg)).toBe(false);
    expect(socket.sent).toHaveLength(before + 1);
    expect(socket.closed).toBeNull();
    socket.json({ type: "response.done" });
    socket.json({ type: "error", error: { message: "late" } });
    socket.json({ type: "session.closed", session: {} });
    expect(socket.closed).toEqual({ code: 1000, reason: "hung up" });
    socket.emit("close", 1000, Buffer.from("hung up"));
    expect(events.some((event) => event.kind === "ended")).toBe(false);
    ended = true;
    expect(ended).toBe(true);
  });

  it("falls back to closing the socket when session.closed never arrives before the timeout", async () => {
    const { socket, events, session } = await opened(REALTIME, { closeTimeoutMs: 25 });
    socket.json(created("s"));
    session.close();
    expect(socket.closed).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(socket.closed?.code).toBe(1000);
    expect(socket.sent.filter((frame) => String(frame).includes('"session.close"'))).toHaveLength(1);
    expect(events.some((event) => event.kind === "ended")).toBe(false);
  });

  it("reports an unsolicited session.closed or socket drop as ended", async () => {
    const first = await opened(REALTIME);
    first.socket.json(created("s"));
    first.socket.json({ type: "session.closed" });
    expect(first.events.at(-1)).toEqual({ kind: "ended", reason: "The provider closed the session." });
    const second = await opened(DUPLEX);
    second.socket.json(created("s"));
    second.socket.emit("close", 1011, Buffer.from("vendor restart"));
    expect(second.events.at(-1)).toMatchObject({ kind: "ended", reason: expect.stringContaining("vendor restart") });
  });

  it("probes a Doubao provider with the official session.create and closes it politely", async () => {
    const socket = new FakeSocket();
    const probe = probeDomesticSession(REALTIME, { connect: () => socket, timeoutMs: 2_000 });
    socket.open();
    // waitForOpen resolves on a microtask; the probe then sends its opening frame.
    await Promise.resolve();
    await Promise.resolve();
    expect(sentJson(socket, 0).type).toBe("session.create");
    socket.json(created("probe"));
    expect(await probe).toMatchObject({ ok: true, provider: expect.stringContaining("Realtime") });
    expect(sentJson(socket, 1)).toMatchObject({ type: "session.close" });
    expect(socket.closed?.code).toBe(1000);
  });
});
