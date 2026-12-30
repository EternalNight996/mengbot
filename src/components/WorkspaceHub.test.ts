// @vitest-environment happy-dom
// The workspace hub: real WorkbenchPage gallery upgraded with joined workspaces, the built-ins migrated
// from the old toolbar, pinned custom pages, membership and the workbench market entry.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { WorkbenchPrefsSnapshot } from "@/lib/workbench-api";
import type { WorkbenchCatalogEntry } from "@/lib/workbench-catalog";
import { createOfficialWorkbenchPackages, type WorkbenchPackage } from "../../shared/workbench/index.ts";
import { addWorkspaceMember, isWorkspaceMember, resetWorkspaceMembersForTests } from "@/lib/workspace-preferences";

const fixture = vi.hoisted(() => ({
  dispatch: vi.fn(),
  openHub: vi.fn(),
  state: {} as Record<string, unknown>,
  panels: [] as Array<{ id: string; name: string; url: string }>,
  filesReady: false,
  catalogAnswer: { value: { workbenches: [] } } as { value?: unknown; error?: unknown },
}));
const apiMock = vi.hoisted(() => vi.fn());
const host = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const api = {
    prefs: { status: "ready", enabled: {}, pending: {}, error: null } as WorkbenchPrefsSnapshot,
    load: vi.fn(() => Promise.resolve()),
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    snapshot: () => api.prefs,
    setPrefs(next: WorkbenchPrefsSnapshot) { api.prefs = next; for (const listener of listeners) listener(); },
  };
  return api;
});

vi.mock("@/state/store", () => ({ useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch }) }));
vi.mock("@/lib/market-hub", () => ({
  openMarketHub: fixture.openHub,
  closeMarketHub: () => {},
  selectMarketHubTab: () => {},
  useMarketHub: () => ({ open: false, tab: "templates" }),
}));
vi.mock("@/lib/web-panel-preferences", () => ({ useWebPanels: () => fixture.panels }));
vi.mock("@/lib/cloud-files", () => ({ useCloudFilesReady: () => fixture.filesReady }));
vi.mock("@/state/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/state/api")>();
  return { ...actual, api: apiMock };
});
vi.mock("@/lib/workbench-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/workbench-api")>();
  return { ...actual, loadWorkbenchPrefs: host.load, setWorkbenchEnabled: vi.fn(), subscribeWorkbenchPrefs: host.subscribe, workbenchPrefsSnapshot: host.snapshot };
});
vi.mock("./WorkbenchProjects", async () => {
  const React = await import("react");
  return { WorkbenchProjects: () => React.createElement("div", { "data-projects-stub": "" }) };
});

import { resetWorkbenchCatalogForTests } from "@/lib/workbench-catalog";
import { WorkbenchPage } from "./WorkbenchPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const OFFICIAL = createOfficialWorkbenchPackages((key) => key)[0] as WorkbenchPackage;
const OFFICIAL_ID = OFFICIAL.id;
const OFFICIAL_ENTRY: WorkbenchCatalogEntry = { origin: "builtin", active: true, manifest: OFFICIAL };
const ALL_TOOL_KEYS = ["tool:video-assembly", "tool:coding-dev", "tool:video-workflow", "tool:memory-eternal", "tool:automations", "tool:mall", "tool:team-map", "tool:cloud-console", "tool:market", "tool:files", "tool:apps"];
const FLEET = { id: "panel-1", name: "Fleet board", url: "http://127.0.0.1:7841/" };

let hostEl: HTMLDivElement;
let root: Root;

