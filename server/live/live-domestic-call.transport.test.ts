import { createServer, type Server } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { domesticLiveProvider } from "../../shared/live-providers.ts";
import { DomesticLiveCalls, type DomesticHandoff } from "./live-domestic-call.ts";
import type { DomesticAudioContext, DomesticEvent, DomesticSession, DomesticSessionConfig } from "./live-domestic.ts";

/** A stand-in vendor session: records what the bridge asked of it, without any network or credential. */
class FakeSession implements DomesticSession {
  readonly provider = domesticLiveProvider("volcengine")!;
  readonly endpoint = this.provider.endpoint;
  readonly model = this.provider.model;
  readonly pcm: Buffer[] = [];
  readonly acks: DomesticAudioContext[] = [];
  readonly completed: DomesticAudioContext[] = [];
  readonly interrupts: Array<number | undefined> = [];
  readonly interruptContexts: Array<DomesticAudioContext | undefined> = [];
  readonly stopped: Array<{ context: DomesticAudioContext; playedMs?: number }> = [];
  readonly commentaryCalls: Array<[string, string | undefined]> = [];
  readonly thinkingCalls: Array<[string, string | undefined]> = [];
  readonly cancelled: Array<[string, string | undefined]> = [];
  readonly mute: boolean[] = [];
  readonly closes: Array<string | undefined> = [];
  /** SeedRealtime camera uplink calls this fake session received (decoded JPEG bytes only). */
  readonly videoFrames: Buffer[] = [];
  readonly videoGates: boolean[] = [];
  videoFrameResult = true;
  sendVideoFrame(jpeg: Uint8Array): boolean { if (!this.videoFrameResult) return false; this.videoFrames.push(Buffer.from(jpeg)); return true; }
  setVideoGate(enabled: boolean): boolean { this.videoGates.push(enabled); return true; }
  sendPcm(pcm: Buffer): void { this.pcm.push(Buffer.from(pcm)); }
  acknowledgePlayed(context: DomesticAudioContext): void { this.acks.push({ ...context }); }
  completeReply(context: DomesticAudioContext): void { this.completed.push({ ...context }); }
  interrupt(playedMs?: number, context?: DomesticAudioContext): void {
    this.interrupts.push(playedMs);
    this.interruptContexts.push(context ? { ...context } : undefined);
  }
  reportStopped(context: DomesticAudioContext, playedMs?: number): void { this.stopped.push({ context: { ...context }, playedMs }); }
  commentary(text: string, delegationId?: string): void { this.commentaryCalls.push([text, delegationId]); }
  thinking(text: string, delegationId?: string): void { this.thinkingCalls.push([text, delegationId]); }
  cancelDelegation(delegationId: string, reason?: string): void { this.cancelled.push([delegationId, reason]); }
  setMuted(muted: boolean): void { this.mute.push(muted); }
  close(reason?: string): void { this.closes.push(reason); }
}

interface Frame { text?: string; binary?: Buffer }

interface Opening {
  onEvent: (event: DomesticEvent) => void;
  settled: boolean;
  resolve: (session: DomesticSession) => void;
  reject: (error: Error) => void;
}

interface Rig {
  server: Server;
  port: number;
  calls: DomesticLiveCalls;
  sessions: FakeSession[];
  clients: WebSocket[];
  configs: DomesticSessionConfig[];
  openings: Opening[];
  ended: Array<{ reason: string; spoken: Array<{ role: string; text: string }> }>;
  emit: (event: DomesticEvent) => void;
  emitFrom: (index: number, event: DomesticEvent) => void;
  pendingOpen: () => boolean;
  resolveOpen: () => FakeSession;
  rejectOpen: (error: Error) => void;
  connect: () => Promise<{ ws: WebSocket; frames: Frame[]; ended: Promise<void> }>;
}

const rigs: Rig[] = [];
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
async function until(check: () => boolean, label: string, timeoutMs = 1_500): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error(`Timed out waiting for ${label}`);
    await pause(5);
  }
}

