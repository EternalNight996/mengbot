// 控制台登录与角色：MengBot = 超管，apikey 管理员 = 受限管理员。
//
// 放在品牌代理里，因为 gpt-load 只有一把管理密钥、没有多用户概念：
//   · 登录：/login 页面 + scrypt 口令，会话用 HMAC 签名的 cookie（12 小时）
//   · 角色：super（MengBot）全权；admin（apikey 管理员）只读配置 + 可管 AccessKey
//   · 密钥：登录后由代理把 gpt-load 的管理密钥注入上游请求，客户端永远看不到它
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const COOKIE = "mb_session";
const TTL_MS = 12 * 60 * 60 * 1000;

export function createAuth(options) {
  const usersFile = options.usersFile;
  const secret = options.secret;
  const managementKey = options.managementKey;
  if (!secret || secret.length < 16) throw new Error("AUTH_SECRET 至少 16 字符");
  if (!managementKey) throw new Error("缺少 GPTLOAD_AUTH（管理密钥）");

  const load = () => {
    try { return existsSync(usersFile) ? JSON.parse(readFileSync(usersFile, "utf8")) : { users: [] }; }
    catch { return { users: [] }; }
  };
  const save = (data) => {
    mkdirSync(dirname(usersFile), { recursive: true });
    writeFileSync(usersFile, JSON.stringify(data, null, 2), { mode: 0o600 });
  };
  const hash = (password, salt) => scryptSync(password, salt, 32).toString("hex");
  const addUser = (username, password, role) => {
    const data = load();
    if (data.users.some((u) => u.username === username)) return false;
    const salt = randomBytes(16).toString("hex");
    data.users.push({ username, role, salt, hash: hash(password, salt), createdAt: new Date().toISOString() });
    save(data);
    return true;
  };
  const verify = (username, password) => {
    const user = load().users.find((u) => u.username === username);
    if (!user) return null;
    const given = Buffer.from(hash(password, user.salt), "hex");
    const stored = Buffer.from(user.hash, "hex");
    if (given.length !== stored.length || !timingSafeEqual(given, stored)) return null;
    return { username: user.username, role: user.role };
  };

  // 首次启动：种入 MengBot 超管与 apikey 管理员（口令由环境变量给）
  if (options.superUser && options.superPass) addUser(options.superUser, options.superPass, "super");
  if (options.adminUser && options.adminPass) addUser(options.adminUser, options.adminPass, "admin");

  const sign = (payload) => {
    const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
    const mac = createHmac("sha256", secret).update(body).digest("base64url");
    return body + "." + mac;
  };
  const read = (cookieHeader) => {
    const raw = String(cookieHeader ?? "").split(";").map((c) => c.trim()).find((c) => c.startsWith(COOKIE + "="));
    if (!raw) return null;
    const value = decodeURIComponent(raw.slice(COOKIE.length + 1));
    const [body, mac] = value.split(".");
    if (!body || !mac) return null;
    const expect = createHmac("sha256", secret).update(body).digest("base64url");
    if (mac.length !== expect.length || !timingSafeEqual(Buffer.from(mac), Buffer.from(expect))) return null;
    try {
      const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
      return payload.exp > Date.now() ? payload : null;
    } catch { return null; }
  };

  const sessionOf = (req) => read(req.headers.cookie);

  /** admin 只能看配置、管 AccessKey；super 不限。 */
  const allowed = (role, method, path) => {
    if (role === "super") return true;
    if (role !== "admin") return false;
    if (path.startsWith("/api/access-keys") || path.startsWith("/api/modern/access-keys")) return true;
    if (method === "GET" && path.startsWith("/api/")) return true;
    return false;
  };

  const json = (res, status, body, extraHeaders = {}) => {
    res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extraHeaders });
    res.end(JSON.stringify(body));
  };
  const readBody = async (req) => {
    let raw = "";
    for await (const chunk of req) { raw += chunk; if (raw.length > 64_000) throw new Error("body too large"); }
    const type = String(req.headers["content-type"] ?? "");
    if (type.includes("application/x-www-form-urlencoded")) {
      const params = new URLSearchParams(raw);
      return Object.fromEntries(params.entries());
    }
    try { return raw ? JSON.parse(raw) : {}; } catch { throw new Error("invalid json"); }
  };
  const cookie = (value, maxAge) => COOKIE + "=" + encodeURIComponent(value) + "; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=" + maxAge;

  const loginPage = (message = "") => `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<title>MengBot 聚合控制台 · 登录</title>
<style>
html,body{height:100%;margin:0;font:14px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif;color:#e8efe9;
 background:radial-gradient(1200px 600px at 15% -10%,rgba(47,157,125,.28),transparent 60%),
            radial-gradient(900px 500px at 100% 0%,rgba(23,107,82,.22),transparent 55%),
            linear-gradient(180deg,#0b100e,#0f1512)}
main{max-width:380px;margin:12vh auto;padding:28px 26px;border:1px solid #22302a;border-radius:16px;background:rgba(14,22,18,.86)}
h1{font-size:18px;margin:0 0 4px}
.mark{display:block;margin:0 0 14px;border-radius:18px}.sub{color:#9fb3a8;font-size:12px;margin:0 0 18px}
label{display:block;font-size:12px;color:#9fb3a8;margin:12px 0 6px}
input{width:100%;box-sizing:border-box;padding:9px 10px;border-radius:9px;border:1px solid #2a3a33;background:#121a16;color:#e8efe9}
button{width:100%;margin-top:18px;padding:10px;border:0;border-radius:9px;background:#176b52;color:#fff;font:inherit;cursor:pointer}
button:hover{background:#2f9d7d}.err{color:#ff8f8f;font-size:12px;min-height:16px;margin-top:10px}
.sep{display:flex;align-items:center;gap:10px;margin:18px 0 12px;color:#6f8379;font-size:12px}
.sep::before,.sep::after{content:"";flex:1;height:1px;background:#243029}
a.sso{display:block;text-align:center;padding:10px;border-radius:9px;border:1px solid #2f9d7d;color:#9fe3c9;text-decoration:none;font-weight:600}
a.sso:hover{background:rgba(47,157,125,.12)}
.hint{color:#6f8379;font-size:11px;text-align:center;margin:10px 0 0;line-height:1.5}
.foot{position:fixed;left:0;right:0;bottom:14px;text-align:center;font-size:12px;color:#7d938a}
</style>
<main>
<img class="mark" src="/favicon.svg" alt="MengBot" width="76" height="76">
<h1>MengBot 聚合控制台</h1>
<p class="sub">MengBot 超管 / apikey 管理员登录</p>
<form method="POST" action="/auth/login">
<label>账号</label><input name="username" autocomplete="username" required>
<label>口令</label><input name="password" type="password" autocomplete="current-password" required>
<button type="submit">登录</button>
<div class="err">${message}</div>
</form>
<div class="sep"><span>或</span></div>
<a class="sso" id="sso-link" href="/sso/login" role="button" tabindex="0">用 MengBot 账号登录</a>
<script>
(function () {
  var go = function (event) {
    if (event) event.preventDefault();
    window.location.assign("/sso/login");
  };
  var link = document.getElementById("sso-link");
  if (link) {
    link.addEventListener("click", go);
    link.addEventListener("keydown", function (event) { if (event.key === "Enter" || event.key === " ") go(event); });
  }
})();
</script>
<p class="hint">没有超管口令时，MengBot 账号登录后自动进入会员中心</p>
</main>
<div class="foot">MengBot · apikey.mengbot.com.cn</div></html>`;

  /** 认证与账号管理；返回 true 表示已经处理完这个请求。 */
  async function handle(req, res, url) {
    const path = url.pathname;
    if (path === "/login") {
      if (sessionOf(req)) { res.writeHead(302, { location: "/" }); res.end(); return true; }
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(loginPage());
      return true;
    }
    if (path === "/auth/login" && req.method === "POST") {
      const form = await readBody(req).catch(() => null);
      const username = String(form?.username ?? "").trim();
      const password = String(form?.password ?? "");
      const user = verify(username, password);
      const formPost = String(req.headers["content-type"] ?? "").includes("urlencoded");
      if (!user) {
        if (formPost) {
          res.writeHead(302, { location: "/login?error=1" });
          res.end();
          return true;
        }
        return json(res, 401, { error: "账号或口令不对" }), true;
      }
      const token = sign({ u: user.username, role: user.role, exp: Date.now() + TTL_MS });
      if (formPost) {
        res.writeHead(302, { location: "/", "set-cookie": cookie(token, TTL_MS / 1000) });
        res.end();
        return true;
      }
      return json(res, 200, { ok: true, user }, { "set-cookie": cookie(token, TTL_MS / 1000) }), true;
    }
    if (path === "/auth/logout") {
      return json(res, 200, { ok: true }, { "set-cookie": cookie("", 0) }), true;
    }
    if (path === "/auth/me") {
      const session = sessionOf(req);
      return json(res, session ? 200 : 401, session ? { user: { username: session.u, role: session.role } } : { error: "未登录" }), true;
    }
    if (path === "/auth/users") {
      const session = sessionOf(req);
      if (!session || session.role !== "super") return json(res, 403, { error: "只有超管能管理账号" }), true;
      if (req.method === "GET") {
        return json(res, 200, { users: load().users.map((u) => ({ username: u.username, role: u.role, createdAt: u.createdAt })) }), true;
      }
      if (req.method === "POST") {
        const body = await readBody(req).catch(() => null);
        const username = String(body?.username ?? "").trim();
        const password = String(body?.password ?? "");
        const role = body?.role === "super" ? "super" : "admin";
        if (!/^[a-z0-9._-]{3,32}$/.test(username) || password.length < 8) {
          return json(res, 400, { error: "账号 3–32 位小写字母/数字/._-，口令至少 8 位" }), true;
        }
        if (!addUser(username, password, role)) return json(res, 409, { error: "账号已存在" }), true;
        return json(res, 200, { ok: true, username, role }), true;
      }
    }
    return false;
  }

  /** 放行判定：数据面 /v1 与静态资源不需要登录；控制台与 /api 需要。 */
  function gate(req, url) {
    const path = url.pathname;
    if (path === "/login" || path.startsWith("/auth/")) return { allow: true, inject: false };
    if (path.startsWith("/v1") || path.startsWith("/v1beta") || path === "/health") return { allow: true, inject: false };
    if (path === "/favicon.svg" || path === "/favicon.ico" || path.startsWith("/logo")) return { allow: true, inject: false };
    if (path.startsWith("/assets/") || path === "/theme-bootstrap.js") return { allow: true, inject: false };
    const session = sessionOf(req);
    if (!session) return { allow: false, redirect: "/login" };
    if (path.startsWith("/api/") && !allowed(session.role, req.method, path)) return { allow: false, forbidden: true };
    return { allow: true, inject: true, session };
  }

  return { handle, gate, managementKey };
}