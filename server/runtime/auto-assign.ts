// server/runtime/auto-assign.ts
// 新员工自动分配的 0-4 层策略（纯函数，可测）。
// 0 硬排除 → 1 角色能力下限 → 2 边际成本分档 → 3 质量与速度 → 4 均衡 → 兜底与可解释。
//
// 原则（勿改成加权总分）：用「分档 + 档内排序 + 硬门槛」。便宜但坏的模型靠权重赢不了——
// 第 1 层能力下限直接淘汰不达标的模型，第 3 层的延迟/失败率是门槛不是权重，第 4 层均衡只在同档内降权、
// 永不把新员工塞进更贵更差的模型。
import type { EngineAccess } from "../contracts.ts";
import type { ModelSelection } from "../../shared/wire.ts";
import type {
  AutoAssignCandidateView, AutoAssignExclusionView, CapabilityTier, CostTier, ModelAssignment,
} from "../../shared/auto-assign.ts";
import { createHash } from "node:crypto";

// —— 阈值（策略里的魔法数集中在此，方便 QA 按此写用例）——
export const CIRCUIT_FAILURE_THRESHOLD = 3;      // 连续失败 >= 3 次触发熔断
export const CIRCUIT_COOLDOWN_MS = 10 * 60_000;  // 熔断冷却 10 分钟
export const PROVIDER_SHARE_PERCENT = 40;        // 单厂商占比 >40%
export const PROVIDER_SHARE_COUNT = 8;           // 或 >8 个 bot
export const MODEL_SHARE_PERCENT = 40;
export const MODEL_SHARE_COUNT = 8;
export const LATENCY_DEMOTE_MS = 8_000;          // P50 首字 >8s 降权
export const LATENCY_EXCLUDE_MS = 20_000;        // >20s 只在无更好选择时用
export const TIMEOUT_RATE_EXCLUDE = 0.2;         // 超时率 >20% 同上
export const FAILURE_RATE_DEMOTE = 0.2;          // 厂商+模型 失败率 >20% 降权
export const FAILURE_RATE_LAST_RESORT = 0.9;     // 失败率 >=90%：近乎不可用，只在没有更好选择时用
export const BALANCE_LOW_PERCENT = 15;           // 免费/订阅余额 <15% 降权

/** 决策状态指纹：只对影响选型的输入（角色 + 厂商/模型装配 + 用量分布）取哈希，绝不入日志、不含对话内容。 */
export function stateHashFor(
  role: string,
  instances: readonly AutoAssignInstance[],
  usedByProvider: Readonly<Record<string, number>>,
  usedByModel: Readonly<Record<string, number>>,
): string {
  const summary = instances.map((instance) => ({
    instanceId: instance.instanceId,
    driverKind: instance.driverKind,
    state: instance.state,
    authenticated: instance.authenticated,
    billing: instance.billing,
    enabled: instance.enabled,
    hidden: instance.hidden,
    offered: instance.offered,
    seedModels: instance.seedModels,
    defaultModel: instance.defaultModel,
  }));
  return createHash("sha256")
    .update(JSON.stringify({ role, instances: summary, usedByProvider, usedByModel }))
    .digest("hex")
    .slice(0, 16);
}

/** 算法只需读到的单价字段；listPriceFor 的返回值结构上兼容。 */
export interface UnitTaskPrice {
  inputPerMillion: number;
  outputPerMillion: number;
  cachedInputPerMillion?: number;
}

/** 一个厂商实例，由 context.ts 从 registry + cfg 装配后传入。 */
export interface AutoAssignInstance {
  instanceId: string;
  driverKind: string;
  access?: EngineAccess;
  state: "available" | "unavailable";
  authenticated?: boolean;
  billing?: "metered" | "subscription";
  freeFallback?: boolean;
  enabled?: boolean;
  hidden?: boolean;
  disabledModels: readonly string[];
  /** 排除 disabledModels 后仍在的模型 id。 */
  offered: readonly string[];
  /** 推荐种子模型（已解析）；候选池 = seedModels ∪ offered（不再退回单一 default）。 */
  seedModels: readonly string[];
  defaultModel: string;
}

