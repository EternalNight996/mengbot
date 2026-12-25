// The product model behind the top-left "workspace" switcher and the tools column.
//
// Everything the sidebar lists is derived here from one place:
//   - the default MengBot workspace adds no tool rows of its own;
//   - real workbenches are official WorkbenchPackage manifests from the host catalog, never faked;
//   - the old toolbar tools are kept as built-in tool entries with stable ids and their original
//     actions, plus the person's pinned web pages.
// The host contract (shared/workbench) and the host switches stay untouched: membership below is
// only which entries the person added to their workspace, kept by workspace-preferences.

import type { LocaleKey } from "@/locales";
import type { Action, AppState } from "@/state/store";
import type { WorkbenchPrefsSnapshot } from "./workbench-api";
import type { WorkbenchCatalogEntry, WorkbenchCatalogSnapshot } from "./workbench-catalog";
import { workbenchForDisplay } from "./workbench-host";
import { t } from "./i18n";
import { openMarketHub } from "./market-hub";
import { openExternalLink } from "./app-links";
import { MALL_WEB_PANEL, type WebPanel } from "./web-panels";
import type { WorkbenchPackage } from "../../shared/workbench/index.ts";

/** The always-present default workspace ("MengBot工作区"). */
export const WORKSPACE_DEFAULT_ID = "mengbot";
export const WORKSPACE_WORKBENCH_PREFIX = "workbench:";
export const WORKSPACE_TOOL_PREFIX = "tool:";
export const WORKSPACE_WEB_PREFIX = "web:";

export type WorkspaceIconName =
  | "mengbot-workspace"
  | "mengbot"
  | "zap"
  | "layout-grid"
  | "audio-lines"
  | "store"
  | "globe"
  | "workflow"
  | "users-round"
  | "cloud"
  | "market"
  | "folder-open"
  | "puzzle"
  | "clapperboard"
  | "file-text"
  | "mic"
  | "image"
  | "video"
  | "sparkles";

export type WorkspaceTone = "amber" | "violet" | "sky" | "teal" | "slate" | "accent";

/** Tinted icon tile classes shared by the sidebar rows, the switcher and the hub cards. */
export const WORKSPACE_TONE_CLASS: Record<WorkspaceTone, string> = {
  amber: "bg-amber-500/15 text-amber-500",
  violet: "bg-violet-500/15 text-violet-500",
  sky: "bg-sky-500/15 text-sky-500",
  teal: "bg-teal-500/15 text-teal-500",
  slate: "bg-slate-500/15 text-slate-500",
  accent: "bg-accent/12 text-accent",
};

// ---------------------------------------------------------------------------------------------------------------
// Built-in tools: every old toolbar entry, kept with a stable id, icon, label and target.

export type BuiltinToolId =
  | "automations"
  | "mall"
  | "canvas-workflow"
  | "team-map"
  | "cloud-console"
  | "market"
  | "files"
  | "apps"
  | "doubao-work"
  | "video-assembly";

export type WorkspaceOverlay = "market" | "plugins" | "external";

/** The shared Doubao Work workbench. It is a hosted Doubao page opened in the person's own browser after they sign in there. */
export const DOUBAO_WORKBENCH_SHARE_URL = "https://www.doubao.com/chat/workbench";

export interface BuiltinToolDefinition {
  id: BuiltinToolId;
  /** Stable membership key, e.g. "tool:mall". */
  memberKey: string;
  /** Value stored in AppState.activeWorkspaceId while this tool is open. */
  activeId: string;
  labelKey: LocaleKey;
  descriptionKey: LocaleKey;
  icon: WorkspaceIconName;
  tone: WorkspaceTone;
  /** Extra availability condition mirroring the old toolbar. */
  requires?: "cloud-console" | "files-ready";
  /** The existing page this tool opens. */
  view: "routines" | "canvas-workflow" | "team-map" | "cloud-console" | "files" | "web-panel" | "chat" | "video-assembly";
  webPanelId?: string;
  /** Global overlay opened on top of the page (商城浮层 / 插件面板), or an external browser launch. */
  overlay?: WorkspaceOverlay;
  /** Browser URL for overlay:"external" entries. Opened with the person's default browser; MengBot never reads the site's credentials. */
  externalUrl?: string;
}

