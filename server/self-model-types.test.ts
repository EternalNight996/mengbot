import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { AI_SELF_MODEL_DEFAULT_TYPE, AI_SELF_MODEL_TYPES, isAiSelfModelType } from "../shared/ai-model-types.ts";
import { parseStoredConfig, persistableInstanceConfigs } from "./config.ts";
import { availableSelfModelTypes, chatModelTypeRefusal, configuredBaseOfferedModelIds, configuredOfferedModelIds, declaredSelfModelType, describeSelfModelType, isChatCapableModelOption, isChatExecutableModel, retainedTypedModels, selfModelRoutesAs, withTypedModelCatalog } from "./self-model-types.ts";

describe("shared self-configured model types", () => {
  it("only exposes executable generic types and defaults to chat", () => {
    expect(AI_SELF_MODEL_TYPES).toEqual(["chat", "realtime"]);
    expect(AI_SELF_MODEL_DEFAULT_TYPE).toBe("chat");
    for (const type of ["chat", "realtime"]) expect(isAiSelfModelType(type)).toBe(true);
    for (const bad of ["image", "video", "tts", "asr", "decision", "judge", "", "auto", null, undefined, 3]) expect(isAiSelfModelType(bad)).toBe(false);
  });
});

describe("available executable types per instance", () => {
  it("offers chat + realtime only on self-configured OpenAI-compatible API instances", () => {
    for (const instanceId of ["openaiCompat", "openai-compat-123", "mine"]) {
      expect(availableSelfModelTypes({ instanceId, driverKind: "openai-compat", access: "api" }), instanceId).toEqual(["chat", "realtime"]);
      // Generic custom endpoints often omit an explicit access override; the registry reports the driver default api.
      expect(availableSelfModelTypes({ instanceId, driver: "openai-compat" }), instanceId).toEqual(["chat", "realtime"]);
    }
    expect(availableSelfModelTypes({ instanceId: "local", driverKind: "openai-compat", access: "custom" })).toEqual(["chat", "realtime"]);
  });

  it("keeps built-in presets, subscriptions, app-managed and non-compatible drivers chat-only", () => {
    for (const instanceId of ["openai", "openrouter", "mengbotAccount"]) {
      expect(availableSelfModelTypes({ instanceId, driverKind: "openai-compat", access: "api" }), instanceId).toEqual(["chat"]);
    }
    expect(availableSelfModelTypes({ instanceId: "sub", driverKind: "openai-compat", access: "subscription" })).toEqual(["chat"]);
    for (const driverKind of ["claudeAgent", "codex", "deepseekAgent", "grok", "geminiAgent", "fake"]) {
      expect(availableSelfModelTypes({ instanceId: "x", driverKind, access: "api" }), driverKind).toEqual(["chat"]);
    }
  });
});

describe("effective model type view", () => {
  const custom = { instanceId: "mine", driverKind: "openai-compat", access: "api" };
  const claude = { instanceId: "claude", driverKind: "claudeAgent", access: "subscription" };

  it("old data without modelTypes is adapter chat everywhere", () => {
    expect(describeSelfModelType(custom, undefined, "any-model")).toEqual({ modelType: "chat", typeSource: "adapter", availableTypes: ["chat", "realtime"], routable: true });
    expect(describeSelfModelType(claude, undefined, "any-model")).toEqual({ modelType: "chat", typeSource: "adapter", availableTypes: ["chat"], routable: true });
    expect(describeSelfModelType(custom, {}, "any-model")).not.toHaveProperty("declaredType");
  });

  it("honours explicit chat/realtime declarations on a capable instance", () => {
    const types = { "chat-a": "chat", "rt-a": "realtime" } as const;
    expect(describeSelfModelType(custom, types, "chat-a")).toEqual({ modelType: "chat", declaredType: "chat", typeSource: "declared", availableTypes: ["chat", "realtime"], routable: true });
    expect(describeSelfModelType(custom, types, "rt-a")).toEqual({ modelType: "realtime", declaredType: "realtime", typeSource: "declared", availableTypes: ["chat", "realtime"], routable: true });
    expect(selfModelRoutesAs(custom, types, "chat-a", "chat")).toBe(true);
    expect(selfModelRoutesAs(custom, types, "chat-a", "realtime")).toBe(false);
    expect(selfModelRoutesAs(custom, types, "rt-a", "realtime")).toBe(true);
    expect(selfModelRoutesAs(custom, types, "rt-a", "chat")).toBe(false);
    expect(selfModelRoutesAs(custom, types, "untyped-extra", "chat")).toBe(true);
  });

  it("reports an unsupported declaration as declared but not routable, and ignores invalid raw values", () => {
    expect(describeSelfModelType(claude, { "m": "realtime" }, "m")).toEqual({ modelType: "realtime", declaredType: "realtime", typeSource: "declared", availableTypes: ["chat"], routable: false });
    expect(selfModelRoutesAs(claude, { "m": "realtime" }, "m", "realtime")).toBe(false);
    expect(selfModelRoutesAs(claude, { "m": "realtime" }, "m", "chat")).toBe(false);
    expect(describeSelfModelType(custom, { "m": "tts" as never }, "m")).toEqual({ modelType: "chat", typeSource: "adapter", availableTypes: ["chat", "realtime"], routable: true });
    expect(declaredSelfModelType({ "m": "image" as never }, "m")).toBeUndefined();
  });
});

