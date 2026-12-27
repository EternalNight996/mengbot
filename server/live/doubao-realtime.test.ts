import { afterEach, describe, expect, it, vi } from "vitest";
import { DOUBAO_AV_ENDPOINT } from "../../shared/doubao-realtime-wire.ts";
import { DOUBAO_AV_DEFAULT_CLOSE_GRACE_MS, DOUBAO_AV_DEFAULT_CONNECT_TIMEOUT_MS, DOUBAO_AV_DEFAULT_CREATE_TIMEOUT_MS,
  DoubaoAvConfigError, DoubaoAvSession, type DoubaoAvCloseInfo, type DoubaoAvConnect, type DoubaoAvFailure, type DoubaoAvSessionEvent, type DoubaoAvSessionOptions, type DoubaoAvSocket } from "./doubao-realtime.ts";

const FAKE_KEY = "sk-test-not-real-av-key";
const VOICE = "test_voice";
type Listener = (...args: unknown[]) => void;
class FakeSocket {
  bufferedAmount = 0; sent: string[] = []; lastCallback?: (error?: Error) => void; throwOnSend = false; closeThrows = false;
  readonly closed: Array<[number | undefined, string | undefined]> = [];
  private readonly listeners = new Map<string, Listener[]>();
  send(data: string, callback?: (error?: Error) => void): void {
    if (this.throwOnSend) throw new Error("fake socket send threw");
    this.sent.push(data); this.lastCallback = callback;
  }
  close(code?: number, reason?: string): void { this.closed.push([code, reason]); if (this.closeThrows) throw new Error("fake socket close threw"); }
  on(event: string, listener: Listener): unknown { const list = this.listeners.get(event) ?? []; list.push(listener); this.listeners.set(event, list); return this; }
  emit(event: string, ...args: unknown[]): void { for (const listener of [...(this.listeners.get(event) ?? [])]) listener(...args); }
}