function builtinTool(definition: Omit<BuiltinToolDefinition, "memberKey" | "activeId">): BuiltinToolDefinition {
  return { ...definition, memberKey: `tool:${definition.id}`, activeId: `tool:${definition.id}` };
}

/** In the order the hub lists them: the old desktop toolbar's tools, then the phone-only apps entry. */
export const BUILTIN_TOOLS: readonly BuiltinToolDefinition[] = [
  builtinTool({ id: "video-assembly", labelKey: "workspace.tool.videoAssembly", descriptionKey: "workspace.tool.videoAssembly.description", icon: "clapperboard", tone: "amber", view: "video-assembly" }),
  builtinTool({ id: "automations", labelKey: "sidebar.nav.automations", descriptionKey: "workspace.tool.automations.description", icon: "zap", tone: "amber", view: "routines" }),
  builtinTool({ id: "mall", labelKey: "workspace.tool.mall", descriptionKey: "workspace.tool.mall.description", icon: "store", tone: "slate", view: "web-panel", webPanelId: MALL_WEB_PANEL.id }),
  builtinTool({ id: "canvas-workflow", labelKey: "sidebar.nav.canvasWorkflow", descriptionKey: "workspace.tool.canvas-workflow.description", icon: "workflow", tone: "sky", view: "canvas-workflow" }),
  builtinTool({ id: "team-map", labelKey: "sidebar.nav.teamMap", descriptionKey: "workspace.tool.team-map.description", icon: "users-round", tone: "violet", view: "team-map" }),
  builtinTool({ id: "cloud-console", labelKey: "sidebar.nav.cloudConsole", descriptionKey: "workspace.tool.cloud-console.description", icon: "cloud", tone: "teal", requires: "cloud-console", view: "cloud-console" }),
  builtinTool({ id: "market", labelKey: "sidebar.nav.market", descriptionKey: "workspace.tool.market.description", icon: "market", tone: "amber", view: "chat", overlay: "market" }),
  builtinTool({ id: "files", labelKey: "sidebar.nav.files", descriptionKey: "workspace.tool.files.description", icon: "folder-open", tone: "sky", requires: "files-ready", view: "files" }),
  builtinTool({ id: "apps", labelKey: "workspace.tool.apps", descriptionKey: "workspace.tool.apps.description", icon: "puzzle", tone: "violet", view: "chat", overlay: "plugins" }),
  builtinTool({ id: "doubao-work", labelKey: "workspace.tool.doubaoWork", descriptionKey: "workspace.tool.doubaoWork.description", icon: "sparkles", tone: "sky", view: "chat", overlay: "external", externalUrl: DOUBAO_WORKBENCH_SHARE_URL }),
];

const BUILTIN_BY_KEY = new Map<string, BuiltinToolDefinition>(BUILTIN_TOOLS.map((tool) => [tool.memberKey, tool]));
const BUILTIN_BY_ID = new Map<string, BuiltinToolDefinition>(BUILTIN_TOOLS.map((tool) => [tool.id, tool]));

export function builtinToolByMemberKey(key: string): BuiltinToolDefinition | undefined {
  return BUILTIN_BY_KEY.get(key);
}

export function builtinToolById(id: string): BuiltinToolDefinition | undefined {
  return BUILTIN_BY_ID.get(id);
}

/** Which optional host facts are present, so unavailable entries are hidden exactly as before. */
export interface WorkspaceAvailability {
  cloudConsole: boolean;
  filesReady: boolean;
}

export function workspaceAvailability(filesReady: boolean): WorkspaceAvailability {
  const ogb = typeof window === "undefined" ? undefined : window.ogb;
  return {
    filesReady,
    cloudConsole: Boolean(ogb?.cloudAccount) && ogb?.remoteClient?.active !== true,
  };
}

