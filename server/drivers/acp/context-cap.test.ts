import { describe, expect, it } from "vitest";
import { turnContextCap } from "./core.ts";

describe("单轮上下文上限", () => {
  it("默认 40 万 token", () => {
    expect(turnContextCap({})).toBe(400_000);
  });

  it("可用环境变量调整，0 表示不设限", () => {
    expect(turnContextCap({ MB_TURN_CONTEXT_CAP: "120000" })).toBe(120_000);
    expect(turnContextCap({ MB_TURN_CONTEXT_CAP: "0" })).toBe(0);
  });

  it("写坏了回默认值，不会把上限变成 0（那等于关掉护栏）", () => {
    expect(turnContextCap({ MB_TURN_CONTEXT_CAP: "abc" })).toBe(400_000);
    expect(turnContextCap({ MB_TURN_CONTEXT_CAP: "-5" })).toBe(400_000);
  });

  it("引擎报了窗口就跟窗口走，不再写死 40 万", () => {
    // 100 万窗口的引擎不该在 40 万就被判死；3.2 万窗口的引擎也不该留 40 万的空头支票。
    expect(turnContextCap({}, 1_048_576)).toBe(891_289);
    expect(turnContextCap({}, 32_000)).toBe(27_200);
    expect(turnContextCap({}, 200_000)).toBe(170_000);
  });

  it("显式环境变量压过窗口，0 仍然是不设限", () => {
    expect(turnContextCap({ MB_TURN_CONTEXT_CAP: "120000" }, 1_048_576)).toBe(120_000);
    expect(turnContextCap({ MB_TURN_CONTEXT_CAP: "0" }, 1_048_576)).toBe(0);
  });

  it("窗口缺失或非法时退回默认值", () => {
    expect(turnContextCap({}, undefined)).toBe(400_000);
    expect(turnContextCap({}, 0)).toBe(400_000);
    expect(turnContextCap({}, Number.NaN)).toBe(400_000);
  });
});
