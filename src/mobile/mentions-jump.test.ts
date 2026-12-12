import { describe, expect, it } from "vitest";
import { countMentions, lastMentionId, mentionEntries, mentionsToMe } from "./mentions-jump";

const person = { profileName: "Sam" };
const rows = [
  { id: "a", role: "bot", text: "早，今天做什么" },
  { id: "b", role: "bot", text: "@you 来看一下这个" },
  { id: "c", role: "user", text: "@Pixel 改一下" },
  { id: "d", role: "bot", text: "@Lin 你来" },
  { id: "e", role: "bot", text: "收到 @Sam" },
];

describe("跳到最近的 @我", () => {
  it("@you 和 @名字 都算我", () => {
    expect(mentionsToMe("@you 看一下", [], person)).toBe(true);
    expect(mentionsToMe("收到 @Sam", [], person)).toBe(true);
    expect(mentionsToMe("@Lin 你来", [], person)).toBe(false);
    expect(mentionsToMe("没有提到谁", [], person)).toBe(false);
    expect(mentionsToMe(undefined, [], person)).toBe(false);
  });

  it("自己发的不算被提到", () => {
    expect(countMentions(rows, [], person)).toBe(2);
  });

  it("从后往前找最近的", () => {
    expect(lastMentionId(rows, [], person)).toBe("e");
    expect(lastMentionId(rows.slice(0, 4), [], person)).toBe("b");
  });

  it("没有 @ 时返回 null", () => {
    expect(lastMentionId([{ id: "x", role: "bot", text: "普通消息" }], [], person)).toBeNull();
    expect(mentionEntries([{ id: "x", role: "bot", text: "普通消息" }], [], person)).toEqual([]);
  });

  it("清单按新到旧，带发送者和摘要", () => {
    const withFrom = [
      { id: "b", role: "bot", text: "@you 看一下", from: { name: "Pixel" }, at: 1 },
      { id: "e", role: "bot", text: "收到 @Sam", from: { name: "Ada" }, at: 2 },
    ];
    expect(mentionEntries(withFrom, [], person)).toEqual([
      { id: "e", senderName: "Ada", summary: "收到 @Sam", at: 2 },
      { id: "b", senderName: "Pixel", summary: "@you 看一下", at: 1 },
    ]);
  });
});
