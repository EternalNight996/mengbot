// 聚合网关（gpt-load）的虚拟钥匙：云端按账号发一把 AccessKey，额度用 cost_limit_rules 表达。
//
// 设计取舍（换到 gpt-load 后的对应关系）：
//   · 钥匙值仍由 HMAC(secret, 账号ID:版本号) 推导，发钥匙时把明文交给 gpt-load 的 `key` 字段，
//     服务端不存明文；轮换 = 版本号 +1，先删旧再发新；
//   · 额度：gpt-load 没有 max_budget，用两条 cost_limit_rules 表达「总额 + 30 天周期」，单位美元（¥ ÷ rate）；
//   · 管理端只用 management key（Authorization: Bearer <auth.key>），只出现在云端到网关这条链路上。
import { createHash, createHmac, randomUUID } from "node:crypto";
import { USD_TO_CNY_FALLBACK, cnyFromUsd } from "../../shared/model-price.ts";

/** 客户端可选的模型别名（gpt-load 侧按 group 放行，这里只用于展示与文档）。 */
export const AGGREGATE_MODELS = [
  "mengbot-deepseek-flash",
  "mengbot-deepseek-pro",
  "mengbot-hunyuan",
  "mengbot-hunyuan-flash",
] as const;

/** 默认套餐档位 → 每月额度，**人民币**（个人 ¥30、团队每座 ¥50、Max ¥150；商户与免费档不开放）。 */
export const DEFAULT_AGGREGATE_BUDGETS: Readonly<Record<string, number>> = {
  personal: 30,
  pro: 30,
  team: 50,
  team_pro: 50,
  max: 150,
  merchant: 0,
  merchant_pro: 0,
  memory_basic: 0,
  memory_pro: 0,
};

/** 一笔聚合额度的有效期：30 天，与套餐计费周期一致。 */
export const BUDGET_DURATION_DAYS = 30;
const PERIOD_SECONDS = BUDGET_DURATION_DAYS * 24 * 60 * 60;

export class AggregateKeyError extends Error {
  readonly code: "not_configured" | "no_plan" | "gateway" | "bad_response";
  constructor(message: string, code: "not_configured" | "no_plan" | "gateway" | "bad_response") {
    super(message);
    this.code = code;
    this.name = "AggregateKeyError";
  }
}

export interface AggregateEnv {
  /** gpt-load 管理地址，如 http://127.0.0.1:3001（只在内网可达）。 */
  adminUrl: string;
  /** gpt-load 管理密钥（/app/data/auth.key），只走服务端到网关这条链路。 */
  authKey: string;
  /** 客户钥匙挂靠的组 id（tokenhub 组 = 1）。 */
  groupId: number;
  /** 推导钥匙值的服务端密钥；换掉它等于让所有已发钥匙失效。 */
  keySecret: string;
  budgets?: Readonly<Record<string, number>>;
  /** 人民币 → 美元汇率，只用于换算网关的 limit_usd；界面与合同一律人民币。 */
  rate?: number;
  fetchImpl?: typeof fetch;
}

