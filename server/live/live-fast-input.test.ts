// Server-side fast input transport tests with an in-memory parent port: correlation by requestId, every primitive's
// wire shape, host refusals, timeouts and cancellation. No Electron process and no OS input are involved.
import { describe, expect, it } from "vitest";
import { FastInputError } from "./live-fast-actions.ts";
import { createDesktopFastInputTransport, FAST_INPUT_MESSAGE_TYPES, type FastParentPort } from "./live-fast-input.ts";

type Listener = (event: { data?: unknown }) => void;
class FakeParentPort implements FastParentPort {
  readonly sent: Array<Record<string, unknown>> = [];
  readonly listeners = new Set<Listener>();
  postMessage(message: unknown): void { this.sent.push(message as Record<string, unknown>); }
  on(_event: "message", listener: Listener): unknown { this.listeners.add(listener); return this; }
  off(_event: "message", listener: Listener): unknown { this.listeners.delete(listener); return this; }
  deliver(message: unknown): void { for (const listener of this.listeners) listener({ data: message }); }
  last(): Record<string, unknown> { const item = this.sent.at(-1); if (!item) throw new Error("nothing was sent"); return item; }
  reply(requestId: unknown, payload: Record<string, unknown>): void {
    this.deliver({ type: FAST_INPUT_MESSAGE_TYPES.reply, requestId, ...payload });
  }
}

const isCode = (code: string, fragment?: string) => (error: unknown) => {
  expect(error).toBeInstanceOf(FastInputError);
  expect((error as FastInputError).code).toBe(code);
  if (fragment) expect((error as FastInputError).message).toContain(fragment);
  return true;
};

