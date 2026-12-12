// The seller-side mint: the same Ed25519 code format the app verifies. The private key lives only
// on the payment server.
import { createPrivateKey, sign } from "node:crypto";

import { UNLOCK_SKUS } from "../../packages/contracts/src/index.ts";

export const SKU_PRICES_FEN: Record<string, number> = Object.fromEntries(
  Object.entries(UNLOCK_SKUS).map(([sku, entry]) => [sku, entry.priceFen]),
);

export function mintUnlockCode(input: { sku: string; id: string; privateKeyPem: string }): string {
  if (!Object.prototype.hasOwnProperty.call(UNLOCK_SKUS, input.sku)) throw new Error("unknown SKU: " + input.sku);
  const body = Buffer.from(JSON.stringify({ sku: input.sku, id: input.id }), "utf8");
  const signature = sign(null, body, createPrivateKey(input.privateKeyPem));
  return "MBU1." + body.toString("base64url") + "." + signature.toString("base64url");
}

export function priceLabelFen(fen: number): string {
  return (fen / 100).toFixed(2);
}
