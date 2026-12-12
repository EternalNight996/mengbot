// Paid orders for unlock codes. A single JSON file with atomic replacement: the volume is tiny and
// the payment server is the only writer.
import { readFileSync, renameSync, writeFileSync } from "node:fs";

import type { PayKind, PayOrderStatus } from "../../packages/contracts/src/index.ts";

export type { PayKind, PayOrderStatus } from "../../packages/contracts/src/index.ts";

export interface PayOrder {
  id: string;
  sku: string;
  /** unlock (a signed code) or subscription (the seller opens it by hand for now). */
  kind?: PayKind;
  priceFen: number;
  status: PayOrderStatus;
  aoid?: string;
  qr?: string;
  code?: string;
  refundedFen?: number;
  /** The buyer's phone or email, so the seller can match a personal-QR payment. */
  phone?: string;
  email?: string;
  /** Free-text note from the buyer; optional, and the only thing the purchase page asks for. */
  note?: string;
  /** 团队席位订单的人数（kind=seat）；其它订单为 1。 */
  seats?: number;
  /** The Cloud account that bought it: set at creation, so the order never floats without an owner. */
  userId?: string;
  /** The API client token that created it ("env" for the environment token); a client may read only its own orders. */
  apiTokenId?: string;
  /** 商户维度：空 = MengBot 自营；否则是某个接入商户（如 memory-eternal）的套餐。 */
  merchant?: string;
  /** A test order created from the notification test button; excluded from revenue. */
  test?: boolean;
  createdAt: string;
  paidAt?: string;
}

export interface OrderStore {
  create(input: Pick<PayOrder, "id" | "sku" | "priceFen"> & { kind?: PayKind; phone?: string; email?: string; note?: string; userId?: string; apiTokenId?: string; test?: boolean; merchant?: string; seats?: number }): PayOrder;
  get(id: string): PayOrder | null;
  update(id: string, patch: Partial<PayOrder>): PayOrder | null;
  /** Marks paid once and returns the order; a repeated call with the same aoid is a no-op. */
  markPaid(id: string, aoid: string, code?: string): PayOrder | null;
  all(): PayOrder[];
  remove(id: string): boolean;
  flush?(): Promise<void> | void;
}

export function createOrderStore(file: string): OrderStore {
  let orders: PayOrder[] = [];
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8"));
    if (Array.isArray(parsed.orders)) orders = parsed.orders;
  } catch {
    orders = [];
  }
  const persist = () => {
    const temp = file + ".tmp";
    writeFileSync(temp, JSON.stringify({ orders }, null, 2) + "\n", { mode: 0o600 });
    renameSync(temp, file);
  };
  return {
    create(input) {
      const order: PayOrder = { ...input, status: "new", createdAt: new Date().toISOString() };
      orders.push(order);
      persist();
      return order;
    },
    get(id) {
      return orders.find((order) => order.id === id) ?? null;
    },
    update(id, patch) {
      const order = orders.find((item) => item.id === id);
      if (!order) return null;
      Object.assign(order, patch);
      persist();
      return order;
    },
    all() {
      return [...orders];
    },
    remove(id) {
      const index = orders.findIndex((order) => order.id === id);
      if (index < 0) return false;
      orders.splice(index, 1);
      persist();
      return true;
    },
    markPaid(id, aoid, code) {
      const order = orders.find((item) => item.id === id);
      if (!order) return null;
      if (order.status === "paid") return order;
      order.status = "paid";
      order.aoid = aoid;
      order.code = code;
      order.paidAt = new Date().toISOString();
      persist();
      return order;
    },
  };
}