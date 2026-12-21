// Switching a provider or one of its models off in Settings: the server owns the switch, and moves what named it.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { rmSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DATA_DIR, type AppConfig } from "../config.ts";
import type { ModelSelection } from "../contracts.ts";
import { json, readBody } from "../harness/http.ts";
import { ENGINE_LIST_REUSE_MS, ProviderRegistry } from "../harness/registry.ts";
import { ProviderAuthSessions } from "../provider/provider-auth-sessions.ts";
import { makeFakeDriver } from "../testing/fake-driver.ts";
import { createInstanceRoutes, type InstanceRouteDeps } from "./instances.ts";
import { dispatchRoutes } from "./table.ts";
import { recommendedModelsFor, withModelVendors } from "../model-catalog-view.ts";
import { pinnedCallTarget } from "../live/live-settings.ts";

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
});
beforeEach(() => { rmSync(DATA_DIR, { recursive: true, force: true }); });

async function serve(options: { defaultSelection?: ModelSelection; fallback?: ModelSelection; bot?: boolean; models?: string[] } = {}) {
  const fake = makeFakeDriver();
  const modelIds = options.models ?? ["m1", "m2"];
  Object.assign(fake.driver, { models: { default: modelIds[0], options: modelIds.map((id) => ({ id, label: id })) } });
  const registry = new ProviderRegistry([fake.driver]);
  await registry.load({ a: { driver: "fake" } });
  const cfg = { instances: { a: { driver: "fake" } }, ...(options.defaultSelection ? { defaultModelSelection: options.defaultSelection } : {}) } as unknown as AppConfig;
  const moveSelections = vi.fn(() => 1);
  const deps = {
    store: { bots: options.bot ? [{ id: "b1", modelSelection: { instanceId: "a", model: "m1" }, tasks: [] }] : [], tasks: () => [], moveSelections },
    cfg,
    registry,
    sessions: { isLive: () => true },
    providerAuthSessions: new ProviderAuthSessions(),
    hostedModels: false,
    providerConfigBusy: { get: () => false, set: () => {} },
    providerInstancesChanging: new Set<string>(),
    describeInstances: async () => (await registry.describe({ reuse: { ms: ENGINE_LIST_REUSE_MS, changed: () => {} } })).map((instance) => {
      const entry = cfg.instances?.[instance.instanceId];
      const modelInstance = { ...instance, ...(entry?.access ? { access: entry.access } : {}), ...(entry?.driver ? { driverKind: entry.driver } : {}) } as unknown as Parameters<typeof withModelVendors>[0];
      const models = withModelVendors(modelInstance, entry);
      return { ...instance, models, recommendedModels: recommendedModelsFor(modelInstance, entry, models) };
    }),
    persistProviderInstance: async (_instanceId: string, instances: AppConfig["instances"]) => { cfg.instances = instances as AppConfig["instances"]; },
    configStatus: () => ({}),
    broadcast: () => {},
    threadBusy: () => false,
    botForThread: () => null,
    activeGroupTurnForBot: () => null,
    fallbackSelection: async () => options.fallback ?? { instanceId: "", model: "" },
    ...(options.fallback ? {} : { fallbackSelection: undefined }),
  } as unknown as InstanceRouteDeps;
  const routes = [createInstanceRoutes(deps)];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const handled = await dispatchRoutes(routes, {
      req, res, url, path: url.pathname, method: req.method ?? "GET",
      auth: { kind: "loopback", scopes: ["admin"] }, json, readBody,
    });
    if (!handled) json(res, 404, { from: "inline routes" });
  });
  servers.push(server);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const patch = async (body: unknown) => {
    const response = await fetch(`${base}/api/instances/a`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() as any };
  };
  const post = async (action: string, body: unknown = {}) => {
    const response = await fetch(`${base}/api/instances/a/${action}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() as any };
  };
  return { patch, post, cfg, moveSelections, fake };
}

describe("switching a model off", () => {
  it("stores the list and moves bots that named a newly switched-off model to one still on", async () => {
    const { patch, cfg, moveSelections } = await serve();
    const answer = await patch({ disabledModels: ["m1"] });
    expect(answer.status).toBe(200);
    expect((cfg.instances!.a as { disabledModels?: string[] }).disabledModels).toEqual(["m1"]);
    expect(moveSelections).toHaveBeenCalledOnce();
    const [predicate, replacement] = moveSelections.mock.calls[0] as unknown as [(selection: ModelSelection) => boolean, ModelSelection];
    expect(predicate({ instanceId: "a", model: "m1" })).toBe(true);
    expect(predicate({ instanceId: "a", model: "m2" })).toBe(false);
    expect(replacement).toEqual({ instanceId: "a", model: "m2" });
  });

  it("keeps at least one model on", async () => {
    expect((await (await serve()).patch({ disabledModels: ["m1", "m2"] })).status).toBe(409);
  });

  it("refuses a model this provider does not offer", async () => {
    expect((await (await serve()).patch({ disabledModels: ["nope"] })).status).toBe(400);
  });

  it("moves the workspace, recovery and new-bot defaults off a model that is switched off", async () => {
    const { patch, cfg } = await serve({ defaultSelection: { instanceId: "a", model: "m1" } });
    cfg.automaticRecovery = { enabled: true, backup: { instanceId: "a", model: "m1" } } as AppConfig["automaticRecovery"];
    cfg.newBotDefaults = {
      profile: { modelSelection: { instanceId: "a", model: "m1" } }, memory: {}, skills: [], routines: [],
    } as AppConfig["newBotDefaults"];
    expect((await patch({ disabledModels: ["m1"] })).status).toBe(200);
    expect(cfg.defaultModelSelection).toEqual({ instanceId: "a", model: "m2" });
    expect(cfg.automaticRecovery?.backup).toEqual({ instanceId: "a", model: "m2" });
    expect(cfg.newBotDefaults?.profile.modelSelection).toEqual({ instanceId: "a", model: "m2" });
  });
});

describe("models typed by hand", () => {
  it("stores them on the account, so the listing can keep them apart from the vendor's own models", async () => {
    const { patch, cfg } = await serve();
    expect((await patch({ extraModels: ["llama-3.3-70b", "llama-3.3-70b", "custom-x"] })).status).toBe(200);
    expect((cfg.instances!.a as { extraModels?: string[] }).extraModels).toEqual(["llama-3.3-70b", "custom-x"]);
    expect((await patch({ extraModels: ["llama-3.3-70b"] })).status).toBe(200);
    expect((cfg.instances!.a as { extraModels?: string[] }).extraModels).toEqual(["llama-3.3-70b"]);
  });
});

describe("explicit model types on generic instances", () => {
  const capable = async () => {
    const ctx = await serve();
    ctx.cfg.instances!.a.driver = "openai-compat";
    ctx.cfg.instances!.a.access = "api";
    return ctx;
  };
  const typesOf = (cfg: AppConfig) => (cfg.instances!.a as { modelTypes?: Record<string, string> }).modelTypes;

  it("merges partial overrides per model id; explicit chat/realtime are stored and auto or null removes just that override", async () => {
    const { patch, cfg } = await capable();
    expect((await patch({ extraModels: ["m-new"], modelTypes: { m1: "realtime", " m-new ": "chat" } })).status).toBe(200);
    expect(typesOf(cfg)).toEqual({ m1: "realtime", "m-new": "chat" });
    expect((await patch({ modelTypes: { m2: "chat" } })).status).toBe(200);
    expect(typesOf(cfg)).toEqual({ m1: "realtime", "m-new": "chat", m2: "chat" });
    expect((await patch({ modelTypes: { m1: "auto", m2: null } })).status).toBe(200);
    expect(typesOf(cfg)).toEqual({ "m-new": "chat" });
    expect((await patch({ modelTypes: { "m-new": null } })).status).toBe(200);
    // The instance was governed: removing the last override keeps an empty map as the "typed" marker (never legacy undefined).
    expect(typesOf(cfg)).toEqual({});
    expect(Object.hasOwn(cfg.instances!.a, "modelTypes")).toBe(true);
  });

  it("accepts a brand-new extra model together with its type in the same request and keeps the rest of the map", async () => {
    const { patch, cfg } = await capable();
    expect((await patch({ modelTypes: { m1: "chat" } })).status).toBe(200);
    const answer = await patch({ extraModels: ["brand-new-realtime"], modelTypes: { "brand-new-realtime": "realtime" } });
    expect(answer.status).toBe(200);
    const entry = cfg.instances!.a as { extraModels?: string[]; modelTypes?: Record<string, string> };
    expect(entry.extraModels).toEqual(["brand-new-realtime"]);
    expect(entry.modelTypes).toEqual({ m1: "chat", "brand-new-realtime": "realtime" });
  });

  it("top-level modelTypes:null clears all overrides while leaving extraModels and disabledModels intact", async () => {
    const { patch, cfg } = await capable();
    expect((await patch({ extraModels: ["extra-keep"], modelTypes: { m1: "chat", "extra-keep": "realtime" } })).status).toBe(200);
    const cleared = await patch({ modelTypes: null });
    expect(cleared.status).toBe(200);
    const entry = cfg.instances!.a as { extraModels?: string[]; modelTypes?: Record<string, string> };
    // Top-level null clears overrides on a governed instance to {}, not back to legacy undefined.
    expect(entry.modelTypes).toEqual({});
    expect(Object.hasOwn(cfg.instances!.a, "modelTypes")).toBe(true);
    expect(entry.extraModels).toEqual(["extra-keep"]);
    expect((await patch({ disabledModels: ["m2"] })).status).toBe(200);
    expect((cfg.instances!.a as { disabledModels?: string[] }).disabledModels).toEqual(["m2"]);
  });

  it.each([
    { m1: "image" }, { m1: "video" }, { m1: "tts" }, { m1: "asr" }, { m1: "decision" }, { m1: "REALTIME" }, { m1: 1 },
    { m1: "chat", "   ": "chat" }, { m1: "chat", ["x".repeat(201)]: "realtime" }, ["chat"], "realtime",
  ])("rejects an invalid modelTypes payload without saving it: %j", async (modelTypes) => {
    const { patch, cfg } = await capable();
    const answer = await patch({ modelTypes });
    expect(answer.status).toBe(400);
    expect(typesOf(cfg)).toBeUndefined();
  });

  it("rejects realtime on an instance whose provider cannot execute it, but still allows explicit chat", async () => {
    const { patch, cfg } = await serve();
    const refused = await patch({ modelTypes: { m1: "realtime" } });
    expect(refused.status).toBe(400);
    expect(refused.body.error).toContain("not available for this provider");
    expect(typesOf(cfg)).toBeUndefined();
    expect((await patch({ modelTypes: { m1: "chat" } })).status).toBe(200);
    expect(typesOf(cfg)).toEqual({ m1: "chat" });
  });

  it("leaves a never-governed legacy instance undefined when clearing without an existing map", async () => {
    const { patch, cfg } = await capable();
    expect((await patch({ modelTypes: null })).status).toBe(200);
    expect(typesOf(cfg)).toBeUndefined();
    expect(Object.hasOwn(cfg.instances!.a, "modelTypes")).toBe(false);
    expect((await patch({ modelTypes: { m1: "auto", m2: null } })).status).toBe(200);
    expect(typesOf(cfg)).toBeUndefined();
    expect(Object.hasOwn(cfg.instances!.a, "modelTypes")).toBe(false);
  });

  it("rejects ghost model ids without touching the map or applying other fields in the same request", async () => {
    const ctx = await serve({ bot: true, defaultSelection: { instanceId: "a", model: "m1" }, fallback: { instanceId: "b", model: "other" } });
    ctx.cfg.instances!.a.driver = "openai-compat";
    ctx.cfg.instances!.a.access = "api";
    for (const ghost of ["ghost-chat", "ghost-rt"]) {
      const answer = await ctx.patch({ enabled: false, reassign: true, disabledModels: ["m1"], extraModels: ["not-added"], modelTypes: { [ghost]: "realtime" } });
      expect(answer.status).toBe(400);
      expect(answer.body.error).toContain("is not offered by this provider");
    }
    // Clearing/removing a ghost is rejected too; only top-level null can clear a stale map wholesale.
    expect((await ctx.patch({ modelTypes: { ghost: null } })).status).toBe(400);
    const entry = ctx.cfg.instances!.a as { enabled?: boolean; disabledModels?: string[]; extraModels?: string[]; modelTypes?: Record<string, string> };
    expect(entry.enabled).toBeUndefined();
    expect(entry.disabledModels).toBeUndefined();
    expect(entry.extraModels).toBeUndefined();
    expect(entry.modelTypes).toBeUndefined();
    expect(ctx.cfg.defaultModelSelection).toEqual({ instanceId: "a", model: "m1" });
    expect(ctx.moveSelections).not.toHaveBeenCalled();
  });

  it("automatically removes overrides for extraModels deleted in the same PATCH and keeps {} when the last one goes", async () => {
    const { patch, cfg } = await capable();
    expect((await patch({ extraModels: ["rt-extra", "chat-extra"], modelTypes: { "rt-extra": "realtime", "chat-extra": "chat" } })).status).toBe(200);
    expect((await patch({ extraModels: ["chat-extra"] })).status).toBe(200);
    expect(typesOf(cfg)).toEqual({ "chat-extra": "chat" });
    expect((cfg.instances!.a as { extraModels?: string[] }).extraModels).toEqual(["chat-extra"]);
    expect((await patch({ extraModels: [] })).status).toBe(200);
    expect(typesOf(cfg)).toEqual({});
    expect((cfg.instances!.a as { extraModels?: string[] }).extraModels).toBeUndefined();
  });

  it("refuses to remove the last chat limit or extra model when only realtime-typed models remain, without moving selections", async () => {
    const limit = await serve({ models: ["chat", "rt"], defaultSelection: { instanceId: "a", model: "chat" } });
    limit.cfg.instances!.a.driver = "openai-compat";
    limit.cfg.instances!.a.access = "api";
    expect((await limit.patch({ modelTypes: { chat: "chat", rt: "realtime" } })).status).toBe(200);
    const refusedLimit = await limit.patch({ disabledModels: ["chat"] });
    expect(refusedLimit.status).toBe(409);
    expect(refusedLimit.body.error).toContain("chat-capable");
    expect((limit.cfg.instances!.a as { disabledModels?: string[] }).disabledModels).toBeUndefined();
    expect(limit.cfg.defaultModelSelection).toEqual({ instanceId: "a", model: "chat" });
    expect(limit.moveSelections).not.toHaveBeenCalled();

    const extra = await serve();
    extra.cfg.instances!.a.driver = "openai-compat";
    extra.cfg.instances!.a.access = "api";
    expect((await extra.patch({ extraModels: ["chat-extra"], modelTypes: { m1: "realtime", m2: "realtime" } })).status).toBe(200);
    const refusedExtra = await extra.patch({ extraModels: [] });
    expect(refusedExtra.status).toBe(409);
    expect(refusedExtra.body.error).toContain("chat-capable");
    expect((extra.cfg.instances!.a as { extraModels?: string[] }).extraModels).toEqual(["chat-extra"]);
    expect(typesOf(extra.cfg)).toEqual({ m1: "realtime", m2: "realtime" });
    expect(extra.moveSelections).not.toHaveBeenCalled();
  });

  it("moves a switched-off chat model to another chat model of the same provider, never to a realtime-typed one", async () => {
    const { patch, cfg, moveSelections } = await serve({ bot: true, models: ["chat1", "chat2", "rt"], defaultSelection: { instanceId: "a", model: "chat1" } });
    cfg.instances!.a.driver = "openai-compat";
    cfg.instances!.a.access = "api";
    expect((await patch({ modelTypes: { chat1: "chat", chat2: "chat", rt: "realtime" } })).status).toBe(200);
    expect((await patch({ disabledModels: ["chat1"] })).status).toBe(200);
    expect((cfg.instances!.a as { disabledModels?: string[] }).disabledModels).toEqual(["chat1"]);
    expect(cfg.defaultModelSelection).toEqual({ instanceId: "a", model: "chat2" });
    expect(moveSelections).toHaveBeenCalled();
    const move = moveSelections.mock.calls[0] as unknown as [predicate: (selection: { instanceId: string; model: string }) => boolean, replacement: { instanceId: string; model: string }];
    expect(move[0]({ instanceId: "a", model: "chat1" })).toBe(true);
    expect(move[0]({ instanceId: "a", model: "chat2" })).toBe(false);
    expect(move[1]).toEqual({ instanceId: "a", model: "chat2" });
  });

  it("persists a registry-discovered non-default model as typedModels, reports realtime in the response and becomes pinned-dialable without becoming an extra", async () => {
    const { patch, cfg } = await capable();
    cfg.instances!.a.config = { url: "https://rt.example/v1", key: "sk-test", model: "m1" };
    (cfg as unknown as { ai: unknown }).ai = { caps: { call: { mode: "fixed", modelId: "own:a/m2" } } };
    const answer = await patch({ modelTypes: { m2: "realtime" } });
    expect(answer.status).toBe(200);
    const entry = cfg.instances!.a as { modelTypes?: Record<string, string>; typedModels?: string[]; extraModels?: string[]; config?: { model?: string } };
    expect(entry.modelTypes).toEqual({ m2: "realtime" });
    expect(entry.typedModels).toEqual(["m2"]);
    expect(entry.extraModels).toBeUndefined();
    expect(entry.config?.model).toBe("m1");
    const described = answer.body.instances.find((instance: { instanceId: string }) => instance.instanceId === "a");
    expect(described.models.options.find((option: { id: string }) => option.id === "m2")).toMatchObject({ modelType: "realtime", declaredType: "realtime", typeSource: "declared", availableTypes: ["chat", "realtime"], routable: true });
    expect(described.models.options.find((option: { id: string }) => option.id === "m1")).toMatchObject({ modelType: "chat", typeSource: "adapter", routable: true });
    expect(described.recommendedModels).toEqual(["m1"]);
    expect(pinnedCallTarget(cfg, {})).toMatchObject({ instanceId: "a", baseUrl: "https://rt.example/v1", key: "sk-test", model: "m2" });

    // Clearing the explicit override also clears the registry snapshot, keeps the governed {} marker and never creates an extra.
    expect((await patch({ modelTypes: { m2: "auto" } })).status).toBe(200);
    const cleared = cfg.instances!.a as { modelTypes?: Record<string, string>; typedModels?: string[]; extraModels?: string[] };
    expect(cleared.modelTypes).toEqual({});
    expect(cleared.typedModels).toBeUndefined();
    expect(cleared.extraModels).toBeUndefined();
    expect(pinnedCallTarget(cfg, {})).toBeNull();
  });

  it("does not let a stale typedModels snapshot authorize a ghost PATCH", async () => {
    const { patch, cfg } = await capable();
    (cfg.instances!.a as { typedModels?: string[] }).typedModels = ["ghost-rt"];
    const refused = await patch({ modelTypes: { "ghost-rt": "realtime" } });
    expect(refused.status).toBe(400);
    expect(refused.body.error).toContain("is not offered by this provider");
    expect(typesOf(cfg)).toBeUndefined();
    expect((cfg.instances!.a as { typedModels?: string[] }).typedModels).toEqual(["ghost-rt"]);
  });

  it("prunes typedModels on a provider catalog refresh that removes the discovered model, stopping pinned dialing", async () => {
    const { patch, post, cfg, fake } = await capable();
    cfg.instances!.a.config = { url: "https://rt.example/v1", key: "sk-test", model: "m1" };
    (cfg as unknown as { ai: unknown }).ai = { caps: { call: { mode: "fixed", modelId: "own:a/m2" } } };
    expect((await patch({ modelTypes: { m2: "realtime" } })).status).toBe(200);
    expect((cfg.instances!.a as { typedModels?: string[] }).typedModels).toEqual(["m2"]);
    expect(pinnedCallTarget(cfg, {})).toMatchObject({ instanceId: "a", model: "m2" });

    // The live provider keeps the same catalog object; refresh replaces its contents with just the remaining model.
    fake.driver.models.default = "m1";
    fake.driver.models.options.splice(0, fake.driver.models.options.length, { id: "m1", label: "m1" });
    const refreshed = await post("refresh-models");
    expect(refreshed.status).toBe(200);
    const entry = cfg.instances!.a as { modelTypes?: Record<string, string>; typedModels?: string[]; extraModels?: string[]; config?: { model?: string } };
    expect(entry.typedModels).toBeUndefined();
    expect(entry.extraModels).toBeUndefined();
    expect(entry.modelTypes).toEqual({ m2: "realtime" });
    expect(entry.config?.model).toBe("m1");
    expect(pinnedCallTarget(cfg, {})).toBeNull();
    // Once the registry no longer offers it, re-declaring the removed model is rejected like any other ghost.
    expect((await patch({ modelTypes: { m2: "realtime" } })).status).toBe(400);
  });
});

describe("switching a provider off", () => {
  it("refuses while a bot uses it, and says it can move that bot", async () => {
    const answer = await (await serve({ bot: true })).patch({ enabled: false });
    expect(answer.status).toBe(409);
    expect(answer.body).toMatchObject({ inUse: true, canReassign: false });
  });

  it("moves the bots and the default model when asked, then switches it off", async () => {
    const fallback = { instanceId: "b", model: "other" };
    const { patch, cfg, moveSelections } = await serve({ bot: true, defaultSelection: { instanceId: "a", model: "m1" }, fallback });
    const answer = await patch({ enabled: false, reassign: true });
    expect(answer.status).toBe(200);
    expect((cfg.instances!.a as { enabled?: boolean }).enabled).toBe(false);
    expect(cfg.defaultModelSelection).toEqual(fallback);
    expect(moveSelections).toHaveBeenCalledOnce();
  });

  it("says why it cannot move anything when no other model is ready", async () => {
    const answer = await (await serve({ bot: true })).patch({ enabled: false, reassign: true });
    expect(answer.status).toBe(409);
    expect(answer.body.error).toMatch(/another model provider/i);
  });

  it("turns a switched-off provider back on without moving anything, and turns all its models back on", async () => {
    const { patch, cfg } = await serve();
    const entry = cfg.instances!.a as { enabled?: boolean; disabledModels?: string[] };
    entry.enabled = false;
    entry.disabledModels = ["m1"];
    expect((await patch({ enabled: true })).status).toBe(200);
    const after = cfg.instances!.a as { enabled?: boolean; disabledModels?: string[] };
    expect(after).toMatchObject({ enabled: true });
    expect(after).not.toHaveProperty("disabledModels");
  });
});
