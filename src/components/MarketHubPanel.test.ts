// @vitest-environment happy-dom
import { act, createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({
  loadTemplates: vi.fn(),
  matches: vi.fn(),
  install: vi.fn(),
  installed: vi.fn(),
  installedIds: vi.fn(),
  refreshInstalled: vi.fn(),
  openBotSettings: vi.fn(),
  dispatch: vi.fn(),
  api: vi.fn(),
  openExternal: vi.fn(),
  fetchWorkbench: vi.fn(),
}));

vi.mock("@/lib/template-market", () => ({ loadMarketTemplates: fixture.loadTemplates, marketTemplateMatches: fixture.matches }));
vi.mock("@/lib/market-install", () => ({
  installItem: fixture.install,
  installedIds: fixture.installedIds,
  installedVersion: () => undefined,
  isInstalled: fixture.installed,
  refreshMarketInstalled: fixture.refreshInstalled,
}));
vi.mock("@/lib/app-links", () => ({ openExternalLink: fixture.openExternal }));
vi.mock("@/components/bot-panel/panel-link", () => ({ openBotSettings: fixture.openBotSettings }));
vi.mock("./ReadyBotGallery", () => ({
  ReadyBotGallery: ({ search, onAdded }: { search?: string; onAdded?: (bot: { id: string; name: string }) => void }) =>
    createElement("div", { "data-builtin-gallery": "", "data-search": search ?? "" },
      createElement("button", { type: "button", "data-builtin-add": "", onClick: () => onAdded?.({ id: "new-bot", name: "Fern" }) }, "Add built-in")),
}));
// The real Workbenches shelf is mounted in this suite; only its host clients are scripted, so these
// tests prove the hub's own tab gating and search never let the old community libraries leak in.
vi.mock("@/lib/workbench-market", () => ({
  fetchWorkbenchMarket: fixture.fetchWorkbench,
  isWorkbenchMarketUnavailable: () => false,
  mutateWorkbenchRelease: vi.fn(),
  workbenchMarketActionPlan: () => ({ install: null, activate: null, rollbacks: [] }),
  workbenchMarketErrorMessage: () => "error",
}));
vi.mock("@/lib/workbench-catalog", () => ({
  useWorkbenchCatalog: () => ({ status: "ready", entries: [], error: null, refreshing: false }),
  loadWorkbenchCatalog: vi.fn(() => Promise.resolve()),
}));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return {
    ...original,
    api: fixture.api,
    useStore: () => ({
      state: { ...original.initialState, bots: [{ id: "bot-1", hidden: false }], selectedId: "bot-1" },
      dispatch: fixture.dispatch,
    }),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { MarketHubPanel } = await import("./MarketHubPanel");
const { openMarketHub, resetMarketHubForTests } = await import("@/lib/market-hub");
const { setLocale } = await import("@/lib/i18n");

const skillEntry = {
  id: "skills-sh/playwright-cli",
  title: "Playwright 浏览器自动化",
  summary: "驱动浏览器完成端到端测试。",
  category: "技能",
  tags: ["browser"],
  author: "microsoft",
  detailUrl: "https://market.mengbot.com.cn/skills/skills-sh~playwright-cli.html",
  installUrl: null,
  featured: false,
  version: "",
};
const teamEntry = {
  ...skillEntry,
  id: "seo-growth",
  title: "SEO 增长团队",
  category: "营销",
  installUrl: "https://market.mengbot.com.cn/files/packages/zh/seo-growth.md",
};
const staffEntry = {
  ...skillEntry,
  id: "ao-role-academic-anthropologist",
  title: "人类学家",
  summary: "文化体系、仪式、亲属关系与民族志方法专家。",
  category: "学术研究",
  installUrl: "https://market.mengbot.com.cn/files/packages/zh/ao-role-academic-anthropologist.md",
};
const list = (kind: string, items: object[]) => ({ format: "mengbot.templates", version: 1, kind, total: items.length, items });
const mcpEntry = {
  ...skillEntry,
  id: "@modelcontextprotocol/fetch",
  title: "Fetch 网页抓取",
  summary: "抓取网页并转成 markdown。",
  category: "browser-automation",
  author: "@modelcontextprotocol",
  detailUrl: "https://market.mengbot.com.cn/connectors/mcp/@modelcontextprotocol~fetch.html",
  installUrl: null,
};
const appEntry = {
  ...skillEntry,
  id: "feishu",
  title: "飞书",
  summary: "消息、日历、云文档与审批",
  category: "应用",
  tags: ["communication"],
  author: "MengBot 原创",
  detailUrl: "https://market.mengbot.com.cn/connectors/app/feishu.html",
  installUrl: null,
};

let host: HTMLDivElement;
let root: Root;

async function render() {
  flushSync(() => root.render(createElement(MarketHubPanel)));
  await act(async () => {});
}
async function settle() {
  await act(async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
  });
}