async function rig(options: {
  delegate?: (handoff: DomesticHandoff) => Promise<string | null>;
  retry?: { maxAttempts?: number; baseDelayMs?: number; maxDelayMs?: number };
  log?: (line: string) => void;
} = {}): Promise<Rig> {
  const sessions: FakeSession[] = [];
  const configs: DomesticSessionConfig[] = [];
  const openings: Opening[] = [];
  const ended: Rig["ended"] = [];
  const currentOpening = (): Opening | undefined => [...openings].reverse().find((opening) => !opening.settled);
  const calls = new DomesticLiveCalls({
    log: options.log ?? (() => {}),
    ...(options.delegate ? { delegate: options.delegate } : {}),
    ...(options.retry ? { retry: options.retry } : {}),
    open: (config, onEvent) => {
      configs.push(config);
      return new Promise<DomesticSession>((resolve, reject) => {
        openings.push({
          onEvent,
          settled: false,
          resolve: (session) => { resolve(session); },
          reject: (error) => { reject(error); },
        });
      });
    },
  });
  const server = createServer((_request, response) => { response.statusCode = 404; response.end(); });
  const clients: WebSocket[] = [];
  server.on("upgrade", (request, socket, head) => {
    calls.accept({ req: request, socket: socket as Socket, head }, { provider: "volcengine", model: "1.2.6.1", key: "fake-loopback-only" }, { botId: "bot-test", threadId: "thread-test" }, (reason, spoken) => {
      ended.push({ reason, spoken: (spoken ?? []).map((entry) => ({ ...entry })) });
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const port = (server.address() as AddressInfo).port;
  const instance: Rig = {
    server, port, calls, sessions, clients, configs, openings, ended,
    emit: (event) => {
      const opening = openings.at(-1);
      if (!opening) throw new Error("vendor event sink not installed");
      opening.onEvent(event);
    },
    emitFrom: (index, event) => {
      const opening = openings[index];
      if (!opening) throw new Error(`opening ${index} does not exist`);
      opening.onEvent(event);
    },
    pendingOpen: () => currentOpening() !== undefined,
    resolveOpen: () => {
      const opening = currentOpening();
      if (!opening) throw new Error("bridge did not call open");
      opening.settled = true;
      const session = new FakeSession();
      sessions.push(session);
      opening.resolve(session);
      return session;
    },
    rejectOpen: (error) => {
      const opening = currentOpening();
      if (!opening) throw new Error("bridge did not call open");
      opening.settled = true;
      opening.reject(error);
    },
    connect: async () => {
      const frames: Frame[] = [];
      const ws = new WebSocket(`ws://127.0.0.1:${port}/live`);
      clients.push(ws);
      ws.on("message", (data, isBinary) => {
        frames.push(isBinary ? { binary: Buffer.isBuffer(data) ? Buffer.from(data as Buffer) : Buffer.from(data as ArrayBuffer) } : { text: String(data) });
      });
      ws.on("error", () => {});
      const closed = new Promise<void>((resolve) => ws.once("close", () => resolve()));
      await new Promise<void>((resolve, reject) => { ws.once("open", () => resolve()); ws.once("error", reject); });
      await until(() => openings.length > 0, "bridge to start opening the vendor session");
      return { ws, frames, ended: closed };
    },
  };
  rigs.push(instance);
  return instance;
}

afterEach(async () => {
  for (const instance of rigs.splice(0)) {
    for (const client of instance.clients) client.terminate();
    instance.calls.close();
    await new Promise<void>((resolve) => instance.server.close(() => resolve()));
  }
});

describe("DomesticLiveCalls transport lifecycle before the vendor session resolves", () => {
  it("closes a vendor session that resolves after the renderer socket already disconnected", async () => {
    const r = await rig();
    const { ws, ended } = await r.connect();
    expect(r.configs).toHaveLength(1);
    expect(r.configs[0]).toMatchObject({ provider: "volcengine", key: "fake-loopback-only" });
    ws.close(1000, "renderer gone");
    await ended;
    await pause(25);
    const late = r.resolveOpen();
    await pause(25);
    expect(late.closes).toEqual([undefined]);
    // A renderer socket that goes away without a hang-up frame still finishes the call exactly once (so rememberCall
    // can write the transcript back); the late vendor session is closed and nothing is sent to the dead page.
    expect(r.ended).toEqual([{ reason: "connection-lost", spoken: [] }]);
  });

  it("ends the call when the renderer hangs up before the vendor opens, then closes exactly one late session", async () => {
    const r = await rig();
    const { ws, frames } = await r.connect();
    ws.send(JSON.stringify({ type: "close" }));
    await pause(25);
    const late = r.resolveOpen();
    await until(() => frames.some((frame) => frame.text?.includes('"kind":"ended"')), "ended control to be delivered", 500);
    expect(frames.filter((frame) => frame.text).map((frame) => JSON.parse(frame.text!))).toContainEqual({ kind: "ended", reason: "hung up" });
    expect(r.ended).toEqual([{ reason: "hung up", spoken: [] }]);
    expect(late.closes).toEqual([undefined]);
  });

  it("keeps listening to controls while opening, drops premature audio, and applies a pending mute to the opened session", async () => {
    const r = await rig();
    const { ws, ended } = await r.connect();
    ws.send(Buffer.from([1, 0, 2, 0]), { binary: true });
    ws.send(JSON.stringify({ type: "mute", muted: true }));
    ws.send(JSON.stringify({ type: "mute", muted: false }));
    ws.send(JSON.stringify({ type: "mute", muted: true }));
    await pause(25);
    const opened = r.resolveOpen();
    await pause(25);
    expect(opened.pcm).toEqual([]);
    expect(opened.mute).toEqual([true]);
    ws.send(JSON.stringify({ type: "close" }));
    await ended;
    await pause(25);
    expect(opened.closes).toEqual([undefined]);
  });
});

describe("DomesticLiveCalls established-call routing", () => {
  it("routes ready/audio/captions/controls to the renderer and keeps the spoken transcript on the hang-up callback", async () => {
    const r = await rig();
    const { ws, frames, ended } = await r.connect();
    r.emit({ kind: "ready", session: "fake-session" });
    const opened = r.resolveOpen();
    await pause(10);
    r.emit({ kind: "audio", pcm: Buffer.from([5, 0, 6, 0]) });
    r.emit({ kind: "transcript", role: "user", text: "  你好  " });
    r.emit({ kind: "transcript", role: "assistant", text: " 在的 " });
    r.emit({ kind: "transcript", role: "assistant", text: " 在的，请说 " });
    r.emit({ kind: "interrupted" });
    await until(() => frames.length >= 6, "bridge downlink events");

    ws.send(Buffer.from([7, 0, 8, 0]), { binary: true });
    ws.send(JSON.stringify({ type: "ack", context: { runId: "r1", turnId: "t1", chunkId: "c1" } }));
    ws.send(JSON.stringify({ type: "interrupt" }));
    ws.send(JSON.stringify({ type: "mute", muted: true }));
    ws.send(JSON.stringify({ type: "mute", muted: false }));
    ws.send("not json");
    ws.send(JSON.stringify({ type: "mute", muted: "no" }));
    await until(() => opened.mute.length === 2, "controls to reach the vendor session");

    expect(frames[0].text).toBeDefined();
    expect(JSON.parse(frames[0].text!)).toEqual({ kind: "ready", provider: "火山引擎 豆包 Seeduplex", inputRate: 16000, outputRate: 24000 });
    expect(frames[1].binary).toEqual(Buffer.from([5, 0, 6, 0]));
    expect(frames.slice(2, 6).map((frame) => JSON.parse(frame.text!))).toEqual([
      { kind: "transcript", role: "user", text: "  你好  " },
      { kind: "transcript", role: "assistant", text: " 在的 " },
      { kind: "transcript", role: "assistant", text: " 在的，请说 " },
      { kind: "interrupted" },
    ]);
    expect(opened.pcm).toEqual([Buffer.from([7, 0, 8, 0])]);
    expect(opened.acks).toEqual([{ runId: "r1", turnId: "t1", chunkId: "c1" }]);
    expect(opened.interrupts).toEqual([undefined]);
    expect(opened.mute).toEqual([true, false]);
    expect(opened.closes).toEqual([]);

    ws.send(JSON.stringify({ type: "close" }));
    await ended;
    await pause(25);
    expect(r.ended).toEqual([{ reason: "hung up", spoken: [{ role: "user", text: "你好" }, { role: "assistant", text: "在的，请说" }] }]);
    expect(opened.closes).toEqual([undefined]);
  });

  it("reports an opening refusal to the renderer once without inventing a vendor session", async () => {
    const r = await rig();
    const { frames, ended } = await r.connect();
    r.rejectOpen(new Error("vendor refused (HTTP 401)"));
    await ended;
    await pause(25);
    const events = frames.filter((frame) => frame.text).map((frame) => JSON.parse(frame.text!) as { kind: string; reason?: string });
    expect(events).toContainEqual({ kind: "ended", reason: "vendor refused (HTTP 401)" });
    expect(events.filter((event) => event.kind === "ended")).toHaveLength(1);
    expect(r.ended).toEqual([{ reason: "vendor refused (HTTP 401)", spoken: [] }]);
    expect(r.sessions).toEqual([]);
  });
});

const jsonFrames = (frames: Frame[]): Array<Record<string, unknown>> =>
  frames.filter((frame) => frame.text !== undefined).map((frame) => JSON.parse(frame.text!) as Record<string, unknown>);

describe("DomesticLiveCalls playback context and controls", () => {
  it("sends each chunk's context before its binary frame and routes only validated receipts and interruptions", async () => {
    const r = await rig();
    const { ws, frames } = await r.connect();
    r.emit({ kind: "ready", session: "s1" });
    const opened = r.resolveOpen();
    await pause(10);
    const context = { runId: "r1", turnId: "t1", chunkId: "c1" };
    r.emit({ kind: "audio", pcm: Buffer.from([1, 0]), context });
    r.emit({ kind: "audio", pcm: Buffer.from([2, 0]) });
    r.emit({ kind: "interrupted", context: { runId: "r1", turnId: "t1" }, reason: "stop" });
    await until(() => jsonFrames(frames).some((message) => message.kind === "interrupted"), "audio context and interruption frames");
    expect(frames.slice(1).map((frame) => frame.binary ? [...frame.binary] : JSON.parse(frame.text!))).toEqual([
      { kind: "audio.context", context },
      [1, 0],
      [2, 0],
      { kind: "interrupted", context: { runId: "r1", turnId: "t1" }, reason: "stop" },
    ]);

    ws.send(JSON.stringify({ type: "ack", context }));
    ws.send(JSON.stringify({ type: "ack" }));
    ws.send(JSON.stringify({ type: "ack", context: { runId: "", turnId: "", chunkId: "" } }));
    ws.send(JSON.stringify({ type: "ack", context: "r1/t1/c1" }));
    ws.send(JSON.stringify({ type: "interrupt", playedMs: 120, context }));
    ws.send(JSON.stringify({ type: "interrupt-ack", context, playedMs: 40 }));
    ws.send(JSON.stringify({ type: "interrupt-ack" }));
    ws.send(JSON.stringify({ type: "interrupt-ack", context: {}, playedMs: 40 }));
    ws.send(JSON.stringify({ type: "interrupt-ack", context: "r1/t1/c1", playedMs: 50 }));
    await until(() => opened.stopped.length === 3, "stopped reports to reach the vendor session");
    await pause(10);
    expect(opened.acks).toEqual([context]);
    expect(opened.interrupts).toEqual([120]);
    expect(opened.interruptContexts).toEqual([context]);
    expect(opened.stopped).toEqual([
      { context, playedMs: 40 },
      // Context-less stop reports are forwarded as an empty context so MOSS can fall back to its
      // current open reply; a malformed non-object context above is ignored.
      { context: {}, playedMs: undefined },
      { context: {}, playedMs: 40 },
    ]);
    expect(opened.commentaryCalls).toEqual([]);
    expect(opened.closes).toEqual([]);
  });

  it("forwards provider warnings as non-terminal messages and keeps routing audio afterwards", async () => {
    const r = await rig();
    const { ws, frames } = await r.connect();
    r.emit({ kind: "ready", session: "s1" });
    const opened = r.resolveOpen();
    await pause(10);
    r.emit({ kind: "warning", code: "provider_error", reason: "bad frame", providerCode: "invalid_public_request" });
    r.emit({ kind: "audio", pcm: Buffer.from([1, 2]) });
    await until(() => jsonFrames(frames).some((message) => message.kind === "warning"), "warning to reach the renderer");
    expect(jsonFrames(frames)).toContainEqual({
      kind: "warning", code: "provider_error", reason: "bad frame", providerCode: "invalid_public_request",
    });
    expect(frames.some((frame) => frame.binary?.equals(Buffer.from([1, 2])))).toBe(true);
    expect(jsonFrames(frames).some((message) => message.kind === "ended")).toBe(false);
    expect(r.ended).toEqual([]);
    expect(opened.closes).toEqual([]);
    expect(ws.readyState).toBe(WebSocket.OPEN);
  });

  it("forwards transcript finality metadata intact and never marks assistant output as final", async () => {
    const r = await rig();
    const { ws, frames } = await r.connect();
    r.emit({ kind: "ready", session: "s1" });
    const opened = r.resolveOpen();
    await pause(10);
    r.emit({ kind: "transcript", role: "user", text: "结束通话", final: true, transcriptKind: "done" });
    r.emit({ kind: "transcript", role: "user", text: "结束", final: false, transcriptKind: "updated" });
    r.emit({ kind: "transcript", role: "user", text: "结束通话", final: false, transcriptKind: "revised" });
    r.emit({ kind: "transcript", role: "assistant", text: "好的", final: false, transcriptKind: "output.done" });
    // A session should never produce an assistant final, and the bridge refuses to promote one anyway.
    r.emit({ kind: "transcript", role: "assistant", text: "强制", final: true, transcriptKind: "output.updated" });
    // A legacy caption without metadata keeps its old frame exactly (other providers).
    r.emit({ kind: "transcript", role: "user", text: "旧形状" });
    await until(() => jsonFrames(frames).filter((message) => message.kind === "transcript").length === 6, "transcript frames");
    const transcripts = jsonFrames(frames).filter((message) => message.kind === "transcript");
    expect(transcripts).toEqual([
      { kind: "transcript", role: "user", text: "结束通话", final: true, transcriptKind: "done" },
      { kind: "transcript", role: "user", text: "结束", final: false, transcriptKind: "updated" },
      { kind: "transcript", role: "user", text: "结束通话", final: false, transcriptKind: "revised" },
      { kind: "transcript", role: "assistant", text: "好的", final: false, transcriptKind: "output.done" },
      { kind: "transcript", role: "assistant", text: "强制", final: false, transcriptKind: "output.updated" },
      { kind: "transcript", role: "user", text: "旧形状" },
    ]);
    expect(transcripts.some((message) => message.role === "assistant" && message.final === true)).toBe(false);
    // The final caption is only forwarded; the bridge does not hang up on its own.
    expect(jsonFrames(frames).some((message) => message.kind === "ended")).toBe(false);
    expect(r.ended).toEqual([]);
    expect(opened.closes).toEqual([]);
    expect(ws.readyState).toBe(WebSocket.OPEN);
  });
});

describe("DomesticLiveCalls reconnect inside one bridge", () => {
  it("keeps the page socket, drops stale-generation events and delegation answers, and replays the same frozen config", async () => {
    const handoffs: DomesticHandoff[] = [];
    const logs: string[] = [];
    let answer: (value: string | null) => void = () => {};
    const r = await rig({
      delegate: (handoff) => {
        handoffs.push(handoff);
        return new Promise<string | null>((resolve) => { answer = resolve; });
      },
      retry: { maxAttempts: 3, baseDelayMs: 5, maxDelayMs: 20 },
      log: (line) => logs.push(line),
    });
    const { ws, frames, ended } = await r.connect();
    r.emit({ kind: "ready", session: "s1" });
    const first = r.resolveOpen();
    await pause(10);
    r.emit({ kind: "delegation", delegation: { id: "d1", objective: "查一下账单", context: [{ role: "user", content: "帮我看看" }] } });
    await until(() => handoffs.length === 1, "first delegation to start");
    ws.send(Buffer.from([1, 1]), { binary: true });
    await until(() => first.pcm.length === 1, "microphone audio to reach the first session");

    // The vendor link drops after the session was ready: the page is told to wait, not that the call ended.
    r.emit({ kind: "disconnected", reason: "network lost" });
    await until(() => jsonFrames(frames).some((message) => message.kind === "reconnecting"), "reconnecting notice");
    expect(jsonFrames(frames)).toContainEqual({ kind: "status", state: "reconnecting", reason: "network lost", attempt: 1, maxAttempts: 3 });
    expect(jsonFrames(frames)).toContainEqual({ kind: "reconnecting", attempt: 1, maxAttempts: 3, delayMs: 5, reason: "network lost" });
    expect(jsonFrames(frames).some((message) => message.kind === "ended")).toBe(false);
    expect(r.ended).toEqual([]);
    expect(ws.readyState).toBe(WebSocket.OPEN);
    expect(first.closes).toEqual(["reconnecting"]);

    // Audio during the backoff and handshake is discarded, never replayed into the next session.
    ws.send(Buffer.from([9, 9]), { binary: true });
    await until(() => r.openings.length === 2, "second vendor session to be requested");
    expect(r.configs[1]).toBe(r.configs[0]);
    expect(r.openings[1].onEvent).not.toBe(r.openings[0].onEvent);

    // Events and the late answer of the old generation are stale: nothing reaches the page or new session.
    const pageFramesBeforeStale = frames.length;
    r.emitFrom(0, { kind: "audio", pcm: Buffer.from([0xee, 0xee]) });
    r.emitFrom(0, { kind: "interrupted", reason: "stop" });
    r.emitFrom(0, { kind: "warning", code: "provider_error", reason: "stale warning" });
    r.emitFrom(0, { kind: "ended", reason: "stale end" });
    r.emitFrom(0, { kind: "ready", session: "stale" });
    r.emitFrom(0, { kind: "delegation", delegation: { id: "old", objective: "stale", context: [] } });
    answer("旧回复不应说出去");
    await pause(20);
    expect(frames).toHaveLength(pageFramesBeforeStale);
    expect(handoffs).toHaveLength(1);
    expect(r.openings).toHaveLength(2);
    expect(r.ended).toEqual([]);

    // The new vendor session opens and becomes ready: the page sees recovery, then ready, and audio flows again.
    const second = r.resolveOpen();
    await pause(10);
    ws.send(Buffer.from([2, 2]), { binary: true });
    await until(() => second.pcm.length === 1, "microphone audio to reach the second session");
    expect(second.pcm).toEqual([Buffer.from([2, 2])]);
    r.emit({ kind: "ready", session: "s2" });
    r.emit({ kind: "audio", pcm: Buffer.from([3, 0]), context: { runId: "r2", turnId: "t2", chunkId: "c2" } });
    await until(() => jsonFrames(frames).filter((message) => message.kind === "ready").length === 2, "second ready frame");
    await until(() => frames.some((frame) => frame.binary?.equals(Buffer.from([3, 0]))), "audio from the new session");
    const messages = jsonFrames(frames);
    const reconnectedAt = messages.findIndex((message) => message.kind === "status" && message.state === "reconnected");
    expect(reconnectedAt).toBeGreaterThanOrEqual(0);
    expect(messages[reconnectedAt + 1]).toEqual({ kind: "ready", provider: "火山引擎 豆包 Seeduplex", inputRate: 16000, outputRate: 24000 });
    expect(messages).toContainEqual({ kind: "audio.context", context: { runId: "r2", turnId: "t2", chunkId: "c2" } });
    expect(frames.some((frame) => frame.binary?.equals(Buffer.from([3, 0])))).toBe(true);
    expect(messages.filter((message) => message.kind === "ready").map((message) => message.provider)).toEqual(["火山引擎 豆包 Seeduplex", "火山引擎 豆包 Seeduplex"]);
    expect(messages.some((message) => message.kind === "warning")).toBe(false);
    // Reconnect diagnostics are attempt counts and delays only, never the provider's reason text.
    expect(logs).toEqual(expect.arrayContaining([
      "[live] reconnect attempt=1/3 delayMs=5",
      "[live] reconnect start attempt=1/3",
      "[live] reconnect result=ok attempts=1",
    ]));
    expect(logs.join("\n")).not.toContain("network lost");

    // Delegation on the new generation still works and speaks into the new session only.
    r.emit({ kind: "delegation", delegation: { id: "d2", objective: "继续", context: [] } });
    await until(() => handoffs.length === 2, "second delegation to start");
    answer("新回复");
    await until(() => second.commentaryCalls.length === 1, "new answer to reach the new session");
    expect(second.commentaryCalls).toEqual([["新回复", "d2"]]);
    expect(first.commentaryCalls).toEqual([]);
    expect(first.cancelled).toEqual([]);

    // Only the person hanging up ends the call.
    ws.send(JSON.stringify({ type: "close" }));
    await ended;
    await pause(25);
    expect(r.ended).toEqual([{ reason: "hung up", spoken: [] }]);
    expect(jsonFrames(frames).filter((message) => message.kind === "ended")).toEqual([{ kind: "ended", reason: "hung up" }]);
    expect(second.closes).toEqual([undefined]);
    expect(first.closes).toEqual(["reconnecting"]);
  });

  it("keeps the page open with a clear non-terminal failure after reconnect attempts run out, and ends only on user close", async () => {
    const logs: string[] = [];
    const r = await rig({ retry: { maxAttempts: 1, baseDelayMs: 5, maxDelayMs: 20 }, log: (line) => logs.push(line) });
    const { ws, frames, ended } = await r.connect();
    r.emit({ kind: "ready", session: "s1" });
    const first = r.resolveOpen();
    await pause(10);
    // Even an ended event from a vendor session that had been ready is a drop, not the user hanging up.
    r.emit({ kind: "ended", reason: "vendor closed the reply stream" });
    await until(() => r.openings.length === 2, "one reconnect attempt");
    r.rejectOpen(new Error("still unreachable"));
    await until(() => jsonFrames(frames).some((message) => message.kind === "status" && message.state === "failed"), "failed status");
    const messages = jsonFrames(frames);
    expect(messages).toContainEqual({ kind: "status", state: "failed", reason: "still unreachable" });
    expect(messages).toContainEqual({ kind: "warning", code: "reconnect_exhausted", reason: "still unreachable" });
    expect(logs).toEqual(expect.arrayContaining([
      "[live] reconnect attempt=1/1 delayMs=5",
      "[live] reconnect start attempt=1/1",
      "[live] reconnect result=failed attempts=1 maxAttempts=1 keepingOpen=1",
    ]));
    expect(logs.join("\n")).not.toContain("still unreachable");
    expect(logs.join("\n")).not.toContain("vendor closed the reply stream");
    expect(messages.some((message) => message.kind === "ended")).toBe(false);
    expect(r.ended).toEqual([]);
    expect(ws.readyState).toBe(WebSocket.OPEN);

    // Microphone audio while failed is ignored, and nothing retries in a tight loop.
    ws.send(Buffer.from([4, 4]), { binary: true });
    await pause(25);
    expect(r.openings).toHaveLength(2);
    expect(first.pcm).toEqual([]);
    expect(r.ended).toEqual([]);

    ws.send(JSON.stringify({ type: "close" }));
    await ended;
    await pause(25);
    expect(r.ended).toEqual([{ reason: "hung up", spoken: [] }]);
    expect(jsonFrames(frames).filter((message) => message.kind === "ended")).toEqual([{ kind: "ended", reason: "hung up" }]);
    expect(first.closes).toEqual(["reconnecting"]);
  });

  it("stops retrying at once when the gateway refuses the redial for insufficient balance and reports it as an account problem", async () => {
    const logs: string[] = [];
    const r = await rig({ retry: { maxAttempts: 5, baseDelayMs: 5, maxDelayMs: 20 }, log: (line) => logs.push(line) });
    const { ws, frames, ended } = await r.connect();
    r.emit({ kind: "ready", session: "s1" });
    const first = r.resolveOpen();
    await pause(10);
    // A metered tick the gateway could not charge makes it destroy the socket without a close frame; the first retry then gets HTTP 402.
    r.emit({ kind: "ended", reason: "MengBot 聚合 · Seeduplex 结束了通话（代码 1006）。" });
    await until(() => r.openings.length === 2, "the first reconnect attempt");
    const denied = "额度不足，无法开始实时通话。服务返回：梦币余额不足，无法开始实时通话。";
    r.rejectOpen(new Error(denied));
    await until(() => jsonFrames(frames).some((message) => message.kind === "warning" && message.code === "insufficient_balance"), "insufficient balance warning");
    const messages = jsonFrames(frames);
    expect(messages).toContainEqual({ kind: "status", state: "failed", reason: denied });
    expect(messages).toContainEqual({ kind: "warning", code: "insufficient_balance", reason: denied });
    expect(messages.some((message) => message.code === "reconnect_exhausted")).toBe(false);
    expect(messages.some((message) => message.kind === "ended")).toBe(false);
    expect(logs).toEqual(expect.arrayContaining(["[live] reconnect result=failed reason=insufficient_balance keepingOpen=1"]));
    // The failure text is shown to the person, never written into the diagnostics log.
    expect(logs.join("\n")).not.toContain("余额不足");
    expect(logs.join("\n")).not.toContain("额度不足");
    // Retry budget is not spent on a balance the account cannot cover; the page stays open for the person to hang up.
    await pause(40);
    expect(r.openings).toHaveLength(2);
    expect(r.ended).toEqual([]);
    expect(ws.readyState).toBe(WebSocket.OPEN);
    ws.send(JSON.stringify({ type: "close" }));
    await ended;
    expect(first.closes).toEqual(["reconnecting"]);
  });
});
describe("DomesticLiveCalls camera uplink relays only validated JPEG frames and a privacy gate", () => {
  const JPEG = (...body: number[]) => Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, ...body, 0xff, 0xd9]);
  const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

  it("announces video only when the provider ready event declared it; pure-voice ready frames carry no video flag", async () => {
    const videoRig = await rig();
    const videoConn = await videoRig.connect();
    videoRig.emit({ kind: "ready", session: "s1", video: true });
    const videoSession = videoRig.resolveOpen();
    await until(() => jsonFrames(videoConn.frames).some((message) => message.kind === "ready"), "video ready frame");
    expect(jsonFrames(videoConn.frames).find((message) => message.kind === "ready")).toMatchObject({ kind: "ready", video: true });
    expect(videoSession.videoFrames).toEqual([]);
    videoConn.ws.send(JSON.stringify({ type: "close" }));
    await videoConn.ended;

    const plainRig = await rig();
    const plain = await plainRig.connect();
    plainRig.emit({ kind: "ready", session: "s1" });
    const plainSession = plainRig.resolveOpen();
    await until(() => jsonFrames(plain.frames).some((message) => message.kind === "ready"), "plain ready frame");
    expect(jsonFrames(plain.frames).find((message) => message.kind === "ready")).not.toHaveProperty("video");
    expect(plainSession.videoFrames).toEqual([]);
    plain.ws.send(JSON.stringify({ type: "close" }));
    await plain.ended;
  });

  it("forwards a complete in-budget JPEG as input_image_buffer data to the AV session, drops malformed/oversize/pre-ready frames and never logs payloads", async () => {
    const logs: string[] = [];
    const r = await rig({ log: (line) => logs.push(line) });
    const { ws, frames, ended } = await r.connect();
    const frame = JPEG(1, 2, 3, 4);
    // Before ready there is no session: a frame is dropped without error.
    ws.send(JSON.stringify({ type: "video_frame", image: base64(frame) }));
    await pause(10);
    r.emit({ kind: "ready", session: "s1", video: true });
    const session = r.resolveOpen();
    await until(() => jsonFrames(frames).some((message) => message.kind === "ready"), "ready frame");
    expect(jsonFrames(frames).find((message) => message.kind === "ready")).toMatchObject({ kind: "ready", video: true });
    ws.send(JSON.stringify({ type: "video_frame", image: base64(frame) }));
    await until(() => session.videoFrames.length === 1, "first camera frame");
    expect(session.videoFrames[0]).toEqual(Buffer.from(frame));
    // Non-base64, truncated JPEG, empty and over-budget payloads never reach the AV connector.
    ws.send(JSON.stringify({ type: "video_frame", image: "not base64!" }));
    ws.send(JSON.stringify({ type: "video_frame", image: base64(JPEG().slice(0, -1)) }));
    ws.send(JSON.stringify({ type: "video_frame", image: "" }));
    ws.send(JSON.stringify({ type: "video_frame", image: Buffer.alloc(100 * 1024 + 1, 0x41).toString("base64") }));
    ws.send(JSON.stringify({ type: "video_frame", image: 42 }));
    await pause(30);
    expect(session.videoFrames).toHaveLength(1);
    // The local privacy gate reaches the session; the exact payload and token never appear in diagnostics.
    ws.send(JSON.stringify({ type: "video_gate", enabled: false }));
    ws.send(JSON.stringify({ type: "video_gate", enabled: "no" }));
    await until(() => session.videoGates.length === 1, "gate control");
    expect(session.videoGates).toEqual([false]);
    const encoded = base64(frame);
    expect(logs.join("\n")).not.toContain(encoded);
    expect(logs.join("\n")).not.toContain("input_image_buffer");
    expect(logs.join("\n")).not.toContain("fake-loopback-only");
    expect(JSON.stringify(jsonFrames(frames))).not.toContain(encoded);
    ws.send(JSON.stringify({ type: "close" }));
    await ended;
  });

  it("drops a valid frame silently when the AV session rate-limits or rejects it, and keeps audio flowing", async () => {
    const r = await rig();
    const { ws, ended } = await r.connect();
    r.emit({ kind: "ready", session: "s1", video: true });
    const session = r.resolveOpen();
    session.videoFrameResult = false;
    ws.send(JSON.stringify({ type: "video_frame", image: base64(JPEG(5)) }));
    await pause(20);
    expect(session.videoFrames).toEqual([]);
    ws.send(Buffer.from([1, 2, 3, 4]), { binary: true });
    await until(() => session.pcm.length === 1, "audio keeps flowing");
    expect([...session.pcm[0]!]).toEqual([1, 2, 3, 4]);
    ws.send(JSON.stringify({ type: "close" }));
    await ended;
  });
});
