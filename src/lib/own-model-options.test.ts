import { describe, expect, it } from "vitest";

import { resetDisabledEnginesForTests, setEngineDisabled } from "@/lib/engine-disable";
import type { InstanceInfo } from "@/state/store";
import { ownChatModelOptions } from "./own-model-options";

function instance(overrides: Partial<InstanceInfo> & { instanceId: string }): InstanceInfo {
  return {
    driverKind: "deepseekAgent",
    displayName: overrides.instanceId,
    snapshot: { state: "available", authenticated: true },
    access: "custom",
    models: { default: "deepseek-v4", options: [{ id: "deepseek-v4", label: "DeepSeek V4" }, { id: "deepseek-v4-pro", label: "DeepSeek V4 Pro" }] },
    ...overrides,
  } as InstanceInfo;
}

describe("the own models a capability picker may list", () => {
  it("lists a ready provider's models under the instance-scoped id the server resolves", () => {
    const rows = ownChatModelOptions([instance({ instanceId: "deepseek", displayName: "DeepSeek Harness" })]);
    expect(rows.map((row) => row.id)).toEqual(["own:deepseek/deepseek-v4", "own:deepseek/deepseek-v4-pro"]);
    expect(rows[0]).toMatchObject({ capability: "chat", source: "own", provider: "DeepSeek Harness", connected: true });
  });

  it("leaves out a provider that is not signed in, switched off, or blocked", () => {
    const rows = ownChatModelOptions([
      // A sign-in engine that is installed but signed out is not something a bot can run yet; a plain
      // endpoint (access "custom") has no sign-in to wait for, which is why access matters here.
      instance({ instanceId: "signedOut", driverKind: "claudeAgent", access: "subscription", snapshot: { state: "available", authenticated: false } }),
      instance({ instanceId: "unavailable", snapshot: { state: "unavailable" } }),
      instance({ instanceId: "off", enabled: false }),
      instance({ instanceId: "blocked", policy: { organizationName: "Work", reason: "Not allowed here" } }),
      instance({ instanceId: "ready" }),
    ]);
    expect([...new Set(rows.map((row) => row.id.split("/")[0]))]).toEqual(["own:ready"]);
  });

  it("never lists the app-managed account instance, which is the aggregate itself", () => {
    const rows = ownChatModelOptions([instance({ instanceId: "mengbotAccount", driverKind: "openai-compat" })]);
    expect(rows).toEqual([]);
  });

  it("honours a provider's switched-off models and a locally disabled provider", () => {
    resetDisabledEnginesForTests();
    const rows = ownChatModelOptions([instance({ instanceId: "deepseek", disabledModels: ["deepseek-v4-pro"] })]);
    expect(rows.map((row) => row.id)).toEqual(["own:deepseek/deepseek-v4"]);
    setEngineDisabled("deepseek", true);
    expect(ownChatModelOptions([instance({ instanceId: "deepseek" })])).toEqual([]);
    resetDisabledEnginesForTests();
  });

  it("puts the provider's default model first", () => {
    const rows = ownChatModelOptions([instance({ instanceId: "deepseek", models: { default: "deepseek-v4-pro", options: [{ id: "deepseek-v4", label: "V4" }, { id: "deepseek-v4-pro", label: "V4 Pro" }] } })]);
    expect(rows.map((row) => row.id)).toEqual(["own:deepseek/deepseek-v4-pro", "own:deepseek/deepseek-v4"]);
  });
});