describe("config schema persistence for modelTypes", () => {
  it("parses and round-trips the optional per-model map on the instance entry; absent stays undefined", () => {
    const raw = { instances: { mine: { driver: "openai-compat", enabled: true, config: { url: "https://x.example/v1", model: "chat-a" }, extraModels: ["rt-a"], typedModels: ["dyn-rt"], modelTypes: { "chat-a": "chat", "rt-a": "realtime", "dyn-rt": "realtime" } } } };
    const parsed = parseStoredConfig(JSON.parse(JSON.stringify(raw)));
    expect(parsed.instances?.mine.modelTypes).toEqual({ "chat-a": "chat", "rt-a": "realtime", "dyn-rt": "realtime" });
    expect(parsed.instances?.mine.typedModels).toEqual(["dyn-rt"]);
    expect(persistableInstanceConfigs(parsed).mine.modelTypes).toEqual({ "chat-a": "chat", "rt-a": "realtime", "dyn-rt": "realtime" });
    expect(persistableInstanceConfigs(parsed).mine.typedModels).toEqual(["dyn-rt"]);
    expect(parseStoredConfig({ instances: { old: { driver: "openai-compat", config: { model: "legacy" } } } }).instances?.old.modelTypes).toBeUndefined();
    const empty = parseStoredConfig({ instances: { marked: { driver: "openai-compat", config: { model: "chat" }, modelTypes: {} } } });
    expect(empty.instances?.marked.modelTypes).toEqual({});
    expect(persistableInstanceConfigs(empty).marked.modelTypes).toEqual({});
    expect(empty.instances?.marked).toHaveProperty("modelTypes");
  });

  it("rejects invalid types, empty/overlong model ids and non-string values", () => {
    for (const bad of ["image", "tts", "asr", "video", "decision", "auto", "", null, 1]) {
      expect(() => parseStoredConfig({ instances: { mine: { driver: "openai-compat", modelTypes: { m: bad } } } }), String(bad)).toThrow();
    }
    expect(() => parseStoredConfig({ instances: { mine: { driver: "openai-compat", modelTypes: { "   ": "chat" } } } })).toThrow();
    expect(() => parseStoredConfig({ instances: { mine: { driver: "openai-compat", modelTypes: { ["x".repeat(201)]: "chat" } } } })).toThrow();
    expect(() => parseStoredConfig({ instances: { mine: { driver: "openai-compat", modelTypes: ["chat"] as never } } })).toThrow();
    expect(() => parseStoredConfig({ instances: { mine: { driver: "openai-compat", typedModels: [""] } } })).toThrow();
  });
});

