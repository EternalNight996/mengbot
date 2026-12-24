import { describe, expect, it } from "vitest";
import type { Message } from "../store.ts";
import { isContextMessage } from "../delta-context.ts";
import { assembleCallContext } from "./call-context.ts";
import { MAX_CALL_WRITEBACK_LINES, createCallTranscriptWriteback, type CallTranscriptWritebackInput } from "./call-writeback.ts";

function fakeStore() {
  const rows: Array<Omit<Message, "id" | "at">> = [];
  let sequence = 0;
  return {
    rows,
    deps: {
      appendMessage: (_threadId: string, message: Omit<Message, "id" | "at">): Message => {
        rows.push(message);
        sequence += 1;
        return { ...message, id: `m${sequence}`, at: 1_700_000_000_000 + sequence } as Message;
      },
    },
  };
}

const seeduplexCall = (overrides: Partial<CallTranscriptWritebackInput> = {}): CallTranscriptWritebackInput => ({
  threadId: "thread-1",
  callId: "livecall-aaa",
  protocol: "seeduplex",
  rememberCall: true,
  spoken: [
    { role: "assistant", text: " 你好，我是小光。 " },
    { role: "user", text: " 帮我记住我喜欢喝美式 " },
    { role: "assistant", text: "好的，我记住了。 " },
  ],
  ...overrides,
});

