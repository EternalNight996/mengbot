import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  openDomesticSession,
  probeDomesticSession,
  type DomesticEvent,
  type DomesticSessionConfig,
  type DomesticSocket,
} from "./live-domestic.ts";

const PROVIDER = "火山引擎 豆包 Seeduplex";
const ENDPOINT = "wss://openspeech.bytedance.com/api/v3/duplex/realtime/dialogue";
const KEY = "fake-transport-test-key";
const VOICE = "zh_female_xiaohe_jupiter_bigtts";
const BASE: DomesticSessionConfig = {
  provider: "volcengine", key: KEY, voice: VOICE,
  instructions: "  Answer briefly.  ", greeting: "  你好，测试问候。  ",
};

/** An in-memory vendor socket. No network, vendor service, or real credential is involved. */
class FakeSocket extends EventEmitter {
  readyState = 0;
  failSends = false;
  readonly sent: Array<string | Buffer> = [];
  readonly closes: Array<{ code?: number; reason?: string }> = [];
  send(data: string | Buffer, _callback?: (error?: Error) => void): void {
    if (this.failSends) throw new Error("socket send failed");
    this.sent.push(typeof data === "string" ? data : Buffer.from(data));
  }
  close(code?: number, reason?: string): void {
    this.readyState = 3;
    this.closes.push({ code, reason });
  }
  open(): void { this.readyState = 1; this.emit("open"); }
  down(event: unknown): void { this.emit("message", JSON.stringify(event), false); }
  raw(data: unknown, isBinary = false): void { this.emit("message", data, isBinary); }
  frames(): Array<Record<string, unknown>> {
    return this.sent.map((item) => JSON.parse(String(item)) as Record<string, unknown>);
  }
}

const flush = async (): Promise<void> => { await Promise.resolve(); await Promise.resolve(); };

function begin(overrides: Partial<DomesticSessionConfig> = {}) {
  const events: DomesticEvent[] = [];
  const logs: string[] = [];
  const handshakes: Array<{ url: string; headers: Record<string, string> }> = [];
  let socket: FakeSocket | undefined;
  const config = { ...BASE, ...overrides };
  const sessionPromise = openDomesticSession(config, (event) => events.push(event), {
    connect: (url, headers) => {
      handshakes.push({ url, headers: { ...headers } });
      socket = new FakeSocket();
      return socket as unknown as DomesticSocket;
    },
    log: (line) => logs.push(line),
  });
  if (!socket) throw new Error("the native transport did not request a socket");
  return { socket, events, logs, handshakes, config, sessionPromise };
}

async function opened(overrides: Partial<DomesticSessionConfig> = {}) {
  const rig = begin(overrides);
  rig.socket.open();
  await flush();
  rig.socket.down({ type: "session.created", session: { id: "s-test" } });
  const session = await rig.sessionPromise;
  return { ...rig, session };
}

async function rejection(promise: Promise<unknown>): Promise<Error> {
  try { await promise; } catch (error) {
    if (error instanceof Error) return error;
    throw new Error(`Expected an Error rejection, received ${String(error)}`);
  }
  throw new Error("Expected the session promise to reject");
}

function refuse(socket: FakeSocket, status: number, headers: Record<string, string> = {}, body?: string) {
  let destroyed = 0;
  const response = Object.assign(new EventEmitter(), { statusCode: status, headers, destroy: () => { destroyed += 1; } });
  socket.emit("unexpected-response", {}, response);
  if (body !== undefined) response.emit("data", Buffer.from(body));
  response.emit("end");
  return { destroyed: () => destroyed };
}

