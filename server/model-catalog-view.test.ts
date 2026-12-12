import { describe, expect, it } from "vitest";
import { withDeepSeekAccountModels, withModelVendors } from "./model-catalog-view.ts";
import type { ModelCatalog, ProviderSnapshot } from "./contracts.ts";

const instance = (overrides: {
  displayName?: string;
  driverKind?: string;
  access?: "subscription" | "custom" | "api";
  options?: ModelCatalog["options"];
  extra?: string[];
} = {}) => ({
  instanceId: "a", driverKind: overrides.driverKind ?? "openai-compat", displayName: overrides.displayName ?? "DeepSeek",
  snapshot: { state: "available" } as ProviderSnapshot,
  models: { default: overrides.options?.[0]?.id ?? "deepseek-chat", options: overrides.options ?? [{ id: "deepseek-chat", label: "deepseek-chat" }] } as ModelCatalog,
  ...(overrides.access ? { access: overrides.access } : {}),
});

describe("model vendor view", () => {
  it("marks a vendor's own catalog with the vendor", () => {
    expect(withModelVendors(instance(), undefined).options).toEqual([
      { id: "deepseek-chat", label: "deepseek-chat", vendor: "DeepSeek" },
    ]);
  });

  it("keeps the upstream provider of an aggregator model as the vendor", () => {
    expect(withModelVendors(instance({ displayName: "OpenRouter", options: [{ id: "glm-5", label: "GLM-5", provider: "zai", custom: true }] }), undefined).options)
      .toEqual([{ id: "glm-5", label: "GLM-5", provider: "zai", vendor: "zai", custom: true }]);
  });

  it("leaves a model of a local or self-hosted endpoint without a vendor", () => {
    expect(withModelVendors(instance({ displayName: "LM Studio", access: "custom" }), undefined).options)
      .toEqual([{ id: "deepseek-chat", label: "deepseek-chat" }]);
  });

  it("appends models typed by hand as belonging to no vendor, and skips one already listed", () => {
    const view = withModelVendors(instance({ extra: ["llama-3.3-70b", "deepseek-chat"] }), { extraModels: ["llama-3.3-70b", "deepseek-chat"] });
    expect(view.options).toEqual([
      { id: "deepseek-chat", label: "deepseek-chat", vendor: "DeepSeek" },
      { id: "llama-3.3-70b", label: "llama-3.3-70b", custom: true, unassociated: true },
    ]);
  });

  it("attaches the RMB price it can find and leaves an unpriced row without one", () => {
    const pricing = { asOf: "2026-09-30", costOf: (id: string) => id === "deepseek-chat" ? { input: 0.28, output: 0.42 } : undefined };
    const view = withModelVendors(instance({ extra: ["mystery-model"] }), { extraModels: ["mystery-model"] }, pricing);
    expect(view.options[0]).toMatchObject({ vendor: "DeepSeek", price: { source: "catalog", asOf: "2026-09-30" } });
    expect(view.options[0]!.price!.inputPerMillion).toBeCloseTo(0.28 * 7.2, 4);
    expect(view.options[0]!.price!.outputPerMillion).toBeCloseTo(0.42 * 7.2, 4);
    expect(view.options[1]).toEqual({ id: "mystery-model", label: "mystery-model", custom: true, unassociated: true });
  });

  it("leaves every row unpriced when no pricing context is given", () => {
    expect(withModelVendors(instance(), undefined).options[0]).not.toHaveProperty("price");
  });
});

describe("DeepSeek Harness models", () => {
  const options = [
    { id: "deepseek-official/deepseek-v4-flash", label: "DeepSeek-V4-Flash" },
    { id: "deepseek-official/deepseek-flash", label: "DeepSeek-V4.1-Flash" },
    { id: "deepseek-official/deepseek-v4-pro", label: "DeepSeek-V4-Pro" },
    { id: "deepseek-account/deepseek-flash", label: "DeepSeek-V4.1-Flash", provider: "DeepSeek Account" },
    { id: "deepseek-account/deepseek-v4-pro", label: "DeepSeek-V4-Pro", provider: "DeepSeek Account" },
  ];

  it("keeps only the signed-in Account's models: the API list is not managed here", () => {
    const view = withDeepSeekAccountModels(instance({ driverKind: "deepseekAgent", options }));
    expect(view.models.options.map((option) => option.id)).toEqual([
      "deepseek-account/deepseek-flash",
      "deepseek-account/deepseek-v4-pro",
    ]);
    expect(view.models.default).toBe("deepseek-account/deepseek-flash");
  });

  it("leaves other engines' catalogs alone", () => {
    const view = withDeepSeekAccountModels(instance({ driverKind: "claudeAgent", options }));
    expect(view.models.options).toHaveLength(5);
  });
});
