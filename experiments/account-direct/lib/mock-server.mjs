// A local stand-in for apikey.mengbot.com.cn's P0 endpoints. It exists so the client flow can be exercised
// end to end before the real device API ships: start → browser approval → one-time token → /v1 call →
// revocation. It is not a production server and must never be pointed at by a packaged build.
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";

const JSON_LIMIT = 64 * 1024;

function sendJson(res, status, body, headers = {}) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(text),
    "cache-control": "no-store",
    ...headers,
  });
  res.end(text);
}

function sendHtml(res, status, html) {
  res.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
  res.end(html);
}

async function readBody(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > JSON_LIMIT) throw new Error("body too large");
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  if (!text) return {};
  const type = String(req.headers["content-type"] ?? "");
  if (type.includes("application/x-www-form-urlencoded")) return Object.fromEntries(new URLSearchParams(text));
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

const userCode = () => {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const pick = () => Array.from({ length: 4 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join("");
  return `${pick()}-${pick()}`;
};

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));

/**
 * @param {{ interval?: number, expiresIn?: number, user?: { id?: string, email?: string, name?: string } }} [options]
 */
export async function createMockAccountServer(options = {}) {
  const interval = options.interval ?? 0.05;
  const expiresIn = options.expiresIn ?? 600;
  const user = {
    id: options.user?.id ?? "user_mock_001",
    email: options.user?.email ?? "mock@example.test",
    name: options.user?.name ?? "Mock User",
  };

  /** @type {Map<string, any>} */
  const devices = new Map();
  /** @type {Map<string, string>} */
  const tokens = new Map();
  const requests = [];
  let baseUrl = "";
  let failTokens = 0;
  let rateLimitOnce = 0;

  const now = () => Date.now();
  const refresh = (record) => {
    if (record.status === "pending" && now() >= record.expiresAt) record.status = "expired";
    return record;
  };
  const byUserCode = (code) => {
    const wanted = String(code ?? "").trim().toUpperCase();
    for (const record of devices.values()) if (record.userCode === wanted) return refresh(record);
    return null;
  };
  const byToken = (token) => {
    const deviceCode = tokens.get(token);
    return deviceCode ? devices.get(deviceCode) ?? null : null;
  };
  const authorized = (req, res) => {
    const header = String(req.headers.authorization ?? "");
    const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
    if (!token) {
      sendJson(res, 401, { error: "invalid_key", code: "invalid_key" });
      return null;
    }
    const record = byToken(token);
    if (!record || record.status === "revoked" || record.status === "expired") {
      sendJson(res, 401, { error: record?.status === "revoked" ? "设备已被吊销" : "钥匙无效", code: record?.status === "revoked" ? "device_revoked" : "invalid_key" });
      return null;
    }
    return record;
  };

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", baseUrl || "http://127.0.0.1");
    const method = req.method ?? "GET";
    let status = 200;
    const recordRequest = () => requests.push({ method, path: url.pathname, status });

    try {
      if (method === "GET" && url.pathname === "/health") {
        sendJson(res, 200, { ok: true });
        status = 200;
        return;
      }

      if (method === "POST" && url.pathname === "/api/mb/device/start") {
        const body = await readBody(req);
        const deviceCode = "mb_dev_" + randomBytes(32).toString("base64url");
        const code = userCode();
        const name = String(body.name ?? "").trim().slice(0, 80) || "MengBot desktop (mock)";
        const record = {
          deviceCode,
          userCode: code,
          status: "pending",
          createdAt: now(),
          expiresAt: now() + expiresIn * 1000,
          interval,
          token: null,
          issued: false,
          user,
          device: { id: 1, name },
        };
        devices.set(deviceCode, record);
        // P0 gives a bare page plus a complete link; the client opens the complete one and shows the code.
        sendJson(res, 200, {
          device_code: deviceCode,
          user_code: code,
          verification_uri: `${baseUrl}/device`,
          verification_uri_complete: `${baseUrl}/device?code=${encodeURIComponent(code)}`,
          expires_in: expiresIn,
          interval,
        });
        status = 200;
        return;
      }

      if (method === "POST" && url.pathname === "/api/mb/device/token") {
        if (failTokens > 0) {
          failTokens -= 1;
          sendJson(res, 500, { error: "temporary server error", code: "temporary_server_error" });
          status = 500;
          return;
        }
        if (rateLimitOnce > 0) {
          rateLimitOnce -= 1;
          sendJson(res, 429, { error: "slow_down", code: "slow_down" }, { "retry-after": "2" });
          status = 429;
          return;
        }
        const body = await readBody(req);
        const record = devices.get(String(body.device_code ?? ""));
        if (!record) {
          sendJson(res, 404, { error: "device_code 无效", code: "code_missing" });
          status = 404;
          return;
        }
        refresh(record);
        if (record.status === "revoked") {
          sendJson(res, 401, { error: "设备已被吊销", code: "device_revoked" });
          status = 401;
          return;
        }
        if (record.issued) {
          sendJson(res, 409, { error: "令牌已经取过了，不能重复获取", code: "token_consumed" });
          status = 409;
          return;
        }
        if (record.status === "denied") {
          sendJson(res, 403, { error: "用户拒绝了这次登录", code: "denied" });
          status = 403;
          return;
        }
        if (record.status === "expired" || now() >= record.expiresAt) {
          record.status = "expired";
          sendJson(res, 410, { error: "授权码已过期，请重新发起", code: "code_expired" });
          status = 410;
          return;
        }
        if (record.status === "pending") {
          sendJson(res, 202, {
            pending: true,
            status: "pending",
            interval: record.interval,
            error: "authorization_pending",
          }, { "retry-after": String(record.interval) });
          status = 202;
          return;
        }
        const token = `mb_acct_mock_${randomBytes(32).toString("base64url")}`;
        record.issued = true;
        record.token = token;
        record.status = "active";
        tokens.set(token, record.deviceCode);
        sendJson(res, 200, {
          ok: true,
          token,
          token_type: "bearer",
          expires_in: null,
          user: record.user,
          device: record.device,
        });
        status = 200;
        return;
      }

      if (method === "POST" && ["/mock/approve", "/mock/deny", "/mock/expire"].includes(url.pathname)) {
        const body = await readBody(req);
        const record = byUserCode(body.user_code ?? url.searchParams.get("user_code"));
        if (!record) {
          sendJson(res, 404, { error: "unknown_user_code" });
          status = 404;
          return;
        }
        if (record.status === "pending") {
          record.status = url.pathname === "/mock/approve" ? "approved" : url.pathname === "/mock/deny" ? "denied" : "expired";
        }
        sendJson(res, 200, { user_code: record.userCode, status: record.status });
        status = 200;
        return;
      }

      if (method === "POST" && url.pathname === "/mock/revoke") {
        const body = await readBody(req);
        const record = byToken(String(body.token ?? ""));
        if (!record) {
          sendJson(res, 404, { error: "unknown_token" });
          status = 404;
          return;
        }
        record.status = "revoked";
        sendJson(res, 200, { status: "revoked" });
        status = 200;
        return;
      }

      if (method === "GET" && url.pathname === "/mock/state") {
        sendJson(res, 200, {
          devices: [...devices.values()].map((record) => ({
            user_code: record.userCode,
            name: record.device?.name ?? null,
            status: record.status,
            issued: record.issued,
            expires_at: new Date(record.expiresAt).toISOString(),
          })),
          requests: requests.length,
        });
        status = 200;
        return;
      }

      if (method === "GET" && url.pathname === "/device") {
        const wanted = url.searchParams.get("code") ?? url.searchParams.get("user_code");
        const record = byUserCode(wanted);
        const code = escapeHtml(record?.userCode ?? wanted ?? "");
        const state = record?.status ?? "unknown";
        sendHtml(res, 200, `<!doctype html><meta charset="utf-8"><title>Mock device approval</title>
<style>body{font:15px system-ui;max-width:560px;margin:48px auto;padding:0 20px;color:#17151f}
code{font-size:28px;letter-spacing:.18em;background:#f1eff6;padding:12px 16px;border-radius:10px;display:inline-block}
button{font:inherit;padding:9px 16px;border-radius:8px;border:1px solid #c9c4d6;background:#fff;cursor:pointer}
.ok{color:#137a46}.no{color:#a12c2c}</style>
<h2>MengBot 设备授权（mock）</h2>
<p>在真实站点，这一步要求先登录 apikey.mengbot.com.cn。</p>
<p>用户码 <code>${code}</code></p>
<p>状态：<b id="s">${escapeHtml(state)}</b></p>
<p><button onclick="act('approve')">批准</button> <button onclick="act('deny')">拒绝</button></p>
<p id="msg" class="ok"></p>
<script>
async function act(kind){const r=await fetch('/mock/'+kind,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({user_code:${JSON.stringify(record?.userCode ?? "")}})});const j=await r.json();document.getElementById('s').textContent=j.status||'unknown';document.getElementById('msg').textContent='已'+ (kind==='approve'?'批准':'拒绝');}
</script>`);
        status = 200;
        return;
      }

      if (method === "GET" && url.pathname === "/v1/models") {
        if (!authorized(req, res)) {
          status = 401;
          return;
        }
        sendJson(res, 200, {
          object: "list",
          data: [
            { id: "mengbot-deepseek-flash", object: "model", owned_by: "mengbot" },
            { id: "mengbot-deepseek-pro", object: "model", owned_by: "mengbot" },
            { id: "mengbot-hunyuan", object: "model", owned_by: "mengbot" },
            { id: "mengbot-image", object: "model", owned_by: "mengbot" },
          ],
        });
        status = 200;
        return;
      }

      if (method === "GET" && url.pathname === "/v1/entitlements") {
        if (!authorized(req, res)) {
          status = 401;
          return;
        }
        sendJson(res, 200, {
          // P0 has no subscription yet: plan is null and caps mean "gateway has the path + balance > 0".
          plan: null,
          active_until: null,
          caps: { chat: true, decision: true, image: true, video: false, tts: true, asr: false, realtime: false },
          period: null,
          billing_basis: ["dreamcoin"],
          unavailable: ["video", "asr", "realtime"],
          balance: { dreamcoin: 1200, cny: 12 },
        });
        status = 200;
        return;
      }

      if (method === "GET" && url.pathname === "/v1/usage") {
        if (!authorized(req, res)) {
          status = 401;
          return;
        }
        sendJson(res, 200, {
          items: [
            { capability: "chat", requests: 42, cost_cny: null },
            { capability: "image", requests: 7, cost_cny: null },
          ],
          total_cost_cny: 3.5,
          cost_attribution: "ledger_total_only",
        });
        status = 200;
        return;
      }

      sendJson(res, 404, { error: "not_found" });
      status = 404;
    } catch (error) {
      sendJson(res, 500, { error: "mock_failure", message: String(error?.message ?? error).slice(0, 200) });
      status = 500;
    } finally {
      recordRequest();
    }
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("mock server did not get a port");
  baseUrl = `http://127.0.0.1:${address.port}`;

  return {
    url: baseUrl,
    apiBase: baseUrl,
    approve(code) {
      const record = byUserCode(code);
      if (!record) return false;
      if (record.status === "pending") record.status = "approved";
      return true;
    },
    deny(code) {
      const record = byUserCode(code);
      if (!record) return false;
      if (record.status === "pending") record.status = "denied";
      return true;
    },
    expire(code) {
      const record = byUserCode(code);
      if (!record) return false;
      record.status = "expired";
      return true;
    },
    revoke(token) {
      const record = byToken(token);
      if (!record) return false;
      record.status = "revoked";
      return true;
    },
    failNextToken(count = 1) {
      failTokens = Math.max(0, Number(count) || 0);
    },
    rateLimitNextToken() {
      rateLimitOnce = 1;
    },
    /** No token values: assertions should use the token returned by the flow, not scrape the server. */
    state() {
      return {
        devices: [...devices.values()].map((record) => ({
          userCode: record.userCode,
          name: record.device?.name ?? null,
          status: record.status,
          issued: record.issued,
        })),
        requests: [...requests],
      };
    },
    close() {
      return new Promise((resolve) => server.close(resolve));
    },
  };
}
