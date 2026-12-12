import http from "node:http";
import net from "node:net";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { Pool } = require("pg");

const PORT = Number(process.env.PORT || 3003);
const UPSTREAM = process.env.UMAMI_UPSTREAM || "http://mengbot-umami:3000/api/send";
const DATABASE_URL = process.env.DATABASE_URL || "";
const MAX_BODY = 128 * 1024;

if (!DATABASE_URL) {
  console.error("DATABASE_URL is required");
  process.exit(1);
}

const pool = new Pool({ connectionString: DATABASE_URL, max: 3 });

function clientIp(req) {
  const real = String(req.headers["x-real-ip"] || "").trim();
  const forwarded = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  // Caddy puts the real client first; nginx appends its own hop. Prefer it over nginx's $remote_addr.
  const raw = forwarded || real;
  const value = raw.startsWith("::ffff:") ? raw.slice(7) : raw;
  return net.isIP(value) ? value : null;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) { reject(new Error("body too large")); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function main() {
  await pool.query("create table if not exists session_ip (id bigserial primary key, session_id uuid, visit_id uuid, ip inet not null, event_name text, hostname text, created_at timestamptz not null default now())");
  await pool.query("create index if not exists session_ip_created_idx on session_ip (created_at)");
  await pool.query("create index if not exists session_ip_session_idx on session_ip (session_id)");

  const server = http.createServer(async (req, res) => {
    if (req.method === "GET" && req.url === "/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end('{"ok":true}');
      return;
    }
    if (req.method !== "POST" || (req.url !== "/api/send" && req.url !== "/api/batch")) {
      res.writeHead(404, { "content-type": "application/json" });
      res.end('{"error":"not found"}');
      return;
    }
    let body;
    try { body = await readBody(req); } catch {
      res.writeHead(413, { "content-type": "application/json" });
      res.end('{"error":"too large"}');
      return;
    }
    const ip = clientIp(req);
    let upstream;
    try {
      upstream = await fetch(UPSTREAM, {
        method: "POST",
        headers: {
          "content-type": req.headers["content-type"] || "application/json",
          "user-agent": req.headers["user-agent"] || "MengClient/1.0.0",
          "x-real-ip": ip || "",
          "x-forwarded-for": ip || "",
        },
        body,
      });
    } catch {
      res.writeHead(502, { "content-type": "application/json" });
      res.end('{"error":"upstream unavailable"}');
      return;
    }
    const text = await upstream.text();
    res.writeHead(upstream.status, { "content-type": upstream.headers.get("content-type") || "application/json" });
    res.end(text);

    if (!ip) return;
    try {
      const parsed = JSON.parse(text);
      const sessionId = typeof parsed.sessionId === "string" ? parsed.sessionId : null;
      const visitId = typeof parsed.visitId === "string" ? parsed.visitId : null;
      let eventName = null;
      let hostname = null;
      try {
        const payload = JSON.parse(body.toString("utf8")).payload || {};
        eventName = typeof payload.name === "string" ? payload.name.slice(0, 100) : null;
        hostname = typeof payload.hostname === "string" ? payload.hostname.slice(0, 100) : null;
      } catch {}
      if (sessionId) {
        void pool.query("insert into session_ip (session_id, visit_id, ip, event_name, hostname) values ($1,$2,$3,$4,$5)", [sessionId, visitId, ip, eventName, hostname]).catch(() => {});
      }
    } catch {}
  });

  server.listen(PORT, "0.0.0.0", () => console.log("umami-ip listening on " + PORT));

  const cleanup = () => { void pool.query("delete from session_ip where created_at < now() - interval '180 days'").catch(() => {}); };
  cleanup();
  setInterval(cleanup, 24 * 60 * 60 * 1000).unref();
}

main().catch((error) => { console.error(error); process.exit(1); });
