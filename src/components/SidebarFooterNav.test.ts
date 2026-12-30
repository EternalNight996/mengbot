import { Children, createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SidebarDensity, SidebarToolsLayout } from "@/lib/sidebar-preferences";
import type { WorkbenchCatalogEntry, WorkbenchCatalogSnapshot } from "@/lib/workbench-catalog";
import type { WorkbenchPrefsSnapshot } from "@/lib/workbench-api";

const fixture = vi.hoisted(() => ({
  advanced: false,
  dispatch: vi.fn(),
  state: {} as Record<string, unknown>,
  toolsLayout: "rows" as SidebarToolsLayout,
  panels: [] as { id: string; name: string; url: string }[],
  members: [] as string[],
  catalog: { status: "ready", entries: [], error: null, refreshing: false } as WorkbenchCatalogSnapshot,
  prefs: { status: "ready", enabled: {}, pending: {}, error: null } as WorkbenchPrefsSnapshot,
  filesReady: false,
  openHub: vi.fn(),
}));
vi.mock("@/lib/market-hub", () => ({
  openMarketHub: fixture.openHub,
  closeMarketHub: () => {},
  selectMarketHubTab: () => {},
  useMarketHub: () => ({ open: false, tab: "skills" }),
}));
vi.mock("@/lib/interface-mode", () => ({ useAdvancedMode: () => fixture.advanced, setAdvancedMode: () => {} }));
vi.mock("@/state/store", () => ({ useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch }) }));
vi.mock("@/lib/sidebar-preferences", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/sidebar-preferences")>(),
  useSidebarToolsLayout: () => fixture.toolsLayout,
}));
vi.mock("@/lib/web-panel-preferences", () => ({ useWebPanels: () => fixture.panels }));
vi.mock("@/lib/workspace-preferences", () => ({ useWorkspaceMembers: () => fixture.members }));
vi.mock("@/lib/workbench-catalog", () => ({ useWorkbenchCatalog: () => fixture.catalog }));
vi.mock("@/lib/workbench-api", () => ({ useWorkbenchPrefs: () => fixture.prefs }));
vi.mock("@/lib/cloud-files", () => ({ useCloudFilesReady: () => fixture.filesReady }));
vi.mock("./UpdateIndicator", () => ({ UpdateIndicator: () => null }));
import { SidebarBottomButtons, SidebarFooterNav, SidebarMarketButton } from "./SidebarFooterNav";

type Props = { children?: ReactNode; [key: string]: unknown };
function nodes(value: ReactNode): ReactElement<Props>[] {
  return Children.toArray(value).flatMap((child) => {
    if (!isValidElement(child)) return [];
    const node = child as ReactElement<Props>;
    return [node, ...nodes(node.props.children)];
  });
}
function render(density: SidebarDensity, { toolsLayout = "rows", ...extra }: { collapsed?: boolean; onToggleCollapsed?: () => void; toolsLayout?: SidebarToolsLayout } = {}) {
  fixture.toolsLayout = toolsLayout;
  let tree!: ReturnType<typeof SidebarFooterNav>;
  function Capture() { tree = SidebarFooterNav({ density, onToggleCollapsed: () => {}, ...extra }); return tree; }
  const html = renderToStaticMarkup(createElement(Capture));
  return { html, nodes: nodes(tree) };
}
const navIds = (html: string) => [...html.matchAll(/data-sidebar-nav="([^"]+)"/g)].map((match) => match[1]);
const clickRow = (tree: ReactElement<Props>[], navId: string) => {
  // SidebarFooterNav renders its internal NavRow elements; the derived row carries the stable nav id and the handler.
  const node = tree.find((candidate) => (candidate.props.row as { navId?: string } | undefined)?.navId === navId && typeof candidate.props.onClick === "function");
  (node!.props.onClick as () => void)();
};

