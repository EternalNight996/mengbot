// server/runtime/auto-assign-regression.test.ts
// 回归：模板自带模型仍优先；用户手动改过的模型不被自动分配改回；关闭开关走默认模型。
// 走真实 Store 创建/落盘/重载，而不是只测纯函数。
import { rmSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import type { ModelSelection } from "../contracts.ts";
import { DATA_DIR } from "../config.ts";
import { Store } from "../store.ts";
import type { ModelAssignment } from "../../shared/auto-assign.ts";

const template: ModelSelection = { instanceId: "template", model: "template-model" };
const auto: ModelSelection = { instanceId: "auto", model: "auto-model" };
const manual: ModelSelection = { instanceId: "manual", model: "manual-model" };
const fallback: ModelSelection = { instanceId: "fallback", model: "fallback-model" };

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

function makeStore(autoResult: "assign" | "none" = "assign") {
  const asked: Array<string | undefined> = [];
  const store = new Store(
    () => fallback,
    (selection) => selection,
    () => undefined,
    "en-US",
    () => undefined,
    (role) => {
      asked.push(role);
      return autoResult === "none" ? null : { selection: auto, assignment };
    },
  );
  return { store, asked };
}

describe("回归：新建员工的模型选择", () => {
  beforeEach(() => rmSync(DATA_DIR, { recursive: true, force: true }));

  it("模板自带模型优先：不调用自动分配，也不写 assignment", () => {
    const { store, asked } = makeStore();
    const bot = store.createBot({ name: "模板员工", title: "后端工程师", modelSelection: template });
    expect(asked).toEqual([]);
    expect(bot.modelSelection).toEqual(template);
    expect(bot.modelAssignment).toBeUndefined();
    expect(new Store(() => fallback).bot(bot.id)?.modelSelection).toEqual(template);
  });

  it("没有模板模型时走自动分配，并落盘 assignment", () => {
    const { store, asked } = makeStore();
    const bot = store.createBot({ name: "自动员工", title: "后端工程师" });
    expect(asked).toEqual(["后端工程师"]);
    expect(bot.modelSelection).toEqual(auto);
    expect(bot.modelAssignment).toEqual(assignment);
    const reloaded = new Store(() => fallback).bot(bot.id);
    expect(reloaded?.modelSelection).toEqual(auto);
    expect(reloaded?.modelAssignment).toEqual(assignment);
  });

  it("用户手动改过的模型永不被自动分配改回", () => {
    const { store, asked } = makeStore();
    const bot = store.createBot({ name: "手动员工" });
    store.patchBot(bot.id, { modelSelection: manual });
    expect(store.bot(bot.id)?.modelSelection).toEqual(manual);
    // 重载不触发任何自动分配
    const reloaded = new Store(() => fallback, (selection) => selection, () => undefined, "en-US", () => undefined, () => {
      throw new Error("auto-assign must not run while loading bots");
    });
    expect(reloaded.bot(bot.id)?.modelSelection).toEqual(manual);
    expect(asked).toHaveLength(1);
  });

  it("开关关闭（自动分配返回 null）时沿用默认模型，不写 assignment", () => {
    const { store } = makeStore("none");
    const bot = store.createBot({ name: "关闭员工", title: "后端工程师" });
    expect(bot.modelSelection).toEqual(fallback);
    expect(bot.modelAssignment).toBeUndefined();
  });
});