/** One official, free, declarative workbench as the host-backed shelf would list it. */
const workbenchMarketItem = {
  id: "official-short-video",
  title: "Short video studio",
  summary: "Shape an idea into a shootable plan.",
  versions: [{ version: "1.0.0", rawSha256: "a".repeat(64), bytes: 2048, installed: false, active: true, builtin: true, usable: true }],
  installed: false,
  active: true,
  activeVersion: "1.0.0",
  activeSource: "builtin",
  builtinVersion: "1.0.0",
  latestVersion: "1.0.0",
  updateAvailable: false,
};
const q = (selector: string) => document.querySelector<HTMLElement>(selector);
const buttons = () => [...document.querySelectorAll<HTMLButtonElement>("button")];
const button = (label: string) => buttons().find((candidate) => candidate.textContent === label || candidate.getAttribute("aria-label") === label)!;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  resetMarketHubForTests();
  openMarketHub("templates");
  setLocale("en");
  fixture.loadTemplates.mockReset();
  fixture.loadTemplates.mockImplementation(async (kind: string) => {
    if (kind === "skills") return list("skills", [skillEntry]);
    if (kind === "teams") return list("teams", [teamEntry]);
    if (kind === "workflows") return list("workflows", [{ ...skillEntry, id: "ao-wf-001", title: "学术论文", installUrl: "https://market.mengbot.com.cn/files/packages/zh/ao-wf-001.md" }]);
    if (kind === "apps") return list("apps", [appEntry]);
    if (kind === "mcp") return list("mcp", [mcpEntry]);
    return list("staff", [staffEntry]);
  });
  fixture.matches.mockReset();
  fixture.matches.mockImplementation((entry: { title: string; summary: string; category: string; author: string; tags: string[] }, query: string) => {
    const needle = query.trim().toLowerCase();
    return !needle || [entry.title, entry.summary, entry.category, entry.author, ...entry.tags].some((field) => field.toLowerCase().includes(needle));
  });
  fixture.install.mockReset();
  fixture.install.mockResolvedValue({ ok: true, status: "installed" });
  fixture.installed.mockReset();
  fixture.installed.mockReturnValue(false);
  fixture.installedIds.mockReset();
  fixture.installedIds.mockReturnValue([]);
  fixture.refreshInstalled.mockReset();
  fixture.refreshInstalled.mockResolvedValue(undefined);
  fixture.openBotSettings.mockReset();
  fixture.dispatch.mockReset();
  fixture.api.mockReset();
  fixture.api.mockResolvedValue({ package: { agents: [] } });
  fixture.openExternal.mockReset();
  fixture.openExternal.mockResolvedValue(undefined);
  fixture.fetchWorkbench.mockReset();
  fixture.fetchWorkbench.mockResolvedValue({ available: true, workbenches: [workbenchMarketItem] });
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  resetMarketHubForTests();
  setLocale("en");
});

