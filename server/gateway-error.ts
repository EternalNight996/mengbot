// 网关数据面的失败，翻译成"界面能直接做的事"。
//
// 四种错误长得像、处理完全不同，混了最伤用户：
//   · 401 invalid_key            → 钥匙不对：提示重填，别重试、别切厂商
//   · 402 insufficient_balance   → 钱不够：弹充值，**绝不**切厂商（换一家也一样付不起）
//   · 403 capability_not_in_plan → 套餐/钥匙不含这个能力：可回退到覆盖厂商
//   · 503 no_available_candidate → 网关这条能力没有可用上游：可回退到覆盖厂商
// 其余（429/5xx）按普通临时故障处理。
//
// 这一层只做判断，不发网络、不碰配置；消息用英文，与数据面其它错误文案一致，界面要不要本地化在外面决定。

export type GatewayFailureKind =
  | "invalid_key"
  | "insufficient_balance"
  | "capability_unavailable"
  | "model_unavailable"
  | "catalog_unavailable"
  | "gateway_no_candidate"
  | "rate_limited"
  | "upstream_unavailable"
  | "other";

export interface GatewayFailure {
  kind: GatewayFailureKind;
  status: number;
  /** 一句话，可直接显示（英文）。 */
  message: string;
  /** 充值页；只有 insufficient_balance 带。 */
  topupUrl?: string;
  /** 这次的代价与单位（image / video / tts / realtime…）。 */
  needed?: { points: number; unit: string };
  /** 哪个能力被挡下了。 */
  capability?: string;
  /** 原样重试有意义吗（限流、临时故障）。 */
  retryable: boolean;
  /** 该不该回退到"覆盖厂商"。额度不足与钥匙无效都不该回退。 */
  switchVendor: boolean;
}

function text(value: unknown, max = 200): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function numberOrNull(value: unknown): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** 从 `{ points, unit }` 里读代价；网关的两个字段都可缺，缺就不显示。 */
function neededOf(body: Record<string, unknown>): { points: number; unit: string } | undefined {
  const raw = body.needed;
  if (!raw || typeof raw !== "object") return undefined;
  const points = numberOrNull((raw as Record<string, unknown>).points);
  const unit = text((raw as Record<string, unknown>).unit, 24);
  if (points === null || points <= 0) return undefined;
  return { points, unit: unit || "unit" };
}

/**
 * 把 code 缀在句子末尾：失败的原始行会存进 turn 记录，客户端与手机端只能看到这段文本。
 * 只有我们自己的 code 才缀（别家厂商的正文保持原样）。
 */
function withCode(failure: GatewayFailure, code: string): GatewayFailure {
  if (!OWN_CODES.has(code) || !code) return failure;
  if (failure.message.includes(`(${code})`)) return failure;
  return { ...failure, message: `${failure.message} (${code})` };
}

export function classifyGatewayFailure(status: number, body: unknown): GatewayFailure {
  const failure = classifyInner(status, body);
  const record = body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : null;
  const code = record ? text(record.error, 64) || text(record.code, 64) : "";
  return withCode(failure, code);
}

