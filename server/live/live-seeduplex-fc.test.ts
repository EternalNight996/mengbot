import { describe, expect, it } from "vitest";
import { MENGBOT_OPERATE_TOOL, MENGBOT_OPERATE_TOOL_NAME, bridgeToolResultContent, parseBridgeRequest, seeduplexBridgeTools } from "./live-bridge-tool.ts";
import { MENGBOT_COMPUTER_ACTION_TOOL } from "./live-fast-tool.ts";
import {
  SEEDUPLEX_INSTRUCTIONS_MAX, SEEDUPLEX_MAX_HISTORY_ITEMS, SEEDUPLEX_MAX_HISTORY_TURNS, readSeeduplexEvent, seeduplexHistoryFrame,
  seeduplexSessionCreate, seeduplexToolResultsFrame,
} from "./live-seeduplex.ts";

const frameOf = (raw: string | null): Record<string, unknown> => {
  expect(raw).not.toBeNull();
  return JSON.parse(raw!) as Record<string, unknown>;
};

describe("Seeduplex session.create with the action bridge tools", () => {
  it("omits tools entirely when the switch is off (old frame stays byte-identical in shape)", () => {
    const off = seeduplexSessionCreate({ voice: "zh_female_xiaohe_jupiter_bigtts", instructions: "hi" }, "evt-1");
    expect(off).not.toHaveProperty("tools");
    expect((off.session as Record<string, unknown>)).not.toHaveProperty("tools");
    expect(seeduplexSessionCreate({ voice: "zh_female_xiaohe_jupiter_bigtts", instructions: "hi", tools: seeduplexBridgeTools(false) }, "evt-1")).toEqual(off);
    expect(seeduplexBridgeTools(false)).toBeUndefined();
  });
  it("declares the standard JSON Schema function tools (delegation + pointer fast lane) when enabled", () => {
    const tools = seeduplexBridgeTools(true)!;
    expect(tools).toHaveLength(2);
    expect(tools[0]).toBe(MENGBOT_OPERATE_TOOL);
    expect(tools[1]).toBe(MENGBOT_COMPUTER_ACTION_TOOL);
    expect(MENGBOT_COMPUTER_ACTION_TOOL.name).toBe("mengbot_computer_action");
    expect(MENGBOT_COMPUTER_ACTION_TOOL.parameters.required).toEqual(["actions"]);
    const created = seeduplexSessionCreate({ voice: "zh_female_xiaohe_jupiter_bigtts", model: "1.2.6.1", instructions: "be helpful", tools }, "evt-2");
    const session = created.session as Record<string, unknown>;
    expect(session.tools).toEqual([{
      type: "function", name: MENGBOT_OPERATE_TOOL_NAME,
      description: expect.stringContaining("MengBot"),
      parameters: {
        type: "object",
        properties: { request: { type: "string", description: expect.any(String) } },
        required: ["request"],
        additionalProperties: false,
      },
    }, MENGBOT_COMPUTER_ACTION_TOOL]);
    expect(session.model).toBe("1.2.6.1");
    expect(session.audio).toBeDefined();
    // Session still carries only the documented keys.
    expect(Object.keys(session).sort()).toEqual(["audio", "instructions", "model", "tools"]);
    // Server-built only: malformed entries cannot ride along.
    const dirty = seeduplexSessionCreate({ tools: [{ type: "function", name: "ok_tool", description: "d", parameters: { type: "object" } }, { type: "function", name: "bad name!" }, { type: "web_search", name: "x" }, "nope", null] }, "evt-3");
    expect((dirty.session as Record<string, unknown>).tools).toEqual([{ type: "function", name: "ok_tool", description: "d", parameters: { type: "object" } }]);
  });
  it("keeps long instruction documents whole up to the raised Seeduplex bound instead of cutting at 8,000", () => {
    const instructions = "A".repeat(SEEDUPLEX_INSTRUCTIONS_MAX);
    const session = seeduplexSessionCreate({ instructions: instructions + "TAIL" }, "evt-4").session as Record<string, unknown>;
    expect((session.instructions as string).length).toBe(SEEDUPLEX_INSTRUCTIONS_MAX);
    expect(session.instructions).toBe(instructions);
    expect(SEEDUPLEX_INSTRUCTIONS_MAX).toBeGreaterThan(8_000);
  });
});

