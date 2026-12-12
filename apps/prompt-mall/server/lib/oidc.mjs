// lib/oidc.mjs —— 标准 OIDC 客户端（authorization_code + PKCE S256 + client_secret_basic）
//
// 与 memory-eternal 的 lib/oidc.js 同一套契约（同一个 IdP：MengBot accounts）：
//   issuer  https://accounts.mengbot.com.cn
//   端点   /auth /token /me /jwks            （根路径，没有 /oidc 前缀）
//   实测   /.well-known/openid-configuration 可直接拉，endpoint 一律以 discovery 为准
//
// 商城这边只做三件事：拼授权 URL、（用 code 换 token）、拿 access_token 拉 userinfo。
// id_token 不强制验签：身份最终以 TLS 上拿到的 userinfo 为准（OIDC Core 允许），省掉 JWKS 轮换。
//
// 为什么要换成 OIDC（不再只靠读 mengbot_session cookie）：
//   cookie 方案赌的是「.mengbot.com.cn 的会话能被我方域读到 + 账号页会回填 next」，
//   两件都不是我方控制的事。OIDC 是我方自己的回调地址拿 code，链路确定，不依赖跨站 cookie。

import { createHash, randomBytes } from 'node:crypto';

const b64url = (input) => Buffer.from(input).toString('base64url');

/** 配置：MENGBOT_OIDC_*（也可写在 config.json 的 oidc 段）。 */
export function readOidcConfig(env = process.env, fileConfig) {
  // 三个来源，按优先级：环境变量（MENGBOT_OIDC_*）→ config.json 的同名键 → camelCase 键
  // 这样部署只配环境变量，本地调试也可以只写 config.json。
  const file = fileConfig && typeof fileConfig === 'object' ? fileConfig : {};
  const pick = (envKey, camelKey, fallback) => String(
    (env && env[envKey]) || file[envKey] || (camelKey ? file[camelKey] : '') || fallback || ''
  ).trim();
  return {
    issuer: pick('MENGBOT_OIDC_ISSUER', 'issuer', 'https://accounts.mengbot.com.cn').replace(/\/+$/, ''),
    clientId: pick('MENGBOT_OIDC_CLIENT_ID', 'clientId', 'prompt-mall-cloud'),
    clientSecret: pick('MENGBOT_OIDC_CLIENT_SECRET', 'clientSecret'),
    // 留空则按请求 Host 推导（见 resolveRedirectUri）
    redirectUri: pick('MENGBOT_OIDC_REDIRECT_URI', 'redirectUri'),
    scope: pick('MENGBOT_OIDC_SCOPE', 'scope', 'openid profile email offline_access'),
    // 把某个 MengBot 邮箱绑定成商城管理员：MengBot 登录即可进 /admin/
    adminEmail: pick('MENGBOT_ADMIN_EMAIL', 'adminEmail').toLowerCase(),
    // 子路径挂载前缀（由 server.mjs 覆盖写入，仅用于拼对外 URL）
    publicBase: '',
  };
}

/** 有没有配齐（缺 client_secret 就当没配：confidential client 必须有）。 */
export function oidcReady(cfg) {
  return !!(cfg && cfg.issuer && cfg.clientId && cfg.clientSecret);
}

/** 回调地址：显式配置优先，否则按当前请求的 Host 推导（本地 http、线上 https）。 */
export function resolveRedirectUri(cfg, req) {
  if (cfg.redirectUri) return cfg.redirectUri;
  // 子路径挂载时，边缘会把真实外部来源放进 X-Public-Origin（内部 Host 只能是回源用的那个域名，
  // 否则 nginx 按 Host 分流会打回自己）。有这个头就以它为准。
  const publicOrigin = String((req && req.headers && req.headers['x-public-origin']) || '').split(',')[0].trim().replace(/\/+$/, '');
  if (publicOrigin) return publicOrigin + String(cfg.publicBase || '').replace(/\/+$/, '') + '/api/auth/oidc/callback';
  const host = String((req && req.headers && (req.headers['x-forwarded-host'] || req.headers.host)) || '').split(',')[0].trim();
  if (!host) return '';
  const proto = String((req.headers['x-forwarded-proto'] || '')).split(',')[0].trim() ||
    (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host) ? 'http' : 'https');
  return proto + '://' + host + String(cfg.publicBase || '').replace(/\/+$/, '') + '/api/auth/oidc/callback';
}