describe("the one app market", () => {
  it("offers templates, skills, apps, MCP servers and the separate workbench shelf, starting on employee templates", async () => {
    await render();
    expect(q("[data-market-hub]")).not.toBeNull();
    expect([...document.querySelectorAll("[data-hub-tab]")].map((tab) => tab.getAttribute("data-hub-tab"))).toEqual(["templates", "skills", "apps", "mcp", "workbenches"]);
    expect(q("[data-hub-tab=\"templates\"]")!.getAttribute("aria-selected")).toBe("true");
    expect(q("[data-hub-source=\"market\"]")!.getAttribute("aria-pressed")).toBe("true");
    // One kind at a time, chosen from its own tabs; employee templates lead and are the default.
    expect([...document.querySelectorAll("[data-hub-template-kind]")].map((node) => node.getAttribute("data-hub-template-kind")))
      .toEqual(["staff"]);
    expect([...document.querySelectorAll("[data-hub-template-kind-tab]")].map((node) => node.getAttribute("data-hub-template-kind-tab")))
      .toEqual(["staff", "teams", "workflows"]);
    expect(q("[data-hub-template-kind-tab=\"staff\"]")!.getAttribute("aria-selected")).toBe("true");
    expect(q("[data-market-template=\"staff:ao-role-academic-anthropologist\"]")?.textContent).toContain("人类学家");
  });

  it("searches every library from one box, whatever tab is open", async () => {
    await render();
    const input = q('input[aria-label="Search everything"]') as HTMLInputElement;
    expect(input).not.toBeNull();
    flushSync(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "飞书");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {});
    // The panel opened on Templates, yet an app match is shown under the same search.
    expect(q('[data-market-template="apps:feishu"]')).not.toBeNull();
    expect(q("[data-hub-global-search]")).not.toBeNull();
  });

  it("lists the apps this build already carries, opening the mall inside the window", async () => {
    openMarketHub("apps");
    await render();
    const section = q('[data-hub-local="builtin-apps"]')!;
    expect(section.textContent).toContain("开箱商城");
    expect(section.textContent).toContain("prompt.mengbot.com.cn");
    await act(async () => { q('[data-hub-local-action="builtin-apps"]')!.click(); });
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "showWebPanel", id: "mall" });
  });

  it("adds a skill through the install adapter, from the package its market page installs", async () => {
    openMarketHub("skills");
    await render();
    flushSync(() => button("Add to MengBot").click());
    await act(async () => {});
    expect(fixture.install).toHaveBeenCalledWith("skills", {
      id: "playwright-cli",
      name: "Playwright 浏览器自动化",
      url: "https://market.mengbot.com.cn/files/skills/skills-sh~playwright-cli.md",
    }, { dispatch: fixture.dispatch, force: false });
    expect(q("[data-hub-notice=ok]")?.textContent).toContain("skills library");
  });

  it("adds a template by fetching its manifest through the library route", async () => {
    openMarketHub("templates");
    await render();
    flushSync(() => q("[data-hub-template-kind-tab=\"teams\"]")!.click());
    flushSync(() => q("[data-market-template=\"teams:seo-growth\"] [data-hub-install]")!.click());
    await act(async () => {});
    expect(fixture.api).toHaveBeenCalledWith("/api/team-library/github", { method: "POST", body: JSON.stringify({ url: teamEntry.installUrl }) });
    expect(fixture.install).toHaveBeenCalledWith("templates", {
      id: "seo-growth",
      name: "SEO 增长团队",
      manifest: { package: { agents: [] } },
      source: teamEntry.installUrl,
    }, { dispatch: fixture.dispatch, force: true });
    // force：模板的「已安装」可能是空的（左侧条目被删过），点它就是要它回来。
  });

  it("lists apps from the market API and adds one by the connector its id names", async () => {
    openMarketHub("apps");
    await render();
    expect(q("[data-market-template=\"apps:feishu\"]")?.textContent).toContain("飞书");
    expect(q("[data-market-template=\"apps:feishu\"]")?.textContent).toContain("connector: feishu");
    // One app on the market, plus the app this build ships — the tab's badge counts both.
    expect(q("[data-hub-tab=\"apps\"] [data-hub-count]")?.textContent).toBe("2");
    flushSync(() => q("[data-market-template=\"apps:feishu\"] [data-hub-install]")!.click());
    await act(async () => {});
    expect(fixture.install).toHaveBeenCalledWith("apps", { id: "feishu", name: "飞书", connector: "feishu" }, { dispatch: fixture.dispatch, force: undefined });
  });

  it("lists MCP servers from the market with their setup page and adds one through the MCP panel", async () => {
    openMarketHub("mcp");
    await render();
    const card = q("[data-market-template=\"mcp:@modelcontextprotocol/fetch\"]");
    expect(card?.textContent).toContain("Fetch 网页抓取");
    expect(card?.textContent).toContain("Apps → MCP servers");
    flushSync(() => card!.querySelector<HTMLElement>("[data-hub-install]")!.click());
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "togglePlugins", open: true, surface: "mcp" });
    // A local MCP server named like the market entry shows the same installed badge the other kinds use.
    fixture.installedIds.mockImplementation((kind: string) => kind === "mcp" ? ["fetch"] : []);
    await render();
    expect(q("[data-market-template=\"mcp:@modelcontextprotocol/fetch\"] [data-hub-installed]")).not.toBeNull();
  });

  it("switches the templates tab between the market's packs and the app's built-in gallery", async () => {
    openMarketHub("templates");
    await render();
    expect(q("[data-hub-builtin]")).toBeNull();
    flushSync(() => q("[data-hub-template-source=\"builtin\"]")!.click());
    expect(q("[data-hub-builtin]")).not.toBeNull();
    expect(q("[data-builtin-gallery]")).not.toBeNull();
    flushSync(() => q("[data-builtin-add]")!.click());
    expect(q("[data-hub-notice=ok]")?.textContent).toContain("Fern");
    flushSync(() => q("[data-hub-template-source=\"market\"]")!.click());
    flushSync(() => q("[data-hub-template-kind-tab=\"teams\"]")!.click());
    expect(q("[data-market-template=\"teams:seo-growth\"]")).not.toBeNull();
  });

  it("shows the community's icon, and opens the item's own document when the card is tapped", async () => {
    openMarketHub("apps");
    await render();
    const card = q("[data-market-template=\"apps:feishu\"]")!;
    expect(card.querySelector("img")?.getAttribute("src")).toBe("/api/market/icon?kind=apps&id=feishu");
    flushSync(() => card.click());
    // 应用条目没有自己的包：弹窗照开，正文换成「去市场页面看」。
    expect(q("[data-market-doc]")).not.toBeNull();
    expect(q("[data-market-doc]")!.textContent).toContain("Open market page");
  });

  it("opens the community repository in the browser from its header", async () => {
    await render();
    flushSync(() => q("[data-hub-community-repo]")!.click());
    expect(fixture.openExternal).toHaveBeenCalledWith("https://market.mengbot.com.cn/");
  });

  it("shows the installed badge instead of the add button", async () => {
    openMarketHub("skills");
    fixture.installed.mockImplementation((kind: string, id: string) => kind === "skills" && id === "playwright-cli");
    await render();
    expect(q("[data-hub-installed]")).not.toBeNull();
    expect(q("[data-market-template=\"skills:skills-sh/playwright-cli\"] [data-hub-install]")).toBeNull();
  });

  it("says when the market is unavailable, and retries", async () => {
    openMarketHub("skills");
    fixture.loadTemplates.mockResolvedValue(null);
    await render();
    expect(q("[data-hub-unavailable]")?.textContent).toContain("unavailable");
    fixture.loadTemplates.mockResolvedValue(list("skills", [skillEntry]));
    flushSync(() => q("[data-hub-retry]")!.click());
    await act(async () => {});
    expect(fixture.loadTemplates.mock.calls.filter(([kind]) => kind === "skills")).toHaveLength(2);
  });

  it("says so in green when the browser authorization comes back and the app is connected", async () => {
    openMarketHub("apps");
    fixture.install.mockResolvedValue({ ok: true, status: "authorizing", authorizationUrl: "https://auth.example.test/start" });
    fixture.installed.mockReturnValue(false);
    await render();
    flushSync(() => q("[data-market-template=\"apps:feishu\"] [data-hub-install]")!.click());
    await act(async () => {});
    fixture.installed.mockImplementation((kind: string, id: string) => kind === "apps" && id === "feishu");
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    await act(async () => {});
    expect(q("[data-hub-notice=ok]")?.textContent).toContain("Authorization complete");
  });

  it("lists the MCP servers this computer already has, and opens where they are managed", async () => {
    fixture.installedIds.mockImplementation((kind: string) => kind === "mcp" ? ["fetch"] : []);
    openMarketHub("mcp");
    await render();
    flushSync(() => q("[data-hub-source=\"local\"]")!.click());
    expect(q("[data-hub-installed-row=\"fetch\"]")).not.toBeNull();
    flushSync(() => q("[data-hub-local-action=\"mcp\"]")!.click());
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "togglePlugins", open: true, surface: "mcp" });
  });

  it("switches to the local side and opens each kind where it is used", async () => {
    fixture.installedIds.mockImplementation((kind: string) => kind === "skills" ? ["playwright-cli"] : kind === "apps" ? ["feishu"] : ["seo-growth"]);
    openMarketHub("skills");
    await render();
    flushSync(() => q("[data-hub-source=\"local\"]")!.click());
    expect(q("[data-hub-installed-row=\"playwright-cli\"]")).not.toBeNull();
    flushSync(() => q("[data-hub-local-action=\"skills\"]")!.click());
    expect(fixture.openBotSettings).toHaveBeenCalledWith(fixture.dispatch, "skills", { botId: "bot-1" });

    openMarketHub("apps");
    await render();
    flushSync(() => q("[data-hub-source=\"local\"]")!.click());
    flushSync(() => q("[data-hub-local-action=\"apps\"]")!.click());
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "togglePlugins", open: true, surface: "apps" });

    openMarketHub("templates");
    await render();
    flushSync(() => q("[data-hub-source=\"local\"]")!.click());
    // Local templates are classified like the market's: a team install sits under the Team tab, not a flat list.
    flushSync(() => q("[data-hub-local-template-kind=\"teams\"]")!.click());
    expect(q("[data-hub-installed-row=\"seo-growth\"]")).not.toBeNull();
    const opened = vi.fn();
    window.addEventListener("mengbot:open-team-library", opened);
    flushSync(() => q("[data-hub-local-action=\"templates\"]")!.click());
    window.removeEventListener("mengbot:open-team-library", opened);
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it("adds a separate Workbenches tab that mounts the host-backed shelf and hides community submission entries", async () => {
    openMarketHub("workbenches");
    await render();
    await settle();
    const tab = q('[data-hub-tab="workbenches"]');
    expect(tab?.textContent).toBe("Workbenches");
    expect(tab?.getAttribute("aria-selected")).toBe("true");
    // The real independent shelf renders from the host-backed market client.
    expect(q("[data-workbench-market]")).not.toBeNull();
    expect(q("[data-workbench-market-item='official-short-video']")?.textContent ?? "").toContain("Short video studio");
    expect(q("[data-hub-submit]")).toBeNull();
    expect(q("[data-hub-my-submissions]")).toBeNull();
    expect(q("[data-hub-community-repo]")).toBeNull();
    // The community shelves are not rendered under the workbench tab.
    expect(document.querySelectorAll("[data-market-template]")).toHaveLength(0);
    expect(q("[data-hub-tab=\"skills\"]")?.getAttribute("aria-selected")).toBe("false");
    expect(q("[data-hub-tab=\"templates\"]")).not.toBeNull();
    expect(q("[data-hub-tab=\"mcp\"]")).not.toBeNull();
    // Switching back to an existing shelf restores its own content and submission entry unchanged.
    flushSync(() => q('[data-hub-tab="templates"]')!.click());
    await settle();
    expect(q("[data-workbench-market]")).toBeNull();
    expect(q("[data-hub-submit]")).not.toBeNull();
    expect(q('[data-market-template="staff:ao-role-academic-anthropologist"]')).not.toBeNull();
  });

  it("keeps community search results and cards out of the Workbenches tab: searching '飞书' only filters the host workbench shelf", async () => {
    openMarketHub("workbenches");
    await render();
    await settle();
    const input = q('input[aria-label="Search everything"]') as HTMLInputElement;
    expect(input).not.toBeNull();
    const type = (value: string) => {
      flushSync(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    type("飞书");
    await settle();
    // The community app fixture is named 飞书, but no old card, global hint or old empty state may render here.
    expect(q('[data-market-template="apps:feishu"]')).toBeNull();
    expect(document.querySelectorAll("[data-market-template]")).toHaveLength(0);
    expect(q("[data-hub-global-search]")).toBeNull();
    // The workbench shelf stays present and applies the query to its own content only.
    expect(q("[data-workbench-market]")).not.toBeNull();
    expect(q("[data-workbench-market-item]")).toBeNull();
    expect(q("[data-workbench-market-nomatch]")).not.toBeNull();
    expect(q("[data-workbench-market-empty]")).toBeNull();
    // A query matching the workbench shows it; still nothing from the old market.
    type("Short video");
    await settle();
    expect(q("[data-workbench-market-item='official-short-video']")).not.toBeNull();
    expect(document.querySelectorAll("[data-market-template]")).toHaveLength(0);
    expect(q("[data-hub-global-search]")).toBeNull();
  });
});