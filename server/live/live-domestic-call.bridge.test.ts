// Seeduplex function-calling bridge tests: fake vendor sessions over a real loopback WebSocket page socket.
// No vendor, gateway, credential or real call is involved.
import { createServer, type Server } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { domesticLiveProvider } from "../../shared/live-providers.ts";
import { MENGBOT_OPERATE_TOOL } from "./live-bridge-tool.ts";
import { DEFAULT_LIVE_TOOL_PATIENCE_MS, DomesticLiveCalls, MAX_LIVE_TOOL_PATIENCE_MS, type DomesticCallEnd, type DomesticHandoff } from "./live-domestic-call.ts";
import type { DomesticAudioContext, DomesticEvent, DomesticSession, DomesticSessionConfig, DomesticToolResult } from "./live-domestic.ts";

class FakeSession implements DomesticSession {
  readonly provider = domesticLiveProvider("volcengine")!;
  readonly endpoint = this.provider.endpoint;
  readonly model = this.provider.model;
  readonly toolResults: DomesticToolResult[][] = [];
  readonly commentaryCalls: Array<[string, string | undefined]> = [];
  readonly cancelled: Array<[string, string | undefined]> = [];
  readonly closes: Array<string | undefined> = [];
  sendPcm(): void {}
  acknowledgePlayed(_context: DomesticAudioContext): void {}
  completeReply(_context: DomesticAudioContext): void {}
  interrupt(): void {}
  commentary(text: string, delegationId?: string): void { this.commentaryCalls.push([text, delegationId]); }
  thinking(): void {}
  cancelDelegation(delegationId: string, reason?: string): void { this.cancelled.push([delegationId, reason]); }
  submitToolResults(results: readonly DomesticToolResult[]): void {
    this.toolResults.push(results.map((result) => ({ ...result })));
  }
  close(reason?: string): void { this.closes.push(reason); }
}

interface Opening { onEvent: (event: DomesticEvent) => void; settled: boolean; resolve: (session: DomesticSession) => void; reject: (error: Error) => void }
interface Frame { text?: string; binary?: Buffer }
interface Ended { reason: string; spoken: Array<{ role: string; text: string }>; meta?: DomesticCallEnd }

const OPEN_CONFIG: DomesticSessionConfig = {
  provider: "volcengine", model: "1.2.6.1", key: "fake-loopback-only", voice: "zh_female_xiaohe_jupiter_bigtts",
  tools: [MENGBOT_OPERATE_TOOL], allowCallActions: true, rememberCall: true,
};
const OFF_CONFIG: DomesticSessionConfig = { provider: "volcengine", model: "1.2.6.1", key: "fake-loopback-only" };

interface Rig {
  server: Server;
  clients: WebSocket[];
  calls: DomesticLiveCalls;
  sessions: FakeSession[];
  openings: Opening[];
  ended: Ended[];
  logs: string[];
  configs: DomesticSessionConfig[];
  config: DomesticSessionConfig;
  emit: (event: DomesticEvent) => void;
  emitFrom: (index: number, event: DomesticEvent) => void;
  resolveOpen: () => FakeSession;
  connect: () => Promise<{ ws: WebSocket; frames: Frame[]; closed: Promise<void> }>;
}

const rigs: Rig[] = [];
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
async function until(check: () => boolean, label: string, timeoutMs = 2_000): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error(`Timed out waiting for ${label}`);
    await pause(5);
  }
}
const jsonFrames = (frames: Frame[]): Array<Record<string, unknown>> => frames.filter((frame) => frame.text !== undefined).map((frame) => JSON.parse(frame.text!) as Record<string, unknown>);