const transcript = (role: "user" | "assistant", text: string): DomesticEvent => ({ kind: "transcript", role, text });
const audioDelta = (bytes: number[]) => ({ type: "response.output_audio.delta", delta: Buffer.from(bytes).toString("base64") });

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Seeduplex native handshake and readiness", () => {
  it("pins the canonical address, key header, model and audio formats, and opens only after both socket open and session.created", async () => {
    const rig = begin({ endpoint: "wss://legacy.invalid/realtime", model: "legacy-model", key: `  ${KEY}  ` });
    expect(rig.handshakes).toEqual([{ url: ENDPOINT, headers: { "X-Api-Key": KEY } }]);
    expect(rig.socket.sent).toEqual([]);
    rig.socket.open();
    await flush();
    expect(rig.socket.sent).toHaveLength(1);
    const create = rig.socket.frames()[0]!;
    const { event_id: createEvent, ...createBody } = create;
    expect(createEvent).toEqual(expect.stringMatching(/^evt_/));
    expect(createBody).toEqual({
      type: "session.create",
      session: {
        model: "1.2.6.1",
        instructions: "Answer briefly.",
        audio: {
          input: { format: { type: "pcm", rate: 16000 } },
          output: { format: { type: "pcm_s16le", rate: 24000 }, voice: VOICE, speed: 0, loudness: 0 },
        },
      },
    });
    // None of these is the readiness acknowledgement or a greeting trigger.
    rig.socket.down({ type: "session.updated", session: { id: "s-test" } });
    rig.socket.down({ type: "future.event", payload: { anything: true } });
    rig.socket.down(audioDelta([1, 0]));
    rig.socket.raw("not json");
    rig.socket.raw(Buffer.from(JSON.stringify({ type: "session.created" })), true);
    await flush();
    expect(rig.events).toEqual([]);
    expect(rig.socket.sent).toHaveLength(1);
    rig.socket.down({ type: "session.created", session: { id: "s-test" } });
    const session = await rig.sessionPromise;
    expect(rig.events).toEqual([{ kind: "ready", session: "s-test" }]);
    expect(session.provider.protocol).toBe("seeduplex");
    expect(session.endpoint).toBe(ENDPOINT);
    expect(session.model).toBe("1.2.6.1");
    expect(rig.socket.sent).toHaveLength(2);
    const greeting = rig.socket.frames()[1]!;
    expect(Object.keys(greeting).sort()).toEqual(["event_id", "speech_id", "text", "type"]);
    expect(greeting).toMatchObject({ type: "speech_text_buffer.commit", text: "你好，测试问候。" });
    expect(greeting.event_id).toEqual(expect.stringMatching(/^evt_/));
    expect(greeting.event_id).not.toBe(createEvent);
    expect(greeting.speech_id).toEqual(expect.stringMatching(/^[0-9a-f-]{36}$/));
    expect(rig.logs).toContain(`[live] ${PROVIDER} session created id=s-test`);
    // A duplicate session.created is bookkeeping, not another greeting or ready notification.
    rig.socket.down({ type: "session.created", session: { id: "s-test" } });
    expect(rig.events).toHaveLength(1);
    expect(rig.socket.sent).toHaveLength(2);
  });

  it("does not treat session.updated as ready, and times out with actionable guidance and one closed socket", async () => {
    vi.useFakeTimers();
    try {
      const rig = begin({ greeting: "must not be spoken before created" });
      const settled = rejection(rig.sessionPromise);
      rig.socket.open();
      await flush();
      rig.socket.down({ type: "session.updated", session: { id: "s-test" } });
      await flush();
      let outcome = "pending";
      void settled.then(() => { outcome = "rejected"; });
      expect(outcome).toBe("pending");
      await vi.advanceTimersByTimeAsync(12_000);
      const error = await settled;
      expect(error.message).toBe(`${PROVIDER} 已连接，但 12 秒内没有返回 session.created。请检查该语音 API Key 对应的应用是否已开通 Seeduplex，以及网络是否能收到下行消息。`);
      expect(rig.events).toEqual([]);
      expect(rig.socket.frames().map((frame) => frame.type)).toEqual(["session.create"]);
      expect(rig.socket.closes).toEqual([{ code: 1000, reason: "session refused" }]);
      rig.socket.down({ type: "session.created", session: { id: "too-late" } });
      expect(rig.events).toEqual([]);
    } finally { vi.useRealTimers(); }
  });
});