describe("desktop fast input transport over the private parent port", () => {
  it("is unavailable when there is no parent port (plain Node server) without throwing from the factory", () => {
    const transport = createDesktopFastInputTransport({});
    expect(() => transport.open("fast-1")).toThrowError(FastInputError);
    try { transport.open("fast-1"); } catch (error) { expect((error as FastInputError).code).toBe("unavailable"); }
  });

  it("correlates replies by requestId and sends each primitive with its exact wire shape", async () => {
    const port = new FakeParentPort();
    const transport = createDesktopFastInputTransport({ port, requestTimeoutMs: 500 });
    const session = transport.open("fast-call-1");

    const screenPromise = session.screen();
    const screenRequest = port.last();
    expect(screenRequest).toMatchObject({ type: "mengbot:cua-fast-screen" });
    expect(typeof screenRequest.requestId).toBe("string");
    // A reply for a foreign id or another type is ignored.
    port.reply("someone-else", { ok: true, result: { width: 1, height: 1 } });
    port.deliver({ type: "mengbot:cua-fast-reply-other", requestId: screenRequest.requestId, ok: true, result: {} });
    port.reply(screenRequest.requestId, { ok: true, result: { width: 1920, height: 1080, scaleFactor: 1.25 } });
    await expect(screenPromise).resolves.toEqual({ width: 1920, height: 1080, scaleFactor: 1.25 });

    const steps: Array<[() => Promise<void>, Record<string, unknown>]> = [
      [() => session.move({ x: 10.4, y: 20.6 }), { op: "move", x: 10, y: 21 }],
      [() => session.buttonDown("left"), { op: "down", button: "left" }],
      [() => session.buttonUp("left"), { op: "up", button: "left" }],
      [() => session.buttonDown("right"), { op: "down", button: "right" }],
      [() => session.buttonUp("right"), { op: "up", button: "right" }],
      [() => session.wheel(0, -3), { op: "wheel", dx: 0, dy: -3 }],
      [() => session.releaseAll(), { op: "release" }],
    ];
    const requestIds = new Set<string>();
    for (const [invoke, expected] of steps) {
      const promise = invoke();
      const request = port.last();
      expect(request).toMatchObject({ type: "mengbot:cua-fast-input", callId: "fast-call-1", ...expected });
      expect(typeof request.requestId).toBe("string");
      expect(requestIds.has(request.requestId as string)).toBe(false);
      requestIds.add(request.requestId as string);
      port.reply(request.requestId, { ok: true, result: {} });
      await expect(promise).resolves.toBeUndefined();
    }

    session.close();
    expect(port.last()).toEqual({ type: "mengbot:cua-fast-close", callId: "fast-call-1" });
    await expect(session.move({ x: 1, y: 1 })).rejects.toSatisfy(isCode("cancelled"));
    expect(port.sent.filter((item) => item.op === "move")).toHaveLength(1); // closed session sends nothing more
  });

  it("cancel is fire-and-forget on the same port and does not resolve or reject pending work by itself", async () => {
    const port = new FakeParentPort();
    const transport = createDesktopFastInputTransport({ port, requestTimeoutMs: 500 });
    const session = transport.open("fast-call-2");
    const pending = session.move({ x: 5, y: 6 });
    const requestId = port.last().requestId;
    session.cancel();
    expect(port.last()).toEqual({ type: "mengbot:cua-fast-cancel", callId: "fast-call-2" });
    port.reply(requestId, { ok: false, code: "cancelled", error: "cancelled while in flight" });
    await expect(pending).rejects.toSatisfy(isCode("cancelled", "in flight"));
  });

  it("maps host refusals to FastInputError codes and turns silence into a timeout without retrying", async () => {
    const port = new FakeParentPort();
    const transport = createDesktopFastInputTransport({ port, requestTimeoutMs: 80 });
    const session = transport.open("fast-call-3");
    const refused = session.buttonDown("left");
    port.reply(port.last().requestId, { ok: false, code: "rejected", error: "invalid mouse button" });
    await expect(refused).rejects.toSatisfy(isCode("rejected", "invalid mouse button"));

    const unknownCode = session.move({ x: 1, y: 2 });
    port.reply(port.last().requestId, { ok: false, code: "weird", error: "something odd" });
    await expect(unknownCode).rejects.toSatisfy(isCode("helper_error", "something odd"));

    const started = Date.now();
    const timedOut = session.wheel(0, 1);
    await expect(timedOut).rejects.toSatisfy(isCode("timeout", "wheel"));
    expect(Date.now() - started).toBeGreaterThanOrEqual(60);
    expect(port.sent.filter((item) => item.op === "wheel")).toHaveLength(1); // exactly one attempt, no replay

    // The transport still works after a timeout.
    const next = session.move({ x: 7, y: 8 });
    port.reply(port.last().requestId, { ok: true, result: {} });
    await expect(next).resolves.toBeUndefined();
  });

  it("rejects malformed screen results instead of inventing a size", async () => {
    const port = new FakeParentPort();
    const transport = createDesktopFastInputTransport({ port, requestTimeoutMs: 200 });
    const session = transport.open("fast-call-4");
    const pending = session.screen();
    port.reply(port.last().requestId, { ok: true, result: { width: "wide" } });
    await expect(pending).rejects.toSatisfy(isCode("screen_failed"));
  });

  it("a host takeover notice rejects only that call's in-flight request immediately and notifies its host-cancel listener", async () => {
    const port = new FakeParentPort();
    const transport = createDesktopFastInputTransport({ port, requestTimeoutMs: 500 });
    const taken = transport.open("fast-taken");
    const other = transport.open("fast-other");
    const reasons: string[] = [];
    const otherReasons: string[] = [];
    taken.onHostCancel?.((reason) => reasons.push(reason));
    other.onHostCancel?.((reason) => otherReasons.push(reason));
    const takenMove = taken.move({ x: 1, y: 2 });
    const takenId = port.last().requestId;
    const otherMove = other.move({ x: 3, y: 4 });
    const otherId = port.last().requestId;

    port.deliver({ type: "mengbot:cua-fast-taken-over", callId: "fast-taken", reason: "escape" });
    await expect(takenMove).rejects.toSatisfy(isCode("cancelled", "接管"));
    expect(reasons).toEqual(["escape"]);
    expect(otherReasons).toEqual([]); // other calls are unaffected
    // The host's late acknowledgement for the already-rejected request is ignored; the other call still completes.
    port.reply(takenId, { ok: true, result: {} });
    port.reply(otherId, { ok: true, result: {} });
    await expect(otherMove).resolves.toBeUndefined();

    // A takeover that arrives before the executor registered its listener is remembered and delivered once.
    const early = transport.open("fast-early");
    port.deliver({ type: "mengbot:cua-fast-taken-over", callId: "fast-early", reason: "escape" });
    const earlyReasons: string[] = [];
    early.onHostCancel?.((reason) => earlyReasons.push(reason));
    expect(earlyReasons).toEqual(["escape"]);
    // Unknown reason strings are normalised; only fixed, content-free reasons leave the host.
    const odd = transport.open("fast-odd");
    const oddReasons: string[] = [];
    odd.onHostCancel?.((reason) => oddReasons.push(reason));
    port.deliver({ type: "mengbot:cua-fast-taken-over", callId: "fast-odd", reason: "some free text that must not be trusted" });
    expect(oddReasons).toEqual(["takeover"]);
    // Closing removes the call's listener map entry; a later takeover for it is harmless.
    taken.close();
    port.deliver({ type: "mengbot:cua-fast-taken-over", callId: "fast-taken", reason: "escape" });
    expect(reasons).toEqual(["escape"]);
  });

  it("an unsolicited host reply/event never resolves the wrong call's pending request", async () => {
    const port = new FakeParentPort();
    const transport = createDesktopFastInputTransport({ port, requestTimeoutMs: 300 });
    const session = transport.open("fast-x");
    const pending = session.move({ x: 5, y: 6 });
    const requestId = port.last().requestId;
    // Wrong type with the right requestId and right type with another requestId must both be ignored.
    port.deliver({ type: "mengbot:cua-fast-taken-over-other", requestId, ok: true, result: {} });
    port.deliver({ type: "mengbot:cua-fast-reply", requestId: "wrong-id", ok: true, result: {} });
    let settled = false;
    void pending.then(() => { settled = true; }, () => { settled = true; });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(settled).toBe(false);
    port.reply(requestId, { ok: true, result: {} });
    await expect(pending).resolves.toBeUndefined();
  });

  it("also accepts the no-port structural shape used by the call-site wiring (undefined port)", () => {
    const transport = createDesktopFastInputTransport({ port: null });
    expect(() => transport.open("fast-1")).toThrowError(FastInputError);
  });
});
