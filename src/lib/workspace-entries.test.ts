import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createOfficialWorkbenchPackages, type WorkbenchPackage } from "../../shared/workbench/index.ts";
import { setLocale } from "./i18n";
import { workbenchForDisplay } from "./workbench-host";
import type { WorkbenchPrefsSnapshot } from "./workbench-api";
import type { WorkbenchCatalogEntry, WorkbenchCatalogSnapshot } from "./workbench-catalog";
import type { Action } from "@/state/store";
import {
  BUILTIN_TOOLS,
  WORKSPACE_BASE_ENTRIES,
  WORKSPACE_DEFAULT_ID,
  builtinToolById,
  builtinToolsFor,
  isWorkbenchMemberKey,
  openWorkspace,
  parseWorkspaceActiveId,
  resolveWorkspace,
  runWorkspaceRow,
  workspaceActiveIdForWebPanel,
  workspaceActiveIdForWorkbench,
  workspaceAvailability,
  workspaceHubToolEntries,
  workspaceMembershipKeyForAction,
  workspaceOptions,
  workspaceOverlayForActiveId,
  workspaceRows,
  workspaceSelectTarget,
  type WorkspaceOptionsInput,
} from "./workspace-entries";

const OFFICIAL = createOfficialWorkbenchPackages((key) => key)[0] as WorkbenchPackage;
const officialEntry: WorkbenchCatalogEntry = { origin: "builtin", active: true, manifest: OFFICIAL };

const PODCAST: WorkbenchPackage = {
  format: "mengbot.workbench", formatVersion: 1, id: "official-podcast", name: "Podcast studio", tagline: "Outline an episode from a rough idea.", icon: "mic", version: "1.2.0",
  host: ">=0.1.36 <1.0.0", source: { kind: "official" }, permissions: [], capabilities: [], tools: [],
  home: {
    hero: { title: "From idea to a shootable plan", subtitle: "Plan first." },
    quickGroups: [
      { id: "plan", title: "Plan on paper", tasks: [{ id: "episode-outline", title: "Outline an episode", description: "Draft it.", prompt: "Outline" }, { id: "script", title: "Write the script", description: "Write it.", prompt: "Write" }] },
      { id: "produce", title: "Produce", tasks: [{ id: "record", title: "Record the episode", description: "Record it.", prompt: "Record" }] },
    ],
    experts: [],
  },
} as WorkbenchPackage;
const podcastEntry: WorkbenchCatalogEntry = { origin: "market", active: true, manifest: PODCAST };

const READY: WorkbenchCatalogSnapshot = { status: "ready", entries: [officialEntry, podcastEntry], error: null, refreshing: false };
const PREFS: WorkbenchPrefsSnapshot = { status: "ready", enabled: {}, pending: {}, error: null };
const AVAILABLE = { cloudConsole: true, filesReady: true };
const WEB_PANELS = [
  { id: "panel-1", name: "Fleet board", url: "http://127.0.0.1:7841/" },
  { id: "panel-2", name: "CI dashboard", url: "https://ci.example.test/" },
];

function input(patch: Partial<WorkspaceOptionsInput> = {}): WorkspaceOptionsInput {
  return { members: [], catalog: READY, prefs: PREFS, webPanels: WEB_PANELS, availability: AVAILABLE, ...patch };
}
function rowsInput(patch: Partial<Parameters<typeof workspaceRows>[0]> = {}) {
  return { ...input(), activeWorkspaceId: WORKSPACE_DEFAULT_ID, activeView: "chat" as const, workbenchFocus: { view: "gallery" } as const, ...patch };
}

beforeEach(() => setLocale("en"));
afterEach(() => setLocale("en"));

