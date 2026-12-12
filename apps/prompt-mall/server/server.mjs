#!/usr/bin/env node
// server.mjs —— 开箱商城 API 入口：路由 + 静态托管 + 启动编排
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

import {
  HttpError,
  sendJson,
  sendError,
  readJsonBody,
  getBearerToken,
  readCookie,
  clientIp,
  setCors,
  RateLimiter,
  serveStatic,
} from './lib/http.mjs';
import { signToken, verifyToken, verifyPassword } from './lib/auth.mjs';
import { Store, loadOrCreateSecret } from './lib/db.mjs';
import { verifyMengbotSession, isMengbotAdmin, verifyServiceTicket } from './lib/mengbot-admin.mjs';
import {
  createProject,
  resubmitProject,
  projectView,
  findProject,
  searchPublicProjects,
  listByAuthor,
  searchAdminProjects,
  queue,
  statsOf,
  reviewProject,
  setStatus,
  setVersion,
  setFeatured,
  EVENT_TYPES,
  MAX_ENTRY_BYTES,
  MAX_COVER_BYTES,
} from './lib/projects.mjs';
import { EventHub, postWebhook } from './lib/push.mjs';
import {
  readOidcConfig,
  oidcReady,
  resolveRedirectUri,
  discoverOidc,
  buildAuthorizeUrl,
  rememberPkce,
  takePkce,
  completeOidcLogin,
} from './lib/oidc.mjs';

const SERVER_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(SERVER_DIR, '..');
const WEB_ROOT = resolve(REPO_ROOT, 'web');
const API_VERSION = '1.0';
const JSON_BODY_LIMIT = 6 * 1024 * 1024;

// Load the module's own .env when the process was started without --env-file (manual/rc.local starts).
try { process.loadEnvFile?.(); } catch { /* an explicit environment wins; a missing file is fine */ }

const DEFAULT_CONFIG = {
  port: 8790,
  host: '0.0.0.0',
  siteName: '开箱商城',
  allowOrigin: '*',
  uploadMaxMB: 3,
  admin: { username: 'admin', password: '' },
  webhook: { url: '' },
};

// ---------- 参数与配置 ----------

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg || arg.charAt(0) !== '-') continue;
    const body = arg.replace(/^--?/, '');
    const eq = body.indexOf('=');
    if (eq >= 0) {
      out[body.slice(0, eq)] = body.slice(eq + 1);
      continue;
    }
    const next = argv[i + 1];
    if (next && next.charAt(0) !== '-') {
      out[body] = next;
      i += 1;
    } else {
      out[body] = 'true';
    }
  }
  return out;
}

function pickNumber(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

async function readConfigFile(path) {
  if (!path) return null;
  try {
    const raw = await readFile(path, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') throw new Error('配置必须是 JSON 对象');
    return parsed;
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw new Error('读取配置文件 ' + path + ' 失败：' + err.message);
  }
}

async function loadConfig(args) {
  const config = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
  const configPath = args.config ? resolve(args.config) : join(SERVER_DIR, 'config.json');
  const fileConfig = await readConfigFile(configPath);
  if (fileConfig) {
    Object.assign(config, fileConfig);
    config.admin = Object.assign({}, DEFAULT_CONFIG.admin, fileConfig.admin || {});
    config.webhook = Object.assign({}, DEFAULT_CONFIG.webhook, fileConfig.webhook || {});
  }
  const env = process.env;
  if (env.PORT) config.port = pickNumber(env.PORT, config.port);
  if (env.HOST) config.host = env.HOST;
  if (env.SITE_NAME) config.siteName = env.SITE_NAME;
  if (env.ALLOW_ORIGIN) config.allowOrigin = env.ALLOW_ORIGIN;
  if (env.UPLOAD_MAX_MB) config.uploadMaxMB = pickNumber(env.UPLOAD_MAX_MB, config.uploadMaxMB);
  if (env.ADMIN_USER) config.admin.username = env.ADMIN_USER;
  if (env.ADMIN_PASSWORD) config.admin.password = env.ADMIN_PASSWORD;
  if (env.WEBHOOK_URL) config.webhook.url = env.WEBHOOK_URL;
  if (args.port) config.port = pickNumber(args.port, config.port);
  if (args.host) config.host = args.host;
  config.secret = env.SECRET || config.secret || '';
  // 与 server/pay（admin.mengbot.com.cn）共享：验管理台会话（pay_admin）与 60 秒服务票。
  // 没配就只认商城本地管理员 token，管理台内置面板会拿不到数据（不会误放行）。
  config.mengbotAdminSecret = env.MENGBOT_ADMIN_SECRET || env.PAY_ADMIN_SECRET || config.mengbotAdminSecret || '';
  // MengBot 统一登录（标准 OIDC，与 memory-eternal 同一个 IdP）
  config.oidc = readOidcConfig(env, config.oidc);
  // 子路径挂载前缀（如 /shop）。空串 = 根挂载。
  config.publicBase = String(env.MENGBOT_PUBLIC_BASE || config.publicBase || '').replace(/\/+$/, '');
  config.oidc.publicBase = config.publicBase;
  config.staticRoot = resolve(args.root || env.STATIC_ROOT || WEB_ROOT);
  config.dataDir = resolve(args.data || env.DATA_DIR || join(SERVER_DIR, 'data'));
  config.configPath = configPath;
  return config;
}

// ---------- MengBot 统一登录的一次性票据 ----------
//
// 回调（GET，浏览器跳转）不能把本地 token 放 URL（会进日志、Referrer、历史记录）。
// 所以回调只下发一张 120 秒、一次性、HttpOnly 的票；前端随后 POST /api/auth/mengbot 把票换成 token。
// 票用商城自己的 secret 签 HMAC，且按 jti 记已用（防重放）。

const SSO_TICKET_COOKIE = 'mall_sso';
const SSO_TICKET_TTL_MS = 120 * 1000;
const usedTickets = new Map(); // jti → 过期时间戳

function sweepUsedTickets(now) {
  if (usedTickets.size < 200) return;
  for (const [k, exp] of usedTickets) if (exp <= now) usedTickets.delete(k);
}

function signSsoTicket(claims, secret) {
  const head = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const sig = createHmac('sha256', secret).update(head).digest('base64url');
  return head + '.' + sig;
}

function verifySsoTicket(value, secret, now) {
  if (typeof value !== 'string' || !secret) return null;
  const parts = value.split('.');
  if (parts.length !== 2) return null;
  const expected = createHmac('sha256', secret).update(parts[0]).digest('base64url');
  const a = Buffer.from(parts[1]);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  let claims;
  try {
    claims = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!claims || typeof claims !== 'object') return null;
  if (typeof claims.exp !== 'number' || claims.exp <= now) return null;
  if (!claims.sub || !claims.jti) return null;
  return claims;
}

/** 票据只能用一次：第一次消费成功，之后一律无效。 */
function consumeSsoTicket(jti, exp, now) {
  sweepUsedTickets(now);
  if (!jti || usedTickets.has(jti)) return false;
  usedTickets.set(jti, exp);
  return true;
}

function ssoCookie(value, maxAgeSeconds, secure) {
  return SSO_TICKET_COOKIE + '=' + value + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + maxAgeSeconds + (secure ? '; Secure' : '');
}

// ---------- 通用小工具 ----------

/**
 * 出参里 /uploads/... 是站内绝对路径；同一实例挂在子路径时（market.mengbot.com.cn/shop/）
 * 浏览器会去根目录找文件，所以按请求的 publicBase 加前缀。
 * DB 里永远存规范路径，root 挂载时 publicBase 为空 → 原样返回。
 */
function withPublicBaseUrl(value, base) {
  if (!base) return value;
  if (typeof value === 'string') {
    return value.indexOf('/uploads/') === 0 ? base + value : value;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) value[i] = withPublicBaseUrl(value[i], base);
    return value;
  }
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) value[key] = withPublicBaseUrl(value[key], base);
  }
  return value;
}

