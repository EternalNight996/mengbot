// The engine projection shared by beginTurn and the workbench launch API/preflight.
import { beforeEach, describe, expect, it, vi } from "vitest";

const forced = vi.hoisted(() => ({ selection: null as { instanceId: string; model: string } | null }));
vi.mock("./ai-model-resolver.ts", () => ({ forcedChatSelection: () => forced.selection }));

import { projectTurnEngine, type ProjectedEngineInstance } from "./turn-engine-projection.ts";
import type { AppConfig } from "./config.ts";

const cfg = {} as AppConfig;
const bot = (selection: { instanceId: string; model: string }, clientKind?: string) => ({ modelSelection: selection, ...(clientKind ? { clientKind } : {}) });

beforeEach(() => { forced.selection = null; });

describe("projectTurnEngine", () => {
  it("keeps the bot/task selection when no takeover or client employee applies", () => {
    const original = bot({ instanceId: "mine", model: "m-one" });
    const projected = projectTurnEngine(original, cfg, () => null);
    expect(projected).toBe(original);
    expect(projected.modelSelection).toEqual({ instanceId: "mine", model: "m-one" });
  });

  it("lets a forced chat takeover replace whatever the bot or task selected", () => {
    forced.selection = { instanceId: "mengbotAccount", model: "aggregate-chat" };
    const projected = projectTurnEngine(bot({ instanceId: "claude", model: "sonnet" }), cfg, () => null);
    expect(projected.modelSelection).toEqual({ instanceId: "mengbotAccount", model: "aggregate-chat" });
  });

  it("runs a client employee on its desktop client engine, preferring the account model on first use", () => {
    const instances: Record<string, ProjectedEngineInstance> = {
      dshDesktop: { instanceId: "desktop-row", models: { default: "d/default", options: [{ id: "d/default" }, { id: "deepseek-account/auto" }] } },
    };
    const projected = projectTurnEngine(bot({ instanceId: "claude", model: "sonnet" }, "dshDesktop"), cfg, (id) => instances[id] ?? null);
    expect(projected.modelSelection).toEqual({ instanceId: "desktop-row", model: "deepseek-account/auto" });
  });

  it("keeps the model a client employee already used when the client still offers it", () => {
    const instances: Record<string, ProjectedEngineInstance> = {
      dshGui: { instanceId: "gui-row", models: { default: "g/default", options: [{ id: "g/default" }, { id: "g/kept" }] } },
    };
    const projected = projectTurnEngine(bot({ instanceId: "elsewhere", model: "g/kept" }, "dshGui"), cfg, (id) => instances[id] ?? null);
    expect(projected.modelSelection).toEqual({ instanceId: "gui-row", model: "g/kept" });
  });

  it("falls back to the client catalog default and leaves the selection alone when the client is not loaded", () => {
    const instances: Record<string, ProjectedEngineInstance> = {
      dshDesktop: { instanceId: "desktop-row", models: { default: "d/default", options: [{ id: "d/default" }] } },
    };
    expect(projectTurnEngine(bot({ instanceId: "claude", model: "sonnet" }, "dshDesktop"), cfg, (id) => instances[id] ?? null).modelSelection)
      .toEqual({ instanceId: "desktop-row", model: "d/default" });
    const unloaded = bot({ instanceId: "claude", model: "sonnet" }, "dshDesktop");
    const projected = projectTurnEngine(unloaded, cfg, () => null);
    expect(projected.modelSelection).toEqual({ instanceId: "claude", model: "sonnet" });
  });

  it("does not mutate the bot it projects", () => {
    forced.selection = { instanceId: "mengbotAccount", model: "aggregate-chat" };
    const original = bot({ instanceId: "mine", model: "m-one" });
    const projected = projectTurnEngine(original, cfg, () => null);
    expect(original.modelSelection).toEqual({ instanceId: "mine", model: "m-one" });
    expect(projected).not.toBe(original);
  });
});