describe("the default MengBot workspace", () => {
  it("keeps the legacy base-entry metadata (MengBot, 自动化, 工作空间) without rendering it as rows", () => {
    expect(WORKSPACE_DEFAULT_ID).toBe("mengbot");
    expect(WORKSPACE_BASE_ENTRIES.map((entry) => entry.id)).toEqual(["mengbot", "automations", "workspace-hub"]);
    setLocale("zh");
    expect(WORKSPACE_BASE_ENTRIES.map((entry) => entry.labelKey)).toEqual(["workspace.base.mengbot", "sidebar.nav.automations", "workspace.hub.title"]);
  });

  it("lists only MengBot工作区 when nothing was joined, even with a ready catalog full of enabled workbenches", () => {
    expect(workspaceOptions(input({ prefs: { ...PREFS, enabled: { [OFFICIAL.id]: true, "official-podcast": true } } }))).toEqual([]);
    const resolved = resolveWorkspace({ ...input(), activeWorkspaceId: "mengbot" });
    expect(resolved).toMatchObject({ kind: "default", name: "MengBot Home", pending: false, fallback: false, option: null });
    expect(resolved.icon).toBe("mengbot-workspace");
  });

  it("renders no workspace rows for the default workspace, even when built-ins, pinned pages or legacy base member keys exist", () => {
    expect(workspaceRows(rowsInput())).toEqual([]);
    // Joined built-ins never leak into the default workspace's rows.
    expect(workspaceRows(rowsInput({ members: ["tool:team-map", "tool:market", "official-short-video", "web:panel-1"] }))).toEqual([]);
    // Old bare base keys are not workspace members and never bring the removed rows back.
    expect(workspaceRows(rowsInput({ members: ["mengbot", "automations", "workspace-hub"] }))).toEqual([]);
    expect(workspaceOptions(input({ members: ["mengbot", "automations", "workspace-hub"] }))).toEqual([]);
  });

  it("adds no rows while Automations, the hub gallery or a workbench home is active without a joined tool workspace", () => {
    // Automations is a built-in hub tool now: the routines page alone does not create a bottom row.
    expect(workspaceRows(rowsInput({ activeView: "routines" }))).toEqual([]);
    // The hub gallery is reached from the switcher, never from a bottom row.
    expect(workspaceRows(rowsInput({ activeView: "workbench", workbenchFocus: { view: "gallery" } }))).toEqual([]);
    expect(workspaceRows(rowsInput({ activeView: "workbench", workbenchFocus: { view: "home", workbenchId: OFFICIAL.id } }))).toEqual([]);
  });
});

