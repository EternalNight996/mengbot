// Live fast-lane executor tests with a fake transport: real timers, no OS input and no desktop host.
import { describe, expect, it } from "vitest";
import { parseLiveFastActionRequest, type LiveFastAction, type LiveFastActionRequest, type LiveFastButton } from "../../shared/live-fast-actions.ts";
import { buildTrajectory, type PixelPoint, type WorkspaceSize } from "../../shared/live-fast-trajectory.ts";
import {
  createLiveFastActionHandler, FastInputError, type FastInputSession, type FastInputTransport, type FastScreenInfo, type LiveFastActionHandler,
} from "./live-fast-actions.ts";

interface Hooks {
  screen?: (session: FakeSession) => Promise<FastScreenInfo> | FastScreenInfo;
  onMove?: (point: PixelPoint, session: FakeSession) => Promise<void> | void;
  onDown?: (button: LiveFastButton, session: FakeSession) => Promise<void> | void;
  onUp?: (button: LiveFastButton, session: FakeSession) => Promise<void> | void;
  onWheel?: (dx: number, dy: number, session: FakeSession) => Promise<void> | void;
  onRelease?: (session: FakeSession) => Promise<void> | void;
}

class FakeSession implements FastInputSession {
  readonly ops: string[] = [];
  readonly hooks: Hooks;
  readonly size: WorkspaceSize;
  screens = 0;
  cancels = 0;
  closed = 0;
  releases = 0;
  hostCancelListener: ((reason: string) => void) | null = null;
  constructor(hooks: Hooks = {}, size: WorkspaceSize = { width: 1000, height: 600 }) {
    this.hooks = hooks;
    this.size = size;
  }
  async screen(): Promise<FastScreenInfo> {
    this.screens += 1;
    const custom = await this.hooks.screen?.(this);
    return custom ?? { ...this.size, scaleFactor: 1 };
  }
  async move(point: PixelPoint): Promise<void> {
    this.ops.push(`move:${Math.round(point.x)},${Math.round(point.y)}`);
    await this.hooks.onMove?.(point, this);
  }
  async buttonDown(button: LiveFastButton): Promise<void> {
    this.ops.push(`down:${button}`);
    await this.hooks.onDown?.(button, this);
  }
  async buttonUp(button: LiveFastButton): Promise<void> {
    this.ops.push(`up:${button}`);
    await this.hooks.onUp?.(button, this);
  }
  async wheel(dx: number, dy: number): Promise<void> {
    this.ops.push(`wheel:${dx},${dy}`);
    await this.hooks.onWheel?.(dx, dy, this);
  }
  async releaseAll(): Promise<void> {
    this.releases += 1;
    this.ops.push("release");
    await this.hooks.onRelease?.(this);
  }
  onHostCancel(listener: (reason: string) => void): void { this.hostCancelListener = listener; }
  /** Simulates the desktop host reporting a physical takeover (Esc / pointer hook) for this session. */
  triggerHostCancel(reason = "escape"): void { this.hostCancelListener?.(reason); }
  cancel(): void { this.cancels += 1; this.ops.push("cancel"); }
  close(): void { this.closed += 1; }
}

class FakeTransport implements FastInputTransport {
  readonly opened: string[] = [];
  readonly sessions: FakeSession[] = [];
  readonly hooks: Hooks;
  readonly size: WorkspaceSize;
  constructor(hooks: Hooks = {}, size: WorkspaceSize = { width: 1000, height: 600 }) {
    this.hooks = hooks;
    this.size = size;
  }
  open(callId: string): FakeSession {
    this.opened.push(callId);
    const session = new FakeSession(this.hooks, this.size);
    this.sessions.push(session);
    return session;
  }
}

function makeRequest(actions: LiveFastAction[]): LiveFastActionRequest {
  const parsed = parseLiveFastActionRequest(JSON.stringify({ actions }));
  if (!parsed.ok) throw new Error(`test action did not validate: ${parsed.error}`);
  return parsed.request;
}

