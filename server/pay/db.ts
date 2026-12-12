// PostgreSQL storage for orders and key-value settings. Used when DATABASE_URL is set.
import pg from "pg";
import type { PayOrder, PayOrderStatus } from "./orders.ts";

export function createPool(url: string): pg.Pool {
  return new pg.Pool({ connectionString: url, max: 5 });
}

export async function loadKv<T>(pool: pg.Pool, key: string): Promise<T | null> {
  const result = await pool.query("select value from kv where key = $1", [key]);
  return (result.rows[0]?.value as T | undefined) ?? null;
}

export async function saveKv(pool: pg.Pool, key: string, value: unknown): Promise<void> {
  await pool.query(
    "insert into kv(key, value, updated_at) values ($1, $2, now()) on conflict (key) do update set value = excluded.value, updated_at = now()",
    [key, value],
  );
}

function rowToOrder(row: Record<string, unknown>): PayOrder {
  return {
    id: String(row.id),
    sku: String(row.sku),
    kind: (row.kind as PayOrder["kind"]) ?? "unlock",
    seats: row.seats ? Number(row.seats) : undefined,
    priceFen: Number(row.price_fen),
    phone: (row.phone as string | null) ?? undefined,
    email: (row.email as string | null) ?? undefined,
    note: (row.note as string | null) ?? undefined,
    userId: (row.user_id as string | null) ?? undefined,
    apiTokenId: (row.api_token_id as string | null) || undefined,
    merchant: (row.merchant as string | null) || undefined,
    status: row.status as PayOrderStatus,
    aoid: (row.aoid as string | null) ?? undefined,
    qr: (row.qr as string | null) ?? undefined,
    code: (row.code as string | null) ?? undefined,
    refundedFen: row.refunded_fen ? Number(row.refunded_fen) : undefined,
    test: Boolean(row.test),
    createdAt: String(row.created_at),
    paidAt: (row.paid_at as string | null) ?? undefined,
  };
}

/** Same synchronous surface as the JSON store, with writes queued to Postgres. */
export async function createPgOrderStore(pool: pg.Pool) {
  const loaded = await pool.query("select * from orders");
  const orders: PayOrder[] = loaded.rows.map(rowToOrder);
  let chain: Promise<unknown> = Promise.resolve();

  function upsert(order: PayOrder): void {
    chain = chain
      .then(() => pool.query(
        "insert into orders(id, sku, kind, price_fen, phone, email, note, user_id, api_token_id, merchant, status, aoid, qr, code, refunded_fen, test, created_at, paid_at, seats) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) on conflict (id) do update set sku=excluded.sku, kind=excluded.kind, price_fen=excluded.price_fen, phone=excluded.phone, email=excluded.email, note=excluded.note, user_id=excluded.user_id, api_token_id=excluded.api_token_id, merchant=excluded.merchant, status=excluded.status, aoid=excluded.aoid, qr=excluded.qr, code=excluded.code, refunded_fen=excluded.refunded_fen, test=excluded.test, paid_at=excluded.paid_at, seats=excluded.seats",
        [order.id, order.sku, order.kind ?? "unlock", order.priceFen, order.phone ?? null, order.email ?? null, order.note ?? null, order.userId ?? null, order.apiTokenId ?? null, order.merchant || null, order.status, order.aoid ?? null, order.qr ?? null, order.code ?? null, order.refundedFen ?? 0, Boolean(order.test), order.createdAt, order.paidAt ?? null, order.seats ?? 1],
      ))
      .catch((error) => console.error("pg order write failed", error));
  }

  return {
    create(input: { id: string; sku: string; priceFen: number; kind?: import("./orders.ts").PayKind; phone?: string; email?: string; note?: string; userId?: string; apiTokenId?: string; test?: boolean }) {
      const order: PayOrder = { ...input, kind: input.kind ?? "unlock", status: "new", createdAt: new Date().toISOString() };
      orders.push(order);
      upsert(order);
      return order;
    },
    get(id: string) {
      return orders.find((order) => order.id === id) ?? null;
    },
    update(id: string, patch: Partial<PayOrder>) {
      const order = orders.find((item) => item.id === id);
      if (!order) return null;
      Object.assign(order, patch);
      upsert(order);
      return order;
    },
    markPaid(id: string, aoid: string, code?: string) {
      const order = orders.find((item) => item.id === id);
      if (!order || order.status === "paid") return order ?? null;
      order.status = "paid";
      order.aoid = aoid;
      order.code = code;
      order.paidAt = new Date().toISOString();
      upsert(order);
      return order;
    },
    all() {
      return [...orders];
    },
    remove(id: string) {
      const index = orders.findIndex((order) => order.id === id);
      if (index < 0) return false;
      orders.splice(index, 1);
      chain = chain.then(() => pool.query("delete from orders where id = $1", [id])).catch((error) => console.error("pg order delete failed", error));
      return true;
    },
    flush() {
      return chain;
    },
  };
}