describe("joined workspaces listed under the default one", () => {
  it("shows joined entries in membership order, real workbenches first joined or interleaved exactly as added", () => {
    const options = workspaceOptions(input({ members: ["tool:team-map", OFFICIAL.id, "web:panel-1", "official-podcast"] }));
    expect(options.map((option) => [option.kind, option.activeId, option.memberKey, option.name])).toEqual([
      ["tool", "tool:team-map", "tool:team-map", "Command center"],
      ["workbench", "workbench:official-short-video", "official-short-video", "Short video studio"],
      ["web", "web:panel-1", "web:panel-1", "Fleet board"],
      ["workbench", "workbench:official-podcast", "official-podcast", "Podcast studio"],
    ]);
    expect(options[1]).toMatchObject({ icon: "clapperboard", tone: "amber", hint: "Built-in workbench · Joined", workbenchId: OFFICIAL.id });
    expect(options[2]).toMatchObject({ icon: "globe", hint: "Pinned page · Joined", panelId: "panel-1" });
    expect(options[0]).toMatchObject({ icon: "users-round", tone: "violet", hint: "Built-in tool · Joined", toolId: "team-map" });
  });

  it("localizes the bundled workbench through i18n only for the matching builtin; market copy stays as signed data", () => {
    setLocale("zh");
    const [builtin] = workspaceOptions(input({ members: [OFFICIAL.id] }));
    expect(builtin!.name).toBe("短视频创作");
    expect(builtin!.hint).toBe("内置工作台 · 已加入");
    const market = workspaceOptions(input({ members: ["official-podcast"] }))[0]!;
    expect(market.name).toBe("Podcast studio");
    expect(market.hint).toBe("市场工作台 · 已加入");
    expect(market.description).toBe("Outline an episode from a rough idea.");
    // A market release replacing the bundled id keeps its own copy too.
    const marketReplacement = { origin: "market" as const, active: true as const, manifest: { ...OFFICIAL, name: "Market short video", version: "2.0.0" } };
    const [replaced] = workspaceOptions(input({ members: [OFFICIAL.id], catalog: { ...READY, entries: [marketReplacement] } }));
    expect(replaced!.name).toBe("Market short video");
  });

  it("hides unknown, removed, disabled and unsettled real workbenches without throwing, while built-in tools stay", () => {
    const members = ["official-gone", OFFICIAL.id, "tool:team-map", "web:panel-1"];
    expect(workspaceOptions(input({ members })).map((option) => option.activeId)).toEqual(["workbench:official-short-video", "tool:team-map", "web:panel-1"]);
    expect(workspaceOptions(input({ members, prefs: { ...PREFS, enabled: { [OFFICIAL.id]: false } } })).map((option) => option.activeId)).toEqual(["tool:team-map", "web:panel-1"]);
    for (const catalog of [{ ...READY, status: "loading" as const }, { ...READY, status: "idle" as const }, { ...READY, status: "error" as const }, { ...READY, refreshing: true }]) {
      expect(workspaceOptions(input({ members, catalog })).map((option) => option.activeId), catalog.status + String(catalog.refreshing)).toEqual(["tool:team-map", "web:panel-1"]);
    }
    for (const prefs of [{ ...PREFS, status: "idle" as const }, { ...PREFS, status: "loading" as const }, { ...PREFS, status: "error" as const }]) {
      expect(workspaceOptions(input({ members, prefs })).map((option) => option.activeId), prefs.status).toEqual(["tool:team-map", "web:panel-1"]);
    }
    // Removed entries: old preferences naming Doubao Work (web) or canvas workflows never become workspace options.
    expect(workspaceOptions(input({ members: ["tool:doubao-work"] }))).toEqual([]);
    expect(workspaceOptions(input({ members: ["tool:canvas-workflow"] }))).toEqual([]);
    // The former AI voice tool key survives in old preferences but is no longer a workspace option.
    expect(workspaceOptions(input({ members: ["tool:ai-voice"] }))).toEqual([]);
    // A removed pinned page disappears; invalid-looking non-member keys never become options.
    expect(workspaceOptions(input({ members: ["web:panel-9", "official-podcast"] })).map((option) => option.activeId)).toEqual(["workbench:official-podcast"]);
    expect(workspaceOptions(input({ members: ["workbench:official-podcast", "mengbot", "not a key"] }))).toEqual([]);
  });

  it("hides built-in tools whose conditions are not met (Cloud console, Files) and keeps the rest", () => {
    const members = BUILTIN_TOOLS.map((tool) => tool.memberKey);
    const all = workspaceOptions(input({ members })).map((option) => option.activeId);
    expect(all).toEqual(["tool:video-assembly", "tool:coding-dev", "tool:video-workflow", "tool:memory-eternal", "tool:automations", "tool:mall", "tool:team-map", "tool:cloud-console", "tool:market", "tool:files", "tool:apps"]);
    const bare = workspaceOptions(input({ members, availability: { cloudConsole: false, filesReady: false } })).map((option) => option.activeId);
    expect(bare).toEqual(["tool:video-assembly", "tool:coding-dev", "tool:video-workflow", "tool:memory-eternal", "tool:automations", "tool:mall", "tool:team-map", "tool:market", "tool:apps"]);
    expect(builtinToolsFor({ cloudConsole: true, filesReady: false }).map((tool) => tool.id)).not.toContain("files");
    expect(builtinToolsFor({ cloudConsole: false, filesReady: true }).map((tool) => tool.id)).toContain("files");
  });

  it("derives Cloud console availability from the desktop account bridge and never on a remote page", () => {
    vi.stubGlobal("window", {});
    expect(workspaceAvailability(true)).toEqual({ cloudConsole: false, filesReady: true });
    vi.stubGlobal("window", { ogb: { cloudAccount: {} } });
    expect(workspaceAvailability(false)).toEqual({ cloudConsole: true, filesReady: false });
    vi.stubGlobal("window", { ogb: { cloudAccount: {}, remoteClient: { active: true } } });
    expect(workspaceAvailability(true).cloudConsole).toBe(false);
    vi.unstubAllGlobals();
  });
});

