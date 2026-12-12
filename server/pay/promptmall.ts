// server/pay/promptmall.ts —— 管理台内置「提示词商城」板块：服务端代理到 prompt-mall 的内部 API。
// 与 market 的做法一致：管理面在 pay，商城只提供数据/文件；跨服务调用用 60 秒签名票，不用长期 token。
import { createHmac, timingSafeEqual } from "node:crypto";

export interface PromptMallConfig {
  /** 内网地址，例如 http://172.19.0.1:8791（nginx 只放行 pay 容器） */
  baseUrl: string;
  /** 与 PAY_ADMIN_SECRET 相同，prompt-mall 用它验签 */
  secret: string;
  /** 票有效期，默认 60 秒 */
  ttlMs?: number;
}

export interface PromptMallActor {
  email?: string;
  role?: string;
  id?: string;
}

function mac(body: string, secret: string): string {
  return createHmac("sha256", secret).update(body).digest("base64url");
}

/** 服务票：同一套 HMAC 算法，额外带 svc/actor 字段，便于商城侧审计“谁在操作”。 */
export function serviceTicket(secret: string, actor: PromptMallActor, ttlMs = 60_000): string {
  const expiresAt = Date.now() + ttlMs;
  const payload = {
    exp: expiresAt,
    role: actor.role || "ops",
    email: actor.email || "",
    sub: actor.id || "",
    version: 0,
    svc: true,
    actor: actor.email || actor.id || "",
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return body + "." + mac(body, secret);
}

export function verifyServiceTicket(value: string, secret: string, now = Date.now()): { ok: boolean; actor?: string; role?: string } {
  if (!value || !secret) return { ok: false };
  const [body, signature] = value.split(".");
  if (!body || !signature) return { ok: false };
  const expected = mac(body, secret);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false };
  let parsed: { exp?: number; role?: string; actor?: string };
  try {
    parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return { ok: false };
  }
  const expiresAt = Number(parsed.exp);
  if (!Number.isFinite(expiresAt) || expiresAt <= now) return { ok: false };
  return { ok: true, actor: parsed.actor || "", role: parsed.role || "" };
}

export interface PromptMallResult<T> {
  status: number;
  body: T | null;
}

export async function promptMallCall<T>(
  config: PromptMallConfig,
  method: "GET" | "POST",
  path: string,
  actor: PromptMallActor,
  body?: unknown,
): Promise<PromptMallResult<T>> {
  const ticket = serviceTicket(config.secret, actor, config.ttlMs);
  const headers: Record<string, string> = {
    "x-promptmall-service": ticket,
    accept: "application/json",
  };
  if (body !== undefined) headers["content-type"] = "application/json";
  // GET 不允许带 body：没传 body 时整个字段都不出现，与显式传 undefined 等价。
  const response = await fetch(config.baseUrl.replace(/\/+$/, "") + path, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  let parsed: T | null = null;
  try {
    parsed = (await response.json()) as T;
  } catch {
    parsed = null;
  }
  return { status: response.status, body: parsed };
}

export function promptMallConfig(env: Record<string, string | undefined>, secret: string): PromptMallConfig {
  return {
    baseUrl: env.PROMPT_MALL_URL || env.PROMPT_MALL_API || "http://172.19.0.1:8791",
    secret,
    ttlMs: Number(env.PROMPT_MALL_TICKET_TTL_MS || 60_000),
  };
}