describe("Seeduplex handshake refusals", () => {
  it("explains a 429 without duplicating concurrent calls, retains retry-after and a safe trace id, and redacts a key-like token", async () => {
    const rig = begin();
    const secret = "sk-private1234567890";
    const refused = refuse(rig.socket, 429, { "retry-after": "7", "x-tt-logid": "trace_abc-123" }, JSON.stringify({ error: { message: `Too many concurrent sessions (token=${secret})` } }));
    const error = await rejection(rig.sessionPromise);
    expect(error.message).toContain(`${PROVIDER} 拒绝了本次通话（HTTP 429）。`);
    expect(error.message).toContain("请勿据此重复挂断其他设备");
    expect(error.message).toContain("请等 7 秒后再试。");
    expect(error.message).toContain("请求 ID：trace_abc-123。");
    expect(error.message).toContain("服务返回：Too many concurrent sessions");
    expect(error.message).not.toContain(secret);
    expect(rig.logs).toEqual([`[live] ${PROVIDER} refused handshake status=429 retryAfter=7 logId=trace_abc-123`]);
    expect(refused.destroyed()).toBe(1);
    expect(rig.socket.sent).toEqual([]);
    expect(rig.socket.closes[0]).toEqual({ code: 1000, reason: "connect refused" });
  });

  it("points 401/403 at the voice API key and Seeduplex entitlement, sanitizes the trace id, and never relays an HTML error page", async () => {
    const rig = begin();
    const page = "<html><body>gateway secret-token-123</body></html>";
    refuse(rig.socket, 401, { "x-request-id": "trace_401?bad=1" }, page);
    const error = await rejection(rig.sessionPromise);
    expect(error.message).toContain(`${PROVIDER} 拒绝了密钥或权限不足（HTTP 401）。`);
    expect(error.message).toContain("火山引擎语音控制台检查语音 API Key 及该应用的 Seeduplex 权限");
    expect(error.message).toContain("请求 ID：trace_401bad1。");
    expect(error.message).not.toContain("<html");
    expect(error.message).not.toContain("secret-token-123");
    expect(error.message).not.toContain("trace_401?bad=1");
    expect(rig.logs).toEqual([`[live] ${PROVIDER} refused handshake status=401 logId=trace_401bad1`]);
    expect(rig.socket.sent).toEqual([]);
    expect(rig.socket.closes[0]).toEqual({ code: 1000, reason: "connect refused" });
  });

  it("uses distinct explanations for quota, server failure and other handshake refusals", async () => {
    const cases: Array<{ status: number; wording: string }> = [
      { status: 403, wording: "Seeduplex 权限" },
      { status: 402, wording: "额度不足（HTTP 402）" },
      { status: 500, wording: "暂时不可用（HTTP 500），请稍后再试" },
      { status: 418, wording: "拒绝了握手（HTTP 418）" },
    ];
    for (const item of cases) {
      const rig = begin();
      refuse(rig.socket, item.status);
      const error = await rejection(rig.sessionPromise);
      expect(error.message).toContain(PROVIDER);
      expect(error.message).toContain(item.wording);
      expect(rig.socket.sent).toEqual([]);
    }
  });
});

