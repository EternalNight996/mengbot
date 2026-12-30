import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { MENGBOT_OPERATE_TOOL, seeduplexBridgeTools } from "./live-bridge-tool.ts";
import { MENGBOT_COMPUTER_ACTION_TOOL } from "./live-fast-tool.ts";
import { SEEDUPLEX_INSTRUCTIONS_MAX, readSeeduplexEvent } from "./live-seeduplex.ts";
import { openDomesticSession, type DomesticEvent, type DomesticSessionConfig, type DomesticSocket } from "./live-domestic.ts";

const VOICE = "zh_female_xiaohe_jupiter_bigtts";

/** In-memory vendor socket, same shape the existing Seeduplex transport tests use. No network, no credential. */
class FakeSocket extends EventEmitter {
  readyState = 0;
  readonly sent: string[] = [];
  send(data: string | Buffer): void { this.sent.push(String(data)); }
  close(): void { this.readyState = 3; }
  open(): void { this.readyState = 1; this.emit("open"); }
  down(event: unknown): void { this.emit("message", JSON.stringify(event), false); }
  frames(): Array<Record<string, unknown>> { return this.sent.map((item) => JSON.parse(item) as Record<string, unknown>); }
}
const flush = async (): Promise<void> => { await Promise.resolve(); await Promise.resolve(); };

const HISTORY = [
  { role: "user" as const, text: "我叫小林，是医生。" }, { role: "assistant" as const, text: "你好小林，记住了。" },
  { role: "user" as const, text: "明天几点开会？" }, { role: "assistant" as const, text: "明天上午十点。" },
];
const BASE: DomesticSessionConfig = {
  provider: "volcengine", key: "fake-transport-test-key", voice: VOICE,
  instructions: "You are 小光. Speak briefly.", greeting: "你好，我是小光。",
  history: HISTORY,
};

function begin(overrides: Partial<DomesticSessionConfig> = {}) {
  const events: DomesticEvent[] = [];
  const logs: string[] = [];
  const handshakes: Array<{ url: string; headers: Record<string, string> }> = [];
  let socket: FakeSocket | undefined;
  const config = { ...BASE, ...overrides };
  const sessionPromise = openDomesticSession(config, (event) => events.push(event), {
    connect: (url, headers) => { handshakes.push({ url, headers: { ...headers } }); socket = new FakeSocket(); return socket as unknown as DomesticSocket; },
    log: (line) => logs.push(line),
  });
  if (!socket) throw new Error("the native transport did not request a socket");
  return { socket, events, logs, handshakes, config, sessionPromise };
}

async function opened(overrides: Partial<DomesticSessionConfig> = {}) {
  const rig = begin(overrides);
  rig.socket.open();
  await flush();
  rig.socket.down({ type: "session.created", session: { id: "s-test" } });
  const session = await rig.sessionPromise;
  return { ...rig, session };
}

