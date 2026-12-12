import { describe, expect, it } from "vitest";
import type { MarketTemplateEntry } from "../../shared/market-templates";
import type { ReadyBot } from "./ready-bots";
import type { TeamTemplate } from "./team-templates";
import {
  builtInMallCandidates,
  classifyMallHire,
  derivedFromFor,
  mallHireAllowsCreate,
  mallHireSimilarity,
  searchMallHire,
  type MallHireCandidate,
} from "./mall-hire";

const ready: ReadyBot = {
  id: "data-analyst",
  category: "work",
  name: "Data Analyst",
  title: "Data analyst",
  description: "Turns spreadsheets into weekly and business reviews with clear numbers.",
  soul: "You analyse data.\nLead with the number, then how you got it.",
  look: { color: "cyan", mascotBody: "hexagon" },
  tryAsking: ["How did last week go?"],
  apps: ["gsheets"],
};

const team: TeamTemplate = {
  id: "delivery",
  name: "Delivery Team",
  description: "Ships a project with an engineer, a designer and a release manager.",
  members: [
    { key: "lead", name: "Ada", title: "Delivery lead", description: "Runs the delivery plan.", soul: "You run delivery.", color: "purple", mascotBody: "star" },
    { key: "engineer", name: "Lin", title: "Engineer", description: "Builds the thing.", soul: "You build.", color: "cyan", mascotBody: "hexagon" },
  ],
};

const builtin: MallHireCandidate[] = [
  {
    key: "builtin:employee:data-analyst", install: "builtin-bot", kind: "employee",
    name: ready.name, title: ready.title, description: ready.description, source: "", tags: [ready.category, ...ready.apps],
    ready, soul: ready.soul,
  },
  {
    key: "builtin:teams:delivery", install: "builtin-team", kind: "teams",
    name: team.name, title: "2", description: team.description, source: "",
    tags: team.members.flatMap((member) => [member.name, member.title]), team,
  },
];

const marketEntry: MarketTemplateEntry = {
  id: "market-data-analyst",
  title: "Data Analyst",
  summary: "Owns the weekly numbers and the business review deck.",
  category: "Analytics",
  tags: ["data", "analytics"],
  author: "MengBot Market",
  detailUrl: "https://market.mengbot.com.cn/staff/data-analyst/",
  installUrl: "https://market.mengbot.com.cn/files/packages/zh/data-analyst.md",
  featured: true,
  version: "1.0.0",
  members: [],
};

const market: MallHireCandidate = {
  key: "market:staff:market-data-analyst", install: "market-template", kind: "staff",
  name: marketEntry.title, title: marketEntry.category, description: marketEntry.summary,
  source: marketEntry.author, tags: marketEntry.tags, entry: marketEntry,
};

describe("mall hire classification", () => {
  it("exact: the same role comes back ready to add, with the template's own fields", () => {
    const result = classifyMallHire("Data Analyst", builtin);
    expect(result.exact).toHaveLength(1);
    expect(result.exact[0]!.candidate.install).toBe("builtin-bot");
    expect(result.exact[0]!.derived.title).toBe("Data analyst");
    expect(result.exact[0]!.derived.soul).toContain("Lead with the number");
    expect(result.approx).toHaveLength(0);
  });

  it("approx: a related role is only a draft, and never pretends to be the same", () => {
    const result = classifyMallHire("Data Operations", builtin);
    expect(result.exact).toHaveLength(0);
    expect(result.approx.length).toBeGreaterThan(0);
    expect(result.approx[0]!.derived.description).toContain("weekly");
    expect(result.approx[0]!.derived.soul).toBeTruthy();
    // "Data Operations" is not "Data Analyst": the panel must mark it as changed, not exact.
    expect(result.approx[0]!.score).toBeLessThan(0.82);
  });

  it("none: an unrelated job finds nothing and never invents a match", () => {
    const result = classifyMallHire("Quantum welder", builtin);
    expect(result.exact).toHaveLength(0);
    expect(result.approx).toHaveLength(0);
    expect(mallHireSimilarity("Quantum welder", "Data Analyst")).toBe(0);
  });

  it("offline: an unreachable market is its own state, with built-in matches still usable", async () => {
    const result = await searchMallHire("Data Analyst", {
      builtIn: () => builtin,
      market: async () => null,
    });
    expect(result.state).toBe("offline");
    expect(result.offlineReason).toBe("market-unreachable");
    expect(result.exact).toHaveLength(1);
    expect(result.exact[0]!.candidate.key).toBe("builtin:employee:data-analyst");
  });

  it("offline with no local match stays offline rather than becoming none", async () => {
    const result = await searchMallHire("Quantum welder", {
      builtIn: () => builtin,
      market: async () => null,
    });
    expect(result.state).toBe("offline");
    expect(result.exact).toHaveLength(0);
    expect(result.approx).toHaveLength(0);
  });

  it("searches the market alongside built-in templates and reports exact when either matches", async () => {
    const result = await searchMallHire("Data Analyst", {
      builtIn: () => builtin,
      market: async () => [market],
    });
    expect(result.state).toBe("exact");
    expect(result.exact.length).toBeGreaterThanOrEqual(2);
    expect(result.exact.some((match) => match.candidate.install === "market-template")).toBe(true);
  });

  it("keeps hiring words out of the query so a sentence still finds the role", async () => {
    const result = await searchMallHire("招聘一个 Data Analyst", {
      builtIn: () => builtin,
      market: async () => [],
    });
    expect(result.state).toBe("exact");
  });
});

describe("mall hire hard gate", () => {
  it("only a finished search or an explicit 'nothing fits' opens creation", () => {
    expect(mallHireAllowsCreate("idle")).toBe(false);
    expect(mallHireAllowsCreate("searching")).toBe(false);
    expect(mallHireAllowsCreate("ready")).toBe(true);
    expect(mallHireAllowsCreate("skipped")).toBe(true);
  });

  it("none and offline both finish the search, so the person can still self-build", async () => {
    const none = await searchMallHire("Quantum welder", { builtIn: () => builtin, market: async () => [] });
    const offline = await searchMallHire("Quantum welder", { builtIn: () => builtin, market: async () => null });
    expect(none.state).toBe("none");
    expect(offline.state).toBe("offline");
    // The panel reports "ready" for every finished search, including none/offline; self-build is its "skipped" path.
    expect(mallHireAllowsCreate("ready")).toBe(true);
    expect(mallHireAllowsCreate("skipped")).toBe(true);
  });

  it("records exact and approx provenance differently", () => {
    const exact = derivedFromFor(builtin[0]!, "exact", false);
    expect(exact).toMatchObject({ source: "builtin", id: "data-analyst", state: "exact", modified: false });
    const approx = derivedFromFor(market, "approx", true);
    expect(approx).toMatchObject({ source: "market", id: "market-data-analyst", state: "approx", modified: true });
    expect(approx.detailUrl).toContain("market.mengbot.com.cn");
  });

  it("the default built-in catalog is never empty", () => {
    expect(builtInMallCandidates().length).toBeGreaterThan(0);
  });
});