describe("Seeduplex initial history frame (conversation.item.create)", () => {
  const pairs = [
    { role: "user", text: "第一问" }, { role: "assistant", text: "第一答" },
    { role: "user", text: "第二问" }, { role: "assistant", text: "第二答" },
  ];
  it("sends paired user/assistant message items in order, oldest first, with no timestamps", () => {
    const frame = frameOf(seeduplexHistoryFrame(pairs, "evt-history"));
    expect(Object.keys(frame).sort()).toEqual(["event_id", "items", "type"]);
    expect(frame.type).toBe("conversation.item.create");
    expect(frame.event_id).toBe("evt-history");
    expect(frame.items).toEqual([
      { type: "message", role: "user", content: [{ type: "input_text", text: "第一问" }] },
      { type: "message", role: "assistant", content: [{ type: "input_text", text: "第一答" }] },
      { type: "message", role: "user", content: [{ type: "input_text", text: "第二问" }] },
      { type: "message", role: "assistant", content: [{ type: "input_text", text: "第二答" }] },
    ]);
    const raw = JSON.stringify(frame);
    expect(frame.items).toHaveLength(4);
    expect(raw).not.toMatch(/timestamp|created_at|"ts"|"at"/i);
    // Generated event ids look like the other frames'.
    expect(String(frameOf(seeduplexHistoryFrame(pairs)).event_id)).toMatch(/^evt_/);
  });
  it("never emits an odd or unpaired history: only complete leading (user, assistant) pairs are used", () => {
    expect(seeduplexHistoryFrame([])).toBeNull();
    expect(seeduplexHistoryFrame([{ role: "assistant", text: "只有开场白" }])).toBeNull();
    expect(seeduplexHistoryFrame([{ role: "user", text: "孤立的问题" }])).toBeNull();
    // Odd length: the trailing unpaired user line is dropped, first pair kept.
    const odd = frameOf(seeduplexHistoryFrame([...pairs, { role: "user", text: "还没回答" }]));
    expect((odd.items as unknown[]).length).toBe(4);
    // A broken pair stops the history there: nothing after a non-pairing item is sent out of order.
    const broken = frameOf(seeduplexHistoryFrame([...pairs, { role: "assistant", text: "重复的助手" }, { role: "user", text: "问" }, { role: "assistant", text: "答" }]));
    expect((broken.items as unknown[]).length).toBe(4);
    // Blank sides are not pairs either.
    expect(seeduplexHistoryFrame([{ role: "user", text: "   " }, { role: "assistant", text: "答" }])).toBeNull();
  });
  it("caps at 20 turns / 40 items and keeps the newest turns", () => {
    expect(SEEDUPLEX_MAX_HISTORY_TURNS).toBe(20);
    expect(SEEDUPLEX_MAX_HISTORY_ITEMS).toBe(40);
    const many: Array<{ role: string; text: string }> = [];
    for (let i = 1; i <= 25; i += 1) many.push({ role: "user", text: `问${i}` }, { role: "assistant", text: `答${i}` });
    const items = frameOf(seeduplexHistoryFrame(many)).items as Array<{ role: string; content: Array<{ text: string }> }>;
    expect(items).toHaveLength(40);
    expect(items[0]).toEqual({ type: "message", role: "user", content: [{ type: "input_text", text: "问6" }] });
    expect(items[1]!.content[0]!.text).toBe("答6");
    expect(items.at(-2)!.content[0]!.text).toBe("问25");
    expect(items.at(-1)!.role).toBe("assistant");
    const roles = items.map((item) => item.role);
    expect(roles).toEqual(roles.map((_, index) => (index % 2 === 0 ? "user" : "assistant")));
  });
  it("bounds each item's text and strips NULs", () => {
    const items = frameOf(seeduplexHistoryFrame([{ role: "user", text: "a".repeat(5_000) }, { role: "assistant", text: "答\u0000案" }])).items as Array<{ content: Array<{ text: string }> }>;
    expect(items[0]!.content[0]!.text).toHaveLength(1_500);
    expect(items[1]!.content[0]!.text).toBe("答案");
  });
});

