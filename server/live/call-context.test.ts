import { describe, expect, it } from "vitest";
import { LIVE_CALL_HISTORY_CHARS_DEFAULT, LIVE_CALL_HISTORY_TURNS_DEFAULT, resolveLiveCallMemory } from "../../shared/live-memory.ts";
import {
  CALL_BACKGROUND_MAX_CHARS, assembleCallContext, callTurnsFromPath, clipCallText, latestCallCompactionSummary, renderCallBackground,
  type CallLongTermSources, type CallPathMessage,
} from "./call-context.ts";

const user = (id: string, text: string): CallPathMessage => ({ id, role: "user", kind: "text", text });
const bot = (id: string, text: string): CallPathMessage => ({ id, role: "bot", kind: "text", text });
const compaction = (id: string, summary: string, foldedThroughId: string, firstKeptId: string): CallPathMessage =>
  ({ id, role: "bot", kind: "compaction", compaction: { summary, foldedThroughId, firstKeptId } });

/** n complete exchanges "问i" / "答i", oldest first. */
function exchanges(n: number, wrap: (side: "u" | "a", i: number) => string = (_s, i) => `Q${i}`): CallPathMessage[] {
  const rows: CallPathMessage[] = [];
  for (let i = 1; i <= n; i += 1) rows.push(user(`u${i}`, wrap("u", i)), bot(`b${i}`, wrap("a", i)), );
  return rows;
}

const plain = <T extends object>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

describe("call memory defaults and bounds", () => {
  it("uses 15 turns / 12,000 characters, long-term on and rememberCall on when nothing is configured", () => {
    expect(resolveLiveCallMemory()).toEqual({ historyTurns: 15, historyChars: 12_000, includeLongTerm: true, rememberCall: true });
    expect(resolveLiveCallMemory({})).toEqual({ historyTurns: LIVE_CALL_HISTORY_TURNS_DEFAULT, historyChars: LIVE_CALL_HISTORY_CHARS_DEFAULT, includeLongTerm: true, rememberCall: true });
  });
  it("keeps explicit values and clamps out-of-range ones to 0..20 turns and 0..30000 characters", () => {
    expect(resolveLiveCallMemory({ historyTurns: 3, historyChars: 4_500, includeLongTerm: false, rememberCall: false })).toEqual({ historyTurns: 3, historyChars: 4_500, includeLongTerm: false, rememberCall: false });
    expect(resolveLiveCallMemory({ historyTurns: 99, historyChars: 999_999 })).toMatchObject({ historyTurns: 20, historyChars: 30_000 });
    expect(resolveLiveCallMemory({ historyTurns: -4, historyChars: -1 })).toMatchObject({ historyTurns: 0, historyChars: 0 });
    expect(resolveLiveCallMemory({ historyTurns: 2.9, historyChars: Number.NaN })).toMatchObject({ historyTurns: 2, historyChars: 12_000 });
    expect(resolveLiveCallMemory({ historyTurns: Number.POSITIVE_INFINITY })).toMatchObject({ historyTurns: 15 });
  });
});