const marketEntry: WorkbenchCatalogEntry = {
  origin: "market",
  active: true,
  manifest: {
    format: "mengbot.workbench", formatVersion: 1, id: "official-podcast", name: "Podcast studio", tagline: "Plan episodes.", icon: "mic", version: "1.0.0",
    host: ">=0.1.36 <1.0.0", source: { kind: "official" }, permissions: [], capabilities: [], tools: [],
    home: {
      hero: { title: "Podcast", subtitle: "Plan episodes" },
      quickGroups: [{ id: "plan", title: "Plan on paper", tasks: [{ id: "outline", title: "Outline an episode", description: "Draft the outline.", prompt: "Outline it" }, { id: "script", title: "Write the script", description: "Write it.", prompt: "Write it" }] }],
      experts: [],
    },
  },
} as unknown as WorkbenchCatalogEntry;

const SHORT_VIDEO_OLD_IDS = ["ai-voice", "web-panel-mall", "canvas-workflow", "team-map", "files", "cloud-console", "market", "workbenches", "web-panel-panel-1", "automations", "mengbot", "workspace-hub"];

beforeEach(() => {
  fixture.advanced = false;
  fixture.dispatch.mockReset();
  fixture.state = { activeView: "chat", activeWorkspaceId: "mengbot", workbenchFocus: { view: "gallery" }, routines: [{ id: "daily", name: "Daily", botId: "scout", enabled: true }], webhooks: [], bots: [{ id: "scout" }], routineRuns: [], pluginsOpen: false };
  fixture.toolsLayout = "rows";
  fixture.panels = [];
  fixture.members = [];
  fixture.catalog = { status: "ready", entries: [], error: null, refreshing: false };
  fixture.prefs = { status: "ready", enabled: {}, pending: {}, error: null };
  fixture.filesReady = false;
  fixture.openHub.mockReset();
  vi.stubGlobal("window", {});
});
afterEach(() => vi.unstubAllGlobals());

