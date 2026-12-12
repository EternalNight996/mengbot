// server/runtime/auto-assign.test.ts
// 新员工自动分配 0-4 层策略的单元测试：六类场景 + 迁移语义 + 兜底。
import { describe, expect, it } from "vitest";
import {
  autoAssignEnabled, capabilityTierOf, classifyRole, selectAutoAssignment,
  type AutoAssignHealth, type AutoAssignInstance, type UnitTaskPrice,
} from "./auto-assign.ts";

function instance(partial: Partial<AutoAssignInstance> & { instanceId: string }): AutoAssignInstance {
  const offered = partial.offered ?? (partial.seedModels ?? []).concat(partial.defaultModel ? [partial.defaultModel] : []);
  return {
    driverKind: "claudeAgent",
    state: "available",
    authenticated: true,
    billing: undefined,
    freeFallback: false,
    enabled: true,
    hidden: false,
    disabledModels: [],
    offered: [...new Set(offered)],
    seedModels: partial.seedModels ?? [],
    defaultModel: partial.defaultModel ?? "",
    ...partial,
  };
}

const priceOf = (prices: Record<string, UnitTaskPrice>) => (model: string) => prices[model] ?? null;

describe("autoAssignEnabled（迁移：未设置即开启）", () => {
  it("未设置（undefined）→ 开启", () => expect(autoAssignEnabled(undefined)).toBe(true));
  it("显式 false → 关闭", () => expect(autoAssignEnabled(false)).toBe(false));
  it("显式 true → 开启", () => expect(autoAssignEnabled(true)).toBe(true));
});

describe("角色归类与能力档", () => {
  it("代码角色要求高能力档 + 8k/4k token 画像", () => {
    expect(classifyRole("后端工程师")).toEqual({ capabilityFloor: "high", tokenProfile: { input: 8000, output: 4000 } });
  });
  it("写作角色要求中能力档 + 2k/2k", () => {
    expect(classifyRole("文案编辑")).toEqual({ capabilityFloor: "medium", tokenProfile: { input: 2000, output: 2000 } });
  });
  it("闲聊默认任意档 + 1k/0.5k", () => {
    expect(classifyRole("闲聊助手")).toEqual({ capabilityFloor: "any", tokenProfile: { input: 1000, output: 500 } });
  });
  it("能力档关键字归类", () => {
    expect(capabilityTierOf("claude-sonnet-5")).toBe("high");
    expect(capabilityTierOf("gpt-5.4")).toBe("high");
    expect(capabilityTierOf("gpt-5.4-mini")).toBe("any");
    expect(capabilityTierOf("claude-haiku-5-5")).toBe("any");
    expect(capabilityTierOf("qwen-plus")).toBe("medium");
  });
});

