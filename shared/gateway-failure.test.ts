import { describe, expect, it } from "vitest";
import { GATEWAY_TOPUP_URL, gatewayFailureKind } from "./gateway-failure";

describe("网关失败的识别", () => {
  it("认出三个 code，无论它缀在句子末尾还是单独出现", () => {
    expect(gatewayFailureKind("xAI HTTP 402: Not enough dreamcoin for this call. (insufficient_balance)")).toBe("insufficient_balance");
    expect(gatewayFailureKind("insufficient_balance")).toBe("insufficient_balance");
    expect(gatewayFailureKind("upstream HTTP 403: This key's plan does not include video. (capability_not_in_plan)")).toBe("capability_unavailable");
    expect(gatewayFailureKind("upstream HTTP 503: No upstream route is available for this model. (no_available_candidate)")).toBe("gateway_no_candidate");
    expect(gatewayFailureKind("upstream HTTP 401: The gateway rejected this key. Check it in Settings. (invalid_key)")).toBe("invalid_key");
    expect(gatewayFailureKind("upstream HTTP 403: 该模型未上架或未定价，不能调用 (model_not_available)")).toBe("model_unavailable");
    expect(gatewayFailureKind("model_not_available")).toBe("model_unavailable");
    expect(gatewayFailureKind("upstream HTTP 503: 模型货架目录暂不可用 (catalog_unavailable)")).toBe("catalog_unavailable");
    expect(gatewayFailureKind("catalog_unavailable")).toBe("catalog_unavailable");
  });

  it("别家的失败一个都不认，照旧走通用展示", () => {
    expect(gatewayFailureKind("upstream HTTP 402: Insufficient credits (trial_credit_used_up)")).toBeNull();
    expect(gatewayFailureKind("xAI HTTP 401: Incorrect API key provided (invalid_api_key)")).toBeNull();
    expect(gatewayFailureKind("upstream HTTP 403: {\"error\":{\"code\":\"permission_denied\"}}")).toBeNull();
    expect(gatewayFailureKind("")).toBeNull();
    expect(gatewayFailureKind(null)).toBeNull();
  });

  it("充值页是常量，不从错误文本里解析 URL", () => {
    expect(GATEWAY_TOPUP_URL).toBe("https://apikey-admin.mengbot.com.cn/account");
    expect(gatewayFailureKind("见 https://evil.example/ (insufficient_balance)")).toBe("insufficient_balance");
  });
});