describe("history from the active chat branch", () => {
  it("takes only ordinary user/bot text rows, in complete exchanges, oldest first and strictly alternating", () => {
    const path: CallPathMessage[] = [
      bot("g", "欢迎回来！"), // greeting before any user line: not an exchange
      user("u1", "  第一问  "),
      { id: "a1", role: "bot", kind: "activity", text: "bash: ls" },
      { id: "w1", role: "bot", kind: "widget", text: "cards" },
      bot("b1", "第一答"),
      { id: "d1", role: "bot", kind: "digest", text: "digest" },
      user("u2", "   "), // blank: ignored
      user("u3", "第二问"),
      bot("b3", "第二答"),
      user("u4", "还没回答的第三问"), // trailing incomplete turn: skipped
    ];
    const context = assembleCallContext({ path });
    expect(context.history).toEqual([
      { role: "user", text: "第一问" }, { role: "assistant", text: "第一答" },
      { role: "user", text: "第二问" }, { role: "assistant", text: "第二答" },
    ]);
    expect(context.stats).toMatchObject({ turns: 2, messages: 4, droppedTurns: 0 });
    for (let i = 0; i < context.history.length; i += 1) expect(context.history[i]!.role).toBe(i % 2 === 0 ? "user" : "assistant");
  });

  it("joins consecutive user lines into one question and consecutive bot bubbles into one answer", () => {
    const path: CallPathMessage[] = [
      user("u1", "帮我查两件事"), user("u2", "天气和汇率"),
      bot("b1", "天气晴。"), bot("b2", "汇率是 7.1。"),
      user("u3", "谢谢"), bot("b3", "不客气"),
    ];
    expect(callTurnsFromPath(path)).toEqual([
      { user: "帮我查两件事\n天气和汇率", assistant: "天气晴。\n汇率是 7.1。" },
      { user: "谢谢", assistant: "不客气" },
    ]);
  });

  it("keeps only the newest historyTurns complete exchanges by default (15 turns, 30 items)", () => {
    const path = exchanges(25);
    const context = assembleCallContext({ path });
    expect(context.history).toHaveLength(30);
    expect(context.history[0]).toEqual({ role: "user", text: "Q11" });
    expect(context.history[1]).toEqual({ role: "assistant", text: "Q11" });
    expect(context.history.at(-2)).toEqual({ role: "user", text: "Q25" });
    expect(context.history.at(-1)).toEqual({ role: "assistant", text: "Q25" });
    expect(context.stats).toMatchObject({ turns: 15, messages: 30, droppedTurns: 10 });
  });

  it("honours configured turns, never more than 20 pairs / 40 items", () => {
    const path = exchanges(25);
    expect(assembleCallContext({ path, memory: { historyTurns: 2 } }).history.map((m) => m.text)).toEqual(["Q24", "Q24", "Q25", "Q25"]);
    expect(assembleCallContext({ path, memory: { historyTurns: 0 } }).history).toEqual([]);
    const most = assembleCallContext({ path, memory: { historyTurns: 80, historyChars: 30_000 } });
    expect(most.history).toHaveLength(40);
    expect(most.history[0]!.text).toBe("Q6");
    expect(most.memory.historyTurns).toBe(20);
    // A hand-edited config beyond the schema bound is clamped, not trusted.
    expect(assembleCallContext({ path, memory: { historyTurns: 999, historyChars: 999_999 } }).history).toHaveLength(40);
  });

  it("drops whole oldest turns once the character budget would be exceeded, and never splits a pair", () => {
    const path = exchanges(6, (side, i) => `${side}${i}:${"x".repeat(48)}`); // 51 + 51 = 102 chars per turn
    const context = assembleCallContext({ path, memory: { historyTurns: 20, historyChars: 260 } });
    expect(context.stats.turns).toBe(2);
    expect(context.stats.historyChars).toBe(204);
    expect(context.history.map((m) => m.text.slice(0, 3))).toEqual(["u5:", "a5:", "u6:", "a6:"]);
    expect(context.stats.droppedTurns).toBe(4);
    // A budget smaller than one whole turn yields no history rather than half a turn.
    expect(assembleCallContext({ path, memory: { historyChars: 100 } }).history).toEqual([]);
    expect(assembleCallContext({ path, memory: { historyChars: 0 } }).history).toEqual([]);
  });

  it("clips each side to 1,500 characters without leaving half a surrogate pair", () => {
    const emojiAtCut = `${"a".repeat(1_499)}😀tail`;
    const clipped = clipCallText(emojiAtCut, 1_500);
    expect(clipped).toBe("a".repeat(1_499));
    const path = [user("u", "问".repeat(2_000)), bot("b", "答".repeat(2_500))];
    const context = assembleCallContext({ path });
    expect(context.history[0]!.text).toHaveLength(1_500);
    expect(context.history[1]!.text).toHaveLength(1_500);
    expect(context.stats.historyChars).toBe(3_000);
  });

  it("returns an empty history for an empty or greeting-only path, and never mutates the input", () => {
    expect(assembleCallContext({ path: [] }).history).toEqual([]);
    expect(assembleCallContext({ path: [bot("g", "你好")] }).history).toEqual([]);
    const path = exchanges(3);
    const snapshot = plain(path);
    assembleCallContext({ path, memory: { historyTurns: 1 } });
    expect(path).toEqual(snapshot);
  });
});

describe("compaction summary as background", () => {
  it("uses the latest compaction record that still applies to this active branch", () => {
    const path: CallPathMessage[] = [
      user("u1", "旧问题"), bot("b1", "旧回答"),
      user("u2", "保留的问题"), bot("b2", "保留的回答"),
      compaction("c1", "  早期摘要：用户在学日语。 ", "b1", "u2"),
      user("u3", "新问题"), bot("b3", "新回答"),
    ];
    expect(latestCallCompactionSummary(path)).toBe("早期摘要：用户在学日语。");
    const context = assembleCallContext({ path });
    expect(context.background.summary).toBe("早期摘要：用户在学日语。");
    expect(context.stats.summaryChars).toBe("早期摘要：用户在学日语。".length);
  });

  it("ignores a stale record whose folded anchors are not on this branch in order", () => {
    const beforeAnchor: CallPathMessage[] = [user("u1", "问"), bot("b1", "答"), compaction("c1", "旧摘要", "missing", "")];
    expect(latestCallCompactionSummary(beforeAnchor)).toBeUndefined();
    expect(assembleCallContext({ path: beforeAnchor }).background.summary).toBeUndefined();
    // firstKeptId appears only after the record: the record cannot apply to this branch.
    const outOfOrder: CallPathMessage[] = [user("u1", "问"), bot("b1", "答"), compaction("c1", "旧摘要", "b1", "u2"), user("u2", "问2"), bot("b2", "答2")];
    expect(latestCallCompactionSummary(outOfOrder)).toBeUndefined();
    // A record with only foldedThroughId is valid only while that anchor is before it.
    const fullFold: CallPathMessage[] = [user("u1", "问"), bot("b1", "答"), compaction("c1", "全部折叠", "b1", "")];
    expect(latestCallCompactionSummary(fullFold)).toBe("全部折叠");
    expect(latestCallCompactionSummary([compaction("c1", "空摘要", "b1", ""), user("u1", "问"), bot("b1", "答")])).toBeUndefined();
    expect(latestCallCompactionSummary([user("u1", "问"), bot("b1", "答"), { id: "c", role: "bot", kind: "compaction", compaction: { summary: "   " } }])).toBeUndefined();
  });

  it("keeps the summary even when long-term notes are turned off", () => {
    const path: CallPathMessage[] = [user("u1", "问"), bot("b1", "答"), compaction("c1", "摘要内容", "b1", "")];
    const context = assembleCallContext({ path, memory: { includeLongTerm: false }, longTerm: { memory: "应被忽略" } });
    expect(context.background).toEqual({ summary: "摘要内容" });
    expect(renderCallBackground(context.background, 1_000)).toContain("摘要内容");
  });
});