describe("六类场景", () => {
  it("只有免费：选免费模型", () => {
    const result = selectAutoAssignment({
      role: "闲聊",
      instances: [instance({ instanceId: "or", driverKind: "openrouter", defaultModel: "acme/free:free", seedModels: ["acme/free:free"], offered: ["acme/free:free"] })],
      usedByProvider: {}, usedByModel: {},
      priceOf: priceOf({ "acme/free:free": { inputPerMillion: 0, outputPerMillion: 0 } }),
    });
    expect(result.noAvailableTarget).toBe(false);
    expect(result.selection).toEqual({ instanceId: "or", model: "acme/free:free" });
    expect(result.candidates[0]!.costTier).toBe("free");
  });

  it("只有付费订阅：选订阅模型（边际成本 0）", () => {
    const result = selectAutoAssignment({
      role: "闲聊",
      instances: [instance({ instanceId: "claude", driverKind: "claudeAgent", billing: "subscription", defaultModel: "claude-sonnet-5", seedModels: ["claude-sonnet-5"], offered: ["claude-sonnet-5"] })],
      usedByProvider: {}, usedByModel: {},
      priceOf: priceOf({ "claude-sonnet-5": { inputPerMillion: 2, outputPerMillion: 10 } }),
    });
    expect(result.selection).toEqual({ instanceId: "claude", model: "claude-sonnet-5" });
    expect(result.candidates[0]!.costTier).toBe("subscription");
    expect(result.candidates[0]!.unitTaskCostUsd).toBe(0);
  });

  it("免费额度见底且未订阅：免费模型不进候选 → 无可用目标", () => {
    const health = (_i: string, _m: string): AutoAssignHealth => ({ freeQuotaExhausted: true });
    const result = selectAutoAssignment({
      role: "闲聊",
      instances: [instance({ instanceId: "or", driverKind: "openrouter", defaultModel: "acme/free:free", seedModels: ["acme/free:free"], offered: ["acme/free:free"] })],
      usedByProvider: {}, usedByModel: {}, health,
      priceOf: priceOf({ "acme/free:free": { inputPerMillion: 0, outputPerMillion: 0 } }),
    });
    expect(result.noAvailableTarget).toBe(true);
    expect(result.selection).toBeNull();
    expect(result.assignmentReason).toEqual(["no-available-target"]);
    expect(result.excluded.some((e) => e.reasons.includes("free-quota-exhausted"))).toBe(true);
  });

  it("全部不可用：无可用目标，回退标记", () => {
    const result = selectAutoAssignment({
      role: "闲聊",
      instances: [
        instance({ instanceId: "a", state: "unavailable", defaultModel: "m-a", seedModels: ["m-a"], offered: ["m-a"] }),
        instance({ instanceId: "b", authenticated: false, defaultModel: "m-b", seedModels: ["m-b"], offered: ["m-b"] }),
      ],
      usedByProvider: {}, usedByModel: {},
    });
    expect(result.noAvailableTarget).toBe(true);
    expect(result.selection).toBeNull();
  });

  it("高延迟厂商且有更好选择：选低延迟厂商", () => {
    const health = (instanceId: string): AutoAssignHealth =>
      instanceId === "slow" ? { latencyP50Ms: 25_000 } : { latencyP50Ms: 500 };
    const result = selectAutoAssignment({
      role: "闲聊",
      instances: [
        instance({ instanceId: "slow", driverKind: "claudeAgent", defaultModel: "claude-sonnet-5", seedModels: ["claude-sonnet-5"], offered: ["claude-sonnet-5"] }),
        instance({ instanceId: "fast", driverKind: "codex", defaultModel: "gpt-5.4", seedModels: ["gpt-5.4"], offered: ["gpt-5.4"] }),
      ],
      usedByProvider: {}, usedByModel: {},
      health: (i, _m) => health(i),
      priceOf: priceOf({ "claude-sonnet-5": { inputPerMillion: 2, outputPerMillion: 10 }, "gpt-5.4": { inputPerMillion: 2.5, outputPerMillion: 15 } }),
    });
    expect(result.selection?.instanceId).toBe("fast");
    expect(result.candidates.some((c) => c.instanceId === "slow" && c.reasons.includes("last-resort:latency"))).toBe(true);
  });

  it("联不通厂商：整厂商排除", () => {
    const result = selectAutoAssignment({
      role: "闲聊",
      instances: [
        instance({ instanceId: "down", state: "unavailable", defaultModel: "m-down", seedModels: ["m-down"], offered: ["m-down"] }),
        instance({ instanceId: "up", defaultModel: "m-up", seedModels: ["m-up"], offered: ["m-up"] }),
      ],
      usedByProvider: {}, usedByModel: {},
      priceOf: priceOf({ "m-up": { inputPerMillion: 0, outputPerMillion: 0 } }),
    });
    expect(result.selection?.instanceId).toBe("up");
    expect(result.excluded).toContainEqual({ instanceId: "down", model: null, reasons: ["not-available"] });
  });

  it("单厂商占比超阈值：同档内降权，选另一个厂商", () => {
    const result = selectAutoAssignment({
      role: "闲聊",
      instances: [
        instance({ instanceId: "crowded", defaultModel: "m-c", seedModels: ["m-c"], offered: ["m-c"] }),
        instance({ instanceId: "spare", defaultModel: "m-s", seedModels: ["m-s"], offered: ["m-s"] }),
      ],
      usedByProvider: { crowded: 9, spare: 0 },
      usedByModel: { "crowded/m-c": 9 },
      priceOf: priceOf({ "m-c": { inputPerMillion: 0, outputPerMillion: 0 }, "m-s": { inputPerMillion: 0, outputPerMillion: 0 } }),
    });
    expect(result.selection?.instanceId).toBe("spare");
    expect(result.candidates.some((c) => c.instanceId === "crowded" && c.demoted && c.reasons.includes("demoted:provider-share"))).toBe(true);
  });
});

