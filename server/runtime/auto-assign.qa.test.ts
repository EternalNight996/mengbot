// server/runtime/auto-assign.qa.test.ts
// QA 独立验收：产品经理列的六类场景 + 新验收（单模型故障不废厂商）+ 可解释输出。
// 与后端架构师的 auto-assign.test.ts 并存：这里按验收口径断言，不复制其实现假设。
import { describe, expect, it } from "vitest";
import {
  selectAutoAssignment, toModelAssignment,
  type AutoAssignInstance, type UnitTaskPrice,
} from "./auto-assign.ts";

function inst(partial: Partial<AutoAssignInstance> & { instanceId: string }): AutoAssignInstance {
  const offered = partial.offered ?? [...(partial.seedModels ?? []), ...(partial.defaultModel ? [partial.defaultModel] : [])];
  return {
    driverKind: "openrouter",
    state: "available",
    authenticated: true,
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

const prices = (table: Record<string, UnitTaskPrice>) => (model: string) => table[model] ?? null;
const zero: UnitTaskPrice = { inputPerMillion: 0, outputPerMillion: 0 };

describe("验收 · 六类场景", () => {
  it("1 只有免费：唯一免费模型被选中，不当成不可用", () => {
    const result = selectAutoAssignment({
      role: "闲聊",
      instances: [inst({ instanceId: "or", defaultModel: "acme/free:free", seedModels: ["acme/free:free"] })],
      usedByProvider: {}, usedByModel: {},
      priceOf: prices({ "acme/free:free": zero }),
    });
    expect(result.noAvailableTarget).toBe(false);
    expect(result.selection).toEqual({ instanceId: "or", model: "acme/free:free" });
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]).toMatchObject({ costTier: "free", unitTaskCostUsd: 0, demoted: false });
    expect(result.assignmentReason).toContain("cost:free");
    expect(result.excluded).toEqual([]);
  });

  it("2 只有付费订阅：订阅模型可被选中，边际成本记 0", () => {
    const result = selectAutoAssignment({
      role: "闲聊",
      instances: [inst({
        instanceId: "claude", driverKind: "claudeAgent", billing: "subscription",
        defaultModel: "claude-sonnet-5", seedModels: ["claude-sonnet-5"],
      })],
      usedByProvider: {}, usedByModel: {},
      priceOf: prices({ "claude-sonnet-5": { inputPerMillion: 2, outputPerMillion: 10 } }),
    });
    expect(result.selection).toEqual({ instanceId: "claude", model: "claude-sonnet-5" });
    expect(result.candidates[0]).toMatchObject({ costTier: "subscription", unitTaskCostUsd: 0 });
    expect(result.assignmentReason).toContain("cost:subscription");
  });

  it("3 免费额度见底：免费模型硬排除，改用可用的付费模型并说明原因", () => {
    const result = selectAutoAssignment({
      role: "闲聊",
      instances: [
        inst({ instanceId: "or", defaultModel: "acme/free:free", seedModels: ["acme/free:free"] }),
        inst({ instanceId: "paid", driverKind: "codex", defaultModel: "gpt-5.4", seedModels: ["gpt-5.4"] }),
      ],
      usedByProvider: {}, usedByModel: {},
      health: (instanceId) => instanceId === "or" ? { freeQuotaExhausted: true } : undefined,
      priceOf: prices({
        "acme/free:free": zero,
        "gpt-5.4": { inputPerMillion: 2.5, outputPerMillion: 15 },
      }),
    });
    expect(result.selection?.instanceId).toBe("paid");
    expect(result.excluded).toContainEqual({ instanceId: "or", model: "acme/free:free", reasons: ["free-quota-exhausted"] });
    expect(result.candidates.some((c) => c.instanceId === "paid" && c.costTier === "metered")).toBe(true);
  });

  it("4 全部不可用：返回 noAvailableTarget，且每个来源都有排除原因", () => {
    const result = selectAutoAssignment({
      role: "闲聊",
      instances: [
        inst({ instanceId: "down", state: "unavailable", defaultModel: "m-down", seedModels: ["m-down"] }),
        inst({ instanceId: "signed-out", authenticated: false, defaultModel: "m-out", seedModels: ["m-out"] }),
        inst({ instanceId: "quota", defaultModel: "free:free", seedModels: ["free:free"] }),
      ],
      usedByProvider: {}, usedByModel: {},
      health: (instanceId) => instanceId === "quota" ? { freeQuotaExhausted: true } : undefined,
      priceOf: prices({ "free:free": zero }),
    });
    expect(result.noAvailableTarget).toBe(true);
    expect(result.selection).toBeNull();
    expect(result.assignmentReason).toEqual(["no-available-target"]);
    expect(result.candidates).toEqual([]);
    const covered = new Set(result.excluded.map((entry) => entry.instanceId));
    expect([...covered].sort()).toEqual(["down", "quota", "signed-out"]);
    expect(toModelAssignment(result).noAvailableTarget).toBe(true);
  });

  it("5 高延迟且有更好选择：同成本档内降权高延迟，选低延迟", () => {
    const result = selectAutoAssignment({
      role: "闲聊",
      instances: [
        inst({ instanceId: "slow", driverKind: "claudeAgent", billing: "subscription", defaultModel: "claude-sonnet-5", seedModels: ["claude-sonnet-5"] }),
        inst({ instanceId: "fast", driverKind: "codex", billing: "subscription", defaultModel: "gpt-5.4", seedModels: ["gpt-5.4"] }),
      ],
      usedByProvider: {}, usedByModel: {},
      health: (instanceId) => instanceId === "slow" ? { latencyP50Ms: 9_000 } : { latencyP50Ms: 800 },
      priceOf: prices({
        "claude-sonnet-5": { inputPerMillion: 2, outputPerMillion: 10 },
        "gpt-5.4": { inputPerMillion: 2.5, outputPerMillion: 15 },
      }),
    });
    expect(result.selection?.instanceId).toBe("fast");
    const slow = result.candidates.find((c) => c.instanceId === "slow")!;
    expect(slow.demoted).toBe(true);
    expect(slow.reasons).toContain("demoted:latency");
  });

  it("6 联不通厂商：整厂商排除，不能靠质量分被选中", () => {
    const result = selectAutoAssignment({
      role: "闲聊",
      instances: [
        inst({ instanceId: "dead", driverKind: "claudeAgent", state: "unavailable", defaultModel: "claude-opus-4", seedModels: ["claude-opus-4"] }),
        inst({ instanceId: "ok", driverKind: "codex", defaultModel: "gpt-5.4-mini", seedModels: ["gpt-5.4-mini"] }),
      ],
      usedByProvider: {}, usedByModel: {},
      priceOf: prices({
        "claude-opus-4": { inputPerMillion: 15, outputPerMillion: 75 },
        "gpt-5.4-mini": { inputPerMillion: 0.75, outputPerMillion: 4.5 },
      }),
    });
    expect(result.selection?.instanceId).toBe("ok");
    expect(result.excluded).toContainEqual({ instanceId: "dead", model: null, reasons: ["not-available"] });
  });

  it("7 单厂商占比超阈值：同档内降权，改选占比低的厂商", () => {
    const result = selectAutoAssignment({
      role: "闲聊",
      instances: [
        inst({ instanceId: "crowded", defaultModel: "m-c", seedModels: ["m-c"] }),
        inst({ instanceId: "spare", defaultModel: "m-s", seedModels: ["m-s"] }),
      ],
      usedByProvider: { crowded: 9, spare: 0 },
      usedByModel: { "crowded/m-c": 9 },
      priceOf: prices({ "m-c": zero, "m-s": zero }),
    });
    expect(result.selection?.instanceId).toBe("spare");
    expect(result.candidates.find((c) => c.instanceId === "crowded")).toMatchObject({ demoted: true });
    expect(result.candidates.find((c) => c.instanceId === "crowded")!.reasons).toContain("demoted:provider-share");
  });
});

