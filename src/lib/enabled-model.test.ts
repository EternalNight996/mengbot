import { describe, expect, it } from "vitest";

import { firstEnabledSelection, keepEnabledSelection } from "./enabled-model";

const instance = (instanceId: string, state: string, model?: string) => ({
  instanceId,
  snapshot: { state },
  models: model ? { default: model, options: [{ id: model }] } : undefined,
});

describe("a new bot never inherits a switched-off provider", () => {
  it("picks the first ready provider that is not switched off", () => {
    const instances = [instance("claude", "available", "claude-sonnet-5"), instance("kimi", "available", "kimi-k2")];
    expect(firstEnabledSelection(instances, new Set(["claude"]))).toEqual({ instanceId: "kimi", model: "kimi-k2" });
  });

  it("skips providers that are not ready or name no model", () => {
    const instances = [instance("claude", "needs-setup", "claude-sonnet-5"), instance("empty", "available"), instance("codex", "available", "gpt-5")];
    expect(firstEnabledSelection(instances, new Set())).toEqual({ instanceId: "codex", model: "gpt-5" });
  });

  it("answers null when nothing is left", () => {
    expect(firstEnabledSelection([instance("claude", "available", "claude-sonnet-5")], new Set(["claude"]))).toBeNull();
  });

  it("keeps the template's choice when it is switched on, and falls back when it is not", () => {
    const template = { instanceId: "claude", model: "claude-sonnet-5" };
    expect(keepEnabledSelection(template, new Set(), { instanceId: "kimi", model: "kimi-k2" })).toEqual(template);
    expect(keepEnabledSelection(template, new Set(["claude"]), { instanceId: "kimi", model: "kimi-k2" }))
      .toEqual({ instanceId: "kimi", model: "kimi-k2" });
    expect(keepEnabledSelection(template, new Set(["claude"]), null)).toBeUndefined();
  });
});
