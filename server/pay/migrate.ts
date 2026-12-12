// One-shot import from the old JSON files into PostgreSQL. Safe to re-run: it skips non-empty tables.
import { existsSync, readFileSync } from "node:fs";
import { createPool, saveKv } from "./db.ts";

const url = process.env.DATABASE_URL ?? "";
if (!url) throw new Error("DATABASE_URL is required");
const pool = createPool(url);

function readJson(path: string): unknown {
  if (!existsSync(path)) return null;
  try { return JSON.parse(readFileSync(path, "utf8")); } catch { return null; }
}

const ordersFile = process.env.PAY_ORDERS_FILE ?? "/data/orders.json";
const settingsFile = process.env.PAY_SETTINGS_FILE ?? "/data/settings.json";
const overridesFile = process.env.MARKET_OVERRIDES_FILE ?? "/data/market-overrides.json";

const orders = (readJson(ordersFile) as { orders?: Array<Record<string, unknown>> } | null)?.orders ?? [];
const count = Number((await pool.query("select count(*)::int as n from orders")).rows[0].n);
if (count === 0 && orders.length) {
  for (const order of orders) {
    await pool.query(
      "insert into orders(id, sku, kind, price_fen, phone, email, note, status, aoid, qr, code, refunded_fen, test, created_at, paid_at) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) on conflict (id) do nothing",
      [order.id, order.sku, order.kind ?? "unlock", order.priceFen ?? order.price_fen, order.phone ?? null, order.email ?? null, order.note ?? null, order.status ?? "new", order.aoid ?? null, order.qr ?? null, order.code ?? null, order.refundedFen ?? 0, Boolean(order.test), order.createdAt ?? order.created_at, order.paidAt ?? null],
    );
  }
  console.log("orders imported: " + orders.length);
} else {
  console.log("orders skipped: table has " + count + " rows");
}

const settings = readJson(settingsFile);
if (settings) {
  const existing = await pool.query("select 1 from kv where key = 'settings'");
  if (existing.rowCount === 0) { await saveKv(pool, "settings", settings); console.log("settings imported"); }
}

const overrides = readJson(overridesFile);
if (overrides) {
  const existing = await pool.query("select 1 from kv where key = 'market_overrides'");
  if (existing.rowCount === 0) { await saveKv(pool, "market_overrides", overrides); console.log("market overrides imported"); }
}

await pool.end();
console.log("migration done");
