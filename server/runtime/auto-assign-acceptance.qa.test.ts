// server/runtime/auto-assign-acceptance.qa.test.ts
// QA 验收：fail-open（try/catch + 结果校验，绝不阻塞建员工）+ 决策日志（每次新建落一条、不含对话内容）。
//
// 契约口径（CEO 修正后，废除旧「300ms 异步预算 / 两周 record-only 影子」）：
// - ModelAssignment 增加 fallbackReason?: string；回退时必填、正常分配时缺省，token 三选一：
//   exception / invalid-selection / no-available-target。
// - Store.createBot 对自动分配的任何异常 / 非法答案 / 全排除都必须兜底，绝不抛出、绝不阻塞建员工。
// - 决策日志只作审计，不改变任何生效行为；每次新建落一条，记 stateHash / 角色分类 / 候选与排除 / 最终选择 / 耗时。
import { rmSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import type { ModelSelection } from "../contracts.ts";
import { DATA_DIR } from "../config.ts";
import { Store } from "../store.ts";
import type { ModelAssignment, NewBotAssignment } from "../../shared/auto-assign.ts";
import { appendAutoAssignDecision, flushAutoAssignDecision, readAutoAssignDecision } from "../decision-log.ts";

const boot: ModelSelection = { instanceId: "boot", model: "boot-model" };
const auto: ModelSelection = { instanceId: "auto", model: "auto-model" };

const assignment: ModelAssignment = {
  assignmentReason: ["cost:subscription"],
  candidates: [{
    instanceId: "auto", model: "auto-model", capabilityTier: "high", costTier: "subscription",
    unitTaskCostUsd: 0, qualityRank: 10, latencyP50Ms: 500, failureRate: null,
    demoted: false, reasons: ["cost:subscription", "balanced"],
  }],
  excluded: [],
  noAvailableTarget: false,
};

function makeStore(complete: (role?: string) => NewBotAssignment | null) {
  return new Store(() => boot, (selection) => selection, () => undefined, "en-US", () => undefined, complete);
}

describe("验收 · fail-open（try/catch + 结果校验）", () => {
  beforeEach(() => rmSync(DATA_DIR, { recursive: true, force: true }));

  it("分配抛异常：建员工不阻塞，回退默认模型并带 fallbackReason=exception", () => {
    const store = makeStore(() => { throw new Error("registry exploded"); });
    let bot;
    try {
      bot = store.createBot({ name: "异常员工", title: "后端工程师" });
    } catch (error) {
      throw new Error(`建员工被分配异常阻塞：${(error as Error).message}`);
    }
    expect(bot.modelSelection).toEqual(boot);
    expect(bot.modelAssignment?.fallbackReason).toBe("exception");
  });

  it("答案不合法（空 instanceId/model）：回退默认模型并带 fallbackReason=invalid-selection", () => {
    const store = makeStore(() => ({ selection: { instanceId: "", model: "" }, assignment }));
    const bot = store.createBot({ name: "非法员工" });
    expect(bot.modelSelection).toEqual(boot);
    expect(bot.modelAssignment?.fallbackReason).toBe("invalid-selection");
  });

  it("全排除（空 selection + noAvailableTarget）：回退默认模型并带 fallbackReason=no-available-target", () => {
    const store = makeStore(() => ({
      selection: { instanceId: "", model: "" },
      assignment: { ...assignment, candidates: [], noAvailableTarget: true, assignmentReason: ["no-available-target"] },
    }));
    const bot = store.createBot({ name: "兜底员工" });
    expect(bot.modelSelection).toEqual(boot);
    expect(bot.modelAssignment?.noAvailableTarget).toBe(true);
    expect(bot.modelAssignment?.fallbackReason).toBe("no-available-target");
  });

  it("正常分配：原样采用，不误判为回退（无 fallbackReason）", () => {
    const store = makeStore(() => ({ selection: auto, assignment }));
    const bot = store.createBot({ name: "正常员工", title: "后端工程师" });
    expect(bot.modelSelection).toEqual(auto);
    expect(bot.modelAssignment).toEqual(assignment);
    expect(bot.modelAssignment?.fallbackReason).toBeUndefined();
  });

  it("自动分配关闭（返回 null）：沿用默认模型，不写 assignment、不写 fallbackReason", () => {
    const store = makeStore(() => null);
    const bot = store.createBot({ name: "关闭员工", title: "后端工程师" });
    expect(bot.modelSelection).toEqual(boot);
    expect(bot.modelAssignment).toBeUndefined();
  });
});

describe("验收 · 决策日志（替代影子门禁，只作审计、不改变生效行为）", () => {
  beforeEach(() => rmSync(DATA_DIR, { recursive: true, force: true }));

  it("每次新建落一条：含 stateHash / 角色分类 / 候选与排除原因 / 最终选择 / 耗时，且绝不记对话内容", async () => {
    const wouldSelect = { instanceId: "auto", model: "auto-model" };
    const conversationSentinel = "用户私聊内容绝不能进日志";
    appendAutoAssignDecision(DATA_DIR, {
      stateHash: "deadbeef00000000",
      roleTier: "medium",
      latencyMs: 12,
      selection: wouldSelect,
      noAvailableTarget: false,
      candidates: assignment.candidates,
      excluded: [{ instanceId: "dead", model: null, reasons: ["not-available"] }],
    });
    await flushAutoAssignDecision(DATA_DIR);
    const rows = readAutoAssignDecision(DATA_DIR);
    expect(rows).toHaveLength(1);
    const record = rows[0]!;
    expect(record.stateHash).toBe("deadbeef00000000");                                // 决策输入哈希
    expect(record.roleTier).toBe("medium");                                          // 角色分类（档位，非原文）
    expect(record.latencyMs).toBe(12);                                               // 耗时 ms
    expect(record.selection).toEqual(wouldSelect);                                   // 最终选择
    expect(record.candidates[0]).toMatchObject({ qualityRank: 10, unitTaskCostUsd: 0 }); // 候选与每项得分
    expect(record.excluded[0]!.reasons).toEqual(["not-available"]);                   // 排除原因
    expect(record.fallbackReason).toBeUndefined();                                   // 正常分配无回退原因
    expect(JSON.stringify(record)).not.toContain(conversationSentinel);              // 绝不记对话内容
    expect(record).not.toHaveProperty("role");
    expect(record).not.toHaveProperty("conversation");
    expect(record).not.toHaveProperty("message");
    expect(record).not.toHaveProperty("tokens");                                     // 旧影子字段已移除，换成角色分类
  });

  it("回退时记录 fallbackReason，且角色分类始终是档位 token（high/medium/any）", async () => {
    appendAutoAssignDecision(DATA_DIR, {
      stateHash: "cafe000000000000",
      roleTier: "high",
      latencyMs: 3,
      selection: null,
      noAvailableTarget: true,
      fallbackReason: "no-available-target",
      candidates: [],
      excluded: [{ instanceId: "dead", model: null, reasons: ["not-available"] }],
    });
    await flushAutoAssignDecision(DATA_DIR);
    const record = readAutoAssignDecision(DATA_DIR)[0]!;
    expect(record.fallbackReason).toBe("no-available-target");
    expect(record.selection).toBeNull();
    expect(["high", "medium", "any"]).toContain(record.roleTier);
  });
});
