// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CloudFilesState } from "../../electron/cloud-sync.mjs";
import { setLocale } from "@/lib/i18n";
import type { SidebarDensity } from "@/lib/sidebar-preferences";
import { addWorkspaceMember, resetWorkspaceMembersForTests } from "@/lib/workspace-preferences";
import { BotEditorStore, initialState, type AppState, type useStore } from "@/state/store";

const mode = vi.hoisted(() => ({ advanced: false }));
vi.mock("@/lib/interface-mode", () => ({ useAdvancedMode: () => mode.advanced, setAdvancedMode: () => {} }));
import { SidebarFooterNav } from "./SidebarFooterNav";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const files = (phase: CloudFilesState["phase"]): CloudFilesState =>
  ({ phase, lastSyncedAt: null, disk: null, shared: [], outputs: { enabled: false, dir: "", folders: 0, problem: null } });
let host: HTMLDivElement, root: Root, emit: (state: CloudFilesState) => void;
const dispatch = vi.fn(), off = vi.fn();
function bridge(phase: CloudFilesState["phase"]) {
  window.ogb = { cloudAccount: { files: { state: vi.fn().mockResolvedValue(files(phase)), onState: (callback: typeof emit) => { emit = callback; return off; } } } } as unknown as typeof window.ogb;
}
/** Cloud files joined and selected: the workspace where the Files built-in tool row is its own only entry. */
const filesWorkspace: Partial<AppState> = { activeView: "files", activeWorkspaceId: "tool:files" };
async function render(density: SidebarDensity = "comfortable", state: Partial<AppState> = {}, rail = false) {
  const store = { state: { ...initialState, ...state }, dispatch } as unknown as ReturnType<typeof useStore>;
  act(() => root.unmount());
  root = createRoot(host);
  await act(async () => root.render(createElement(BotEditorStore, { value: store, children: createElement(SidebarFooterNav, { density, rail }) })));
}
const row = () => host.querySelector<HTMLButtonElement>('[data-sidebar-nav="tool:files"]');

beforeEach(() => {
  setLocale("en");
  mode.advanced = false; dispatch.mockReset(); off.mockReset();
  localStorage.clear(); resetWorkspaceMembersForTests();
  addWorkspaceMember("tool:files");
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); delete window.ogb; localStorage.clear(); resetWorkspaceMembersForTests(); });

it("keeps Files off the rail even when joined and ready: the rail switches through its compact top switcher", async () => {
  bridge("idle");
  await render("icons", filesWorkspace, true);
  expect(row()).toBeNull();
});

it("shows the joined Files tool in the icons density once My Cloud is Ready, active and re-selectable", async () => {
  bridge("idle");
  await render("icons", filesWorkspace);
  expect(row()!.getAttribute("aria-label")).toBe("Files");
  expect(row()!.getAttribute("aria-current")).toBe("page");
  await act(async () => row()!.click());
  expect(dispatch).toHaveBeenCalledWith({ type: "selectWorkspace", id: "tool:files" });
});

it("never lists Files while My Cloud is not Ready, shows it when main reports Ready and hides it again otherwise", async () => {
  bridge("unavailable");
  await render("comfortable", filesWorkspace);
  expect(row()).toBeNull();
  // Unavailable means the workspace falls back to the default workspace, which draws no rows at all.
  expect([...host.querySelectorAll<HTMLElement>("[data-sidebar-nav]")].map((node) => node.dataset.sidebarNav)).toEqual([]);
  expect(host.innerHTML).not.toContain('data-sidebar-nav="files"');
  expect(host.innerHTML).not.toContain('data-sidebar-nav="automations"');
  await act(async () => emit(files("syncing")));
  expect(row()).toBeTruthy();
  await act(async () => emit(files("unavailable")));
  expect(row()).toBeNull();
  delete window.ogb;
  await render("comfortable", filesWorkspace);
  expect(row()).toBeNull();
});

it("keeps the joined Files tool while signed out or offline, so the page can say what to do", async () => {
  bridge("signed-out");
  await render("comfortable", filesWorkspace);
  expect(row()).toBeTruthy();
  await act(async () => emit(files("offline")));
  expect(row()).toBeTruthy();
});

it("shows Files as the selected tool's own row with no old toolbar around it, and unsubscribes on unmount", async () => {
  bridge("idle");
  await render("comfortable", filesWorkspace);
  expect([...host.querySelectorAll<HTMLElement>("[data-sidebar-nav]")].map((node) => node.dataset.sidebarNav)).toEqual(["tool:files"]);
  expect(host.innerHTML).not.toContain('data-sidebar-nav="team-map"');
  expect(row()!.getAttribute("aria-current")).toBe("page");
  act(() => root.unmount());
  expect(off).toHaveBeenCalledOnce();
});
