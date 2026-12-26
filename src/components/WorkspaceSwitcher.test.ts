// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createOfficialWorkbenchPackages, type WorkbenchPackage } from "../../shared/workbench/index.ts";
import { setLocale } from "@/lib/i18n";
import { workbenchForDisplay } from "@/lib/workbench-host";
import type { WorkbenchCatalogEntry, WorkbenchCatalogSnapshot } from "@/lib/workbench-catalog";
import type { WorkbenchPrefsSnapshot } from "@/lib/workbench-api";
import { addWorkspaceMember, isWorkspaceMember, resetWorkspaceMembersForTests } from "@/lib/workspace-preferences";

const fixture = vi.hoisted(() => ({
  dispatch: vi.fn(),
  openHub: vi.fn(),
  state: { activeWorkspaceId: "mengbot", activeView: "chat", workbenchFocus: { view: "gallery" } } as Record<string, unknown>,
  catalog: { status: "ready", entries: [], error: null, refreshing: false } as WorkbenchCatalogSnapshot,
  prefs: { status: "ready", enabled: {}, pending: {}, error: null } as WorkbenchPrefsSnapshot,
  panels: [] as Array<{ id: string; name: string; url: string }>,
  filesReady: false,
}));
vi.mock("@/state/store", () => ({ useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch }) }));
vi.mock("@/lib/market-hub", () => ({
  openMarketHub: fixture.openHub,
  closeMarketHub: () => {},
  selectMarketHubTab: () => {},
  useMarketHub: () => ({ open: false, tab: "templates" }),
}));
vi.mock("@/lib/workbench-catalog", () => ({ useWorkbenchCatalog: () => fixture.catalog }));
vi.mock("@/lib/workbench-api", () => ({ useWorkbenchPrefs: () => fixture.prefs }));
vi.mock("@/lib/web-panel-preferences", () => ({ useWebPanels: () => fixture.panels }));
vi.mock("@/lib/cloud-files", () => ({ useCloudFilesReady: () => fixture.filesReady }));

import { WorkspaceSwitcher } from "./WorkspaceSwitcher";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const OFFICIAL = createOfficialWorkbenchPackages((key) => key)[0] as WorkbenchPackage;
const OFFICIAL_ID = "official-short-video";
const OFFICIAL_ENTRY: WorkbenchCatalogEntry = { origin: "builtin", active: true, manifest: OFFICIAL };
const OFFICIAL_NAME = workbenchForDisplay(OFFICIAL, "builtin").name;

let host: HTMLDivElement;
let root: Root;