// ---- endpoint 发现（只走 discovery，不硬编码路径） ----
const DISCOVERY_TTL_MS = 60 * 60 * 1000;
const discoveryCache = new Map();

export async function discoverOidc(cfg, { fetchImpl = fetch, now = Date.now(), force = false } = {}) {
  if (!cfg || !cfg.issuer) return { ok: false, error: 'OIDC 未配置 issuer' };
  const hit = discoveryCache.get(cfg.issuer);
  if (!force && hit && now - hit.at < DISCOVERY_TTL_MS) return { ok: true, endpoints: hit.endpoints, cached: true };
  const url = cfg.issuer + '/.well-known/openid-configuration';
  try {
    const r = await fetchImpl(url, { headers: { accept: 'application/json' } });
    if (!r.ok) return { ok: false, error: 'discovery 拉取失败：HTTP ' + r.status };
    const d = await r.json();
    const endpoints = {
      issuer: String(d.issuer || cfg.issuer).replace(/\/+$/, ''),
      authorizationEndpoint: String(d.authorization_endpoint || ''),
      tokenEndpoint: String(d.token_endpoint || ''),
      userinfoEndpoint: String(d.userinfo_endpoint || ''),
      jwksUri: String(d.jwks_uri || ''),
    };
    if (!endpoints.authorizationEndpoint || !endpoints.tokenEndpoint) {
      return { ok: false, error: 'discovery 文档缺少 authorization_endpoint / token_endpoint' };
    }
    discoveryCache.set(cfg.issuer, { at: now, endpoints });
    return { ok: true, endpoints, cached: false };
  } catch (e) {
    return { ok: false, error: 'discovery 连接失败：' + String((e && e.message) || e) };
  }
}

export function clearDiscoveryCache() { discoveryCache.clear(); }

/** 拼授权 URL（必须传 discovery 拿到的 endpoints）。带 PKCE S256 与 nonce。 */
export function buildAuthorizeUrl(cfg, endpoints, { redirectUri, intent: _intent = '', next: _next = '' } = {}) {
  if (!oidcReady(cfg)) return { ok: false, error: 'OIDC 未配置（需要 MENGBOT_OIDC_CLIENT_SECRET）' };
  if (!redirectUri) return { ok: false, error: '缺少 redirect_uri' };
  const authz = endpoints && endpoints.authorizationEndpoint;
  if (!authz) return { ok: false, error: '缺少 authorization_endpoint（先 discovery）' };
  const state = b64url(randomBytes(18));
  const nonce = b64url(randomBytes(18));
  const codeVerifier = b64url(randomBytes(32));
  const challenge = b64url(createHash('sha256').update(codeVerifier).digest());
  const u = new URL(authz);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('client_id', cfg.clientId);
  u.searchParams.set('redirect_uri', redirectUri);
  u.searchParams.set('scope', cfg.scope);
  u.searchParams.set('state', state);
  u.searchParams.set('nonce', nonce);
  u.searchParams.set('code_challenge', challenge);
  u.searchParams.set('code_challenge_method', 'S256');
  return { ok: true, url: u.toString(), state, nonce, codeVerifier, redirectUri };
}

/** code → tokens（client_secret_basic + PKCE verifier）。 */
export async function exchangeCode(cfg, endpoints, { code, codeVerifier, redirectUri, fetchImpl = fetch } = {}) {
  if (!oidcReady(cfg)) return { ok: false, error: 'OIDC 未配置' };
  if (!code) return { ok: false, error: '缺少 code' };
  const tokenUrl = endpoints && endpoints.tokenEndpoint;
  if (!tokenUrl) return { ok: false, error: '缺少 token_endpoint（先 discovery）' };
  const body = new URLSearchParams({ grant_type: 'authorization_code', code: code, redirect_uri: redirectUri || cfg.redirectUri });
  if (codeVerifier) body.set('code_verifier', codeVerifier);
  const headers = {
    'content-type': 'application/x-www-form-urlencoded',
    authorization: 'Basic ' + Buffer.from(cfg.clientId + ':' + cfg.clientSecret).toString('base64'),
  };
  try {
    const r = await fetchImpl(tokenUrl, { method: 'POST', headers: headers, body: body.toString() });
    const d = await r.json().catch(function () { return {}; });
    if (!r.ok || !d.access_token) {
      return { ok: false, error: '换令牌失败：' + (d.error_description || d.error || ('HTTP ' + r.status)) };
    }
    return {
      ok: true,
      accessToken: d.access_token,
      refreshToken: d.refresh_token || '',
      idToken: d.id_token || '',
      expiresIn: Number(d.expires_in) || 0,
      scope: d.scope || cfg.scope,
    };
  } catch (e) {
    return { ok: false, error: '连接 OIDC 失败：' + String((e && e.message) || e) };
  }
}