describe("Seeduplex live session transport", () => {
  it("sends PCM as JSON text, coalesces duplicate mute transitions, suppresses muted input, and leaves unsupported controls silent", async () => {
    const { socket, session, events } = await opened({ greeting: "   " });
    socket.sent.length = 0;
    const sample = Buffer.from([0, 1, 254, 255]);
    session.sendPcm(Buffer.alloc(0));
    session.sendPcm(sample);
    session.setMuted?.(true);
    session.setMuted?.(true);
    session.sendPcm(Buffer.from([5, 0]));
    session.setMuted?.(false);
    session.setMuted?.(false);
    session.sendPcm(Buffer.from([7, 0]));
    session.interrupt(999);
    expect(socket.sent.every((item) => typeof item === "string" && !Buffer.isBuffer(item))).toBe(true);
    const frames = socket.frames();
    expect(frames.map((frame) => frame.type)).toEqual([
      "input_audio_buffer.append", "input_audio_mute.commit", "input_audio_unmute.commit", "input_audio_buffer.append", "response.cancel",
    ]);
    expect(frames[0]).toEqual({ type: "input_audio_buffer.append", audio: sample.toString("base64") });
    expect(frames[3]).toEqual({ type: "input_audio_buffer.append", audio: Buffer.from([7, 0]).toString("base64") });
    for (const index of [1, 2, 4]) {
      expect(Object.keys(frames[index]!).sort()).toEqual(["event_id", "type"]);
      expect(frames[index]!.event_id).toEqual(expect.stringMatching(/^evt_/));
    }
    const eventIds = frames.filter((frame) => frame.event_id !== undefined).map((frame) => frame.event_id);
    expect(new Set(eventIds).size).toBe(eventIds.length);
    const sentBeforeUnsupported = socket.sent.length;
    session.acknowledgePlayed({ runId: "r", turnId: "t", chunkId: "c" });
    session.completeReply({ runId: "r" });
    session.commentary("spoken commentary", "delegation-1");
    session.thinking("hidden reasoning", "delegation-1");
    session.cancelDelegation("delegation-1", "not supported natively");
    expect(socket.sent).toHaveLength(sentBeforeUnsupported);
    expect(events).toEqual([{ kind: "ready", session: "s-test" }]);
    expect(socket.closes).toEqual([]);
  });

  it("forwards only valid canonical audio deltas and ignores binary, malformed, unknown and repeated control messages", async () => {
    const { socket, events } = await opened({ greeting: "" });
    events.length = 0;
    socket.raw(Buffer.from(JSON.stringify({ type: "session.closed" })), true);
    socket.raw("not json");
    socket.raw("null");
    socket.raw(42);
    socket.down({ type: "response.output_audio.delta", delta: "AA==" });
    socket.down({ type: "response.output_audio.delta", delta: "not-base64" });
    socket.down({ type: "session.updated", session: { id: "other" } });
    socket.down({ type: "response.done" });
    socket.down({ type: "future.event", payload: { ignored: true } });
    socket.down({ type: "session.created", session: { id: "duplicate" } });
    expect(events).toEqual([]);
    socket.down({ ...audioDelta([3, 0, 250, 255]), response_id: "r-a" });
    expect(events).toEqual([{ kind: "audio", pcm: Buffer.from([3, 0, 250, 255]) }]);
    expect(socket.sent.every((item) => typeof item === "string")).toBe(true);
    expect(socket.closes).toEqual([]);
  });

  it("assembles user and assistant captions, ignores exact repeats, replaces finals, resets a new response id and clears on interruption", async () => {
    const { socket, events } = await opened({ greeting: "" });
    events.length = 0;
    socket.down({ type: "conversation.item.input_audio_transcription.started" });
    socket.down({ type: "conversation.item.input_audio_transcription.delta", delta: "你" });
    socket.down({ type: "conversation.item.input_audio_transcription.delta", delta: "好" });
    socket.down({ type: "conversation.item.input_audio_transcription.completed", transcript: "你好" });
    socket.down({ type: "conversation.item.input_audio_transcription.completed", transcript: "你好。" });
    socket.down({ type: "conversation.item.input_audio_transcription.started" });
    socket.down({ type: "conversation.item.input_audio_transcription.delta", delta: "再" });
    socket.down({ type: "conversation.item.input_audio_transcription.completed", transcript: "再见" });
    socket.down({ type: "response.output_text.delta", delta: "在", response_id: "r1" });
    socket.down({ type: "response.output_text.delta", delta: "的", response_id: "r1" });
    socket.down({ type: "response.output_text.done", text: "在的。", response_id: "r1" });
    socket.down({ type: "response.output_text.done", text: "在的。", response_id: "r1" });
    socket.down({ type: "response.output_audio.started", response_id: "r2" });
    socket.down({ type: "response.output_text.delta", delta: "请", response_id: "r2" });
    socket.down({ type: "response.output_text.delta", delta: "说", response_id: "r2" });
    socket.down({ type: "response.output_text.done", text: "请说。", response_id: "r2" });
    socket.down({ type: "response.output_text.delta", delta: "新", response_id: "r3" });
    socket.down({ type: "response.canceled" });
    socket.down({ type: "response.output_text.delta", delta: "恢复", response_id: "r4" });
    socket.down({ type: "conversation.item.input_audio_transcription.delta", delta: "嗯" });
    expect(events).toEqual([
      transcript("user", "你"), transcript("user", "你好"), transcript("user", "你好。"), transcript("user", "再"), transcript("user", "再见"),
      transcript("assistant", "在"), transcript("assistant", "在的"), transcript("assistant", "在的。"),
      transcript("assistant", ""), transcript("assistant", "请"), transcript("assistant", "请说"), transcript("assistant", "请说。"),
      transcript("assistant", ""), transcript("assistant", "新"), { kind: "interrupted" }, transcript("assistant", "恢复"), transcript("user", "嗯"),
    ]);
    expect(socket.closes).toEqual([]);
  });

  it("bounds accumulated captions to the most recent 16,000 characters", async () => {
    const { socket, events } = await opened({ greeting: "" });
    events.length = 0;
    socket.down({ type: "conversation.item.input_audio_transcription.delta", delta: "a".repeat(16_005) });
    const user = events.at(-1);
    expect(user?.kind).toBe("transcript");
    if (user?.kind === "transcript") {
      expect(user.text).toHaveLength(16_000);
      expect(user.text.startsWith("aaaaa")).toBe(true);
    }
    expect(events).toHaveLength(1);
  });
});

