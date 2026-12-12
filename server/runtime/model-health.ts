// server/runtime/model-health.ts
// 厂商+模型 的健康信号：滚动失败率、P50 首字延迟、连续失败计数与熔断冷却，以及额度耗尽的真实信号。
// 按 `${instanceId}\u0000${model}` 分别统计：一个模型坏，不废整个厂商。
// 熔断阈值与冷却时间以 server/runtime/auto-assign.ts 的常量为准。
import type { RuntimeEvent } from "../../shared/runtime-events.ts";
import type { ModelSelection } from "../../shared/wire.ts";
import { CIRCUIT_COOLDOWN_MS, CIRCUIT_FAILURE_THRESHOLD } from "./auto-assign.ts";

export interface ModelHealthSignal {
  latencyP50Ms: number | null;
  failureRate: number | null;
  /** 无独立信号源，恒为 null（中性）；超时率的门槛只在算法注入侧使用。 */
  timeoutRate: number | null;
  consecutiveFailures: number;
  circuitOpenUntilMs: number | null;
  /** 免费额度已耗尽（该模型为免费池模型，且最近一次失败是额度类失败）。 */
  freeQuotaExhausted?: boolean;
  /** 订阅/账户余额剩余百分比；0 表示已耗尽。只有订阅实例会带此字段。 */
  balancePercent?: number | null;
  samples: number;
}

const WINDOW = 100;                       // 滚动窗口：最近 100 次结果
const FREE_QUOTA_COOLDOWN_MS = 60 * 60_000; // 免费额度耗尽没有可靠的重置时间，保守冷却 1 小时
const QUOTA_COOLDOWN_MS = 10 * 60_000;      // 未给重置时间的额度失败，保守冷却 10 分钟
const MAX_MODELS = 2000;

interface Record {
  outcomes: boolean[];
  latencies: number[];
  consecutiveFailures: number;
  circuitOpenUntilMs: number;
}

interface QuotaState {
  /** 余额剩余百分比；0 = 耗尽。null/undefined = 未知。 */
  balancePercent: number;
  untilMs: number;
}

interface TurnStart {
  /** 本回合开始时的模型；回合中途切模型不能把延迟记到新模型上。 */
  selection: ModelSelection;
  startedAt: number;
  sampled: boolean;
}

export type BalanceBilling = "metered" | "subscription" | undefined;

