// Fast tool definition + handler tests: raw vendor arguments -> zod -> executor, with a fake handler or fake transport.
import { describe, expect, it } from "vitest";
import { createLiveFastTool, MENGBOT_COMPUTER_ACTION_TOOL } from "./live-fast-tool.ts";
import type { FastInputSession, FastInputTransport, LiveFastActionContext } from "./live-fast-actions.ts";

describe("mengbot_computer_action tool declaration", () => {
  it("is a standard function tool with a strict, self-describing actions schema", () => {
    expect(MENGBOT_COMPUTER_ACTION_TOOL.type).toBe("function");
    expect(MENGBOT_COMPUTER_ACTION_TOOL.name).toBe("mengbot_computer_action");
    const parameters = MENGBOT_COMPUTER_ACTION_TOOL.parameters;
    expect(parameters.type).toBe("object");
    expect(parameters.required).toEqual(["actions"]);
    expect(parameters.additionalProperties).toBe(false);
    const actions = parameters.properties.actions;
    expect(actions.type).toBe("array");
    expect(actions.minItems).toBe(1);
    expect(actions.maxItems).toBe(24);
    expect(actions.items.required).toEqual(["type"]);
    expect(actions.items.additionalProperties).toBe(false);
    expect(actions.items.properties.type.enum).toEqual([
      "moveTo", "click", "doubleClick", "rightClick", "dragPath", "drawStroke", "scroll", "typeText", "pressKey", "wait",
    ]);
    expect(actions.items.properties.space.enum).toEqual(["pixel", "normalized"]);
    expect(actions.items.properties.direction.enum).toEqual(["up", "down", "left", "right"]);
    expect(actions.items.properties.button.enum).toEqual(["left", "right", "middle"]);
    expect(actions.items.properties.points.items.required).toEqual(["x", "y"]);
    expect(MENGBOT_COMPUTER_ACTION_TOOL.description).toContain("drawStroke");
    expect(MENGBOT_COMPUTER_ACTION_TOOL.description).toContain("mengbot_operate");
    expect(MENGBOT_COMPUTER_ACTION_TOOL.description).toContain("normalized");
    // The schema must survive the JSON round trip Seeduplex session.create performs.
    expect(JSON.parse(JSON.stringify(MENGBOT_COMPUTER_ACTION_TOOL))).toEqual(MENGBOT_COMPUTER_ACTION_TOOL);
  });
});

describe("fast tool handler", () => {
  it("refuses malformed raw arguments without invoking the executor", async () => {
    const seen: LiveFastActionContext[] = [];
    const tool = createLiveFastTool({ handler: async (context) => { seen.push(context); return { ok: true, code: "done", text: "done", completedActions: 1, totalActions: 1, stepsSent: 0, elapsedMs: 0, uncertain: false, buttonsReleased: true }; } });
    for (const raw of ["", "not json", "{}", JSON.stringify({ actions: [] }), JSON.stringify({ actions: [{ type: "moveTo", x: 1, y: 2, shell: "calc" }] }), JSON.stringify({ actions: [{ type: "moveTo", x: 2, y: 2, space: "normalized" }] })]) {
      const result = await tool.run({ callId: "call_bad", rawArguments: raw, allowed: true });
      expect(result.callId).toBe("call_bad");
      expect(result.ok).toBe(false);
      expect(result.text).toContain("参数无效");
      expect(result.text).toContain("没有执行任何动作");
    }
    expect(seen).toEqual([]);
  });

  it("passes the parsed request, callId, permission flag and abort signal to the executor and returns its verdict", async () => {
    const seen: LiveFastActionContext[] = [];
    const controller = new AbortController();
    const tool = createLiveFastTool({
      handler: async (context) => {
        seen.push(context);
        return { ok: false, code: "cancelled", text: "动作已中止：已完成 0/1 个动作。", completedActions: 0, totalActions: context.request.actions.length, stepsSent: 1, elapsedMs: 5, uncertain: true, buttonsReleased: true };
      },
    });
    const raw = JSON.stringify({ actions: [{ type: "drawStroke", space: "normalized", points: [{ x: 0.1, y: 0.2 }, { x: 0.8, y: 0.6 }], durationMs: 300 }] });
    const result = await tool.run({ callId: "call_ok", rawArguments: raw, allowed: true, signal: controller.signal });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ callId: "call_ok", allowed: true, signal: controller.signal });
    expect(seen[0]!.request.actions[0]).toMatchObject({ type: "drawStroke", space: "normalized", durationMs: 300 });
    expect(result).toEqual({ callId: "call_ok", ok: false, code: "cancelled", text: "动作已中止：已完成 0/1 个动作。" });
  });

  it("runs end-to-end through the real executor and a fake transport, with the permission gate intact", async () => {
    const ops: string[] = [];
    const session: FastInputSession = {
      async screen() { return { width: 1000, height: 600 }; },
      async move(point) { ops.push(`move:${point.x},${point.y}`); },
      async buttonDown(button) { ops.push(`down:${button}`); },
      async buttonUp(button) { ops.push(`up:${button}`); },
      async wheel(dx, dy) { ops.push(`wheel:${dx},${dy}`); },
      async releaseAll() { ops.push("release"); },
      cancel() { ops.push("cancel"); },
      close() {},
    };
    const transport: FastInputTransport = { open: () => session };
    const tool = createLiveFastTool({ transport });
    const raw = JSON.stringify({ actions: [{ type: "drawStroke", space: "normalized", points: [{ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 }], durationMs: 32, frequencyHz: 120 }] });
    const allowed = await tool.run({ callId: "c1", rawArguments: raw, allowed: true });
    expect(allowed.ok).toBe(true);
    expect(allowed.callId).toBe("c1");
    expect(allowed.text).toContain("已在本机完成 1 个动作");
    expect(ops[0]).toBe("move:100,300");
    expect(ops[1]).toBe("down:left");
    expect(ops.slice(2, 6)).toEqual(["move:300,300", "move:500,300", "move:699,300", "move:899,300"]);
    expect(ops.slice(6)).toEqual(["up:left", "release"]);

    ops.length = 0;
    const denied = await tool.run({ callId: "c2", rawArguments: raw, allowed: false });
    expect(denied.ok).toBe(false);
    expect(denied.text).toContain("没有开启");
    expect(ops).toEqual([]);

    const dangerous = await tool.run({ callId: "c3", rawArguments: JSON.stringify({ actions: [{ type: "click" }, { type: "typeText", text: "secret-password" }] }), allowed: true });
    expect(dangerous.ok).toBe(false);
    expect(dangerous.text).toContain("mengbot_operate");
    expect(dangerous.text).not.toContain("secret-password");
    expect(ops).toEqual([]);
  });
});
