// Self-hosted OIDC Provider on top of the Cloud users table. Mounted under /oidc so the existing
// pay/admin routes on the same host keep working. The Provider is a Koa app; server.ts forwards /oidc/* here.
import { createRequire } from "node:module";
import { siteUrl } from "../runtime/site-domain.ts";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Pool } from "pg";
import { AUTHORIZE_HTML, DEVICE_CONFIRM_HTML, LOGIN_HTML, SUCCESS_HTML } from "./oidc-pages.ts";
import { withBrandIcon } from "./brand-icon.ts";
import { encryptClientSecret, ensureOidcClientsSchema, listOidcClients, loadProviderClients } from "./oidc-clients.ts";
import { forwardedClientIp, hitRateLimit } from "./rate-limit.ts";

// The brand mark ships inside the page as a data URI (see brand-icon.ts): the Cloud host routes only the
// interaction paths here, so /icon.png would render as a broken image. Filled once per template, not per request.
const LOGIN_PAGE = withBrandIcon(LOGIN_HTML);
const DEVICE_CONFIRM_PAGE = withBrandIcon(DEVICE_CONFIRM_HTML);
const AUTHORIZE_PAGE = withBrandIcon(AUTHORIZE_HTML);
const SUCCESS_PAGE = withBrandIcon(SUCCESS_HTML);

const require = createRequire(import.meta.url);
const oidcModule = require("oidc-provider");
const Provider = oidcModule.default ?? oidcModule;

const ISSUER = (process.env.OIDC_ISSUER || siteUrl("accounts")).replace(/\/+$/, "");
/** 外部集成方的 client_secret；未配置时不注册该客户端（默认关闭，避免半配置状态）。 */
const memoryEternalClientSecret = process.env.MEMORY_ETERNAL_CLIENT_SECRET?.trim() || "";

async function loadJwks(pool: Pool) {
  await pool.query("create table if not exists oidc_keys (id text primary key, jwk jsonb not null, created_at timestamptz not null default now())");
  const existing = await pool.query("select jwk from oidc_keys where id = 'default'");
  if (existing.rows[0]?.jwk) return { keys: [existing.rows[0].jwk] };
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const key = privateKey.export({ format: "jwk" }) as Record<string, unknown>;
  const jwk = { ...key, kid: randomBytes(12).toString("base64url"), alg: "RS256", use: "sig" };
  await pool.query("insert into oidc_keys (id, jwk) values ('default', $1) on conflict (id) do nothing", [jwk]);
  const saved = await pool.query("select jwk from oidc_keys where id = 'default'");
  return { keys: [saved.rows[0]?.jwk ?? jwk] };
}

class OidcAdapter {
  name: string;
  pool: Pool;
  constructor(name: string, pool: Pool) { this.name = name; this.pool = pool; }

  async upsert(id: string, payload: Record<string, unknown>, expiresIn: number) {
    const expiresAt = expiresIn ? new Date(Date.now() + expiresIn * 1000) : null;
    await this.pool.query(
      "insert into oidc_payloads (model,id,payload,grant_id,user_code,uid,expires_at) values ($1,$2,$3,$4,$5,$6,$7) on conflict (model,id) do update set payload=excluded.payload, grant_id=excluded.grant_id, user_code=excluded.user_code, uid=excluded.uid, expires_at=excluded.expires_at, consumed_at=null",
      [this.name, id, payload, (payload.grantId as string) ?? null, (payload.userCode as string) ?? null, (payload.uid as string) ?? null, expiresAt],
    );
  }
  async find(id: string) {
    const result = await this.pool.query("select payload from oidc_payloads where model=$1 and id=$2 and consumed_at is null and (expires_at is null or expires_at > now())", [this.name, id]);
    return result.rows[0]?.payload ?? undefined;
  }
  async findByUid(uid: string) {
    const result = await this.pool.query("select payload from oidc_payloads where model=$1 and uid=$2 and consumed_at is null and (expires_at is null or expires_at > now()) order by expires_at desc nulls last limit 1", [this.name, uid]);
    return result.rows[0]?.payload ?? undefined;
  }
  async findByUserCode(userCode: string) {
    const result = await this.pool.query("select payload from oidc_payloads where model=$1 and user_code=$2 and consumed_at is null and (expires_at is null or expires_at > now()) order by expires_at desc nulls last limit 1", [this.name, userCode]);
    return result.rows[0]?.payload ?? undefined;
  }
  async consume(id: string) {
    await this.pool.query("update oidc_payloads set consumed_at=now() where model=$1 and id=$2", [this.name, id]);
  }
  async destroy(id: string) {
    await this.pool.query("delete from oidc_payloads where model=$1 and id=$2", [this.name, id]);
  }
  async revokeByGrantId(grantId: string) {
    await this.pool.query("delete from oidc_payloads where model=$1 and grant_id=$2", [this.name, grantId]);
  }
}

