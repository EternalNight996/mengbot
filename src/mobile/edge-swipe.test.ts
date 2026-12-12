import { describe, expect, it } from "vitest";
import { BACK_DISTANCE, edgeSwipeIntent, edgeSwipeStart } from "./edge-swipe";

const swipe = (over: Partial<{ startX: number; dx: number; dy: number; pointerType: string }> = {}) =>
  edgeSwipeIntent({ startX: 5, dx: 0, dy: 0, pointerType: "touch", ...over });

describe("左边缘右滑返回", () => {
  it("从边缘起手、横滑够远 → 返回", () => {
    expect(swipe({ dx: BACK_DISTANCE })).toBe("back");
    expect(swipe({ dx: BACK_DISTANCE + 40 })).toBe("back");
  });

  it("还没滑够 → 继续跟手", () => {
    expect(swipe({ dx: 10 })).toBe("track");
    expect(swipe({ dx: BACK_DISTANCE - 1 })).toBe("track");
  });

  it("不在边缘起手 → 忽略（避免抢聊天区内的横滑）", () => {
    expect(swipe({ startX: 200, dx: 200 })).toBe("ignore");
  });

  it("竖着滑 → 忽略（那是滚消息）", () => {
    expect(swipe({ dx: 80, dy: 200 })).toBe("ignore");
  });

  it("往左划 → 忽略", () => {
    expect(swipe({ dx: -120 })).toBe("ignore");
  });

  it("鼠标拖动 → 忽略（桌面拖选文字不能被当成返回）", () => {
    expect(swipe({ dx: 200, pointerType: "mouse" })).toBe("ignore");
  });

  it("起手判定只看落点：手指落在左边缘才开始跟手", () => {
    expect(edgeSwipeStart({ startX: 6, pointerType: "touch" })).toBe(true);
    expect(edgeSwipeStart({ startX: 24, pointerType: "touch" })).toBe(true);
    expect(edgeSwipeStart({ startX: 25, pointerType: "touch" })).toBe(false);
    expect(edgeSwipeStart({ startX: 6, pointerType: "mouse" })).toBe(false);
  });
});
