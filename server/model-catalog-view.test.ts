import { describe, expect, it } from "vitest";
import { recommendedModelsFor, withDeepSeekAccountModels, withModelVendors } from "./model-catalog-view.ts";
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
      { id: "deepseek-chat", label: "deepseek-chat", vendor: "DeepSeek", modelType: "chat", typeSource: "adapter", availableTypes: ["chat", "realtime"], routable: true },
    ]);
  });

  it("keeps the upstream provider of an aggregator model as the vendor", () => {
    expect(withModelVendors(instance({ displayName: "OpenRouter", options: [{ id: "glm-5", label: "GLM-5", provider: "zai", custom: true }] }), undefined).options)
      .toEqual([{ id: "glm-5", label: "GLM-5", provider: "zai", vendor: "zai", custom: true, modelType: "chat", typeSource: "adapter", availableTypes: ["chat", "realtime"], routable: true }]);
  });

  it("leaves a model of a local or self-hosted endpoint without a vendor", () => {
    expect(withModelVendors(instance({ displayName: "LM Studio", access: "custom" }), undefined).options)
      .toEqual([{ id: "deepseek-chat", label: "deepseek-chat", modelType: "chat", typeSource: "adapter", availableTypes: ["chat", "realtime"], routable: true }]);
  });

  it("appends models typed by hand as belonging to no vendor, and skips one already listed", () => {
    const view = withModelVendors(instance({ extra: ["llama-3.3-70b", "deepseek-chat"] }), { extraModels: ["llama-3.3-70b", "deepseek-chat"] });
    expect(view.options).toEqual([
      { id: "deepseek-chat", label: "deepseek-chat", vendor: "DeepSeek", modelType: "chat", typeSource: "adapter", availableTypes: ["chat", "realtime"], routable: true },
      { id: "llama-3.3-70b", label: "llama-3.3-70b", custom: true, unassociated: true, modelType: "chat", typeSource: "adapter", availableTypes: ["chat", "realtime"], routable: true },
    ]);
  });

  it("attaches the RMB price it can find and leaves an unpriced row without one", () => {
    const pricing = { asOf: "2026-09-30", costOf: (id: string) => id === "deepseek-chat" ? { input: 0.28, output: 0.42 } : undefined };
    const view = withModelVendors(instance({ extra: ["mystery-model"] }), { extraModels: ["mystery-model"] }, pricing);
    expect(view.options[0]).toMatchObject({ vendor: "DeepSeek", price: { source: "catalog", asOf: "2026-09-30" } });
    expect(view.options[0]!.price!.inputPerMillion).toBeCloseTo(0.28 * 7.2, 4);
    expect(view.options[0]!.price!.outputPerMillion).toBeCloseTo(0.42 * 7.2, 4);
    expect(view.options[1]).toEqual({ id: "mystery-model", label: "mystery-model", custom: true, unassociated: true, modelType: "chat", typeSource: "adapter", availableTypes: ["chat", "realtime"], routable: true });
  });

  it("leaves every row unpriced when no pricing context is given", () => {
    expect(withModelVendors(instance(), undefined).options[0]).not.toHaveProperty("price");
  });

  it("attaches effective, declared, source, available types and routability to catalogue and extra rows", () => {
    const view = withModelVendors(instance({ extra: ["rt-model", "plain-extra"] }), {
      extraModels: ["rt-model", "plain-extra"],
      modelTypes: { "deepseek-chat": "chat", "rt-model": "realtime" },
    });
    expect(view.options).toEqual([
      { id: "deepseek-chat", label: "deepseek-chat", vendor: "DeepSeek", modelType: "chat", declaredType: "chat", typeSource: "declared", availableTypes: ["chat", "realtime"], routable: true },
      { id: "rt-model", label: "rt-model", custom: true, unassociated: true, modelType: "realtime", declaredType: "realtime", typeSource: "declared", availableTypes: ["chat", "realtime"], routable: true },
      { id: "plain-extra", label: "plain-extra", custom: true, unassociated: true, modelType: "chat", typeSource: "adapter", availableTypes: ["chat", "realtime"], routable: true },
    ]);
  });

  it("only advertises chat for non-OpenAI-compatible providers and marks an unsupported manual realtime declaration unroutable", () => {
    const view = withModelVendors(instance({ driverKind: "claudeAgent", access: "subscription" }), { modelTypes: { "deepseek-chat": "realtime" } });
    expect(view.options[0]).toMatchObject({ modelType: "realtime", declaredType: "realtime", typeSource: "declared", availableTypes: ["chat"], routable: false });
  });

  it("recommends only effective chat rows, skipping a realtime default and realtime seeds", () => {
    const raw = instance({ options: [{ id: "rt", label: "RT" }, { id: "chat-a", label: "Chat A" }, { id: "chat-b", label: "Chat B" }, { id: "bad", label: "Bad" }] });
    raw.models.default = "rt";
    const entry = { modelTypes: { rt: "realtime", "chat-a": "chat", "chat-b": "chat", bad: "realtime" } as const };
    const view = withModelVendors(raw, entry);
    expect(recommendedModelsFor(raw, entry, view)).toEqual(["chat-a", "chat-b"]);
    expect(recommendedModelsFor(raw, { ...entry, config: { seedModels: ["rt", "bad", "chat-b"] } }, view)).toEqual(["chat-b"]);
    // All-realtime is no recommendation at all, never a fallback to the realtime default.
    const onlyRt = instance({ options: [{ id: "rt", label: "RT" }] });
    onlyRt.models.default = "rt";
    expect(recommendedModelsFor(onlyRt, { modelTypes: { rt: "realtime" } }, withModelVendors(onlyRt, { modelTypes: { rt: "realtime" } }))).toEqual([]);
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