async function mount(element = createElement(WorkspaceSwitcher)): Promise<void> {
  await act(async () => { root.render(element); });
}
const trigger = () => host.querySelector<HTMLButtonElement>("[data-workspace-switcher]")!;
const menu = () => document.querySelector<HTMLElement>("[data-workspace-menu]");
const option = (id: string) => document.querySelector<HTMLElement>(`[data-workspace-option="${id}"]`);
const items = () => [...document.querySelectorAll<HTMLElement>("[data-workspace-item]")].map((node) => node.dataset.workspaceItem);
const click = async (element: Element | null | undefined) => {
  expect(element, "element under test exists").toBeTruthy();
  await act(async () => { element!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
};
const flush = async () => { await act(async () => { for (let i = 0; i < 6; i += 1) await Promise.resolve(); }); };

beforeEach(() => {
  setLocale("en");
  localStorage.clear();
  resetWorkspaceMembersForTests();
  fixture.dispatch.mockReset();
  fixture.openHub.mockReset();
  fixture.state = { activeWorkspaceId: "mengbot", activeView: "chat", workbenchFocus: { view: "gallery" } };
  fixture.catalog = { status: "ready", entries: [OFFICIAL_ENTRY], error: null, refreshing: false };
  fixture.prefs = { status: "ready", enabled: {}, pending: {}, error: null };
  fixture.panels = [];
  fixture.filesReady = false;
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  localStorage.clear();
  resetWorkspaceMembersForTests();
  setLocale("en");
});

describe("WorkspaceSwitcher trigger and menu", () => {
  it("shows MengBot工作区 by default with menu ARIA, and opens a portalled menu listing only the default workspace", async () => {
    await mount();
    const button = trigger();
    expect(button.dataset.workspaceSwitcher).toBe("full");
    expect(button.dataset.workspaceActive).toBe("mengbot");
    expect(button.dataset.workspaceState).toBe("ready");
    expect(button.getAttribute("aria-haspopup")).toBe("menu");
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(button.getAttribute("aria-label")).toBe("Switch to: MengBot Home");
    expect(button.textContent).toContain("MengBot Home");
    // The default workspace mark is the official logo image, never the old text initial "M".
    expect(button.textContent).not.toContain("M ");
    const mark = button.querySelector<HTMLElement>('[data-workspace-mark="mengbot"]')!;
    expect(mark).not.toBeNull();
    expect(mark.textContent).toBe("");
    const logo = mark.querySelector<HTMLImageElement>("img")!;
    expect(logo).not.toBeNull();
    expect(logo.getAttribute("src")).toBe("/app-icon.svg");
    expect(logo.getAttribute("alt")).toBe("");
    expect(logo.hasAttribute("draggable")).toBe(true);
    // The trigger shares a narrow top bar with the device switcher: it may shrink and ellipsis instead of painting
    // under its neighbour, while its title/aria label still carry the full workspace name.
    expect(button.className).toContain("min-w-0");
    expect(button.className).toContain("max-w-full");
    expect(button.getAttribute("title")).toBe("MengBot Home");
    const name = button.querySelector<HTMLElement>("[data-workspace-name]")!;
    expect(name.textContent).toBe("MengBot Home");
    expect(name.className).toContain("whitespace-nowrap");
    expect(name.className).toContain("truncate");
    expect(menu()).toBeNull();

    await click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    const popup = menu();
    expect(popup).not.toBeNull();
    expect(popup!.getAttribute("role")).toBe("menu");
    expect(popup!.parentElement).toBe(document.body);
    expect(host.contains(popup)).toBe(false);
    const defaultOption = option("mengbot")!;
    expect(defaultOption.getAttribute("role")).toBe("menuitemradio");
    expect(defaultOption.getAttribute("aria-checked")).toBe("true");
    expect(defaultOption.textContent).toContain("MengBot Home");
    expect(defaultOption.textContent).toContain("Default home");
    expect(items()).toEqual([]);
    expect(popup!.querySelector("[data-workspace-empty]")?.textContent).toContain("No workbenches joined yet");
    expect(popup!.querySelector("[data-workspace-more]")?.textContent).toContain("More workbenches");
    expect(fixture.dispatch).not.toHaveBeenCalled();
  });

  it("closes on Escape and returns focus to the trigger, and on a pointer press outside it", async () => {
    await mount();
    await click(trigger());
    await flush();
    const popup = menu()!;
    await act(async () => { popup.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
    expect(menu()).toBeNull();
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger());

    await click(trigger());
    expect(menu()).not.toBeNull();
    await act(async () => { document.body.dispatchEvent(new Event("pointerdown", { bubbles: true })); });
    expect(menu()).toBeNull();
  });

  it("opens from the keyboard with ArrowDown and moves between menu items with the arrow keys", async () => {
    addWorkspaceMember("tool:team-map");
    addWorkspaceMember("tool:market");
    await mount();
    await act(async () => { trigger().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true })); });
    const popup = menu()!;
    expect(popup).not.toBeNull();
    const first = option("mengbot")!;
    const second = option("tool:team-map")!;
    const press = async (key: string) => { await act(async () => { popup.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); }); };
    second.focus();
    // Every menuitem takes part: each option is followed by its own × remove action.
    await press("ArrowDown");
    expect(document.activeElement).toBe(document.querySelector('[data-workspace-remove="tool:team-map"]'));
    await press("ArrowDown");
    expect(document.activeElement).toBe(option("tool:market"));
    await press("ArrowDown");
    expect(document.activeElement).toBe(document.querySelector('[data-workspace-remove="tool:market"]'));
    await press("ArrowDown");
    expect(document.activeElement).toBe(popup.querySelector('[data-workspace-more]'));
    await press("ArrowDown");
    expect(document.activeElement).toBe(first);
    await press("End");
    expect(document.activeElement).toBe(popup.querySelector('[data-workspace-more]'));
    await press("Home");
    expect(document.activeElement).toBe(first);
    await press("ArrowUp");
    expect(document.activeElement).toBe(popup.querySelector('[data-workspace-more]'));
  });

  it("offers an icon-only compact trigger for the rail/icons density with the same accessible name and menu", async () => {
    await mount(createElement(WorkspaceSwitcher, { variant: "compact" }));
    const button = trigger();
    expect(button.dataset.workspaceSwitcher).toBe("compact");
    expect(button.getAttribute("aria-label")).toBe("Switch to: MengBot Home");
    expect(button.getAttribute("title")).toBe("MengBot Home");
    // Compact keeps only the official logo: no text initial, no workspace name label.
    expect(button.textContent).toBe("");
    expect(button.querySelector("[data-workspace-name]")).toBeNull();
    const compactLogo = button.querySelector<HTMLImageElement>('[data-workspace-mark="mengbot"] img')!;
    expect(compactLogo).not.toBeNull();
    expect(compactLogo.getAttribute("src")).toBe("/app-icon.svg");
    await click(button);
    expect(menu()).not.toBeNull();
    expect(option("mengbot")).not.toBeNull();
  });
});