function setup(extra: Partial<DoubaoAvSessionOptions> = {}) {
  vi.useFakeTimers();
  const socket = new FakeSocket(); const events: DoubaoAvSessionEvent[] = []; const time = { value: 0 }; let attempts = 0; let eventSequence = 0;
  let connected: { url: string; headers: Record<string, string> } | undefined;
  const connect: DoubaoAvConnect = (url, headers) => { attempts += 1; connected = { url, headers }; return socket as unknown as DoubaoAvSocket; };
  const session = new DoubaoAvSession({ key: FAKE_KEY, voice: VOICE, connect, now: () => time.value, newEventId: () => `evt_${++eventSequence}`, onEvent: (event) => { events.push(event); }, ...extra });
  return { session, socket, events, time, get connected() { return connected; }, get attempts() { return attempts; } };
}
type Harness = ReturnType<typeof setup>;
function becomeReady(h: Harness): void {
  const before = h.socket.sent.length; h.socket.emit("open"); expect(h.socket.sent).toHaveLength(before + 1);
  const created = JSON.parse(h.socket.sent[before]!) as Record<string, unknown>; expect(created.type).toBe("session.create");
  h.socket.emit("message", JSON.stringify({ type: "session.created", event: { session: { id: "sess_av_1" } } }));
  expect(h.session.state).toBe("ready");
}
const jpeg = (...body: number[]): Uint8Array => Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, ...body, 0xff, 0xd9]);
const failures = (events: DoubaoAvSessionEvent[]): DoubaoAvFailure[] => events.flatMap((event) => event.kind === "failure" ? [event.failure] : []);
const closedEvents = (events: DoubaoAvSessionEvent[]): DoubaoAvCloseInfo[] => events.flatMap((event) => event.kind === "closed" ? [event.info] : []);
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("Doubao AV server connector (injected socket, no network)", () => {
  it("validates configuration without leaking the key and uses bounded defaults", () => {
    const invalid: Array<[Record<string, unknown>, string]> = [
      [{ voice: VOICE }, "invalid_api_key"], [{ key: " ", voice: VOICE }, "invalid_api_key"], [{ key: "has space", voice: VOICE }, "invalid_api_key"],
      [{ key: FAKE_KEY, voice: "bad voice" }, "invalid_voice"], [{ key: FAKE_KEY, voice: VOICE, video: "true" }, "invalid_options"],
      [{ key: FAKE_KEY, voice: VOICE, connect: "not-a-function" }, "invalid_options"], [{ key: FAKE_KEY, voice: VOICE, connectTimeoutMs: 0 }, "invalid_timeout"],
      [{ key: FAKE_KEY, voice: VOICE, maxAudioBufferedBytes: 63 }, "invalid_budget"], [{ key: FAKE_KEY, voice: VOICE, maxJpegBytes: 7 }, "invalid_budget"],
    ];
    for (const [bad, code] of invalid) { let caught: unknown; try { new DoubaoAvSession(bad as unknown as DoubaoAvSessionOptions); } catch (error) { caught = error; } expect(caught).toBeInstanceOf(DoubaoAvConfigError); expect((caught as DoubaoAvConfigError).code).toBe(code); expect(String((caught as Error).message)).not.toContain(FAKE_KEY); }
    expect([DOUBAO_AV_DEFAULT_CONNECT_TIMEOUT_MS, DOUBAO_AV_DEFAULT_CREATE_TIMEOUT_MS, DOUBAO_AV_DEFAULT_CLOSE_GRACE_MS]).toEqual([15000, 15000, 3000]);
  });

  it("sends only session.create on open and becomes ready once on nested session.created", async () => {
    const h = setup({ instructions: "Speak briefly." });
    expect(h.attempts).toBe(1); expect(h.session.state).toBe("connecting"); expect(h.connected).toEqual({ url: DOUBAO_AV_ENDPOINT, headers: { "X-Api-Key": FAKE_KEY } });
    expect(h.socket.sent).toEqual([]); expect(h.session.sendAudio(new Uint8Array(640))).toBe("not-ready"); expect(h.session.interrupt()).toBe(false);
    h.socket.emit("open"); expect(h.socket.sent).toHaveLength(1); expect(JSON.parse(h.socket.sent[0]!)).toMatchObject({ type: "session.create", event_id: "evt_1", session: { model: "1.3.0.0", instructions: "Speak briefly.", audio: { output: { voice: VOICE } } } }); const createSession = (JSON.parse(h.socket.sent[0]!) as { session: Record<string, unknown> }).session; expect(createSession).not.toHaveProperty("video");
    expect(h.attempts).toBe(1); expect(h.socket.sent[0]).not.toContain(FAKE_KEY);
    h.socket.emit("message", JSON.stringify({ type: "session.updated" })); expect(h.session.state).toBe("creating"); expect(h.session.sendAudio(new Uint8Array(640))).toBe("not-ready");
    h.socket.emit("message", JSON.stringify({ type: "session.created", event: { session: { id: "  sess_1  " } } }));
    await expect(h.session.whenReady).resolves.toEqual({ ok: true, sessionId: "sess_1" });
    expect(h.events.filter((event) => event.kind === "ready")).toEqual([{ kind: "ready", sessionId: "sess_1", model: "1.3.0.0", inputRate: 16000, outputRate: 24000, videoDeclared: false, videoGate: false }]);
    h.socket.emit("message", JSON.stringify({ type: "session.created", event: { session: { id: "sess_1" } } })); expect(h.events.at(-1)).toEqual({ kind: "ignored", type: "session.created" }); expect(h.events.filter((event) => event.kind === "ready")).toHaveLength(1);
    expect(h.socket.sent).toHaveLength(1);
  });

  it("recognises Node Buffer text and emits only neutral downlink events", () => {
    const h = setup(); becomeReady(h);
    h.socket.emit("message", Buffer.from(JSON.stringify({ type: "conversation.item.input_audio_transcription.delta", delta: "hi" })));
    h.socket.emit("message", JSON.stringify({ type: "response.output_text.delta", response_id: "resp_1", delta: "hello" }));
    h.socket.emit("message", JSON.stringify({ type: "response.output_audio.delta", response_id: "resp_1", delta: "AP8=" }));
    h.socket.emit("message", JSON.stringify({ type: "response.done", response_id: "resp_1", extra: "not-forwarded" }));
    const transcript = h.events.find((event) => event.kind === "transcript" && event.role === "assistant"); expect(transcript).toEqual({ kind: "transcript", role: "assistant", text: "hello", final: false, responseId: "resp_1" });
    const audio = h.events.find((event) => event.kind === "audio"); expect(audio?.kind).toBe("audio"); if (audio?.kind === "audio") { expect(Buffer.isBuffer(audio.pcm)).toBe(true); expect([...audio.pcm]).toEqual([0, 255]); expect(audio.responseId).toBe("resp_1"); }
    expect(h.events.at(-1)).toEqual({ kind: "response-done", responseId: "resp_1" }); expect(h.session.state).toBe("ready");
  });

  it("accounts for audio success, validation, mute, backpressure and interrupt without claiming receipt", () => {
    const h = setup(); becomeReady(h); const pcm = new Uint8Array(640); pcm[639] = 9;
    expect(h.session.sendAudio(pcm)).toBe("sent"); expect(JSON.parse(h.socket.sent.at(-1)!)).toMatchObject({ type: "input_audio_buffer.append", event_id: "evt_2" });
    for (const bad of [new Uint8Array(), new Uint8Array(1), new Uint8Array(642), "not-bytes"]) expect(h.session.sendAudio(bad as Uint8Array)).toBe("invalid");
    h.socket.bufferedAmount = 65537; expect(h.session.sendAudio(pcm)).toBe("backpressure"); h.socket.bufferedAmount = 65536; expect(h.session.sendAudio(pcm)).toBe("sent");
    expect(h.session.setAudioMuted(true)).toBe(true); expect(h.session.microphoneMuted).toBe(true); expect(JSON.parse(h.socket.sent.at(-1)!)).toEqual({ type: "input_audio_mute.commit", event_id: "evt_4" });
    const count = h.socket.sent.length; expect(h.session.setAudioMuted(true)).toBe(true); expect(h.socket.sent).toHaveLength(count); expect(h.session.sendAudio(pcm)).toBe("muted");
    expect(h.session.setAudioMuted(false)).toBe(true); expect(h.session.microphoneMuted).toBe(false); expect(JSON.parse(h.socket.sent.at(-1)!)).toEqual({ type: "input_audio_unmute.commit", event_id: "evt_5" }); expect(h.session.sendAudio(pcm)).toBe("sent");
    expect(h.session.interrupt()).toBe(true); expect(h.socket.sent.at(-1)).toBe("{\"type\":\"response.cancel\"}");
    const stats = h.session.stats(); expect(stats.audioFramesSent).toBe(3); expect(stats.audioBytesSent).toBe(1920); expect(stats.audioRejected).toEqual({ notReady: 0, muted: 1, invalid: 4, backpressure: 1, sendFailed: 0 });
    stats.audioRejected.invalid = 999; expect(h.session.stats().audioRejected.invalid).toBe(4); expect(JSON.stringify(h.session.stats())).not.toContain(FAKE_KEY);
  });

  it("fails closed on synchronous throw, async callback error and an invalid local event id", async () => {
    const thrown = setup(); becomeReady(thrown); thrown.socket.throwOnSend = true; expect(thrown.session.sendAudio(new Uint8Array(640))).toBe("send-failed");
    expect(thrown.session.state).toBe("closed"); expect(failures(thrown.events).at(-1)).toMatchObject({ code: "send_failed", phase: "ready", retryable: true }); expect(thrown.session.stats().audioRejected.sendFailed).toBe(1);
    const asyncError = setup(); becomeReady(asyncError); expect(asyncError.session.sendAudio(new Uint8Array(640))).toBe("sent"); asyncError.socket.lastCallback?.(new Error("fake async send error")); expect(asyncError.session.state).toBe("closed"); expect(closedEvents(asyncError.events).at(-1)).toEqual({ reason: "send-failed", requestedByClient: false });
    const ids = ["evt_init", "bad id"]; const badId = setup({ newEventId: () => ids.shift() ?? "evt_extra" }); becomeReady(badId); expect(badId.session.sendAudio(new Uint8Array(640))).toBe("send-failed"); expect(badId.session.state).toBe("closed"); expect(failures(badId.events).at(-1)).toMatchObject({ code: "send_failed", retryable: false });
  });

  it("paces video at two per clamped 1000 ms window, 500 ms apart, without spending a slot on rejected frames", () => {
    const h = setup({ video: true, maxVideoBufferedBytes: 65536, maxJpegBytes: 1024 }); becomeReady(h); const frame = jpeg(1, 2, 3);
    expect(h.session.stats()).toMatchObject({ videoDeclared: true, videoGate: true, videoEpoch: 0 });
    expect(h.session.sendVideoFrame(frame, { epoch: 0 })).toBe("sent"); h.time.value = 250; expect(h.session.sendVideoFrame(frame)).toBe("rate-limited"); h.time.value = 499; expect(h.session.sendVideoFrame(frame)).toBe("rate-limited");
    h.time.value = 500; expect(h.session.sendVideoFrame(frame)).toBe("sent"); h.time.value = 999; expect(h.session.sendVideoFrame(frame)).toBe("rate-limited"); h.time.value = 1000; expect(h.session.sendVideoFrame(frame)).toBe("sent");
    const sentFrames = h.socket.sent.slice(1).map((raw) => JSON.parse(raw) as Record<string, unknown>); expect(sentFrames.map((item) => item.frame_id)).toEqual(["frame_1", "frame_2", "frame_3"]); expect(sentFrames.every((item) => item.type === "input_image_buffer.append" && typeof item.event_id === "string" && typeof item.image === "string")).toBe(true);
    h.time.value = 250; expect(h.session.sendVideoFrame(frame)).toBe("rate-limited"); h.time.value = 1500; expect(h.session.sendVideoFrame(frame)).toBe("sent");
    expect(h.session.stats()).toMatchObject({ videoFramesSent: 4, videoBytesSent: frame.byteLength * 4, lastVideoSentAt: 1500 }); expect(h.session.stats().videoDropped).toMatchObject({ rate: 4, invalid: 0, oversize: 0, backpressure: 0 });
  });

  it("drops invalid, oversize and backpressured JPEGs before accepting frames; never retries", () => {
    const h = setup({ video: true, maxJpegBytes: 16, maxVideoBufferedBytes: 65536 }); becomeReady(h); const frame = jpeg(1, 2, 3); const before = h.socket.sent.length;
    expect(h.session.sendVideoFrame(jpeg().slice(0, -1))).toBe("invalid-jpeg"); expect(h.session.sendVideoFrame("jpeg" as unknown as Uint8Array)).toBe("invalid-jpeg"); expect(h.session.sendVideoFrame(jpeg(...new Array(10).fill(1)))).toBe("oversize");
    h.socket.bufferedAmount = 65537; expect(h.session.sendVideoFrame(frame)).toBe("backpressure"); expect(h.socket.sent.length).toBe(before); h.socket.bufferedAmount = 65536; expect(h.session.sendVideoFrame(frame)).toBe("sent");
    h.time.value = 500; h.socket.bufferedAmount = 65537; expect(h.session.sendVideoFrame(frame)).toBe("backpressure");
    expect(h.session.stats().videoDropped).toMatchObject({ invalid: 2, oversize: 1, backpressure: 2, rate: 0, sendFailed: 0 }); expect(h.session.stats().videoFramesSent).toBe(1); expect(h.socket.sent.length).toBe(before + 1);
  });

  it("enforces declared video, local gate, epoch freshness and closed-session rejection", async () => {
    const audioOnly = setup(); becomeReady(audioOnly); expect(audioOnly.session.setVideoGate(true)).toBe(false); expect(audioOnly.session.sendVideoFrame(jpeg())).toBe("video-disabled"); expect(audioOnly.session.setVideoGate(false)).toBe(true); expect(audioOnly.session.videoEpoch).toBe(0);
    const h = setup({ video: true }); becomeReady(h); const frame = jpeg(9); expect(h.session.sendVideoFrame(frame, { epoch: 0 })).toBe("sent"); expect(h.session.setVideoGate(false)).toBe(true); expect(h.session.videoEpoch).toBe(1); expect(h.session.setVideoGate(false)).toBe(true); expect(h.session.videoEpoch).toBe(1);
    h.time.value = 1000; expect(h.session.sendVideoFrame(frame)).toBe("video-gate-closed"); expect(h.session.sendVideoFrame(frame, { epoch: 0 })).toBe("stale-epoch"); expect(h.session.setVideoGate(true)).toBe(true); expect(h.session.videoEpoch).toBe(2); expect(h.session.setVideoGate(true)).toBe(true); expect(h.session.videoEpoch).toBe(2); expect(h.session.sendVideoFrame(frame, { epoch: 0 })).toBe("stale-epoch"); expect(h.session.sendVideoFrame(frame, { epoch: 2 })).toBe("sent");
    expect(h.session.stats().videoDropped).toMatchObject({ gateClosed: 1, staleEpoch: 2, rate: 0 });
    const pending = h.session.close(); h.socket.emit("message", JSON.stringify({ type: "session.closed" })); await expect(pending).resolves.toEqual({ reason: "session.closed", requestedByClient: true }); expect(h.session.videoEpoch).toBe(3); expect(h.session.stats().videoGate).toBe(false); expect(h.session.setVideoGate(true)).toBe(false); expect(h.session.sendVideoFrame(frame)).toBe("not-ready"); expect(h.session.stats().videoDropped.notReady).toBe(1); expect(h.session.stats().videoFramesSent).toBe(2);
  });

  it("reports local connect/create timeouts and never rejects whenReady", async () => {
    const connect = setup({ connectTimeoutMs: 100 }); expect(connect.session.state).toBe("connecting"); await vi.advanceTimersByTimeAsync(99); expect(connect.session.state).toBe("connecting"); await vi.advanceTimersByTimeAsync(1); expect(connect.session.state).toBe("closed"); await expect(connect.session.whenReady).resolves.toMatchObject({ ok: false, failure: { code: "connect_timeout", phase: "connect", retryable: true } }); expect(closedEvents(connect.events)).toEqual([{ reason: "connect-timeout", requestedByClient: false }]);
    const create = setup({ createTimeoutMs: 100 }); create.socket.emit("open"); expect(create.session.state).toBe("creating"); await vi.advanceTimersByTimeAsync(100); await expect(create.session.whenReady).resolves.toMatchObject({ ok: false, failure: { code: "create_timeout", phase: "create", retryable: true } }); expect(closedEvents(create.events)).toEqual([{ reason: "create-timeout", requestedByClient: false }]);
    vi.useRealTimers(); const throwing = setup(); throwing.socket.throwOnSend = true; throwing.socket.emit("open"); await expect(throwing.session.whenReady).resolves.toMatchObject({ ok: false, failure: { code: "send_failed", phase: "create", retryable: true } });
  });

  it("classifies upgrade refusals and drains without reading arbitrary body fields", async () => {
    const limited = setup(); const resume = vi.fn(); let getterReads = 0; const response: Record<string, unknown> = { statusCode: 429, headers: { "retry-after": "7" }, resume, get body() { getterReads += 1; return "SECRET-REFUSAL-BODY"; } };
    limited.socket.emit("unexpected-response", {}, response); expect(resume).toHaveBeenCalledTimes(1); expect(getterReads).toBe(0); const fail = failures(limited.events).at(-1); expect(fail).toMatchObject({ code: "handshake_refused", phase: "connect", retryable: true, httpStatus: 429 }); expect(fail?.message).not.toContain("SECRET-REFUSAL-BODY"); expect(limited.events.filter((event) => event.kind === "failure" || event.kind === "closed").map((event) => JSON.stringify(event)).join(" ")).not.toContain("SECRET-REFUSAL-BODY"); await expect(limited.session.whenReady).resolves.toMatchObject({ ok: false, failure: { code: "handshake_refused" } }); expect(limited.socket.closed).toEqual([]);
    for (const [status, retryable] of [[401, false], [402, false], [403, false], [503, true], [404, false]] as const) { const h = setup(); h.socket.emit("unexpected-response", {}, { statusCode: status, headers: {}, resume: vi.fn() }); expect(failures(h.events).at(-1)).toMatchObject({ code: "handshake_refused", httpStatus: status, retryable }); expect(failures(h.events).at(-1)?.retryAfterSeconds).toBeUndefined(); }
    // A gateway 402 is an account-balance refusal (not retryable, not a network error) and never reads the body.
    const unpaid = setup({ key: undefined, auth: { kind: "mengbot", key: "mb-gateway-test-token" }, endpoint: "wss://apikey.mengbot.com.cn/api/v1/realtime/volc-realtime" }); const resume402 = vi.fn(); unpaid.socket.emit("unexpected-response", {}, { statusCode: 402, headers: {}, resume: resume402, get body() { throw new Error("must not read refusal body"); } });
    expect(failures(unpaid.events).at(-1)).toMatchObject({ code: "handshake_refused", httpStatus: 402, retryable: false }); expect(failures(unpaid.events).at(-1)?.message).toContain("额度不足"); expect(failures(unpaid.events).at(-1)?.message).toContain("HTTP 402"); expect(resume402).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(unpaid.events)).not.toContain("mb-gateway-test-token");
  });

  it("redacts upstream errors and never places vendor payload or credentials in events", () => {
    const h = setup(); becomeReady(h); const fakeBearer = "Bearer fake-token-must-not-leak"; h.socket.emit("message", JSON.stringify({ type: "error", error: { message: `Authorization: ${fakeBearer}; key=${FAKE_KEY}; see https://vendor.invalid/path?token=fake`, code: "quota_exceeded" }, raw: { payload: "RAW-PAYLOAD-MUST-NOT-LEAK" } }));
    expect(h.session.state).toBe("closed"); expect(closedEvents(h.events).at(-1)).toEqual({ reason: "upstream-error", requestedByClient: false }); expect(failures(h.events).at(-1)).toMatchObject({ code: "upstream_error", phase: "ready", retryable: false, upstreamCode: "quota_exceeded" });
    const observable = JSON.stringify({ events: h.events, stats: h.session.stats(), sent: h.socket.sent }); for (const forbidden of [FAKE_KEY, "fake-token-must-not-leak", "vendor.invalid", "RAW-PAYLOAD-MUST-NOT-LEAK"]) expect(observable).not.toContain(forbidden); expect(failures(h.events).at(-1)?.message).toContain("[已隐藏]");
  });

  it("fails closed on malformed, non-text, oversized and invalid downlink without emitting PCM", async () => {
    const cases: Array<[string, (h: Harness) => void]> = [
      ["malformed_json", (h) => { h.socket.emit("message", "{not json"); }], ["non_text", (h) => { h.socket.emit("message", Buffer.from([1, 2]), true); }],
      ["frame_too_large", (h) => { h.socket.emit("message", "x".repeat(512 * 1024 + 1)); }],
    ];
    for (const [issue, run] of cases) { const h = setup(); h.socket.emit("open"); run(h); expect(h.session.state).toBe("closed"); expect(failures(h.events).at(-1)).toMatchObject({ code: "protocol_error", phase: "create", retryable: false, protocolIssue: issue }); expect(h.socket.closed).toEqual([[1002, "protocol error"]]); await expect(h.session.whenReady).resolves.toMatchObject({ ok: false, failure: { code: "protocol_error", protocolIssue: issue } }); }
    const missing = setup(); missing.socket.emit("open"); missing.socket.emit("message", JSON.stringify({ type: "session.created", event: { session: {} } })); await expect(missing.session.whenReady).resolves.toMatchObject({ ok: false, failure: { code: "protocol_error", protocolIssue: "missing_session_id" } }); expect(missing.events.some((event) => event.kind === "ready" || event.kind === "audio")).toBe(false);
    const badAudio = setup(); becomeReady(badAudio); badAudio.socket.emit("message", JSON.stringify({ type: "response.output_audio.delta", delta: "AA==" })); expect(badAudio.events.some((event) => event.kind === "audio")).toBe(false); expect(failures(badAudio.events).at(-1)).toMatchObject({ protocolIssue: "invalid_audio_delta", phase: "ready" }); expect(badAudio.session.state).toBe("closed");
  });

  it("closes idempotently before ready and aborts locally even when socket.close throws", async () => {
    const h = setup(); const first = h.session.close(); const duplicate = h.session.close(); await expect(first).resolves.toEqual({ reason: "local", requestedByClient: true }); await expect(duplicate).resolves.toEqual({ reason: "local", requestedByClient: true }); expect(h.session.state).toBe("closed"); expect(h.socket.closed).toEqual([[1000, "client closed"]]); await expect(h.session.close()).resolves.toEqual({ reason: "local", requestedByClient: true }); await expect(h.session.whenReady).resolves.toMatchObject({ ok: false, failure: { code: "cancelled", phase: "connect", retryable: false } }); h.socket.emit("open"); expect(h.socket.sent).toEqual([]); expect(h.session.setAudioMuted(true)).toBe(false); expect(h.session.sendVideoFrame(jpeg())).toBe("not-ready");
    const late: DoubaoAvSessionEvent[] = []; h.session.onEvent((event) => late.push(event)); h.socket.emit("message", JSON.stringify({ type: "session.closed" })); expect(late).toEqual([]);
    const stubborn = setup({ video: true }); becomeReady(stubborn); stubborn.socket.emit("message", JSON.stringify({ type: "session.created", event: { session: { id: "sess_2" } } })); stubborn.session.setAudioMuted(true); stubborn.socket.closeThrows = true; const stubbornClosing = stubborn.session.close(); stubborn.socket.emit("message", JSON.stringify({ type: "session.closed" })); await expect(stubbornClosing).resolves.toEqual({ reason: "session.closed", requestedByClient: true }); expect(stubborn.session.microphoneMuted).toBe(false); expect(stubborn.session.videoEpoch).toBe(1);
  });

  it("correlates graceful close with session.closed and times out after the grace window", async () => {
    const h = setup({ video: true }); becomeReady(h); const closing = h.session.close(); expect(h.session.close()).toBe(closing); expect(h.session.state).toBe("closing"); expect(JSON.parse(h.socket.sent.at(-1)!)).toEqual({ type: "session.close", event_id: "evt_2" }); expect(h.session.sendAudio(new Uint8Array(640))).toBe("not-ready"); expect(h.session.sendVideoFrame(jpeg())).toBe("not-ready"); expect(h.session.interrupt()).toBe(false);
    h.socket.emit("message", JSON.stringify({ type: "response.output_audio.delta", delta: "AP8=" })); h.socket.emit("message", JSON.stringify({ type: "session.closed" })); await expect(closing).resolves.toEqual({ reason: "session.closed", requestedByClient: true }); expect(h.socket.closed).toEqual([[1000, "session closed"]]); expect(h.events.some((event) => event.kind === "audio")).toBe(false); expect(h.events.some((event) => event.kind === "failure")).toBe(false); expect(closedEvents(h.events)).toEqual([{ reason: "session.closed", requestedByClient: true }]); expect(h.session.stats().audioRejected.notReady).toBe(1);
    const timed = setup({ closeGraceMs: 100 }); becomeReady(timed); const pending = timed.session.close(); await vi.advanceTimersByTimeAsync(99); expect(timed.session.state).toBe("closing"); await vi.advanceTimersByTimeAsync(1); await expect(pending).resolves.toEqual({ reason: "grace-timeout", requestedByClient: true }); expect(timed.socket.closed).toEqual([[1000, "close grace timeout"]]);
  });

  it("maps unsolicited close/error, including during client close, and isolates listener exceptions", async () => {
    const unsolicited = setup(); becomeReady(unsolicited); unsolicited.socket.emit("close", 4001); await expect(unsolicited.session.whenReady).resolves.toEqual({ ok: true, sessionId: "sess_av_1" }); expect(failures(unsolicited.events).at(-1)).toMatchObject({ code: "transport_closed", phase: "ready", retryable: true, closeCode: 4001 }); expect(closedEvents(unsolicited.events)).toEqual([{ reason: "transport-closed", requestedByClient: false }]); expect(unsolicited.socket.closed).toEqual([]);
    const early = setup(); becomeReady(early); early.socket.emit("message", JSON.stringify({ type: "session.closed" })); expect(failures(early.events).at(-1)).toMatchObject({ code: "transport_closed", retryable: true, phase: "ready" }); expect(closedEvents(early.events)).toEqual([{ reason: "upstream-closed", requestedByClient: false }]);
    const errored = setup(); becomeReady(errored); errored.socket.emit("error", new Error(`network ${FAKE_KEY}`)); expect(closedEvents(errored.events)).toEqual([{ reason: "transport-error", requestedByClient: false }]); expect(failures(errored.events).at(-1)).toMatchObject({ code: "transport_error", retryable: true }); expect(JSON.stringify(errored.events)).not.toContain(FAKE_KEY);
    const closing = setup(); becomeReady(closing); const pending = closing.session.close(); closing.socket.emit("close", 1001); await expect(pending).resolves.toEqual({ reason: "transport-closed", requestedByClient: true }); expect(closing.socket.closed).toEqual([]); expect(closing.events.some((event) => event.kind === "failure")).toBe(false);
    const noisy = setup(); noisy.session.onEvent(() => { throw new Error("consumer bug"); }); becomeReady(noisy); const off = noisy.session.onEvent(() => { throw new Error("removed consumer"); }); off(); expect(noisy.session.state).toBe("ready"); await expect(noisy.session.whenReady).resolves.toEqual({ ok: true, sessionId: "sess_av_1" });
  });
});