export interface OidcOptions {
  pool: Pool;
  adminSecret: string;
  cookieKeys: string[];
  /** 加密外部厂商 client_secret 的主密钥（env: OIDC_CLIENT_SECRET_KEY）。 */
  clientSecretKey?: string;
  redisUrl?: string;
}

export async function createOidc({ pool, adminSecret, cookieKeys, clientSecretKey }: OidcOptions) {
  await pool.query("create table if not exists oidc_payloads (model text not null, id text not null, payload jsonb not null, grant_id text, user_code text, uid text, expires_at timestamptz, consumed_at timestamptz, primary key(model,id))");
  await pool.query("create index if not exists oidc_payloads_grant_idx on oidc_payloads (grant_id)");
  await pool.query("create index if not exists oidc_payloads_uid_idx on oidc_payloads (uid)");
  await pool.query("create index if not exists oidc_payloads_user_code_idx on oidc_payloads (user_code)");

  // 一次性迁移：env 里配置过的 memory-eternal-cloud 写进表，之后由后台管理。
  await ensureOidcClientsSchema(pool);
  if (memoryEternalClientSecret) {
    const existing = await listOidcClients(pool);
    if (!existing.some((client) => client.clientId === "memory-eternal-cloud")) {
      await pool.query(
        "insert into oidc_clients (client_id, name, secret_enc, redirect_uris, scopes) values ($1,$2,$3,$4,$5) on conflict (client_id) do nothing",
        [
          "memory-eternal-cloud",
          "memory-eternal-cloud",
          encryptClientSecret(clientSecretKey || adminSecret, memoryEternalClientSecret),
          [
            siteUrl("mem", "/memory-eternal/api/cloud/auth/callback"),
            "http://127.0.0.1:7999/memory-eternal/api/cloud/auth/callback",
          ],
          ["openid", "profile", "email", "offline_access"],
        ],
      );
      console.log("[oidc] migrated env client memory-eternal-cloud into oidc_clients");
    }
  }

  const adapter = (name: string) => new OidcAdapter(name, pool);
  const provider = new Provider(ISSUER, {
    // oidc-provider 默认的 renderError 只打一句 NOTICE，真正原因（invalid_client / 重定向不一致 /
    // 缺 scope）全被吞掉，线上只能看到一个 500 页面。这里把错误本身打进日志，页面仍然给一句人话。
    renderError: async (ctx: any, out: any, error: any) => {
      console.error("[oidc] render error", {
        name: error?.name, message: error?.message, error: error?.error,
        description: error?.error_description, status: error?.status, statusCode: error?.statusCode,
        url: ctx?.request?.url, out,
        stack: String(error?.stack ?? "").split("\n").slice(0, 5).join(" | "),
      });
      ctx.type = "html";
      ctx.body = '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>登录暂时不可用</title>' +
        '<body style="font:16px/1.6 system-ui;padding:40px"><h1 style="font-size:20px">登录暂时不可用</h1>' +
        '<p style="color:#666">认证服务出了问题，请稍后重试。如果反复出现，请联系管理员。</p></body></html>';
    },
    adapter,
    proxy: true,
    jwks: await loadJwks(pool),
    cookies: {
      keys: cookieKeys,
      long: { secure: true, sameSite: "lax", httpOnly: true },
      short: { secure: true, sameSite: "lax", httpOnly: true },
    },
    clients: [
      {
        client_id: "admin",
        client_secret: adminSecret,
        redirect_uris: [siteUrl("admin", "/auth/callback"), siteUrl("pay", "/auth/callback"), "http://127.0.0.1:8788/auth/callback"],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "client_secret_basic",
        scope: "openid profile email",
      },
      {
        client_id: "desktop",
        token_endpoint_auth_method: "none",
        grant_types: ["urn:ietf:params:oauth:grant-type:device_code", "refresh_token"],
        response_types: [],
        scope: "openid profile email offline_access",
      },
      // 外部厂商的客户端来自 oidc_clients 表（后台可增删改，多家共用同一套框架）。
      ...(await loadProviderClients(pool, clientSecretKey || adminSecret)),
    ],
    features: {
      devInteractions: { enabled: false },
      // 注意：这两个回调是 Koa 中间件风格，必须写 ctx.body；只 return 字符串会被忽略，
      // 表现就是「确认页空白 / 授权完跳到 not found」（v9 的默认实现同样是 ctx.body = ...）。
      deviceFlow: {
        enabled: true,
        async userCodeInputSource(ctx: any, _form: string, _out?: string, err?: any) {
          // 没有拿到授权码时显示输入框 + 提交按钮（同样自己拼，避免 provider 模板在移动端缺按钮）。
          const action = ctx.oidc.urlFor("code_verification");
          const secret = ctx.oidc.session?.state?.secret ?? "";
          const message = err ? '<p class="notice">授权码无效或已过期，请回到应用重新获取。</p>' : "";
          const form =
            message +
            '<form method="post" action="' + escapeHtml(action) + '">' +
            '<input type="hidden" name="xsrf" value="' + escapeHtml(String(secret)) + '">' +
            '<dl><div><dt>授权码</dt><dd>' +
            '<input name="user_code" inputmode="text" autocomplete="one-time-code" placeholder="XXXX-XXXX" style="width:100%;height:42px;border-radius:10px;border:1px solid #33363d;background:#15171b;color:#f4f4f5;padding:0 12px;font-family:ui-monospace,monospace;letter-spacing:.12em">' +
            "</dd></div></dl>" +
            '<button class="primary" type="submit" name="confirm" value="yes">继续</button>' +
            "</form>";
          ctx.status = 200;
          ctx.type = "html";
          ctx.body = deviceConfirmPage(form, {
            client: "一个应用",
            device: String(ctx.get?.("user-agent") || "未知设备"),
            code: "",
            account: "未登录",
          });
        },
        // 关键：确认页必须由人点一次「允许」。已登录也不自动放行，否则任何能触发
        // /device 的入口都能静默拿到账号授权（物理接触或 CSRF 都成立）。
        async userCodeConfirmSource(ctx: any, _form: string, client: any, deviceInfo: any, userCode: string) {
          const accountId = String(ctx.oidc?.session?.accountId || "");
          const row = accountId ? (await pool.query("select email from users where id=$1", [accountId])).rows[0] : undefined;
          // 自己拼表单：不依赖 provider 的 form 片段，按钮一定在页面上（手机端尤其重要）。
          const action = ctx.oidc.urlFor("code_verification");
          const secret = ctx.oidc.session?.state?.secret ?? "";
          const form =
            '<form method="post" action="' + escapeHtml(action) + '">' +
            '<input type="hidden" name="xsrf" value="' + escapeHtml(String(secret)) + '">' +
            '<input type="hidden" name="user_code" value="' + escapeHtml(String(userCode || "")) + '">' +
            '<button class="primary" type="submit" name="confirm" value="yes">允许此应用登录</button>' +
            '<button class="ghost" type="submit" name="abort" value="yes">取消</button>' +
            "</form>";
          ctx.status = 200;
          ctx.type = "html";
          ctx.body = deviceConfirmPage(form, {
            client: String(client?.clientName || client?.clientId || "一个应用"),
            device: String(deviceInfo?.ua || "未知设备"),
            code: String(userCode || ""),
            account: row ? String(row.email) : "未登录（登录后会回到这一步再确认）",
          });
        },
        async successSource(ctx: any) {
          const accountId = String(ctx.oidc?.session?.accountId || "");
          const row = accountId ? (await pool.query("select email from users where id=$1", [accountId])).rows[0] : undefined;
          // 判别来源：DeviceInfo 的 UA（device/auth 时记录），退化到当前请求 UA。
          // 不能对所有来源都放 mengbot:// —— 第三方（DSH 插件 / 网页）打开会跳到 MengBot 客户端。
          const deviceUa = String(ctx.oidc?.deviceCode?.deviceInfo?.ua || "");
          const ua = deviceUa || String(ctx.get?.("user-agent") || "");
          // 关键：客户端走的是 Node http，UA 就是字面量 "node"，按 UA 里有没有 mengbot 判断永远不成立。
          // 真正的判据是 client_id：只有 MengBot 客户端注册了 desktop 这个公共客户端。
          const clientId = String(
            ctx.oidc?.deviceCode?.params?.client_id ?? ctx.oidc?.params?.client_id ?? ctx.oidc?.client?.clientId ?? "",
          );
          const isMengbot = clientId === "desktop" || /mengbot/i.test(ua);
          const isDsh = /electron|dsh-app|dsh/i.test(ua);
          // 成功后自动试一次 mengbot:// —— 浏览器可能拦（没有用户手势），所以按钮必须保留。
          // 2.5 秒还没跳走就提示「客户端可能已关闭」，避免人对着空白页发愣。
          const back = isMengbot
            ? '<a class="primary" href="mengbot://cloud" id="mbBack">返回 MengBot 客户端</a>' +
              '<p class="hint" id="mbFallback" style="display:none">没有自动打开？客户端可能已经关闭，请先启动 MengBot 再点上面这个按钮。</p>' +
              '<script>(function(){var f=document.getElementById("mbFallback");' +
              'var t=setTimeout(function(){if(f)f.style.display=""},2500);' +
              'document.addEventListener("visibilitychange",function(){if(document.hidden)clearTimeout(t)});' +
              'try{location.href="mengbot://cloud"}catch(e){}})();</script>'
            : isDsh
              ? '<p class="hint">已授权，可以关闭此页回到 DSH 里的插件。</p>'
              : '<p class="hint">已授权，可以关闭此页回到你的应用。</p>';
          ctx.type = "html";
          const lead = isMengbot
            ? "MengBot Cloud 已授权，请在下方回到客户端。"
            : isDsh
              ? "已授权，正在等待插件完成登录，稍后会自动关闭此页。"
              : "已授权，稍后会自动关闭此页。";
          ctx.body = SUCCESS_PAGE
            .replace("{{ACCOUNT}}", escapeHtml(String(row?.email || "你的 Cloud 账号")))
            .replace("{{BACK}}", back)
            .replace("{{LEAD}}", lead);
        },
      },
      revocation: { enabled: true },
      introspection: { enabled: true },
    },
    claims: {
      // 商户身份随 openid 一起下发：接入方靠它决定「显示商户功能还是个人订阅」。
      openid: ["sub", "merchant_id", "merchant_role", "merchant_features"],
      profile: ["name"],
      email: ["email", "email_verified"],
    },
    ttl: {
      AccessToken: 15 * 60,
      IdToken: 15 * 60,
      RefreshToken: 30 * 24 * 60 * 60,
      AuthorizationCode: 60,
      DeviceCode: 10 * 60,
    },
    async findAccount(_ctx: unknown, id: string) {
      const result = await pool.query("select id,email,name from users where id=$1 and disabled=false", [id]);
      const user = result.rows[0] as { id: string; email: string; name?: string } | undefined;
      if (!user) return undefined;
      // 商户归属：一个账号同一时刻只归属一个商户（管理员或成员）；没有记录就不返回这些 claim。
      const member = await pool.query(
        "select merchant_id, role from merchant_members where lower(email) = lower($1) limit 1",
        [user.email],
      );
      const row = member.rows[0] as { merchant_id: string; role: string } | undefined;
      const merchantFeatures = row ? (row.role === "admin" ? ["accounts", "billing", "quota"] : []) : undefined;
      return {
        accountId: user.id,
        async claims() {
          return {
            sub: user.id,
            email: user.email,
            email_verified: true,
            name: user.name || user.email,
            ...(row ? { merchant_id: row.merchant_id, merchant_role: row.role, merchant_features: merchantFeatures } : {}),
          };
        },
      };
    },
    interactions: {
      url: (_ctx: unknown, interaction: { uid: string }) => "/interaction/" + interaction.uid,
    },
  });
  provider.proxy = true;
  // A fresh Session created before the device POST has no exp yet; the provider's ensureSessionSave calls
  // persist() on it anyway, which throws. Save it once instead of failing the approval step.
  const sessionProto = (provider as any).Session?.prototype;
  if (sessionProto && typeof sessionProto.persist === "function") {
    const originalPersist = sessionProto.persist;
    sessionProto.persist = function patchedPersist(this: { exp?: number; save: (ttl: number) => Promise<unknown> }) {
      if (typeof this.exp !== "number") return this.save(60 * 60);
      return originalPersist.call(this);
    };
  }
  return provider;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char] as string));
}