/** 厂商+模型 的健康信号；无数据为 undefined，算法一律当「中性」，绝不据此误排除。 */
export interface AutoAssignHealth {
  latencyP50Ms?: number | null;
  failureRate?: number | null;
  /** 超时率（0..1）；> TIMEOUT_RATE_EXCLUDE 与延迟 >20s 一样，只在无更好选择时用。 */
  timeoutRate?: number | null;
  consecutiveFailures?: number;
  /** 熔断冷却截止时间（epoch ms）；> now 即硬排除该模型。 */
  circuitOpenUntilMs?: number | null;
  /** 免费额度用尽且未订阅：真则免费池模型不得进入候选。 */
  freeQuotaExhausted?: boolean;
  /** 免费/订阅余额剩余百分比（0-100）；< BALANCE_LOW_PERCENT 降权。 */
  balancePercent?: number | null;
}

export interface AutoAssignInput {
  role: string;
  instances: readonly AutoAssignInstance[];
  usedByProvider: Readonly<Record<string, number>>;
  usedByModel: Readonly<Record<string, number>>;
  health?: (instanceId: string, model: string) => AutoAssignHealth | undefined;
  priceOf?: (model: string) => UnitTaskPrice | null;
  now?: number;
}

export interface AutoAssignOutput {
  candidates: AutoAssignCandidateView[];
  excluded: AutoAssignExclusionView[];
  selection: ModelSelection | null;
  assignmentReason: string[];
  noAvailableTarget: boolean;
}

/** 角色 → 最低能力档 与 典型 token 画像。 */
export interface RoleRequirement {
  capabilityFloor: CapabilityTier;
  tokenProfile: { input: number; output: number };
}

const CODE_EN = /\b(?:code|coding|developer|dev|engineer|software|backend|frontend|agent|automation|programming|script|shell|ops)\b/i;
const CODE_ZH = ["代码", "开发", "工程", "软件", "架构", "后端", "前端", "自动化", "长任务", "多步", "编程", "运维"];
const WRITE_EN = /\b(?:write|writing|content|author|editor|translate|translation|report|analysis|research|design|product|copy)\b/i;
const WRITE_ZH = ["写作", "文案", "研究", "编辑", "翻译", "报告", "分析", "策划", "产品", "设计"];

function matches(text: string, en: RegExp, zh: readonly string[]): boolean {
  return en.test(text) || zh.some((term) => text.includes(term));
}

/** 把 bot 的 title 归到能力档与 token 画像。默认按「闲聊/摘要」（any，1k/0.5k）。 */
export function classifyRole(role: string): RoleRequirement {
  const text = role?.trim() ?? "";
  if (matches(text, CODE_EN, CODE_ZH)) return { capabilityFloor: "high", tokenProfile: { input: 8000, output: 4000 } };
  if (matches(text, WRITE_EN, WRITE_ZH)) return { capabilityFloor: "medium", tokenProfile: { input: 2000, output: 2000 } };
  return { capabilityFloor: "any", tokenProfile: { input: 1000, output: 500 } };
}

// —— 能力档（启发式：显式命中 > 关键字；未命中默认 medium）。
// 数据缺口：仓库暂无权威的「模型→能力档」目录，这里按已知模型族的关键字归类，见 docs/adr/auto-assign.md。
// 注意先判「低」再判「高」：gpt-5.4-mini 同时命中 gpt-5.4（高）与 mini（低），mini 应变体应归低。
const HIGH_HINT = /\b(opus|fable|sonnet|ultra|max|codex|terra|sol|astra|reasoning|gpt-5\.[45]|gpt-6|gemini-3\.1-pro|gemini-2\.5-pro|deepseek-v4-pro|deepseek-pro|qwen4-max|grok-4)\b/i;
const LOW_HINT = /\b(mini|haiku|flash|luna|small|nano|turbo|:free|nemotron|gemma|laguna|inkling)\b/i;

export function capabilityTierOf(model: string): CapabilityTier {
  const id = model.trim();
  if (LOW_HINT.test(id)) return "any";
  if (HIGH_HINT.test(id)) return "high";
  return "medium";
}