describe("WorkspaceSwitcher lists joined workspaces live", () => {
  it("adds real workbenches, built-in tools and pinned pages as they join, in membership order, hiding unavailable entries", async () => {
    await mount();
    await click(trigger());
    expect(items()).toEqual([]);

    await act(async () => { addWorkspaceMember(OFFICIAL_ID); addWorkspaceMember("tool:team-map"); addWorkspaceMember("tool:ai-voice"); addWorkspaceMember("web:panel-1"); addWorkspaceMember("tool:files"); addWorkspaceMember("tool:cloud-console"); addWorkspaceMember("missing-workbench"); });
    // tool:ai-voice is Settings now, not a workspace; web:panel-1 is not a stored pinned page yet; Files needs My Cloud files; Cloud console needs an account bridge; missing-workbench is unknown.
    expect(items()).toEqual(["workbench:official-short-video", "tool:team-map"]);

    fixture.panels = [{ id: "panel-1", name: "Fleet board", url: "http://127.0.0.1:7841/" }];
    fixture.filesReady = true;
    await mount();
    expect(items()).toEqual(["workbench:official-short-video", "tool:team-map", "web:panel-1", "tool:files"]);
    expect(option("workbench:official-short-video")!.textContent).toContain(OFFICIAL_NAME);
    expect(option("workbench:official-short-video")!.textContent).toContain("Built-in workbench · Joined");
    expect(option("tool:team-map")!.textContent).toContain("Command center");
    expect(option("tool:team-map")!.textContent).toContain("Built-in tool · Joined");
    // The old AI voice tool key is never listed nor removable as a workspace, even though it lingers in stored membership.
    expect(option("tool:ai-voice")).toBeNull();
    expect(option("web:panel-1")!.textContent).toContain("Fleet board");
    expect(option("web:panel-1")!.textContent).toContain("Pinned page · Joined");
    expect(option("tool:files")!.textContent).toContain("Files");
    expect(menu()!.querySelector("[data-workspace-empty]")).toBeNull();
    expect(document.querySelector('[data-workspace-remove="tool:team-map"]')).not.toBeNull();
    expect(document.querySelector('[data-workspace-remove="tool:ai-voice"]')).toBeNull();
    expect(document.querySelector('[data-workspace-remove="workbench:official-short-video"]')).toBeNull();
    expect(document.querySelector('[data-workspace-remove="official-short-video"]')).not.toBeNull();
  });

  it("hides real workbenches when the host disables them, the catalog is unsettled, or prefs failed — never claiming they are available", async () => {
    addWorkspaceMember(OFFICIAL_ID);
    addWorkspaceMember("tool:team-map");
    fixture.prefs = { ...fixture.prefs, enabled: { [OFFICIAL_ID]: false } };
    await mount();
    await click(trigger());
    expect(items()).toEqual(["tool:team-map"]);
    fixture.prefs = { ...fixture.prefs, enabled: {}, status: "error" };
    await mount();
    expect(items()).toEqual(["tool:team-map"]);
    fixture.prefs = { ...fixture.prefs, status: "ready" };
    fixture.catalog = { ...fixture.catalog, refreshing: true };
    await mount();
    expect(items()).toEqual(["tool:team-map"]);
    fixture.catalog = { ...fixture.catalog, refreshing: false, status: "error" };
    await mount();
    expect(items()).toEqual(["tool:team-map"]);
    expect(menu()!.querySelector("[data-workspace-pending]")).not.toBeNull();
  });
});