export function builtinToolAvailable(tool: BuiltinToolDefinition, availability: WorkspaceAvailability): boolean {
  if (tool.requires === "cloud-console") return availability.cloudConsole;
  if (tool.requires === "files-ready") return availability.filesReady;
  return true;
}

export function builtinToolsFor(availability: WorkspaceAvailability): BuiltinToolDefinition[] {
  return BUILTIN_TOOLS.filter((tool) => builtinToolAvailable(tool, availability));
}

/** One card in the hub's "内置工具（原工具栏迁入）" section: an available built-in tool or a pinned web page. */
export interface WorkspaceHubToolEntry {
  memberKey: string;
  activeId: string;
  name: string;
  description: string;
  icon: WorkspaceIconName;
  tone: WorkspaceTone;
  badge: "builtin" | "web";
  panelId?: string;
}

export function workspaceHubToolEntries(input: { webPanels: readonly WebPanel[]; availability: WorkspaceAvailability }): WorkspaceHubToolEntry[] {
  return [
    ...builtinToolsFor(input.availability).map((tool): WorkspaceHubToolEntry => ({
      memberKey: tool.memberKey,
      activeId: tool.activeId,
      name: t(tool.labelKey),
      description: t(tool.descriptionKey),
      icon: tool.icon,
      tone: tool.tone,
      badge: "builtin",
    })),
    ...input.webPanels.map((panel): WorkspaceHubToolEntry => ({
      memberKey: `web:${panel.id}`,
      activeId: workspaceActiveIdForPanel(panel.id),
      name: panel.name,
      description: t("workspace.tool.web.description"),
      icon: "globe",
      tone: "slate",
      badge: "web",
      panelId: panel.id,
    })),
  ];
}

// ---------------------------------------------------------------------------------------------------------------
// Legacy default-workspace entry metadata. The UI no longer renders these rows: 自动化 is a built-in hub tool and the hub is reached from the workspace switcher.

export type WorkspaceBaseId = "mengbot" | "automations" | "workspace-hub";

export interface WorkspaceBaseEntry {
  id: WorkspaceBaseId;
  navId: string;
  labelKey: LocaleKey;
  icon: WorkspaceIconName;
  tone: WorkspaceTone;
  tourId?: string;
  /** Shows the automations "needs you" dot. */
  attention?: boolean;
}

export const WORKSPACE_BASE_ENTRIES: readonly WorkspaceBaseEntry[] = [
  { id: "mengbot", navId: "mengbot", labelKey: "workspace.base.mengbot", icon: "sparkles", tone: "sky" },
  { id: "automations", navId: "automations", labelKey: "sidebar.nav.automations", icon: "zap", tone: "amber", tourId: "nav-automations", attention: true },
  { id: "workspace-hub", navId: "workspace-hub", labelKey: "workspace.hub.title", icon: "layout-grid", tone: "violet" },
];

// ---------------------------------------------------------------------------------------------------------------
// Derived workspace options: what the top switcher lists after "MengBot工作区".

export type WorkspaceKind = "workbench" | "tool" | "web";

export interface WorkspaceOption {
  /** Value for AppState.activeWorkspaceId ("workbench:<id>", "tool:<id>" or "web:<panelId>"). */
  activeId: string;
  /** Key stored in the membership preferences. */
  memberKey: string;
  kind: WorkspaceKind;
  name: string;
  icon: WorkspaceIconName;
  tone: WorkspaceTone;
  /** Short secondary line in the switcher and the hub. */
  hint: string;
  description: string;
  workbenchId?: string;
  toolId?: BuiltinToolId;
  panelId?: string;
}

export interface WorkspaceOptionsInput {
  /** Membership keys in the order the person added them. */
  members: readonly string[];
  catalog: Pick<WorkbenchCatalogSnapshot, "status" | "entries" | "refreshing"> & { error?: string | null };
  prefs: Pick<WorkbenchPrefsSnapshot, "status" | "enabled">;
  /** The person's pinned pages (not the built-in mall, which is the "mall" built-in tool). */
  webPanels: readonly WebPanel[];
  availability: WorkspaceAvailability;
}