describe("resolving the active workspace", () => {
  it("parses every stable id shape and treats garbage as unknown", () => {
    expect(parseWorkspaceActiveId(undefined)).toEqual({ kind: "default" });
    expect(parseWorkspaceActiveId("mengbot")).toEqual({ kind: "default" });
    expect(parseWorkspaceActiveId("workbench:official-podcast")).toEqual({ kind: "workbench", id: "official-podcast" });
    expect(parseWorkspaceActiveId("tool:team-map")).toEqual({ kind: "tool", id: "team-map" });
    // Syntactically a tool id, but no longer backed by any built-in tool definition.
    expect(parseWorkspaceActiveId("tool:ai-voice")).toEqual({ kind: "tool", id: "ai-voice" });
    expect(builtinToolById("ai-voice")).toBeUndefined();
    expect(parseWorkspaceActiveId("web:panel-1")).toEqual({ kind: "web", id: "panel-1" });
    for (const bad of ["workbench:", "tool:", "web:", "Workbench:x", "nonsense"]) expect(parseWorkspaceActiveId(bad)).toEqual({ kind: "unknown" });
  });

  it("returns the joined option for an active workspace", () => {
    const resolved = resolveWorkspace({ ...input({ members: ["tool:team-map", "official-podcast"] }), activeWorkspaceId: "workbench:official-podcast" });
    expect(resolved).toMatchObject({ kind: "workbench", name: "Podcast studio", icon: "mic", pending: false, fallback: false });
    expect(resolved.option?.activeId).toBe("workbench:official-podcast");
  });

  it("falls back to the default for a disabled, unknown, removed or unavailable selection", () => {
    expect(resolveWorkspace({ ...input({ members: [OFFICIAL.id], prefs: { ...PREFS, enabled: { [OFFICIAL.id]: false } } }), activeWorkspaceId: "workbench:official-short-video" })).toMatchObject({ kind: "default", fallback: true });
    expect(resolveWorkspace({ ...input({ members: [OFFICIAL.id] }), activeWorkspaceId: "workbench:official-gone" })).toMatchObject({ kind: "default", fallback: true });
    expect(resolveWorkspace({ ...input({ members: ["tool:files"], availability: { cloudConsole: true, filesReady: false } }), activeWorkspaceId: "tool:files" })).toMatchObject({ kind: "default", fallback: true });
    expect(resolveWorkspace({ ...input({ members: [] }), activeWorkspaceId: "tool:team-map" })).toMatchObject({ kind: "default", fallback: true });
    expect(resolveWorkspace({ ...input({ members: ["tool:team-map"] }), activeWorkspaceId: "tool:team-map" })).toMatchObject({ kind: "tool", fallback: false, name: "Command center" });
    // AI voice is a Settings page now: a stale tool:ai-voice selection always falls back, even if the old member key lingers.
    expect(resolveWorkspace({ ...input({ members: [] }), activeWorkspaceId: "tool:ai-voice" })).toMatchObject({ kind: "default", fallback: true });
    expect(resolveWorkspace({ ...input({ members: ["tool:ai-voice"] }), activeWorkspaceId: "tool:ai-voice" })).toMatchObject({ kind: "default", fallback: true });
    expect(resolveWorkspace({ ...input({ members: [] }), activeWorkspaceId: "web:panel-1" })).toMatchObject({ kind: "default", fallback: true });
    expect(resolveWorkspace({ ...input({ members: ["web:panel-1"] }), activeWorkspaceId: "web:panel-1" })).toMatchObject({ kind: "web", fallback: false, name: "Fleet board" });
    expect(resolveWorkspace({ ...input(), activeWorkspaceId: "garbage" })).toMatchObject({ kind: "default", fallback: true });
  });

  it("keeps a workbench context pending (never resets it) while the catalog or host switches are unsettled", () => {
    const members = [OFFICIAL.id];
    const failed = resolveWorkspace({ ...input({ members, catalog: { ...READY, status: "error" } }), activeWorkspaceId: "workbench:official-short-video" });
    expect(failed).toMatchObject({ kind: "workbench", pending: true, fallback: false, name: "Short video studio" });
    expect(failed.option?.workbenchId).toBe(OFFICIAL.id);
    expect(resolveWorkspace({ ...input({ members, catalog: { ...READY, refreshing: true } }), activeWorkspaceId: "workbench:official-short-video" })).toMatchObject({ pending: true, fallback: false });
    expect(resolveWorkspace({ ...input({ members, prefs: { ...PREFS, status: "error" } }), activeWorkspaceId: "workbench:official-short-video" })).toMatchObject({ pending: true, fallback: false, name: "Short video studio" });
    // Nothing retained yet: still pending, neutral default label, no reset.
    expect(resolveWorkspace({ ...input({ members, catalog: { status: "loading", entries: [], error: null, refreshing: false } }), activeWorkspaceId: "workbench:official-short-video" })).toMatchObject({ kind: "workbench", pending: true, fallback: false, option: null, name: "MengBot Home" });
  });
});