describe("the workspace tools column: default MengBot workspace", () => {
  it("renders an empty tools nav for the default workspace — no MengBot, Automations or Workspace rows — even when the catalog lists an enabled built-in workbench", () => {
    fixture.catalog = { status: "ready", entries: [marketEntry], error: null, refreshing: false };
    fixture.prefs = { status: "ready", enabled: { "official-podcast": true }, pending: {}, error: null };
    for (const advanced of [false, true]) {
      fixture.advanced = advanced;
      const { html } = render("comfortable");
      expect(navIds(html)).toEqual([]);
      expect(html).toContain('<div data-tour="tools">');
      expect(html).toContain('<nav aria-label="Tools" data-tools-layout="rows"');
      expect(html).not.toContain(">MengBot</span>");
      expect(html).not.toContain(">Automations</span>");
      expect(html).not.toContain(">Workbench hub</span>");
      expect(html).not.toContain("Podcast studio");
      for (const old of SHORT_VIDEO_OLD_IDS) expect(html).not.toContain(`data-sidebar-nav="${old}"`);
    }
  });

  it("keeps only the tour's tools-container anchor: the old nav-automations row anchor is gone", () => {
    const { html } = render("comfortable");
    expect(html).toContain('data-tour="tools"');
    expect(html).not.toContain('data-tour="nav-automations"');
    expect(html).not.toContain('data-sidebar-nav="automations"');
  });

  it("shows Automations only as the joined built-in tool's own row, selected through selectWorkspace and never from the default workspace", () => {
    // Merely viewing the routines page in the default workspace draws no bottom row.
    fixture.state = { ...fixture.state, activeView: "routines" };
    expect(navIds(render("comfortable").html)).toEqual([]);
    // Choosing the built-in Automations tool joins tool:automations and shows its single active row.
    fixture.members = ["tool:automations"];
    fixture.state = { ...fixture.state, activeWorkspaceId: "tool:automations", activeView: "routines" };
    const { html, nodes: tree } = render("comfortable");
    expect(navIds(html)).toEqual(["tool:automations"]);
    expect(html).toContain(">Automations</span>");
    expect(html).toMatch(/data-sidebar-nav="tool:automations"[^>]*aria-current="page"/);
    expect(html).not.toContain('data-sidebar-nav="mengbot"');
    clickRow(tree, "tool:automations");
    expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "selectWorkspace", id: "tool:automations" });
  });

  it("has no Workspace hub row on the hub gallery or on a workbench home — the hub is reached from the top switcher", () => {
    for (const workbenchFocus of [{ view: "gallery" }, { view: "home", workbenchId: "official-podcast" }] as const) {
      fixture.state = { ...fixture.state, activeView: "workbench", workbenchFocus };
      const html = render("comfortable").html;
      expect(navIds(html)).toEqual([]);
      expect(html).not.toContain('data-sidebar-nav="workspace-hub"');
    }
  });

  it("has no MengBot row to return to: a tool context shows only its own row and the default workspace shows none", () => {
    fixture.members = ["tool:market"];
    fixture.state = { ...fixture.state, activeWorkspaceId: "tool:market", activeView: "chat" };
    const inTool = render("comfortable").html;
    expect(navIds(inTool)).toEqual(["tool:market"]);
    expect(inTool).not.toContain('data-sidebar-nav="mengbot"');
    fixture.state = { ...fixture.state, activeWorkspaceId: "mengbot", activeView: "chat" };
    const home = render("comfortable").html;
    expect(navIds(home)).toEqual([]);
    expect(home).not.toContain('data-sidebar-nav="mengbot"');
    expect(fixture.dispatch).not.toHaveBeenCalled();
  });

  it("renders the same empty nav in Simple mode with legacy folded props — no Tools header swallows anything", () => {
    fixture.advanced = false;
    const open = render("comfortable").html;
    const folded = render("comfortable", { collapsed: true }).html;
    expect(navIds(folded)).toEqual([]);
    expect(folded).toBe(open);
    expect(folded).toContain('data-tour="tools"');
    expect(folded).not.toContain(">Tools<");
    expect(folded).not.toContain("aria-expanded");
  });

  it("carries the dot for an unseen failed run on the joined Automations tool row, and clears it once seen", () => {
    fixture.advanced = true;
    fixture.members = ["tool:automations"];
    fixture.state = { ...fixture.state, activeWorkspaceId: "tool:automations", activeView: "routines", routineRuns: [{ id: "r", routineId: "daily", status: "failed", scheduledFor: 1 }] };
    const html = render("comfortable").html;
    expect(html).toContain('data-sidebar-nav="tool:automations"');
    expect(html.indexOf('data-testid="routines-attention"')).toBeGreaterThan(html.indexOf('data-sidebar-nav="tool:automations"'));
    fixture.state = { ...fixture.state, routineRuns: [{ id: "r", routineId: "daily", status: "failed", scheduledFor: 1, seenAt: 1 }] };
    expect(render("comfortable").html).not.toContain('data-testid="routines-attention"');
  });

  it("leaves the dot off for a failed run whose automation or bot is gone, and keeps it for a webhook that still needs you", () => {
    fixture.advanced = true;
    fixture.members = ["tool:automations"];
    fixture.state = { ...fixture.state, activeWorkspaceId: "tool:automations", activeView: "routines", routineRuns: [{ id: "r", routineId: "deleted-hook", webhookId: "deleted-hook", status: "failed", scheduledFor: 1 }] };
    expect(render("comfortable").html).not.toContain('data-testid="routines-attention"');
    fixture.state = { ...fixture.state, webhooks: [{ id: "deleted-hook", name: "Orders", botId: "scout", enabled: true }] };
    expect(render("comfortable").html).toContain('data-testid="routines-attention"');
    fixture.state = { ...fixture.state, bots: [], botsLoaded: true, hydrated: true, groups: [], deletingBots: {} };
    // With no bot left to open the automation for, the dot is not raised.
    expect(render("comfortable").html).not.toContain('data-testid="routines-attention"');
  });
});