/** True for membership keys that name a real host workbench (a bare manifest id). */
export function isWorkbenchMemberKey(key: string): boolean {
  return !key.startsWith(WORKSPACE_TOOL_PREFIX) && !key.startsWith(WORKSPACE_WEB_PREFIX) && key !== WORKSPACE_DEFAULT_ID;
}

export function workspaceActiveIdForWorkbench(id: string): string {
  return `${WORKSPACE_WORKBENCH_PREFIX}${id}`;
}

export function workspaceActiveIdForPanel(id: string): string {
  return `${WORKSPACE_WEB_PREFIX}${id}`;
}

/** The built-in mall page is kept as the "mall" built-in tool; any other pinned page is its own "web:<id>" workspace. */
export function workspaceActiveIdForWebPanel(panelId: string): string {
  return panelId === MALL_WEB_PANEL.id ? "tool:mall" : workspaceActiveIdForPanel(panelId);
}

const WORKBENCH_ICONS = new Map<string, WorkspaceIconName>([
  ["clapperboard", "clapperboard"],
  ["file-text", "file-text"],
  ["mic", "mic"],
  ["image", "image"],
  ["video", "video"],
  ["sparkles", "sparkles"],
  ["users-round", "users-round"],
  ["layout-grid", "layout-grid"],
]);

export function workspaceIconForManifest(icon: string | undefined): WorkspaceIconName {
  return (icon ? WORKBENCH_ICONS.get(icon) : undefined) ?? "layout-grid";
}

function workbenchOption(entry: WorkbenchCatalogEntry): WorkspaceOption {
  const shown: WorkbenchPackage = workbenchForDisplay(entry.manifest, entry.origin);
  const id = entry.manifest.id;
  return {
    activeId: workspaceActiveIdForWorkbench(id),
    memberKey: id,
    kind: "workbench",
    name: shown.name,
    icon: workspaceIconForManifest(shown.icon),
    tone: "amber",
    // Market copy is signed data shown as written; only bundled built-ins get localized labels.
    hint: t(entry.origin === "market" ? "workspace.option.marketHint" : "workspace.option.builtinHint"),
    description: shown.tagline,
    workbenchId: id,
  };
}

function toolOption(tool: BuiltinToolDefinition): WorkspaceOption {
  return {
    activeId: tool.activeId,
    memberKey: tool.memberKey,
    kind: "tool",
    name: t(tool.labelKey),
    icon: tool.icon,
    tone: tool.tone,
    hint: t("workspace.option.toolHint"),
    description: t(tool.descriptionKey),
    toolId: tool.id,
  };
}

function webOption(panel: WebPanel): WorkspaceOption {
  return {
    activeId: workspaceActiveIdForPanel(panel.id),
    memberKey: `web:${panel.id}`,
    kind: "web",
    name: panel.name,
    icon: "globe",
    tone: "slate",
    hint: t("workspace.option.webHint"),
    description: t("workspace.tool.web.description"),
    panelId: panel.id,
  };
}

/**
 * The workspaces currently listed under "MengBot工作区": joined entries only, in membership order.
 * Real workbenches need a settled, ready catalog and ready host switches that do not disable them;
 * a disabled, removed or unknown workbench is hidden (the membership record is kept for when it
 * returns). Built-in tools and pinned pages depend on neither and stay available.
 */