describe("Seeduplex native endings and graceful close", () => {
  it("reports vendor errors with code, phase, silence guidance and trace id, then stops sending audio", async () => {
    const { socket, session, events, logs } = await opened({ greeting: "" });
    events.length = 0;
    socket.emit("upgrade", { headers: { "x-tt-logid": "trace_provider-789" } });
    socket.down({ type: "error", error: { message: "line1\nline2   bad", code: "45000003", phase: "asr" }, debug: { secret: "must-not-be-forwarded" } });
    expect(events).toEqual([{
      kind: "ended",
      reason: `${PROVIDER} 结束了通话：line1 line2 bad（错误码 45000003，阶段 asr） 输入长时间静默，服务已结束本次会话。（请求 ID：trace_provider-789）`,
    }]);
    expect(JSON.stringify(events)).not.toContain("must-not-be-forwarded");
    expect(logs.at(-1)).toBe(`[live] ${PROVIDER} error code=45000003 phase=asr logId=trace_provider-789`);
    expect(socket.closes).toEqual([{ code: 1000, reason: "provider error" }]);
    socket.sent.length = 0;
    session.sendPcm(Buffer.from([1, 0]));
    session.interrupt();
    session.setMuted?.(true);
    expect(socket.sent).toEqual([]);
    socket.down({ type: "session.closed" });
    socket.emit("close", 1000, Buffer.alloc(0));
    expect(events).toHaveLength(1);
  });

  it("reports a vendor-initiated normal close once without pretending the app hung up", async () => {
    const { socket, session, events } = await opened({ greeting: "" });
    events.length = 0;
    socket.down({ type: "session.closed" });
    expect(events).toEqual([{ kind: "ended", reason: `${PROVIDER} 已结束本次通话。` }]);
    expect(socket.closes).toEqual([]);
    socket.sent.length = 0;
    session.sendPcm(Buffer.from([1, 0]));
    session.close();
    expect(socket.sent).toEqual([]);
    expect(socket.closes).toEqual([]);
    socket.down({ type: "error", error: { message: "late" } });
    expect(events).toHaveLength(1);
  });

  it("reports an abrupt transport error or close after readiness and stops using the dead socket", async () => {
    const cases: Array<{ trigger: (socket: FakeSocket) => void; reason: string; log?: string }> = [
      { trigger: (socket) => socket.emit("error", new Error("wire reset")), reason: `${PROVIDER} 中断了通话：wire reset`, log: `[live] ${PROVIDER} socket error: wire reset` },
      { trigger: (socket) => socket.emit("close", 1006, Buffer.from("vendor restart")), reason: "vendor restart" },
      { trigger: (socket) => socket.emit("close", 1006, Buffer.alloc(0)), reason: `${PROVIDER} 结束了通话（代码 1006）。` },
    ];
    for (const item of cases) {
      const { socket, session, events, logs } = await opened({ greeting: "" });
      events.length = 0;
      socket.sent.length = 0;
      item.trigger(socket);
      expect(events).toEqual([{ kind: "ended", reason: item.reason }]);
      if (item.log) expect(logs.at(-1)).toBe(item.log);
      session.sendPcm(Buffer.from([1, 0]));
      expect(socket.sent).toEqual([]);
      expect(socket.closes).toEqual([]);
    }
  });

  it("sends session.close once and waits for vendor acknowledgment, provider error, transport error or socket close before releasing the socket", async () => {
    const endings: Array<{ label: string; finish: (socket: FakeSocket) => void }> = [
      { label: "session.closed acknowledgement", finish: (socket) => socket.down({ type: "session.closed" }) },
      { label: "provider error", finish: (socket) => socket.down({ type: "error", error: { message: "failed while closing" } }) },
      { label: "transport error", finish: (socket) => socket.emit("error", new Error("reset while closing")) },
      { label: "socket close", finish: (socket) => socket.emit("close", 1006, Buffer.alloc(0)) },
    ];
    for (const ending of endings) {
      const { socket, session, events } = await opened({ greeting: "" });
      events.length = 0;
      socket.sent.length = 0;
      session.close("bye");
      expect(socket.frames()).toHaveLength(1);
      expect(socket.frames()[0]).toMatchObject({ type: "session.close" });
      expect(socket.frames()[0]!.event_id).toEqual(expect.stringMatching(/^evt_/));
      expect(socket.closes).toEqual([]);
      // Hanging up suppresses both microphone uplink and further captions while draining the close.
      session.sendPcm(Buffer.from([1, 0]));
      session.interrupt();
      session.setMuted?.(true);
      session.close("again");
      socket.down(audioDelta([1, 0]));
      expect(socket.sent).toHaveLength(1);
      expect(events).toEqual([]);
      ending.finish(socket);
      expect(socket.closes).toEqual([{ code: 1000, reason: "bye" }]);
      expect(events).toEqual([]);
      socket.sent.length = 0;
      session.sendPcm(Buffer.from([1, 0]));
      session.close();
      expect(socket.sent).toEqual([]);
      expect(socket.closes).toHaveLength(1);
    }
  });

  it("releases the socket after three seconds without an acknowledgement and truncates the close reason to 100 characters", async () => {
    vi.useFakeTimers();
    try {
      const { socket, session, events } = await opened({ greeting: "" });
      session.close("x".repeat(120));
      expect(socket.closes).toEqual([]);
      await vi.advanceTimersByTimeAsync(2_999);
      expect(socket.closes).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      expect(socket.closes).toEqual([{ code: 1000, reason: "x".repeat(100) }]);
      expect(events).toEqual([{ kind: "ready", session: "s-test" }]);
    } finally { vi.useRealTimers(); }
  });

  it("still releases the socket if the graceful close frame cannot be sent", async () => {
    const { socket, session, events } = await opened({ greeting: "" });
    socket.sent.length = 0;
    socket.failSends = true;
    session.close("bye");
    expect(socket.sent).toEqual([]);
    expect(socket.closes).toEqual([{ code: 1000, reason: "bye" }]);
    expect(events).toEqual([{ kind: "ready", session: "s-test" }]);
  });
});