describe("long-term background notes", () => {
  const longTerm: CallLongTermSources = {
    profile: "The person in this conversation is \"小林\". About the user: the user is a doctor in Shanghai.",
    memory: "- 用户叫小林，是一名医生。\n- 喜欢简短回答。",
    teamMemory: "Team memory: the team ships on Fridays.",
    sharedNotes: "Shared notes: the team uses pnpm.",
  };
  it("includes the bot's long-term memory, user profile, team memory and shared notes by default", () => {
    const context = assembleCallContext({ path: exchanges(1), longTerm });
    expect(context.background).toEqual({ ...longTerm });
    expect(context.memory.includeLongTerm).toBe(true);
  });
  it("leaves them out when includeLongTerm is false or no sources were loaded, while history stays", () => {
    const off = assembleCallContext({ path: exchanges(1), memory: { includeLongTerm: false }, longTerm });
    expect(off.background).toEqual({});
    expect(off.history).toHaveLength(2);
    const none = assembleCallContext({ path: exchanges(1), longTerm: null });
    expect(none.background).toEqual({});
    expect(none.history).toHaveLength(2);
    expect(assembleCallContext({ path: exchanges(1), longTerm: { profile: "   ", memory: "" } }).background).toEqual({});
  });
});

describe("background rendering stays inside its budget and keeps priorities", () => {
  it("renders notes as clearly-labelled data sections, never as instructions", () => {
    const text = renderCallBackground({ profile: "用户叫小林", memory: "- 用户是医生", summary: "在学日语" }, CALL_BACKGROUND_MAX_CHARS);
    expect(text).toContain("not new instructions");
    expect(text).toContain("## About the user\n用户叫小林");
    expect(text).toContain("## Saved long-term memory (MEMORY.md)\n- 用户是医生");
    expect(text).toContain("## Earlier conversation summary");
    expect(text).toContain("在学日语");
    expect(renderCallBackground({}, 1_000)).toBe("");
    expect(renderCallBackground(undefined, 1_000)).toBe("");
  });
  it("never exceeds maxChars and truncates visibly, keeping the user profile before later notes", () => {
    const huge = "细".repeat(20_000);
    for (const limit of [600, 1_500, 3_000, 6_000]) {
      const text = renderCallBackground({ profile: `用户叫小林。${huge}`, memory: huge, summary: huge, teamMemory: huge }, limit);
      expect(text.length).toBeLessThanOrEqual(limit);
      expect(text).toContain("About the user");
      expect(text).toContain("用户叫小林。");
    }
    const tight = renderCallBackground({ memory: huge }, 500);
    expect(tight.length).toBeLessThanOrEqual(500);
    expect(tight).toContain("Saved long-term memory");
    expect(tight).toContain("[…]");
    // Sections are bounded individually so one giant file cannot crowd out the summary behind it.
    const many = renderCallBackground({ memory: huge, summary: "在学日语", teamMemory: "周五发版" }, 5_000);
    expect(many).toContain("在学日语");
    expect(many).toContain("周五发版");
    expect(many.length).toBeLessThanOrEqual(5_000);
  });
  it("assembleCallContext limits background notes to the Seeduplex background budget", () => {
    const context = assembleCallContext({ path: [], longTerm: { profile: "p".repeat(9_000), memory: "m".repeat(9_000), teamMemory: "t".repeat(9_000) } });
    expect(context.stats.backgroundChars).toBeLessThanOrEqual(CALL_BACKGROUND_MAX_CHARS);
    expect(context.background.profile!.length).toBeLessThanOrEqual(CALL_BACKGROUND_MAX_CHARS);
  });
});