export function workspaceOptions(input: WorkspaceOptionsInput): WorkspaceOption[] {
  const options: WorkspaceOption[] = [];
  const seen = new Set<string>();
  const catalogReady = input.catalog.status === "ready" && !input.catalog.refreshing;
  const prefsReady = input.prefs.status === "ready";
  for (const member of input.members) {
    if (seen.has(member)) continue;
    if (member.startsWith(WORKSPACE_TOOL_PREFIX)) {
      const tool = builtinToolByMemberKey(member);
      if (!tool || !builtinToolAvailable(tool, input.availability)) continue;
      seen.add(member);
      options.push(toolOption(tool));
      continue;
    }
    if (member.startsWith(WORKSPACE_WEB_PREFIX)) {
      const panelId = member.slice(WORKSPACE_WEB_PREFIX.length);
      const panel = input.webPanels.find((candidate) => candidate.id === panelId);
      if (!panel) continue;
      seen.add(member);
      options.push(webOption(panel));
      continue;
    }
    if (member.startsWith(WORKSPACE_WORKBENCH_PREFIX) || member === WORKSPACE_DEFAULT_ID) continue;
    if (!catalogReady || !prefsReady) continue;
    if (input.prefs.enabled[member] === false) continue;
    const entry = input.catalog.entries.find((candidate) => candidate.manifest.id === member);
    if (!entry) continue;
    seen.add(member);
    options.push(workbenchOption(entry));
  }
  return options;
}

// ---------------------------------------------------------------------------------------------------------------
// Resolving the active workspace (for the switcher label and the sidebar derivation).

export interface ResolvedWorkspace {
  /** The requested AppState.activeWorkspaceId. */
  activeId: string;
  kind: "default" | WorkspaceKind;
  /** Present for a joined option; may also describe a retained entry while the catalog is unsettled. */
  option: WorkspaceOption | null;
  name: string;
  icon: WorkspaceIconName;
  tone: WorkspaceTone;
  /** Catalog/prefs have not settled yet: keep the context, do not reset it. */
  pending: boolean;
  /** Definitely gone, disabled, unavailable or unknown: callers return to the default workspace. */
  fallback: boolean;
}

function defaultResolved(activeId = WORKSPACE_DEFAULT_ID): ResolvedWorkspace {
  return {
    activeId,
    kind: "default",
    option: null,
    name: t("workspace.default.name"),
    icon: "mengbot-workspace",
    tone: "accent",
    pending: false,
    fallback: false,
  };
}

function fromOption(option: WorkspaceOption, pending = false, fallback = false): ResolvedWorkspace {
  return { activeId: option.activeId, kind: option.kind, option, name: option.name, icon: option.icon, tone: option.tone, pending, fallback };
}

export type ParsedWorkspaceId =
  | { kind: "default" }
  | { kind: "workbench"; id: string }
  | { kind: "tool"; id: string }
  | { kind: "web"; id: string }
  | { kind: "unknown" };

export function parseWorkspaceActiveId(activeWorkspaceId: string | undefined): ParsedWorkspaceId {
  if (!activeWorkspaceId || activeWorkspaceId === WORKSPACE_DEFAULT_ID) return { kind: "default" };
  if (activeWorkspaceId.startsWith(WORKSPACE_WORKBENCH_PREFIX)) {
    const id = activeWorkspaceId.slice(WORKSPACE_WORKBENCH_PREFIX.length);
    return id ? { kind: "workbench", id } : { kind: "unknown" };
  }
  if (activeWorkspaceId.startsWith(WORKSPACE_TOOL_PREFIX)) {
    const id = activeWorkspaceId.slice(WORKSPACE_TOOL_PREFIX.length);
    return id ? { kind: "tool", id } : { kind: "unknown" };
  }
  if (activeWorkspaceId.startsWith(WORKSPACE_WEB_PREFIX)) {
    const id = activeWorkspaceId.slice(WORKSPACE_WEB_PREFIX.length);
    return id ? { kind: "web", id } : { kind: "unknown" };
  }
  return { kind: "unknown" };
}

