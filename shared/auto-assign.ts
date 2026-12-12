// 新员工自动分配：服务端算法与客户端展示共用的类型与常量。
// 算法实现见 server/runtime/auto-assign.ts（纯函数，可测）；客户端读取挂在 bot 上的 ModelAssignment。
// 改动约定（AGENTS.md）：这里是跨端契约，改字段要同步 server 与 src/ 的调用方。
import type { ModelSelection } from "./wire.ts";

/** 模型能力档：high=代码/长任务/多步工具，medium=研究/写作，any=闲聊/摘要（最低）。 */
export type CapabilityTier = "high" | "medium" | "any";

/** 边际成本档：free=免费池，subscription=已付费订阅（边际成本 0），metered=按量付费。 */
export type CostTier = "free" | "subscription" | "metered";

/** 一个进入候选、参与排序的目标；每项带得分与命中说明，供「候选清单」展示。 */
export interface AutoAssignCandidateView {
  instanceId: string;
  model: string;
  capabilityTier: CapabilityTier;
  costTier: CostTier;
  /** 单位任务边际成本（USD）。未知为 null：从不把「不知道价格」当「免费」。 */
  unitTaskCostUsd: number | null;
  /** 档内质量序，越小越好（厂商档位 + 能力档位）。 */
  qualityRank: number;
  /** P50 首字延迟（ms）；无数据为 null（中性，不据此排除）。 */
  latencyP50Ms: number | null;
  /** 厂商+模型 分别统计的滚动失败率（0..1）；无样本为 null。 */
  failureRate: number | null;
  /** 是否被 3/4 层降权（仍在候选，仅排序靠后）。 */
  demoted: boolean;
  /** 命中的规则说明（机器 token，UI 映射文案）。 */
  reasons: string[];
}

/** 被 0-1 层排除的目标；model 为 null 表示整个厂商被排除。 */
export interface AutoAssignExclusionView {
  instanceId: string;
  model: string | null;
  reasons: string[];
}

/** 一次自动分配的完整解释，持久化在 bot.modelAssignment 上。 */
export interface ModelAssignment {
  /** 命中的规则链（机器 token），如 ["cost:free", "quality:best-in-tier"]。 */
  assignmentReason: string[];
  /** 全部候选（含最终选中者，已按最优在前排序），供「候选清单」展示。 */
  candidates: AutoAssignCandidateView[];
  /** 被排除的目标与原因。 */
  excluded: AutoAssignExclusionView[];
  /** 全部排除时 true：UI 明示「自动分配暂无可用目标，已用默认模型」，绝不静默。 */
  noAvailableTarget: boolean;
  /** 回退到默认模型的原因（机器 token：exception / invalid-selection / no-available-target）；正常分配时缺省。 */
  fallbackReason?: string;
}

/** 角色 → 最低能力档。 */
export type RoleCapabilityFloor = "high" | "medium" | "any";

/** newBotSelection 的结果：最终选择 + 自动分配解释（无自动分配时 assignment 缺省）。 */
export interface NewBotAssignment {
  selection: ModelSelection;
  assignment?: ModelAssignment;
}