async function flush(): Promise<void> {
  await act(async () => { for (let i = 0; i < 16; i += 1) await Promise.resolve(); });
}
async function mount(): Promise<void> {
  await act(async () => { root.render(createElement(WorkbenchPage)); });
  await flush();
}
async function remount(): Promise<void> {
  act(() => root.unmount());
  resetWorkbenchCatalogForTests();
  hostEl.remove();
  hostEl = document.body.appendChild(document.createElement("div"));
  root = createRoot(hostEl);
  await mount();
}
const q = <T extends Element = HTMLElement>(selector: string): T | null => document.querySelector<T>(selector);
const qa = <T extends Element = HTMLElement>(selector: string): T[] => [...document.querySelectorAll<T>(selector)];
async function click(element: Element | null | undefined): Promise<void> {
  expect(element, "element under test exists").toBeTruthy();
  await act(async () => { element!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
  await flush();
}
const toolCard = (key: string) => q(`[data-workspace-tool-card="${key}"]`);

beforeEach(() => {
  resetWorkspaceMembersForTests();
  localStorage.clear();
  fixture.dispatch.mockReset();
  fixture.openHub.mockReset();
  fixture.state = { workbenchFocus: { view: "gallery" }, bots: [], deletingBots: {}, selectedId: "", activeView: "workbench", activeWorkspaceId: "mengbot" };
  fixture.panels = [];
  fixture.filesReady = false;
  fixture.catalogAnswer = { value: { workbenches: [OFFICIAL_ENTRY] } };
  host.setPrefs({ status: "ready", enabled: {}, pending: {}, error: null });
  resetWorkbenchCatalogForTests();
  apiMock.mockReset();
  apiMock.mockImplementation((path: string) => {
    if (path === "/api/workbenches") return "error" in fixture.catalogAnswer ? Promise.reject(fixture.catalogAnswer.error) : Promise.resolve(fixture.catalogAnswer.value);
    return Promise.reject(new Error(`unexpected api call ${path}`));
  });
  (window as unknown as { ogb?: unknown }).ogb = { cloudAccount: {} };
  hostEl = document.body.appendChild(document.createElement("div"));
  root = createRoot(hostEl);
});
afterEach(() => {
  act(() => root.unmount());
  hostEl.remove();
  document.body.innerHTML = "";
  delete (window as unknown as { ogb?: unknown }).ogb;
  localStorage.clear();
  resetWorkspaceMembersForTests();
});

describe("the workspace hub page", () => {
  it("titles the page 工作空间 with joined, all-workbenches and built-in sections, keeping the real gallery controls", async () => {
    await mount();
    expect(q("[data-workspace-hub]")).not.toBeNull();
    expect(q("h1")?.textContent).toBe("Workbench hub");
    expect(q("[data-workspace-hub]")?.textContent).toContain("Every tool comes from a workbench");
    // Joined section starts honest and empty: the bundled, enabled workbench is still not joined.
    expect(q("[data-workspace-hub-mine-empty]")).not.toBeNull();
    expect(q("[data-workspace-joined-count]")?.textContent).toBe("0 joined");
    expect(qa("[data-workspace-joined-item]")).toHaveLength(0);
    // The real catalog card keeps its existing gallery attributes, EnabledSwitch and Enter action.
    const card = q("[data-workbench-card='official-short-video']")!;
    expect(card).not.toBeNull();
    expect(card.getAttribute("data-workbench-added")).toBe("false");
    expect(card.querySelector("[data-workbench-toggle]")).not.toBeNull();
    expect(card.querySelector("[data-workbench-open]")?.textContent).toBe("Open");
    expect(card.querySelector("[data-workbench-join]")?.textContent).toBe("Add to workbench list");
    // Add-more card opens the existing market on its workbenches shelf.
    expect(q("[data-workspace-add-more]")).not.toBeNull();
    await click(q("[data-workspace-open-market]"));
    expect(fixture.openHub).toHaveBeenCalledExactlyOnceWith("workbenches");
    expect(q("h1")?.textContent).toBe("Workbench hub");
  });

  it("lists all built-in tools available under current conditions plus every pinned page, never duplicating the mall", async () => {
    fixture.panels = [FLEET];
    await mount();
    expect(qa("[data-workspace-tool-card]").map((card) => card.dataset.workspaceToolCard)).toEqual([...ALL_TOOL_KEYS.filter((key) => key !== "tool:files"), "web:panel-1"]);
    // Coding and video workflow are built-in cards right after video assembly, enterable from the hub.
    expect(toolCard("tool:coding-dev")?.textContent).toContain("Coding");
    expect(toolCard("tool:coding-dev")?.querySelector("[data-workspace-tool-open]")).not.toBeNull();
    expect(toolCard("tool:video-workflow")?.textContent).toContain("Video workflow");
    expect(toolCard("tool:video-workflow")?.querySelector("[data-workspace-tool-open]")).not.toBeNull();
    // The new local video assembly workbench is the first built-in card and is enterable from the hub.
    expect(toolCard("tool:video-assembly")?.textContent).toContain("Video assembly workbench");
    expect(toolCard("tool:video-assembly")?.querySelector("[data-workspace-tool-open]")).not.toBeNull();
    // memory-eternal joins the hub as a built-in tool right after video assembly and opens the local memory panel.
    expect(toolCard("tool:memory-eternal")?.textContent).toContain("Memory Eternal");
    expect(toolCard("tool:memory-eternal")?.textContent).toContain("Long-term memory · Memory Eternal");
    expect(toolCard("tool:memory-eternal")?.textContent).toContain("Built-in tool");
    expect(toolCard("tool:memory-eternal")?.getAttribute("data-workspace-tool-added")).toBe("false");
    expect(toolCard("tool:memory-eternal")?.querySelector('[data-workspace-tool-join="tool:memory-eternal"]')).not.toBeNull();
    expect(toolCard("tool:memory-eternal")?.querySelector('[data-workspace-tool-open="tool:memory-eternal"]')).not.toBeNull();
    // Automations migrated from the removed default-workspace row into the first built-in hub tool.
    expect(toolCard("tool:automations")?.textContent).toContain("Automations");
    expect(toolCard("tool:automations")?.textContent).toContain("Scheduled tasks, triggers and run history.");
    expect(toolCard("tool:automations")?.textContent).toContain("Built-in tool");
    expect(toolCard("tool:automations")?.querySelector("[data-workspace-tool-join]")).not.toBeNull();
    expect(toolCard("automations")).toBeNull();
    expect(toolCard("tool:team-map")?.textContent).toContain("Command center");
    expect(toolCard("tool:team-map")?.textContent).toContain("See teams, groups, bots and computers at a glance.");
    expect(toolCard("tool:team-map")?.textContent).toContain("Built-in tool");
    // AI voice is a Settings page now, never a built-in tool card in the workspace hub.
    expect(toolCard("tool:ai-voice")).toBeNull();
    // Removed entries: Doubao Work (web) and canvas workflows never appear in the hub.
    expect(toolCard("tool:doubao-work")).toBeNull();
    expect(toolCard("tool:canvas-workflow")).toBeNull();
    expect(q("[data-workspace-hub]")?.textContent).not.toContain("Doubao Work");
    expect(q("[data-workspace-hub]")?.textContent).not.toContain("Canvas workflows");
    expect(q("[data-workspace-hub]")?.textContent).not.toContain("AI voice");
    // Files needs My Cloud files to be ready.
    expect(toolCard("tool:files")).toBeNull();
    fixture.filesReady = true;
    await mount();
    expect(toolCard("tool:files")).not.toBeNull();
    expect(toolCard("tool:files")?.textContent).toContain("Files");
    expect(toolCard("web:panel-1")?.textContent).toContain("Fleet board");
    expect(toolCard("web:panel-1")?.textContent).toContain("Pinned page");
    expect(q('[data-workspace-tool-card="web:mall"]')).toBeNull();
    // Without a Cloud account bridge the Cloud console disappears; every other built-in stays.
    delete (window as unknown as { ogb?: unknown }).ogb;
    await mount();
    expect(toolCard("tool:cloud-console")).toBeNull();
    expect(toolCard("tool:files")).not.toBeNull();
    expect(toolCard("tool:team-map")).not.toBeNull();
    expect(toolCard("tool:ai-voice")).toBeNull();
  });

  it("joins and leaves a real workbench without uninstalling or disabling it, and Enter joins then opens it", async () => {
    await mount();
    await click(q('[data-workbench-join="official-short-video"]'));
    expect(isWorkspaceMember(OFFICIAL_ID)).toBe(true);
    expect(q("[data-workspace-joined-item='workbench:official-short-video']")).not.toBeNull();
    expect(q("[data-workspace-joined-item='workbench:official-short-video']")?.getAttribute("data-workspace-joined-kind")).toBe("workbench");
    expect(q("[data-workspace-joined-count]")?.textContent).toBe("1 joined");
    expect(q("[data-workspace-hub-mine-empty]")).toBeNull();
    expect(q("[data-workbench-card='official-short-video']")?.getAttribute("data-workbench-added")).toBe("true");
    expect(q('[data-workbench-join="official-short-video"]')?.textContent).toBe("Remove from workbench list");
    expect(host.prefs.enabled[OFFICIAL_ID]).toBeUndefined();
    expect(fixture.dispatch).not.toHaveBeenCalled();

    // Removing membership only: the host catalog card and its switch are still there.
    await click(q('[data-workbench-join="official-short-video"]'));
    expect(isWorkspaceMember(OFFICIAL_ID)).toBe(false);
    expect(q("[data-workspace-joined-item='workbench:official-short-video']")).toBeNull();
    expect(q("[data-workbench-card='official-short-video']")).not.toBeNull();
    expect(q("[data-workbench-card='official-short-video'] [data-workbench-toggle]")).not.toBeNull();
    expect(q("[data-workspace-hub-mine-empty]")).not.toBeNull();

    // Enter from the gallery card joins too and opens the existing workbench home.
    await click(q('[data-workbench-card="official-short-video"] [data-workbench-open]'));
    expect(isWorkspaceMember(OFFICIAL_ID)).toBe(true);
    expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith({ type: "showWorkbench", id: OFFICIAL_ID });
    expect(q("[data-workspace-joined-item='workbench:official-short-video']")).not.toBeNull();
  });

  it("removing a joined workbench from the joined card, or a built-in tool from its card, keeps the host state intact", async () => {
    addWorkspaceMember(OFFICIAL_ID);
    addWorkspaceMember("tool:team-map");
    await mount();
    expect(qa("[data-workspace-joined-item]").map((item) => item.getAttribute("data-workspace-joined-item"))).toEqual(["workbench:official-short-video", "tool:team-map"]);
    expect(q("[data-workspace-joined-count]")?.textContent).toBe("2 joined");
    // Built-in card already joined: shows Enter + Remove (not Add).
    expect(toolCard("tool:team-map")?.getAttribute("data-workspace-tool-added")).toBe("true");
    expect(toolCard("tool:team-map")?.querySelector("[data-workspace-tool-join]")).toBeNull();
    expect(toolCard("tool:team-map")?.querySelector("[data-workspace-tool-leave]")).not.toBeNull();
    expect(toolCard("tool:market")?.getAttribute("data-workspace-tool-added")).toBe("false");

    await click(q('[data-workspace-leave="official-short-video"]'));
    expect(isWorkspaceMember(OFFICIAL_ID)).toBe(false);
    expect(q("[data-workspace-joined-item='workbench:official-short-video']")).toBeNull();
    expect(q("[data-workbench-card='official-short-video']")).not.toBeNull();
    expect(fixture.dispatch).not.toHaveBeenCalled();

    await click(toolCard("tool:team-map")?.querySelector("[data-workspace-tool-leave]"));
    expect(isWorkspaceMember("tool:team-map")).toBe(false);
    expect(qa("[data-workspace-joined-item]")).toHaveLength(0);
    expect(toolCard("tool:team-map")?.getAttribute("data-workspace-tool-added")).toBe("false");
    expect(toolCard("tool:team-map")?.querySelector("[data-workspace-tool-join]")).not.toBeNull();
    expect(host.prefs.status).toBe("ready");
    expect(fixture.dispatch).not.toHaveBeenCalled();
  });

  it("lets every built-in tool and pinned page be joined and removed from its hub card", async () => {
    fixture.filesReady = true;
    fixture.panels = [FLEET];
    await mount();
    const keys = [...ALL_TOOL_KEYS, "web:panel-1"];
    expect(qa("[data-workspace-tool-card]").map((card) => card.dataset.workspaceToolCard)).toEqual(keys);
    for (const key of keys) {
      const activeId = key;
      await click(toolCard(key)?.querySelector(`[data-workspace-tool-join="${key}"]`));
      expect(isWorkspaceMember(key), key).toBe(true);
      expect(toolCard(key)?.getAttribute("data-workspace-tool-added"), key).toBe("true");
      expect(q(`[data-workspace-joined-item="${activeId}"]`), key).not.toBeNull();
      await click(toolCard(key)?.querySelector(`[data-workspace-tool-leave="${key}"]`));
      expect(isWorkspaceMember(key), key).toBe(false);
      expect(toolCard(key)?.getAttribute("data-workspace-tool-added"), key).toBe("false");
      expect(q(`[data-workspace-joined-item="${activeId}"]`), key).toBeNull();
    }
    expect(fixture.dispatch).not.toHaveBeenCalled();
  });

  it("opens each built-in tool from its hub card through the existing action mapping, and reopens overlays", async () => {
    fixture.filesReady = true;
    fixture.panels = [FLEET];
    await mount();
    for (const key of [...ALL_TOOL_KEYS, "web:panel-1"]) {
      fixture.dispatch.mockReset();
      fixture.openHub.mockReset();
      const button = toolCard(key)?.querySelector(`[data-workspace-tool-open="${key}"]`);
      expect(button, key).toBeTruthy();
      await click(button);
      const calls = fixture.dispatch.mock.calls.map((call) => call[0]);
      if (key === "tool:apps") {
        expect(calls, key).toEqual([{ type: "selectWorkspace", id: "tool:apps" }, { type: "togglePlugins", open: true }]);
        expect(fixture.openHub).not.toHaveBeenCalled();
      } else if (key === "tool:market") {
        expect(calls, key).toEqual([{ type: "selectWorkspace", id: "tool:market" }]);
        expect(fixture.openHub).toHaveBeenCalledExactlyOnceWith("templates");
      } else {
        expect(calls, key).toEqual([{ type: "selectWorkspace", id: key }]);
        expect(fixture.openHub).not.toHaveBeenCalled();
      }
    }
    // Enter on an already-joined tool row (joined section) uses the same mapping.
    addWorkspaceMember("tool:team-map");
    await mount();
    fixture.dispatch.mockReset();
    await click(q('[data-workspace-enter="tool:team-map"]'));
    expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith({ type: "selectWorkspace", id: "tool:team-map" });
  });
});

describe("the workspace hub stays usable when the host has nothing or fails", () => {
  it("shows the honest empty gallery state, yet still offers Add more workbenches and every built-in tool", async () => {
    fixture.catalogAnswer = { value: { workbenches: [] } };
    await remount();
    expect(q("[data-workbench-empty]")).not.toBeNull();
    expect(q("[data-workspace-add-more]")).not.toBeNull();
    expect(qa("[data-workbench-card]")).toHaveLength(0);
    expect(toolCard("tool:team-map")).not.toBeNull();
    expect(toolCard("tool:market")).not.toBeNull();
    expect(toolCard("tool:ai-voice")).toBeNull();
    await click(toolCard("tool:team-map")?.querySelector('[data-workspace-tool-join="tool:team-map"]'));
    expect(isWorkspaceMember("tool:team-map")).toBe(true);
    expect(q("[data-workspace-joined-item='tool:team-map']")).not.toBeNull();
  });

  it("shows the catalog failure with retry while built-in tools and their actions keep working", async () => {
    fixture.catalogAnswer = { error: new Error("offline") };
    await remount();
    expect(q("[data-workbench-catalog-error]")).not.toBeNull();
    expect(toolCard("tool:team-map")).not.toBeNull();
    await click(toolCard("tool:automations")?.querySelector('[data-workspace-tool-open="tool:automations"]'));
    expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith({ type: "selectWorkspace", id: "tool:automations" });
    await click(toolCard("tool:team-map")?.querySelector('[data-workspace-tool-join="tool:team-map"]'));
    expect(isWorkspaceMember("tool:team-map")).toBe(true);
  });

  it("keeps built-in tools and pinned pages joined even when host switches failed to load", async () => {
    fixture.catalogAnswer = { value: { workbenches: [OFFICIAL_ENTRY] } };
    host.setPrefs({ status: "error", enabled: {}, pending: {}, error: "boom" });
    addWorkspaceMember("tool:team-map");
    // A lingering key from when AI voice was a tool is ignored: it never becomes a joined item or card.
    addWorkspaceMember("tool:ai-voice");
    await mount();
    expect(q("[data-workbench-prefs-error]")).not.toBeNull();
    expect(q("[data-workspace-joined-item='tool:team-map']")).not.toBeNull();
    expect(q("[data-workspace-joined-item='tool:ai-voice']")).toBeNull();
    expect(q("[data-workspace-joined-item='workbench:official-short-video']")).toBeNull();
    expect(toolCard("tool:team-map")?.querySelector("[data-workspace-tool-open]")).not.toBeNull();
    expect(toolCard("tool:ai-voice")).toBeNull();
    expect(q("[data-workbench-card='official-short-video']")?.getAttribute("data-workbench-added")).toBe("false");
  });
});