export function resolveWorkspace(input: WorkspaceOptionsInput & { activeWorkspaceId: string | undefined }): ResolvedWorkspace {
  const activeId = input.activeWorkspaceId || WORKSPACE_DEFAULT_ID;
  const options = workspaceOptions(input);
  const joined = options.find((option) => option.activeId === activeId);
  if (joined) return fromOption(joined);
  const parsed = parseWorkspaceActiveId(activeId);
  if (parsed.kind === "default") return defaultResolved();
  if (parsed.kind === "workbench") {
    const catalogSettled = input.catalog.status === "ready" && !input.catalog.refreshing;
    const prefsSettled = input.prefs.status === "ready";
    const unsettled = !catalogSettled || !prefsSettled;
    const entry = input.catalog.entries.find((candidate) => candidate.manifest.id === parsed.id);
    if (unsettled && entry) {
      // Still loading or a refresh failed: show the retained entry's name, but do not pretend it is confirmed.
      return fromOption(workbenchOption(entry), true);
    }
    if (!unsettled) {
      // Definite answer from the host: the workbench is unknown, disabled or no longer joined.
      return { ...defaultResolved(WORKSPACE_DEFAULT_ID), pending: false, fallback: true };
    }
    return { ...defaultResolved(WORKSPACE_DEFAULT_ID), activeId, kind: "workbench", pending: true, fallback: false };
  }
  // A built-in tool or pinned page that is not in the list: unavailable or never joined.
  return { ...defaultResolved(), activeId, pending: false, fallback: true };
}

// ---------------------------------------------------------------------------------------------------------------
// Sidebar / phone rows derived from the active workspace.

export interface WorkspaceRow {
  /** Stable data-sidebar-nav / menu key. */
  navId: string;
  label: string;
  icon: WorkspaceIconName;
  tone: WorkspaceTone;
  active: boolean;
  attention?: boolean;
  tourId?: string;
  subtitle?: string;
  action: Action;
  /** Global overlay to open after the navigation action (built-in 商城 / apps tools). */
  overlay?: WorkspaceOverlay;
}

export interface WorkspaceRowsInput extends WorkspaceOptionsInput {
  activeWorkspaceId: string | undefined;
  activeView: AppState["activeView"];
  workbenchFocus: AppState["workbenchFocus"];
}

function shownManifest(entry: WorkbenchCatalogEntry): WorkbenchPackage {
  return workbenchForDisplay(entry.manifest, entry.origin);
}

function workbenchRows(entry: WorkbenchCatalogEntry, input: WorkspaceRowsInput): WorkspaceRow[] {
  const shown = shownManifest(entry);
  const id = entry.manifest.id;
  const homeShown = input.activeView === "workbench" && input.workbenchFocus.view === "home" && input.workbenchFocus.workbenchId === id;
  const focusedTaskId = homeShown && input.workbenchFocus.view === "home" ? input.workbenchFocus.taskId : undefined;
  const rows: WorkspaceRow[] = [{
    navId: "workbench-home",
    label: t("workspace.rows.home"),
    icon: workspaceIconForManifest(shown.icon),
    tone: "amber",
    active: homeShown && !focusedTaskId,
    subtitle: shown.name,
    action: { type: "showWorkbench", id },
  }];
  for (const group of shown.home.quickGroups) {
    for (const task of group.tasks) {
      rows.push({
        navId: `workbench-task-${task.id}`,
        label: task.title,
        icon: workspaceIconForManifest(group.icon ?? shown.icon),
        tone: "violet",
        active: homeShown && focusedTaskId === task.id,
        subtitle: group.title,
        action: { type: "openWorkspaceTask", workbenchId: id, taskId: task.id },
      });
    }
  }
  return rows;
}

/**
 * The rows the tools column, the phone menu and the rail-list all render.
 * - default workspace: no rows (the ordinary chat/bot list stays untouched);
 * - a real workbench: its home plus one row per quickGroups task (clicking focuses that task card);
 * - a built-in tool or pinned page: only that tool's own row.
 */
export function workspaceRows(input: WorkspaceRowsInput): WorkspaceRow[] {
  const resolved = resolveWorkspace(input);
  if (resolved.kind === "workbench") {
    const parsed = parseWorkspaceActiveId(input.activeWorkspaceId);
    const workbenchId = resolved.option?.workbenchId ?? (parsed.kind === "workbench" ? parsed.id : undefined);
    const entry = workbenchId ? input.catalog.entries.find((candidate) => candidate.manifest.id === workbenchId) : undefined;
    return entry ? workbenchRows(entry, input) : [];
  }
  if ((resolved.kind === "tool" || resolved.kind === "web") && resolved.option) {
    const option = resolved.option;
    return [{
      navId: option.activeId,
      label: option.name,
      icon: option.icon,
      tone: option.tone,
      active: true,
      // Automations keeps its "needs you" dot after moving from the removed base row to a built-in tool.
      ...(option.toolId === "automations" ? { attention: true } : {}),
      subtitle: option.hint,
      action: { type: "selectWorkspace", id: option.activeId },
      overlay: workspaceOverlayForActiveId(option.activeId),
    }];
  }
  // The default MengBot workspace has no bottom tool rows: its left column is the ordinary chat/bot list.
  return [];
}