describe("Seeduplex tool results frame (role: tool)", () => {
  it("puts every result of one response into ONE conversation.item.create, each keyed by its vendor call_id", () => {
    const frame = frameOf(seeduplexToolResultsFrame([
      { callId: "call_a", content: '{"ok":true,"result":"已发送"}' },
      { callId: "call_b", content: '{"ok":false,"error":"执行超时"}' },
    ], "evt-tools"));
    expect(frame).toEqual({
      type: "conversation.item.create",
      event_id: "evt-tools",
      items: [
        { call_id: "call_a", role: "tool", content: [{ type: "input_text", text: '{"ok":true,"result":"已发送"}' }] },
        { call_id: "call_b", role: "tool", content: [{ type: "input_text", text: '{"ok":false,"error":"执行超时"}' }] },
      ],
    });
    expect(seeduplexToolResultsFrame([])).toBeNull();
    expect(seeduplexToolResultsFrame([{ callId: "  ", content: "x" }, { callId: "c", content: "   " }])).toBeNull();
  });
  it("bounds result text and cleans call ids", () => {
    const frame = frameOf(seeduplexToolResultsFrame([{ callId: " call\u00001 ", content: "r".repeat(20_000) }]));
    const item = (frame.items as Array<{ call_id: string; role: string; content: Array<{ type: string; text: string }> }>)[0]!;
    expect(item.call_id).toBe("call1");
    expect(item.role).toBe("tool");
    expect(item.content[0]!.type).toBe("input_text");
    expect(item.content[0]!.text).toHaveLength(8_000);
  });
});

describe("response.function_call_arguments.done parsing", () => {
  it("maps one or several parallel calls to a tool-call event with call_id, name and arguments", () => {
    const raw = JSON.stringify({
      type: "response.function_call_arguments.done", response_id: "resp_1",
      items: [
        { call_id: "call_1", name: "mengbot_operate", arguments: '{"request":"帮我发消息给张三"}' },
        { call_id: "call_2", name: "mengbot_operate", arguments: '{"request":"查一下明天的天气"}' },
      ],
    });
    expect(readSeeduplexEvent(raw)).toEqual({
      kind: "tool-call", responseId: "resp_1",
      calls: [
        { callId: "call_1", name: "mengbot_operate", arguments: '{"request":"帮我发消息给张三"}' },
        { callId: "call_2", name: "mengbot_operate", arguments: '{"request":"查一下明天的天气"}' },
      ],
    });
  });
  it("accepts a single top-level call shape and numeric call ids as strings", () => {
    expect(readSeeduplexEvent(JSON.stringify({ type: "response.function_call_arguments.done", call_id: 77, name: "mengbot_operate", arguments: "{}" })))
      .toEqual({ kind: "tool-call", calls: [{ callId: "77", name: "mengbot_operate", arguments: "{}" }] });
    expect(readSeeduplexEvent(JSON.stringify({ type: "response.function_call_arguments.done", item: { call_id: "c", name: "mengbot_operate", arguments: "" } })))
      .toEqual({ kind: "tool-call", calls: [{ callId: "c", name: "mengbot_operate", arguments: "" }] });
  });
  it("drops malformed items, duplicate call ids and oversized arguments without trusting payloads", () => {
    const event = readSeeduplexEvent(JSON.stringify({
      type: "response.function_call_arguments.done",
      items: [
        null, "x", {},
        { call_id: "", name: "mengbot_operate", arguments: "{}" },
        { call_id: "no_name", arguments: "{}" },
        { call_id: "ok", name: " mengbot_operate ", arguments: '{"request":"x"}' },
        { call_id: "ok", name: "mengbot_operate", arguments: '{"request":"重放"}' },
        { call_id: "big", name: "mengbot_operate", arguments: "a".repeat(40_000) },
        { call_id: "not_string", name: "mengbot_operate", arguments: { request: "x" } },
      ],
    }));
    expect(event).toEqual({ kind: "tool-call", calls: [
      { callId: "ok", name: "mengbot_operate", arguments: '{"request":"x"}' },
      { callId: "not_string", name: "mengbot_operate", arguments: "" },
    ] });
    expect(readSeeduplexEvent(JSON.stringify({ type: "response.function_call_arguments.done", items: [] }))).toEqual({ kind: "ignored", type: "response.function_call_arguments.done" });
    expect(readSeeduplexEvent(JSON.stringify({ type: "response.function_call_arguments.done", items: "nope" }))).toMatchObject({ kind: "ignored" });
    expect(readSeeduplexEvent(JSON.stringify({ type: "response.function_call_arguments.delta", delta: "{\"req" }))).toEqual({ kind: "ignored", type: "response.function_call_arguments.delta" });
  });
});