function loginPage({ error, email = "", keepPassword = true }: { error?: string; email?: string; keepPassword?: boolean }): string {
  return LOGIN_PAGE
    .replaceAll("{{ERROR_CLASS}}", error ? "" : "hidden")
    .replace("{{ERROR}}", error ? escapeHtml(error) : "")
    .replace("{{EMAIL}}", escapeHtml(email))
    .replace("{{KEEP}}", keepPassword ? "checked" : "");
}

function deviceConfirmPage(
  form: string,
  detail: { client?: string; device?: string; code?: string; account?: string } = {},
): string {
  return DEVICE_CONFIRM_PAGE
    .replace("{{FORM}}", form)
    .replace("{{CLIENT}}", escapeHtml(detail.client || "一个应用"))
    .replace("{{DEVICE}}", escapeHtml(detail.device || "未知设备"))
    .replace("{{CODE}}", escapeHtml(detail.code || ""))
    .replace("{{ACCOUNT}}", escapeHtml(detail.account || "未登录"));
}

function authorizePage({ client, account, scopes, error }: { client: string; account: string; scopes: string[]; error?: string }): string {
  return AUTHORIZE_PAGE
    .replace("{{CLIENT}}", escapeHtml(client))
    .replace("{{ACCOUNT}}", escapeHtml(account))
    .replace("{{ERROR}}", error ? '<p class="error" role="alert">' + escapeHtml(error) + '</p>' : "")
    .replace("{{SCOPES}}", scopes.map((scope) => '<li><span class="dot"></span>' + escapeHtml(scope) + '</li>').join(""));
}