const CAPABILITY_OFFSET: Readonly<Record<CapabilityTier, number>> = { high: 0, medium: 1, any: 2 };
const CAPABILITY_COEF: Readonly<Record<CapabilityTier, number>> = { high: 1.5, medium: 1.2, any: 1.0 };

// 厂商档位：与 shared/ai-ranking.ts 的 TIERS 一致（默认厂商最优先，free fallback 最末）。
const VENDOR_TIER: Readonly<Record<string, number>> = {
  deepseekAgent: 0, claudeAgent: 1, codex: 2, geminiAgent: 3, antigravityAgent: 3, grokAgent: 4, grok: 4,
};
const VENDOR_OTHER = 5;

function vendorTier(driverKind: string): number {
  return VENDOR_TIER[driverKind] ?? VENDOR_OTHER;
}

function qualityRank(driverKind: string, capability: CapabilityTier): number {
  return vendorTier(driverKind) * 10 + CAPABILITY_OFFSET[capability];
}

function isFreeModel(model: string, price: UnitTaskPrice | null): boolean {
  if (/:(?:free)$/i.test(model.trim())) return true;
  return Boolean(price && price.inputPerMillion === 0 && price.outputPerMillion === 0);
}

function unitTaskCost(price: UnitTaskPrice | null, tokenProfile: { input: number; output: number }): number | null {
  if (!price) return null;
  return (tokenProfile.input * price.inputPerMillion + tokenProfile.output * price.outputPerMillion) / 1_000_000;
}

const TIER_ORDER: Readonly<Record<CostTier, number>> = { free: 0, subscription: 1, metered: 2 };

interface Candidate {
  instanceId: string;
  model: string;
  capabilityTier: CapabilityTier;
  costTier: CostTier;
  unitTaskCostUsd: number | null;
  efficiency: number | null; // unitTaskCost / 质量系数；null=未知价格（metered 内排最后）
  qualityRank: number;
  latencyP50Ms: number | null;
  failureRate: number | null;
  demoted: boolean;
  lastResort: boolean;
  reasons: string[];
  usedByProvider: number;
  usedByModel: number;
}

function addExcluded(list: AutoAssignExclusionView[], instanceId: string, model: string | null, reason: string): void {
  const found = list.find((entry) => entry.instanceId === instanceId && entry.model === model);
  if (found) found.reasons.push(reason);
  else list.push({ instanceId, model, reasons: [reason] });
}

/** 开关默认值语义：未设置（undefined）视为开启，仅显式 false 关闭。 */
export function autoAssignEnabled(value: boolean | undefined): boolean {
  return value !== false;
}