describe("WorkspaceSwitcher switching", () => {
  it("selects the default workspace, a real workbench, built-in tools (opening overlays) and pinned pages through the store", async () => {
    addWorkspaceMember(OFFICIAL_ID);
    addWorkspaceMember("tool:team-map");
    addWorkspaceMember("tool:market");
    addWorkspaceMember("web:panel-1");
    fixture.panels = [{ id: "panel-1", name: "Fleet board", url: "http://127.0.0.1:7841/" }];
    await mount();
    await click(trigger());

    await click(option("workbench:official-short-video"));
    expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "selectWorkspace", id: "workbench:official-short-video" });
    expect(menu()).toBeNull();

    await click(trigger());
    await click(option("tool:team-map"));
    expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "selectWorkspace", id: "tool:team-map" });
    expect(fixture.openHub).not.toHaveBeenCalled();

    await click(trigger());
    await click(option("tool:market"));
    expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "selectWorkspace", id: "tool:market" });
    expect(fixture.openHub).toHaveBeenCalledExactlyOnceWith("templates");

    await click(trigger());
    await click(option("web:panel-1"));
    expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "selectWorkspace", id: "web:panel-1" });

    await click(trigger());
    await click(option("mengbot"));
    expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "selectWorkspace", id: "mengbot" });
    expect(fixture.dispatch).toHaveBeenCalledTimes(5);
  });

  it("shows the active joined workspace's name and check mark in the trigger and menu", async () => {
    addWorkspaceMember(OFFICIAL_ID);
    addWorkspaceMember("tool:team-map");
    fixture.state = { activeWorkspaceId: "workbench:official-short-video", activeView: "workbench", workbenchFocus: { view: "home", workbenchId: OFFICIAL_ID } };
    await mount();
    expect(trigger().textContent).toContain(OFFICIAL_NAME);
    expect(trigger().dataset.workspaceActive).toBe("workbench:official-short-video");
    await click(trigger());
    expect(option("workbench:official-short-video")!.getAttribute("aria-checked")).toBe("true");
    expect(option("mengbot")!.getAttribute("aria-checked")).toBe("false");
    expect(option("tool:team-map")!.getAttribute("aria-checked")).toBe("false");

    fixture.state = { activeWorkspaceId: "tool:team-map", activeView: "team-map" };
    await mount();
    expect(trigger().textContent).toContain("Command center");
    expect(option("tool:team-map")!.getAttribute("aria-checked")).toBe("true");
    expect(option("mengbot")!.getAttribute("aria-checked")).toBe("false");
  });

  it("returns to the default workspace hub from More workbenches", async () => {
    await mount();
    await click(trigger());
    await click(menu()!.querySelector('[data-workspace-more]'));
    expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith({ type: "showWorkbenches" });
    expect(menu()).toBeNull();
  });
});