describe("rows for a selected workspace", () => {
  it("shows only the selected built-in tool's own active row, with the overlay it reopens", () => {
    const rows = workspaceRows(rowsInput({ members: ["tool:team-map", "tool:market"], activeWorkspaceId: "tool:team-map", activeView: "team-map" }));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ navId: "tool:team-map", label: "Command center", icon: "users-round", tone: "violet", active: true, action: { type: "selectWorkspace", id: "tool:team-map" } });
    expect(rows[0]!.overlay).toBeUndefined();
    // Automations, migrated from the old base row to a built-in hub tool, is the first joined tool row.
    const automations = workspaceRows(rowsInput({ members: ["tool:automations"], activeWorkspaceId: "tool:automations", activeView: "routines" }));
    expect(automations).toHaveLength(1);
    expect(automations[0]).toMatchObject({ navId: "tool:automations", label: "Automations", icon: "zap", tone: "amber", active: true, attention: true, action: { type: "selectWorkspace", id: "tool:automations" } });
    // Other tool rows carry no automations attention flag.
    expect(rows[0]!.attention).toBeUndefined();
    expect(automations[0]!.overlay).toBeUndefined();
    // A stale tool:ai-voice selection is not a workspace and the default workspace has no rows to fall back to.
    const stale = workspaceRows(rowsInput({ members: ["tool:ai-voice", "tool:market"], activeWorkspaceId: "tool:ai-voice", activeView: "ai-voice" }));
    expect(stale).toEqual([]);
    const market = workspaceRows(rowsInput({ members: ["tool:market"], activeWorkspaceId: "tool:market", activeView: "chat" }));
    expect(market[0]).toMatchObject({ navId: "tool:market", label: "Marketplace", overlay: "market", active: true });
    const apps = workspaceRows(rowsInput({ members: ["tool:apps"], activeWorkspaceId: "tool:apps", activeView: "chat" }));
    expect(apps[0]).toMatchObject({ navId: "tool:apps", overlay: "plugins", active: true });
  });

  it("shows a joined pinned page as its own active row", () => {
    const rows = workspaceRows(rowsInput({ members: ["web:panel-2"], activeWorkspaceId: "web:panel-2", activeView: "web-panel", workbenchFocus: { view: "gallery" } }));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ navId: "web:panel-2", label: "CI dashboard", icon: "globe", tone: "slate", active: true, action: { type: "selectWorkspace", id: "web:panel-2" } });
  });

  it("derives a real workbench's tools from its localized manifest: home plus one row per task", () => {
    const shown = workbenchForDisplay(OFFICIAL, "builtin");
    const rows = workspaceRows(rowsInput({
      members: [OFFICIAL.id], activeWorkspaceId: "workbench:official-short-video", activeView: "workbench",
      workbenchFocus: { view: "home", workbenchId: OFFICIAL.id },
    }));
    const tasks = shown.home.quickGroups.flatMap((group) => group.tasks);
    expect(rows.map((row) => row.navId)).toEqual(["workbench-home", ...tasks.map((task) => `workbench-task-${task.id}`)]);
    expect(rows.map((row) => row.label)).toEqual(["Workbench home", ...tasks.map((task) => task.title)]);
    expect(rows[0]).toMatchObject({ active: true, tone: "amber", icon: "clapperboard", action: { type: "showWorkbench", id: OFFICIAL.id } });
    expect(rows.slice(1).map((row) => row.action)).toEqual(tasks.map((task) => ({ type: "openWorkspaceTask", workbenchId: OFFICIAL.id, taskId: task.id })));
    expect(rows.slice(1).every((row) => row.active === false && row.action.type === "openWorkspaceTask")).toBe(true);
  });

  it("marks the focused task row current (and not the home row) when entered from a task in the tools column", () => {
    const rows = workspaceRows(rowsInput({
      members: ["official-podcast"], activeWorkspaceId: "workbench:official-podcast", activeView: "workbench",
      workbenchFocus: { view: "home", workbenchId: "official-podcast", taskId: "script", taskNonce: 1 },
    }));
    expect(rows.map((row) => row.label)).toEqual(["Workbench home", "Outline an episode", "Write the script", "Record the episode"]);
    expect(rows.filter((row) => row.active).map((row) => row.navId)).toEqual(["workbench-task-script"]);
    expect(rows[1]!.subtitle).toBe("Plan on paper");
    expect(rows[3]!.subtitle).toBe("Produce");
  });

  it("keeps workbench rows from a retained entry while the catalog is unsettled, but renders no rows when the workbench falls back as disabled", () => {
    const pending = workspaceRows(rowsInput({
      members: [OFFICIAL.id], catalog: { ...READY, status: "error" }, activeWorkspaceId: "workbench:official-short-video", activeView: "workbench",
      workbenchFocus: { view: "home", workbenchId: OFFICIAL.id },
    }));
    expect(pending[0]!.navId).toBe("workbench-home");
    const disabled = workspaceRows(rowsInput({
      members: [OFFICIAL.id], prefs: { ...PREFS, enabled: { [OFFICIAL.id]: false } }, activeWorkspaceId: "workbench:official-short-video", activeView: "workbench",
      workbenchFocus: { view: "home", workbenchId: OFFICIAL.id },
    }));
    expect(disabled).toEqual([]);
  });
});

