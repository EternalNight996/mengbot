// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BotEditorStore, initialState, reducer, type AppState } from "@/state/store";
import { addWorkspaceMember, resetWorkspaceMembersForTests } from "@/lib/workspace-preferences";
import { SidebarFooterNav } from "./SidebarFooterNav";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  localStorage.clear();
  resetWorkspaceMembersForTests();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  localStorage.clear();
  resetWorkspaceMembersForTests();
});

const renderNav = async (state: Partial<AppState> = {}, density: "comfortable" | "icons" = "comfortable") => {
  const dispatch = vi.fn();
  const value = {
    state: { ...initialState, ...state },
    dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {},
  };
  await act(async () => {
    root.render(createElement(BotEditorStore, { value, children: createElement(SidebarFooterNav, { density }) }));
  });
  return { dispatch, nav: host.querySelector<HTMLButtonElement>('[data-sidebar-nav="tool:ai-voice"]') };
};

describe("AI voice is a built-in workspace tool, not a permanent toolbar row", () => {
  it("is absent from the default MengBot workspace even after it was joined; only MengBot, Automations and Workspace show", async () => {
    addWorkspaceMember("tool:ai-voice");
    const { nav } = await renderNav();
    expect(nav).toBeNull();
    expect([...host.querySelectorAll<HTMLElement>("[data-sidebar-nav]")].map((row) => row.dataset.sidebarNav)).toEqual(["mengbot", "automations", "workspace-hub"]);
  });

  it("is the single active tool row once its workspace is selected, and re-opens through the shared navigation action", async () => {
    addWorkspaceMember("tool:ai-voice");
    const { dispatch, nav } = await renderNav({ activeView: "ai-voice", activeWorkspaceId: "tool:ai-voice" });
    expect(nav).not.toBeNull();
    expect(nav!.textContent).toBe("AI voice");
    expect(nav!.getAttribute("aria-current")).toBe("page");
    expect(nav!.querySelector("svg")).not.toBeNull();
    await act(async () => { nav!.click(); });
    expect(dispatch).toHaveBeenCalledExactlyOnceWith({ type: "selectWorkspace", id: "tool:ai-voice" });
  });

  it("shows the same entry in icons-only density with an aria label", async () => {
    addWorkspaceMember("tool:ai-voice");
    const { nav } = await renderNav({ activeView: "ai-voice", activeWorkspaceId: "tool:ai-voice" }, "icons");
    expect(nav).not.toBeNull();
    expect(nav!.getAttribute("aria-label")).toBe("AI voice");
  });
});

describe("showAiVoice navigation", () => {
  it("switches the main view to ai-voice, records its workspace and clears overlays; showChat returns to the default workspace", () => {
    const busy: AppState = {
      ...initialState, activeView: "chat", selectedId: "atlas",
      settingsOpen: true, computerOpen: true, inspectorOpen: true, activityOpen: true, notificationsOpen: true, appSettingsOpen: true, pluginsOpen: true,
    };
    const next = reducer(busy, { type: "showAiVoice" });
    expect(next.activeView).toBe("ai-voice");
    expect(next.activeWorkspaceId).toBe("tool:ai-voice");
    expect(next.selectedId).toBe("atlas");
    expect(next.settingsOpen).toBe(false);
    expect(next.computerOpen).toBe(false);
    expect(next.inspectorOpen).toBe(false);
    expect(next.activityOpen).toBe(false);
    expect(next.notificationsOpen).toBe(false);
    expect(next.appSettingsOpen).toBe(false);
    expect(next.pluginsOpen).toBe(false);
    const back = reducer(next, { type: "showChat" });
    expect(back.activeView).toBe("chat");
    expect(back.activeWorkspaceId).toBe("mengbot");
  });
});
