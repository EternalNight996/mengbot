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
  workbenchCatalog: { status: "ready", entries: [] as object[], error: null as string | null, refreshing: false },
  loadWorkbenchCatalog: vi.fn(),
}));

vi.mock("@/lib/template-market", () => ({ loadMarketTemplates: fixture.loadTemplates, marketTemplateMatches: fixture.matches }));
// Non-MCP installs stay scripted through fixture.install; MCP installs run the real market-install module, which reaches
// this suite's scripted local API, so one test proves the whole click -> save -> test -> enable -> mapping chain.
vi.mock("@/lib/market-install", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/market-install")>();
  return {
    ...actual,
    installItem: (kind: Parameters<typeof actual.installItem>[0], item: Parameters<typeof actual.installItem>[1], options?: Parameters<typeof actual.installItem>[2]) =>
      kind === "mcp" ? actual.installItem(kind, item, options) : fixture.install(kind, item, options),
    installedIds: fixture.installedIds,
    installedVersion: () => undefined,
    isInstalled: fixture.installed,
    refreshMarketInstalled: fixture.refreshInstalled,
  };
});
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
  // The host catalog snapshot is scripted per test: the real shelf renders whatever it reports.
  useWorkbenchCatalog: () => fixture.workbenchCatalog,
  loadWorkbenchCatalog: fixture.loadWorkbenchCatalog,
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
const { resetMarketInstalled: resetActualMarketInstalled } = await import("@/lib/market-install");
const { BUILTIN_APPS } = await import("@/lib/builtin-apps");
const { setLocale } = await import("@/lib/i18n");
const { isWorkspaceMember, resetWorkspaceMembersForTests } = await import("@/lib/workspace-preferences");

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
const mcpAmapEntry = {
  ...mcpEntry, id: "@amap/amap-maps", title: "高德地图 MCP",
  detailUrl: "https://market.mengbot.com.cn/connectors/mcp/@amap~amap-maps.html",
};
const mcpUnavailableEntry = {
  ...mcpEntry, id: "ths/thsfazhi-law", title: "法之法 MCP",
  detailUrl: "https://market.mengbot.com.cn/connectors/mcp/ths~thsfazhi-law.html",
};
const mcpNoManifestEntry = {
  ...mcpEntry, id: "acme/private-plugin", title: "Private Plugin",
  detailUrl: "https://market.mengbot.com.cn/connectors/mcp/acme~private-plugin.html",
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

async function settleMcp() {
  await act(async () => {
    for (let i = 0; i < 40; i++) await Promise.resolve();
  });
}

type McpPanelCall = { path: string; method: string; body?: Record<string, unknown> };
/** Scripts just the local MCP API: the real installer in market-install drives it when a plugin card is installed. */
function mcpPanelApi(options: { runtime?: unknown; test?: (count: number) => unknown; registry?: string[] } = {}) {
  const calls: McpPanelCall[] = [];
  let tests = 0;
  fixture.api.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path === "/api/connectors/catalog") return { configured: false, mode: "unavailable" };
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : undefined;
    calls.push({ path, method, ...(body !== undefined ? { body } : {}) });
    if (path === "/api/mcp/servers" && method === "GET") return { servers: (options.registry ?? []).map((name) => ({ name, enabled: false })) };
    if (path === "/api/mcp/runtime-check" && method === "POST") return options.runtime ?? { ok: true, runtime: "npx" };
    if (path === "/api/mcp/servers" && method === "POST") return { servers: [{ name: body?.name, enabled: false }] };
    if (path.endsWith("/test") && method === "POST") {
      tests += 1;
      return options.test ? options.test(tests) : { ok: true, tools: [{ name: "read_notes" }] };
    }
    if (path.startsWith("/api/mcp/servers/") && method === "PUT") return { servers: [] };
    if (path.startsWith("/api/mcp/servers/") && method === "PATCH") return { servers: [{ name: decodeURIComponent(path.split("/").pop()!), enabled: true }] };
    throw new Error("unexpected panel MCP request " + method + " " + path);
  });
  return calls;
}

/** Scripts the server's answer for app connections: enabled means a working broker or self-hosted project is configured. */
function appConnections(enabled: boolean) {
  fixture.api.mockImplementation(async (path: string) => path === "/api/connectors/catalog"
    ? enabled ? { configured: true, mode: "managed" } : { configured: false, mode: "unavailable" }
    : { package: { agents: [] } });
}

/** Replaces only the market's MCP list for one test; every other library keeps the suite's default fixture. */
function scriptedMcp(entries: object[]) {
  const base = fixture.loadTemplates.getMockImplementation() as (kind: string) => Promise<unknown>;
  fixture.loadTemplates.mockImplementation(async (kind: string) => kind === "mcp" ? list("mcp", entries) : base(kind));
}

/** One MCP row as the live market lists it: the official manifest table still decides ready / unavailable / manual. */
function shelfEntry(id: string, title: string, category: string, version: string, extra: Record<string, unknown> = {}) {
  return { ...mcpEntry, id, title, summary: "", category, tags: [category], author: "", version, detailUrl: `https://market.mengbot.com.cn/connectors/mcp/${id}.html`, ...extra };
}

/** A miniature of the live market's mixed labels: raw English and Chinese, a vendor bucket, video, available and unavailable entries. */
const shelfItems = [
  shelfEntry("@modelcontextprotocol/fetch", "Fetch 网页抓取", "browser-automation", "2026-11-08", { author: "@modelcontextprotocol", summary: "抓取网页并转成 markdown。" }),
  shelfEntry("tencent/10195", "MySQL MCP 服务器", "数据库与文件", "2025-04-22"),
  shelfEntry("tencent/10018", "Figma", "开发者工具", "2026-03-11"),
  shelfEntry("zephyr/douyin-mcp-server", "抖音小助手（by 云中江树）", "entertainment-and-media", "2026-11-08", {
    author: "zephyr", tags: ["entertainment-and-media"], summary: "抖音运营助手，提取抖音无水印视频链接、视频文案。",
  }),
  shelfEntry("Launini/ChatPPT-MCP", "ChatPPT-MCP", "other", "2026-11-08"),
  shelfEntry("tencent/11555", "ChatGPT微信机器人", "社交媒体", "2026-06-10"),
  shelfEntry("tencent/11803", "腾讯文档MCP", "腾讯产品MCP", "2026-02-01", { tags: ["腾讯产品MCP", "文档工具"] }),
  shelfEntry("acme/private-plugin", "Private Plugin", "other", "2026-11-08"),
];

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

