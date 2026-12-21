import { createServer, type Server } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { domesticLiveProvider } from "../../shared/live-providers.ts";
import { DomesticLiveCalls } from "./live-domestic-call.ts";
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
  readonly commentaryCalls: Array<[string, string | undefined]> = [];
  readonly thinkingCalls: Array<[string, string | undefined]> = [];
  readonly cancelled: Array<[string, string | undefined]> = [];
  readonly mute: boolean[] = [];
  readonly closes: Array<string | undefined> = [];
  sendPcm(pcm: Buffer): void { this.pcm.push(Buffer.from(pcm)); }
  acknowledgePlayed(context: DomesticAudioContext): void { this.acks.push({ ...context }); }
  completeReply(context: DomesticAudioContext): void { this.completed.push({ ...context }); }
  interrupt(playedMs?: number): void { this.interrupts.push(playedMs); }
  commentary(text: string, delegationId?: string): void { this.commentaryCalls.push([text, delegationId]); }
  thinking(text: string, delegationId?: string): void { this.thinkingCalls.push([text, delegationId]); }
  cancelDelegation(delegationId: string, reason?: string): void { this.cancelled.push([delegationId, reason]); }
  setMuted(muted: boolean): void { this.mute.push(muted); }
  close(reason?: string): void { this.closes.push(reason); }
}

interface Frame { text?: string; binary?: Buffer }

interface Rig {
  server: Server;
  port: number;
  calls: DomesticLiveCalls;
  sessions: FakeSession[];
  clients: WebSocket[];
  configs: DomesticSessionConfig[];
  ended: Array<{ reason: string; spoken: Array<{ role: string; text: string }> }>;
  emit: (event: DomesticEvent) => void;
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

async function rig(): Promise<Rig> {
  let deliver: (event: DomesticEvent) => void = () => { throw new Error("vendor event sink not installed"); };
  let settleOpen: ((session: DomesticSession) => void) | null = null;
  let failOpen: ((error: Error) => void) | null = null;
  const sessions: FakeSession[] = [];
  const configs: DomesticSessionConfig[] = [];
  const ended: Rig["ended"] = [];
  const calls = new DomesticLiveCalls({
    log: () => {},
    open: (config, onEvent) => {
      configs.push(config);
      deliver = onEvent;
      return new Promise<DomesticSession>((resolve, reject) => { settleOpen = resolve; failOpen = reject; });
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
    server, port, calls, sessions, clients, configs, ended,
    emit: (event) => deliver(event),
    pendingOpen: () => settleOpen !== null,
    resolveOpen: () => {
      if (!settleOpen) throw new Error("bridge did not call open");
      const session = new FakeSession();
      sessions.push(session);
      settleOpen(session);
      return session;
    },
    rejectOpen: (error) => {
      if (!failOpen) throw new Error("bridge did not call open");
      failOpen(error);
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
      await until(() => settleOpen !== null || failOpen !== null, "bridge to start opening the vendor session");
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
    expect(r.ended).toEqual([]);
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