// ---------------------------------------------------------------------------------------------------------------
// Navigation helpers shared by the switcher, the hub, the sidebar and the phone menu.

export function workspaceSelectTarget(activeId: string): { activeView: AppState["activeView"]; webPanelId?: string } | null {
  const parsed = parseWorkspaceActiveId(activeId);
  if (parsed.kind === "tool") {
    const tool = builtinToolById(parsed.id);
    if (!tool) return null;
    return { activeView: tool.view, ...(tool.webPanelId !== undefined ? { webPanelId: tool.webPanelId } : {}) };
  }
  if (parsed.kind === "web") return { activeView: "web-panel", webPanelId: parsed.id };
  return null;
}

export function workspaceOverlayForActiveId(activeId: string): WorkspaceOverlay | undefined {
  const parsed = parseWorkspaceActiveId(activeId);
  if (parsed.kind !== "tool") return undefined;
  return builtinToolById(parsed.id)?.overlay;
}

/**
 * Selects a workspace through the store's single navigation action and opens the global overlay
 * a built-in tool needs (the marketplace overlay / the apps panel). The caller's dispatch is wrapped by
 * the store, which
 * also records the matching membership key.
 */
function openWorkspaceOverlay(overlay: WorkspaceOverlay | undefined, activeId: string, dispatch: (action: Action) => void): void {
  if (overlay === "market") openMarketHub("templates");
  else if (overlay === "plugins") dispatch({ type: "togglePlugins", open: true });
  else if (overlay === "external") {
    const parsed = parseWorkspaceActiveId(activeId);
    const url = parsed.kind === "tool" ? builtinToolById(parsed.id)?.externalUrl : undefined;
    if (url) void openExternalLink(url);
  }
}

export function openWorkspace(activeId: string, dispatch: (action: Action) => void): void {
  const overlay = workspaceOverlayForActiveId(activeId);
  dispatch({ type: "selectWorkspace", id: activeId });
  openWorkspaceOverlay(overlay, activeId, dispatch);
}

export function runWorkspaceRow(row: WorkspaceRow, dispatch: (action: Action) => void): void {
  dispatch(row.action);
  const activeId = row.action.type === "selectWorkspace" ? row.action.id : row.navId;
  openWorkspaceOverlay(row.overlay, activeId, dispatch);
}

/**
 * Membership side effect of an existing navigation action: opening or launching a workbench or a
 * built-in tool makes it a joined workspace entry (idempotent). Pure: the store calls this before
 * reducing, and tests can assert the exact mapping.
 */
export function workspaceMembershipKeyForAction(action: Action): string | null {
  switch (action.type) {
    case "showVideoAssembly": return "tool:video-assembly";
    case "showCanvasWorkflow": return "tool:canvas-workflow";
    case "showTeamMap": return "tool:team-map";
    case "showCloudConsole": return "tool:cloud-console";
    case "showFiles": return "tool:files";
    case "showWebPanel": return action.id === MALL_WEB_PANEL.id ? "tool:mall" : `web:${action.id}`;
    case "showWorkbench": return action.id || null;
    case "openWorkspaceTask": return action.workbenchId || null;
    case "selectWorkspace": {
      const parsed = parseWorkspaceActiveId(action.id);
      if (parsed.kind === "workbench") return parsed.id;
      if (parsed.kind === "tool" || parsed.kind === "web") return action.id;
      return null;
    }
    default: return null;
  }
}