/** One manifest as the host catalog (`/api/workbenches`) returns it. The id is deliberately not a bundled built-in, so
 * display-copy overlay leaves the fixture's own name and tagline untouched. */
function catalogManifest(overrides: Record<string, unknown> = {}) {
  return {
    format: "mengbot.workbench", formatVersion: 1, id: "official-sample-studio", name: "Sample studio",
    tagline: "Turn a brief into a shot list.", icon: "clapperboard", version: "1.2.3", host: ">=0.1.36 <1.0.0",
    source: { kind: "official" }, permissions: ["chat.context"], capabilities: ["script.plan"], tools: [],
    home: { hero: { title: "Sample studio", subtitle: "Start from an idea." }, quickGroups: [], experts: [] },
    ...overrides,
  };
}

/** One active catalog entry: bundled built-in unless `origin` says it is an active signed market release. */
function catalogEntry(manifest: Record<string, unknown> = {}, origin: "builtin" | "market" = "builtin") {
  return { manifest: catalogManifest(manifest), origin, active: true };
}

const readyCatalog = (entries: object[], refreshing = false) => ({ status: "ready", entries, error: null, refreshing });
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
    if (kind === "mcp") return list("mcp", [mcpEntry, mcpAmapEntry, mcpUnavailableEntry, mcpNoManifestEntry]);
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
  // The panel asks the server whether app connections are enabled; tests that install apps turn this on explicitly.
  fixture.api.mockImplementation(async (path: string) => path === "/api/connectors/catalog"
    ? { configured: false, mode: "unavailable" }
    : { package: { agents: [] } });
  fixture.openExternal.mockReset();
  fixture.openExternal.mockResolvedValue(undefined);
  fixture.fetchWorkbench.mockReset();
  fixture.fetchWorkbench.mockResolvedValue({ available: true, workbenches: [workbenchMarketItem] });
  fixture.workbenchCatalog = { status: "ready", entries: [], error: null, refreshing: false };
  fixture.loadWorkbenchCatalog.mockReset();
  fixture.loadWorkbenchCatalog.mockResolvedValue(undefined);
  localStorage.clear();
  resetActualMarketInstalled();
  resetWorkspaceMembersForTests();
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  resetMarketHubForTests();
  localStorage.clear();
  resetActualMarketInstalled();
  resetWorkspaceMembersForTests();
  setLocale("en");
});

