import { describe, expect, it } from "vitest";

import {
  LIVE_MAX_CONCURRENT_PER_ACCOUNT,
  LIVE_MAX_SESSION_MINUTES,
  LIVE_MAX_SESSION_MS,
  liveEndText,
  liveRefusalText,
  parseRetryAfter,
} from "./live-contract.ts";

describe("the Live call contract", () => {
  it("is one call per account, thirty minutes each", () => {
    expect(LIVE_MAX_CONCURRENT_PER_ACCOUNT).toBe(1);
    expect(LIVE_MAX_SESSION_MINUTES).toBe(30);
    expect(LIVE_MAX_SESSION_MS).toBe(30 * 60_000);
  });
});

describe("a refused handshake", () => {
  it("turns the second concurrent call into words about hanging up, with the wait when the gateway states it", () => {
    expect(liveRefusalText(429)).toContain("已有一路实时通话");
    expect(liveRefusalText(429)).not.toContain("秒");
    expect(liveRefusalText(429, 12)).toContain("12 秒");
    expect(liveRefusalText(429, 0)).not.toContain("秒");
  });

  it("separates a lost session from money and from a broken gateway", () => {
    expect(liveRefusalText(401)).toContain("登录状态");
    expect(liveRefusalText(403)).toContain("权限");
    expect(liveRefusalText(402)).toContain("额度");
    expect(liveRefusalText(502)).toContain("暂时不可用");
  });

  it("says nothing it cannot know, so the caller keeps its own message", () => {
    expect(liveRefusalText(200)).toBeNull();
    expect(liveRefusalText(404)).toBeNull();
  });
});

describe("how a call ended", () => {
  it("tells the thirty-minute stop apart from the idle hang-up", () => {
    for (const reason of ["max_seconds", "session_limit", "session-timeout", "30 minutes", "reached max_seconds"]) {
      expect(liveEndText(reason), reason).toContain("30 分钟上限");
    }
    expect(liveEndText("idle timeout")).toContain("没有对话");
    expect(liveEndText("")).toBeNull();
    expect(liveEndText("client closed")).toBeNull();
  });
});

describe("Retry-After", () => {
  it("reads seconds, tolerates an HTTP date, and ignores nonsense", () => {
    expect(parseRetryAfter("15")).toBe(15);
    expect(parseRetryAfter(" 0 ")).toBe(0);
    expect(parseRetryAfter(undefined)).toBeUndefined();
    expect(parseRetryAfter("soon")).toBeUndefined();
    const now = Date.parse("2026-12-14T00:00:00Z");
    expect(parseRetryAfter("Sun, 14 Dec 2026 00:00:30 GMT", now)).toBe(30);
  });
});
