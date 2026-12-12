// 聚合额度的云端动作：已登录账号把套餐换成网关的虚拟钥匙。
//
// 两处入口共用同一套动作：
//   · 浏览器/网页会话：/api/v1/aggregate/{key,usage,rotate}（sessionUser）
//   · 桌面端：/api/cloud/desktop/aggregate/{key,usage,rotate}（omc_ 设备令牌，main 进程代发）
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  AggregateKeyError,
  aggregateEnvFrom,
  aggregateKeyUsage,
  issueAggregateKey,
  revokeAggregateKey,
  type AggregateEnv,
} from "./aggregate-keys.ts";

/** 客户端默认用的模型：DeepSeek 快模型（业主 2026-11-20 决定）。 */
export const AGGREGATE_DEFAULT_MODEL = "mengbot-deepseek-flash";

export interface AggregateUser {
  id: string;
  email: string;
}

export interface AggregateEntitlement {
  plan: string;
  tier?: string;
  status: string;
}

export type AggregateAction = "key" | "usage" | "rotate";

export interface AggregateRouteDeps {
  pool: { query: (...args: any[]) => Promise<{ rows: any[] }> } | null;
  entitlementFor(user: AggregateUser): Promise<AggregateEntitlement>;
  loadKv<T>(pool: NonNullable<AggregateRouteDeps["pool"]>, key: string): Promise<T | null>;
  saveKv(pool: NonNullable<AggregateRouteDeps["pool"]>, key: string, value: unknown): Promise<void>;
  env?: NodeJS.ProcessEnv;
  /** 测试注入用：显式给网关配置（给 null 表示未配置）。生产不传，从 env 读。 */
  aggregateEnv?: AggregateEnv | null;
  /** 客户端用来拼 /v1 的公开地址，如 https://apikey.mengbot.com.cn */
  publicBaseUrl: string;
}

export interface AggregateReply {
  status: number;
  body: Record<string, unknown>;
}

const kvKey = (userId: string) => "aggregate:key:" + userId;

/** 业务档位：订阅给了 tier 就用 tier，否则按 plan 粗分（pro → pro，其余 free）。 */
function tierOf(entitlement: AggregateEntitlement | null | undefined): string {
  if (!entitlement) return "free";
  return entitlement.tier?.trim() || (entitlement.plan === "pro" ? "pro" : "free");
}

function statusFor(error: AggregateKeyError): number {
  if (error.code === "no_plan") return 403;
  if (error.code === "not_configured") return 503;
  if (error.code === "gateway") return 502;
  return 400;
}

export function aggregatePublicBase(publicBaseUrl: string): string {
  return publicBaseUrl.replace(/\/+$/, "");
}

/** 一个动作的全部逻辑，与 HTTP 传输无关：网页会话与桌面端都调它。 */
export async function runAggregateAction(
  action: AggregateAction,
  user: AggregateUser,
  deps: AggregateRouteDeps,
): Promise<AggregateReply> {
  const env = deps.aggregateEnv === undefined ? aggregateEnvFrom(deps.env ?? process.env) : deps.aggregateEnv;
  if (!env) return { status: 503, body: { error: "聚合额度尚未开通（网关未配置）", code: "not_configured" } };

  const stored = deps.pool ? await deps.loadKv<{ version?: number }>(deps.pool, kvKey(user.id)).catch(() => null) : null;
  const version = Number.isSafeInteger(stored?.version) && (stored?.version ?? 0) > 0 ? stored!.version! : 1;

  try {
    if (action === "key") {
      const issued = await issueAggregateKey({ userId: user.id, tier: tierOf(await deps.entitlementFor(user)), version }, env);
      return {
        status: 200,
        body: { baseUrl: aggregatePublicBase(deps.publicBaseUrl), model: AGGREGATE_DEFAULT_MODEL, ...issued, version },
      };
    }
    if (action === "usage") {
      const usage = await aggregateKeyUsage({ userId: user.id, version }, env);
      return { status: 200, body: { ...usage, version } };
    }
    await revokeAggregateKey({ userId: user.id, version }, env);
    const next = version + 1;
    if (deps.pool) await deps.saveKv(deps.pool, kvKey(user.id), { version: next });
    const issued = await issueAggregateKey({ userId: user.id, tier: tierOf(await deps.entitlementFor(user)), version: next }, env);
    return {
      status: 200,
      body: { baseUrl: aggregatePublicBase(deps.publicBaseUrl), model: AGGREGATE_DEFAULT_MODEL, ...issued, version: next },
    };
  } catch (error) {
    if (error instanceof AggregateKeyError) return { status: statusFor(error), body: { error: error.message, code: error.code } };
    throw error;
  }
}

export interface AggregateHttpDeps extends AggregateRouteDeps {
  sessionUser(req: IncomingMessage): Promise<AggregateUser | null>;
  json(res: ServerResponse, status: number, body: unknown): void;
  readBody(req: IncomingMessage, limit?: number): Promise<string>;
}

const ACTIONS: Record<string, AggregateAction> = {
  "/api/v1/aggregate/key": "key",
  "/api/v1/aggregate/usage": "usage",
  "/api/v1/aggregate/rotate": "rotate",
};

export async function handleAggregateRoute(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  deps: AggregateHttpDeps,
): Promise<void> {
  const action = ACTIONS[url.pathname];
  if (!action) {
    deps.json(res, 404, { error: "not found" });
    return;
  }
  const user = await deps.sessionUser(req);
  if (!user) {
    deps.json(res, 401, { error: "请先登录 MengBot 账号", code: "unauthorized" });
    return;
  }
  const expected = action === "usage" ? "GET" : "POST";
  if (req.method !== expected) {
    deps.json(res, 405, { error: "method not allowed" });
    return;
  }
  // 读掉请求体只是为了拒绝格式错误的大包，业务字段目前一个都不用
  await deps.readBody(req).catch(() => "");
  const reply = await runAggregateAction(action, user, deps);
  deps.json(res, reply.status, reply.body);
}