export function createModelHealth(options: { now?: () => number } = {}) {
  const now = options.now ?? Date.now;
  const byModel = new Map<string, Record>();
  const balanceByModel = new Map<string, QuotaState>();
  const balanceByInstance = new Map<string, QuotaState>();
  const freeQuotaByModel = new Map<string, number>();
  const turns = new Map<string, TurnStart>();
  const key = (instanceId: string, model: string) => `${instanceId}\u0000${model}`;

  const recordOf = (instanceId: string, model: string): Record => {
    const k = key(instanceId, model);
    let rec = byModel.get(k);
    if (!rec) {
      rec = { outcomes: [], latencies: [], consecutiveFailures: 0, circuitOpenUntilMs: 0 };
      byModel.set(k, rec);
    }
    return rec;
  };

  const observeLatency = (instanceId: string, model: string, latencyMs: number): void => {
    if (!instanceId || !model || !Number.isFinite(latencyMs) || latencyMs < 0) return;
    const rec = recordOf(instanceId, model);
    rec.latencies.push(latencyMs);
    if (rec.latencies.length > WINDOW) rec.latencies.shift();
    if (byModel.size > MAX_MODELS) byModel.delete(byModel.keys().next().value!);
  };

  const observe = (instanceId: string, model: string, outcome: { ok: boolean; latencyMs?: number }): void => {
    if (!instanceId || !model) return;
    const rec = recordOf(instanceId, model);
    if (outcome.ok) {
      rec.consecutiveFailures = 0;
      rec.circuitOpenUntilMs = 0;
      // 一次成功说明额度又可用（重置、充值或换到别的额度窗口）：清掉该模型与实例的耗尽标记。
      freeQuotaByModel.delete(key(instanceId, model));
      balanceByModel.delete(key(instanceId, model));
      balanceByInstance.delete(instanceId);
      if (typeof outcome.latencyMs === "number" && outcome.latencyMs >= 0) rec.latencies.push(outcome.latencyMs);
    } else {
      rec.consecutiveFailures += 1;
      if (rec.consecutiveFailures >= CIRCUIT_FAILURE_THRESHOLD) rec.circuitOpenUntilMs = now() + CIRCUIT_COOLDOWN_MS;
    }
    rec.outcomes.push(outcome.ok);
    if (rec.outcomes.length > WINDOW) rec.outcomes.shift();
    if (rec.latencies.length > WINDOW) rec.latencies.shift();
    if (byModel.size > MAX_MODELS) byModel.delete(byModel.keys().next().value!);
  };

  const markQuota = (instanceId: string, model: string, billing: BalanceBilling, event: RuntimeEvent): void => {
    if (!instanceId || !model) return;
    const at = eventTime(event, now);
    const resetsAt = event.type === "runtime.error" && typeof event.limitResetsAt === "number" && event.limitResetsAt > at
      ? event.limitResetsAt
      : undefined;
    if (isFreeModelId(model)) {
      freeQuotaByModel.set(key(instanceId, model), resetsAt ?? at + FREE_QUOTA_COOLDOWN_MS);
    }
    // 只有订阅实例才用 balancePercent 做成本分档；按量的 402 不是「订阅余额」。
    if (billing !== "subscription") return;
    const scope = event.type === "runtime.error" && (event.limit === "model" || event.limit === "credits")
      ? "model" : "instance";
    const untilMs = resetsAt ?? at + QUOTA_COOLDOWN_MS;
    if (scope === "model") balanceByModel.set(key(instanceId, model), { balancePercent: 0, untilMs });
    else balanceByInstance.set(instanceId, { balancePercent: 0, untilMs });
  };

  const signal = (instanceId: string, model: string): ModelHealthSignal | undefined => {
    const at = now();
    const rec = byModel.get(key(instanceId, model));
    const freeUntil = freeQuotaByModel.get(key(instanceId, model));
    const modelBalance = balanceByModel.get(key(instanceId, model));
    const instanceBalance = balanceByInstance.get(instanceId);
    const balance = modelBalance && modelBalance.untilMs > at ? modelBalance
      : instanceBalance && instanceBalance.untilMs > at ? instanceBalance : null;
    const freeQuotaExhausted = freeUntil !== undefined && freeUntil > at;
    if ((!rec || rec.outcomes.length === 0) && !freeQuotaExhausted && !balance) return undefined;
    const failed = rec ? rec.outcomes.reduce((count, ok) => count + (ok ? 0 : 1), 0) : 0;
    const sorted = rec ? [...rec.latencies].sort((a, b) => a - b) : [];
    const p50 = sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
    return {
      latencyP50Ms: p50,
      failureRate: rec && rec.outcomes.length ? failed / rec.outcomes.length : null,
      timeoutRate: null,
      consecutiveFailures: rec?.consecutiveFailures ?? 0,
      circuitOpenUntilMs: rec && rec.circuitOpenUntilMs > at ? rec.circuitOpenUntilMs : null,
      ...(freeQuotaExhausted ? { freeQuotaExhausted: true } : {}),
      ...(balance ? { balancePercent: balance.balancePercent } : {}),
      samples: rec?.outcomes.length ?? 0,
    };
  };

  /** 喂运行时事件；模型经回调从当前 bot 解析（近似：bot 中途换模型会滞后一程，但不会误伤厂商）。
   * 首字延迟取 turn.started → 第一条 content.delta；额度信号取 driver 标好的 quota/limit 事件。 */
  const observeRuntimeEvent = (
    event: RuntimeEvent,
    modelOf: (event: RuntimeEvent) => ModelSelection | undefined,
    billingOf?: (instanceId: string) => BalanceBilling,
  ): void => {
    const threadId = event.threadId;
    if (event.type === "turn.started") {
      const selection = modelOf(event);
      if (!selection?.instanceId || !selection.model) return;
      turns.set(threadId, { selection, startedAt: eventTime(event, now), sampled: false });
      return;
    }
    if (event.type === "content.delta") {
      const started = turns.get(threadId);
      if (!started || started.sampled) return;
      started.sampled = true;
      observeLatency(started.selection.instanceId, started.selection.model, eventTime(event, now) - started.startedAt);
      return;
    }
    if (event.type === "turn.completed") {
      const selection = modelOf(event);
      turns.delete(threadId);
      if (!selection?.instanceId || !selection.model) return;
      observe(selection.instanceId, selection.model, { ok: event.ok });
      if (!event.ok && event.stopReason === "quota") {
        markQuota(selection.instanceId, selection.model, billingOf?.(selection.instanceId), event);
      }
      return;
    }
    if (event.type === "runtime.error" && (event.terminal === true || event.setup === true)) {
      const selection = modelOf(event);
      turns.delete(threadId);
      if (!selection?.instanceId || !selection.model) return;
      observe(selection.instanceId, selection.model, { ok: false });
      if (event.limit || event.trialCredit) {
        markQuota(selection.instanceId, selection.model, billingOf?.(selection.instanceId), event);
      }
    }
  };

  return { observe, observeLatency, signal, observeRuntimeEvent };
}

function isFreeModelId(model: string): boolean {
  return /:(?:free)$/i.test(model.trim());
}

function eventTime(event: RuntimeEvent, fallback: () => number): number {
  const parsed = Date.parse(event.createdAt);
  return Number.isFinite(parsed) ? parsed : fallback();
}

export type ModelHealth = ReturnType<typeof createModelHealth>;

/** 进程级单例：context.ts 读信号，index.ts 喂事件。 */
export const modelHealth = createModelHealth();
