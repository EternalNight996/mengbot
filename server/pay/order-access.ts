// Who may read an order. Two surfaces share the same rows but have different identities:
//   · the web page polls /api/order/:id with the buyer's Cloud session (or a signed-in admin);
//   · API clients poll /api/v1/orders/:id with the token that created the order (admin tokens see all).
// Order ids are short enough to appear in logs and links, so the id alone must never be the credential.
import type { PayOrder } from "./orders.ts";

export interface WebOrderBuyer {
  id: string;
  email: string;
}

export function webOrderVisible(order: Pick<PayOrder, "userId" | "email">, buyer: WebOrderBuyer | null | undefined): boolean {
  if (!buyer) return false;
  if (order.userId && order.userId === buyer.id) return true;
  const orderEmail = String(order.email ?? "").trim().toLowerCase();
  const buyerEmail = String(buyer.email ?? "").trim().toLowerCase();
  return Boolean(orderEmail) && orderEmail === buyerEmail;
}

/** "env" stands for the environment token (UNIFIED_API_TOKEN), which has no api_tokens row id. */
export function apiOrderVisible(order: Pick<PayOrder, "apiTokenId">, scope: string, tokenId: string | undefined): boolean {
  if (scope === "admin") return true;
  return (order.apiTokenId ?? "") === (tokenId ?? "env");
}