function run(handler: LiveFastActionHandler, actions: LiveFastAction[], options: { allowed?: boolean; signal?: AbortSignal; callId?: string } = {}) {
  return handler({
    request: makeRequest(actions), callId: options.callId ?? "fast-test", allowed: options.allowed ?? true,
    ...(options.signal ? { signal: options.signal } : {}),
  });
}

const strokeActions = (): LiveFastAction[] => [{ type: "drawStroke", points: [{ x: 100, y: 100 }, { x: 200, y: 150 }, { x: 300, y: 100 }], durationMs: 80, frequencyHz: 120 }];

describe("drawStroke and dragPath execute down -> paced moves -> up in full", () => {
  it("drawStroke follows the smooth trajectory sample by sample with one down before the moves and one up after them", async () => {
    const transport = new FakeTransport();
    const handler = createLiveFastActionHandler({ transport });
    const outcome = await run(handler, strokeActions());
    const workspace = { width: 1000, height: 600 };
    const expected = buildTrajectory([{ x: 100, y: 100 }, { x: 200, y: 150 }, { x: 300, y: 100 }], { frequencyHz: 120, durationMs: 80, workspace }).samples
      .map((sample) => `move:${Math.round(sample.x)},${Math.round(sample.y)}`);
    expect(expected).toHaveLength(11); // round(0.08 * 120) = 10 intervals -> 11 samples
    const session = transport.sessions[0]!;
    expect(transport.opened).toEqual(["fast-test"]);
    expect(session.screens).toBe(1);
    expect(session.ops[0]).toBe(expected[0]); // reposition to the stroke start
    expect(session.ops[1]).toBe("down:left");
    expect(session.ops.slice(2, 2 + expected.length - 1)).toEqual(expected.slice(1));
    expect(session.ops[2 + expected.length - 1]).toBe("up:left");
    expect(session.ops.at(-1)).toBe("release");
    expect(session.ops).toHaveLength(expected.length + 3); // moves + down + up + final safety release
    expect(session.ops.filter((op) => op === "down:left")).toHaveLength(1);
    expect(session.ops.filter((op) => op === "up:left")).toHaveLength(1);
    expect(session.ops.indexOf("down:left")).toBeLessThan(session.ops.indexOf("up:left"));
    expect(session.releases).toBe(1);
    expect(session.closed).toBe(1);
    expect(session.cancels).toBe(0);
    expect(outcome).toMatchObject({ ok: true, code: "done", completedActions: 1, totalActions: 1, stepsSent: 11, uncertain: false, buttonsReleased: true });
    expect(outcome.text).toContain("已在本机完成 1 个动作");
    expect(outcome.text).toContain("绘制一笔 1 次");
    expect(outcome.elapsedMs).toBeGreaterThanOrEqual(60); // the 80 ms schedule really elapsed on timers
  });

  it("maps normalized coordinates onto the desktop, clamps them and lets dragPath choose the held button", async () => {
    const transport = new FakeTransport();
    const handler = createLiveFastActionHandler({ transport });
    const outcome = await run(handler, [{
      type: "dragPath", space: "normalized", button: "right", durationMs: 32, frequencyHz: 120,
      points: [{ x: 0.1, y: 0.2 }, { x: 0.9, y: 0.8 }],
    }]);
    expect(outcome).toMatchObject({ ok: true, code: "done", completedActions: 1 });
    const session = transport.sessions[0]!;
    expect(session.ops[0]).toBe("move:100,120"); // 0.1 * 999 -> 100, 0.2 * 599 -> 120
    expect(session.ops[1]).toBe("down:right");
    const upIndex = session.ops.indexOf("up:right");
    expect(upIndex).toBeGreaterThan(1);
    expect(session.ops[upIndex - 1]).toBe("move:899,479"); // 0.9 * 999 -> 899, 0.8 * 599 -> 479
    expect(session.ops.at(-1)).toBe("release");
    expect(session.ops).not.toContain("down:left");
    expect(outcome.stepsSent).toBe(5); // 4 intervals -> 5 samples (start reposition included)
  });

  it("draws a single dot as move -> down -> short hold -> up", async () => {
    const transport = new FakeTransport();
    const handler = createLiveFastActionHandler({ transport });
    const outcome = await run(handler, [{ type: "drawStroke", points: [{ x: 250.4, y: 333.6 }] }]);
    expect(outcome.ok).toBe(true);
    const session = transport.sessions[0]!;
    expect(session.ops).toEqual(["move:250,334", "down:left", "up:left", "release"]);
  });
});

