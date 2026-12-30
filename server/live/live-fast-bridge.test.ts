// Live fast-lane bridge integration: Seeduplex function calls over a real loopback WebSocket page socket with fake
// vendor sessions and fake transports. Proves mengbot_computer_action executes directly (no delegate/bot turn),
// aggregates honestly with mengbot_operate, respects the per-call gate and stops on renderer interrupt/hang-up.
import { createServer, type Server } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { domesticLiveProvider } from "../../shared/live-providers.ts";
import { bridgeToolResultContent, MENGBOT_OPERATE_TOOL, seeduplexBridgeTools } from "./live-bridge-tool.ts";
import { MENGBOT_COMPUTER_ACTION_TOOL, createLiveFastTool } from "./live-fast-tool.ts";
import type { FastInputSession, FastInputTransport, FastScreenInfo } from "./live-fast-actions.ts";
import { DomesticLiveCalls, type DomesticCallEnd, type DomesticHandoff } from "./live-domestic-call.ts";
import type { DomesticAudioContext, DomesticEvent, DomesticSession, DomesticSessionConfig, DomesticToolResult } from "./live-domestic.ts";
import type { LiveFastActionHandler } from "./live-fast-actions.ts";

class FakeSession implements DomesticSession {
  readonly provider = domesticLiveProvider("volcengine")!;
  readonly endpoint = this.provider.endpoint;
  readonly model = this.provider.model;
  readonly toolResults: DomesticToolResult[][] = [];
  readonly commentaryCalls: Array<[string, string | undefined]> = [];
  readonly cancelled: Array<[string, string | undefined]> = [];
  interrupts = 0;
  sendPcm(): void {}
  acknowledgePlayed(_context: DomesticAudioContext): void {}
  completeReply(_context: DomesticAudioContext): void {}
  interrupt(): void { this.interrupts += 1; }
  commentary(text: string, delegationId?: string): void { this.commentaryCalls.push([text, delegationId]); }
  thinking(): void {}
  cancelDelegation(delegationId: string, reason?: string): void { this.cancelled.push([delegationId, reason]); }
  submitToolResults(results: readonly DomesticToolResult[]): void { this.toolResults.push(results.map((result) => ({ ...result }))); }
  close(): void {}
}

interface Opening { onEvent: (event: DomesticEvent) => void; settled: boolean; resolve: (session: DomesticSession) => void }
interface Frame { text?: string; binary?: Buffer }
interface Rig {
  ws: WebSocket;
  frames: Frame[];
  sessions: FakeSession[];
  openings: Opening[];
  ended: Array<{ reason: string; meta?: DomesticCallEnd }>;
  emit: (event: DomesticEvent) => void;
  resolveOpen: () => FakeSession;
  close: () => Promise<void>;
}
const rigs: Rig[] = [];
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
async function until(check: () => boolean, label: string, timeoutMs = 3_000): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error(`Timed out waiting for ${label}`);
    await pause(4);
  }
}

const FAST_CONFIG: DomesticSessionConfig = {
  provider: "volcengine", model: "1.2.6.1", key: "fake-loopback-only", voice: "zh_female_xiaohe_jupiter_bigtts",
  tools: seeduplexBridgeTools(true), allowCallActions: true, rememberCall: false,
};

