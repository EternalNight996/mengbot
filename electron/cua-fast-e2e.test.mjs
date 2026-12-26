// Cross-layer fast-lane smoke (Windows, no OS input): validated tool call -> server executor -> private parent-port
// transport -> Electron main router -> persistent PowerShell/C# pointer helper in MB_CUA_FAST_DRY_RUN=1.
// The real helper process is compiled and spoken to; SendInput is skipped by dry-run, so the desktop is untouched.
import { afterEach, describe, expect, it } from "vitest";
import { createCuaFastInput } from "./cua-fast-input.mjs";
import { createLiveFastTool } from "../server/live/live-fast-tool.ts";
import { createDesktopFastInputTransport } from "../server/live/live-fast-input.ts";

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check, label, timeoutMs = 8_000) {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error(`timed out waiting for ${label}`);
    await pause(4);
  }
}

class BridgePort {
  constructor() { this.listeners = new Set(); this.sent = []; this.replies = []; this.router = null; this.proc = null; }
  on(_event, listener) { this.listeners.add(listener); return this; }
  postMessage(message) {
    this.sent.push(message);
    if (this.router && this.proc) queueMicrotask(() => { this.router.receive(this.proc, message); });
  }
  deliver(message) {
    this.replies.push(message);
    for (const listener of [...this.listeners]) listener({ data: message });
  }
}

const previousDryRun = process.env.MB_CUA_FAST_DRY_RUN;
let router = null;
afterEach(() => {
  try { router?.dispose(); } catch { /* already disposed */ }
  router = null;
  if (previousDryRun === undefined) delete process.env.MB_CUA_FAST_DRY_RUN; else process.env.MB_CUA_FAST_DRY_RUN = previousDryRun;
});

describe.skipIf(process.platform !== "win32")("fast lane end-to-end with the real Windows pointer helper in dry-run", () => {
  it("draws a normalized curved stroke through every layer and returns ok:true", async () => {
    process.env.MB_CUA_FAST_DRY_RUN = "1";
    const port = new BridgePort();
    const proc = { postMessage: (message) => port.deliver(message) };
    router = createCuaFastInput({
      platform: "win32",
      screenInfo: () => ({ width: 1920, height: 1080, scaleFactor: 1 }),
      log: () => {},
    });
    port.router = router;
    port.proc = proc;
    const tool = createLiveFastTool({
      transport: createDesktopFastInputTransport({ port, requestTimeoutMs: 20_000 }),
      maxTotalMs: 30_000,
    });
    const raw = JSON.stringify({
      actions: [{
        type: "drawStroke", space: "normalized", durationMs: 72, frequencyHz: 120,
        points: [{ x: 0.2, y: 0.6 }, { x: 0.5, y: 0.3 }, { x: 0.8, y: 0.6 }],
      }],
    });
    const result = await tool.run({ callId: "fast-e2e", rawArguments: raw, allowed: true });
    expect(result.ok, result.text).toBe(true);
    expect(result.text).toContain("已在本机完成 1 个动作");
    expect(result.text).toContain("绘制一笔 1 次");
    expect(result.text).not.toContain("dry");
    // Wire evidence: screen query, then input primitives move -> down -> moves -> up -> release.
    expect(port.sent[0]).toMatchObject({ type: "mengbot:cua-fast-screen" });
    const ops = port.sent.filter((message) => message.type === "mengbot:cua-fast-input").map((message) => message.op);
    expect(ops.length).toBeGreaterThan(5);
    expect(ops[0]).toBe("move");
    expect(ops[1]).toBe("down");
    expect(ops.at(-2)).toBe("up");
    expect(ops.at(-1)).toBe("release");
    expect(ops.slice(2, -2).every((op) => op === "move")).toBe(true);
    const firstMove = port.sent.find((message) => message.op === "move");
    expect(firstMove).toMatchObject({ callId: expect.stringMatching(/^fast-/), x: Math.round(0.2 * 1919), y: Math.round(0.6 * 1079) });
    // Every request got exactly one reply; nothing was retried.
    const replies = port.replies.filter((message) => message.type === "mengbot:cua-fast-reply");
    const requests = port.sent.filter((message) => message.requestId !== undefined && message.type !== "mengbot:cua-fast-reply");
    expect(replies).toHaveLength(requests.length);
    expect(replies.every((reply) => reply.ok === true || reply.code === "cancelled")).toBe(true);
  }, 40_000);

  it("an Esc takeover mid-stroke cancels through the whole stack: helper stops, buttons lift, server receives cancelled and a takeover notice", async () => {
    process.env.MB_CUA_FAST_DRY_RUN = "1";
    const port = new BridgePort();
    const proc = { postMessage: (message) => port.deliver(message) };
    const shortcut = {
      handler: null,
      registerCalls: 0,
      unregisterCalls: 0,
      register(handler) { this.registerCalls += 1; this.handler = handler; return true; },
      unregister() { this.unregisterCalls += 1; this.handler = null; },
    };
    router = createCuaFastInput({
      platform: "win32",
      screenInfo: () => ({ width: 1920, height: 1080, scaleFactor: 1 }),
      escapeShortcut: shortcut,
      log: () => {},
    });
    port.router = router;
    port.proc = proc;
    const tool = createLiveFastTool({
      transport: createDesktopFastInputTransport({ port, requestTimeoutMs: 20_000 }),
      maxTotalMs: 30_000,
    });
    const raw = JSON.stringify({
      actions: [{
        type: "drawStroke", space: "normalized", durationMs: 3_000, frequencyHz: 100,
        points: [{ x: 0.05, y: 0.5 }, { x: 0.95, y: 0.5 }],
      }],
    });
    const pending = tool.run({ callId: "fast-e2e-esc", rawArguments: raw, allowed: true });
    const inputOps = () => port.sent.filter((message) => message.type === "mengbot:cua-fast-input");
    await until(() => inputOps().some((message) => message.op === "down") && inputOps().filter((message) => message.op === "move").length >= 3, "stroke holding the button mid-path");
    expect(shortcut.registerCalls).toBe(1);
    expect(typeof shortcut.handler).toBe("function");
    const movesBefore = inputOps().filter((message) => message.op === "move").length;
    shortcut.handler(); // physical Esc captured by Electron globalShortcut
    const result = await pending;
    expect(result.ok, result.text).toBe(false);
    expect(result.code).toBe("cancelled");
    expect(result.text).toContain("用户按下 Esc 接管");
    expect(result.text).toContain("已松开");
    expect(result.text).toContain("不会自动重试");
    // The server was told at once, the shared global capture was released and no further moves were streamed.
    expect(port.replies.find((message) => message.type === "mengbot:cua-fast-taken-over")).toMatchObject({
      callId: expect.stringMatching(/^fast-/), reason: "escape",
    });
    expect(shortcut.unregisterCalls).toBe(1);
    expect(shortcut.handler).toBeNull();
    await pause(80);
    const movesAfter = inputOps().filter((message) => message.op === "move").length;
    expect(movesAfter).toBeLessThanOrEqual(movesBefore + 1);
    expect(movesAfter).toBeLessThan(20); // the 300 expected samples of a 3 s / 100 Hz stroke never ran
    expect(inputOps().at(-1).op).toBe("release");
    // No input was retried and no request was left unanswered.
    expect(inputOps().filter((message) => message.op === "down")).toHaveLength(1);
    const replies = port.replies.filter((message) => message.type === "mengbot:cua-fast-reply");
    const requests = port.sent.filter((message) => message.requestId !== undefined);
    expect(replies).toHaveLength(requests.length);
  }, 40_000);
});
