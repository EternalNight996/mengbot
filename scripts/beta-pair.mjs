#!/usr/bin/env node
/**
 * Mint a pairing code for the local beta server and print the login link.
 *
 *   node scripts/beta-pair.mjs https://your-tunnel.trycloudflare.com
 *
 * Codes are single-use and last five minutes, so run this right before opening the link (or let the person
 * receiving it redeem it at once). Env: MB_PORT (default 8801), MB_PAIR_LABEL.
 */
const base = (process.argv[2] || process.env.MB_PUBLIC_URL || "").replace(/\/$/, "");
const port = Number(process.env.MB_PORT || 8801);
const label = process.env.MB_PAIR_LABEL || "Phone (beta)";

const res = await fetch(`http://127.0.0.1:${port}/api/auth/pairing`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ client: true, label, ...(base ? { publicUrl: base } : {}) }),
});
const body = await res.json().catch(() => ({}));
if (!res.ok) {
  console.error(`server refused: ${res.status} ${typeof body.error === "string" ? body.error : ""}`);
  process.exit(1);
}
console.log(`code : ${body.code}`);
console.log(`until: ${new Date(body.expiresAt).toLocaleTimeString()}`);
console.log(`link : ${base ? `${base}/pair#code=${body.code}` : `/pair#code=${body.code}`}`);