describe("clicks, wheel and waits are ordered primitives without implicit retries", () => {
  it("executes click, doubleClick, rightClick, two scrolled directions and wait in the requested order", async () => {
    const transport = new FakeTransport();
    const handler = createLiveFastActionHandler({ transport });
    const outcome = await run(handler, [
      { type: "click" }, { type: "doubleClick" }, { type: "rightClick" },
      { type: "scroll", direction: "down", amount: 2 }, { type: "scroll", direction: "right", amount: 1 }, { type: "wait", ms: 5 },
    ]);
    const session = transport.sessions[0]!;
    expect(session.ops).toEqual([
      "down:left", "up:left", // click
      "down:left", "up:left", "down:left", "up:left", // double click
      "down:right", "up:right", // right click
      "wheel:0,-2", "wheel:1,0", // down 2 notches, right 1 notch
      "release",
    ]);
    expect(outcome).toMatchObject({ ok: true, code: "done", completedActions: 6, totalActions: 6, stepsSent: 0, uncertain: false });
    expect(session.ops.filter((op) => op.startsWith("down:")).length).toBe(session.ops.filter((op) => op.startsWith("up:")).length);
    expect(outcome.text).toContain("点击 1 次");
    expect(outcome.text).toContain("双击 1 次");
    expect(outcome.text).toContain("右键点击 1 次");
    expect(outcome.text).toContain("滚动 2 次");
  });

  it("glides from the known last position to coordinate clicks (normalized target included)", async () => {
    const transport = new FakeTransport();
    const handler = createLiveFastActionHandler({ transport });
    const outcome = await run(handler, [
      { type: "moveTo", x: 100, y: 100 },
      { type: "click", x: 200, y: 100, durationMs: 32, frequencyHz: 120 },
      { type: "rightClick", x: 0.5, y: 0.5, space: "normalized", durationMs: 32, frequencyHz: 120 },
    ]);
    expect(outcome).toMatchObject({ ok: true, code: "done", completedActions: 3, totalActions: 3 });
    expect(outcome.stepsSent).toBe(11); // 1 direct move + 5 glide samples + 5 glide samples
    expect(transport.sessions[0]!.ops).toEqual([
      "move:100,100",
      "move:100,100", "move:125,100", "move:150,100", "move:175,100", "move:200,100", "down:left", "up:left",
      "move:200,100", "move:275,150", "move:350,200", "move:425,250", "move:500,300", "down:right", "up:right",
      "release",
    ]);
  });
});

describe("coordinate clicks and scrolls move the pointer first even when its previous position is unknown", () => {
  it("a click with coordinates as the first action moves there before pressing, and a scroll with coordinates does the same", async () => {
    const clickTransport = new FakeTransport();
    const clickOutcome = await run(createLiveFastActionHandler({ transport: clickTransport }), [{ type: "click", x: 500, y: 300 }]);
    expect(clickOutcome).toMatchObject({ ok: true, code: "done", completedActions: 1, stepsSent: 1 });
    expect(clickTransport.sessions[0]!.ops).toEqual(["move:500,300", "down:left", "up:left", "release"]);

    const scrollTransport = new FakeTransport();
    const scrollOutcome = await run(createLiveFastActionHandler({ transport: scrollTransport }), [{ type: "scroll", direction: "up", amount: 2, x: 250, y: 150 }]);
    expect(scrollOutcome).toMatchObject({ ok: true, code: "done", completedActions: 1, stepsSent: 1 });
    expect(scrollTransport.sessions[0]!.ops).toEqual(["move:250,150", "wheel:0,2", "release"]);

    const dblTransport = new FakeTransport();
    const dblOutcome = await run(createLiveFastActionHandler({ transport: dblTransport }), [{ type: "doubleClick", x: 0.5, y: 0.5, space: "normalized" }]);
    expect(dblOutcome.ok).toBe(true);
    expect(dblTransport.sessions[0]!.ops).toEqual(["move:500,300", "down:left", "up:left", "down:left", "up:left", "release"]);
  });
});