function publicUser(user) {
  const view = { id: user.id, username: user.username, role: user.role, createdAt: user.createdAt };
  // Cloud 账号登录的本地用户：把绑定邮箱带出去，前端据此显示「MengBot 账号已连接」
  if (typeof user.mengbotEmail === 'string' && user.mengbotEmail) view.mengbotEmail = user.mengbotEmail;
  return view;
}

function decodeParam(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function guardRate(limiter, key, message) {
  const result = limiter.hit(key);
  if (result.ok) return result;
  const err = new HttpError(429, 'rate_limited', message + '，请 ' + result.retryAfter + ' 秒后再试');
  err.retryAfter = result.retryAfter;
  throw err;
}

function currentUser(ctx, options) {
  const opts = options || {};
  let token = getBearerToken(ctx.req);
  if (!token && opts.allowQuery) token = ctx.url.searchParams.get('token') || '';
  if (!token) return null;
  const payload = verifyToken(token, ctx.secret);
  if (!payload) return null;
  const user = ctx.store.findUserById(payload.sub);
  return user || null;
}

function requireUser(ctx) {
  const user = currentUser(ctx);
  if (!user) throw new HttpError(401, 'unauthorized', '未登录或登录状态已失效，请重新登录');
  return user;
}

// admin.mengbot.com.cn 同域挂载时，浏览器会把管理台会话（pay_admin）一起带过来：
// 用共享密钥验签即可认定管理员，不必再登一次。
function mengbotCookieAdmin(ctx) {
  const secret = ctx.mengbotAdminSecret;
  if (!secret) return null;
  const raw = String(ctx.req.headers.cookie || '');
  let value = '';
  for (const part of raw.split(';')) {
    const pair = part.trim().split('=');
    if (pair[0] === 'pay_admin') { value = decodeURIComponent(pair.slice(1).join('=')); break; }
  }
  if (!value) return null;
  const session = verifyMengbotSession(value, secret);
  if (!session || !isMengbotAdmin(session)) return null;
  return { id: 'mengbot-admin', username: session.email || 'mengbot-admin', role: 'admin', source: 'mengbot-cookie' };
}

// 管理台（pay）服务端代理调用：60 秒服务票，票里带操作人，审计里能看到“谁审的”。
function serviceTicketAdmin(ctx) {
  const raw = String(ctx.req.headers['x-promptmall-service'] || '');
  const result = verifyServiceTicket(raw, ctx.mengbotAdminSecret);
  if (!result.ok) return null;
  return { id: 'mengbot-service', username: result.actor || 'mengbot-service', role: 'admin', source: 'service' };
}

function requireAdmin(ctx, options) {
  const user = currentUser(ctx, options);
  if (user && user.role === 'admin') return user;
  const viaService = serviceTicketAdmin(ctx);
  if (viaService) return viaService;
  const viaCookie = mengbotCookieAdmin(ctx);
  if (viaCookie) return viaCookie;
  if (!user) throw new HttpError(401, 'unauthorized', '未登录或登录状态已失效，请重新登录');
  throw new HttpError(403, 'forbidden', '需要管理员权限');
}

// 登录审计：只记谁、哪条通道、什么时候、什么 IP，不记 token 与密码
async function auditLogin(ctx, info) {
  await ctx.store.appendAudit({
    at: new Date().toISOString(),
    type: 'login',
    channel: info.channel,
    user: info.user && info.user.username ? info.user.username : '',
    role: info.user && info.user.role ? info.user.role : '',
    email: info.email || '',
    ip: ctx.ip,
    ua: String(ctx.req.headers['user-agent'] || '').slice(0, 120),
  });
}


// ---------- MengBot Cloud 账号（身份兑换，不新建账号体系） ----------

// 账号会话在 pay 上（api.mengbot.com.cn 只挂 /api/v1），用 Bearer 直连 /api/auth/me。
// The MengBot site domain this mall lives under. One value derives the account page and the pay API, so hosting
// the mall on mengbot.com.cn never sends a person to the ICP-filing domain, which has no A record.
const MENGBOT_SITE_DOMAIN = (process.env.MB_SITE_DOMAIN || 'mengbot.com.cn').replace(/^[a-z]+:\/\//, '').replace(/\/.*$/, '');
const MENGBOT_API_BASE = (process.env.MENGBOT_API_BASE || ('https://pay.' + MENGBOT_SITE_DOMAIN)).replace(/\/+$/, '');
// The MengBot account page on the same domain tree as this mall: hosting the mall on mengbot.com.cn must not send
// a person to the ICP-filing domain, which has no A record.
const MENGBOT_ACCOUNT_URL = (process.env.MENGBOT_ACCOUNT_URL || ('https://cloud.' + MENGBOT_SITE_DOMAIN + '/account')).replace(/\/+$/, '');
const MENGBOT_SESSION_COOKIE = 'mengbot_session';
const MENGBOT_TIMEOUT_MS = 6000;
const MENGBOT_USERNAME_MAX = 19; // 留给冲突后缀的 4 位 hash
const USERNAME_ALLOWED_RE = /[^\p{L}\p{N}_.-]/gu;

/**
 * 用浏览器带过来的 mengbot_session 换 MengBot 账号身份。
 * 401 → 会话失效 / 没登录；连不上或 5xx → 503。绝不静默放行。
 */
async function fetchMengbotProfile(sessionToken) {
  let res;
  try {
    res = await fetch(MENGBOT_API_BASE + '/api/auth/me', {
      method: 'GET',
      headers: { authorization: 'Bearer ' + sessionToken, accept: 'application/json' },
      signal: AbortSignal.timeout(MENGBOT_TIMEOUT_MS),
    });
  } catch {
    throw new HttpError(503, 'mengbot_unreachable', '暂时连不上 MengBot 账号服务，请稍后再试');
  }
  if (res.status === 401 || res.status === 403) {
    throw new HttpError(401, 'mengbot_session_invalid', 'MengBot 登录状态已失效，请重新登录（' + MENGBOT_ACCOUNT_URL + '）');
  }
  if (!res.ok) {
    throw new HttpError(503, 'mengbot_unreachable', 'MengBot 账号服务返回 ' + res.status + '，请稍后再试');
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  const profile = data && data.user ? data.user : data;
  const email = profile && typeof profile.email === 'string' ? profile.email.trim().toLowerCase() : '';
  const name = profile && typeof profile.name === 'string' ? profile.name.trim() : '';
  if (!email) throw new HttpError(502, 'mengbot_no_email', 'MengBot 账号没有返回邮箱，暂时无法识别身份');
  return { email: email, name: name };
}

/** email 的 local part 清洗成本地用户名；重名时追加 4 位 hash（总长 ≤ 24） */
function usernameFromEmail(store, email) {
  const local = String(email).split('@')[0] || 'mengbot';
  let base = local.normalize('NFKC').replace(USERNAME_ALLOWED_RE, '').slice(0, MENGBOT_USERNAME_MAX);
  while (base.length < 3) base = base + '0';
  if (!store.findUserByName(base)) return base;
  const digest = createHash('sha1').update(String(email)).digest('hex');
  for (let i = 0; i < 6; i += 1) {
    const tail = i === 0 ? digest.slice(0, 4) : digest.slice(0, 3) + i;
    const candidate = base.slice(0, MENGBOT_USERNAME_MAX) + '_' + tail;
    if (!store.findUserByName(candidate)) return candidate;
  }
  return base.slice(0, 15) + '_' + digest.slice(0, 8);
}

// ---------- 路由表 ----------

const ROUTES = [];

function route(method, pattern, handler, options) {
  ROUTES.push({ method: method, pattern: pattern, handler: handler, raw: !!(options && options.raw) });
}

// 账号：商城前台只有一条登录通道——MengBot 账号（见下面的 /api/auth/mengbot）。
// 旧的自助注册已经关闭：本地不再产生普通用户，避免同一站出现两套身份。
route('POST', /^\/api\/auth\/register$/, function (_ctx) {
  throw new HttpError(410, 'mengbot_only', '商城已改由 MengBot 账号统一登录，不再支持本地注册（' + MENGBOT_ACCOUNT_URL + '）');
});

// 本地账号密码只保留给商城自己的管理员（/admin/ 的登录门）。
// 普通用户走 MengBot 账号；这里直接挡回去并说明去哪里登录，不做“用户名或密码错误”的误导提示。
route('POST', /^\/api\/auth\/login$/, async function (ctx) {
  guardRate(ctx.limiter.auth, 'ip:' + ctx.ip, '登录尝试过于频繁');
  const body = await readJsonBody(ctx.req, 64 * 1024);
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!username || !password) throw new HttpError(400, 'missing_field', '请填写用户名与密码');
  const user = ctx.store.findUserByName(username);
  if (!user) throw new HttpError(401, 'invalid_credentials', '用户名或密码错误');
  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok) throw new HttpError(401, 'invalid_credentials', '用户名或密码错误');
  if (user.role !== 'admin') {
    throw new HttpError(403, 'mengbot_only', '商城前台已改为 MengBot 账号登录，请用 MengBot 账号进入（' + MENGBOT_ACCOUNT_URL + '）');
  }
  const token = signToken({ sub: user.id, role: user.role, username: user.username }, ctx.secret);
  await auditLogin(ctx, { channel: 'local-admin', user: user, email: '' });
  return { status: 200, body: { token: token, user: publicUser(user) } };
});

route('GET', /^\/api\/auth\/me$/, function (ctx) {
  const user = requireUser(ctx);
  return { status: 200, body: { user: publicUser(user) } };
});

// 谁在访问：本地 token 优先，其次管理台同域会话（/prompt/ 挂在 admin 域下时已经登录）
route('GET', /^\/api\/auth\/session$/, function (ctx) {
  const user = currentUser(ctx);
  if (user) return { status: 200, body: { ok: true, user: publicUser(user), source: 'local' } };
  const admin = mengbotCookieAdmin(ctx);
  if (admin) return { status: 200, body: { ok: true, user: { id: admin.id, username: admin.username, role: 'admin' }, source: 'mengbot-cookie' } };
  return { status: 200, body: { ok: false, user: null } };
});

// MengBot 管理台单点登录：pay 侧签发的管理员会话换成本地 token。
// 身份源只有 admin_users 一套；这里落一条映射用户（密码随机、不可本地登录），角色固定 admin。
route('POST', /^\/api\/auth\/sso$/, async function (ctx) {
  guardRate(ctx.limiter.auth, 'ip:' + ctx.ip, '登录尝试过于频繁');
  const body = await readJsonBody(ctx.req, 64 * 1024);
  const raw = typeof body.token === 'string' ? body.token.trim() : '';
  const session = verifyMengbotSession(raw, ctx.mengbotAdminSecret);
  if (!session) throw new HttpError(401, 'invalid_sso', 'MengBot 管理台会话无效或已过期，请重新登录');
  if (!isMengbotAdmin(session)) throw new HttpError(403, 'forbidden', '只有 MengBot 管理员可以进入管理端');
  const mappedName = 'mengbot-admin';
  let user = ctx.store.findUserByName(mappedName);
  if (!user) {
    user = await ctx.store.createUser({ username: mappedName, password: randomBytes(24).toString('hex'), role: 'admin' });
    ctx.log('MengBot 管理员映射用户已创建：' + (session.email || session.sub || 'admin'));
  } else if (user.role !== 'admin') {
    user.role = 'admin';
  }
  await ctx.store.save();
  const token = signToken({ sub: user.id, role: user.role, username: user.username }, ctx.secret);
  await auditLogin(ctx, { channel: 'mengbot-sso', user: user, email: session.email || '' });
  return { status: 200, body: { token: token, user: publicUser(user), source: 'mengbot', admin: { email: session.email, role: session.role } } };
});


// 用 MengBot Cloud 账号换发商城本地会话：不新建账号体系、不设本地密码。
// 流程：浏览器带上 .mengbot.com.cn 的 mengbot_session → 服务端问 pay /api/auth/me → 按邮箱找/建本地用户 → 签发 token
route('POST', /^\/api\/auth\/mengbot$/, async function (ctx) {
  // 这里不是口令校验，是「拿 Cookie 问一次身份」——用独立的宽松额度，别和密码登录抢配额
  guardRate(ctx.limiter.mengbotPoll, 'mengbot:' + ctx.ip, '登录状态检查过于频繁');

  // ① 优先认标准 OIDC 一次性票据（回调下发的那张），消费即作废
  const now = Date.now();
  const ticket = readCookie(ctx.req, SSO_TICKET_COOKIE);
  if (ticket) {
    const claims = verifySsoTicket(ticket, ctx.secret, now);
    if (claims && consumeSsoTicket(claims.jti, claims.exp, now)) {
      const ticketUser = ctx.store.findUserById(claims.sub);
      if (ticketUser) {
        const tk = signToken({ sub: ticketUser.id, role: ticketUser.role, username: ticketUser.username }, ctx.secret);
        ctx.log('MengBot OIDC 登录：' + (claims.email || ticketUser.username) + ' → ' + ticketUser.username);
        await auditLogin(ctx, { channel: 'mengbot-oidc', user: ticketUser, email: claims.email || '' });
        return {
          status: 200,
          body: {
            token: tk,
            user: publicUser(ticketUser),
            mengbot: { email: claims.email || ticketUser.mengbotEmail || '', name: claims.name || '' },
            source: 'mengbot-oidc',
          },
          // 票据已经用掉，立刻清掉，别让它留在浏览器里
          headers: { 'set-cookie': ssoCookie('', 0, false) },
        };
      }
    }
    // 票无效/过期/已用过：不猜，回落到 cookie 通道，让前端拿到明确的 401
  }

  // ② 回退：浏览器里 .mengbot.com.cn 的会话 Cookie（老链路，桌面端与同域场景仍在用）
  const sessionToken = readCookie(ctx.req, MENGBOT_SESSION_COOKIE);
  if (!sessionToken) {
    throw new HttpError(401, 'mengbot_no_session', '请先用 MengBot 账号登录（' + MENGBOT_ACCOUNT_URL + '）');
  }
  const profile = await fetchMengbotProfile(sessionToken);
  let user = ctx.store.findUserByMengbotEmail(profile.email);
  let created = false;
  if (!user) {
    user = await ctx.store.createUser({
      username: usernameFromEmail(ctx.store, profile.email),
      role: 'user',
      mengbotEmail: profile.email,
    });
    created = true;
    await ctx.store.save();
  }
  const token = signToken({ sub: user.id, role: user.role, username: user.username }, ctx.secret);
  ctx.log((created ? 'MengBot 账号首次登录，已建本地用户：' : 'MengBot 账号登录：') + profile.email + ' → ' + user.username);
  await auditLogin(ctx, { channel: created ? 'mengbot-first' : 'mengbot', user: user, email: profile.email });
  return { status: 200, body: { token: token, user: publicUser(user), mengbot: { email: profile.email, name: profile.name } } };
});

// ---------- MengBot 统一登录：标准 OIDC（authorization_code + PKCE S256）----------
//
// 与 memory-eternal 同一套对接方式、同一个 IdP（accounts.mengbot.com.cn）：
//   start  → 302 到 {issuer}/auth（带 client_id / redirect_uri / scope / state / nonce / PKCE）
//   callback → 校验 state（一次性）→ code 换 token → /me 取身份 → 按邮箱找/建本地用户
//           → 下发 120 秒一次性票据 Cookie → 302 回站内
//   /api/auth/mengbot → 票据换本地 token（见上）
//
// 好处：整条链路的成败都在我方自己的回调地址上，不再依赖「.mengbot.com.cn 的 Cookie 能不能被本站读到」。

const OIDC_INTENTS = ['home', 'submit', 'mine', 'admin'];

function pickIntent(raw) {
  const value = String(raw || '').trim().toLowerCase();
  return OIDC_INTENTS.indexOf(value) >= 0 ? value : 'home';
}

route('GET', /^\/api\/auth\/methods$/, function (ctx) {
  const oidc = ctx.config.oidc || {};
  return {
    status: 200,
    body: {
      // 前端据此决定「整页跳 OIDC」还是「回退到读 Cookie」
      oidc: oidcReady(oidc),
      issuer: oidc.issuer || '',
      cookie: true,
      accountUrl: MENGBOT_ACCOUNT_URL,
    },
  };
});

route('GET', /^\/api\/auth\/oidc\/start$/, async function (ctx) {
  guardRate(ctx.limiter.mengbotPoll, 'oidc-start:' + ctx.ip, '登录发起过于频繁');
  const oidc = ctx.config.oidc || {};
  if (!oidcReady(oidc)) {
    throw new HttpError(503, 'oidc_not_configured', '还没配置 MengBot 统一登录（需要 MENGBOT_OIDC_CLIENT_SECRET）');
  }
  const intent = pickIntent(ctx.url.searchParams.get('intent'));
  const redirectUri = resolveRedirectUri(Object.assign({}, oidc, { publicBase: ctx.publicBase, publicOrigin: ctx.publicOrigin }), ctx.req);
  const disc = await discoverOidc(oidc);
  if (!disc.ok) throw new HttpError(503, 'oidc_unreachable', '暂时连不上 MengBot 账号服务：' + disc.error);
  const built = buildAuthorizeUrl(oidc, disc.endpoints, { redirectUri: redirectUri, intent: intent });
  if (!built.ok) throw new HttpError(503, 'oidc_not_configured', built.error);
  rememberPkce(built.state, { codeVerifier: built.codeVerifier, redirectUri: built.redirectUri, intent: intent });
  ctx.log('MengBot OIDC 发起登录：intent=' + intent);
  return { status: 302, headers: { location: built.url }, body: { ok: true, location: built.url } };
});

route('GET', /^\/api\/auth\/oidc\/callback$/, async function (ctx) {
  const oidc = ctx.config.oidc || {};
  const state = String(ctx.url.searchParams.get('state') || '');
  const code = String(ctx.url.searchParams.get('code') || '');
  const providerError = String(ctx.url.searchParams.get('error') || '');
  const consumed = takePkce(state);
  const intent = consumed.ok ? String(consumed.record.intent || 'home') : 'home';
  const back = intent === 'admin' ? '/admin/' : '/';

  // 无论成败都回到站内并把原因带回去——用户在账号页点了取消，也不能看到白页
  const bail = function (code2, message) {
    const qs = '?from=cloud&login_error=' + encodeURIComponent(code2) + (message ? '&login_error_text=' + encodeURIComponent(String(message).slice(0, 160)) : '');
    ctx.log('MengBot OIDC 回调失败：' + code2 + (message ? ' / ' + message : ''));
    return { status: 302, headers: { location: back + qs }, body: { ok: false, error: code2 } };
  };

  if (providerError) return bail(providerError, ctx.url.searchParams.get('error_description'));
  if (!consumed.ok) return bail('bad_state', consumed.error);
  if (!code) return bail('missing_code', '授权回调没有带 code');

  const disc = await discoverOidc(oidc);
  if (!disc.ok) return bail('oidc_unreachable', disc.error);
  const done = await completeOidcLogin(oidc, disc.endpoints, {
    code: code,
    codeVerifier: consumed.record.codeVerifier,
    redirectUri: consumed.record.redirectUri,
  });
  if (!done.ok) return bail('oidc_failed', done.error);

  const email = String(done.email || '').toLowerCase();
  let user = email ? ctx.store.findUserByMengbotEmail(email) : null;
  let created = false;
  if (!user) {
    user = await ctx.store.createUser({
      username: usernameFromEmail(ctx.store, email || (done.sub + '@mengbot')),
      role: 'user',
      mengbotEmail: email,
    });
    created = true;
  }
  // 绑定成管理员：MENGBOT_ADMIN_EMAIL 命中就提权（老用户也一并纠正）
  const adminEmail = String((oidc && oidc.adminEmail) || '').toLowerCase();
  if (adminEmail && email && email === adminEmail && user.role !== 'admin') {
    user.role = 'admin';
  }
  await ctx.store.save();

  const now = Date.now();
  const claims = {
    sub: user.id,
    email: email,
    name: done.name || '',
    jti: randomBytes(12).toString('base64url'),
    exp: now + SSO_TICKET_TTL_MS,
  };
  const secure = /^https:/i.test(consumed.record.redirectUri || '');
  ctx.log((created ? 'MengBot OIDC 首次登录，已建本地用户：' : 'MengBot OIDC 登录：') + email + ' → ' + user.username);
  return {
    status: 302,
    headers: {
      location: back + '?from=cloud&login_intent=' + intent,
      'set-cookie': ssoCookie(signSsoTicket(claims, ctx.secret), Math.floor(SSO_TICKET_TTL_MS / 1000), secure),
    },
    body: { ok: true },
  };
});

// 健康探测（无需鉴权，前端探测云端可用性）
route('GET', /^\/api\/health$/, function (ctx) {
  const counts = statsOf(ctx.store);
  return {
    status: 200,
    body: {
      ok: true,
      name: 'mengbot-prompt-mall',
      version: API_VERSION,
      time: Date.now(),
      counts: { pending: counts.pending, published: counts.published, users: counts.users },
    },
  };
});

// 公开作品列表（检索见 lib/projects.mjs 的 searchPublicProjects）
// q=模糊词 tag=精确标签 model=精确/包含模型名 type=精确类型 author=作者 id 或名字
// limit=每页条数（默认 20，最大 50） offset=起始偏移；一个检索参数都不带时返回全部，保持旧行为。
route('GET', /^\/api\/projects$/, function (ctx) {
  const params = ctx.url.searchParams;
  const page = searchPublicProjects(ctx.store, {
    q: params.get('q') || '',
    tag: params.get('tag') || '',
    model: params.get('model') || '',
    type: params.get('type') || '',
    author: params.get('author') || '',
    limit: params.get('limit') || '',
    offset: params.get('offset') || '',
  });
  return { status: 200, body: { items: page.items, total: page.total } };
});

// 我的投稿（含全部状态）
route('GET', /^\/api\/me\/projects$/, function (ctx) {
  const user = requireUser(ctx);
  const items = listByAuthor(ctx.store, user.id);
  return { status: 200, body: { items: items } };
});

// 投稿
route('POST', /^\/api\/projects$/, async function (ctx) {
  const user = requireUser(ctx);
  guardRate(ctx.limiter.submit, 'user:' + user.id + ':submit', '投稿过于频繁');
  const body = await readJsonBody(ctx.req, JSON_BODY_LIMIT);
  const uploadMax = pickNumber(ctx.config.uploadMaxMB, 3) * 1024 * 1024;
  const project = await createProject({
    store: ctx.store,
    user: user,
    body: body,
    entryMaxBytes: Math.min(MAX_ENTRY_BYTES, uploadMax),
    coverMaxBytes: Math.min(MAX_COVER_BYTES, uploadMax),
  });
  await emitEvent(ctx, EVENT_TYPES.pending, project, { actor: user, note: '' });
  ctx.log('新投稿：' + project.title + '（作者 ' + user.username + '）');
  return { status: 200, body: { project: projectView(project) } };
});

// 重新投稿：被驳回 / 已下架的作品改完再交一次（只有作者本人能改自己的）
route('POST', /^\/api\/projects\/([^/]+)\/resubmit$/, async function (ctx) {
  const user = requireUser(ctx);
  guardRate(ctx.limiter.submit, 'user:' + user.id + ':submit', '投稿过于频繁');
  const project = findProject(ctx.store, ctx.params[0]);
  if (!project) throw new HttpError(404, 'not_found', '作品不存在');
  const ownerId = project.ownerId || (project.author && project.author.id) || '';
  if (ownerId !== user.id && user.role !== 'admin') throw new HttpError(403, 'forbidden', '只能重新投稿自己的作品');
  const body = await readJsonBody(ctx.req, JSON_BODY_LIMIT);
  const uploadMax = pickNumber(ctx.config.uploadMaxMB, 3) * 1024 * 1024;
  const updated = await resubmitProject({
    store: ctx.store,
    project: project,
    user: user,
    body: body,
    entryMaxBytes: Math.min(MAX_ENTRY_BYTES, uploadMax),
    coverMaxBytes: Math.min(MAX_COVER_BYTES, uploadMax),
  });
  await emitEvent(ctx, EVENT_TYPES.pending, updated, { actor: user, note: '' });
  ctx.log('重新投稿：' + updated.title + '（作者 ' + user.username + '）');
  return { status: 200, body: { project: projectView(updated) } };
});

// 单个作品
route('GET', /^\/api\/projects\/([^/]+)$/, function (ctx) {
  const id = ctx.params[0];
  const project = findProject(ctx.store, id);
  if (!project) throw new HttpError(404, 'not_found', '作品不存在');
  if (project.status !== 'published') {
    const user = currentUser(ctx);
    const isOwner = user && (user.id === project.ownerId || (project.author && user.id === project.author.id));
    const isAdmin = user && user.role === 'admin';
    if (!isOwner && !isAdmin) throw new HttpError(403, 'forbidden', '该作品尚未公开');
  }
  return { status: 200, body: { project: projectView(project) } };
});

// 管理端：待审队列
route('GET', /^\/api\/admin\/queue$/, function (ctx) {
  requireAdmin(ctx);
  const items = queue(ctx.store);
  return { status: 200, body: { items: items } };
});

// 管理端：作品列表（状态 + 关键词 + 标签 + 模型 + 分页，与应用商城管理台同一套参数）
route('GET', /^\/api\/admin\/projects$/, function (ctx) {
  requireAdmin(ctx);
  const params = ctx.url.searchParams;
  const page = searchAdminProjects(ctx.store, {
    status: params.get('status') || 'all',
    q: params.get('q') || '',
    tag: params.get('tag') || '',
    model: params.get('model') || '',
    sort: params.get('sort') || '',
    order: params.get('order') || '',
    page: params.get('page') || '',
    pageSize: params.get('pageSize') || '',
  });
  return { status: 200, body: page };
});

// 管理端：统计
route('GET', /^\/api\/admin\/stats$/, function (ctx) {
  requireAdmin(ctx);
  return { status: 200, body: statsOf(ctx.store) };
});

// 管理端：审核
route('POST', /^\/api\/admin\/projects\/([^/]+)\/review$/, async function (ctx) {
  const admin = requireAdmin(ctx);
  const project = findProject(ctx.store, ctx.params[0]);
  if (!project) throw new HttpError(404, 'not_found', '作品不存在');
  const body = await readJsonBody(ctx.req, 64 * 1024);
  const result = reviewProject(ctx.store, project, body.decision, body.note, admin);
  await ctx.store.save();
  await emitEvent(ctx, result.eventType, project, { actor: admin, note: project.note });
  ctx.log('审核' + (body.decision === 'approve' ? '通过' : '驳回') + '：' + project.title + '（管理员 ' + admin.username + '）');
  return { status: 200, body: { project: projectView(project) } };
});

// 管理端：上架 / 下架
route('POST', /^\/api\/admin\/projects\/([^/]+)\/status$/, async function (ctx) {
  const admin = requireAdmin(ctx);
  const project = findProject(ctx.store, ctx.params[0]);
  if (!project) throw new HttpError(404, 'not_found', '作品不存在');
  const body = await readJsonBody(ctx.req, 64 * 1024);
  const result = setStatus(ctx.store, project, body.status);
  await ctx.store.save();
  await emitEvent(ctx, result.eventType, project, { actor: admin, note: '' });
  ctx.log('状态变更（' + body.status + '）：' + project.title + '（管理员 ' + admin.username + '）');
  return { status: 200, body: { project: projectView(project) } };
});

// 管理端：推荐位（与应用商城同名字段，前台按 featured 排最前）
route('POST', /^\/api\/admin\/projects\/([^/]+)\/featured$/, async function (ctx) {
  const admin = requireAdmin(ctx);
  const project = findProject(ctx.store, ctx.params[0]);
  if (!project) throw new HttpError(404, 'not_found', '作品不存在');
  const body = await readJsonBody(ctx.req, 64 * 1024);
  if (typeof body.featured !== 'boolean') throw new HttpError(400, 'invalid_featured', 'featured 必须是布尔值');
  const result = setFeatured(project, body.featured);
  await ctx.store.save();
  await emitEvent(ctx, result.eventType, project, { actor: admin, note: body.featured ? '加入推荐位' : '移出推荐位' });
  ctx.log('推荐位' + (body.featured ? '开启' : '关闭') + '：' + project.title + '（管理员 ' + admin.username + '）');
  return { status: 200, body: { project: projectView(project) } };
});

// 管理端：版本号（与应用商城一致，前台详情里显示 v<version>）
route('POST', /^\/api\/admin\/projects\/([^/]+)\/version$/, async function (ctx) {
  const admin = requireAdmin(ctx);
  const project = findProject(ctx.store, ctx.params[0]);
  if (!project) throw new HttpError(404, 'not_found', '作品不存在');
  const body = await readJsonBody(ctx.req, 64 * 1024);
  const versioned = setVersion(project, body.version);
  await ctx.store.save();
  await emitEvent(ctx, versioned.eventType, project, { actor: admin, note: '版本 → ' + (project.version || '（清空）') });
  return { status: 200, body: { project: projectView(project) } };
});

// 管理端：最近操作（audit.log 的尾部，新的在前）
route('GET', /^\/api\/admin\/audit$/, async function (ctx) {
  requireAdmin(ctx);
  const limit = Math.min(200, Math.max(1, Number(ctx.url.searchParams.get('limit')) || 50));
  const family = String(ctx.url.searchParams.get('type') || '').trim();
  let items = await readAuditTail(ctx.store, family ? limit * 4 : limit);
  if (family === 'project') items = items.filter(function (item) { return String(item.type || '').indexOf('project.') === 0; });
  else if (family === 'login') items = items.filter(function (item) { return String(item.type || '') === 'login'; });
  return { status: 200, body: { items: items.slice(0, limit) } };
});

// 管理端：SSE 事件流（支持 ?token= 与 Authorization）
route('GET', /^\/api\/admin\/events$/, function (ctx) {
  const admin = requireAdmin(ctx, { allowQuery: true });
  ctx.hub.attach(ctx.req, ctx.res, { userId: admin.id, username: admin.username });
  return null;
}, { raw: true });

// 审计日志尾部：JSONL 逐行，坏行跳过（进程被杀时最后一行可能是半行）
async function readAuditTail(store, limit) {
  let raw = '';
  try {
    raw = await readFile(store.auditPath, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
  const lines = raw.split('\n');
  const items = [];
  for (let i = lines.length - 1; i >= 0 && items.length < limit; i -= 1) {
    const line = lines[i].trim();
    if (!line) continue;
    try {
      items.push(JSON.parse(line));
    } catch {
      // 半行或历史脏数据：跳过，不让一条坏记录把整页审核记录带崩
    }
  }
  return items;
}

// ---------- 事件推送 ----------

async function emitEvent(ctx, eventType, project, meta) {
  const view = projectView(project);
  const event = { type: eventType, project: view, at: Math.floor(Date.now() / 1000) };
  const delivered = ctx.hub.broadcast(event);
  await ctx.store.appendAudit({
    at: new Date().toISOString(),
    type: eventType,
    projectId: project.id,
    title: project.title,
    status: project.status,
    by: meta && meta.actor ? meta.actor.username : '',
    note: meta && meta.note ? meta.note : '',
    sseClients: delivered,
  });
  const url = ctx.config.webhook && ctx.config.webhook.url;
  if (url) {
    postWebhook({ url: url, eventType: eventType, project: view }).then(function (result) {
      if (result && result.ok) {
        ctx.log('[webhook] 推送成功 ' + eventType);
      } else if (result && !result.skipped) {
        console.error('[webhook] 推送失败：' + (result.error || ('HTTP ' + result.status)));
      }
    }).catch(function (err) {
      console.error('[webhook] 推送异常：' + err.message);
    });
  }
  return event;
}

// ---------- 静态托管 ----------

const HIDDEN_PREFIXES = ['server'];

function isBlockedStaticPath(pathname) {
  const segments = pathname.split('/').filter(Boolean);
  if (segments.length === 0) return false;
  if (HIDDEN_PREFIXES.indexOf(segments[0]) >= 0) return true;
  for (const segment of segments) {
    if (segment.charAt(0) === '.') return true;
  }
  return false;
}

async function handleStatic(ctx) {
  const req = ctx.req;
  const res = ctx.res;
  const pathname = ctx.pathname;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    throw new HttpError(405, 'method_not_allowed', '该资源只支持 GET / HEAD');
  }
  if (pathname === '/uploads' || pathname.indexOf('/uploads/') === 0) {
    const rel = pathname.slice('/uploads'.length) || '/';
    const served = await serveStatic(req, res, {
      rootDir: ctx.store.uploadsDir,
      relPath: rel,
      cacheControl: 'public, max-age=300',
    });
    if (!served) throw new HttpError(404, 'not_found', '文件不存在');
    return null;
  }
  if (isBlockedStaticPath(pathname)) {
    throw new HttpError(404, 'not_found', '页面不存在');
  }
  const served = await serveStatic(req, res, {
    rootDir: ctx.config.staticRoot,
    relPath: pathname,
    cacheControl: 'public, max-age=60',
  });
  if (!served) throw new HttpError(404, 'not_found', '页面不存在：' + pathname);
  return null;
}

// ---------- 服务实例 ----------

function buildContext(req, res, config, store, hub, limiters, secret, ip) {
  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch {
    throw new HttpError(400, 'bad_request', '请求地址不合法');
  }
  return {
    req: req,
    res: res,
    url: url,
    pathname: url.pathname,
    method: req.method,
    params: [],
    config: config,
    store: store,
    hub: hub,
    limiter: limiters,
    secret: secret,
    // 子路径挂载前缀：Caddy 的 handle_path 已经把 /shop 剥掉，后端看不到它，
    // 所以由边缘通过 X-Public-Base 头告诉我们要不要给对外 URL 加前缀。
    publicBase: String(req.headers['x-public-base'] || config.publicBase || '').replace(/\/+$/, ''),
    // 边缘回源时 Host 会被改写成 prompt.mengbot.com.cn，真实对外来源靠这个头带进来
    publicOrigin: String(req.headers['x-public-origin'] || '').replace(/\/+$/, ''),
    // 与 pay 共享的管理台密钥；空串时服务票 / pay_admin cookie 两条通道自动失效
    mengbotAdminSecret: config.mengbotAdminSecret || '',
    ip: ip,
    log: function (message) {
      console.log('[api] ' + message);
    },
  };
}

async function dispatchApi(ctx) {
  for (const entry of ROUTES) {
    if (entry.method !== ctx.method) continue;
    const match = entry.pattern.exec(ctx.pathname);
    if (!match) continue;
    ctx.params = match.slice(1).map(decodeParam);
    const result = await entry.handler(ctx);
    if (entry.raw) return null;
    return result;
  }
  throw new HttpError(404, 'not_found', '接口不存在：' + ctx.method + ' ' + ctx.pathname);
}

export async function createMarketServer(options) {
  const config = options.config;
  const store = options.store;
  const secret = options.secret;
  const hub = options.hub || new EventHub();
  const limiters = options.limiters || createLimiters();

  const handler = async function (req, res) {
    const started = Date.now();
    const ip = clientIp(req);
    let ctx = null;
    try {
      ctx = buildContext(req, res, config, store, hub, limiters, secret, ip);
      setCors(req, res, config.allowOrigin);

      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'access-control-allow-origin': config.allowOrigin || '*',
          'access-control-allow-headers': 'authorization, content-type, x-requested-with',
          'access-control-allow-methods': 'GET, POST, OPTIONS',
          'access-control-max-age': '86400',
        });
        res.end();
        return;
      }

      let result = null;
      if (ctx.pathname === '/api' || ctx.pathname.indexOf('/api/') === 0) {
        result = await dispatchApi(ctx);
      } else {
        result = await handleStatic(ctx);
      }
      if (result && !res.headersSent) {
        sendJson(res, result.status || 200, withPublicBaseUrl(result.body || {}, ctx ? ctx.publicBase : ''), result.headers || null);
      } else if (!res.headersSent) {
        res.end();
      }
    } catch (err) {
      if (res.headersSent) {
        try { res.end(); } catch { /* 忽略 */ }
        return;
      }
      if (err instanceof HttpError) {
        const headers = err.retryAfter ? { 'retry-after': String(err.retryAfter) } : null;
        sendError(res, err.status, err.code, err.message, headers);
      } else {
        console.error('[error] ' + (err && err.stack ? err.stack : err));
        sendError(res, 500, 'internal_error', '服务器内部错误，请稍后重试');
      }
    } finally {
      const isApi = req.url && req.url.indexOf('/api/') >= 0;
      if (isApi || res.statusCode >= 400) {
        const ms = Date.now() - started;
        console.log('[http] ' + req.method + ' ' + (ctx ? ctx.pathname : req.url) + ' ' + res.statusCode + ' ' + ms + 'ms');
      }
    }
  };

  const server = createServer(function (req, res) {
    handler(req, res).catch(function (err) {
      console.error('[fatal] 请求处理异常：' + (err && err.stack ? err.stack : err));
      if (!res.headersSent) sendError(res, 500, 'internal_error', '服务器内部错误，请稍后重试');
      else res.end();
    });
  });

  server.on('clientError', function (err, socket) {
    if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
  });

  return { server: server, hub: hub, limiters: limiters };
}