describe("the one app market", () => {
  it("offers templates, skills, one plugins tab (apps + MCP) and the separate workbench shelf, starting on employee templates", async () => {
    await render();
    expect(q("[data-market-hub]")).not.toBeNull();
    expect([...document.querySelectorAll("[data-hub-tab]")].map((tab) => tab.getAttribute("data-hub-tab"))).toEqual(["templates", "skills", "plugins", "workbenches"]);
    expect(q("[data-hub-tab=\"plugins\"]")?.textContent).toContain("Plugins");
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

  it("lists market apps but marks them not enabled when no connection service is configured, never a dead install button or a red banner", async () => {
    appConnections(false);
    openMarketHub("apps");
    await render();
    await settle();
    const card = q("[data-market-template=\"apps:feishu\"]")!;
    expect(card.textContent).toContain("飞书");
    expect(card.textContent).toContain("App connections aren't enabled");
    expect(card.querySelector("[data-hub-install]")).toBeNull();
    const blocked = card.querySelector<HTMLButtonElement>("[data-hub-app-unavailable]")!;
    expect(blocked.disabled).toBe(true);
    expect(blocked.textContent).toBe("Not enabled");
    expect(fixture.install).not.toHaveBeenCalled();
    // The only request this page makes is the server's availability answer: no connected-apps inventory or Composio call.
    expect(fixture.api.mock.calls.map(([path]) => path)).toEqual(["/api/connectors/catalog"]);
    expect(q("[data-hub-notice=error]")).toBeNull();
    expect(q("[role=alert]")).toBeNull();
    // One plugins badge counts the apps this build ships, the one market app, and the four market MCP entries.
    expect(q("[data-hub-tab=\"plugins\"] [data-hub-count]")?.textContent).toBe(String(BUILTIN_APPS.length + 1 + 4));
  });

  it("adds a market app by the connector its id names once the server reports a working connection service", async () => {
    appConnections(true);
    openMarketHub("apps");
    await render();
    await settle();
    expect(q("[data-market-template=\"apps:feishu\"]")?.textContent).toContain("connector: feishu");
    expect(fixture.refreshInstalled).toHaveBeenCalledWith("apps");
    flushSync(() => q("[data-market-template=\"apps:feishu\"] [data-hub-install]")!.click());
    await act(async () => {});
    expect(fixture.install).toHaveBeenCalledWith("apps", { id: "feishu", name: "飞书", connector: "feishu" }, { dispatch: fixture.dispatch, force: undefined });
  });

  it("never asks for the connected-apps inventory when app connections are off", async () => {
    appConnections(false);
    openMarketHub("apps");
    await render();
    await settle();
    // Only skills, templates and MCP installed snapshots are refreshed; apps are skipped while the service is off.
    expect(fixture.refreshInstalled).toHaveBeenCalledWith("skills");
    expect(fixture.refreshInstalled).toHaveBeenCalledWith("mcp");
    expect(fixture.refreshInstalled).toHaveBeenCalledWith("templates");
    expect(fixture.refreshInstalled).not.toHaveBeenCalledWith("apps");
    expect(fixture.refreshInstalled).not.toHaveBeenCalledWith();
  });

  it("says no official manifest for an unknown MCP id, keeps manual setup, and shows official Unavailable entries without an install button", async () => {
    openMarketHub("mcp");
    await render();
    const card = q('[data-market-template="mcp:acme/private-plugin"]')!;
    expect(card.textContent).toContain("Private Plugin");
    expect(card.textContent).toContain("No official installation manifest — set up manually");
    expect(card.querySelector("[data-hub-install]")).toBeNull();
    const blocked = card.querySelector<HTMLButtonElement>("[data-hub-mcp-no-manifest]")!;
    expect(blocked.disabled).toBe(true);
    const unavailableCard = q('[data-market-template="mcp:ths/thsfazhi-law"]')!;
    expect(unavailableCard.textContent).toContain("法之法 MCP");
    expect(unavailableCard.textContent).toContain("发布页只提供工具说明");
    expect(unavailableCard.querySelector("[data-hub-install]")).toBeNull();
    expect(unavailableCard.querySelector<HTMLButtonElement>("[data-hub-mcp-unavailable]")!.disabled).toBe(true);
    expect(unavailableCard.querySelector("[data-hub-mcp-unavailable]")!.textContent).toBe("Unavailable");
    // Only the panel's one availability read happened; no MCP install or settings request was sent.
    expect(fixture.api.mock.calls.filter(([path]) => path !== "/api/connectors/catalog")).toEqual([]);
    flushSync(() => card.querySelector<HTMLElement>("[data-hub-mcp-manual]")!.click());
    expect(fixture.api.mock.calls.filter(([path]) => path !== "/api/connectors/catalog")).toEqual([]);
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "togglePlugins", open: true, surface: "mcp" });
    // A local MCP server named by the official registryName shows the installed badge, with a direct route to settings.
    fixture.dispatch.mockReset();
    fixture.installedIds.mockImplementation((kind: string) => kind === "mcp" ? ["fetch"] : []);
    await render();
    const installedCard = q('[data-market-template="mcp:@modelcontextprotocol/fetch"]')!;
    expect(installedCard.querySelector("[data-hub-installed]")).not.toBeNull();
    expect(installedCard.querySelector("[data-hub-install]")).toBeNull();
    flushSync(() => installedCard.querySelector<HTMLElement>("[data-hub-mcp-open-settings]")!.click());
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "togglePlugins", open: true, surface: "mcp" });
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
    appConnections(true);
    openMarketHub("apps");
    fixture.install.mockResolvedValue({ ok: true, status: "authorizing", authorizationUrl: "https://auth.example.test/start" });
    fixture.installed.mockReturnValue(false);
    await render();
    await settle();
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
    expect(q("[data-hub-tab=\"plugins\"]")).not.toBeNull();
    expect(q("[data-hub-tab=\"apps\"]")).toBeNull();
    expect(q("[data-hub-tab=\"mcp\"]")).toBeNull();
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
describe("market MCP plugins through the real installer", () => {
  it("merges apps and MCP into one Plugins tab, while legacy apps/mcp links select their own segment", async () => {
    openMarketHub("apps");
    await render();
    expect(q('[data-hub-tab="plugins"]')!.getAttribute("aria-selected")).toBe("true");
    expect(q('[data-hub-plugin-segment="apps"]')!.getAttribute("aria-selected")).toBe("true");
    expect(q('[data-market-template="apps:feishu"]')).not.toBeNull();
    expect(q('[data-market-template="mcp:@amap/amap-maps"]')).toBeNull();
    flushSync(() => q('[data-hub-plugin-segment="mcp"]')!.click());
    expect(q('[data-market-template="mcp:@amap/amap-maps"]')).not.toBeNull();
    expect(q('[data-market-template="apps:feishu"]')).toBeNull();
    flushSync(() => q('[data-hub-plugin-segment="all"]')!.click());
    expect(q('[data-market-template="apps:feishu"]')).not.toBeNull();
    expect(q('[data-market-template="mcp:@amap/amap-maps"]')).not.toBeNull();
    // The old mcp tab id is still a deep link: it opens plugins with the MCP segment selected.
    openMarketHub("mcp");
    await render();
    expect(q('[data-hub-tab="plugins"]')!.getAttribute("aria-selected")).toBe("true");
    expect(q('[data-hub-plugin-segment="mcp"]')!.getAttribute("aria-selected")).toBe("true");
    expect(q('[data-market-template="mcp:@amap/amap-maps"]')).not.toBeNull();
    expect(q('[data-market-template="apps:feishu"]')).toBeNull();
    // The local side follows the same segment.
    flushSync(() => q('[data-hub-source="local"]')!.click());
    expect(q('[data-hub-local="mcp"]')).not.toBeNull();
    expect(q('[data-hub-local="apps"]')).toBeNull();
    openMarketHub("apps");
    await render();
    expect(q('[data-hub-local="apps"]')).not.toBeNull();
    expect(q('[data-hub-local="mcp"]')).toBeNull();
  });

  it("installs a ready official entry with no inputs through the real save, test and enable API chain, then shows Installed + Open settings", async () => {
    const calls = mcpPanelApi();
    openMarketHub("mcp");
    await render();
    const card = q('[data-market-template="mcp:@modelcontextprotocol/fetch"]')!;
    expect(card.textContent).toContain("Requires uv（uvx）");
    flushSync(() => card.querySelector<HTMLElement>("[data-hub-install]")!.click());
    await settleMcp();
    expect(calls).toContainEqual({ path: "/api/mcp/runtime-check", method: "POST", body: { command: "uvx" } });
    const save = calls.find((call) => call.path === "/api/mcp/servers" && call.method === "POST")!;
    expect(save.body).toEqual({ name: "fetch", command: "uvx", args: ["mcp-server-fetch"], env: {} });
    expect(calls).toContainEqual({ path: "/api/mcp/servers/fetch/test", method: "POST" });
    expect(calls).toContainEqual({ path: "/api/mcp/servers/fetch", method: "PATCH", body: { enabled: true } });
    const sequence = calls.map((call) => call.method + " " + call.path);
    expect(sequence.indexOf("POST /api/mcp/runtime-check")).toBeLessThan(sequence.indexOf("POST /api/mcp/servers"));
    expect(sequence.indexOf("POST /api/mcp/servers")).toBeLessThan(sequence.indexOf("POST /api/mcp/servers/fetch/test"));
    expect(sequence.indexOf("POST /api/mcp/servers/fetch/test")).toBeLessThan(sequence.indexOf("PATCH /api/mcp/servers/fetch"));
    expect(q("[data-hub-notice=ok]")?.textContent).toContain("Installed and connected Fetch 网页抓取");
    const updated = q('[data-market-template="mcp:@modelcontextprotocol/fetch"]')!;
    expect(updated.querySelector("[data-hub-installed]")).not.toBeNull();
    expect(updated.querySelector("[data-hub-mcp-open-settings]")).not.toBeNull();
    expect(updated.querySelector("[data-hub-install]")).toBeNull();
    expect(JSON.parse(localStorage.getItem("mengbot.market-installed.mcp.v1")!)).toEqual({ "@modelcontextprotocol/fetch": { serverName: "fetch", installed: true } });
    flushSync(() => updated.querySelector<HTMLElement>("[data-hub-mcp-open-settings]")!.click());
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "togglePlugins", open: true, surface: "mcp" });
  });

  it("reads inputs from the official manifest: a required secret opens a masked form, blocks empty submit, then injects it only into the save body", async () => {
    const calls = mcpPanelApi();
    openMarketHub("mcp");
    await render();
    const card = q('[data-market-template="mcp:@amap/amap-maps"]')!;
    expect(card.textContent).toContain("Needs an API key or setup: 高德地图 API Key");
    flushSync(() => card.querySelector<HTMLElement>("[data-hub-install]")!.click());
    const form = q("[data-mcp-config-form]")!;
    expect(form).not.toBeNull();
    expect(calls).toHaveLength(0);
    expect(form.textContent).toContain("Needs an API key");
    expect(form.textContent).toContain("高德地图 API Key");
    expect(form.textContent).toContain("AMAP_MAPS_API_KEY");
    const input = form.querySelector<HTMLInputElement>('[data-mcp-field="AMAP_MAPS_API_KEY"]')!;
    expect(input.type).toBe("password");
    expect(input.getAttribute("data-mcp-required")).toBe("true");
    // Submitting empty shows the field-level error (with its key) and sends nothing.
    flushSync(() => form.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    await act(async () => {});
    expect(q("[data-mcp-config-error]")?.textContent).toContain("AMAP_MAPS_API_KEY");
    expect(calls).toHaveLength(0);
    const secret = "amap_panel_test_secret_123";
    flushSync(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, secret);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {});
    flushSync(() => q("[data-mcp-config-form] form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    await settleMcp();
    const save = calls.find((call) => call.path === "/api/mcp/servers" && call.method === "POST")!;
    expect(save.body).toEqual({ name: "amap-maps", command: "npx", args: ["-y", "@amap/amap-maps-mcp-server"], env: { AMAP_MAPS_API_KEY: secret } });
    expect(q("[data-mcp-config-form]")).toBeNull();
    expect(q("[data-hub-notice=ok]")?.textContent).toContain("Installed and connected 高德地图 MCP");
    for (const call of calls) {
      if (call === save) continue;
      expect(JSON.stringify(call)).not.toContain(secret);
    }
    expect(localStorage.getItem("mengbot.market-installed.mcp.v1")).not.toContain(secret);
  });

  it("shows an actionable missing-uv error and saves nothing when the runtime preflight fails", async () => {
    const calls = mcpPanelApi({ runtime: { ok: false, code: "runtime-missing", runtime: "uvx", error: "uvx missing" } });
    openMarketHub("mcp");
    await render();
    flushSync(() => q('[data-market-template="mcp:@modelcontextprotocol/fetch"] [data-hub-install]')!.click());
    await settleMcp();
    expect(q("[data-hub-notice=error]")?.textContent).toContain("uv/uvx");
    expect(q("[data-hub-notice=error]")?.textContent).toContain("Install failed");
    expect(calls.some((call) => call.path === "/api/mcp/servers" && call.method === "POST")).toBe(false);
    expect(calls.some((call) => call.path.endsWith("/test"))).toBe(false);
    expect(q('[data-market-template="mcp:@modelcontextprotocol/fetch"] [data-hub-installed]')).toBeNull();
    expect(q('[data-market-template="mcp:@modelcontextprotocol/fetch"] [data-hub-install]')).not.toBeNull();
  });

  it("reports a startup timeout without enabling, then retries the same saved server instead of creating a duplicate", async () => {
    const calls = mcpPanelApi({ test: (count) => count === 1 ? { ok: false, reason: "timeout", error: "The server did not answer in time." } : { ok: true, tools: [] } });
    openMarketHub("mcp");
    await render();
    const installButton = () => q('[data-market-template="mcp:@modelcontextprotocol/fetch"] [data-hub-install]')!;
    flushSync(() => installButton().click());
    await settleMcp();
    expect(q("[data-hub-notice=error]")?.textContent).toContain("Startup timed out");
    expect(calls.some((call) => call.method === "PATCH")).toBe(false);
    expect(q('[data-market-template="mcp:@modelcontextprotocol/fetch"] [data-hub-installed]')).toBeNull();
    expect(installButton()).not.toBeNull();
    flushSync(() => installButton().click());
    await settleMcp();
    expect(calls.filter((call) => call.path === "/api/mcp/servers" && call.method === "POST")).toHaveLength(1);
    expect(calls.filter((call) => call.path === "/api/mcp/servers/fetch" && call.method === "PUT")).toHaveLength(1);
    expect(calls.filter((call) => call.method === "PATCH")).toHaveLength(1);
    expect(q("[data-hub-notice=ok]")?.textContent).toContain("Installed and connected Fetch 网页抓取");
    expect(q('[data-market-template="mcp:@modelcontextprotocol/fetch"] [data-hub-installed]')).not.toBeNull();
  });

  it("disables the install button while a plugin is installing and ignores a second click, leaving one save/test/enable run", async () => {
    let release!: (value: unknown) => void;
    const gate = new Promise((resolve) => { release = resolve; });
    const calls = mcpPanelApi({ test: () => gate });
    openMarketHub("mcp");
    await render();
    const button = q('[data-market-template="mcp:@modelcontextprotocol/fetch"] [data-hub-install]') as HTMLButtonElement;
    flushSync(() => button.click());
    const busyButton = q('[data-market-template="mcp:@modelcontextprotocol/fetch"] [data-hub-install]') as HTMLButtonElement;
    expect(busyButton.disabled).toBe(true);
    expect(busyButton.textContent).toContain("Installing");
    flushSync(() => button.click());
    release({ ok: true, tools: [] });
    await settleMcp();
    expect(calls.filter((call) => call.path === "/api/mcp/servers" && call.method === "POST")).toHaveLength(1);
    expect(calls.filter((call) => call.path.endsWith("/test"))).toHaveLength(1);
    expect(calls.filter((call) => call.method === "PATCH")).toHaveLength(1);
    expect(q('[data-market-template="mcp:@modelcontextprotocol/fetch"] [data-hub-installed]')).not.toBeNull();
  });
});

describe("MCP shelf layout: unified categories, newest first, video pinned", () => {
  const cardIds = (root: ParentNode) => [...root.querySelectorAll("[data-market-template]")].map((node) => node.getAttribute("data-market-template"));

  it("shows video creation first, then the rest newest first by version date, with unified Chinese-taxonomy labels instead of raw categories", async () => {
    scriptedMcp(shelfItems);
    openMarketHub("mcp");
    await render();
    const shelf = q("[data-hub-mcp-shelf]")!;
    expect(shelf.getAttribute("data-phase")).toBe("ready");
    expect(shelf.getAttribute("data-mcp-active-category")).toBe("all");
    // Category pills: All first, then video creation first among the shelves, each with the live count.
    const pills = [...document.querySelectorAll("[data-hub-mcp-category]")];
    expect(pills.map((pill) => pill.getAttribute("data-hub-mcp-category")).slice(0, 2)).toEqual(["all", "video"]);
    expect(q('[data-hub-mcp-category="all"] [data-mcp-category-count]')?.textContent).toBe("8");
    expect(q('[data-hub-mcp-category="video"] [data-mcp-category-count]')?.textContent).toBe("1");
    expect(q('[data-hub-mcp-category="all"]')!.getAttribute("aria-pressed")).toBe("true");
    expect(q("[data-hub-mcp-sort]")?.textContent).toBe("Newest first by version date");
    // Default view: a pinned video shelf, then the newest MCP shelf.
    expect([...document.querySelectorAll("[data-hub-mcp-section]")].map((section) => section.getAttribute("data-hub-mcp-section"))).toEqual(["video", "latest"]);
    const video = q('[data-hub-mcp-section="video"]')!;
    expect(video.querySelectorAll("[data-market-template]")).toHaveLength(1);
    const douyin = q('[data-market-template="mcp:zephyr/douyin-mcp-server"]')!;
    expect(video.contains(douyin)).toBe(true);
    expect(douyin.textContent).toContain("抖音小助手（by 云中江树）");
    expect(douyin.textContent).toContain("zephyr");
    expect(douyin.querySelector("[data-market-version]")?.textContent).toBe("2026-11-08");
    expect(douyin.querySelector("[data-mcp-category-badge]")?.textContent).toBe("Video creation");
    expect(douyin.textContent).toContain("提取抖音无水印视频链接");
    // No raw market taxonomy leaks onto the cards (the official icon still comes from the market's icon route).
    expect(douyin.textContent).not.toContain("entertainment-and-media");
    expect(douyin.querySelector("img")?.getAttribute("src")).toBe("/api/market/icon?kind=mcp&id=zephyr%2Fdouyin-mcp-server");
    const latest = q('[data-hub-mcp-section="latest"]')!;
    // Available entries first: 2026-11-08 ties by title, then older dates; ready entries without an official manifest stay listed too.
    // The two unavailable entries follow inside the fold, still ordered newest first.
    expect(cardIds(latest)).toEqual([
      "mcp:@modelcontextprotocol/fetch", "mcp:acme/private-plugin", "mcp:tencent/10018", "mcp:tencent/11803", "mcp:tencent/10195",
      "mcp:Launini/ChatPPT-MCP", "mcp:tencent/11555",
    ]);
    for (const card of latest.querySelectorAll("[data-market-template]")) {
      for (const raw of ["browser-automation", "数据库与文件", "开发者工具", "腾讯产品MCP", "社交媒体", "other"]) expect(card.textContent).not.toContain(raw);
      expect(card.querySelector("[data-mcp-category-badge]")?.textContent).toBeTruthy();
    }
    expect(q('[data-market-template="mcp:tencent/10018"] [data-mcp-category-badge]')?.textContent).toBe("Design & creative");
    expect(q('[data-market-template="mcp:tencent/11803"] [data-mcp-category-badge]')?.textContent).toBe("Documents & office");
    expect(q('[data-market-template="mcp:tencent/10195"] [data-mcp-category-badge]')?.textContent).toBe("Developer tools");
    // The fold groups official Unavailable entries with their reason and a disabled badge, never an install button.
    const fold = latest.querySelector<HTMLDetailsElement>("details[data-hub-mcp-unavailable-group]")!;
    expect(fold).not.toBeNull();
    expect(fold.querySelector("summary")!.textContent).toContain("Unavailable (2)");
    const blocked = cardIds(fold);
    expect(blocked).toEqual(["mcp:Launini/ChatPPT-MCP", "mcp:tencent/11555"]);
    for (const id of blocked) {
      const card = q('[data-market-template="' + id + '"]')!;
      expect(card.querySelector("[data-hub-install]")).toBeNull();
      expect(card.querySelector<HTMLButtonElement>("[data-hub-mcp-unavailable]")!.disabled).toBe(true);
      expect(card.querySelector("[data-mcp-note]")!.textContent!.length).toBeGreaterThan(8);
    }
    // Every entry stays visible exactly once: the three shelves never drop a card or show it twice.
    const allCards = cardIds(q("[data-hub-mcp-shelf]")!);
    expect(allCards).toHaveLength(8);
    expect(new Set(allCards).size).toBe(8);
  });

  it("filters by the unified category pills while the video shelf stays one click away", async () => {
    scriptedMcp(shelfItems);
    openMarketHub("mcp");
    await render();
    flushSync(() => q('[data-hub-mcp-category="browser"]')!.click());
    expect(q("[data-hub-mcp-shelf]")!.getAttribute("data-mcp-active-category")).toBe("browser");
    expect([...document.querySelectorAll("[data-hub-mcp-section]")].map((section) => section.getAttribute("data-hub-mcp-section"))).toEqual(["browser"]);
    expect(cardIds(q("[data-hub-mcp-shelf]")!)).toEqual(["mcp:@modelcontextprotocol/fetch"]);
    expect(q('[data-hub-mcp-category="browser"]')!.getAttribute("aria-pressed")).toBe("true");
    flushSync(() => q('[data-hub-mcp-category="video"]')!.click());
    expect([...document.querySelectorAll("[data-hub-mcp-section]")].map((section) => section.getAttribute("data-hub-mcp-section"))).toEqual(["video"]);
    expect(cardIds(q("[data-hub-mcp-shelf]")!)).toEqual(["mcp:zephyr/douyin-mcp-server"]);
    flushSync(() => q('[data-hub-mcp-category="social"]')!.click());
    expect([...document.querySelectorAll("[data-hub-mcp-section]")].map((section) => section.getAttribute("data-hub-mcp-section"))).toEqual(["social"]);
    expect(cardIds(q("[data-hub-mcp-shelf]")!)).toEqual(["mcp:tencent/11555"]);
    expect(q('[data-hub-mcp-section="social"] [data-hub-mcp-unavailable-group]')).not.toBeNull();
    // 社交媒体 is social, never video creation.
    expect(q('[data-market-template="mcp:tencent/11555"]')!.getAttribute("data-mcp-category")).toBe("social");
    flushSync(() => q('[data-hub-mcp-category="all"]')!.click());
    expect([...document.querySelectorAll("[data-hub-mcp-section]")].map((section) => section.getAttribute("data-hub-mcp-section"))).toEqual(["video", "latest"]);
  });

  it("keeps the video shelf with an honest hint when the market has no video MCP yet, and still lists every other entry", async () => {
    scriptedMcp(shelfItems.filter((entry) => entry.id !== "zephyr/douyin-mcp-server"));
    openMarketHub("mcp");
    await render();
    const video = q('[data-hub-mcp-section="video"]')!;
    expect(video.querySelectorAll("[data-market-template]")).toHaveLength(0);
    expect(video.querySelector("[data-hub-mcp-video-hint]")?.textContent).toBe("More video MCP servers will show up here automatically once published.");
    expect(q('[data-hub-mcp-category="video"] [data-mcp-category-count]')?.textContent).toBe("0");
    expect(q('[data-hub-mcp-section="latest"]')!.querySelectorAll("[data-market-template]")).toHaveLength(7);
    // Selecting the empty video pill shows the same hint instead of an empty grid.
    flushSync(() => q('[data-hub-mcp-category="video"]')!.click());
    expect(q('[data-hub-mcp-section="video"] [data-hub-mcp-video-hint]')?.textContent).toBe("More video MCP servers will show up here automatically once published.");
    expect(q("[data-hub-mcp-shelf]")!.querySelectorAll("[data-market-template]")).toHaveLength(0);
  });

  it("automatically places a newly published video MCP in the pinned shelf from its title, tags or category", async () => {
    scriptedMcp([
      ...shelfItems.filter((entry) => entry.id !== "zephyr/douyin-mcp-server"),
      shelfEntry("future/jianying-helper", "剪映字幕与配音助手", "other", "2026-12-20", { tags: ["other"] }),
    ]);
    openMarketHub("mcp");
    await render();
    expect(q('[data-hub-mcp-category="video"] [data-mcp-category-count]')?.textContent).toBe("1");
    const video = q('[data-hub-mcp-section="video"]')!;
    expect(cardIds(video)).toEqual(["mcp:future/jianying-helper"]);
    expect(video.querySelector("[data-mcp-category-badge]")?.textContent).toBe("Video creation");
    expect(video.querySelector("[data-hub-mcp-video-hint]")).toBeNull();
    // It is not duplicated in the latest shelf, and with no official manifest it offers manual setup rather than a fake install.
    expect(q('[data-hub-mcp-section="latest"] [data-market-template="mcp:future/jianying-helper"]')).toBeNull();
    const card = q('[data-market-template="mcp:future/jianying-helper"]')!;
    expect(card.querySelector("[data-hub-install]")).toBeNull();
    expect(card.querySelector<HTMLButtonElement>("[data-hub-mcp-no-manifest]")!.disabled).toBe(true);
    expect(card.querySelector("[data-hub-mcp-manual]")).not.toBeNull();
  });

  it("filters the MCP shelf with the page search, including the unified category names", async () => {
    scriptedMcp(shelfItems);
    openMarketHub("mcp");
    await render();
    const input = q('input[aria-label="Search everything"]') as HTMLInputElement;
    const type = (value: string) => {
      flushSync(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    type("抖音");
    await settle();
    // Searching shows one flat result shelf, no category pills, and only the matching MCP entry.
    expect(q("[data-hub-mcp-categories]")).toBeNull();
    expect([...document.querySelectorAll("[data-hub-mcp-section]")].map((section) => section.getAttribute("data-hub-mcp-section"))).toEqual(["search"]);
    expect(cardIds(q("[data-hub-mcp-shelf]")!)).toEqual(["mcp:zephyr/douyin-mcp-server"]);
    expect(q("[data-hub-mcp-section-count]")?.textContent).toBe("1");
    // The unified category label is searchable even when the raw market fields never mention it (Figma is raw 开发者工具).
    type("Design & creative");
    await settle();
    expect(cardIds(q("[data-hub-mcp-shelf]")!)).toEqual(["mcp:tencent/10018"]);
    type("MySQL");
    await settle();
    expect(cardIds(q("[data-hub-mcp-shelf]")!)).toEqual(["mcp:tencent/10195"]);
    type("no-such-mcp-anywhere");
    await settle();
    expect(q("[data-hub-mcp-shelf]")).toBeNull();
  });
});

describe("the default page's workbench shelf", () => {
  it("shows real host workbenches on open, above employee templates, with no tab click or search", async () => {
    fixture.workbenchCatalog = readyCatalog([catalogEntry()]);
    await render();
    await settle();
    // Still the ordinary default page: Templates tab, market side, empty search box.
    expect(q('[data-hub-tab="templates"]')!.getAttribute("aria-selected")).toBe("true");
    expect(q('[data-hub-source="market"]')!.getAttribute("aria-pressed")).toBe("true");
    expect((q('input[aria-label="Search everything"]') as HTMLInputElement).value).toBe("");
    const shelf = q("[data-hub-workbenches]")!;
    expect(shelf).not.toBeNull();
    expect(shelf.textContent).toContain("Workbenches");
    // A workbench the host confirms as active: its real catalog copy and the existing Open action.
    const activeCard = q('[data-hub-workbench-card="official-sample-studio"]')!;
    expect(activeCard.textContent).toContain("Sample studio");
    expect(activeCard.textContent).toContain("Turn a brief into a shot list.");
    expect(activeCard.textContent).toContain("Built in");
    expect(activeCard.textContent).toContain("v1.2.3");
    expect(q('[data-hub-workbench-open="official-sample-studio"]')?.textContent).toBe("Open");
    // A market-listed official workbench this host has not activated: no fake Open button, it routes to the real shelf.
    const marketCard = q('[data-hub-workbench-market-card="official-short-video"]')!;
    expect(marketCard.textContent).toContain("Short video studio");
    expect(marketCard.textContent).toContain("Shape an idea into a shootable plan.");
    expect(marketCard.textContent).toContain("Official");
    expect(marketCard.textContent).toContain("Latest v1.0.0");
    expect(q('[data-hub-workbench-market-open="official-short-video"]')?.textContent).toBe("Open workbench market");
    expect(q('[data-hub-workbench-open="official-short-video"]')).toBeNull();
    // The default page's existing employee templates stay below it, untouched.
    const staff = q('[data-market-template="staff:ao-role-academic-anthropologist"]')!;
    expect(staff.textContent).toContain("人类学家");
    expect(shelf.compareDocumentPosition(q('[data-hub-template-kind-tab="staff"]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("opens a host-confirmed workbench directly through the existing workbench navigation", async () => {
    fixture.workbenchCatalog = readyCatalog([catalogEntry()]);
    await render();
    await settle();
    flushSync(() => q('[data-hub-workbench-open="official-sample-studio"]')!.click());
    expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith({ type: "showWorkbench", id: "official-sample-studio" });
    // Entering joins the workbench to the workspace list, exactly like entering from the workbench gallery.
    expect(isWorkspaceMember("official-sample-studio")).toBe(true);
  });

  it("shows an active signed market release as an openable catalog card", async () => {
    fixture.workbenchCatalog = readyCatalog([catalogEntry({ id: "official-podcast", name: "Podcast studio", tagline: "Outline an episode." }, "market")]);
    fixture.fetchWorkbench.mockResolvedValue({ available: true, workbenches: [] });
    await render();
    await settle();
    const card = q('[data-hub-workbench-card="official-podcast"]')!;
    expect(card.textContent).toContain("Podcast studio");
    expect(card.textContent).toContain("Official market release");
    flushSync(() => q('[data-hub-workbench-open="official-podcast"]')!.click());
    expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith({ type: "showWorkbench", id: "official-podcast" });
    expect(isWorkspaceMember("official-podcast")).toBe(true);
  });

  it("shows a workbench active on this host once: the catalog card wins over the market listing for the same id", async () => {
    fixture.workbenchCatalog = readyCatalog([catalogEntry({ id: "official-short-video", name: "Short video studio" })]);
    await render();
    await settle();
    expect(q('[data-hub-workbench-card="official-short-video"]')).not.toBeNull();
    expect(document.querySelectorAll('[data-hub-workbench-market-card]')).toHaveLength(0);
    expect(document.querySelectorAll('[data-hub-workbench-open]')).toHaveLength(1);
  });

  it("routes a market-only workbench to the existing Workbenches tab, where its real release controls live", async () => {
    await render();
    await settle();
    expect(fixture.workbenchCatalog.entries).toHaveLength(0);
    expect(q('[data-hub-workbench-market-card="official-short-video"]')).not.toBeNull();
    flushSync(() => q('[data-hub-workbench-market-open="official-short-video"]')!.click());
    await settle();
    expect(q('[data-hub-tab="workbenches"]')!.getAttribute("aria-selected")).toBe("true");
    expect(q("[data-hub-workbenches]")).toBeNull();
    expect(q("[data-workbench-market]")).not.toBeNull();
    expect(q('[data-workbench-market-item="official-short-video"]')?.textContent).toContain("Short video studio");
    expect(fixture.dispatch).not.toHaveBeenCalled();
  });

  it("opens the Workbenches tab from the shelf's All workbenches link without fabricating a workbench", async () => {
    fixture.workbenchCatalog = readyCatalog([catalogEntry()]);
    await render();
    await settle();
    flushSync(() => q("[data-hub-workbenches-all]")!.click());
    await settle();
    expect(q('[data-hub-tab="workbenches"]')!.getAttribute("aria-selected")).toBe("true");
    expect(q("[data-workbench-market]")).not.toBeNull();
    expect(q("[data-workbench-market-item='official-short-video']")).not.toBeNull();
    expect(fixture.dispatch).not.toHaveBeenCalled();
  });

  it("stays in a real loading state, with no placeholder workbench, while both host reads are pending", async () => {
    fixture.workbenchCatalog = { status: "loading", entries: [], error: null, refreshing: false };
    fixture.fetchWorkbench.mockReturnValue(new Promise(() => {}));
    await render();
    expect(q("[data-hub-workbenches-loading]")?.textContent).toContain("Loading workbenches from the host");
    expect(document.querySelectorAll("[data-hub-workbench-card]")).toHaveLength(0);
    expect(document.querySelectorAll("[data-hub-workbench-market-card]")).toHaveLength(0);
    expect(document.querySelectorAll("[data-hub-workbench-open]")).toHaveLength(0);
    expect(document.querySelectorAll("[data-hub-workbench-market-open]")).toHaveLength(0);
    expect(q("[data-hub-workbenches-empty]")).toBeNull();
    expect(q("[data-hub-workbenches-error]")).toBeNull();
  });

  it("reports an empty host catalog and an empty market as empty, with no cards and a working route to the tab", async () => {
    fixture.fetchWorkbench.mockResolvedValue({ available: true, workbenches: [] });
    await render();
    await settle();
    expect(q("[data-hub-workbenches-empty]")?.textContent).toBe("The host reports no available workbench right now.");
    expect(document.querySelectorAll("[data-hub-workbench-card]")).toHaveLength(0);
    expect(document.querySelectorAll("[data-hub-workbench-market-card]")).toHaveLength(0);
    expect(document.querySelectorAll("[data-hub-workbench-open]")).toHaveLength(0);
    // The tab link is navigation, not a fake workbench: it still reaches the real shelf's own empty state.
    flushSync(() => q("[data-hub-workbenches-all]")!.click());
    await settle();
    expect(q('[data-hub-tab="workbenches"]')!.getAttribute("aria-selected")).toBe("true");
    expect(q("[data-workbench-market-empty]")).not.toBeNull();
  });

  it("says the host catalog failed instead of showing it as empty, and retries the catalog", async () => {
    fixture.workbenchCatalog = { status: "error", entries: [], error: "host unreachable", refreshing: false };
    fixture.fetchWorkbench.mockResolvedValue({ available: true, workbenches: [] });
    await render();
    await settle();
    expect(q('[data-hub-workbenches-error="catalog"]')?.textContent).toContain("Couldn't load the workbench list from the host");
    expect(q("[data-hub-workbenches-empty]")).toBeNull();
    expect(document.querySelectorAll("[data-hub-workbench-card]")).toHaveLength(0);
    expect(document.querySelectorAll("[data-hub-workbench-open]")).toHaveLength(0);
    flushSync(() => q('[data-hub-workbenches-retry="catalog"]')!.click());
    expect(fixture.loadWorkbenchCatalog).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("marks workbenches retained from a failed catalog refresh as Outdated and does not let them open", async () => {
    fixture.workbenchCatalog = { status: "error", entries: [catalogEntry()], error: "host unreachable", refreshing: false };
    fixture.fetchWorkbench.mockResolvedValue({ available: true, workbenches: [] });
    await render();
    await settle();
    expect(q('[data-hub-workbenches-error="catalog"]')?.textContent).toContain("Couldn't refresh the workbench list");
    const card = q('[data-hub-workbench-card="official-sample-studio"]')!;
    expect(card.getAttribute("data-hub-workbench-stale")).toBe("true");
    expect(card.textContent).toContain("Outdated");
    const open = q('[data-hub-workbench-open="official-sample-studio"]') as HTMLButtonElement;
    expect(open.disabled).toBe(true);
    flushSync(() => open.click());
    expect(fixture.dispatch).not.toHaveBeenCalled();
  });

  it("keeps the market shelf's own unavailable and failed answers distinct from an empty list", async () => {
    fixture.fetchWorkbench.mockResolvedValueOnce({ available: false, workbenches: [] });
    await render();
    await settle();
    expect(q("[data-hub-workbenches-unavailable]")?.textContent).toContain("workbench market isn't configured or can't be reached");
    expect(q("[data-hub-workbenches-empty]")).toBeNull();
    expect(document.querySelectorAll("[data-hub-workbench-card]")).toHaveLength(0);
    expect(document.querySelectorAll("[data-hub-workbench-market-card]")).toHaveLength(0);
    // Retrying re-reads the host through the same shared market client.
    fixture.fetchWorkbench.mockResolvedValueOnce({ available: true, workbenches: [workbenchMarketItem] });
    flushSync(() => q('[data-hub-workbenches-retry="market"]')!.click());
    await settle();
    expect(fixture.fetchWorkbench).toHaveBeenCalledTimes(2);
    expect(q('[data-hub-workbench-market-card="official-short-video"]')).not.toBeNull();
    expect(q("[data-hub-workbenches-unavailable]")).toBeNull();
  });

  it("reports a failed market read as an error, never as an empty shelf", async () => {
    fixture.fetchWorkbench.mockRejectedValue(new Error("host refused"));
    await render();
    await settle();
    expect(q('[data-hub-workbenches-error="market"]')).not.toBeNull();
    expect(q("[data-hub-workbenches-empty]")).toBeNull();
    expect(document.querySelectorAll("[data-hub-workbench-market-card]")).toHaveLength(0);
  });

  it("hides the shelf while a global search is typed, so search results stay the community libraries as before", async () => {
    fixture.workbenchCatalog = readyCatalog([catalogEntry()]);
    await render();
    await settle();
    expect(q("[data-hub-workbenches]")).not.toBeNull();
    const input = q('input[aria-label="Search everything"]') as HTMLInputElement;
    flushSync(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "飞书");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await settle();
    expect(q("[data-hub-workbenches]")).toBeNull();
    expect(q("[data-hub-global-search]")).not.toBeNull();
    expect(q('[data-market-template="apps:feishu"]')).not.toBeNull();
    // Clearing the query brings the shelf back on the default page.
    flushSync(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await settle();
    expect(q("[data-hub-workbenches]")).not.toBeNull();
    expect(document.querySelectorAll("[data-hub-workbench-card]")).toHaveLength(1);
  });
});