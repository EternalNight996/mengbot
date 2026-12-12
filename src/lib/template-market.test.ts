import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("@/state/store", () => ({ api: api.call }));

import { loadMarketTemplates, marketTemplateMatches, parseMarketTemplateList, resetTemplateMarketForTests } from "./template-market";

const entry = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  title: `模板 ${id}`,
  summary: "现成模板",
  category: "工作流",
  tags: ["团队"],
  author: "MengBot 原创",
  detailUrl: `https://market.mengbot.com.cn/workflows/${id}.html`,
  installUrl: null,
  featured: false,
  members: [],
  version: "",
  ...extra,
});
const list = (kind: "teams" | "workflows" | "staff" | "skills", items: object[]) =>
  ({ format: "mengbot.templates", version: 1, kind, total: items.length, items });

beforeEach(() => {
  api.call.mockReset();
  resetTemplateMarketForTests();
});

describe("the market's template libraries in the renderer", () => {
  it("keeps what a card can draw and drops what it cannot", () => {
    const parsed = parseMarketTemplateList("workflows", list("workflows", [
      entry("ao-wf-001"),
      // A workflow the market publishes without a summary still lists.
      entry("ao-wf-004", { summary: "" }),
      { ...entry("broken"), title: "" },
      { ...entry("broken-2"), detailUrl: "" },
    ]));
    expect(parsed?.items.map((item) => item.id)).toEqual(["ao-wf-001", "ao-wf-004"]);
    expect(parsed?.items[1]?.summary).toBe("");
  });

  it("treats a list of another kind, another format or no list at all as no answer", () => {
    expect(parseMarketTemplateList("workflows", list("workflows", []))).toBeNull();
    expect(parseMarketTemplateList("workflows", list("teams", [entry("a")]))).toBeNull();
    expect(parseMarketTemplateList("workflows", { ...list("workflows", [entry("a")]), format: "mengbot.catalog" })).toBeNull();
    expect(parseMarketTemplateList("workflows", { kind: "workflows" })).toBeNull();
  });

  it("lists skills too, under their publisher/slug ids", async () => {
    const skill = {
      id: "skills-sh/playwright-cli",
      title: "Playwright 浏览器自动化",
      summary: "驱动浏览器完成端到端测试。",
      category: "技能",
      tags: ["browser"],
      author: "microsoft",
      detailUrl: "https://market.mengbot.com.cn/skills/skills-sh~playwright-cli.html",
      installUrl: null,
      featured: false,
    };
    const parsed = parseMarketTemplateList("skills", list("skills", [skill]));
    expect(parsed?.items[0]).toMatchObject({ id: "skills-sh/playwright-cli", author: "microsoft" });
    api.call.mockResolvedValue(list("skills", [skill]));
    const loaded = await loadMarketTemplates("skills");
    expect(loaded?.kind).toBe("skills");
    expect(api.call).toHaveBeenCalledWith("/api/market/templates?kind=skills");
  });

  it("asks the app's own server once per library and shares the answer", async () => {
    api.call.mockResolvedValue(list("workflows", [entry("ao-wf-001")]));
    const first = await loadMarketTemplates("workflows");
    const second = await loadMarketTemplates("workflows");
    expect(first?.items).toHaveLength(1);
    expect(second).toBe(first);
    expect(api.call).toHaveBeenCalledTimes(1);
    expect(api.call).toHaveBeenCalledWith("/api/market/templates?kind=workflows");
  });

  it("tries the market again after a failed read, so a later open is not stuck on the fallback", async () => {
    api.call.mockRejectedValueOnce(new Error("The market is unavailable"));
    expect(await loadMarketTemplates("staff")).toBeNull();
    api.call.mockResolvedValueOnce(list("staff", [entry("ao-role-a")]));
    expect((await loadMarketTemplates("staff"))?.items).toHaveLength(1);
    expect(api.call).toHaveBeenCalledTimes(2);
  });

  it("searches a market template by what its card shows", () => {
    const item = entry("ao-wf-001", { title: "学术论文选题与大纲", summary: "" });
    expect(marketTemplateMatches(item, "")).toBe(true);
    expect(marketTemplateMatches(item, "论文")).toBe(true);
    expect(marketTemplateMatches(item, "工作流")).toBe(true);
    expect(marketTemplateMatches(item, "团队")).toBe(true);
    expect(marketTemplateMatches(item, "mengbot")).toBe(true);
    expect(marketTemplateMatches(item, "nothing here")).toBe(false);
  });
});