describe("cancellation, timeout and failure are honest and always release buttons", () => {
  it("aborting mid-stroke (user takeover / Esc / interrupt) stops moves, tells the host to cancel, releases and does not replay", async () => {
    const controller = new AbortController();
    let moves = 0;
    const transport = new FakeTransport({ onMove: () => { moves += 1; if (moves === 4) controller.abort(); } });
    const handler = createLiveFastActionHandler({ transport });
    const outcome = await run(handler, [{ type: "drawStroke", points: [{ x: 50, y: 300 }, { x: 950, y: 300 }], durationMs: 400, frequencyHz: 100 }], { signal: controller.signal });
    const session = transport.sessions[0]!;
    expect(outcome.ok).toBe(false);
    expect(outcome.code).toBe("cancelled");
    expect(outcome.completedActions).toBe(0);
    expect(outcome.uncertain).toBe(true);
    expect(outcome.buttonsReleased).toBe(true);
    expect(outcome.text).toContain("已中止");
    expect(outcome.text).toContain("不会自动重试");
    expect(session.cancels).toBe(1);
    expect(session.releases).toBe(1);
    expect(session.closed).toBe(1);
    expect(session.ops.filter((op) => op === "down:left")).toHaveLength(1);
    expect(session.ops.filter((op) => op.startsWith("move:"))).toHaveLength(4);
    expect(session.ops.indexOf("cancel")).toBeGreaterThan(session.ops.indexOf("move:81,300"));
    expect(session.ops.slice(session.ops.indexOf("cancel") + 1)).toEqual(["release"]); // nothing is sent after cancel except lifting buttons
    expect(session.ops).not.toContain("up:left"); // the fake host's releaseAll is what lifts the held button
    expect(outcome.stepsSent).toBeLessThanOrEqual(4);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(session.ops.filter((op) => op.startsWith("move:"))).toHaveLength(4); // no late moves after the abort
  });

  it("a host-reported physical takeover (Esc) aborts a running stroke immediately with a cancelled outcome", async () => {
    const transport = new FakeTransport();
    const handler = createLiveFastActionHandler({ transport });
    const pending = run(handler, [{ type: "drawStroke", points: [{ x: 50, y: 300 }, { x: 950, y: 300 }], durationMs: 800, frequencyHz: 100 }]);
    const session = transport.sessions[0]!;
    // Wait until the button is held and at least three moves were confirmed: the gesture is mid-path.
    const started = Date.now();
    while (!(session.ops.includes("down:left") && session.ops.filter((op) => op.startsWith("move:")).length >= 3)) {
      if (Date.now() - started > 1_000) throw new Error("stroke did not reach mid-path");
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    const movesAtCancel = session.ops.filter((op) => op.startsWith("move:")).length;
    session.triggerHostCancel("escape");
    const outcome = await pending;
    expect(outcome.ok).toBe(false);
    expect(outcome.code).toBe("cancelled");
    expect(outcome.completedActions).toBe(0);
    expect(outcome.uncertain).toBe(true);
    expect(outcome.buttonsReleased).toBe(true);
    expect(outcome.text).toContain("用户按下 Esc 接管");
    expect(outcome.text).toContain("已松开");
    expect(outcome.text).toContain("不会自动重试");
    expect(session.cancels).toBe(1);
    expect(session.releases).toBe(1);
    expect(session.closed).toBe(1);
    expect(session.ops.indexOf("cancel")).toBeGreaterThanOrEqual(0);
    expect(session.ops.slice(session.ops.indexOf("cancel") + 1)).toEqual(["release"]); // nothing after cancel except lifting buttons
    expect(session.ops.filter((op) => op.startsWith("move:")).length).toBeLessThanOrEqual(movesAtCancel + 1);
    // Freed for the next gesture: a fresh call on a new session succeeds normally.
    const nextTransport = new FakeTransport();
    const next = await run(createLiveFastActionHandler({ transport: nextTransport }), [{ type: "click", x: 20, y: 30 }]);
    expect(next).toMatchObject({ ok: true, code: "done" });
    expect(nextTransport.sessions[0]!.hostCancelListener).toBeTypeOf("function");
  });

  it("a transport rejection with code cancelled (host cancelled just before the reply) is reported as cancelled, not failed", async () => {
    const transport = new FakeTransport({ onDown: () => { throw new FastInputError("cancelled", "用户已接管"); } });
    const handler = createLiveFastActionHandler({ transport });
    const outcome = await run(handler, [{ type: "drawStroke", points: [{ x: 20, y: 30 }, { x: 80, y: 30 }], durationMs: 80, frequencyHz: 100 }]);
    expect(outcome.ok).toBe(false);
    expect(outcome.code).toBe("cancelled");
    expect(outcome.text).toContain("已中止");
    expect(outcome.buttonsReleased).toBe(true);
    expect(outcome.uncertain).toBe(true);
    expect(outcome.text).toContain("已松开");
  });

  it("an already-aborted signal never opens the transport", async () => {
    const controller = new AbortController();
    controller.abort();
    const transport = new FakeTransport();
    const handler = createLiveFastActionHandler({ transport });
    const outcome = await run(handler, [{ type: "click" }], { signal: controller.signal });
    expect(outcome).toMatchObject({ ok: false, code: "cancelled", completedActions: 0, stepsSent: 0, uncertain: false });
    expect(transport.opened).toEqual([]);
  });

  it("a whole-call timeout aborts a long stroke with code timeout and releases the held button", async () => {
    const transport = new FakeTransport();
    const handler = createLiveFastActionHandler({ transport, maxTotalMs: 40 });
    const outcome = await run(handler, [{ type: "drawStroke", points: [{ x: 100, y: 300 }, { x: 900, y: 300 }], durationMs: 800, frequencyHz: 100 }]);
    const session = transport.sessions[0]!;
    expect(outcome.ok).toBe(false);
    expect(outcome.code).toBe("timeout");
    expect(outcome.uncertain).toBe(true);
    expect(outcome.buttonsReleased).toBe(true);
    expect(outcome.text).toContain("超时");
    expect(outcome.text).toContain("已松开");
    expect(outcome.completedActions).toBe(0);
    expect(session.cancels).toBe(1);
    expect(session.releases).toBe(1);
    expect(session.ops.at(-1)).toBe("release");
    expect(session.ops).toContain("down:left");
    expect(outcome.stepsSent).toBeLessThan(90);
  });

  it("a transport error mid-stroke reports the failed action, partial uncertainty and releases without retrying", async () => {
    let moves = 0;
    const transport = new FakeTransport({ onMove: () => { moves += 1; if (moves === 3) throw new FastInputError("helper_error", "simulated pointer failure"); } });
    const handler = createLiveFastActionHandler({ transport });
    const outcome = await run(handler, strokeActions());
    const session = transport.sessions[0]!;
    expect(outcome.ok).toBe(false);
    expect(outcome.code).toBe("failed");
    expect(outcome.completedActions).toBe(0);
    expect(outcome.uncertain).toBe(true);
    expect(outcome.buttonsReleased).toBe(true);
    expect(outcome.text).toContain("第 1 个动作“绘制一笔”");
    expect(outcome.text).toContain("simulated pointer failure");
    expect(outcome.text).toContain("不要直接重放同一动作");
    expect(session.ops.filter((op) => op === "down:left")).toHaveLength(1); // never pressed a second time
    expect(session.ops.filter((op) => op.startsWith("move:"))).toHaveLength(3); // no retry of the failed move
    expect(session.ops.filter((op) => op === "release")).toHaveLength(1);
    expect(session.ops.at(-1)).toBe("release");
    expect(session.closed).toBe(1);
    expect(session.releases).toBe(1);
  });

  it("reports a failed release after completion as failure with buttonsReleased:false, never as success", async () => {
    const transport = new FakeTransport({ onRelease: () => { throw new FastInputError("helper_error", "simulated release failure"); } });
    const handler = createLiveFastActionHandler({ transport });
    const outcome = await run(handler, [{ type: "click" }]);
    expect(outcome.ok).toBe(false);
    expect(outcome.code).toBe("failed");
    expect(outcome.buttonsReleased).toBe(false);
    expect(outcome.uncertain).toBe(true);
    expect(outcome.text).toContain("松开鼠标按键失败");
    expect(outcome.text).toContain("请立即检查鼠标状态");
    expect(outcome.text).not.toContain("已在本机完成");
  });
});

describe("call permission gate, approval policy and oversized plans are refused before any input", () => {
  it("refuses everything when allowCallActions is off for this call", async () => {
    const transport = new FakeTransport();
    const handler = createLiveFastActionHandler({ transport });
    const outcome = await run(handler, [{ type: "click" }], { allowed: false });
    expect(outcome).toMatchObject({ ok: false, code: "not_allowed", completedActions: 0, stepsSent: 0 });
    expect(outcome.text).toContain("没有开启");
    expect(transport.opened).toEqual([]);
  });

  it("refuses a mixed batch containing typeText or pressKey atomically and points to mengbot_operate", async () => {
    for (const blocked of [{ type: "typeText", text: "hunter2" }, { type: "pressKey", key: "Enter" }] as LiveFastAction[]) {
      const transport = new FakeTransport();
      const handler = createLiveFastActionHandler({ transport });
      const outcome = await run(handler, [{ type: "drawStroke", points: [{ x: 1, y: 1 }, { x: 50, y: 50 }] }, blocked]);
      expect(outcome.ok).toBe(false);
      expect(outcome.code).toBe("approval_required");
      expect(outcome.text).toContain("mengbot_operate");
      expect(outcome.text).not.toContain("hunter2");
      expect(transport.opened).toEqual([]);
    }
  });

  it("reports unavailable without a transport and suggests the normal bot path", async () => {
    const handler = createLiveFastActionHandler();
    const outcome = await run(handler, [{ type: "click" }]);
    expect(outcome).toMatchObject({ ok: false, code: "unavailable", completedActions: 0, stepsSent: 0 });
    expect(outcome.text).toContain("mengbot_operate");
    expect(outcome.text).toContain("没有执行任何动作");
  });

  it("refuses a plan whose estimated duration exceeds the budget without sending input", async () => {
    const transport = new FakeTransport();
    const handler = createLiveFastActionHandler({ transport });
    const outcome = await run(handler, [
      { type: "drawStroke", points: [{ x: 1, y: 1 }, { x: 50, y: 50 }], durationMs: 8000 },
      { type: "drawStroke", points: [{ x: 1, y: 1 }, { x: 50, y: 50 }], durationMs: 8000 },
    ]);
    expect(outcome.ok).toBe(false);
    expect(outcome.code).toBe("invalid");
    expect(outcome.text).toContain("超过上限");
    expect(outcome.text).toContain("没有执行任何动作");
    expect(transport.sessions[0]!.ops).toEqual(["release"]); // no move/down/up/wheel was ever sent
  });

  it("refuses a plan with more pointer steps than allowed before sending input", async () => {
    const transport = new FakeTransport();
    const handler = createLiveFastActionHandler({ transport, maxSteps: 5 });
    const outcome = await run(handler, [{ type: "drawStroke", points: [{ x: 100, y: 100 }, { x: 900, y: 100 }], durationMs: 240, frequencyHz: 120 }]);
    expect(outcome.ok).toBe(false);
    expect(outcome.code).toBe("invalid");
    expect(outcome.text).toContain("步数");
    expect(transport.sessions[0]!.ops).toEqual(["release"]);
  });

  it("reports a screen failure honestly without sending input", async () => {
    const transport = new FakeTransport({ screen: () => { throw new FastInputError("unavailable", "desktop host offline"); } });
    const handler = createLiveFastActionHandler({ transport });
    const outcome = await run(handler, [{ type: "click" }]);
    expect(outcome.ok).toBe(false);
    expect(outcome.code).toBe("unavailable");
    expect(outcome.stepsSent).toBe(0);
    expect(outcome.text).toContain("mengbot_operate");
    expect(transport.sessions[0]!.ops).toEqual(["release"]);
  });
});
