// 聚合网关的失败，落到聊天里那一行失败提示上。
//
// 服务端已经把 401/402/403/503 分类好，并把 code 缀在句尾（"… (insufficient_balance)"）：失败原因会作为文本
// 存进 turn 记录，手机端与客户端读的是同一段字。这里只做识别，并给出**能点的动作**。
//
// 为什么充值地址是常量而不是从文本里解析：错误文本不该携带 URL（会被日志与转发带走），
// 而充值页只有一个，写死比解析安全。

import { rechargeUrl } from "./account-endpoints.mjs";

export type GatewayFailureKind =
  | "insufficient_balance"
  | "capability_unavailable"
  | "model_unavailable"
  | "catalog_unavailable"
  | "gateway_no_candidate"
  | "invalid_key";

/** 梦币充值页：与网关 402 响应里的 topup_url 指向同一个地方。 */
// Where a person tops up the balance the aggregator bills: the unified account centre wallet
// (MB_ACCOUNT_CENTER_URL / MB_RECHARGE_URL; see shared/account-endpoints.mjs). The legacy paywall
// subscription is closed, so every balance action leads to top-up, never to a plan checkout.
export const GATEWAY_TOPUP_URL = rechargeUrl();

const CODE_TO_KIND: ReadonlyArray<readonly [string, GatewayFailureKind]> = [
  ["insufficient_balance", "insufficient_balance"],
  ["capability_not_in_plan", "capability_unavailable"],
  ["no_available_candidate", "gateway_no_candidate"],
  ["model_not_available", "model_unavailable"],
  ["catalog_unavailable", "catalog_unavailable"],
  ["invalid_key", "invalid_key"],
];

/** 这段失败原因属于哪种网关失败，或 null（别的失败照旧走通用展示）。 */
export function gatewayFailureKind(cause: string | null | undefined): GatewayFailureKind | null {
  const text = (cause ?? "").trim();
  if (!text) return null;
  for (const [code, kind] of CODE_TO_KIND) {
    if (text === code || text.includes(`(${code})`)) return kind;
  }
  return null;
}