describe("the tools column for a selected joined workspace", () => {
  it("shows only the selected built-in tool's own active row, never the old toolbar or the default entries", () => {
    fixture.members = ["tool:team-map", "tool:market"];
    fixture.state = { ...fixture.state, activeWorkspaceId: "tool:team-map", activeView: "team-map" };
    const { html, nodes: tree } = render("comfortable");
    expect(navIds(html)).toEqual(["tool:team-map"]);
    expect(html).toContain(">Command center</span>");
    expect(html).toMatch(/data-sidebar-nav="tool:team-map"[^>]*aria-current="page"/);
    expect(html).not.toContain('data-sidebar-nav="mengbot"');
    clickRow(tree, "tool:team-map");
    expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "selectWorkspace", id: "tool:team-map" });
  });

  it("never shows an AI voice tool row: the former tool key falls back to the empty default nav, even as a lingering member or stale selection", () => {
    fixture.members = ["tool:ai-voice", "tool:market"];
    fixture.state = { ...fixture.state, activeWorkspaceId: "tool:ai-voice", activeView: "ai-voice" };
    for (const density of ["comfortable", "icons"] as const) {
      const { html } = render(density);
      expect(navIds(html), density).toEqual([]);
      expect(html, density).not.toContain("tool:ai-voice");
      expect(html, density).not.toContain("AI voice");
    }
  });

  it("opens the marketplace overlay again from its own active tool row", () => {
    fixture.members = ["tool:market"];
    fixture.state = { ...fixture.state, activeWorkspaceId: "tool:market", activeView: "chat" };
    const { html, nodes: tree } = render("comfortable");
    expect(navIds(html)).toEqual(["tool:market"]);
    expect(html).toContain(">Marketplace</span>");
    clickRow(tree, "tool:market");
    expect(fixture.dispatch).toHaveBeenNthCalledWith(1, { type: "selectWorkspace", id: "tool:market" });
    expect(fixture.openHub).toHaveBeenCalledExactlyOnceWith("templates");
  });

  it("shows a pinned custom web page as its own active tool row", () => {
    fixture.panels = [{ id: "panel-1", name: "Fleet board", url: "http://127.0.0.1:7841/" }];
    fixture.members = ["web:panel-1"];
    fixture.state = { ...fixture.state, activeWorkspaceId: "web:panel-1", activeView: "web-panel", webPanelId: "panel-1" };
    const { html, nodes: tree } = render("comfortable");
    expect(navIds(html)).toEqual(["web:panel-1"]);
    expect(html).toContain(">Fleet board</span>");
    expect(html).toMatch(/data-sidebar-nav="web:panel-1"[^>]*aria-current="page"/);
    clickRow(tree, "web:panel-1");
    expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "selectWorkspace", id: "web:panel-1" });
  });

  it("derives a real workbench's tools from its manifest: home plus one clickable row per task", () => {
    fixture.members = ["official-podcast"];
    fixture.catalog = { status: "ready", entries: [marketEntry], error: null, refreshing: false };
    fixture.state = { ...fixture.state, activeWorkspaceId: "workbench:official-podcast", activeView: "workbench", workbenchFocus: { view: "home", workbenchId: "official-podcast" } };
    const { html, nodes: tree } = render("comfortable");
    expect(navIds(html)).toEqual(["workbench-home", "workbench-task-outline", "workbench-task-script"]);
    expect(html).toContain(">Workbench home</span>");
    expect(html).toContain(">Outline an episode</span>");
    expect(html).toContain(">Write the script</span>");
    expect(html).toMatch(/data-sidebar-nav="workbench-home"[^>]*aria-current="page"/);
    for (const old of SHORT_VIDEO_OLD_IDS) expect(html).not.toContain(`data-sidebar-nav="${old}"`);
    clickRow(tree, "workbench-home");
    expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "showWorkbench", id: "official-podcast" });
    clickRow(tree, "workbench-task-script");
    expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "openWorkspaceTask", workbenchId: "official-podcast", taskId: "script" });
  });

  it("marks the focused task row current when the home was opened from that task", () => {
    fixture.members = ["official-podcast"];
    fixture.catalog = { status: "ready", entries: [marketEntry], error: null, refreshing: false };
    fixture.state = { ...fixture.state, activeWorkspaceId: "workbench:official-podcast", activeView: "workbench", workbenchFocus: { view: "home", workbenchId: "official-podcast", taskId: "outline" } };
    const { html } = render("comfortable");
    expect(html).toMatch(/data-sidebar-nav="workbench-task-outline"[^>]*aria-current="page"/);
    expect(html).not.toMatch(/data-sidebar-nav="workbench-home"[^>]*aria-current="page"/);
  });

  it("never shows a disabled workbench's tools: its workspace falls back to the empty default nav", () => {
    fixture.members = ["official-podcast"];
    fixture.catalog = { status: "ready", entries: [marketEntry], error: null, refreshing: false };
    fixture.prefs = { status: "ready", enabled: { "official-podcast": false }, pending: {}, error: null };
    fixture.state = { ...fixture.state, activeWorkspaceId: "workbench:official-podcast", activeView: "workbench", workbenchFocus: { view: "home", workbenchId: "official-podcast" } };
    expect(navIds(render("comfortable").html)).toEqual([]);
  });

  it("shows only currently available built-in tools; Files waits for My Cloud files to be ready", () => {
    fixture.members = ["tool:files", "tool:mall"];
    fixture.filesReady = false;
    fixture.state = { ...fixture.state, activeWorkspaceId: "tool:mall", activeView: "web-panel", webPanelId: "mall" };
    expect(navIds(render("comfortable").html)).toEqual(["tool:mall"]);
    fixture.filesReady = true;
    fixture.state = { ...fixture.state, activeWorkspaceId: "tool:files", activeView: "files" };
    const { html } = render("comfortable");
    expect(navIds(html)).toEqual(["tool:files"]);
    expect(html).toContain(">Files</span>");
  });
});