describe("验收 · 单模型故障不废整个厂商", () => {
  const now = 1_000_000;

  it("同厂商一个模型熔断，另一个模型仍可被选中", () => {
    const result = selectAutoAssignment({
      role: "闲聊",
      instances: [inst({
        instanceId: "claude", driverKind: "claudeAgent",
        defaultModel: "claude-sonnet-5", seedModels: ["claude-sonnet-5", "claude-haiku-5-5"],
        offered: ["claude-sonnet-5", "claude-haiku-5-5"],
      })],
      usedByProvider: {}, usedByModel: {},
      health: (_instanceId, model) => model === "claude-sonnet-5"
        ? { consecutiveFailures: 3, circuitOpenUntilMs: now + 60_000 }
        : { consecutiveFailures: 0 },
      now,
      priceOf: prices({
        "claude-sonnet-5": { inputPerMillion: 2, outputPerMillion: 10 },
        "claude-haiku-5-5": { inputPerMillion: 0.5, outputPerMillion: 2 },
      }),
    });
    expect(result.selection).toEqual({ instanceId: "claude", model: "claude-haiku-5-5" });
    expect(result.excluded).toContainEqual({ instanceId: "claude", model: "claude-sonnet-5", reasons: ["circuit-open"] });
    // 厂商本身没有被排除
    expect(result.excluded.some((entry) => entry.instanceId === "claude" && entry.model === null)).toBe(false);
  });

  it("同厂商一个模型失败率超 20% 只降它自己，健康模型优先", () => {
    const result = selectAutoAssignment({
      role: "闲聊",
      instances: [inst({
        instanceId: "codex", driverKind: "codex",
        defaultModel: "gpt-5.4", seedModels: ["gpt-5.4", "gpt-5.4-mini"],
        offered: ["gpt-5.4", "gpt-5.4-mini"],
      })],
      usedByProvider: {}, usedByModel: {},
      health: (_instanceId, model) => model === "gpt-5.4" ? { failureRate: 0.45 } : { failureRate: 0 },
      priceOf: prices({
        "gpt-5.4": { inputPerMillion: 2.5, outputPerMillion: 15 },
        "gpt-5.4-mini": { inputPerMillion: 0.75, outputPerMillion: 4.5 },
      }),
    });
    expect(result.selection?.model).toBe("gpt-5.4-mini");
    expect(result.candidates.find((c) => c.model === "gpt-5.4")).toMatchObject({ demoted: true });
    expect(result.candidates.find((c) => c.model === "gpt-5.4")!.reasons).toContain("demoted:failure-rate");
  });
});

