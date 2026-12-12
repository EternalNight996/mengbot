import { describe, expect, it } from "vitest";
import { classifyGatewayFailure, classifyGatewayResponse } from "./gateway-error.ts";

describe("网关失败分类", () => {
  it("401 是钥匙不对：不重试、不切厂商", () => {
    const failure = classifyGatewayFailure(401, { error: "invalid_key" });
    expect(failure).toMatchObject({ kind: "invalid_key", retryable: false, switchVendor: false });
    expect(failure.message).toContain("rejected this key");
  });

  it("402 带代价与充值链接，且绝不切厂商", () => {
    const failure = classifyGatewayFailure(402, {
      error: "insufficient_balance",
      topup_url: "https://pay.mengbot.com.cn/account",
      needed: { points: 20, unit: "image" },
    });
    expect(failure).toMatchObject({
      kind: "insufficient_balance",
      retryable: false,
      switchVendor: false,
      topupUrl: "https://pay.mengbot.com.cn/account",
      needed: { points: 20, unit: "image" },
    });
    expect(failure.message).toContain("20 image");
  });

  it("402 没给代价时也不编数字", () => {
    const failure = classifyGatewayFailure(402, { error: "insufficient_balance" });
    expect(failure.needed).toBeUndefined();
    expect(failure.message).toBe("Not enough dreamcoin for this call. (insufficient_balance)");
  });

  it("403 范围不符可以回退到别的厂商", () => {
    const failure = classifyGatewayFailure(403, { error: "capability_not_in_plan", capability: "video", allowed: ["chat"] });
    expect(failure).toMatchObject({ kind: "capability_unavailable", switchVendor: true, capability: "video" });
    expect(failure.message).toContain("video");
  });

  it("503 没有可用上游也可以回退", () => {
    const failure = classifyGatewayFailure(503, { error: "no_available_candidate", capability: "tts" });
    expect(failure).toMatchObject({ kind: "capability_unavailable", switchVendor: true, capability: "tts" });
  });

  it("429 可以重试，但不要换厂商", () => {
    const failure = classifyGatewayFailure(429, { error: "rate_limited", retry_after: 12 });
    expect(failure).toMatchObject({ kind: "rate_limited", retryable: true, switchVendor: false });
    expect(failure.message).toContain("12s");
  });

  it("5xx 当临时故障，可以换一家试", () => {
    expect(classifyGatewayFailure(502, {})).toMatchObject({ kind: "upstream_unavailable", retryable: true, switchVendor: true });
  });

  it("读不懂的响应体按状态码兜底，不把整段 body 塞进消息", () => {
    const failure = classifyGatewayResponse(418, null);
    expect(failure.kind).toBe("other");
    expect(failure.message).toBe("The gateway refused the request (HTTP 418).");
  });

  it("网关自己给的话优先于兜底句子", () => {
    expect(classifyGatewayFailure(503, { error: "no_available_candidate", message: "该能力当前没有可用上游" }).message).toBe("该能力当前没有可用上游 (no_available_candidate)");
  });
});