describe("built-in tool entries migrated from the old toolbar", () => {
  it("keeps every old tool with a stable id, label, icon, target and overlay", () => {
    expect(BUILTIN_TOOLS.map((tool) => tool.memberKey)).toEqual([
      "tool:video-assembly", "tool:coding-dev", "tool:video-workflow", "tool:memory-eternal", "tool:automations", "tool:mall", "tool:team-map", "tool:cloud-console", "tool:market", "tool:files", "tool:apps",
    ]);
    // The local video assembly workbench is a real built-in page, listed first so it is easy to find in the hub.
    expect(builtinToolById("video-assembly")).toMatchObject({ memberKey: "tool:video-assembly", activeId: "tool:video-assembly", labelKey: "workspace.tool.videoAssembly", view: "video-assembly", icon: "clapperboard", tone: "amber" });
    expect(workspaceSelectTarget("tool:video-assembly")).toEqual({ activeView: "video-assembly" });
    // Coding and video workflow workbenches are built-in pages with their own views.
    expect(builtinToolById("coding-dev")).toMatchObject({ memberKey: "tool:coding-dev", activeId: "tool:coding-dev", labelKey: "workspace.tool.codingDev", descriptionKey: "workspace.tool.codingDev.description", view: "coding-dev", icon: "code", tone: "sky" });
    expect(workspaceSelectTarget("tool:coding-dev")).toEqual({ activeView: "coding-dev" });
    expect(builtinToolById("video-workflow")).toMatchObject({ memberKey: "tool:video-workflow", activeId: "tool:video-workflow", labelKey: "workspace.tool.videoWorkflow", descriptionKey: "workspace.tool.videoWorkflow.description", view: "video-workflow", icon: "workflow", tone: "violet" });
    expect(workspaceSelectTarget("tool:video-workflow")).toEqual({ activeView: "video-workflow" });
    // memory-eternal is a built-in tool that opens the built-in local memory panel in-app.
    expect(builtinToolById("memory-eternal")).toMatchObject({ memberKey: "tool:memory-eternal", activeId: "tool:memory-eternal", labelKey: "workspace.tool.memoryEternal", descriptionKey: "workspace.tool.memoryEternal.description", view: "web-panel", webPanelId: "memory-eternal", icon: "brain", tone: "violet" });
    expect(workspaceSelectTarget("tool:memory-eternal")).toEqual({ activeView: "web-panel", webPanelId: "memory-eternal" });
    // Automations keeps its feature, migrated from the removed base row to the first built-in hub tool.
    expect(builtinToolById("automations")).toMatchObject({ memberKey: "tool:automations", activeId: "tool:automations", labelKey: "sidebar.nav.automations", descriptionKey: "workspace.tool.automations.description", view: "routines", icon: "zap", tone: "amber" });
    expect(builtinToolById("automations")!.requires).toBeUndefined();
    expect(builtinToolById("automations")!.overlay).toBeUndefined();
    // AI voice moved to Settings → AI → AI语音 and is no longer a built-in workspace tool.
    expect(builtinToolById("ai-voice")).toBeUndefined();
    const legacyAiVoiceId: string = "ai-voice";
    expect(BUILTIN_TOOLS.some((tool) => tool.id === legacyAiVoiceId || tool.memberKey === "tool:ai-voice")).toBe(false);
    expect(BUILTIN_TOOLS.map((tool) => tool.id as string)).not.toContain("ai-voice");
    expect(builtinToolById("mall")).toMatchObject({ labelKey: "workspace.tool.mall", view: "web-panel", webPanelId: "mall", icon: "store" });
    // Canvas workflows and Doubao Work (web) were removed from the workbench entries; their legacy keys resolve to nothing.
    expect(builtinToolById("canvas-workflow")).toBeUndefined();
    expect(builtinToolById("team-map")).toMatchObject({ view: "team-map", icon: "users-round", tone: "violet" });
    expect(builtinToolById("cloud-console")).toMatchObject({ view: "cloud-console", icon: "cloud", tone: "teal", requires: "cloud-console" });
    expect(builtinToolById("market")).toMatchObject({ view: "chat", overlay: "market", icon: "market", tone: "amber" });
    expect(builtinToolById("files")).toMatchObject({ view: "files", icon: "folder-open", requires: "files-ready" });
    expect(builtinToolById("apps")).toMatchObject({ view: "chat", overlay: "plugins", icon: "puzzle" });
    expect(builtinToolById("doubao-work")).toBeUndefined();
    expect(BUILTIN_TOOLS.some((tool) => tool.memberKey === "tool:canvas-workflow" || tool.memberKey === "tool:doubao-work")).toBe(false);
    expect(builtinToolById("toString")).toBeUndefined();
  });

  it("maps each built-in tool id to its existing activeView / overlay target", () => {
    expect(workspaceSelectTarget("tool:ai-voice")).toBeNull();
    expect(workspaceSelectTarget("tool:automations")).toEqual({ activeView: "routines" });
    expect(workspaceSelectTarget("tool:mall")).toEqual({ activeView: "web-panel", webPanelId: "mall" });
    expect(workspaceSelectTarget("tool:canvas-workflow")).toBeNull();
    expect(workspaceSelectTarget("tool:doubao-work")).toBeNull();
    expect(workspaceSelectTarget("tool:team-map")).toEqual({ activeView: "team-map" });
    expect(workspaceSelectTarget("tool:cloud-console")).toEqual({ activeView: "cloud-console" });
    expect(workspaceSelectTarget("tool:files")).toEqual({ activeView: "files" });
    expect(workspaceSelectTarget("tool:market")).toEqual({ activeView: "chat" });
    expect(workspaceSelectTarget("tool:apps")).toEqual({ activeView: "chat" });
    expect(workspaceSelectTarget("web:panel-1")).toEqual({ activeView: "web-panel", webPanelId: "panel-1" });
    expect(workspaceSelectTarget("mengbot")).toBeNull();
    expect(workspaceSelectTarget("tool:unknown")).toBeNull();
    expect(workspaceActiveIdForWebPanel("mall")).toBe("tool:mall");
    expect(workspaceActiveIdForWebPanel("memory-eternal")).toBe("tool:memory-eternal");
    expect(workspaceActiveIdForWebPanel("panel-1")).toBe("web:panel-1");
    expect(workspaceOverlayForActiveId("tool:market")).toBe("market");
    expect(workspaceOverlayForActiveId("tool:apps")).toBe("plugins");
    expect(workspaceOverlayForActiveId("tool:automations")).toBeUndefined();
    expect(workspaceOverlayForActiveId("tool:doubao-work")).toBeUndefined();
    expect(workspaceOverlayForActiveId("tool:ai-voice")).toBeUndefined();
    expect(workspaceOverlayForActiveId("tool:unknown")).toBeUndefined();
  });

  it("lists all available built-ins plus every pinned custom page for the hub", () => {
    const entries = workspaceHubToolEntries({ webPanels: WEB_PANELS, availability: AVAILABLE });
    expect(entries.map((entry) => entry.memberKey)).toEqual([...BUILTIN_TOOLS.map((tool) => tool.memberKey), "web:panel-1", "web:panel-2"]);
    expect(entries[0]).toMatchObject({ memberKey: "tool:video-assembly", activeId: "tool:video-assembly", name: "Video assembly workbench", badge: "builtin", icon: "clapperboard", tone: "amber" });
    expect(entries[1]).toMatchObject({ memberKey: "tool:coding-dev", activeId: "tool:coding-dev", name: "Coding", description: "A coding workbench from requirement and spec to plan, implementation, verification and delivery.", badge: "builtin", icon: "code", tone: "sky" });
    expect(entries[2]).toMatchObject({ memberKey: "tool:video-workflow", activeId: "tool:video-workflow", name: "Video workflow", description: "A video pipeline from idea and storyboard to assets, voice, edit and export.", badge: "builtin", icon: "workflow", tone: "violet" });
    expect(entries[3]).toMatchObject({ memberKey: "tool:memory-eternal", activeId: "tool:memory-eternal", name: "Memory Eternal", description: "Long-term memory · Memory Eternal: browse, search and review the knowledge cards your assistants have saved.", badge: "builtin", icon: "brain", tone: "violet" });
    expect(entries.find((entry) => entry.memberKey === "tool:automations")).toMatchObject({ activeId: "tool:automations", name: "Automations", description: "Scheduled tasks, triggers and run history.", badge: "builtin", icon: "zap", tone: "amber" });
    expect(entries.find((entry) => entry.memberKey === "tool:team-map")).toMatchObject({ activeId: "tool:team-map", name: "Command center", badge: "builtin", icon: "users-round" });
    expect(entries.find((entry) => entry.memberKey === "tool:ai-voice")).toBeUndefined();
    expect(entries.find((entry) => entry.memberKey === "web:panel-1")).toMatchObject({ activeId: "web:panel-1", name: "Fleet board", description: "Open a pinned custom web page.", badge: "web", icon: "globe", panelId: "panel-1" });
    // The built-in mall is the "mall" tool, never duplicated as a pinned page.
    expect(entries.filter((entry) => entry.badge === "web" && entry.memberKey === "web:mall")).toEqual([]);
    const limited = workspaceHubToolEntries({ webPanels: [], availability: { cloudConsole: false, filesReady: false } });
    expect(limited.map((entry) => entry.memberKey)).toEqual(["tool:video-assembly", "tool:coding-dev", "tool:video-workflow", "tool:memory-eternal", "tool:automations", "tool:mall", "tool:team-map", "tool:market", "tool:apps"]);
    expect(builtinToolsFor({ cloudConsole: true, filesReady: true }).map((tool) => tool.id)).not.toContain("ai-voice");
  });

  it("navigates through the shared openWorkspace helper: one selectWorkspace action, then the overlay where needed", () => {
    const dispatch = vi.fn();
    openWorkspace("tool:automations", dispatch);
    expect(dispatch.mock.calls).toEqual([[{ type: "selectWorkspace", id: "tool:automations" }]]);
    dispatch.mockClear();
    openWorkspace("tool:team-map", dispatch);
    expect(dispatch.mock.calls).toEqual([[{ type: "selectWorkspace", id: "tool:team-map" }]]);
    dispatch.mockClear();
    openWorkspace("workbench:official-podcast", dispatch);
    expect(dispatch.mock.calls).toEqual([[{ type: "selectWorkspace", id: "workbench:official-podcast" }]]);
    dispatch.mockClear();
    openWorkspace("web:panel-1", dispatch);
    expect(dispatch.mock.calls).toEqual([[{ type: "selectWorkspace", id: "web:panel-1" }]]);
  });

  it("runs a tool row's action: Automations selects its tool workspace, and the marketplace overlay reopens for the market tool", () => {
    const dispatch = vi.fn();
    const automationRows = workspaceRows(rowsInput({ members: ["tool:automations"], activeWorkspaceId: "tool:automations", activeView: "routines" }));
    runWorkspaceRow(automationRows[0]!, dispatch);
    expect(dispatch).toHaveBeenLastCalledWith({ type: "selectWorkspace", id: "tool:automations" });
    expect(dispatch).toHaveBeenCalledTimes(1);
    const rows = workspaceRows(rowsInput({ members: ["tool:market"], activeWorkspaceId: "tool:market", activeView: "chat" }));
    runWorkspaceRow(rows[0]!, dispatch);
    expect(dispatch).toHaveBeenLastCalledWith({ type: "selectWorkspace", id: "tool:market" });
  });
});

