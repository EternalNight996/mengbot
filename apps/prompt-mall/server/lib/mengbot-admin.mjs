// lib/mengbot-admin.mjs —— 校验 MengBot 管理台（server/pay/admin-auth.ts）签发的管理员会话。
// 账号体系只有一套：admin_users（pay 侧）。商城不维护独立管理员密码，这里只做签名校验，
// 通过后由调用方映射到本地 role=admin 的映射用户（密码随机、不可登录）。
import { createHmac, timingSafeEqual } from 'node:crypto';

// 007 是最高角色，跨站 SSO 过去也必须认；否则 007 点开商城会被判无权限。
export const ADMIN_ROLES = ['system_007', 'super_admin', 'admin'];

function mac(body, secret) {
  return createHmac('sha256', secret).update(body).digest('base64url');
}

/**
 * @param {string} value  形如 "<base64url(payload)>.<base64url(hmac)>"
 * @param {string} secret PAY_ADMIN_SECRET（与 pay 一致）
 * @returns {{expiresAt:number, role:string, email:string, sub:string, version:number}|null}
 */
export function verifyMengbotSession(value, secret, now = Date.now()) {
  if (typeof value !== 'string' || !secret) return null;
  const [body, signature] = value.split('.');
  if (!body || !signature) return null;
  const expected = mac(body, secret);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  const expiresAt = Number(parsed && parsed.exp);
  if (!Number.isFinite(expiresAt) || expiresAt <= now) return null;
  const role = typeof parsed.role === 'string' && parsed.role ? parsed.role : 'super_admin';
  return {
    expiresAt,
    role,
    email: typeof parsed.email === 'string' ? parsed.email : '',
    sub: typeof parsed.sub === 'string' ? parsed.sub : '',
    version: Number.isFinite(Number(parsed.version)) ? Number(parsed.version) : 0,
  };
}

/**
 * 服务票（pay 管理台代理调用）：同 HMAC 算法，payload 必须带 svc:true。
 * @returns {{ok:boolean, actor?:string, role?:string}}
 */
export function verifyServiceTicket(value, secret, now = Date.now()) {
  if (typeof value !== 'string' || !secret) return { ok: false };
  const [body, signature] = value.split('.');
  if (!body || !signature) return { ok: false };
  const expected = mac(body, secret);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false };
  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return { ok: false };
  }
  if (!parsed || parsed.svc !== true) return { ok: false };
  const expiresAt = Number(parsed.exp);
  if (!Number.isFinite(expiresAt) || expiresAt <= now) return { ok: false };
  return { ok: true, actor: typeof parsed.actor === 'string' ? parsed.actor : '', role: typeof parsed.role === 'string' ? parsed.role : '' };
}

export function isMengbotAdmin(session) {
  return Boolean(session && ADMIN_ROLES.includes(session.role));
}