describe("chat-capable candidate helpers", () => {
  const info = { instanceId: "mine", driverKind: "openai-compat", access: "api" };

  it("treats old/raw options without metadata as chat, and typed realtime or unroutable rows as non-chat", () => {
    expect(isChatCapableModelOption(undefined)).toBe(true);
    expect(isChatCapableModelOption({ id: "old", label: "Old" })).toBe(true);
    expect(isChatCapableModelOption({ modelType: "chat", availableTypes: ["chat", "realtime"], routable: true })).toBe(true);
    expect(isChatCapableModelOption({ modelType: "realtime", availableTypes: ["chat", "realtime"], routable: true })).toBe(false);
    expect(isChatCapableModelOption({ modelType: "realtime", availableTypes: ["chat"], routable: false })).toBe(false);
    expect(isChatCapableModelOption({ modelType: "chat", availableTypes: ["realtime"], routable: true })).toBe(false);
    expect(isChatCapableModelOption({ modelType: "chat", routable: false })).toBe(false);
  });

  it("attaches metadata only for governed instances and checks chat executability from the saved map", () => {
    const models = { default: "rt", options: [{ id: "rt", label: "RT" }, { id: "chat", label: "Chat" }] };
    const legacy = { ...info, modelTypes: undefined };
    expect(withTypedModelCatalog(legacy, undefined, models)).toBe(models);
    expect(isChatExecutableModel(legacy, "rt")).toBe(true);
    const marked = { ...info, modelTypes: {} };
    expect(withTypedModelCatalog(marked, {}, models).options).toEqual([
      { id: "rt", label: "RT", modelType: "chat", typeSource: "adapter", availableTypes: ["chat", "realtime"], routable: true },
      { id: "chat", label: "Chat", modelType: "chat", typeSource: "adapter", availableTypes: ["chat", "realtime"], routable: true },
    ]);
    const typed = { ...info, modelTypes: { rt: "realtime" as const } };
    expect(isChatExecutableModel(typed, "rt")).toBe(false);
    expect(isChatExecutableModel(typed, "chat")).toBe(true);
    expect(isChatExecutableModel({ instanceId: "claude", driverKind: "claudeAgent", access: "subscription", modelTypes: { m: "realtime" as const } }, "m")).toBe(false);
  });

  it("derives configured offered ids from default, extras, managed and seed lists", () => {
    expect([...configuredOfferedModelIds({ config: { model: "default-chat", managedModels: ["managed-a", "managed-b"], seedModels: ["seed-a"], models: ["listed"] }, extraModels: ["extra-a", " extra-b ", ""] })].sort())
      .toEqual(["default-chat", "extra-a", "extra-b", "listed", "managed-a", "managed-b", "seed-a"]);
    expect([...configuredOfferedModelIds(undefined)]).toEqual([]);
    expect([...configuredOfferedModelIds({})]).toEqual([]);
  });

  it("unions validated registry-discovered typedModels into offered ids, separately from base config offers and live retention", () => {
    const entry = { config: { model: "chat-default" }, extraModels: ["manual-extra"], typedModels: ["dyn-rt", "dyn-chat"] };
    expect([...configuredBaseOfferedModelIds(entry)].sort()).toEqual(["chat-default", "manual-extra"]);
    expect([...configuredOfferedModelIds(entry)].sort()).toEqual(["chat-default", "dyn-chat", "dyn-rt", "manual-extra"]);
    const declared = { "dyn-rt": "realtime", "dyn-chat": "chat", "removed-rt": "realtime" } as const;
    expect(retainedTypedModels(declared, ["dyn-rt", "dyn-rt", "dyn-chat", "removed-rt", "", "ghost"], new Set(["dyn-rt", "dyn-chat"])))
      .toEqual(["dyn-rt", "dyn-chat"]);
    // Without live knowledge keep explicit snapshots; a declaration cleared from modelTypes is always dropped.
    expect(retainedTypedModels(declared, ["dyn-rt", "removed-rt", "ghost"])).toEqual(["dyn-rt", "removed-rt"]);
    expect(retainedTypedModels({}, ["dyn-rt"], new Set(["dyn-rt"]))).toEqual([]);
  });
});

describe("chat execution layer type gate", () => {
  const custom = { instanceId: "mine", driverKind: "openai-compat", access: "api", modelTypes: { "chat-m": "chat", "rt-m": "realtime" } };

  it("allows explicit chat, untyped adapter-default chat, legacy instances without modelTypes and instances absent from config", () => {
    expect(chatModelTypeRefusal(custom, "chat-m")).toBeNull();
    expect(chatModelTypeRefusal(custom, "untyped-extra")).toBeNull();
    expect(chatModelTypeRefusal({ ...custom, modelTypes: undefined }, "rt-m")).toBeNull();
    expect(chatModelTypeRefusal({ instanceId: "claude", driverKind: "claudeAgent", access: "subscription" }, "claude-sonnet")).toBeNull();
    expect(chatModelTypeRefusal(undefined, "anything")).toBeNull();
  });

  it("refuses a realtime declaration on an instance chat request with a clear message, both supported and unsupported providers", () => {
    const supported = chatModelTypeRefusal(custom, "rt-m");
    expect(supported).toContain('"rt-m"');
    expect(supported).toContain("realtime");
    expect(supported).toContain("cannot be used for chat");
    const unsupported = chatModelTypeRefusal({ instanceId: "claude", driverKind: "claudeAgent", access: "subscription", modelTypes: { rt: "realtime" } }, "rt");
    expect(unsupported).toContain("realtime");
    expect(unsupported).toContain("cannot be used for chat");
  });

  it("treats an invalid raw declaration as the adapter chat default rather than inventing a block", () => {
    expect(chatModelTypeRefusal({ ...custom, modelTypes: { bad: "tts" } }, "bad")).toBeNull();
  });

  it("is wired into both the direct turn and room/member turn dispatch paths in runtime/chat", () => {
    const source = readFileSync(new URL("./runtime/chat.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
    expect(source.match(/chatModelTypeRefusal\(cfg\.instances\?\.\[bot\.modelSelection\.instanceId\], bot\.modelSelection\.model\)/g)).toHaveLength(2);
    expect(source).toContain('code: "model_type_unavailable"');
    expect(source).toContain("roomModelTypeRefusal ?? roomPolicyRefusal ?? roomGuestRefusal");
  });
});