/** access_token → userinfo（email / sub / name / picture）。 */
export async function fetchUserInfo(cfg, endpoints, accessToken, { fetchImpl = fetch } = {}) {
  if (!oidcReady(cfg)) return { ok: false, error: 'OIDC 未配置' };
  if (!accessToken) return { ok: false, error: '缺少 access_token' };
  const url = endpoints && endpoints.userinfoEndpoint;
  if (!url) return { ok: false, error: 'discovery 未提供 userinfo_endpoint' };
  try {
    const r = await fetchImpl(url, { headers: { authorization: 'Bearer ' + accessToken, accept: 'application/json' } });
    const d = await r.json().catch(function () { return {}; });
    if (!r.ok) return { ok: false, error: '拉取用户信息失败：' + (d.error || ('HTTP ' + r.status)) };
    // 扁平 claims 优先；兼容 { user: {...} } 这种包一层的实现
    const claims = d && d.user && typeof d.user === 'object' ? d.user : d;
    const email = String(claims.email || claims.preferred_username || '').trim().toLowerCase();
    const sub = String(claims.sub || '').trim();
    // 商城按邮箱认人（与旧 cookie 通道一致，老用户不会因为换成 OIDC 而变成另一个人）
    if (!email && !sub) return { ok: false, error: 'userinfo 里没有 email / sub' };
    return {
      ok: true,
      email: email,
      sub: sub,
      name: String(claims.name || claims.preferred_username || '').slice(0, 80),
      picture: String(claims.picture || claims.avatar || claims.avatar_url || '').slice(0, 400),
      roles: [].concat(claims.roles || claims.role || []).map(function (x) { return String(x || ''); }),
      raw: claims,
    };
  } catch (e) {
    return { ok: false, error: '连接 OIDC 失败：' + String((e && e.message) || e) };
  }
}

/** 一回到底：code → tokens → userinfo。 */
export async function completeOidcLogin(cfg, endpoints, { code, codeVerifier, redirectUri, fetchImpl = fetch } = {}) {
  const t = await exchangeCode(cfg, endpoints, { code, codeVerifier, redirectUri, fetchImpl });
  if (!t.ok) return t;
  const u = await fetchUserInfo(cfg, endpoints, t.accessToken, { fetchImpl });
  if (!u.ok) return u;
  return { ok: true, email: u.email, sub: u.sub, name: u.name, picture: u.picture, roles: u.roles, tokens: t };
}

// ---- PKCE verifier 暂存（state → 上下文，5 分钟一次性）----
// 只放内存：进程重启就失效，比落盘安全，也不留台账。
const PENDING_TTL_MS = 5 * 60 * 1000;
const pending = new Map();

function sweep(now) {
  for (const [k, v] of pending) if (now - v.at > PENDING_TTL_MS) pending.delete(k);
}

export function rememberPkce(state, record, now = Date.now()) {
  sweep(now);
  pending.set(String(state), Object.assign({ at: now }, record));
}

/** 取一次即删（防重放）。 */
export function takePkce(state, now = Date.now()) {
  const key = String(state || '');
  const hit = pending.get(key);
  if (!hit) return { ok: false, error: 'state 无效或已过期（请重新发起登录）' };
  pending.delete(key);
  if (now - hit.at > PENDING_TTL_MS) return { ok: false, error: 'state 已过期（超过 5 分钟）' };
  return { ok: true, record: hit };
}

/** 给 MengBot 注册用的客户端条目（贴进 server/pay/oidc.ts 的 clients 数组）。 */
export function oidcClientRegistration({ baseUrl = 'https://prompt.mengbot.com.cn', clientSecret = '<PROMPT_MALL_OIDC_CLIENT_SECRET>', localPort = 8790, clientId = 'prompt-mall-cloud' } = {}) {
  const base = String(baseUrl).replace(/\/+$/, '');
  return {
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uris: [
      base + '/api/auth/oidc/callback',
      'http://127.0.0.1:' + localPort + '/api/auth/oidc/callback',
    ],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'client_secret_basic',
    scope: 'openid profile email offline_access',
  };
}
