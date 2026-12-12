import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MallHireMatch } from "./mall-hire";
import type { ReadyBot } from "./ready-bots";

const fixture = vi.hoisted(() => ({ api: vi.fn(), create: vi.fn() }));

vi.mock("@/state/store", async (importOriginal) => {
  const store = await importOriginal<typeof import("@/state/store")>();
  return { ...store, api: fixture.api };
});
vi.mock("@/lib/create-configured-bot", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/create-configured-bot")>(),
  createConfiguredBot: fixture.create,
}));

import { BotCreationDraft, EMPTY_BOT_DEFAULTS } from "./bot-creation-draft";
import { addMallHireExact, applyMallDerived, mallDerivedForMatch } from "./mall-hire-add";

const ready: ReadyBot = {
  id: "data-analyst",
  category: "work",
  name: "Data Analyst",
  title: "Data analyst",
  description: "Turns spreadsheets into weekly reviews.",
  soul: "Lead with the number.",
  look: { color: "cyan", mascotBody: "hexagon" },
  tryAsking: ["How did last week go?"],
  apps: [],
};

const exact: MallHireMatch = {
  candidate: {
    key: "builtin:employee:data-analyst", install: "builtin-bot", kind: "employee",
    name: ready.name, title: ready.title, description: ready.description, source: "",
    tags: [ready.category], ready, soul: ready.soul,
  },
  score: 1,
  derived: { title: ready.title, description: ready.description, soul: ready.soul },
};

const market: MallHireMatch = {
  candidate: {
    key: "market:staff:market-data-ops", install: "market-template", kind: "staff",
    name: "Data Operations", title: "Analytics", description: "Owns the weekly numbers.",
    source: "MengBot Market", tags: ["data"],
    entry: {
      id: "market-data-ops", title: "Data Operations", summary: "Owns the weekly numbers.", category: "Analytics",
      tags: ["data"], author: "MengBot Market", detailUrl: "https://market.mengbot.com.cn/staff/data-ops/",
      installUrl: "https://market.mengbot.com.cn/files/packages/zh/data-ops.md", featured: false, version: "1.0.0", members: [],
    },
  },
  score: 0.55,
  derived: { title: "Analytics", description: "Owns the weekly numbers." },
};

const defaults = {
  defaults: { profile: {}, memory: {}, skills: [], routines: [] },
  modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
  suggestedName: "Suggested",
};

beforeEach(() => {
  fixture.api.mockReset();
  fixture.create.mockReset();
  fixture.api.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path === "/api/bot-defaults") return defaults;
    if (path === "/api/bots/bot-1" && init?.method === "PATCH") return { bot: { id: "bot-1", name: ready.name } };
    throw new Error(`unexpected request: ${init?.method ?? "GET"} ${path}`);
  });
  fixture.create.mockResolvedValue({ bot: { id: "bot-1", name: ready.name, threadId: "thread-1" }, warnings: [] });
});

describe("mall exact add", () => {
  it("creates the template as-is and stamps derivedFrom=exact on the new bot", async () => {
    const result = await addMallHireExact(exact, { dispatch: vi.fn() });

    expect(result.bots.map((bot) => bot.id)).toEqual(["bot-1"]);
    expect(fixture.create).toHaveBeenCalledTimes(1);
    // The template's own fields, not a rewritten persona, went into the draft.
    const draft = fixture.create.mock.calls[0]![0] as BotCreationDraft;
    expect(draft.bot).toMatchObject({ name: ready.name, title: ready.title, description: ready.description, soul: ready.soul });

    const stamp = fixture.api.mock.calls.find(([path, init]) =>
      path === "/api/bots/bot-1" && (init as RequestInit | undefined)?.method === "PATCH");
    expect(stamp, "derivedFrom must be PATCHed onto the created bot").toBeTruthy();
    expect(JSON.parse((stamp![1] as RequestInit).body as string)).toEqual({
      derivedFrom: expect.objectContaining({ source: "builtin", id: "data-analyst", state: "exact", modified: false }),
    });
    expect(result.warnings).toEqual([]);
  });

  it("keeps the created bot and reports a warning when only the provenance write fails", async () => {
    fixture.api.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === "/api/bot-defaults") return defaults;
      if (path === "/api/bots/bot-1" && init?.method === "PATCH") throw new Error("offline");
      throw new Error(`unexpected request: ${init?.method ?? "GET"} ${path}`);
    });
    const result = await addMallHireExact(exact, { dispatch: vi.fn() });
    expect(result.bots).toHaveLength(1);
    expect(result.warnings.join("\n")).toContain("offline");
  });
});

describe("mall approximate draft", () => {
  it("reads a market package's package.agents, keeps its SOUL fragment and referenced skills", async () => {
    fixture.api.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === "/api/team-library/github" && init?.method === "POST") {
        return {
          format: "mengbot.package", version: 1,
          package: {
            agents: [{ key: "ops", name: "Data Operations", title: "Data operations lead", description: "Runs the weekly number.", soul: "Numbers first.", appearance: { color: "cyan" }, skills: ["weekly-report"] }],
            skills: { version: 1, entries: [{ name: "weekly-report", description: "Build the weekly report.", source: "market", instructions: "---\nname: weekly-report\n---\nDo it." }] },
          },
        };
      }
      throw new Error(`unexpected request: ${init?.method ?? "GET"} ${path}`);
    });

    const derived = await mallDerivedForMatch(market);
    expect(derived).toMatchObject({
      title: "Data operations lead",
      description: "Runs the weekly number.",
      soul: "Numbers first.",
    });
    expect(derived.skills).toEqual([expect.objectContaining({
      name: "weekly-report", description: "Build the weekly report.", source: "https://market.mengbot.com.cn/files/packages/zh/data-ops.md", enabled: true,
    })]);
    expect(derived.skills?.[0]?.text).toContain("name: weekly-report");
  });

  it("prefills only the useful fields, keeps the person's own name, and records the source", () => {
    const draft = new BotCreationDraft({ ...EMPTY_BOT_DEFAULTS, profile: { name: "My Operator" } }, () => {});
    applyMallDerived(draft, {
      title: "Data Operations",
      description: "Owns the weekly numbers.",
      soul: "Use the template's number-first habit.",
      skills: [{ name: "weekly-report", description: "Build the weekly report.", source: "market", text: "Do it.", enabled: true, warnings: [] }],
      toolScope: { deny: ["native:bash"] },
      modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
    });

    expect(draft.bot.name).toBe("My Operator");
    expect(draft.bot).toMatchObject({
      title: "Data Operations",
      description: "Owns the weekly numbers.",
      soul: "Use the template's number-first habit.",
      toolScope: { deny: ["native:bash"] },
      modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
    });
    expect(draft.template.skills.map((skill) => skill.name)).toEqual(["weekly-report"]);
  });
});