describe("验收 · 分档与可解释", () => {
  it("角色能力下限：代码角色淘汰低能力档模型", () => {
    const result = selectAutoAssignment({
      role: "后端工程师",
      instances: [inst({
        instanceId: "codex", driverKind: "codex",
        defaultModel: "gpt-5.4", seedModels: ["gpt-5.4", "gpt-5.4-mini"],
        offered: ["gpt-5.4", "gpt-5.4-mini"],
      })],
      usedByProvider: {}, usedByModel: {},
      priceOf: prices({
        "gpt-5.4": { inputPerMillion: 2.5, outputPerMillion: 15 },
        "gpt-5.4-mini": { inputPerMillion: 0.75, outputPerMillion: 4.5 },
      }),
    });
    expect(result.selection).toEqual({ instanceId: "codex", model: "gpt-5.4" });
    expect(result.excluded).toContainEqual({ instanceId: "codex", model: "gpt-5.4-mini", reasons: ["capability-below-floor"] });
  });

  it("成本分档优先：免费 > 订阅 > 按量，均衡不能跨档", () => {
    const result = selectAutoAssignment({
      role: "闲聊",
      instances: [
        inst({ instanceId: "free", defaultModel: "m-free:free", seedModels: ["m-free:free"] }),
        inst({ instanceId: "sub", driverKind: "claudeAgent", billing: "subscription", defaultModel: "claude-sonnet-5", seedModels: ["claude-sonnet-5"] }),
        inst({ instanceId: "paid", driverKind: "codex", defaultModel: "gpt-5.4", seedModels: ["gpt-5.4"] }),
      ],
      // 免费与订阅都被均衡降权，按量很干净；仍必须选免费（不跨档）
      usedByProvider: { free: 9, sub: 9, paid: 0 },
      usedByModel: { "free/m-free:free": 9, "sub/claude-sonnet-5": 9 },
      priceOf: prices({
        "m-free:free": zero,
        "claude-sonnet-5": { inputPerMillion: 2, outputPerMillion: 10 },
        "gpt-5.4": { inputPerMillion: 2.5, outputPerMillion: 15 },
      }),
    });
    expect(result.selection?.instanceId).toBe("free");
  });

  it("候选清单含选中者、按最优在前；assignmentReason 非空", () => {
    const result = selectAutoAssignment({
      role: "闲聊",
      instances: [
        inst({ instanceId: "a", defaultModel: "m-a", seedModels: ["m-a"] }),
        inst({ instanceId: "b", defaultModel: "m-b", seedModels: ["m-b"] }),
      ],
      usedByProvider: {}, usedByModel: {},
      priceOf: prices({ "m-a": zero, "m-b": zero }),
    });
    expect(result.selection).not.toBeNull();
    expect(result.candidates[0]).toMatchObject(result.selection!);
    expect(result.assignmentReason.length).toBeGreaterThan(0);
    expect(toModelAssignment(result)).toMatchObject({
      assignmentReason: result.assignmentReason,
      noAvailableTarget: false,
      candidates: result.candidates,
    });
  });
});