async function rig(options: { config?: DomesticSessionConfig; delegate?: (handoff: DomesticHandoff) => Promise<string | null>; fastActions?: ReturnType<typeof createLiveFastTool>; fast?: LiveFastActionHandler } = {}): Promise<Rig> {
  const config = options.config ?? FAST_CONFIG;
  const sessions: FakeSession[] = [];
  const openings: Opening[] = [];
  const ended: Array<{ reason: string; meta?: DomesticCallEnd }> = [];
  const calls = new DomesticLiveCalls({
    log: () => {},
    ...(options.delegate ? { delegate: options.delegate } : {}),
    ...(options.fastActions ? { fastActions: options.fastActions } : options.fast ? { fastActions: createLiveFastTool({ handler: options.fast }) } : {}),
    open: (_next, onEvent) => new Promise<DomesticSession>((resolve) => { openings.push({ onEvent, settled: false, resolve }); }),
  });
  const server: Server = createServer((_request, response) => { response.statusCode = 404; response.end(); });
  let ws: WebSocket | undefined;
  server.on("upgrade", (request, socket, head) => {
    calls.accept({ req: request, socket: socket as Socket, head }, config, { botId: "bot-test", threadId: "thread-test" }, (reason, _spoken, meta) => {
      ended.push({ reason, ...(meta ? { meta } : {}) });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  const frames: Frame[] = [];
  ws = new WebSocket(`ws://127.0.0.1:${port}/live`);
  ws.on("message", (data, isBinary) => { frames.push(isBinary ? { binary: Buffer.from(data as Buffer) } : { text: String(data) }); });
  ws.on("error", () => {});
  await new Promise<void>((resolve, reject) => { ws!.once("open", () => resolve()); ws!.once("error", reject); });
  await until(() => openings.length > 0, "bridge to open the vendor session");
  const instance: Rig = {
    ws, frames, sessions, openings, ended,
    emit: (event) => { const opening = openings.at(-1); if (!opening) throw new Error("no vendor opening"); opening.onEvent(event); },
    resolveOpen: () => { const opening = [...openings].reverse().find((item) => !item.settled); if (!opening) throw new Error("no pending opening"); opening.settled = true; const session = new FakeSession(); sessions.push(session); opening.resolve(session); return session; },
    close: async () => {
      try { ws!.terminate(); } catch { /* already gone */ }
      calls.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
  rigs.push(instance);
  return instance;
}
async function ready(r: Rig, id = "s-test"): Promise<FakeSession> {
  r.emit({ kind: "ready", session: id });
  const session = r.resolveOpen();
  await pause(8);
  return session;
}
const toolCall = (...calls: Array<{ callId: string; name: string; arguments: string }>): DomesticEvent => ({ kind: "tool-call", calls });
const fastCall = (callId: string, actions: unknown[]) => ({ callId, name: "mengbot_computer_action", arguments: JSON.stringify({ actions }) });
const operateCall = (callId: string, request: string) => ({ callId, name: "mengbot_operate", arguments: JSON.stringify({ request }) });
/** Task feedback frames the bridge sent to the page socket (content-free progress events). */
const taskEvents = (r: Rig): Array<Record<string, unknown>> => r.frames
  .filter((frame) => frame.text !== undefined)
  .map((frame) => JSON.parse(frame.text!) as Record<string, unknown>)
  .filter((message) => message.kind === "task");

/** Fake desktop session for the real executor: records primitives and can hang a move until cancel() releases it. */
class FakePointerSession implements FastInputSession {
  readonly ops: string[] = [];
  readonly hangAfterMoves: number;
  moves = 0;
  private pending: Array<() => void> = [];
  constructor(hangAfterMoves = Number.POSITIVE_INFINITY) { this.hangAfterMoves = hangAfterMoves; }
  async screen(): Promise<FastScreenInfo> { return { width: 1000, height: 600, scaleFactor: 1 }; }
  move(point: { x: number; y: number }): Promise<void> {
    this.moves += 1;
    const label = `move:${Math.round(point.x)},${Math.round(point.y)}`;
    this.ops.push(label);
    if (this.moves <= this.hangAfterMoves) return Promise.resolve();
    return new Promise<void>((resolve) => { this.pending.push(resolve); });
  }
  async buttonDown(button: string): Promise<void> { this.ops.push(`down:${button}`); }
  async buttonUp(button: string): Promise<void> { this.ops.push(`up:${button}`); }
  async wheel(dx: number, dy: number): Promise<void> { this.ops.push(`wheel:${dx},${dy}`); }
  async releaseAll(): Promise<void> { this.ops.push("release"); }
  cancel(): void { this.ops.push("cancel"); for (const resolve of this.pending.splice(0)) resolve(); }
  close(): void { this.ops.push("close"); }
}
function transportOf(session: FakePointerSession): FastInputTransport {
  return { open: () => session };
}

afterEach(async () => {
  for (const instance of rigs.splice(0)) {
    for (const opening of instance.openings) if (!opening.settled) { opening.settled = true; opening.resolve(new FakeSession()); }
    await instance.close();
  }
  await pause(5);
});

describe("mengbot_computer_action runs directly in the live call", () => {
  it("declares both tools when the switch is on", async () => {
    const r = await rig();
    await ready(r);
    const configTools = FAST_CONFIG.tools!;
    expect(configTools).toEqual([MENGBOT_OPERATE_TOOL, MENGBOT_COMPUTER_ACTION_TOOL]);
    await r.close();
  });

  it("executes a drawStroke through the real executor without calling delegate or the bot turn, and returns ok:true to the model", async () => {
    const pointer = new FakePointerSession();
    const handoffs: DomesticHandoff[] = [];
    const r = await rig({
      fastActions: createLiveFastTool({ transport: transportOf(pointer) }),
      delegate: async (handoff) => { handoffs.push(handoff); return "不应走到机器人整轮"; },
    });
    const session = await ready(r);
    r.emit(toolCall(fastCall("fast_1", [{
      type: "drawStroke", space: "normalized", durationMs: 24, frequencyHz: 120,
      points: [{ x: 0.1, y: 0.5 }, { x: 0.5, y: 0.2 }, { x: 0.9, y: 0.5 }],
    }])));
    await until(() => session.toolResults.length === 1, "fast tool result");
    expect(handoffs).toEqual([]); // no bot turn, no approval wait
    const results = session.toolResults[0]!;
    expect(results).toHaveLength(1);
    expect(results[0]!.callId).toBe("fast_1");
    expect(results[0]!.ok).toBe(true);
    expect(results[0]!.text).toContain("已在本机完成 1 个动作");
    expect(results[0]!.text).toContain("绘制一笔 1 次");
    // What Seeduplex receives as role:"tool" content is the bridge's standard JSON envelope.
    const wire = JSON.parse(bridgeToolResultContent(results[0]!)) as { ok: boolean; result: string };
    expect(wire.ok).toBe(true);
    expect(wire.result).toContain("已在本机完成");
    // Complete down -> moves -> up -> safety release order, all within the desktop's 1000x600 desktop.
    expect(pointer.ops[0]).toBe("move:100,300");
    expect(pointer.ops[1]).toBe("down:left");
    expect(pointer.ops.filter((op) => op.startsWith("move:"))).toHaveLength(4); // 1 reposition + 3 samples after down? total samples = intervals+1
    expect(pointer.ops.at(-3)).toBe("up:left"); // moves..., up, safety release, close
    expect(pointer.ops.at(-2)).toBe("release");
    expect(pointer.ops.at(-1)).toBe("close");
    expect(session.commentaryCalls).toEqual([]);
    expect(r.ended).toEqual([]);
    await r.close();
  });

  it("runs a fast gesture in parallel with a mengbot_operate delegation and aggregates both results in original order", async () => {
    const pointer = new FakePointerSession();
    const handoffs: DomesticHandoff[] = [];
    const r = await rig({
      fastActions: createLiveFastTool({ transport: transportOf(pointer) }),
      delegate: async (handoff) => { handoffs.push(handoff); await pause(15); return "已发给张三：会议改到三点。"; },
    });
    const session = await ready(r);
    r.emit(toolCall(
      operateCall("op_1", "帮我给张三发消息，说会议改到三点"),
      fastCall("fast_mid", [{ type: "click", x: 500, y: 300 }]),
      { callId: "other_tool", name: "run_shell", arguments: "{}" },
    ));
    await until(() => session.toolResults.length === 1, "aggregated results");
    expect(handoffs).toHaveLength(1); // only the operate call delegates
    expect(handoffs[0]).toMatchObject({ delegationId: "op_1", objective: "帮我给张三发消息，说会议改到三点", tool: "mengbot_operate" });
    const results = session.toolResults[0]!;
    expect(results.map((result) => [result.callId, result.ok])).toEqual([["op_1", true], ["fast_mid", true], ["other_tool", false]]);
    expect(results[0]!.text).toBe("已发给张三：会议改到三点。");
    expect(results[1]!.text).toContain("已在本机完成 1 个动作");
    expect(results[1]!.text).toContain("点击 1 次");
    expect(results[2]!.text).toContain("mengbot_operate");
    expect(results[2]!.text).toContain("mengbot_computer_action");
    expect(pointer.ops).toEqual(["move:500,300", "down:left", "up:left", "release", "close"]);
    await pause(20);
    expect(session.toolResults).toHaveLength(1); // one submit for the whole event
    await r.close();
  });

  it("refuses invalid fast arguments and dangerous input actions without executing anything or delegating", async () => {
    const pointer = new FakePointerSession();
    const handoffs: DomesticHandoff[] = [];
    const r = await rig({
      fastActions: createLiveFastTool({ transport: transportOf(pointer) }),
      delegate: async (handoff) => { handoffs.push(handoff); return "no"; },
    });
    const session = await ready(r);
    r.emit(toolCall(
      { callId: "bad_json", name: "mengbot_computer_action", arguments: "{" },
      { callId: "bad_range", name: "mengbot_computer_action", arguments: JSON.stringify({ actions: [{ type: "moveTo", x: 2, y: 1, space: "normalized" }] }) },
      { callId: "injected", name: "mengbot_computer_action", arguments: JSON.stringify({ actions: [{ type: "moveTo", x: 1, y: 2, shell: "calc" }] }) },
      fastCall("typing", [{ type: "click" }, { type: "typeText", text: "my-password" }]),
      fastCall("pressing", [{ type: "pressKey", key: "Enter" }]),
    ));
    await until(() => session.toolResults.length === 1, "refusals");
    const results = session.toolResults[0]!;
    expect(results.map((result) => [result.callId, result.ok])).toEqual([["bad_json", false], ["bad_range", false], ["injected", false], ["typing", false], ["pressing", false]]);
    for (const result of results) expect(result.text).not.toContain("my-password");
    expect(results[3]!.text).toContain("mengbot_operate");
    expect(results[3]!.text).toContain("快通道没有执行这次调用里的任何动作");
    expect(pointer.ops).toEqual([]); // no input primitive reached the desktop
    expect(handoffs).toEqual([]);
    await r.close();
  });

  it("deduplicates a replayed fast call_id: the gesture executes once", async () => {
    const pointer = new FakePointerSession();
    const r = await rig({ fastActions: createLiveFastTool({ transport: transportOf(pointer) }) });
    const session = await ready(r);
    r.emit(toolCall(fastCall("dup_1", [{ type: "click", x: 100, y: 100 }])));
    await until(() => session.toolResults.length === 1, "first result");
    r.emit(toolCall(fastCall("dup_1", [{ type: "click", x: 100, y: 100 }])));
    await pause(25);
    expect(session.toolResults).toHaveLength(1);
    expect(pointer.ops).toEqual(["move:100,100", "down:left", "up:left", "release", "close"]);
    await r.close();
  });
});

describe("one pointer stream at a time per call", () => {
  it("refuses a second overlapping fast call instead of interleaving its pointer primitives", async () => {
    const pointer = new FakePointerSession(1);
    const r = await rig({ fastActions: createLiveFastTool({ transport: transportOf(pointer) }) });
    const session = await ready(r);
    r.emit(toolCall(fastCall("fast_long", [{ type: "drawStroke", points: [{ x: 50, y: 300 }, { x: 950, y: 300 }], durationMs: 2_000, frequencyHz: 100 }])));
    await until(() => pointer.ops.includes("down:left") && pointer.moves >= 2, "first gesture mid-path");
    r.emit(toolCall(fastCall("fast_overlap", [{ type: "click", x: 777, y: 777 }])));
    await until(() => session.toolResults.length === 1, "busy refusal for the second call");
    expect(session.toolResults[0]).toEqual([{ callId: "fast_overlap", ok: false, text: expect.stringContaining("正在执行") }]);
    expect(pointer.ops).not.toContain("move:777,777"); // the refused call never touched the pointer
    expect(pointer.ops.filter((op) => op === "down:left")).toHaveLength(1);
    r.ws.send(JSON.stringify({ type: "cancel_fast_actions" }));
    await until(() => session.toolResults.length === 2, "first gesture cancelled afterward");
    expect(session.toolResults[1]![0]).toMatchObject({ callId: "fast_long", ok: false });
    await r.close();
  });

  it("runs several fast calls in one function-call event one after another in their original order", async () => {
    const pointer = new FakePointerSession();
    const r = await rig({ fastActions: createLiveFastTool({ transport: transportOf(pointer) }) });
    const session = await ready(r);
    r.emit(toolCall(
      fastCall("seq_1", [{ type: "click", x: 100, y: 100 }]),
      fastCall("seq_2", [{ type: "click", x: 200, y: 200 }]),
    ));
    await until(() => session.toolResults.length === 1, "both sequential results");
    const results = session.toolResults[0]!;
    expect(results.map((result) => [result.callId, result.ok])).toEqual([["seq_1", true], ["seq_2", true]]);
    expect(pointer.ops.filter((op) => op === "down:left")).toHaveLength(2);
    expect(pointer.ops.indexOf("move:200,200")).toBeGreaterThan(pointer.ops.indexOf("up:left")); // second gesture starts only after the first released
    expect(pointer.ops.filter((op) => op === "release")).toHaveLength(2);
    await r.close();
  });
});

describe("fast lane permission gate", () => {
  it("refuses fast calls when the call switch is off or absent (allowCallActions false/undefined)", async () => {
    for (const allowCallActions of [false, undefined]) {
      let fastOpened = 0;
      let delegated = 0;
      const r = await rig({
        config: { ...FAST_CONFIG, allowCallActions, ...(allowCallActions === undefined ? { allowCallActions: undefined } : {}) },
        fast: async () => { fastOpened += 1; return { ok: true, code: "done", text: "不应执行", completedActions: 1, totalActions: 1, stepsSent: 0, elapsedMs: 0, uncertain: false, buttonsReleased: true }; },
        delegate: async () => { delegated += 1; return "no"; },
      });
      const session = await ready(r);
      r.emit(toolCall(fastCall("fast_off", [{ type: "drawStroke", points: [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.9 }], space: "normalized" }])));
      await until(() => session.toolResults.length === 1, "refusal result");
      expect(session.toolResults[0]).toEqual([{ callId: "fast_off", ok: false, text: expect.stringContaining("没有开启") }]);
      expect(fastOpened).toBe(0);
      expect(delegated).toBe(0);
      await r.close();
    }
  });

  it("refuses a fast call the call did not declare (tools list without mengbot_computer_action)", async () => {
    let fastOpened = 0;
    const r = await rig({
      config: { ...FAST_CONFIG, tools: [MENGBOT_OPERATE_TOOL] },
      fast: async () => { fastOpened += 1; return { ok: true, code: "done", text: "不应执行", completedActions: 1, totalActions: 1, stepsSent: 0, elapsedMs: 0, uncertain: false, buttonsReleased: true }; },
    });
    const session = await ready(r);
    r.emit(toolCall(fastCall("fast_undeclared", [{ type: "click", x: 1, y: 2 }])));
    await until(() => session.toolResults.length === 1, "undeclared refusal");
    expect(session.toolResults[0]![0]!.ok).toBe(false);
    expect(session.toolResults[0]![0]!.text).toContain("没有声明电脑动作快通道");
    expect(fastOpened).toBe(0);
    await r.close();
  });

  it("reports honestly when no fast lane is configured, keeping mengbot_operate untouched", async () => {
    const r = await rig({ delegate: async () => "机器人本体已完成。" });
    const session = await ready(r);
    r.emit(toolCall(fastCall("fast_missing", [{ type: "click", x: 1, y: 2 }]), operateCall("op_still_works", "查一下天气")));
    await until(() => session.toolResults.length === 1, "results");
    const results = session.toolResults[0]!;
    expect(results.map((result) => [result.callId, result.ok])).toEqual([["fast_missing", false], ["op_still_works", true]]);
    expect(results[0]!.text).toContain("快通道在当前环境不可用");
    expect(results[1]!.text).toBe("机器人本体已完成。");
    await r.close();
  });
});

describe("fast gestures carry their own lightweight task feedback", () => {
  it("emits acting/screen running then completed for the call bar and orb, without a local acknowledgment request", async () => {
    const pointer = new FakePointerSession();
    const r = await rig({ fastActions: createLiveFastTool({ transport: transportOf(pointer) }) });
    const session = await ready(r);
    r.emit(toolCall(fastCall("fast_task_ok", [{
      type: "drawStroke", space: "normalized", durationMs: 24, frequencyHz: 120,
      points: [{ x: 0.1, y: 0.5 }, { x: 0.5, y: 0.2 }, { x: 0.9, y: 0.5 }],
    }])));
    await until(() => session.toolResults.length === 1 && taskEvents(r).some((event) => event.phase === "completed"), "task frames and tool result");
    const tasks = taskEvents(r).filter((event) => event.stage === "acting" && event.step === "screen");
    expect(tasks.map((event) => [event.id, event.phase, event.stage, event.step])).toEqual([
      ["op-1", "running", "acting", "screen"],
      ["op-1", "completed", "acting", "screen"],
    ]);
    expect(tasks[0]!.ack).toBeUndefined(); // no local "好，我来处理" sound for a direct pointer gesture
    expect(tasks[0]!.canCancel).toBe(true);
    expect(tasks[0]!.seq).toBe(1);
    expect(tasks[1]!.canCancel).toBeUndefined();
    // Progress is carried only on the page socket; the model still receives exactly one tool result for this call_id.
    expect(session.toolResults).toHaveLength(1);
    expect(session.toolResults[0]).toHaveLength(1);
    expect(session.toolResults[0]![0]).toMatchObject({ callId: "fast_task_ok", ok: true });
    // No task id, tool name or arguments leak into the feedback frames.
    for (const event of taskEvents(r)) {
      expect(Object.keys(event).sort()).toEqual(expect.arrayContaining(["kind", "id", "seq", "phase", "stage", "step", "elapsedMs"]));
      expect(JSON.stringify(event)).not.toContain("drawStroke");
      expect(JSON.stringify(event)).not.toContain("fast_task_ok");
    }
    await r.close();
  });

  it("finishes the task as cancelled when user interrupt aborts a running stroke", async () => {
    const pointer = new FakePointerSession(2);
    const r = await rig({ fastActions: createLiveFastTool({ transport: transportOf(pointer) }) });
    const session = await ready(r);
    r.emit(toolCall(fastCall("fast_task_cancel", [{
      type: "drawStroke", space: "normalized", durationMs: 2_000, frequencyHz: 100,
      points: [{ x: 0.05, y: 0.5 }, { x: 0.95, y: 0.5 }],
    }])));
    await until(() => pointer.ops.includes("down:left") && pointer.moves >= 3 && taskEvents(r).some((event) => event.phase === "running"), "stroke mid-path with running task");
    expect(taskEvents(r).filter((event) => event.phase === "completed")).toEqual([]);
    const runningId = taskEvents(r).find((event) => event.phase === "running" && event.stage === "acting")!.id;
    r.ws.send(JSON.stringify({ type: "interrupt" }));
    await until(() => session.toolResults.length === 1 && taskEvents(r).some((event) => event.phase === "cancelled"), "cancelled task and tool result");
    const terminal = taskEvents(r).filter((event) => event.phase === "cancelled");
    expect(terminal).toHaveLength(1);
    expect(terminal[0]).toMatchObject({ id: runningId, stage: "acting", step: "screen", phase: "cancelled" });
    expect(terminal[0]!.seq).toBe(taskEvents(r).find((event) => event.phase === "running")!.seq);
    expect(session.toolResults[0]![0]).toMatchObject({ callId: "fast_task_cancel", ok: false });
    await r.close();
  });

  it("tracks a delegate turn and a fast gesture as two concurrent tasks with distinct seq/ids and still aggregates one tool result batch", async () => {
    const pointer = new FakePointerSession();
    const r = await rig({
      fastActions: createLiveFastTool({ transport: transportOf(pointer) }),
      delegate: async () => { await pause(120); return "明天晴，22 度。"; },
    });
    const session = await ready(r);
    r.emit(toolCall(
      operateCall("op_delegate", "查一下明天天气"),
      fastCall("fast_concurrent", [{ type: "drawStroke", space: "normalized", durationMs: 48, frequencyHz: 120, points: [{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }] }]),
    ));
    await until(() => session.toolResults.length === 1, "aggregated delegate + fast result");
    const tasks = taskEvents(r);
    const delegateRunning = tasks.filter((event) => event.phase === "running" && event.stage === "thinking");
    const fastRunning = tasks.filter((event) => event.phase === "running" && event.stage === "acting" && event.step === "screen");
    expect(delegateRunning).toHaveLength(1);
    expect(fastRunning).toHaveLength(1);
    expect(delegateRunning[0]!.id).not.toBe(fastRunning[0]!.id);
    expect([delegateRunning[0]!.seq, fastRunning[0]!.seq]).toEqual([1, 2]);
    expect(delegateRunning[0]!.ack).toBe(true); // only the delegate turn asks for the local acknowledgment
    expect(fastRunning[0]!.ack).toBeUndefined();
    const fastCompleted = tasks.find((event) => event.id === fastRunning[0]!.id && event.phase === "completed");
    const delegateCompleted = tasks.find((event) => event.id === delegateRunning[0]!.id && event.phase === "completed");
    expect(fastCompleted).toBeDefined();
    expect(delegateCompleted).toBeDefined();
    expect(tasks.indexOf(fastCompleted!)).toBeLessThan(tasks.indexOf(delegateCompleted!)); // the 48 ms stroke finishes while the delegate turn still works
    expect(fastCompleted!.stage).toBe("acting");
    expect(delegateCompleted!.stage).toBe("thinking");
    // Exactly one aggregated tool result batch, in the vendor's original order, one result per call_id.
    expect(session.toolResults).toHaveLength(1);
    expect(session.toolResults[0]!.map((result) => [result.callId, result.ok])).toEqual([["op_delegate", true], ["fast_concurrent", true]]);
    await r.close();
  });
});

describe("user takeover and hang-up cancel a running gesture", () => {
  it("renderer interrupt aborts the in-flight stroke, releases the held button and returns an honest ok:false to the model", async () => {
    const pointer = new FakePointerSession(2); // reposition + one move resolve; the next move hangs until cancel()
    const handoffs: DomesticHandoff[] = [];
    const r = await rig({
      fastActions: createLiveFastTool({ transport: transportOf(pointer) }),
      delegate: async (handoff) => { handoffs.push(handoff); return "no"; },
    });
    const session = await ready(r);
    r.emit(toolCall(fastCall("fast_cancel", [{
      type: "drawStroke", space: "normalized", durationMs: 2_000, frequencyHz: 100,
      points: [{ x: 0.05, y: 0.5 }, { x: 0.95, y: 0.5 }],
    }])));
    await until(() => pointer.ops.includes("down:left") && pointer.moves >= 3, "stroke to be holding the button mid-path");
    expect(session.toolResults).toHaveLength(0);
    r.ws.send(JSON.stringify({ type: "interrupt" }));
    await until(() => session.toolResults.length === 1, "cancelled tool result");
    expect(session.interrupts).toBe(1);
    const result = session.toolResults[0]![0]!;
    expect(result.callId).toBe("fast_cancel");
    expect(result.ok).toBe(false);
    expect(result.text).toContain("已中止");
    expect(result.text).toContain("所有按下的鼠标按键都已松开");
    expect(result.text).toContain("不会自动重试");
    expect(handoffs).toEqual([]);
    // Host got the cancel, lifted the held button, and nothing moved after the cancel primitive.
    expect(pointer.ops).toContain("cancel");
    expect(pointer.ops).not.toContain("up:left"); // releaseAll on the host lifts it
    expect(pointer.ops.at(-1)).toBe("close");
    await pause(30);
    const afterCancel = pointer.ops.slice(pointer.ops.indexOf("cancel") + 1);
    expect(afterCancel.filter((op) => op.startsWith("move:"))).toEqual([]);
    expect(pointer.moves).toBe(3);
    await r.close();
  });

  it("cancel_fast_actions control also aborts a running gesture", async () => {
    const pointer = new FakePointerSession(1);
    const r = await rig({ fastActions: createLiveFastTool({ transport: transportOf(pointer) }) });
    const session = await ready(r);
    r.emit(toolCall(fastCall("fast_cancel_ctrl", [{ type: "drawStroke", points: [{ x: 50, y: 300 }, { x: 950, y: 300 }], durationMs: 2_000, frequencyHz: 100 }])));
    await until(() => pointer.ops.includes("down:left") && pointer.moves >= 2, "stroke mid-path");
    r.ws.send(JSON.stringify({ type: "cancel_fast_actions" }));
    await until(() => session.toolResults.length === 1, "cancelled result");
    expect(session.toolResults[0]![0]).toMatchObject({ callId: "fast_cancel_ctrl", ok: false });
    expect(session.toolResults[0]![0]!.text).toContain("已中止");
    expect(pointer.ops).toContain("release");
    await r.close();
  });

  it("hanging up aborts the gesture and never submits a stale tool result", async () => {
    const pointer = new FakePointerSession(2);
    const r = await rig({ fastActions: createLiveFastTool({ transport: transportOf(pointer) }) });
    const session = await ready(r);
    r.emit(toolCall(fastCall("fast_hangup", [{ type: "drawStroke", points: [{ x: 50, y: 300 }, { x: 950, y: 300 }], durationMs: 2_000, frequencyHz: 100 }])));
    await until(() => pointer.ops.includes("down:left") && pointer.moves >= 3, "stroke mid-path");
    r.ws.send(JSON.stringify({ type: "close" }));
    await until(() => r.ended.length === 1, "call ended");
    expect(r.ended[0]!.reason).toBe("hung up");
    await until(() => pointer.ops.includes("release"), "button released on hang-up");
    await pause(30);
    expect(session.toolResults).toEqual([]); // finished call: stale result is dropped
    expect(pointer.ops.at(-1)).toBe("close");
    await r.close();
  });
});