export function createLimiters() {
  return {
    // 口令类登录 / 注册：每 IP 每 10 分钟 20 次（防撞库）
    auth: new RateLimiter({ limit: 20, windowMs: 10 * 60 * 1000 }),
    // MengBot 会话换取 / 轮询（POST /api/auth/mengbot）：前端登录小窗每 4 秒确认一次，
    // 额度必须够「开窗 → 输入邮箱 → 收验证码 → 登录成功」整段流程，否则用户登录成功也换不到 token。
    mengbotPoll: new RateLimiter({ limit: 300, windowMs: 10 * 60 * 1000 }),
    // 投稿：每用户每小时 10 次
    submit: new RateLimiter({ limit: 10, windowMs: 60 * 60 * 1000 }),
  };
}

async function ensureAdmin(store, config) {
  const hasAdmin = store.data.users.some(function (user) { return user.role === 'admin'; });
  if (hasAdmin) return null;
  const baseName = config.admin.username || 'admin';
  let password = config.admin.password || '';
  let generated = false;
  if (!password) {
    password = randomBytes(9).toString('base64url');
    generated = true;
  }
  let username = baseName;
  let index = 1;
  while (store.findUserByName(username)) {
    username = baseName + index;
    index += 1;
  }
  const user = await store.createUser({ username: username, password: password, role: 'admin' });
  await store.save();
  if (generated) {
    const note = [
      '初始管理员账号：' + username,
      '初始密码：' + password,
      '生成时间：' + new Date().toISOString(),
      '登录后台后请通过 ADMIN_PASSWORD 环境变量修改密码，并删除本文件。',
      '',
    ].join('\n');
    await writeFile(join(store.logsDir, 'admin-init.txt'), note, 'utf8');
    console.warn('[auth] 已自动生成管理员密码，见 data/logs/admin-init.txt');
  } else {
    console.log('[auth] 已创建管理员账号：' + username);
  }
  return user;
}