describe("第 1 层能力下限 与 第 2 层边际成本", () => {
  it("代码角色淘汰 flash/mini 模型，保留 high", () => {
    const result = selectAutoAssignment({
      role: "后端工程师",
      instances: [instance({
        instanceId: "codex", driverKind: "codex",
        defaultModel: "gpt-5.4", seedModels: ["gpt-5.4", "gpt-5.4-mini"], offered: ["gpt-5.4", "gpt-5.4-mini"],
      })],
      usedByProvider: {}, usedByModel: {},
      priceOf: priceOf({ "gpt-5.4": { inputPerMillion: 2.5, outputPerMillion: 15 }, "gpt-5.4-mini": { inputPerMillion: 0.75, outputPerMillion: 4.5 } }),
    });
    expect(result.selection).toEqual({ instanceId: "codex", model: "gpt-5.4" });
    expect(result.excluded.some((e) => e.model === "gpt-5.4-mini" && e.reasons.includes("capability-below-floor"))).toBe(true);
  });

  it("按量付费同厂商：按单位任务成本选更便宜的", () => {
    const result = selectAutoAssignment({
      role: "闲聊",
      instances: [instance({
        instanceId: "codex", driverKind: "codex",
        defaultModel: "gpt-5.4", seedModels: ["gpt-5.4", "gpt-5.4-mini"], offered: ["gpt-5.4", "gpt-5.4-mini"],
      })],
      usedByProvider: {}, usedByModel: {},
      priceOf: priceOf({ "gpt-5.4": { inputPerMillion: 2.5, outputPerMillion: 15 }, "gpt-5.4-mini": { inputPerMillion: 0.75, outputPerMillion: 4.5 } }),
    });
    expect(result.selection?.model).toBe("gpt-5.4-mini");
  });

  it("免费池优先于订阅、订阅优先于按量", () => {
    const result = selectAutoAssignment({
      role: "闲聊",
      instances: [
        instance({ instanceId: "pay", driverKind: "codex", defaultModel: "gpt-5.4", seedModels: ["gpt-5.4"], offered: ["gpt-5.4"] }),
        instance({ instanceId: "sub", driverKind: "claudeAgent", billing: "subscription", defaultModel: "claude-sonnet-5", seedModels: ["claude-sonnet-5"], offered: ["claude-sonnet-5"] }),
        instance({ instanceId: "free", driverKind: "openrouter", defaultModel: "acme/free:free", seedModels: ["acme/free:free"], offered: ["acme/free:free"] }),
      ],
      usedByProvider: {}, usedByModel: {},
      priceOf: priceOf({
        "gpt-5.4": { inputPerMillion: 2.5, outputPerMillion: 15 },
        "claude-sonnet-5": { inputPerMillion: 2, outputPerMillion: 10 },
        "acme/free:free": { inputPerMillion: 0, outputPerMillion: 0 },
      }),
    });
    expect(result.selection?.instanceId).toBe("free");
  });
});

describe("熔断（连续失败 ≥3 冷却）", () => {
  it("熔断中的模型不进候选", () => {
    const now = 1_000_000;
    const health = (): AutoAssignHealth => ({ consecutiveFailures: 3, circuitOpenUntilMs: now + 60_000 });
    const result = selectAutoAssignment({
      role: "闲聊",
      instances: [instance({ instanceId: "a", defaultModel: "m-a", seedModels: ["m-a"], offered: ["m-a"] })],
      usedByProvider: {}, usedByModel: {}, health, now,
      priceOf: priceOf({ "m-a": { inputPerMillion: 0, outputPerMillion: 0 } }),
    });
    expect(result.noAvailableTarget).toBe(true);
    expect(result.excluded.some((e) => e.reasons.includes("circuit-open"))).toBe(true);
  });
});