export function selectAutoAssignment(input: AutoAssignInput): AutoAssignOutput {
  const now = input.now ?? Date.now();
  const requirement = classifyRole(input.role);
  const excluded: AutoAssignExclusionView[] = [];
  const candidates: Candidate[] = [];
  const totalBots = Math.max(1, Object.values(input.usedByProvider).reduce((sum, count) => sum + count, 0));

  const providerOverShared = (used: number) =>
    used > PROVIDER_SHARE_COUNT || (totalBots > 0 && used / totalBots * 100 > PROVIDER_SHARE_PERCENT);
  const modelOverShared = (used: number) =>
    used > MODEL_SHARE_COUNT || (totalBots > 0 && used / totalBots * 100 > MODEL_SHARE_PERCENT);

  for (const instance of input.instances) {
    // 候选池 = seedModels ∪ offered：不再只盯默认模型，让同厂商 offered 里的合格模型也能被选中
    // （先按第 1 层能力档筛，再进 0-4 层排序）。
    const pool = Array.from(new Set([...instance.seedModels, ...instance.offered]));

    // —— 0 硬排除：厂商级 ——
    if (instance.enabled === false) { addExcluded(excluded, instance.instanceId, null, "disabled"); continue; }
    if (instance.hidden === true) { addExcluded(excluded, instance.instanceId, null, "hidden"); continue; }
    if (instance.state !== "available") { addExcluded(excluded, instance.instanceId, null, "not-available"); continue; }
    if (instance.authenticated === false) { addExcluded(excluded, instance.instanceId, null, "not-authenticated"); continue; }
    if (instance.freeFallback === true) { addExcluded(excluded, instance.instanceId, null, "free-fallback"); continue; }

    for (const model of pool) {
      if (!instance.offered.includes(model)) continue; // 已被 disabledModels 移除，不出现在候选
      const health = input.health?.(instance.instanceId, model);
      const price = input.priceOf?.(model) ?? null;

      // —— 0 硬排除：模型级 ——
      if (health && typeof health.consecutiveFailures === "number"
        && health.consecutiveFailures >= CIRCUIT_FAILURE_THRESHOLD
        && typeof health.circuitOpenUntilMs === "number" && health.circuitOpenUntilMs > now) {
        addExcluded(excluded, instance.instanceId, model, "circuit-open");
        continue;
      }
      const capability = capabilityTierOf(model);
      const floor = requirement.capabilityFloor;
      // —— 1 角色能力下限 ——
      if (CAPABILITY_OFFSET[capability] > CAPABILITY_OFFSET[floor]) {
        addExcluded(excluded, instance.instanceId, model, "capability-below-floor");
        continue;
      }

      // —— 2 边际成本分档 ——
      const cost = unitTaskCost(price, requirement.tokenProfile);
      let costTier: CostTier | null;
      if (instance.billing === "subscription") {
        const balance = health?.balancePercent;
        if (typeof balance === "number" && balance <= 0) {
          costTier = isFreeModel(model, price) ? "free" : null;
          if (costTier === null) addExcluded(excluded, instance.instanceId, model, "subscription-quota-exhausted");
        } else {
          costTier = "subscription";
        }
      } else if (isFreeModel(model, price)) {
        costTier = health?.freeQuotaExhausted === true ? null : "free";
        if (costTier === null) addExcluded(excluded, instance.instanceId, model, "free-quota-exhausted");
      } else {
        costTier = "metered";
      }
      if (costTier === null) continue;

      const quality = qualityRank(instance.driverKind, capability);
      const efficiency = costTier === "metered" && cost !== null ? cost / CAPABILITY_COEF[capability] : null;
      const latency = health?.latencyP50Ms ?? null;
      const failureRate = health?.failureRate ?? null;

      const candidate: Candidate = {
        instanceId: instance.instanceId,
        model,
        capabilityTier: capability,
        costTier,
        unitTaskCostUsd: costTier === "metered" ? cost : (costTier === "free" || costTier === "subscription" ? 0 : null),
        efficiency,
        qualityRank: quality,
        latencyP50Ms: latency,
        failureRate,
        demoted: false,
        lastResort: false,
        reasons: [`cost:${costTier}`],
        usedByProvider: input.usedByProvider[instance.instanceId] ?? 0,
        usedByModel: input.usedByModel[`${instance.instanceId}/${model}`] ?? 0,
      };

      // —— 3 质量与速度（门槛，不是权重）——
      if (latency !== null && latency > LATENCY_EXCLUDE_MS) {
        candidate.lastResort = true;
        candidate.reasons.push("last-resort:latency");
      } else if (latency !== null && latency > LATENCY_DEMOTE_MS) {
        candidate.demoted = true;
        candidate.reasons.push("demoted:latency");
      }
      if (failureRate !== null && failureRate > FAILURE_RATE_DEMOTE) {
        candidate.demoted = true;
        candidate.reasons.push("demoted:failure-rate");
        // 失败率接近 100% 的模型不是“便宜但稍差”，而是实际不可用：跨成本档垫底，
        // 不让它靠免费/订阅的低成本压过健康但按量的模型。只在没有更好选择时才用。
        if (failureRate >= FAILURE_RATE_LAST_RESORT) {
          candidate.lastResort = true;
          candidate.reasons.push("last-resort:failure");
        }
      }
      // 超时率 >20% 与延迟 >20s 一样：只在无更好选择时用。
      if (health?.timeoutRate !== null && health?.timeoutRate !== undefined && health.timeoutRate > TIMEOUT_RATE_EXCLUDE) {
        candidate.lastResort = true;
        candidate.reasons.push("last-resort:timeout");
      }
      if (typeof health?.balancePercent === "number" && health.balancePercent < BALANCE_LOW_PERCENT) {
        candidate.demoted = true;
        candidate.reasons.push("demoted:low-balance");
      }

      // —— 4 均衡（同档内降权，不跨档）——
      if (providerOverShared(candidate.usedByProvider)) {
        candidate.demoted = true;
        candidate.reasons.push("demoted:provider-share");
      }
      if (modelOverShared(candidate.usedByModel)) {
        candidate.demoted = true;
        candidate.reasons.push("demoted:model-share");
      }
      if (!candidate.demoted && !candidate.lastResort) candidate.reasons.push("balanced");

      candidates.push(candidate);
    }
  }

  if (candidates.length === 0) {
    return { candidates: [], excluded, selection: null, assignmentReason: ["no-available-target"], noAvailableTarget: true };
  }

  candidates.sort(compareCandidates);
  const winner = candidates[0]!;
  return {
    candidates: candidates.map(toView),
    excluded,
    selection: { instanceId: winner.instanceId, model: winner.model },
    assignmentReason: winner.reasons.filter((reason) => !reason.startsWith("demoted:") && !reason.startsWith("last-resort:")),
    noAvailableTarget: false,
  };
}

