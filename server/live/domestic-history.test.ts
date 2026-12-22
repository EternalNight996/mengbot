import { describe, expect, it } from "vitest";
import {
  DOMESTIC_HISTORY_MESSAGE_CHARS, DOMESTIC_HISTORY_MESSAGES, DOMESTIC_HISTORY_TOTAL_CHARS,
  domesticHistoryFrom, type DomesticHistorySource,
} from "./domestic-history.ts";

const text = (role: DomesticHistorySource["role"], kind: DomesticHistorySource["kind"], body: string): DomesticHistorySource =>
  ({ role, kind, text: body });

describe("domestic call startup history", () => {
  it("keeps only ordinary user/bot chat text, in chronological order, with bot mapped to assistant", () => {
    const rows: DomesticHistorySource[] = [
      text("user", "text", "  第一句  "),
      text("bot", "activity", "调用工具：读取文件"),
      text("bot", "text", "第一句回答"),
      text("user", "text", "   \n\t "),
      text("user", "options", "{\"options\":[\"继续\"]}"),
      text("bot", "secret", "邮箱密码"),
      text("bot", "signin", "请登录"),
      text("bot", "connector", "请连接应用"),
      text("bot", "widget", "小组件"),
      text("bot", "app", "应用页面"),
      text("bot", "digest", "摘要"),
      text("bot", "text", "第二句回答"),
      text("user", "text", "最后一句"),
    ];
    const before = structuredClone(rows);
    expect(domesticHistoryFrom(rows)).toEqual([
      { role: "user", text: "第一句" },
      { role: "assistant", text: "第一句回答" },
      { role: "assistant", text: "第二句回答" },
      { role: "user", text: "最后一句" },
    ]);
    expect(rows).toEqual(before);
  });

  it("returns nothing for an empty chat or a chat with no eligible text", () => {
    expect(domesticHistoryFrom([])).toEqual([]);
    expect(domesticHistoryFrom([
      text("bot", "activity", "工具"),
      text("bot", "options", "选一个"),
      text("user", "text", " "),
    ])).toEqual([]);
  });

  it("keeps at most the newest 30 eligible messages", () => {
    const rows = Array.from({ length: 35 }, (_, index) => text(index % 2 === 0 ? "user" : "bot", "text", `message-${String(index + 1).padStart(2, "0")}`));
    const history = domesticHistoryFrom(rows);
    expect(DOMESTIC_HISTORY_MESSAGES).toBe(30);
    expect(history).toHaveLength(30);
    expect(history[0]).toEqual({ role: "assistant", text: "message-06" });
    expect(history.at(-1)).toEqual({ role: "user", text: "message-35" });
    expect(history.map((message) => message.text)).toEqual(rows.slice(5).map((row) => row.text));
  });

  it("clips each message to 1,500 characters without leaving half a surrogate pair", () => {
    expect(DOMESTIC_HISTORY_MESSAGE_CHARS).toBe(1_500);
    const long = domesticHistoryFrom([text("user", "text", "a".repeat(2_500))]);
    expect(long).toEqual([{ role: "user", text: "a".repeat(1_500) }]);
    const emojiAtCut = domesticHistoryFrom([text("bot", "text", `${"a".repeat(1_499)}😀b`)]);
    expect(emojiAtCut).toEqual([{ role: "assistant", text: "a".repeat(1_499) }]);
    // Trimming happens before the length bound, so surrounding whitespace never eats the budget.
    const padded = domesticHistoryFrom([text("user", "text", `  ${"b".repeat(1_500)}  `)]);
    expect(padded[0]!.text).toBe("b".repeat(1_500));
  });

  it("stops at the total budget so only a contiguous newest tail is kept", () => {
    expect(DOMESTIC_HISTORY_TOTAL_CHARS).toBe(12_000);
    const rows = Array.from({ length: 10 }, (_, index) => text("bot", "text", `${index + 1}` + "x".repeat(1_399)));
    const history = domesticHistoryFrom(rows);
    // 8 × 1,400 = 11,200 fits; adding the ninth would reach 12,600 > 12,000, so older messages are dropped whole.
    expect(history).toHaveLength(8);
    expect(history[0]!.text.slice(0, 3)).toBe("3xx");
    expect(history.at(-1)!.text.slice(0, 4)).toBe("10xx");
    expect(history.reduce((sum, message) => sum + message.text.length, 0)).toBe(11_201);
    // A thin newest tail leaves room for older messages; they are not dropped because one earlier row was large.
    const mixed = domesticHistoryFrom([
      text("user", "text", "older one"),
      text("bot", "text", "y".repeat(1_500)),
      text("user", "text", "newest"),
    ]);
    expect(mixed.map((message) => message.text)).toEqual(["older one", "y".repeat(1_500), "newest"]);
  });
});