describe("Seeduplex failures before session.created", () => {
  it("rejects rather than hanging on vendor refusal, early closed, transport error or abrupt close, and never becomes ready afterwards", async () => {
    const cases: Array<{ label: string; trigger: (socket: FakeSocket) => void; reason: string; closes: Array<{ code?: number; reason?: string }>; log?: string }> = [
      {
        label: "vendor error event",
        trigger: (socket) => socket.down({ type: "error", error: { message: "quota exceeded", code: "403", phase: "auth" } }),
        reason: `${PROVIDER} 结束了通话：quota exceeded（错误码 403，阶段 auth）`,
        closes: [{ code: 1000, reason: "session refused" }],
        log: `[live] ${PROVIDER} refused session code=403 phase=auth`,
      },
      {
        label: "vendor closed event",
        trigger: (socket) => socket.down({ type: "session.closed" }),
        reason: `${PROVIDER} 在会话建立前关闭了连接。`,
        closes: [{ code: 1000, reason: "session refused" }],
      },
      {
        label: "socket error",
        trigger: (socket) => socket.emit("error", new Error("boom")),
        reason: `无法连接 ${PROVIDER}：boom`,
        closes: [{ code: 1000, reason: "session refused" }],
      },
      {
        label: "abrupt socket close",
        trigger: (socket) => socket.emit("close", 1006, Buffer.alloc(0)),
        reason: `${PROVIDER} 在会话建立前关闭了连接（代码 1006）。`,
        closes: [],
      },
    ];
    for (const item of cases) {
      const rig = begin({ greeting: "must not be spoken" });
      const rejected = rejection(rig.sessionPromise);
      rig.socket.open();
      await flush();
      expect(rig.socket.frames().map((frame) => frame.type)).toEqual(["session.create"]);
      item.trigger(rig.socket);
      const error = await rejected;
      expect(error.message, item.label).toBe(item.reason);
      expect(rig.socket.closes, item.label).toEqual(item.closes);
      if (item.log) expect(rig.logs).toContain(item.log);
      rig.socket.down({ type: "session.created", session: { id: "too-late" } });
      expect(rig.events, item.label).toEqual([]);
      expect(rig.socket.frames().map((frame) => frame.type), item.label).toEqual(["session.create"]);
    }
  });
});