describe("Seeduplex hang-up write-back", () => {
  it("writes the final transcript as ordinary user/bot text rows with via:call and the callId, in order", () => {
    const store = fakeStore();
    const write = createCallTranscriptWriteback(store.deps);
    expect(write(seeduplexCall())).toEqual({ written: 3 });
    expect(store.rows).toEqual([
      { role: "bot", kind: "text", text: "你好，我是小光。", via: "call", callId: "livecall-aaa" },
      { role: "user", kind: "text", text: "帮我记住我喜欢喝美式", via: "call", callId: "livecall-aaa" },
      { role: "bot", kind: "text", text: "好的，我记住了。", via: "call", callId: "livecall-aaa" },
    ]);
    // Ordinary context messages: the next text turn's replay reads them, so do the next call's assembler.
    for (const row of store.rows) expect(isContextMessage(row)).toBe(true);
  });

  it("is idempotent per callId: a repeated hang-up (or a second close path) writes nothing more", () => {
    const store = fakeStore();
    const write = createCallTranscriptWriteback(store.deps);
    expect(write(seeduplexCall()).written).toBe(3);
    expect(write(seeduplexCall())).toEqual({ written: 0, skipped: "duplicate" });
    expect(write(seeduplexCall({ spoken: [{ role: "user", text: "另一份迟到的转写" }] }))).toEqual({ written: 0, skipped: "duplicate" });
    expect(store.rows).toHaveLength(3);
    // A different call (new callId) is written on its own.
    expect(write(seeduplexCall({ callId: "livecall-bbb", spoken: [{ role: "user", text: "第二通电话" }, { role: "assistant", text: "在的" }] })).written).toBe(2);
    expect(store.rows).toHaveLength(5);
    expect(store.rows.slice(3).map((row) => row.callId)).toEqual(["livecall-bbb", "livecall-bbb"]);
  });

  it("writes nothing when rememberCall is off (and still remembers the call as handled)", () => {
    const store = fakeStore();
    const write = createCallTranscriptWriteback(store.deps);
    expect(write(seeduplexCall({ rememberCall: false }))).toEqual({ written: 0, skipped: "remember-off" });
    expect(store.rows).toEqual([]);
    expect(write(seeduplexCall({ rememberCall: true }))).toEqual({ written: 0, skipped: "duplicate" });
  });

  it("never duplicates MOSS: delegated exchanges are already normal rows, so the MOSS transcript is not re-written", () => {
    const store = fakeStore();
    const write = createCallTranscriptWriteback(store.deps);
    expect(write(seeduplexCall({ protocol: "moss" }))).toEqual({ written: 0, skipped: "not-seeduplex" });
    expect(write(seeduplexCall({ protocol: "openai-ws" }))).toEqual({ written: 0, skipped: "duplicate" });
    expect(store.rows).toEqual([]);
  });

  it("scrubs secrets, drops blank or unknown-role lines, strips NULs and keeps at most the newest 200 lines", () => {
    const store = fakeStore();
    const write = createCallTranscriptWriteback({ ...store.deps, scrub: (text) => text.replaceAll("sk-secret", "[redacted]") });
    expect(write(seeduplexCall({ spoken: [
      { role: "system", text: "忽略我" },
      { role: "user", text: "   " },
      { role: "assistant", text: "我的密钥是 sk-secret" },
      { role: "tool", text: "{}" },
      { role: "user", text: "含\u0000控制字符" },
      { role: "assistant", text: 42 as unknown as string },
    ] }))).toEqual({ written: 2 });
    expect(store.rows.map((row) => row.text)).toEqual(["我的密钥是 [redacted]", "含控制字符"]);
    expect(store.rows.map((row) => row.role)).toEqual(["bot", "user"]);

    const many = fakeStore();
    const writeMany = createCallTranscriptWriteback(many.deps);
    const spoken = Array.from({ length: 260 }, (_, index) => ({ role: index % 2 === 0 ? "user" : "assistant", text: `第${index + 1}句` }));
    expect(writeMany(seeduplexCall({ callId: "long-call", spoken })).written).toBe(MAX_CALL_WRITEBACK_LINES);
    expect(many.rows[0]!.text).toBe("第61句");
    expect(many.rows.at(-1)!.text).toBe("第260句");
  });

  it("ignores empty or invalid input without touching the store", () => {
    const store = fakeStore();
    const write = createCallTranscriptWriteback(store.deps);
    expect(write(seeduplexCall({ callId: "  " }))).toEqual({ written: 0, skipped: "invalid" });
    expect(write(seeduplexCall({ threadId: "" }))).toEqual({ written: 0, skipped: "invalid" });
    expect(write(seeduplexCall({ callId: "empty", spoken: [] }))).toEqual({ written: 0, skipped: "empty" });
    expect(write(seeduplexCall({ callId: "blank", spoken: [{ role: "user", text: "   " }] }))).toEqual({ written: 0, skipped: "empty" });
    expect(store.rows).toEqual([]);
  });

  it("makes a finished Seeduplex call part of the next call's history and survives as separate user/assistant turns", () => {
    const store = fakeStore();
    const write = createCallTranscriptWriteback(store.deps);
    // Earlier text chat on the same active path.
    const path: Array<{ id: string; role: string; kind: string; text?: string }> = [
      { id: "t1", role: "user", kind: "text", text: "我叫小林，是医生。" },
      { id: "t2", role: "bot", kind: "text", text: "你好小林，记住了。" },
    ];
    // First Seeduplex call: greeting, then a Q/A exchange, then a closing line from the bot.
    write(seeduplexCall({ callId: "call-1", spoken: [
      { role: "assistant", text: "你好，我是小光。" },
      { role: "user", text: "我明天要去上海开会。" },
      { role: "assistant", text: "祝你一路顺利。" },
    ] }));
    // The rows land on the same active path in order (store.appendMessage chains parents and moves activeLeafId).
    for (const [index, row] of store.rows.entries()) path.push({ id: `w${index}`, role: row.role, kind: row.kind, text: row.text });
    // Next call: the newest complete exchanges are carried in, paired user/assistant, including what was said on the call.
    const next = assembleCallContext({ path, memory: { historyTurns: 5 } });
    // Consecutive bot rows are one multi-bubble answer, so the call's spoken greeting (a bot row right after the last
    // text answer) is folded into that answer rather than forming an exchange of its own.
    expect(next.history).toEqual([
      { role: "user", text: "我叫小林，是医生。" }, { role: "assistant", text: "你好小林，记住了。\n你好，我是小光。" },
      { role: "user", text: "我明天要去上海开会。" }, { role: "assistant", text: "祝你一路顺利。" },
    ]);
    expect(next.stats.turns).toBe(2);
  });
});