describe("Doubao AV session stays vendor-direct by default and accepts a MengBot gateway relay", () => {
  const GATEWAY_URL = "wss://apikey.mengbot.com.cn/api/v1/realtime/volc-realtime";
  const GATEWAY_TOKEN = "mb-gateway-av-token-fixture";

  it("keeps the default direct parameters: official endpoint, X-Api-Key only, wire model 1.3.0.0 and no video unless declared", () => {
    const h = setup();
    expect(h.connected).toEqual({ url: DOUBAO_AV_ENDPOINT, headers: { "X-Api-Key": FAKE_KEY } });
    expect(Object.keys(h.connected!.headers)).toEqual(["X-Api-Key"]);
    h.socket.emit("open");
    const frame = JSON.parse(h.socket.sent[0]!) as { type: string; session: Record<string, unknown> };
    expect(frame).toMatchObject({ type: "session.create", session: { model: "1.3.0.0" } });
    expect(frame.session).not.toHaveProperty("video");
    expect(frame.session).not.toHaveProperty("extension");
    expect(h.socket.sent[0]).not.toContain(FAKE_KEY);
  });

  it("dials the MengBot SeedRealtime route with Bearer auth, no X-Api-Key, no query token and declares camera in session.video only", async () => {
    const h = setup({ key: undefined, auth: { kind: "mengbot", key: GATEWAY_TOKEN }, endpoint: GATEWAY_URL, model: "1.3.0.0", video: true, instructions: "Answer briefly." });
    expect(h.connected).toEqual({ url: GATEWAY_URL, headers: { Authorization: `Bearer ${GATEWAY_TOKEN}` } });
    expect(h.connected!.url).not.toContain("?");
    expect(h.connected!.url).not.toContain(GATEWAY_TOKEN);
    expect(h.connected!.url).not.toContain("openspeech.bytedance.com");
    expect(h.connected!.headers).not.toHaveProperty("X-Api-Key");
    expect(Object.keys(h.connected!.headers)).toEqual(["Authorization"]);
    expect(h.socket.sent).toEqual([]); // nothing but session.create is sent, and only after open
    h.socket.emit("open");
    expect(h.socket.sent).toHaveLength(1);
    const raw = h.socket.sent[0]!;
    expect(raw).not.toContain(GATEWAY_TOKEN);
    const frame = JSON.parse(raw) as { type: string; event_id: string; session: Record<string, unknown> };
    const { event_id: eventId, ...body } = frame;
    expect(eventId).toMatch(/^evt_/);
    expect(body).toEqual({ type: "session.create", session: {
      model: "1.3.0.0", instructions: "Answer briefly.", video: { frame_format: "JPEG", frame_rate: "2" },
      audio: { input: { format: { type: "pcm", rate: 16000 } }, output: { format: { type: "pcm_s16le", rate: 24000 }, voice: VOICE, speed: 0, loudness: 0 } },
    } });
    const session = frame.session as Record<string, unknown>;
    expect(session.extension).toBeUndefined();
    expect(raw).not.toContain("\"extension\"");
    expect(raw).not.toContain("\\\"extension\\\"");
    expect(raw).not.toContain("doubao-seed-realtime-1.0"); // commercial model id belongs to ledger/UI, never the wire model
    expect(raw).not.toContain("?model=");
    h.socket.emit("message", JSON.stringify({ type: "session.created", event: { session: { id: "sess_gateway" } } }));
    await expect(h.session.whenReady).resolves.toEqual({ ok: true, sessionId: "sess_gateway" });
    expect(h.events.find((event) => event.kind === "ready")).toMatchObject({ kind: "ready", model: "1.3.0.0", videoDeclared: true, videoGate: true });
    expect(h.session.stats()).toMatchObject({ videoDeclared: true, videoGate: true, videoFramesSent: 0 });
  });

  it("carries the declared wire model into session.model without changing the audio/video contract", () => {
    const h = setup({ key: undefined, auth: { kind: "mengbot", key: GATEWAY_TOKEN }, endpoint: GATEWAY_URL, model: "1.3.0.9", video: true });
    h.socket.emit("open");
    const session = (JSON.parse(h.socket.sent[0]!) as { session: Record<string, unknown> }).session;
    expect(session).toMatchObject({ model: "1.3.0.9", video: { frame_format: "JPEG", frame_rate: "2" } });
    expect(session).not.toHaveProperty("extension");
  });

  it("rejects unsafe endpoint/model/auth combinations without echoing the credential", () => {
    const bad: Array<[Record<string, unknown>, string]> = [
      [{ key: FAKE_KEY, auth: { kind: "mengbot", key: GATEWAY_TOKEN }, voice: VOICE }, "invalid_options"],
      [{ auth: { kind: "other", key: GATEWAY_TOKEN }, voice: VOICE }, "invalid_options"],
      [{ auth: { kind: "mengbot", key: "bad token" }, voice: VOICE }, "invalid_api_key"],
      [{ auth: { kind: "mengbot", key: " " }, voice: VOICE }, "invalid_api_key"],
      [{ key: FAKE_KEY, voice: VOICE, endpoint: "wss://apikey.mengbot.com.cn/api/v1/realtime/volc-realtime?key=" + GATEWAY_TOKEN }, "invalid_endpoint"],
      [{ key: FAKE_KEY, voice: VOICE, endpoint: "http://apikey.mengbot.com.cn/api/v1/realtime/volc-realtime" }, "invalid_endpoint"],
      [{ key: FAKE_KEY, voice: VOICE, endpoint: "wss://user:pass@apikey.mengbot.com.cn/api/v1/realtime/volc-realtime" }, "invalid_endpoint"],
      [{ key: FAKE_KEY, voice: VOICE, endpoint: "not a url" }, "invalid_endpoint"],
      [{ key: FAKE_KEY, voice: VOICE, model: "bad model" }, "invalid_model"],
      [{ key: FAKE_KEY, voice: VOICE, model: "" }, "invalid_model"],
    ];
    for (const [options, code] of bad) {
      let caught: unknown;
      try { new DoubaoAvSession(options as unknown as DoubaoAvSessionOptions); } catch (error) { caught = error; }
      expect(caught, JSON.stringify(options)).toBeInstanceOf(DoubaoAvConfigError);
      expect((caught as DoubaoAvConfigError).code, JSON.stringify(options)).toBe(code);
      expect(String((caught as Error).message)).not.toContain(FAKE_KEY);
      expect(String((caught as Error).message)).not.toContain(GATEWAY_TOKEN);
    }
  });
});