describe("Seeduplex connection probe", () => {
  it("proves session.created without speaking a greeting, then closes gracefully with the probe reason", async () => {
    let socket: FakeSocket | undefined;
    const handshakes: Array<{ url: string; headers: Record<string, string> }> = [];
    const logs: string[] = [];
    const resultPromise = probeDomesticSession({ ...BASE, greeting: "probe must not speak this" }, {
      connect: (url, headers) => { handshakes.push({ url, headers: { ...headers } }); socket = new FakeSocket(); return socket as unknown as DomesticSocket; },
      log: (line) => logs.push(line),
    });
    if (!socket) throw new Error("the probe did not request a socket");
    const transport = socket;
    transport.open();
    await flush();
    expect(handshakes).toEqual([{ url: ENDPOINT, headers: { "X-Api-Key": KEY } }]);
    expect(transport.frames().map((frame) => frame.type)).toEqual(["session.create"]);
    transport.down({ type: "session.updated", session: { id: "s-probe" } });
    await flush();
    expect(transport.sent).toHaveLength(1);
    transport.down({ type: "session.created", session: { id: "s-probe" } });
    const result = await resultPromise;
    expect(result).toMatchObject({ ok: true, provider: PROVIDER });
    if (!result.ok) throw new Error(result.reason);
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
    expect(transport.frames().map((frame) => frame.type)).toEqual(["session.create", "session.close"]);
    expect(transport.frames().some((frame) => frame.type === "speech_text_buffer.commit")).toBe(false);
    expect(logs).toContain(`[live] ${PROVIDER} session created id=s-probe`);
    expect(transport.closes).toEqual([]);
    transport.down({ type: "session.closed" });
    expect(transport.closes).toEqual([{ code: 1000, reason: "probe done" }]);
  });

  it("returns a validation failure without dialing and returns native refusal wording without throwing", async () => {
    let connected = false;
    const invalid = await probeDomesticSession({ ...BASE, key: "   " }, { connect: () => { connected = true; throw new Error("must not dial"); } });
    expect(connected).toBe(false);
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.reason).toContain(PROVIDER);
      expect(invalid.reason).toContain("key");
    }
    let socket: FakeSocket | undefined;
    const pending = probeDomesticSession(BASE, { connect: () => { socket = new FakeSocket(); return socket as unknown as DomesticSocket; } });
    if (!socket) throw new Error("the probe did not request a socket");
    const transport = socket;
    transport.open();
    await flush();
    transport.down({ type: "error", error: { message: "silent input ended", code: "45000003", phase: "dialogue" } });
    const failed = await pending;
    expect(failed.ok).toBe(false);
    if (!failed.ok) {
      expect(failed.reason).toContain("silent input ended");
      expect(failed.reason).toContain("错误码 45000003");
      expect(failed.reason).toContain("输入长时间静默");
    }
    expect(transport.closes).toEqual([{ code: 1000, reason: "session refused" }]);
    expect(transport.frames().some((frame) => frame.type === "session.close")).toBe(false);
  });
});
