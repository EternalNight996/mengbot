import { describe, expect, it } from "vitest";
import { selectDefaultModelSelection, withEnabledModelCatalog, withInstanceConfig } from "./default-model-selection.ts";
import type { InstanceConfigMap, ModelCatalog, ProviderSnapshot } from "../contracts.ts";

const snapshot = (authenticated = true): ProviderSnapshot => ({ state: "available", authenticated } as ProviderSnapshot);
const catalog = (ids: string[], preferred = ids[0]!): ModelCatalog => ({ default: preferred, options: ids.map((id) => ({ id, label: id })) });
const instance = (instanceId: string, ids: string[], options: { enabled?: boolean; disabledModels?: string[]; authenticated?: boolean } = {}) => ({
  instanceId, driverKind: "fake", snapshot: snapshot(options.authenticated ?? true), models: catalog(ids),
  ...(options.enabled === undefined ? {} : { enabled: options.enabled }),
  ...(options.disabledModels ? { disabledModels: options.disabledModels } : {}),
});

describe("model control", () => {
  it("carries the provider and model switches from the saved config into every selectable list", () => {
    const configs = { claude: { driver: "claudeAgent", enabled: false, disabledModels: ["a"] } } as unknown as InstanceConfigMap;
    expect(withInstanceConfig([instance("claude", ["a", "b"])], configs)).toMatchObject([{ instanceId: "claude", enabled: false, disabledModels: ["a"] }]);
  });

  it("never picks a switched-off provider, and sends new bots to the next one that is on", () => {
    expect(selectDefaultModelSelection([instance("claude", ["a"], { enabled: false }), instance("kimi", ["k2"])]))
      .toEqual({ instanceId: "kimi", model: "k2" });
  });

  it("skips a switched-off default model and takes the next model of the same provider", () => {
    expect(selectDefaultModelSelection([instance("claude", ["a", "b"], { disabledModels: ["a"] })]))
      .toEqual({ instanceId: "claude", model: "b" });
  });

  it("refuses a saved choice on a switched-off provider or model instead of guessing another", () => {
    expect(selectDefaultModelSelection([instance("claude", ["a"], { enabled: false }), instance("kimi", ["k2"])],
      { instanceId: "claude", model: "a" })).toEqual({ instanceId: "", model: "" });
    expect(selectDefaultModelSelection([instance("claude", ["a", "b"], { disabledModels: ["a"] })],
      { instanceId: "claude", model: "a" })).toEqual({ instanceId: "", model: "" });
  });

  it("keeps a saved choice that is still on", () => {
    expect(selectDefaultModelSelection([instance("claude", ["a", "b"], { disabledModels: ["b"] })],
      { instanceId: "claude", model: "a" })).toEqual({ instanceId: "claude", model: "a" });
  });

  it("starts a provider that was never set up switched off, and one with an account switched on", () => {
    const configs = { claude: { driver: "claudeAgent" } } as unknown as InstanceConfigMap;
    expect(withInstanceConfig([instance("claude", ["a"], { authenticated: false })], configs)[0]!.enabled).toBe(false);
    expect(withInstanceConfig([instance("claude", ["a"])], configs)[0]!.enabled).toBe(true);
    expect(withInstanceConfig([instance("claude", ["a"])], { claude: { driver: "claudeAgent", enabled: false } } as unknown as InstanceConfigMap)[0]!.enabled).toBe(false);
  });

  it("never offers a provider that is off as the default for a new bot", () => {
    const configs = { claude: { driver: "claudeAgent" }, kimi: { driver: "fake" } } as unknown as InstanceConfigMap;
    expect(selectDefaultModelSelection(withInstanceConfig([instance("claude", ["a"], { authenticated: false }), instance("kimi", ["k2"])], configs)))
      .toEqual({ instanceId: "kimi", model: "k2" });
  });

  it("hands bots only the models that are on, with a default that is on", () => {
    expect(withEnabledModelCatalog(instance("claude", ["a", "b"], { disabledModels: ["a"] })).models)
      .toEqual({ default: "b", options: [{ id: "b", label: "b" }] });
    expect(withEnabledModelCatalog(instance("claude", ["a", "b"])).models.default).toBe("a");
  });
});