describe("avatars-only density", () => {
  it.each([false, true])("draws an empty icon-only tools nav for the default workspace, with no old row buttons (advanced: %s)", (advanced) => {
    fixture.advanced = advanced;
    const { html } = render("icons");
    expect(navIds(html)).toEqual([]);
    expect(html).toContain('<nav data-tour="tools" aria-label="Tools" class="flex flex-col items-center gap-1"></nav>');
    for (const label of ["MengBot", "Automations", "Workbench hub"]) {
      expect(html).not.toContain(`aria-label="${label}"`);
      expect(html).not.toContain(`title="${label}"`);
      expect(html).not.toContain(`>${label}</span>`);
    }
  });

  it("keeps no Tools column on Simple mode's rail: the market has its own bottom entry and the compact switcher is on top", () => {
    const html = renderToStaticMarkup(createElement(() => SidebarFooterNav({ density: "icons", rail: true })));
    expect(html).toBe("");
  });
});

function renderBottom() {
  let tree!: ReturnType<typeof SidebarBottomButtons>;
  function Capture() { tree = SidebarBottomButtons(); return tree; }
  const html = renderToStaticMarkup(createElement(Capture));
  return { html, nodes: nodes(tree) };
}
describe("the bottom bar beside the profile", () => {
  it.each([false, true])("carries the marketplace alone, never old tool rows (advanced: %s)", (advanced) => {
    fixture.advanced = advanced;
    const { html } = renderBottom();
    expect(html).not.toContain('data-sidebar-nav="automations"');
    expect(html).not.toContain('data-sidebar-nav="team-map"');
    expect(html).not.toContain('data-sidebar-nav="apps"');
    expect(html).not.toContain('aria-label="Marketplace"');
  });
});

describe("the marketplace beside the profile", () => {
  it.each([false, true])("is one icon button that opens the app market and carries the tour's Apps anchor (advanced: %s)", (advanced) => {
    fixture.advanced = advanced;
    let tree!: ReturnType<typeof SidebarMarketButton>;
    function Capture() { tree = SidebarMarketButton(); return tree; }
    const html = renderToStaticMarkup(createElement(Capture));
    expect(html).toMatch(/data-tour="nav-apps" data-sidebar-nav="apps"/);
    expect(html).toContain('aria-label="Marketplace"');
    (tree.props.onClick as () => void)();
    expect(fixture.openHub).toHaveBeenCalledTimes(1);
    expect(fixture.dispatch).not.toHaveBeenCalled();
  });
});

describe("tools layout", () => {
  it("rows layout keeps the tools anchor and an empty rows nav for the default workspace", () => {
    fixture.advanced = true;
    const unset = render("comfortable").html;
    expect(render("comfortable", { toolsLayout: "rows" }).html).toBe(unset);
    expect(unset).toContain('<div data-tour="tools">');
    expect(unset).toContain('data-tools-layout="rows"');
    expect(unset).not.toContain("flex-row");
    expect(navIds(unset)).toEqual([]);
    for (const label of ["Automations", "Workbench hub"]) {
      expect(unset).not.toContain(`>${label}</span>`);
      expect(unset).not.toContain(`title="${label}"`);
      expect(unset).not.toContain(`aria-label="${label}"`);
    }
  });
});