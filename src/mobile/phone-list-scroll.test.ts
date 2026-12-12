import { describe, expect, it } from "vitest";
import { clampScrollTop } from "./phone-list-scroll";

describe("列表滚动位置", () => {
  it("正常数值原样返回", () => {
    expect(clampScrollTop("0")).toBe(0);
    expect(clampScrollTop("128")).toBe(128);
    expect(clampScrollTop("128.7")).toBe(129);
  });

  it("脏值回到顶部", () => {
    expect(clampScrollTop(null)).toBe(0);
    expect(clampScrollTop("")).toBe(0);
    expect(clampScrollTop("abc")).toBe(0);
    expect(clampScrollTop("-40")).toBe(0);
    expect(clampScrollTop("Infinity")).toBe(0);
  });
});