/** 最优在前。规则顺序固定：last-resort（跨档垫底）→ 成本档 → 档内降权 → 档内质量/性价比 → 延迟 → 用量。 */
function compareCandidates(a: Candidate, b: Candidate): number {
  if (a.lastResort !== b.lastResort) return a.lastResort ? 1 : -1;
  if (TIER_ORDER[a.costTier] !== TIER_ORDER[b.costTier]) return TIER_ORDER[a.costTier] - TIER_ORDER[b.costTier];
  if (a.demoted !== b.demoted) return a.demoted ? 1 : -1;
  // 同档、同降权状态：失败率低的先。没有样本（null）保持中性，不参与比较，
  // 避免把“未知”误判成“更差”。这一条修的是：两个候选都被厂商占比降权时，
  // 100% 失败的模型还能靠延迟/用量赢过 8% 失败的模型。
  if (a.failureRate !== null && b.failureRate !== null && a.failureRate !== b.failureRate) {
    return a.failureRate - b.failureRate;
  }
  // 同档内：metered 按「单位任务成本 ÷ 质量系数」；free/subscription 边际成本都是 0，按质量。
  if (a.costTier === "metered" && b.costTier === "metered") {
    const eff = compareNumber(a.efficiency, b.efficiency);
    if (eff !== 0) return eff;
  }
  if (a.qualityRank !== b.qualityRank) return a.qualityRank - b.qualityRank;
  const latency = compareNumber(a.latencyP50Ms, b.latencyP50Ms);
  if (latency !== 0) return latency;
  if (a.usedByProvider !== b.usedByProvider) return a.usedByProvider - b.usedByProvider;
  if (a.usedByModel !== b.usedByModel) return a.usedByModel - b.usedByModel;
  return a.instanceId.localeCompare(b.instanceId) || a.model.localeCompare(b.model);
}

/** 数字升序；null 视为「最差」（未知延迟/未知价格排最后），绝不把未知当更好。 */
function compareNumber(a: number | null, b: number | null): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a - b;
}

function toView(candidate: Candidate): AutoAssignCandidateView {
  return {
    instanceId: candidate.instanceId,
    model: candidate.model,
    capabilityTier: candidate.capabilityTier,
    costTier: candidate.costTier,
    unitTaskCostUsd: candidate.unitTaskCostUsd,
    qualityRank: candidate.qualityRank,
    latencyP50Ms: candidate.latencyP50Ms,
    failureRate: candidate.failureRate,
    demoted: candidate.demoted,
    reasons: candidate.reasons,
  };
}

export function toModelAssignment(output: AutoAssignOutput): ModelAssignment {
  return {
    assignmentReason: output.assignmentReason,
    candidates: output.candidates,
    excluded: output.excluded,
    noAvailableTarget: output.noAvailableTarget,
  };
}
