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

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
});
beforeEach(() => { rmSync(DATA_DIR, { recursive: true, force: true }); });

async function serve(options: { defaultSelection?: ModelSelection; fallback?: ModelSelection; bot?: boolean } = {}) {
  const fake = makeFakeDriver();
  Object.assign(fake.driver, { models: { default: "m1", options: [{ id: "m1", label: "m1" }, { id: "m2", label: "m2" }] } });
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
    describeInstances: async () => (await registry.describe({ reuse: { ms: ENGINE_LIST_REUSE_MS, changed: () => {} } })),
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
  return { patch, cfg, moveSelections };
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