function printUsage() {
  console.log('开箱商城 API');
  console.log('用法：node server/server.mjs [选项]');
  console.log('  --port <端口>    监听端口，默认 8790（也可用 PORT）');
  console.log('  --host <地址>    监听地址，默认 0.0.0.0');
  console.log('  --root <目录>    静态根目录，默认仓库根目录');
  console.log('  --data <目录>    数据目录，默认 server/data');
  console.log('  --config <文件>  配置文件路径，默认 server/config.json');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || args.h) {
    printUsage();
    return;
  }
  const config = await loadConfig(args);
  const store = new Store(config.dataDir);
  const init = await store.init();
  const secret = await loadOrCreateSecret(config.dataDir, config.secret || process.env.SECRET || '');
  await ensureAdmin(store, config);

  const app = await createMarketServer({ config: config, store: store, secret: secret });

  await new Promise(function (done, fail) {
    app.server.once('error', fail);
    app.server.listen(config.port, config.host, function () { done(); });
  });

  console.log('');
  console.log('  开箱商城 API 已启动');
  console.log('  监听地址：http://' + config.host + ':' + config.port);
  console.log('  静态根目录：' + config.staticRoot);
  console.log('  数据目录：' + config.dataDir);
  console.log('  数据库：' + (init.fresh ? '新建' : '已加载') + '，用户 ' + store.data.users.length + ' 个，作品 ' + store.data.projects.length + ' 个');
  console.log('  管理端事件流：/api/admin/events');
  console.log('  MengBot 账号登录：' + (config.mengbotAdminSecret ? '已配置管理台共享密钥（服务票/SSO 可用）' : '仅本地管理员 token（未配 MENGBOT_ADMIN_SECRET）'));
  console.log('');

  let closing = false;
  const shutdown = function (signal) {
    if (closing) return;
    closing = true;
    console.log('[server] 收到 ' + signal + '，正在关闭……');
    app.hub.closeAll();
    app.server.close(function () {
      console.log('[server] 已停止');
      process.exit(0);
    });
    setTimeout(function () { process.exit(0); }, 3000).unref();
  };
  process.on('SIGINT', function () { shutdown('SIGINT'); });
  process.on('SIGTERM', function () { shutdown('SIGTERM'); });
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (invokedDirectly) {
  main().catch(function (err) {
    console.error('[启动失败] ' + (err && err.stack ? err.stack : err));
    process.exit(1);
  });
}