describe("membership side effects of existing navigation actions", () => {
  it("maps every old tool route to its stable member key and never joins on plain navigation", () => {
    const cases: Array<[Action, string | null]> = [
      // AI voice is a Settings page again: the legacy navigation action opens it and never joins a workspace.
      [{ type: "showAiVoice" }, null],
      [{ type: "showCanvasWorkflow" }, null],
      [{ type: "showTeamMap" }, "tool:team-map"],
      [{ type: "showCloudConsole" }, "tool:cloud-console"],
      [{ type: "showFiles" }, "tool:files"],
      [{ type: "showWebPanel", id: "mall" }, "tool:mall"],
      [{ type: "showWebPanel", id: "memory-eternal" }, "tool:memory-eternal"],
      [{ type: "showWebPanel", id: "panel-1" }, "web:panel-1"],
      [{ type: "showWorkbench", id: OFFICIAL.id }, OFFICIAL.id],
      [{ type: "openWorkspaceTask", workbenchId: OFFICIAL.id, taskId: "script" }, OFFICIAL.id],
      [{ type: "selectWorkspace", id: "workbench:official-podcast" }, "official-podcast"],
      [{ type: "selectWorkspace", id: "tool:automations" }, "tool:automations"],
      [{ type: "selectWorkspace", id: "tool:market" }, "tool:market"],
      [{ type: "selectWorkspace", id: "web:panel-2" }, "web:panel-2"],
      [{ type: "selectWorkspace", id: "mengbot" }, null],
      [{ type: "showChat" }, null],
      [{ type: "showRoutines", view: "list" }, null],
      [{ type: "showWorkbenches" }, null],
      [{ type: "switchTask", botId: "b", threadId: "t" } as Action, null],
      [{ type: "select", id: "b" } as Action, null],
    ];
    for (const [action, expected] of cases) expect(workspaceMembershipKeyForAction(action), action.type).toBe(expected);
  });

  it("recognizes real workbench member keys versus tool and pinned-page keys", () => {
    expect(isWorkbenchMemberKey("official-podcast")).toBe(true);
    expect(isWorkbenchMemberKey("tool:ai-voice")).toBe(false);
    expect(isWorkbenchMemberKey("tool:automations")).toBe(false);
    expect(isWorkbenchMemberKey("web:panel-1")).toBe(false);
    expect(isWorkbenchMemberKey("mengbot")).toBe(false);
    expect(workspaceActiveIdForWorkbench("official-podcast")).toBe("workbench:official-podcast");
  });
});