describe("bridge tool definition and argument parsing", () => {
  it("is a single function named mengbot_operate taking one required string request", () => {
    expect(MENGBOT_OPERATE_TOOL_NAME).toBe("mengbot_operate");
    expect(MENGBOT_OPERATE_TOOL.type).toBe("function");
    expect(MENGBOT_OPERATE_TOOL.parameters.required).toEqual(["request"]);
    expect(MENGBOT_OPERATE_TOOL.parameters.additionalProperties).toBe(false);
    expect(MENGBOT_OPERATE_TOOL.description).toContain("必须调用本工具");
    expect(MENGBOT_OPERATE_TOOL.description).toContain("ok:false");
  });
  it("reads the request from JSON arguments, trimming, stripping NULs and bounding length", () => {
    expect(parseBridgeRequest('{"request":"  帮我给张三发微信，说会议改到三点  "}')).toEqual({ ok: true, request: "帮我给张三发微信，说会议改到三点" });
    const long = parseBridgeRequest(JSON.stringify({ request: "长".repeat(6_000) }));
    expect(long.ok).toBe(true);
    if (long.ok) expect(long.request).toHaveLength(4_000);
    for (const bad of ["", "   ", "not json", "[]", '"just a string"', "{}", '{"request":123}', '{"request":"   "}', '{"request":"' + "x".repeat(40_000) + '"}']) {
      const parsed = parseBridgeRequest(bad);
      expect(parsed.ok, bad.slice(0, 30)).toBe(false);
      if (!parsed.ok) expect(parsed.error.length).toBeGreaterThan(0);
    }
  });
  it("formats ok/error result content as bounded JSON strings for the model", () => {
    expect(JSON.parse(bridgeToolResultContent({ ok: true, text: "已发给张三" }))).toEqual({ ok: true, result: "已发给张三" });
    expect(JSON.parse(bridgeToolResultContent({ ok: false, text: "执行超时" }))).toEqual({ ok: false, error: "执行超时" });
    expect(JSON.parse(bridgeToolResultContent({ ok: false, text: "  " }))).toEqual({ ok: false, error: "机器人没有返回结果。" });
    const big = JSON.parse(bridgeToolResultContent({ ok: true, text: "r".repeat(9_000) })) as { ok: boolean; result: string };
    expect(big.result.length).toBeLessThanOrEqual(4_000);
    expect(big.result.endsWith("…")).toBe(true);
  });
});