describe("验收 · 不可用模型不落到新员工默认值", () => {
  // 现场：只开了 DSH 和火山；新建「安全架构师」自动选了
  // deepseek-official/deepseek-v4-pro（失败率 100%），而健康的 DeepSeek-V4-Pro（8%）排在 #2。
  // 两个候选都被厂商占比降权时，旧排序只看 demoted 布尔值，100% 失败者仍可靠延迟/用量胜出。
  it("两个候选都被厂商占比降权时，100% 失败的不会赢过 8% 失败的", () => {
    const result = selectAutoAssignment({
      role: "安全架构师",
      instances: [inst({
        instanceId: "dsh", driverKind: "deepseekAgent", billing: "subscription",
        defaultModel: "deepseek-official/deepseek-v4-pro",
        seedModels: ["deepseek-official/deepseek-v4-pro", "DeepSeek-V4-Pro"],
        offered: ["deepseek-official/deepseek-v4-pro", "DeepSeek-V4-Pro"],
      })],
      usedByProvider: { dsh: 9 }, usedByModel: {},
      health: (_instanceId, model) => model === "deepseek-official/deepseek-v4-pro"
        ? { failureRate: 1 } : { failureRate: 0.08 },
    });
    expect(result.selection).toEqual({ instanceId: "dsh", model: "DeepSeek-V4-Pro" });
    expect(result.candidates[0]?.model).toBe("DeepSeek-V4-Pro");
    const dead = result.candidates.find((candidate) => candidate.model === "deepseek-official/deepseek-v4-pro")!;
    expect(dead.reasons).toContain("last-resort:failure");
  });

  it("同档、同为厂商占比降权时，30% 失败仍排在 8% 之后", () => {
    const result = selectAutoAssignment({
      role: "安全架构师",
      instances: [inst({
        instanceId: "dsh", driverKind: "deepseekAgent", billing: "subscription",
        defaultModel: "deepseek-official/deepseek-v4-pro",
        seedModels: ["deepseek-official/deepseek-v4-pro", "DeepSeek-V4-Pro"],
        offered: ["deepseek-official/deepseek-v4-pro", "DeepSeek-V4-Pro"],
      })],
      usedByProvider: { dsh: 9 }, usedByModel: {},
      health: (_instanceId, model) => model === "deepseek-official/deepseek-v4-pro"
        ? { failureRate: 0.3 } : { failureRate: 0.08 },
    });
    expect(result.selection?.model).toBe("DeepSeek-V4-Pro");
    const failing = result.candidates.find((candidate) => candidate.model === "deepseek-official/deepseek-v4-pro")!;
    expect(failing.reasons).toContain("demoted:failure-rate");
    expect(failing.reasons).not.toContain("last-resort:failure");
  });

  it("近乎全失败的免费模型不会压过健康的按量模型", () => {
    const result = selectAutoAssignment({
      role: "闲聊",
      instances: [
        inst({ instanceId: "free", defaultModel: "m-free:free", seedModels: ["m-free:free"] }),
        inst({ instanceId: "paid", driverKind: "codex", defaultModel: "gpt-5.4", seedModels: ["gpt-5.4"] }),
      ],
      usedByProvider: {}, usedByModel: {},
      health: (_instanceId, model) => model === "m-free:free" ? { failureRate: 1 } : { failureRate: 0 },
      priceOf: prices({
        "m-free:free": zero,
        "gpt-5.4": { inputPerMillion: 2.5, outputPerMillion: 15 },
      }),
    });
    expect(result.selection).toEqual({ instanceId: "paid", model: "gpt-5.4" });
  });

  it("只剩一个近乎全失败的候选时仍然可选，不静默失败", () => {
    const result = selectAutoAssignment({
      role: "闲聊",
      instances: [inst({ instanceId: "only", defaultModel: "m-only", seedModels: ["m-only"] })],
      usedByProvider: {}, usedByModel: {},
      health: () => ({ failureRate: 1 }),
    });
    expect(result.selection).toEqual({ instanceId: "only", model: "m-only" });
    expect(result.candidates[0]?.reasons).toContain("last-resort:failure");
    expect(result.noAvailableTarget).toBe(false);
  });
});
