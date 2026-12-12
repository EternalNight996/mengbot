// 订阅权益变更通知：webhook 为主，客户端轮询兜底。
//
// 报文与签名按 memory-eternal-cloud 的对接清单对齐（docs/MENGBOT-OIDC-WEBHOOK.md 第 3 节）：
//   X-MengBot-Signature: t=<unix_ms>,v1=<hex(HMAC_SHA256(secret, "<t>.<raw body>"))>
//   X-MengBot-Event / X-MengBot-Event-Id / X-MengBot-Timestamp
// 触发点只有"权益真的变了"的三处：支付成功、退款、取消。接收方按 id 幂等、按 version 单调覆盖。
// 发送失败按 1s/5s/30s 重试三次；4xx（429 除外）不重试；未配置 url/secret 时整体 no-op。
import { createHmac, randomUUID } from "node:crypto";

import type { DesktopEntitlement } from "./subscriptions.ts";

export type EntitlementEventKind = "entitlement.updated" | "subscription.canceled" | "subscription.expired";

export interface EntitlementEventBody {
  id: string;
  event: EntitlementEventKind;
  /** 租户标识，与 OIDC 的 email 一致。 */
  account: string;
  plan: "free" | "pro";
  status: "active" | "inactive";
  /** ISO 时间串；无订阅为 null。 */
  expiresAt: string | null;
  /** 单调递增（毫秒时间戳），接收方拒绝回退值。 */
  version: number;
  /** seats = 机器人/员工席位数，与 caps.bots 同义；cards/rpm/vaults 是记忆服务的显式配额。 */
  caps: { seats: number | null; apps: number | null; cards: number | null; rpm: number | null; vaults: number | null };
  occurredAt: number;
  sku?: string;
  userId?: string;
}

export interface NotifyInput {
  event: EntitlementEventKind;
  email: string;
  entitlement: DesktopEntitlement;
  userId?: string;
  sku?: string;
  /** 不传则现取，便于测试注入。 */
  id?: string;
  occurredAt?: number;
}

export interface NotifyResult {
  ok: boolean;
  attempts: number;
  status?: number;
  error?: string;
  duplicate?: boolean;
}

export interface NotifierOptions {
  url?: string;
  secret?: string;
  now?: () => number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  retryDelays?: readonly number[];
  dedupeWindowMs?: number;
}

/** 形态 B：t=<unix_ms>,v1=<hex>，对 "<t>.<raw body>" 做 HMAC-SHA256。 */
export function signWebhook(secret: string, timestampMs: number, body: string): string {
  const digest = createHmac("sha256", secret).update(String(timestampMs) + "." + body).digest("hex");
  return "t=" + timestampMs + ",v1=" + digest;
}

const DEFAULT_DELAYS = [1_000, 5_000, 30_000];

export function createEntitlementNotifier(options: NotifierOptions = {}) {
  const now = options.now ?? Date.now;
  const doFetch = options.fetchImpl ?? fetch;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const delays = options.retryDelays ?? DEFAULT_DELAYS;
  const dedupeWindowMs = options.dedupeWindowMs ?? 30 * 60_000;
  const seen = new Map<string, number>();

  async function notify(input: NotifyInput): Promise<NotifyResult> {
    if (!options.url || !options.secret) return { ok: false, attempts: 0, error: "webhook not configured" };
    const occurredAt = input.occurredAt ?? now();
    const id = input.id ?? "evt_" + randomUUID();
    const lastSeen = seen.get(id);
    if (lastSeen !== undefined && occurredAt - lastSeen < dedupeWindowMs) {
      return { ok: true, attempts: 0, duplicate: true };
    }
    const entitlement = input.entitlement;
    const payload: EntitlementEventBody = {
      id,
      event: input.event,
      account: input.email,
      plan: entitlement.plan,
      status: entitlement.status,
      expiresAt: entitlement.expiresAt === null ? null : new Date(entitlement.expiresAt).toISOString(),
      version: entitlement.revision,
      caps: {
        seats: entitlement.caps?.seats ?? entitlement.caps?.bots ?? null,
        apps: entitlement.caps?.apps ?? null,
        cards: entitlement.caps?.cards ?? null,
        rpm: entitlement.caps?.rpm ?? null,
        vaults: entitlement.caps?.vaults ?? null,
      },
      occurredAt,
      ...(input.sku ? { sku: input.sku } : {}),
      ...(input.userId ? { userId: input.userId } : {}),
    };
    const body = JSON.stringify(payload);
    let lastError = "";
    let lastStatus: number | undefined;

    for (let attempt = 0; attempt <= delays.length; attempt += 1) {
      const ts = now();
      try {
        const response = await doFetch(options.url, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-mengbot-event": payload.event,
            "x-mengbot-event-id": payload.id,
            "x-mengbot-timestamp": String(ts),
            "x-mengbot-signature": signWebhook(options.secret, ts, body),
          },
          body,
          signal: AbortSignal.timeout(10_000),
        });
        lastStatus = response.status;
        if (response.ok) {
          seen.set(id, occurredAt);
          return { ok: true, attempts: attempt + 1, status: response.status };
        }
        lastError = "HTTP " + response.status;
        if (response.status >= 400 && response.status < 500 && response.status !== 429) {
          return { ok: false, attempts: attempt + 1, status: response.status, error: lastError };
        }
      } catch (error) {
        lastError = error instanceof Error ? error.name + ": " + error.message : String(error);
      }
      if (attempt < delays.length) await sleep(delays[attempt]!);
    }
    return { ok: false, attempts: delays.length + 1, status: lastStatus, error: lastError };
  }

  return { notify, enabled: Boolean(options.url && options.secret) };
}
