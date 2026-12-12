import { describe, expect, it } from "vitest";
import { aggregateQuotaLine, CAPABILITY_ORDER, remainingCny, usageCountLine, usableCapabilities, type AggregateUsage } from "./aggregate-quota";

const usage: AggregateUsage = {
  configured: true,
  gateway: "apikey.mengbot.com.cn",
  model: "mengbot-deepseek-flash",
  plan: null,
  activeUntil: null,
  caps: { chat: true, decision: true, image: true, video: false, tts: false, asr: false, realtime: false },
  unavailable: ["video", "realtime"],
  dreamcoin: 1860,
  cny: 18.6,
  period: { usedCny: 3.6, limitCny: 30, resetAt: "2026-12-20T00:00:00Z" },
  failure: null,
};

describe("aggregate balance helpers", () => {
  it("names the capabilities the account may use, in one fixed order", () => {
    expect(CAPABILITY_ORDER).toEqual(["chat", "decision", "image", "video", "tts", "asr", "realtime"]);
    expect(usableCapabilities(usage)).toEqual(["chat", "decision", "image"]);
    expect(usableCapabilities({ ...usage, caps: {} })).toEqual([]);
  });

  it("never goes below zero, and says 'no answer' when the gateway set no limit", () => {
    expect(remainingCny({ usedCny: 3.6, limitCny: 30 })).toBe(26.4);
    expect(remainingCny({ usedCny: 40, limitCny: 30 })).toBe(0);
    expect(remainingCny({ usedCny: 40, limitCny: null })).toBeNull();
  });

  it("builds one line from the balance and the period, without inventing either", () => {

    expect(aggregateQuotaLine(usage)).toBe("1860 · ¥3.60 · ¥26.40");
    expect(aggregateQuotaLine({ ...usage, dreamcoin: null })).toBe("¥3.60 · ¥26.40");
    expect(aggregateQuotaLine({ ...usage, period: null })).toBe("1860");
    expect(aggregateQuotaLine({ ...usage, dreamcoin: null, period: null })).toBe("");
  });

  it("names this month's requests per capability, in a fixed order, without money", () => {
    const withUsage = { ...usage, usageByCapability: [{ capability: "image", requests: 42 }, { capability: "chat", requests: 128 }] };
    const line = usageCountLine(withUsage, (capability) => capability.toUpperCase());
    expect(line).toBe("CHAT 128 · IMAGE 42");
    expect(line).not.toContain("¥");
    expect(usageCountLine({ ...usage, usageByCapability: null }, (capability) => capability)).toBe("");
    expect(usageCountLine({ ...usage, usageByCapability: [{ capability: "chat", requests: 0 }] }, (capability) => capability)).toBe("");
  });

});