function classifyInner(status: number, body: unknown): GatewayFailure {
  const record = body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : {};
  const code = text(record.error, 64) || text(record.code, 64);
  const said = text(record.message, 240);
  const topupUrl = text(record.topup_url, 400) || undefined;
  const capability = text(record.capability, 24) || undefined;

  if (status === 401 || code === "invalid_key") {
    return {
      kind: "invalid_key",
      status,
      message: "The gateway rejected this key. Check it in Settings.",
      retryable: false,
      switchVendor: false,
      ...(capability ? { capability } : {}),
    };
  }

  if (status === 402 || code === "insufficient_balance") {
    const needed = neededOf(record);
    return {
      kind: "insufficient_balance",
      status,
      message: needed
        ? `Not enough dreamcoin: this call needs ${needed.points} ${needed.unit}.`
        : "Not enough dreamcoin for this call.",
      // 换一家厂商也一样付不起：既不重试，也不回退。
      retryable: false,
      switchVendor: false,
      ...(topupUrl ? { topupUrl } : {}),
      ...(needed ? { needed } : {}),
      ...(capability ? { capability } : {}),
    };
  }

  if (code === "model_not_available") {
    return {
      kind: "model_unavailable",
      status,
      message: said || "This model is not available on the current aggregate route (not listed, not authorized, or rejected upstream).",
      retryable: false,
      switchVendor: false,
      ...(capability ? { capability } : {}),
    };
  }

  if (code === "catalog_unavailable") {
    return {
      kind: "catalog_unavailable",
      status,
      message: said || "The model catalogue is temporarily unavailable. Try again shortly.",
      retryable: true,
      switchVendor: false,
      ...(capability ? { capability } : {}),
    };
  }

  if (code === "no_available_candidate") {
    return {
      kind: "gateway_no_candidate",
      status,
      message: said || "No upstream route is currently available for this model. Try again shortly or switch models.",
      retryable: true,
      switchVendor: true,
      ...(capability ? { capability } : {}),
    };
  }

  if (status === 403 || code === "capability_not_in_plan") {
    return {
      kind: "capability_unavailable",
      status,
      message: said || (capability
        ? `This key's plan does not include ${capability}.`
        : "This key's plan does not include that capability."),
      retryable: false,
      // 换个厂商可能就有：允许界面回退。
      switchVendor: true,
      ...(capability ? { capability } : {}),
    };
  }

  if (status === 503) {
    return {
      kind: "capability_unavailable",
      status,
      message: said || (capability
        ? `No upstream is available for ${capability} right now.`
        : "No upstream is available for that capability right now."),
      retryable: false,
      switchVendor: true,
      ...(capability ? { capability } : {}),
    };
  }

  if (status === 429 || code === "rate_limited" || code === "too_many_sessions") {
    const retryAfter = numberOrNull(record.retry_after);
    return {
      kind: "rate_limited",
      status,
      message: said || (retryAfter ? `Too many requests; retry in about ${retryAfter}s.` : "Too many requests; retry in a moment."),
      retryable: true,
      switchVendor: false,
      ...(capability ? { capability } : {}),
    };
  }

  if (status >= 500) {
    return {
      kind: "upstream_unavailable",
      status,
      message: said || `The gateway is not answering (HTTP ${status}).`,
      retryable: true,
      switchVendor: true,
      ...(capability ? { capability } : {}),
    };
  }

  return {
    kind: "other",
    status,
    message: said || `The gateway refused the request (HTTP ${status}).`,
    retryable: false,
    switchVendor: false,
    ...(capability ? { capability } : {}),
  };
}

/** 从一个已经读过的响应体里判断；解析不了就按状态码给个兜底。 */
export function classifyGatewayResponse(status: number, parsed: unknown): GatewayFailure {
  return classifyGatewayFailure(status, parsed);
}

/**
 * 只有"我们自己网关发出的固定 code"才翻译。
 *
 * 我们的数据面用字符串形态报错（`{"error":"insufficient_balance"}`），别的厂商不是这一套：
 * OpenAI 风格是 `{error:{message,code}}`，Cloud 试用额度还要读 402 的原始行。所以这里认不出 code 就返回 null，
 * 调用方保持原来的行为——把一个 xAI 的 402 翻成"梦币不足"是最坏的结果。
 */
const OWN_CODES = new Set([
  "invalid_key",
  "insufficient_balance",
  "capability_not_in_plan",
  "no_available_candidate",
  "model_not_available",
  "catalog_unavailable",
  "too_many_sessions",
]);

export function classifyOwnGatewayCode(status: number, body: unknown): GatewayFailure | null {
  const record = body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : null;
  if (!record) return null;
  const code = text(record.error, 64) || text(record.code, 64);
  if (!OWN_CODES.has(code)) return null;
  return classifyGatewayFailure(status, record);
}
