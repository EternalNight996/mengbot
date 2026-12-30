import { describe, expect, it } from "vitest";
import {
  fastLanePolicy, LIVE_FAST_ACTION_TOOL_NAME, LIVE_FAST_MAX_ACTIONS, LIVE_FAST_MAX_PIXEL_COORD, LIVE_FAST_MAX_TEXT_CHARS,
  parseLiveFastActionRequest,
} from "./live-fast-actions.ts";

const parse = (value: unknown) => parseLiveFastActionRequest(JSON.stringify(value));
const okActions = (actions: unknown[]) => parse({ actions });

describe("live fast action DSL validation", () => {
  it("accepts one complete gesture batch across every action type with pixel and normalized coordinates", () => {
    const parsed = okActions([
      { type: "moveTo", x: 0.25, y: 0.5, space: "normalized", durationMs: 300, frequencyHz: 120 },
      { type: "click", x: 100, y: 200, space: "pixel" },
      { type: "doubleClick" },
      { type: "rightClick", x: 0.1, y: 0.2, space: "normalized" },
      { type: "dragPath", points: [{ x: 0.1, y: 0.1 }, { x: 0.2, y: 0.3 }, { x: 0.4, y: 0.2 }], space: "normalized", button: "left", speedPxPerSec: 800, maxStepPx: 6 },
      { type: "drawStroke", points: [{ x: 10, y: 10 }, { x: 50, y: 60 }, { x: 90, y: 10 }], durationMs: 700, frequencyHz: 90 },
      { type: "drawStroke", points: [{ x: 5, y: 5 }] },
      { type: "scroll", direction: "down", amount: 5, x: 0.5, y: 0.5, space: "normalized" },
      { type: "wait", ms: 40 },
      { type: "typeText", text: "hello" },
      { type: "pressKey", key: "Enter", modifiers: ["ctrl", "shift"] },
    ]);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.request.actions).toHaveLength(11);
    expect(parsed.request.actions[0]).toMatchObject({ type: "moveTo", x: 0.25, y: 0.5, space: "normalized" });
    expect(parsed.request.actions[7]).toMatchObject({ type: "scroll", direction: "down", amount: 5 });
  });

  it("accepts boundary coordinates and the maximum action count", () => {
    expect(okActions([{ type: "moveTo", x: 0, y: 0, space: "normalized" }, { type: "moveTo", x: 1, y: 1, space: "normalized" }]).ok).toBe(true);
    expect(okActions([{ type: "moveTo", x: 0, y: 0 }, { type: "moveTo", x: LIVE_FAST_MAX_PIXEL_COORD, y: LIVE_FAST_MAX_PIXEL_COORD }]).ok).toBe(true);
    const many = Array.from({ length: LIVE_FAST_MAX_ACTIONS }, (_, index) => ({ type: "wait", ms: 1, ...(index === 0 ? {} : {}) }));
    expect(okActions(many).ok).toBe(true);
    expect(parse({ actions: many[0] }).ok).toBe(false);
  });

  it("rejects out-of-range normalized/pixel coordinates and inverted click coordinates", () => {
    for (const action of [
      { type: "moveTo", x: 1.01, y: 0.5, space: "normalized" },
      { type: "moveTo", x: -0.01, y: 0.5, space: "normalized" },
      { type: "moveTo", x: -1, y: 5 },
      { type: "moveTo", x: LIVE_FAST_MAX_PIXEL_COORD + 1, y: 5 },
      { type: "click", x: 10 },
      { type: "click", y: 10 },
      { type: "drawStroke", points: [{ x: 0.5, y: 0.5 }, { x: 1.2, y: 0.5 }], space: "normalized" },
      { type: "dragPath", points: [{ x: 0, y: 0 }] },
      { type: "scroll", direction: "up", x: 10 },
    ]) {
      const result = okActions([action]);
      expect(result.ok, JSON.stringify(action)).toBe(false);
      if (!result.ok) expect(result.code).toBe("invalid_actions");
    }
  });

  it("rejects too many actions, too many points, overlong text and out-of-range pacing fields", () => {
    const tooMany = Array.from({ length: LIVE_FAST_MAX_ACTIONS + 1 }, () => ({ type: "wait", ms: 1 }));
    expect(okActions(tooMany).ok).toBe(false);
    const maxPoints = Array.from({ length: 257 }, (_, index) => ({ x: index, y: index }));
    expect(okActions([{ type: "drawStroke", points: maxPoints }]).ok).toBe(false);
    const fiveStrokes = Array.from({ length: 5 }, () => ({ type: "drawStroke", points: Array.from({ length: 256 }, (_, index) => ({ x: index, y: index })) }));
    expect(okActions(fiveStrokes).ok).toBe(false); // 1280 points > 1024 total
    for (const action of [
      { type: "typeText", text: "x".repeat(LIVE_FAST_MAX_TEXT_CHARS + 1) },
      { type: "wait", ms: 0 }, { type: "wait", ms: 5001 }, { type: "wait", ms: 10.5 },
      { type: "scroll", direction: "down", amount: 16 }, { type: "scroll", direction: "diagonal" },
      { type: "moveTo", x: 1, y: 1, frequencyHz: 59 }, { type: "moveTo", x: 1, y: 1, frequencyHz: 121 },
      { type: "moveTo", x: 1, y: 1, durationMs: 15 }, { type: "moveTo", x: 1, y: 1, durationMs: 8001 },
      { type: "moveTo", x: 1, y: 1, speedPxPerSec: 10 }, { type: "moveTo", x: 1, y: 1, speedPxPerSec: 6001 },
      { type: "moveTo", x: 1, y: 1, maxStepPx: 65 }, { type: "moveTo", x: 1, y: 1, maxStepPx: 0.1 },
      { type: "pressKey", key: "Enter; rm -rf /" }, { type: "pressKey", key: "Enter", modifiers: ["ctrl", "alt", "shift", "win"] },
    ]) {
      expect(okActions([action]).ok, JSON.stringify(action).slice(0, 80)).toBe(false);
    }
  });

  it("refuses injected or unknown fields instead of stripping them (shell/command/script/proto)", () => {
    const attacks = [
      { actions: [{ type: "moveTo", x: 1, y: 2 }], shell: "calc.exe" },
      { actions: [{ type: "moveTo", x: 1, y: 2, command: "powershell -enc AAA" }] },
      { actions: [{ type: "drawStroke", points: [{ x: 1, y: 2, script: "alert(1)" }] }] },
      { actions: [{ type: "moveTo", x: 1, y: 2, production: true }] },
      { actions: [{ type: "runScript", code: "1+1" }] },
      { actions: [{ type: "moveTo", x: "100", y: 200 }] },
      { actions: [{ type: "moveTo", x: Number.NaN, y: 1 }] },
      { actions: "moveTo" },
      { actions: [] },
    ];
    for (const value of attacks) {
      const result = parseLiveFastActionRequest(JSON.stringify(value));
      expect(result.ok, JSON.stringify(value)).toBe(false);
    }
    // JSON.parse makes __proto__ an own enumerable key; the strict schema refuses it and nothing is polluted.
    const protoAttack = parseLiveFastActionRequest('{"actions":[{"type":"moveTo","x":1,"y":2,"__proto__":{"polluted":true}}]}');
    expect(protoAttack.ok).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("never throws on empty, malformed, oversized or non-object arguments and reports a stable code", () => {
    expect(parseLiveFastActionRequest("")).toMatchObject({ ok: false, code: "empty" });
    expect(parseLiveFastActionRequest("   ")).toMatchObject({ ok: false, code: "empty" });
    expect(parseLiveFastActionRequest(undefined)).toMatchObject({ ok: false, code: "empty" });
    expect(parseLiveFastActionRequest("not json")).toMatchObject({ ok: false, code: "invalid_json" });
    expect(parseLiveFastActionRequest("[]")).toMatchObject({ ok: false, code: "invalid_actions" });
    expect(parseLiveFastActionRequest("null")).toMatchObject({ ok: false, code: "invalid_actions" });
    expect(parseLiveFastActionRequest("{".repeat(24_001))).toMatchObject({ ok: false, code: "too_large" });
    expect(parseLiveFastActionRequest('{"actions":[{"type":"typeText","text":"a\u0000b"}]}').ok).toBe(false);
  });
});

describe("fast lane approval policy", () => {
  it("allows pointer gestures and wait, but refuses typeText/pressKey atomically with an approval hint", () => {
    const pointer = okActions([
      { type: "moveTo", x: 0.5, y: 0.5, space: "normalized" },
      { type: "drawStroke", points: [{ x: 1, y: 1 }, { x: 50, y: 50 }, { x: 99, y: 1 }] },
      { type: "click", x: 10, y: 10 }, { type: "rightClick", x: 0.2, y: 0.3, space: "normalized" },
      { type: "dragPath", points: [{ x: 1, y: 1 }, { x: 2, y: 2 }] }, { type: "scroll", direction: "down" }, { type: "wait", ms: 10 },
    ]);
    expect(pointer.ok).toBe(true);
    if (!pointer.ok) return;
    expect(fastLanePolicy(pointer.request.actions)).toEqual({ ok: true, blockedTypes: [] });

    const mixed = okActions([{ type: "moveTo", x: 1, y: 1 }, { type: "typeText", text: "hunter2" }, { type: "pressKey", key: "Enter" }, { type: "typeText", text: "again" }]);
    expect(mixed.ok).toBe(true);
    if (!mixed.ok) return;
    const decision = fastLanePolicy(mixed.request.actions);
    expect(decision.ok).toBe(false);
    if (decision.ok) return;
    expect(decision.code).toBe("approval_required");
    expect(decision.blockedTypes).toEqual(["typeText", "pressKey"]);
    expect(decision.error).toContain("mengbot_operate");
    expect(decision.error).not.toContain("hunter2");
  });

  it("exposes the stable tool name used by the voice declaration", () => {
    expect(LIVE_FAST_ACTION_TOOL_NAME).toBe("mengbot_computer_action");
  });
});