async function rig(options: {
  config?: DomesticSessionConfig;
  delegate?: (handoff: DomesticHandoff) => Promise<string | null>;
  toolTimeoutMs?: number;
  toolPatienceMs?: number;
  progressHeartbeatMs?: number;
  feedback?: { ack?: boolean; progress?: boolean };
  retry?: { maxAttempts?: number; baseDelayMs?: number; maxDelayMs?: number };
} = {}): Promise<Rig> {
  const sessions: FakeSession[] = [];
  const openings: Opening[] = [];
  const ended: Ended[] = [];
  const logs: string[] = [];
  const configs: DomesticSessionConfig[] = [];
  const config = options.config ?? OPEN_CONFIG;
  const currentOpening = (): Opening | undefined => [...openings].reverse().find((opening) => !opening.settled);
  const calls = new DomesticLiveCalls({
    log: (line) => logs.push(line),
    ...(options.delegate ? { delegate: options.delegate } : {}),
    ...(options.toolTimeoutMs !== undefined ? { toolTimeoutMs: options.toolTimeoutMs } : {}),
    ...(options.toolPatienceMs !== undefined ? { toolPatienceMs: options.toolPatienceMs } : {}),
    ...(options.progressHeartbeatMs !== undefined ? { progressHeartbeatMs: options.progressHeartbeatMs } : {}),
    ...(options.feedback ? { feedback: options.feedback } : {}),
    ...(options.retry ? { retry: options.retry } : {}),
    open: (next, onEvent) => {
      configs.push(next);
      return new Promise<DomesticSession>((resolve, reject) => {
        openings.push({ onEvent, settled: false, resolve, reject });
      });
    },
  });
  const server: Server = createServer((_request, response) => { response.statusCode = 404; response.end(); });
  const clients: WebSocket[] = [];
  server.on("upgrade", (request, socket, head) => {
    calls.accept({ req: request, socket: socket as Socket, head }, config, { botId: "bot-test", threadId: "thread-test" }, (reason, spoken, meta) => {
      ended.push({ reason, spoken: (spoken ?? []).map((line) => ({ ...line })), ...(meta ? { meta: { ...meta } } : {}) });
    });
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const port = (server.address() as AddressInfo).port;
  const instance: Rig = {
    server, clients, calls, sessions, openings, ended, logs, configs, config,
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
    resolveOpen: () => {
      const opening = currentOpening();
      if (!opening) throw new Error("bridge did not call open");
      opening.settled = true;
      const session = new FakeSession();
      sessions.push(session);
      opening.resolve(session);
      return session;
    },
    connect: async () => {
      const frames: Frame[] = [];
      const ws = new WebSocket(`ws://127.0.0.1:${port}/live`);
      clients.push(ws);
      ws.on("message", (data, isBinary) => {
        frames.push(isBinary ? { binary: Buffer.from(data as Buffer) } : { text: String(data) });
      });
      ws.on("error", () => {});
      const closed = new Promise<void>((resolve) => ws.once("close", () => resolve()));
      await new Promise<void>((resolve, reject) => { ws.once("open", () => resolve()); ws.once("error", reject); });
      await until(() => openings.length > 0, "bridge to start opening the vendor session");
      return { ws, frames, closed };
    },
  };
  rigs.push(instance);
  return instance;
}

/** Opens a ready session on the newest opening. */
async function ready(r: Rig, id = "s-test"): Promise<FakeSession> {
  r.emit({ kind: "ready", session: id });
  const session = r.resolveOpen();
  await pause(10);
  return session;
}

const toolCall = (...calls: Array<{ callId: string; name?: string; arguments: string }>): DomesticEvent => ({
  kind: "tool-call",
  calls: calls.map((call) => ({ callId: call.callId, name: call.name ?? "mengbot_operate", arguments: call.arguments })),
});
const request = (text: string): string => JSON.stringify({ request: text });

afterEach(async () => {
  for (const instance of rigs.splice(0)) {
    for (const opening of instance.openings) if (!opening.settled) { opening.settled = true; opening.resolve(new FakeSession()); }
    for (const client of instance.clients) client.terminate();
    instance.calls.close();
    await new Promise<void>((resolve) => instance.server.close(() => resolve()));
  }
  await pause(5);
});
/** Settles a rig's pending vendor open so its timers/sockets are quiet; the server is closed in afterEach. */
async function cleanup(r: Rig): Promise<void> {
  for (const opening of r.openings) if (!opening.settled) { opening.settled = true; opening.resolve(new FakeSession()); }
  await pause(1);
}

describe("allowCallActions defaults to off and is enforced in the bridge", () => {
  it("never calls the bot and answers the model honestly when tools were not declared (config off / absent)", async () => {
    for (const config of [OFF_CONFIG, { ...OPEN_CONFIG, allowCallActions: undefined }, { ...OPEN_CONFIG, allowCallActions: false }]) {
      const handoffs: DomesticHandoff[] = [];
      const r = await rig({ config, delegate: async (handoff) => { handoffs.push(handoff); return "不应执行"; } });
      const { frames } = await r.connect();
      const session = await ready(r);
      r.emit(toolCall({ callId: "call_1", arguments: request("帮我给张三发消息") }));
      await until(() => session.toolResults.length === 1, "refusal result to reach the model");
      expect(handoffs).toEqual([]);
      expect(session.toolResults[0]).toEqual([{ callId: "call_1", ok: false, text: expect.stringContaining("没有开启") }]);
      expect(session.toolResults[0]![0]!.text).toContain("不要假装已经做了");
      expect(session.commentaryCalls).toEqual([]);
      expect(jsonFrames(frames).filter((frame) => frame.kind === "ready")).toHaveLength(1);
      await cleanup(r);
    }
  });

  it("with the switch on: executes the allowlisted tool through delegate with the bridge's callId and returns ok:true once", async () => {
    const handoffs: DomesticHandoff[] = [];
    const r = await rig({ toolTimeoutMs: 250, delegate: async (handoff) => { handoffs.push(handoff); return "已发给张三：会议改到三点。"; } });
    const { frames } = await r.connect();
    const session = await ready(r);
    r.emit(toolCall({ callId: "call_ok", arguments: request("  帮我给张三发消息，说会议改到三点  ") }));
    await until(() => session.toolResults.length === 1, "success result");
    expect(handoffs).toHaveLength(1);
    expect(handoffs[0]).toMatchObject({
      botId: "bot-test", threadId: "thread-test", delegationId: "call_ok", objective: "帮我给张三发消息，说会议改到三点",
      context: [], timeoutMs: 250, tool: "mengbot_operate",
    });
    expect(handoffs[0]!.callId).toMatch(/^livecall-/);
    expect(session.toolResults).toEqual([[{ callId: "call_ok", ok: true, text: "已发给张三：会议改到三点。" }]]);
    expect(session.commentaryCalls).toEqual([]);
    // Tool call traffic never leaks onto the renderer socket as captions or audio: only the ready frame and the
    // content-free task feedback (one start acknowledgment request, one completed notice).
    expect(jsonFrames(frames).map((frame) => frame.kind)).toEqual(["ready", "task", "task"]);
    expect(jsonFrames(frames).filter((frame) => frame.kind === "task").map((frame) => [frame.phase, frame.ack === true])).toEqual([["running", true], ["completed", false]]);
    expect(r.ended).toEqual([]);
    await cleanup(r);
  });
});

describe("call_id pairing, aggregation and honest failures", () => {
  it("runs parallel calls and reports every result in original order in ONE aggregated submit, refusing unknown tools and bad arguments without running them", async () => {
    const handoffs: DomesticHandoff[] = [];
    const r = await rig({
      toolTimeoutMs: 500,
      delegate: async (handoff) => {
        handoffs.push(handoff);
        await pause(handoff.objective === "第一件事" ? 25 : 1);
        return `完成：${handoff.objective}`;
      },
    });
    await r.connect();
    const session = await ready(r);
    r.emit(toolCall(
      { callId: "c_unknown", name: "run_shell", arguments: request("rm -rf /") },
      { callId: "c_bad_json", arguments: "not json" },
      { callId: "c_no_request", arguments: "{}" },
      { callId: "c_ok1", arguments: request("第一件事") },
      { callId: "c_ok2", arguments: request("第二件事") },
    ));
    await until(() => session.toolResults.length === 1, "aggregated results");
    expect(handoffs.map((handoff) => handoff.objective)).toEqual(["第一件事", "第二件事"]);
    expect(handoffs.every((handoff) => handoff.tool === "mengbot_operate" && handoff.callId === handoffs[0]!.callId)).toBe(true);
    expect(handoffs[0]!.delegationId).toBe("c_ok1");
    expect(handoffs[1]!.delegationId).toBe("c_ok2");
    const results = session.toolResults[0]!;
    expect(results.map((result) => [result.callId, result.ok])).toEqual([
      ["c_unknown", false], ["c_bad_json", false], ["c_no_request", false], ["c_ok1", true], ["c_ok2", true],
    ]);
    expect(results[0]!.text).toContain("mengbot_operate");
    expect(results[1]!.text).toContain("参数格式不正确");
    expect(results[2]!.text).toContain("没有说明要机器人做什么");
    expect(results[3]!.text).toBe("完成：第一件事");
    expect(results[4]!.text).toBe("完成：第二件事");
    await pause(20);
    expect(session.toolResults).toHaveLength(1); // one submit for the whole response, never one per call
    // The raw spoken request never reaches diagnostics.
    expect(r.logs.join("\n")).not.toContain("第一件事");
    expect(r.logs.join("\n")).not.toContain("rm -rf");
    await cleanup(r);
  });

  it("deduplicates by call_id: a replayed done event never executes or submits again, and only new calls in a mixed event run", async () => {
    const handoffs: DomesticHandoff[] = [];
    const r = await rig({ delegate: async (handoff) => { handoffs.push(handoff); return `好：${handoff.objective}`; } });
    await r.connect();
    const session = await ready(r);
    r.emit(toolCall({ callId: "c1", arguments: request("第一次") }));
    await until(() => session.toolResults.length === 1, "first result");
    // Exact replay, then a conflicting replay reusing the same id with different arguments: neither may run.
    r.emit(toolCall({ callId: "c1", arguments: request("第一次") }));
    r.emit(toolCall({ callId: "c1", arguments: request("被篡改的重放") }));
    await pause(30);
    expect(handoffs.map((handoff) => handoff.objective)).toEqual(["第一次"]);
    expect(session.toolResults).toHaveLength(1);
    // Mixed event: the known id is skipped, the new one runs and only its result is submitted for this event.
    r.emit(toolCall({ callId: "c1", arguments: request("第一次") }, { callId: "c2", arguments: request("第二次") }));
    await until(() => session.toolResults.length === 2, "second result");
    expect(handoffs.map((handoff) => handoff.objective)).toEqual(["第一次", "第二次"]);
    expect(session.toolResults[1]).toEqual([{ callId: "c2", ok: true, text: "好：第二次" }]);
    await cleanup(r);
  });

  it("reports timeout, empty answer and thrown delegate errors as ok:false results instead of leaving the model waiting", async () => {
    const r = await rig({
      toolTimeoutMs: 40, toolPatienceMs: 160,
      delegate: async (handoff) => {
        if (handoff.objective === "挂起") return await new Promise<string | null>(() => {});
        if (handoff.objective === "空") return null;
        if (handoff.objective === "空白") return "   ";
        throw new Error("engine exploded with secret detail");
      },
    });
    await r.connect();
    const session = await ready(r);
    r.emit(toolCall(
      { callId: "c_hang", arguments: request("挂起") },
      { callId: "c_null", arguments: request("空") },
      { callId: "c_blank", arguments: request("空白") },
      { callId: "c_throw", arguments: request("抛错") },
      { callId: "c_denied", arguments: request("抛错") },
    ));
    await until(() => session.toolResults.length === 1, "failure results", 1_500);
    const results = session.toolResults[0]!;
    expect(results.map((result) => [result.callId, result.ok])).toEqual([
      ["c_hang", false], ["c_null", false], ["c_blank", false], ["c_throw", false], ["c_denied", false],
    ]);
    expect(results[0]!.text).toContain("执行超时");
    expect(results[0]!.text).toContain("不要声称已经完成");
    expect(results[1]!.text).toContain("没有拿到结果");
    expect(results[2]!.text).toContain("没有拿到结果");
    expect(results[3]!.text).toContain("执行时出错");
    expect(results[3]!.text).not.toContain("secret detail");
    expect(r.logs.some((line) => line.includes("tool call timeout"))).toBe(true);
    expect(r.logs.some((line) => line.includes("tool call failed"))).toBe(true);
    expect(r.logs.join("\n")).not.toContain("挂起");
    await cleanup(r);
  });
});

describe("generation guard and hang-up finalization", () => {
  it("drops results that finish after the vendor session was replaced, and executes on the new generation normally", async () => {
    let release: (value: string | null) => void = () => {};
    const handoffs: DomesticHandoff[] = [];
    const r = await rig({
      toolTimeoutMs: 500,
      retry: { maxAttempts: 3, baseDelayMs: 5, maxDelayMs: 20 },
      delegate: (handoff) => { handoffs.push(handoff); return new Promise<string | null>((resolve) => { release = resolve; }); },
    });
    await r.connect();
    const first = await ready(r, "s1");
    r.emit(toolCall({ callId: "c_old", arguments: request("旧会话里的请求") }));
    await until(() => handoffs.length === 1, "old tool call to start");
    // Vendor link drops after ready: the bridge opens a new vendor session (new generation, same call).
    r.emit({ kind: "disconnected", reason: "network lost" });
    await until(() => r.openings.length === 2, "reconnect opening");
    const second = r.resolveOpen();
    await pause(10);
    // The old generation's answer arrives late: it must never be submitted into the new vendor session.
    release("旧结果不应回传");
    await pause(30);
    expect(first.toolResults).toEqual([]);
    expect(second.toolResults).toEqual([]);
    r.emit({ kind: "ready", session: "s2" });
    r.emit(toolCall({ callId: "c_new", arguments: request("新会话里的请求") }));
    await until(() => handoffs.length === 2, "new tool call to start");
    expect(handoffs[1]!.callId).toBe(handoffs[0]!.callId); // same call, same callId for metadata
    expect(handoffs[1]!.delegationId).toBe("c_new");
    release("新结果");
    await until(() => second.toolResults.length === 1, "new result");
    expect(second.toolResults).toEqual([[{ callId: "c_new", ok: true, text: "新结果" }]]);
    expect(first.toolResults).toEqual([]);
    await cleanup(r);
  });

  it("ends exactly once on hang-up: late tool results are dropped, the final transcript is handed over with fresh call metadata", async () => {
    let release: (value: string | null) => void = () => {};
    const handoffs: DomesticHandoff[] = [];
    const r = await rig({ toolTimeoutMs: 500, delegate: (handoff) => { handoffs.push(handoff); return new Promise<string | null>((resolve) => { release = resolve; }); } });
    const { ws, frames } = await r.connect();
    const session = await ready(r);
    r.emit({ kind: "transcript", role: "user", text: "帮我订明天去上海的机票" });
    r.emit({ kind: "transcript", role: "assistant", text: "好的，我看一下。" });
    r.emit(toolCall({ callId: "c1", arguments: request("订明天去上海的机票") }));
    await until(() => handoffs.length === 1, "tool call to start");
    ws.send(JSON.stringify({ type: "close" }));
    await until(() => r.ended.length === 1, "call to end");
    await pause(10);
    expect(session.toolResults).toEqual([]);
    expect(r.ended).toHaveLength(1);
    const ended = r.ended[0]!;
    expect(ended.reason).toBe("hung up");
    expect(ended.spoken).toEqual([{ role: "user", text: "帮我订明天去上海的机票" }, { role: "assistant", text: "好的，我看一下。" }]);
    expect(ended.meta).toMatchObject({ protocol: "seeduplex", providerId: "volcengine", reason: "hung up" });
    expect(ended.meta?.callId).toMatch(/^livecall-/);
    expect(ended.meta!.endedAt).toBeGreaterThanOrEqual(ended.meta!.startedAt);
    expect(jsonFrames(frames).filter((frame) => frame.kind === "ended")).toEqual([{ kind: "ended", reason: "hung up" }]);
    // The bot finishes after the hang-up: nothing is sent to the closed vendor session and nobody is notified twice.
    release("已订好，航班号 MU5101");
    await pause(40);
    expect(session.toolResults).toEqual([]);
    expect(r.ended).toHaveLength(1);
    expect(r.logs.some((line) => line.includes("tool call done"))).toBe(false);
    await cleanup(r);
  });

  it("an abnormal renderer socket close still finishes the call once; the next call is brand new (fresh callId, fresh spoken, no vendor session reused)", async () => {
    const handoffs: DomesticHandoff[] = [];
    const r = await rig({ delegate: async (handoff) => { handoffs.push(handoff); return "在的"; } });
    // First call: page socket is terminated without any hang-up frame.
    const first = await r.connect();
    const session1 = await ready(r, "s-one");
    r.emit({ kind: "transcript", role: "user", text: "第一通电话说的话" });
    await until(() => first.frames.some((frame) => frame.text?.includes("第一通电话说的话")), "first caption");
    first.ws.terminate();
    await until(() => r.ended.length === 1, "abnormal close to finish the call");
    await pause(20);
    expect(r.ended).toHaveLength(1);
    expect(r.ended[0]).toMatchObject({ reason: "connection-lost", spoken: [{ role: "user", text: "第一通电话说的话" }], meta: { reason: "connection-lost", protocol: "seeduplex", providerId: "volcengine" } });
    expect(r.ended[0]!.meta?.callId).toMatch(/^livecall-/);
    expect(session1.closes).toEqual([undefined]); // vendor session closed, not left dangling
    expect(session1.toolResults).toEqual([]);

    // Second call on the same bridge: a brand-new accept, fresh callId, fresh spoken, its own vendor session.
    const second = await r.connect();
    expect(r.openings).toHaveLength(2);
    expect(r.openings[1]!.onEvent).not.toBe(r.openings[0]!.onEvent);
    const session2 = await ready(r, "s-two");
    expect(session2).not.toBe(session1);
    r.emit({ kind: "transcript", role: "user", text: "第二通电话说的话" });
    r.emit(toolCall({ callId: "c_second", arguments: request("第二通的请求") }));
    await until(() => session2.toolResults.length === 1, "second call tool result");
    expect(handoffs).toHaveLength(1);
    expect(handoffs[0]!.callId).not.toBe(r.ended[0]!.meta?.callId); // the handoff belongs to the second call, not the first
    second.ws.send(JSON.stringify({ type: "close" }));
    await until(() => r.ended.length === 2, "second call to end");
    await pause(20);
    expect(r.ended).toHaveLength(2);
    expect(r.ended[1]!.reason).toBe("hung up");
    expect(r.ended[1]!.spoken).toEqual([{ role: "user", text: "第二通电话说的话" }]);
    expect(r.ended[1]!.meta?.callId).not.toBe(r.ended[0]!.meta?.callId);
    expect(r.ended[1]!.meta?.callId).toBe(handoffs[0]!.callId);
    expect(session1.toolResults).toEqual([]);
    await cleanup(r);
  });
});

describe("content-free call latency marks", () => {
  it("times the ASR final, tool handoff, result submit and the model's first continuation audio without logging content", async () => {
    const handoffs: DomesticHandoff[] = [];
    const r = await rig({ toolTimeoutMs: 400, delegate: async (handoff) => { handoffs.push(handoff); await pause(25); return "已经画好了一只橘猫。"; } });
    await r.connect();
    const session = await ready(r);
    r.emit({ kind: "transcript", role: "user", text: "先", final: false });
    r.emit({ kind: "transcript", role: "user", text: "帮我画一只橘猫", final: true, transcriptKind: "done" });
    await pause(15);
    r.emit(toolCall({ callId: "call_latency", arguments: request("帮我画一只橘猫，用红色画笔") }));
    await until(() => session.toolResults.length === 1, "latency tool result");
    r.emit({ kind: "audio", pcm: Buffer.alloc(480, 1) });
    r.emit({ kind: "audio", pcm: Buffer.alloc(960, 2) });
    const marks = r.logs.filter((line) => line.startsWith("[live-latency]"));
    const stages = marks.map((line) => /stage=([^ ]+)/.exec(line)?.[1]);
    expect(stages).toEqual([
      "call.ready", "asr.user_partial_first", "asr.user_final", "tool.call_received", "tool.delegate_started",
      "progress.emit", "task.progress", "task.created", "progress.emit", "task.completed",
      "tool.delegate_returned", "tool.results_submitted", "model.first_audio_received",
    ]);
    expect(marks[0]).toContain("tag=bridge:");
    // The first audio chunk after the tool results is the model's continuation, timed from the submit; the second is streaming.
    expect(marks.at(-1)).toContain("continuation=1");
    expect(marks.at(-1)).toContain("bytes=480");
    expect(marks.at(-1)).toMatch(/since\.tool\.results_submitted=\d+/);
    expect(marks.find((line) => line.includes("stage=tool.results_submitted"))).toMatch(/stepMs=\d+/);
    // Only stage names, the random call suffix and numbers: no spoken text, request, or answer ever reaches a line.
    const latencyText = marks.join("\n");
    for (const secret of ["橘猫", "红色画笔", "已经画好", "帮我画"]) expect(latencyText).not.toContain(secret);
    expect(latencyText).not.toMatch(/[\u4e00-\u9fff]/);
    await cleanup(r);
  });
});

describe("realtime feedback loop: acknowledgment, progress, soft/hard timeout, waiting and cancellation", () => {
  const tasksOf = (frames: Frame[]): Array<Record<string, unknown>> => jsonFrames(frames).filter((frame) => frame.kind === "task");

  it("asks for one short acknowledgment at the start, reports stage changes at once and shows slow without failing before patience", async () => {
    const r = await rig({
      toolTimeoutMs: 40, toolPatienceMs: 600, progressHeartbeatMs: 5_000,
      delegate: async (handoff) => {
        handoff.onProgress?.({ stage: "queued", step: "queue" });
        handoff.onProgress?.({ stage: "acting", step: "screen" });
        await pause(90);
        return "画好了，是一只橘猫。";
      },
    });
    const { frames } = await r.connect();
    const session = await ready(r);
    r.emit(toolCall({ callId: "c_ack", arguments: request("画一只橘猫，用红色画笔") }));
    await until(() => session.toolResults.length === 1, "result after the soft timeout");
    await until(() => tasksOf(frames).at(-1)?.phase === "completed", "completed task frame");
    const tasks = tasksOf(frames);
    expect(tasks.map((task) => task.phase)).toEqual(["running", "running", "running", "slow", "completed"]);
    expect(tasks[0]).toMatchObject({ kind: "task", phase: "running", stage: "thinking", step: "think", ack: true, canCancel: true });
    expect(tasks[1]).toMatchObject({ phase: "running", stage: "queued", step: "queue" });
    expect(tasks[2]).toMatchObject({ phase: "running", stage: "acting", step: "screen" });
    expect(tasks[3]).toMatchObject({ phase: "slow", stage: "acting", step: "screen", canWait: true, canCancel: true });
    expect(tasks[4]).toMatchObject({ phase: "completed" });
    expect(tasks.filter((task) => task.ack === true)).toHaveLength(1);
    expect(session.toolResults).toEqual([[{ callId: "c_ack", ok: true, text: "画好了，是一只橘猫。" }]]);
    // Task frames carry fixed stage names and timings only: no request text, answer, tool or argument ever appears.
    const taskText = JSON.stringify(tasks);
    for (const secret of ["橘猫", "红色画笔", "画好了", "click", "mcp__"]) expect(taskText).not.toContain(secret);
    expect(r.logs.some((line) => line.includes("task slow seq=1"))).toBe(true);
    await cleanup(r);
  });

  it("reports an honest hard timeout, keeps the bot turn alive and emits one late_completed event without a second tool result", async () => {
    const r = await rig({ toolTimeoutMs: 30, toolPatienceMs: 90, progressHeartbeatMs: 5_000, delegate: async () => { await pause(170); return "已经画好了"; } });
    const { frames } = await r.connect();
    const session = await ready(r);
    r.emit(toolCall({ callId: "c_late", arguments: request("画一张图") }));
    await until(() => session.toolResults.length === 1, "hard timeout result");
    expect(session.toolResults[0]![0]).toMatchObject({ callId: "c_late", ok: false });
    expect(session.toolResults[0]![0]!.text).toContain("执行超时");
    expect(session.toolResults[0]![0]!.text).toContain("可以继续等");
    expect(session.toolResults[0]![0]!.text).toContain("不要声称已经完成");
    await until(() => tasksOf(frames).some((task) => task.phase === "late_completed"), "late completion event", 1_000);
    const tasks = tasksOf(frames);
    expect(tasks.map((task) => task.phase)).toEqual(["running", "slow", "timed_out", "late_completed"]);
    expect(tasks.at(-1)).toMatchObject({ phase: "late_completed", answer: "已经画好了" });
    await pause(30);
    expect(session.toolResults).toHaveLength(1); // never a second submit for the same vendor call_id
    expect(r.logs.some((line) => line.includes("tool call timeout"))).toBe(true);
    expect(r.logs.some((line) => line.includes("tool call late result"))).toBe(true);
    await cleanup(r);
  });

  it("cancel_task aborts the delegate signal, promptly returns a cancelled result and emits cancelled", async () => {
    let handed: DomesticHandoff | undefined;
    const r = await rig({
      toolTimeoutMs: 1_000, toolPatienceMs: 4_000,
      delegate: (handoff) => {
        handed = handoff;
        return new Promise<string | null>((resolve) => { handoff.signal?.addEventListener("abort", () => resolve(null), { once: true }); });
      },
    });
    const { ws, frames } = await r.connect();
    const session = await ready(r);
    r.emit(toolCall({ callId: "c_cancel", arguments: request("帮我画一只猫") }));
    await until(() => handed !== undefined, "tool call to start");
    expect(tasksOf(frames)[0]).toMatchObject({ phase: "running", ack: true });
    ws.send(JSON.stringify({ type: "cancel_task" }));
    await until(() => session.toolResults.length === 1, "cancelled result");
    await until(() => tasksOf(frames).at(-1)?.phase === "cancelled", "cancelled task frame");
    expect(handed!.signal?.aborted).toBe(true);
    expect(handed!.signal?.reason).toBe("user-cancel");
    expect(session.toolResults[0]![0]).toMatchObject({ callId: "c_cancel", ok: false });
    expect(session.toolResults[0]![0]!.text).toContain("取消");
    expect(tasksOf(frames).at(-1)).toMatchObject({ phase: "cancelled" });
    expect(r.logs.some((line) => line.includes("tool call cancelled"))).toBe(true);
    await pause(30);
    expect(session.toolResults).toHaveLength(1);
    await cleanup(r);
  });

  it("task_wait extends the patience window after a slow notice so the real answer still arrives", async () => {
    let release: (value: string | null) => void = () => {};
    const r = await rig({
      toolTimeoutMs: 60, toolPatienceMs: 200, progressHeartbeatMs: 5_000,
      delegate: (handoff) => new Promise<string | null>((resolve) => { release = resolve; handoff.signal?.addEventListener("abort", () => resolve(null), { once: true }); }),
    });
    const { ws, frames } = await r.connect();
    const session = await ready(r);
    r.emit(toolCall({ callId: "c_wait", arguments: request("继续画") }));
    await until(() => tasksOf(frames).some((task) => task.phase === "slow"), "slow notice");
    ws.send(JSON.stringify({ type: "task_wait" }));
    await until(() => tasksOf(frames).some((task) => task.phase === "running" && task.extended === true), "extended running event");
    // Sleep past the original 200 ms deadline but inside the re-armed window (started at the extension, ~60 ms in):
    // 60 + 160 = 220 ms is past 200 yet well before the re-armed ~260 ms deadline.
    await pause(160);
    expect(session.toolResults).toEqual([]);
    expect(tasksOf(frames).some((task) => task.phase === "timed_out")).toBe(false);
    release("画好了");
    await until(() => session.toolResults.length === 1, "answer after extension");
    expect(session.toolResults).toEqual([[{ callId: "c_wait", ok: true, text: "画好了" }]]);
    expect(tasksOf(frames).at(-1)).toMatchObject({ phase: "completed" });
    expect(r.logs.some((line) => line.includes("task continue waiting seq=1"))).toBe(true);
    await cleanup(r);
  });

  it("cancelling after a hard timeout aborts the still-running delegate and retracts the task to cancelled", async () => {
    let handed: DomesticHandoff | undefined;
    const r = await rig({
      toolTimeoutMs: 20, toolPatienceMs: 60, progressHeartbeatMs: 5_000,
      delegate: (handoff) => { handed = handoff; return new Promise<string | null>((resolve) => { handoff.signal?.addEventListener("abort", () => resolve(null), { once: true }); }); },
    });
    const { ws, frames } = await r.connect();
    const session = await ready(r);
    r.emit(toolCall({ callId: "c_late_cancel", arguments: request("画一张很慢的画") }));
    await until(() => session.toolResults.length === 1, "timeout result");
    await until(() => tasksOf(frames).at(-1)?.phase === "timed_out", "timed_out task frame");
    expect(tasksOf(frames).at(-1)).toMatchObject({ phase: "timed_out", canWait: true, canCancel: true });
    ws.send(JSON.stringify({ type: "cancel_task" }));
    await until(() => tasksOf(frames).at(-1)?.phase === "cancelled", "cancelled after timeout");
    expect(handed!.signal?.aborted).toBe(true);
    expect(handed!.signal?.reason).toBe("user-cancel");
    await pause(40);
    expect(tasksOf(frames).some((task) => task.phase === "late_completed")).toBe(false);
    expect(session.toolResults).toHaveLength(1);
    await cleanup(r);
  });

  it("feedback switches: ack-only sends the single start request, progress:false with ack:false sends no task frames at all", async () => {
    const ackOnly = await rig({ feedback: { ack: true, progress: false }, delegate: async () => "好" });
    const first = await ackOnly.connect();
    const firstSession = await ready(ackOnly);
    ackOnly.emit(toolCall({ callId: "c_ack_only", arguments: request("做一件事") }));
    await until(() => firstSession.toolResults.length === 1, "ack-only result");
    expect(tasksOf(first.frames)).toEqual([expect.objectContaining({ phase: "running", ack: true })]);
    await cleanup(ackOnly);

    const silent = await rig({ feedback: { ack: false, progress: false }, delegate: async () => "好" });
    const second = await silent.connect();
    const secondSession = await ready(silent);
    silent.emit(toolCall({ callId: "c_silent", arguments: request("做一件事") }));
    await until(() => secondSession.toolResults.length === 1, "silent result");
    expect(tasksOf(second.frames)).toEqual([]);
    expect(secondSession.toolResults).toEqual([[{ callId: "c_silent", ok: true, text: "好" }]]);
    await cleanup(silent);
  });
});

describe("concurrent operations and steered follow-ups", () => {
  it("allows a second mengbot_operate while the first is pending and answers each call_id exactly once with the shared turn reply", async () => {
    const handoffs: DomesticHandoff[] = [];
    const releases = new Map<number, (value: string) => void>();
    const r = await rig({
      toolTimeoutMs: 2_000, toolPatienceMs: 8_000,
      delegate: (handoff) => new Promise<string | null>((resolve) => { handoffs.push(handoff); releases.set(handoffs.length, resolve); }),
    });
    const { frames } = await r.connect();
    const session = await ready(r);
    r.emit(toolCall({ callId: "c_first", arguments: request("先画一只猫") }));
    await until(() => handoffs.length === 1, "first delegate to start");
    // A second spoken message arrives while the first is still pending: its tool call starts in parallel and is
    // steered into the same bot turn by the delegate; both waiters observe that turn's one final reply.
    r.emit(toolCall({ callId: "c_steer", arguments: request("再加一条橙色尾巴") }));
    await until(() => handoffs.length === 2, "steered delegate to start in parallel");
    expect(handoffs[1]!.callId).toBe(handoffs[0]!.callId);
    expect(handoffs[1]!.delegationId).toBe("c_steer");
    expect(handoffs[1]!.signal).not.toBe(handoffs[0]!.signal);
    const answer = "画好了，是一只带橙色尾巴的猫。";
    // Resolve the steered follower first: neither waiter steals the other's result, and each call_id is submitted once.
    releases.get(2)!(answer);
    await until(() => session.toolResults.length === 1, "steered call result");
    expect(session.toolResults[0]).toEqual([{ callId: "c_steer", ok: true, text: answer }]);
    releases.get(1)!(answer);
    await until(() => session.toolResults.length === 2, "original call result");
    expect(session.toolResults[1]).toEqual([{ callId: "c_first", ok: true, text: answer }]);
    expect(session.toolResults.flat().map((result) => result.callId)).toEqual(["c_steer", "c_first"]);
    await pause(20);
    expect(session.toolResults).toHaveLength(2);
    expect(jsonFrames(frames).filter((frame) => frame.kind === "task" && frame.phase === "completed")).toHaveLength(2);
    await cleanup(r);
  });
});

describe("long-running work keeps the voice model waiting for the real result", () => {
  it("defaults hard patience to at least ten minutes, far beyond the old 120 s ceiling", () => {
    expect(DEFAULT_LIVE_TOOL_PATIENCE_MS).toBeGreaterThanOrEqual(10 * 60_000);
    expect(MAX_LIVE_TOOL_PATIENCE_MS).toBeGreaterThanOrEqual(DEFAULT_LIVE_TOOL_PATIENCE_MS);
  });

  it("lets a normal task run past the old effective ceiling, returns its real result to the model and arms the spoken continuation", async () => {
    // Only the soft timeout is shortened. Patience is the production default (20 minutes), so this is the exact case
    // that used to fail at the old 4x soft ceiling and now must succeed with the real answer.
    const r = await rig({ toolTimeoutMs: 25, delegate: async () => { await pause(180); return "已完成：画好了橘猫。"; } });
    const { frames } = await r.connect();
    const session = await ready(r);
    r.emit(toolCall({ callId: "c_long_ok", arguments: request("画一只橘猫") }));
    await until(() => session.toolResults.length === 1, "real result after several soft windows");
    expect(session.toolResults).toEqual([[{ callId: "c_long_ok", ok: true, text: "已完成：画好了橘猫。" }]]);
    const tasks = jsonFrames(frames).filter((frame) => frame.kind === "task");
    expect(tasks.some((task) => task.phase === "slow"), "the person sees the calm still-working notice").toBe(true);
    expect(tasks.some((task) => task.phase === "timed_out"), "ordinary work is not cut off by the hard deadline").toBe(false);
    expect(tasks.at(-1)).toMatchObject({ phase: "completed" });
    // The vendor reply-audio path is now armed for the real tool result, exactly as on previously successful calls.
    r.emit({ kind: "audio", pcm: Buffer.alloc(480, 1) });
    const marks = r.logs.filter((line) => line.startsWith("[live-latency]"));
    expect(marks.find((line) => line.includes("stage=tool.results_submitted"))).toMatch(/ok=1/);
    expect(marks.at(-1)).toContain("stage=model.first_audio_received");
    expect(marks.at(-1)).toContain("continuation=1");
    expect(marks.some((line) => line.includes("stage=tool.delegate_timeout"))).toBe(false);
    await cleanup(r);
  });

  it("keeps the vendor session live after a hard timeout and after a cancellation: later speech and tool calls still work", async () => {
    let calls = 0;
    const r = await rig({
      toolTimeoutMs: 20, toolPatienceMs: 60, progressHeartbeatMs: 5_000,
      delegate: (handoff) => {
        calls += 1;
        if (calls === 1) return new Promise<string | null>(() => {});
        if (calls === 2) return Promise.resolve("超时后仍可继续");
        if (calls === 3) return new Promise<string | null>((resolve) => { handoff.signal?.addEventListener("abort", () => resolve(null), { once: true }); });
        return Promise.resolve("取消后仍可继续");
      },
    });
    const { ws, frames } = await r.connect();
    const session = await ready(r);
    r.emit(toolCall({ callId: "c_hang", arguments: request("第一件事") }));
    await until(() => session.toolResults.length === 1, "hard timeout result");
    expect(session.toolResults[0]![0]).toMatchObject({ callId: "c_hang", ok: false });
    expect(r.ended).toEqual([]);
    expect(r.openings).toHaveLength(1);
    expect(session.closes).toEqual([]);

    // After the timeout the person speaks again and a new tool call arrives: both reach the same live vendor session.
    r.emit({ kind: "transcript", role: "user", text: "那你继续试试", final: true, transcriptKind: "done" });
    r.emit(toolCall({ callId: "c_after_timeout", arguments: request("第二件事") }));
    await until(() => session.toolResults.length === 2, "post-timeout result");
    expect(session.toolResults[1]).toEqual([{ callId: "c_after_timeout", ok: true, text: "超时后仍可继续" }]);
    expect(jsonFrames(frames).some((frame) => frame.kind === "transcript" && frame.text === "那你继续试试")).toBe(true);

    // Cancel a pending tool call: its result is cancelled, and yet another call still runs on the same session.
    r.emit(toolCall({ callId: "c_cancel_me", arguments: request("第三件事") }));
    await until(() => calls === 3, "third delegate started");
    ws.send(JSON.stringify({ type: "cancel_task" }));
    await until(() => session.toolResults.length === 3, "cancelled result");
    expect(session.toolResults[2]![0]).toMatchObject({ callId: "c_cancel_me", ok: false });
    expect(session.toolResults[2]![0]!.text).toContain("取消");
    r.emit(toolCall({ callId: "c_after_cancel", arguments: request("第四件事") }));
    await until(() => session.toolResults.length === 4, "post-cancel result");
    expect(session.toolResults[3]).toEqual([{ callId: "c_after_cancel", ok: true, text: "取消后仍可继续" }]);
    expect(r.ended).toEqual([]);
    expect(r.openings).toHaveLength(1);
    expect(session.closes).toEqual([]);
    expect(jsonFrames(frames).filter((frame) => frame.kind === "ready")).toHaveLength(1);
    await cleanup(r);
  });
});