function readForm(req: IncomingMessage): Promise<URLSearchParams> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(new URLSearchParams(Buffer.concat(chunks).toString("utf8"))));
    req.on("error", reject);
  });
}

/**
 * The OIDC provider's own pages, sharing the Cloud's one session.
 *
 * `currentUser` reads the same session cookie /account and /cloud/desktop sign in with: when it resolves, a visitor is
 * already signed in, so the device (or consent) step continues instead of asking for the password a second time.
 */
export async function handleOidcInteraction(provider: any, req: IncomingMessage, res: ServerResponse, pool: Pool,
  verifyPassword: (password: string, stored: string) => boolean, currentUser?: () => Promise<{ id: string } | null>) {
  const details = await provider.interactionDetails(req, res);
  if (details.prompt?.name === "consent") {
    const info = details.prompt.details || {};
    const accountId = String(details.session?.accountId || "");
    const accountRow = accountId ? (await pool.query("select email from users where id=$1", [accountId])).rows[0] : undefined;
    const account = String(accountRow?.email || accountId || "当前 Cloud 账号");
    const clientId = String(details.params?.client_id || "");
    const client = clientId === "desktop" ? "MengBot 客户端" : clientId === "admin" ? "MengBot 管理端" : clientId || "MengBot";
    const scopes = String(details.params?.scope || info.missingOIDCScope?.join(" ") || "openid profile email").split(/\s+/).filter(Boolean)
      .map((scope: string) => scope === "openid" ? "验证你的身份" : scope === "profile" ? "读取昵称和头像" : scope === "email" ? "读取邮箱地址" : scope);
    if (req.method === "GET") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(authorizePage({ client, account, scopes }));
      return;
    }
    const form = await readForm(req);
    if (form.get("decision") !== "allow") {
      await provider.interactionFinished(req, res, { error: "access_denied", error_description: "用户取消了授权" }, { mergeWithLastSubmission: false });
      return;
    }
    const grant = details.grantId
      ? await provider.Grant.find(details.grantId)
      : new provider.Grant({ accountId: details.session.accountId, clientId: details.params.client_id });
    if (info.missingOIDCScope) grant.addOIDCScope(info.missingOIDCScope.join(" "));
    if (info.missingOIDCClaims) grant.addOIDCClaims(info.missingOIDCClaims);
    const grantId = await grant.save();
    await provider.interactionFinished(req, res, { consent: { grantId } }, { mergeWithLastSubmission: true });
    return;
  }
  if (req.method === "GET") {
    // Signed in already (the account page or an earlier device): finish the login prompt with that session, so the
    // person lands on the confirmation instead of a second copy of the login form.
    const known = await currentUser?.().catch(() => null);
    if (known) {
      try {
        await provider.interactionFinished(req, res, { login: { accountId: known.id, amr: ["pwd"], ts: Math.floor(Date.now() / 1000) } }, { mergeWithLastSubmission: false });
        return;
      } catch { /* an unfinished interaction still gets the form below */ }
    }
    if (res.headersSent) return;
    // One sign-in for the whole Cloud: /account owns the login form, so an unsigned-in visitor is sent there and comes
    // back to this same interaction. Rendering a second form here is what made the provider look like a second product.
    const interactionPath = new URL(req.url || "/", "http://localhost").pathname +
      (new URL(req.url || "/", "http://localhost").search || "");
    res.writeHead(302, { location: "/account?next=" + encodeURIComponent(interactionPath), "cache-control": "no-store" });
    res.end();
    return;
  }
  const body = await new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
  const form = new URLSearchParams(body);
  const email = String(form.get("email") || "").trim().toLowerCase();
  const password = String(form.get("password") || "");
  const keepPassword = form.get("keep_password") === "1";
  // This POST is the provider's own sign-in form, not /api/auth/login: without its own limiter the console password
  // could be brute-forced through the interaction endpoint. Key by account (unspoofable) and by the last proxy hop.
  const clientIp = forwardedClientIp(req.headers, String(req.socket?.remoteAddress ?? ""));
  const byAccount = hitRateLimit("oidc-login-account", email || "(blank)", 10, 15 * 60_000);
  const byIp = hitRateLimit("oidc-login-ip", clientIp, 40, 15 * 60_000);
  if (!byAccount.ok || !byIp.ok) {
    res.writeHead(429, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "retry-after": String(Math.max(byAccount.retryAfter, byIp.retryAfter)),
    });
    res.end(loginPage({ error: "尝试次数过多，请稍后再试。", email, keepPassword }));
    return;
  }
  const found = await pool.query("select id,email,password_hash,disabled from users where lower(email)=$1", [email]);
  const user = found.rows[0] as { id: string; email: string; password_hash: string; disabled: boolean } | undefined;
  if (!user || user.disabled || !verifyPassword(password, user.password_hash)) {
    res.writeHead(401, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    res.end(loginPage({ error: "邮箱或密码不正确，请重新输入。", email, keepPassword }));
    return;
  }
  await pool.query("update users set password_login_enabled=$2 where id=$1", [user.id, keepPassword]);
  if (!keepPassword) await pool.query("update user_sessions set revoked=true where user_id=$1", [user.id]);
  await provider.interactionFinished(req, res, {
    login: { accountId: user.id, amr: ["pwd"], ts: Math.floor(Date.now() / 1000) },
  }, { mergeWithLastSubmission: false });
}
