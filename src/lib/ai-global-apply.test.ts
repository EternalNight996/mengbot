import { describe, expect, it } from "vitest";

import { planGlobalApply, botSelectionForModel } from "./ai-global-apply";
import type { InstanceInfo } from "@/state/store";

const selection = (instanceId: string, model: string) => ({ instanceId, model });

function instance(overrides: Partial<InstanceInfo> & { instanceId: string }): InstanceInfo {
  return {
    driverKind: "openai-compat",
    displayName: overrides.instanceId,
    snapshot: { state: "available" },
    models: { default: "", options: [] },
    ...overrides,
  } as InstanceInfo;
}

const account = instance({
  instanceId: "mengbotAccount",
  displayName: "MengBot account",
  models: { default: "mengbot-deepseek-flash", options: [{ id: "mengbot-deepseek-flash", label: "Flash" }, { id: "mengbot-deepseek-pro", label: "Pro" }] },
});
const harness = instance({
  instanceId: "deepseek",
  driverKind: "deepseekAgent",
  displayName: "DeepSeek Harness",
  access: "custom",
  models: { default: "deepseek-v4", options: [{ id: "deepseek-v4", label: "V4" }, { id: "deepseek-v4-pro", label: "V4 Pro" }] },
});

describe("the engine selection a capability model names", () => {
  it("takes the instance out of an own instance/model id", () => {
    expect(botSelectionForModel("own:deepseek/deepseek-v4-pro", [account, harness])).toEqual(selection("deepseek", "deepseek-v4-pro"));
  });

  it("resolves an aggregate model through the app-managed account instance", () => {
    expect(botSelectionForModel("mb:mengbot-deepseek-pro", [account, harness])).toEqual(selection("mengbotAccount", "mengbot-deepseek-pro"));
  });

  it("falls back to whichever instance really offers the model", () => {
    expect(botSelectionForModel("own:deepseek-v4", [account, harness])).toEqual(selection("deepseek", "deepseek-v4"));
  });

  it("names nothing when no instance can run the model", () => {
    expect(botSelectionForModel("mb:not-installed-anywhere", [account, harness])).toBeUndefined();
    expect(botSelectionForModel(undefined, [account, harness])).toBeUndefined();
    // An own instance id whose model that instance no longer lists is not guessed.
    expect(botSelectionForModel("own:deepseek/removed-model", [account, harness])).toBeUndefined();
  });
});

describe("apply to every bot", () => {
  const bots = [
    { id: "a", modelSelection: selection("claude", "opus") },
    { id: "b", modelSelection: selection("deepseek", "deepseek-v4-pro") },
    { id: "c", modelSelection: selection("claude", "sonnet"), hidden: true },
    { id: "d", modelSelection: selection("claude", "sonnet"), archivedAt: 1 },
  ];

  it("names the bots that would really change, skipping the one already on that model", () => {
    const plan = planGlobalApply({ modelId: "own:deepseek/deepseek-v4-pro", instances: [account, harness], bots });
    expect(plan.target).toEqual(selection("deepseek", "deepseek-v4-pro"));
    expect(plan.bots.map((bot) => bot.id)).toEqual(["a"]);
  });

  it("does nothing when the model is not wired to any instance", () => {
    const plan = planGlobalApply({ modelId: "mb:nowhere", instances: [account, harness], bots });
    expect(plan.target).toBeUndefined();
    expect(plan.bots).toEqual([]);
  });

  it("never plans a bot write when the chosen model is known degraded or unavailable", () => {
    const blocked = planGlobalApply({ modelId: "mb:mengbot-deepseek-pro", instances: [account, harness], bots, eligible: false });
    expect(blocked.target).toBeUndefined();
    expect(blocked.bots).toEqual([]);
    // Unknown-but-routable is a deliberate manual choice: caller passes true and only real bots change.
    expect(planGlobalApply({ modelId: "mb:mengbot-deepseek-pro", instances: [account, harness], bots, eligible: true }).bots.map((bot) => bot.id)).toEqual(["a", "b"]);
  });

  it("has no target for an automatic capability", () => {
    expect(planGlobalApply({ instances: [account, harness], bots }).bots).toEqual([]);
  });

  it("never lends a realtime-typed model to chat, while its chat sibling still applies", () => {
    const gateway = instance({
      instanceId: "gateway", access: "api",
      models: { default: "gpt-live", options: [
        { id: "gpt-live", label: "GPT Live", modelType: "realtime", declaredType: "realtime", typeSource: "declared", availableTypes: ["chat", "realtime"], routable: true },
        { id: "gpt-chat", label: "GPT Chat", modelType: "chat", typeSource: "adapter", availableTypes: ["chat", "realtime"], routable: true },
      ] },
    });
    expect(botSelectionForModel("own:gateway/gpt-live", [gateway])).toBeUndefined();
    expect(botSelectionForModel("own:gateway/gpt-chat", [gateway])).toEqual(selection("gateway", "gpt-chat"));
    expect(planGlobalApply({ modelId: "own:gateway/gpt-live", instances: [gateway], bots })).toEqual({ bots: [] });
    expect(planGlobalApply({ modelId: "own:gateway/gpt-chat", instances: [gateway], bots }).target).toEqual(selection("gateway", "gpt-chat"));
  });
});