/** 套餐档位对应的每月额度，人民币元。 */
export function budgetForTier(tier: string | undefined | null, budgets: Readonly<Record<string, number>> = DEFAULT_AGGREGATE_BUDGETS): number {
  if (!tier) return 0;
  const value = budgets[tier] ?? 0;
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** 一账号一把：name 由账号 ID 哈希得到，便于网关侧对账，也不泄露账号 ID。 */
export function aliasFor(userId: string): string {
  return "mb-" + createHash("sha256").update("aggregate:" + userId).digest("hex").slice(0, 16);
}

/** 钥匙值：HMAC(secret, "账号:版本")，前缀 sk-mb- 以兼容 OpenAI 客户端。版本号一变就是一把新钥匙。 */
export function deriveKey(keySecret: string, userId: string, version: number): string {
  const mac = createHmac("sha256", keySecret).update(userId + ":" + version).digest("base64url");
  return "sk-mb-" + mac.slice(0, 40);
}

function requireConfigured(env: AggregateEnv): void {
  if (!env.adminUrl || !env.authKey || !env.keySecret || !Number.isFinite(env.groupId) || env.groupId <= 0) {
    throw new AggregateKeyError(
      "聚合网关未配置：需要 AGGREGATE_ADMIN_URL、AGGREGATE_AUTH_KEY、AGGREGATE_GROUP_ID、AGGREGATE_KEY_SECRET",
      "not_configured",
    );
  }
}

interface AccessKeyItem {
  id: number;
  name: string;
  masked_key?: string;
  status?: string;
  filters?: { groups?: number[] };
  cost_limit_rules?: { id: number; kind: string; limit_usd: string; period_seconds?: number }[];
  usage?: { request_count?: number; total_tokens?: number; estimated_cost_nano_usd?: string };
}

async function call(env: AggregateEnv, method: string, path: string, body?: unknown): Promise<{ status: number; json: any }> {
  const fetchImpl = env.fetchImpl ?? fetch;
  const headers: Record<string, string> = { authorization: "Bearer " + env.authKey, accept: "application/json" };
  if (body !== undefined) {
    headers["content-type"] = "application/json";
    // gpt-load 只认规范 UUID v4
    headers["idempotency-key"] = randomUUID();
  }
  let response: Response;
  try {
    response = await fetchImpl(env.adminUrl.replace(/\/$/, "") + path, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch (error) {
    throw new AggregateKeyError("连不上聚合网关：" + (error instanceof Error ? error.message : String(error)), "gateway");
  }
  const text = await response.text();
  let parsed: any = null;
  try { parsed = text ? JSON.parse(text) : null; } catch { parsed = null; }
  return { status: response.status, json: parsed };
}

/** 按 name 找已有钥匙；gpt-load 的列表接口支持 q 过滤。 */
async function findKey(env: AggregateEnv, name: string): Promise<AccessKeyItem | null> {
  const result = await call(env, "GET", "/api/access-keys?page=1&page_size=100&q=" + encodeURIComponent(name));
  if (result.status >= 300) {
    throw new AggregateKeyError("网关列表失败（" + result.status + "）", "gateway");
  }
  const items: AccessKeyItem[] = result.json?.data?.items ?? [];
  return items.find((item) => item.name === name) ?? null;
}

function budgetUsdOf(item: AccessKeyItem | null): number | null {
  const rule = (item?.cost_limit_rules ?? []).find((r) => r.kind === "periodic") ?? (item?.cost_limit_rules ?? [])[0];
  if (!rule) return null;
  const value = Number(rule.limit_usd);
  return Number.isFinite(value) ? value : null;
}

export interface IssueResult {
  alias: string;
  key: string;
  /** 每月额度，人民币元（网关记美元，已按 rate 换算）。 */
  budgetCny: number;
  expiresAt: string;
  models: readonly string[];
  /** true 表示这次新建；false 表示网关里已经有一把（重复发是幂等的）。 */
  created: boolean;
}

/** 发钥匙（幂等）：同账号同名重复调用不会在网关里堆出多把。 */
export async function issueAggregateKey(
  input: { userId: string; tier: string | undefined | null; version: number },
  env: AggregateEnv,
): Promise<IssueResult> {
  requireConfigured(env);
  const rate = env.rate && env.rate > 0 ? env.rate : USD_TO_CNY_FALLBACK;
  const budgetCny = budgetForTier(input.tier, env.budgets ?? DEFAULT_AGGREGATE_BUDGETS);
  if (budgetCny <= 0) throw new AggregateKeyError("当前套餐不含聚合额度", "no_plan");
  const alias = aliasFor(input.userId);
  const key = deriveKey(env.keySecret, input.userId, input.version);
  const expiresAt = new Date(Date.now() + BUDGET_DURATION_DAYS * 24 * 60 * 60 * 1000).toISOString();

  const existing = await findKey(env, alias);
  if (existing) {
    const usd = budgetUsdOf(existing);
    return {
      alias,
      key,
      budgetCny: usd === null ? budgetCny : cnyFromUsd(usd, rate),
      expiresAt,
      models: AGGREGATE_MODELS,
      created: false,
    };
  }

  const limitUsd = (budgetCny / rate).toFixed(4);
  const created = await call(env, "POST", "/api/access-keys", {
    name: alias,
    key,
    status: "active",
    filters: { groups: [env.groupId], protocols: [], models: [], allowed_cidrs: [] },
    cost_limit_rules: [
      { kind: "total", limit_usd: limitUsd },
      { kind: "periodic", limit_usd: limitUsd, period_seconds: PERIOD_SECONDS },
    ],
  });
  if (created.status >= 300) {
    throw new AggregateKeyError("网关拒绝发钥匙（" + created.status + "）：" + JSON.stringify(created.json).slice(0, 200), "gateway");
  }
  return { alias, key, budgetCny, expiresAt, models: AGGREGATE_MODELS, created: true };
}

export interface UsageResult {
  spendCny: number;
  budgetCny: number | null;
  resetAt: string | null;
}

/** 查用量：gpt-load 的 estimated_cost_nano_usd 是纳美元。 */
export async function aggregateKeyUsage(
  input: { userId: string; version: number },
  env: AggregateEnv,
): Promise<UsageResult> {
  requireConfigured(env);
  const rate = env.rate && env.rate > 0 ? env.rate : USD_TO_CNY_FALLBACK;
  const alias = aliasFor(input.userId);
  const item = await findKey(env, alias);
  if (!item) throw new AggregateKeyError("网关查不到这把钥匙", "gateway");
  const nano = Number(item.usage?.estimated_cost_nano_usd ?? 0);
  const usd = Number.isFinite(nano) ? nano / 1e9 : 0;
  const budget = budgetUsdOf(item);
  return {
    spendCny: cnyFromUsd(usd, rate),
    budgetCny: budget === null ? null : cnyFromUsd(budget, rate),
    resetAt: new Date(Date.now() + BUDGET_DURATION_DAYS * 24 * 60 * 60 * 1000).toISOString(),
  };
}

/** 撤销：先按 name 找 id 再删；找不到视为成功。 */
export async function revokeAggregateKey(
  input: { userId: string; version: number },
  env: AggregateEnv,
): Promise<boolean> {
  requireConfigured(env);
  const item = await findKey(env, aliasFor(input.userId));
  if (!item) return false;
  const result = await call(env, "DELETE", "/api/access-keys/" + item.id);
  if (result.status >= 300 && result.status !== 404) {
    throw new AggregateKeyError("网关撤销失败（" + result.status + "）", "gateway");
  }
  return true;
}

/** 从环境变量读网关配置；缺任何一个都返回 null，让路由回 503 而不是 500。 */
export function aggregateEnvFrom(env: NodeJS.ProcessEnv = process.env): AggregateEnv | null {
  const adminUrl = (env.AGGREGATE_ADMIN_URL ?? "").trim();
  const authKey = (env.AGGREGATE_AUTH_KEY ?? "").trim();
  const keySecret = (env.AGGREGATE_KEY_SECRET ?? "").trim();
  const groupId = Number((env.AGGREGATE_GROUP_ID ?? "").trim());
  if (!adminUrl || !authKey || !keySecret || !Number.isFinite(groupId) || groupId <= 0) return null;
  const rateValue = Number((env.MB_USD_CNY ?? "").trim());
  const rate = Number.isFinite(rateValue) && rateValue > 0 ? rateValue : undefined;
  let budgets: Record<string, number> | undefined;
  if (env.AGGREGATE_BUDGETS) {
    try {
      const parsed = JSON.parse(env.AGGREGATE_BUDGETS);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) budgets = parsed as Record<string, number>;
    } catch { /* 坏 JSON 就当没配，用默认档位 */ }
  }
  return { adminUrl, authKey, groupId, keySecret, ...(budgets ? { budgets } : {}), ...(rate ? { rate } : {}) };
}