describe("Seeduplex call start: tools, history injection order and tool results over the real state machine", () => {
  it("declares tools in session.create only when the server enabled them, and never cuts long instructions at 8,000", async () => {
    const tools = seeduplexBridgeTools(true);
    const instructions = "R".repeat(9_500);
    const rig = begin({ tools, allowCallActions: true, instructions });
    rig.socket.open();
    await flush();
    const create = rig.socket.frames()[0]!;
    expect(create.type).toBe("session.create");
    const sessionFrame = create.session as Record<string, unknown>;
    expect(sessionFrame.tools).toEqual([MENGBOT_OPERATE_TOOL, MENGBOT_COMPUTER_ACTION_TOOL]);
    expect(sessionFrame.instructions).toBe(instructions);
    expect(instructions.length).toBeGreaterThan(8_000);
    expect(instructions.length).toBeLessThanOrEqual(SEEDUPLEX_INSTRUCTIONS_MAX);
    rig.socket.down({ type: "session.created", session: { id: "s-test" } });
    await rig.sessionPromise;

    const without = begin({ allowCallActions: false });
    without.socket.open();
    await flush();
    expect(without.socket.frames()[0]!.session as Record<string, unknown>).not.toHaveProperty("tools");
    expect(JSON.stringify(without.socket.frames()[0])).not.toContain("mengbot_operate");
  });

  it("sends nothing but session.create until session.created, then paired history, then the greeting", async () => {
    const rig = begin();
    rig.socket.open();
    await flush();
    // session.create only: the model is not ready yet, so no history or greeting may be sent early.
    expect(rig.socket.frames().map((frame) => frame.type)).toEqual(["session.create"]);
    rig.socket.down({ type: "session.created", session: { id: "s-test" } });
    const session = await rig.sessionPromise;
    expect(session.provider.protocol).toBe("seeduplex");
    const frames = rig.socket.frames();
    expect(frames.map((frame) => frame.type)).toEqual(["session.create", "conversation.item.create", "speech_text_buffer.commit"]);
    const history = frames[1]!;
    expect(Object.keys(history).sort()).toEqual(["event_id", "items", "type"]);
    expect(String(history.event_id)).toMatch(/^evt_/);
    expect(history.items).toEqual([
      { type: "message", role: "user", content: [{ type: "input_text", text: "我叫小林，是医生。" }] },
      { type: "message", role: "assistant", content: [{ type: "input_text", text: "你好小林，记住了。" }] },
      { type: "message", role: "user", content: [{ type: "input_text", text: "明天几点开会？" }] },
      { type: "message", role: "assistant", content: [{ type: "input_text", text: "明天上午十点。" }] },
    ]);
    expect(JSON.stringify(history)).not.toMatch(/timestamp|"ts"|"at"/i);
    // Greeting comes after the history frame and is still its own commit frame.
    expect(frames[2]).toMatchObject({ type: "speech_text_buffer.commit", text: "你好，我是小光。" });
    expect(frames[2]).toHaveProperty("speech_id");
    expect(rig.events).toEqual([{ kind: "ready", session: "s-test" }]);
    // Diagnostics carry counts only, never the chat text.
    expect(rig.logs.some((line) => line.includes("history injected count=4"))).toBe(true);
    expect(rig.logs.join("\n")).not.toContain("小林");
    // A duplicate session.created is bookkeeping: history and greeting are not sent again.
    rig.socket.down({ type: "session.created", session: { id: "s-test" } });
    await flush();
    expect(rig.socket.sent).toHaveLength(3);
    expect(rig.events).toHaveLength(1);
  });

  it("sends no history frame when there is nothing (or nothing paired) to inject, and still greets", async () => {
    const histories: Array<Array<{ role: "user" | "assistant"; text: string }>> = [[], [{ role: "assistant", text: "只有一句" }], [{ role: "user", text: "未回答" }]];
    for (const history of histories) {
      const rig = begin({ history });
      rig.socket.open();
      await flush();
      rig.socket.down({ type: "session.created", session: { id: "s-test" } });
      await rig.sessionPromise;
      expect(rig.socket.frames().map((frame) => frame.type), JSON.stringify(history)).toEqual(["session.create", "speech_text_buffer.commit"]);
      expect(rig.logs.some((line) => line.includes("history injected"))).toBe(false);
    }
  });

  it("forwards response.function_call_arguments.done as a tool-call event after ready only", async () => {
    const rig = begin({ tools: seeduplexBridgeTools(true), allowCallActions: true });
    rig.socket.open();
    await flush();
    // Before session.created nothing is dispatched as a tool call (readiness gate).
    rig.socket.down({ type: "response.function_call_arguments.done", items: [{ call_id: "early", name: "mengbot_operate", arguments: "{}" }] });
    await flush();
    expect(rig.events).toEqual([]);
    rig.socket.down({ type: "session.created", session: { id: "s-test" } });
    const session = await rig.sessionPromise;
    rig.socket.down({ type: "response.function_call_arguments.done", response_id: "resp_9", items: [
      { call_id: "call_1", name: "mengbot_operate", arguments: '{"request":"帮我给张三发消息"}' },
      { call_id: "call_2", name: "mengbot_operate", arguments: '{"request":"查天气"}' },
    ] });
    await flush();
    expect(rig.events.filter((event) => event.kind === "tool-call")).toEqual([{ kind: "tool-call", responseId: "resp_9", calls: [
      { callId: "call_1", name: "mengbot_operate", arguments: '{"request":"帮我给张三发消息"}' },
      { callId: "call_2", name: "mengbot_operate", arguments: '{"request":"查天气"}' },
    ] }]);
    expect(readSeeduplexEvent(JSON.stringify({ type: "response.function_call_arguments.delta", delta: "{" }))?.kind).toBe("ignored");
    expect(session.provider.protocol).toBe("seeduplex");
  });

  it("submitToolResults sends ONE aggregated role:tool frame keyed by call_id, and sends nothing once the session is closing", async () => {
    const { socket, session } = await opened({ tools: seeduplexBridgeTools(true), allowCallActions: true });
    const before = socket.sent.length;
    session.submitToolResults?.([
      { callId: "call_1", ok: true, text: "已发给张三：会议改到三点。" },
      { callId: "call_2", ok: false, text: "执行超时，没有完成。" },
    ]);
    expect(socket.sent.length).toBe(before + 1);
    const frame = socket.frames().at(-1)!;
    expect(frame.type).toBe("conversation.item.create");
    expect(String(frame.event_id)).toMatch(/^evt_/);
    expect(frame.items).toEqual([
      { call_id: "call_1", role: "tool", content: [{ type: "input_text", text: JSON.stringify({ ok: true, result: "已发给张三：会议改到三点。" }) }] },
      { call_id: "call_2", role: "tool", content: [{ type: "input_text", text: JSON.stringify({ ok: false, error: "执行超时，没有完成。" }) }] },
    ]);
    // Nothing to report: no empty frame.
    session.submitToolResults?.([]);
    expect(socket.sent.length).toBe(before + 1);
    // MOSS / openai-ws sessions do not implement this at all (kept out of their objects).
    session.close("done");
    session.submitToolResults?.([{ callId: "late", ok: true, text: "迟到的结果" }]);
    expect(socket.frames().some((item) => JSON.stringify(item).includes('"late"'))).toBe(false);
  });

  it("uses the same state machine through a MengBot gateway Seeduplex relay: gateway auth, wire model, tools and history", async () => {
    const relay = "wss://gw.example/api/v1/realtime/volc-duplex";
    const gateway = { protocol: "seeduplex" as const, endpoint: relay, wireModel: "1.2.6.1", name: "MengBot 聚合 · Seeduplex" };
    const rig = begin({ provider: "mengbot", key: "gw-token-not-real", endpoint: relay, model: "doubao-seed-duplex-1.2.6.1", gateway, tools: seeduplexBridgeTools(true), allowCallActions: true });
    expect(rig.handshakes).toEqual([{ url: relay, headers: { authorization: "Bearer gw-token-not-real" } }]);
    rig.socket.open();
    await flush();
    const create = rig.socket.frames()[0]!;
    expect((create.session as Record<string, unknown>).model).toBe("1.2.6.1");
    expect((create.session as Record<string, unknown>).tools).toEqual([MENGBOT_OPERATE_TOOL, MENGBOT_COMPUTER_ACTION_TOOL]);
    rig.socket.down({ type: "session.created", session: { id: "s-gw" } });
    const session = await rig.sessionPromise;
    expect(rig.socket.frames().map((frame) => frame.type)).toEqual(["session.create", "conversation.item.create", "speech_text_buffer.commit"]);
    rig.socket.down({ type: "response.function_call_arguments.done", items: [{ call_id: "gw_call", name: "mengbot_operate", arguments: '{"request":"打开浏览器"}' }] });
    await flush();
    expect(rig.events.some((event) => event.kind === "tool-call" && event.calls[0]?.callId === "gw_call")).toBe(true);
    session.submitToolResults?.([{ callId: "gw_call", ok: true, text: "已打开。" }]);
    const last = rig.socket.frames().at(-1)!;
    expect(last.type).toBe("conversation.item.create");
    expect((last.items as Array<Record<string, unknown>>)[0]).toMatchObject({ call_id: "gw_call", role: "tool" });
  });
});
