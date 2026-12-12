// The new-employee completion screen must keep explaining a fallback: the default model that runs plus why.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import type { AutoAssignCandidateView, ModelAssignment } from "../../shared/auto-assign";

const fixture = vi.hoisted(() => ({
  instances: [
    {
      instanceId: "codex",
      displayName: "Codex",
      models: { default: "gpt-5.6", options: [{ id: "gpt-5.6", label: "GPT-5.6" }] },
    },
    {
      instanceId: "claude",
      displayName: "Claude",
      models: { default: "claude-sonnet-4-5", options: [{ id: "claude-sonnet-4-5", label: "Claude Sonnet 4.5" }] },
    },
  ],
  dispatch: vi.fn(),
  api: vi.fn(),
}));

vi.mock("@/state/store", () => ({
  useStore: () => ({ state: { instances: fixture.instances }, dispatch: fixture.dispatch }),
  api: fixture.api,
}));

const { AutoAssignExplanation } = await import("./AutoAssignExplanation");

function candidate(instanceId = "codex", model = "gpt-5.6"): AutoAssignCandidateView {
  return {
    instanceId,
    model,
    capabilityTier: "high",
    costTier: "subscription",
    unitTaskCostUsd: 0,
    qualityRank: 1,
    latencyP50Ms: 900,
    failureRate: 0.01,
    demoted: false,
    reasons: ["cost:subscription"],
  };
}

function assignment(overrides: Partial<ModelAssignment> = {}): ModelAssignment {
  return { assignmentReason: [], candidates: [], excluded: [], noAvailableTarget: false, ...overrides };
}

function employee(
  modelAssignment: ModelAssignment,
  modelSelection: Bot["modelSelection"] = { instanceId: "codex", model: "gpt-5.6" },
): Bot {
  return {
    id: "atlas",
    threadId: "thread-atlas",
    name: "Atlas",
    title: "",
    description: "",
    notifications: true,
    color: "green",
    unread: false,
    messages: [],
    modelSelection,
    modelAssignment,
  } as Bot;
}

function render(bot: Bot): string {
  return renderToStaticMarkup(createElement(AutoAssignExplanation, { bot }));
}

afterEach(() => {
  setLocale("en");
});

describe("AutoAssignExplanation fallbacks", () => {
  it("shows the default model and the exception reason", () => {
    setLocale("zh");

    const markup = render(employee(assignment({ fallbackReason: "exception" })));

    expect(markup).toContain("已用默认模型");
    expect(markup).toContain("自动分配出错");
    expect(markup).toContain('data-auto-assign-fallback="exception"');
    expect(markup).not.toContain("已自动选择");
  });

  it("shows the invalid-selection reason even though the top candidate is not the model in use", () => {
    setLocale("zh");

    const markup = render(employee(
      assignment({ candidates: [candidate()], fallbackReason: "invalid-selection" }),
      { instanceId: "claude", model: "claude-sonnet-4-5" },
    ));

    expect(markup).toContain("已用默认模型");
    expect(markup).toContain("分配结果不合法");
    expect(markup).toContain('data-auto-assign-fallback="invalid-selection"');
    // The result was not adopted, so its candidates must not look like one-click choices.
    expect(markup).not.toContain("候选清单");
    expect(markup).not.toContain("换到这款");
    expect(markup).not.toContain("已自动选择");
  });

  it("keeps the no-target explanation and the excluded list beside the no-available-target reason", () => {
    setLocale("zh");

    const markup = render(employee(assignment({
      noAvailableTarget: true,
      fallbackReason: "no-available-target",
      excluded: [{ instanceId: "codex", model: null, reasons: ["circuit-open"] }],
    })));

    expect(markup).toContain("已用默认模型");
    expect(markup).toContain("当前无可用目标");
    expect(markup).toContain("自动分配暂无可用目标，已用默认模型。");
    expect(markup).toContain("已排除 1 个");
    expect(markup).toContain("连续失败后熔断中");
    expect(markup).toContain('data-auto-assign-fallback="no-available-target"');
  });

  it("shows no fallback note for a normal assignment and keeps the candidate list with its one-click switch", () => {
    setLocale("zh");

    const markup = render(employee(assignment({
      assignmentReason: ["cost:subscription"],
      candidates: [candidate(), candidate("claude", "claude-sonnet-4-5")],
    })));

    expect(markup).not.toContain("已用默认模型");
    expect(markup).not.toContain("data-auto-assign-fallback");
    expect(markup).toContain("已自动选择 Codex 的 GPT-5.6");
    expect(markup).toContain("候选清单");
    expect(markup).toContain("正在使用");
    expect(markup).toContain("换到这款");
  });

  it("stays hidden when a hand-picked model replaced a normal assignment", () => {
    setLocale("zh");

    const markup = render(employee(
      assignment({ candidates: [candidate()] }),
      { instanceId: "claude", model: "claude-sonnet-4-5" },
    ));

    expect(markup).toBe("");
  });

  it("names the exception in English too", () => {
    setLocale("en");

    const markup = render(employee(assignment({ fallbackReason: "exception" })));

    expect(markup).toContain("Default model");
    expect(markup).toContain("automatic assignment failed");
  });
});