describe("WorkspaceSwitcher removal and fallbacks", () => {
  it("removes a joined tool with its × without navigating, and keeps the menu open", async () => {
    addWorkspaceMember("tool:team-map");
    addWorkspaceMember("tool:market");
    fixture.state = { activeWorkspaceId: "mengbot", activeView: "chat", workbenchFocus: { view: "gallery" } };
    await mount();
    await click(trigger());
    await click(document.querySelector('[data-workspace-remove="tool:team-map"]'));
    expect(isWorkspaceMember("tool:team-map")).toBe(false);
    expect(items()).toEqual(["tool:market"]);
    expect(menu()).not.toBeNull();
    expect(fixture.dispatch).not.toHaveBeenCalled();
  });

  it("returns to the default workspace when the active joined workbench is removed", async () => {
    addWorkspaceMember(OFFICIAL_ID);
    fixture.state = { activeWorkspaceId: "workbench:official-short-video", activeView: "workbench", workbenchFocus: { view: "home", workbenchId: OFFICIAL_ID } };
    await mount();
    await click(trigger());
    expect(trigger().textContent).toContain(OFFICIAL_NAME);
    await click(document.querySelector('[data-workspace-remove="official-short-video"]'));
    expect(isWorkspaceMember(OFFICIAL_ID)).toBe(false);
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "selectWorkspace", id: "mengbot" });
    expect(items()).toEqual([]);
    expect(menu()!.querySelector("[data-workspace-empty]")).not.toBeNull();
  });

  /** A fresh mount: the fallback effect runs once per change of resolved.fallback, as in the real store where the reset changes state. */
  const freshMount = async () => {
    act(() => root.unmount());
    host.remove();
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
    fixture.dispatch.mockReset();
    await mount();
  };

  it("falls back to the default for a disabled active workbench", async () => {
    addWorkspaceMember(OFFICIAL_ID);
    fixture.prefs = { ...fixture.prefs, enabled: { [OFFICIAL_ID]: false } };
    fixture.state = { activeWorkspaceId: "workbench:official-short-video", activeView: "workbench", workbenchFocus: { view: "home", workbenchId: OFFICIAL_ID } };
    await mount();
    expect(trigger().textContent).toContain("MengBot Home");
    expect(trigger().dataset.workspaceActive).toBe("mengbot");
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "selectWorkspace", id: "mengbot" });
  });

  it("falls back to the default for an unknown or removed workbench id", async () => {
    addWorkspaceMember(OFFICIAL_ID);
    fixture.state = { activeWorkspaceId: "workbench:official-gone", activeView: "workbench", workbenchFocus: { view: "home", workbenchId: "official-gone" } };
    await freshMount();
    expect(trigger().textContent).toContain("MengBot Home");
    expect(trigger().dataset.workspaceActive).toBe("mengbot");
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "selectWorkspace", id: "mengbot" });
  });

  it("falls back to the default for a pinned page that was deleted, or a tool that is not joined", async () => {
    fixture.state = { activeWorkspaceId: "web:panel-missing", activeView: "web-panel" };
    await freshMount();
    expect(trigger().textContent).toContain("MengBot Home");
    expect(trigger().dataset.workspaceActive).toBe("mengbot");
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "selectWorkspace", id: "mengbot" });
    fixture.state = { activeWorkspaceId: "tool:team-map", activeView: "team-map" };
    await freshMount();
    expect(trigger().textContent).toContain("MengBot Home");
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "selectWorkspace", id: "mengbot" });
  });

  it("falls back to the default for a stale tool:ai-voice selection, even when the old member key is still stored", async () => {
    addWorkspaceMember("tool:ai-voice");
    fixture.state = { activeWorkspaceId: "tool:ai-voice", activeView: "ai-voice" };
    await freshMount();
    expect(trigger().textContent).toContain("MengBot Home");
    expect(trigger().dataset.workspaceActive).toBe("mengbot");
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "selectWorkspace", id: "mengbot" });
    await click(trigger());
    expect(option("tool:ai-voice")).toBeNull();
    expect(items()).toEqual([]);
  });

  it("keeps a workbench context while the catalog failed: shows its retained name, no reset, hidden from options with a status note", async () => {
    addWorkspaceMember(OFFICIAL_ID);
    fixture.catalog = { status: "error", entries: [OFFICIAL_ENTRY], error: "offline", refreshing: false };
    fixture.state = { activeWorkspaceId: "workbench:official-short-video", activeView: "workbench", workbenchFocus: { view: "home", workbenchId: OFFICIAL_ID } };
    await mount();
    expect(trigger().dataset.workspaceState).toBe("pending");
    expect(trigger().textContent).toContain(OFFICIAL_NAME);
    expect(fixture.dispatch).not.toHaveBeenCalled();
    await click(trigger());
    expect(items()).toEqual([]);
    expect(menu()!.querySelector("[data-workspace-pending]")).not.toBeNull();
    expect(option("mengbot")!.getAttribute("aria-checked")).toBe("false");
  });
});