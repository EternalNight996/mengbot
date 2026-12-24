// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BotEditorStore, initialState, reducer, type AppState } from "@/state/store";
import { SidebarFooterNav } from "./SidebarFooterNav";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const renderNav = async (state: Partial<AppState> = {}) => {
  const dispatch = vi.fn();
  const value = {
    state: { ...initialState, ...state },
    dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {},
  };
  await act(async () => {
    root.render(createElement(BotEditorStore, { value, children: createElement(SidebarFooterNav, { density: "comfortable" }) }));
  });
  return { dispatch, nav: host.querySelector<HTMLButtonElement>('[data-sidebar-nav="ai-voice"]') };
};

describe("AI voice entry in the tools navigation", () => {
  it("is a visible, labelled row that opens the AI voice page", async () => {
    const { dispatch, nav } = await renderNav();
    expect(nav).not.toBeNull();
    expect(nav!.textContent).toBe("AI voice");
    expect(nav!.getAttribute("aria-current")).toBeNull();
    expect(nav!.getAttribute("data-tour")).toBe("nav-ai-voice");
    expect(nav!.querySelector("svg")).not.toBeNull();
    await act(async () => { nav!.click(); });
    expect(dispatch).toHaveBeenCalledExactlyOnceWith({ type: "showAiVoice" });
  });

  it("is marked as the current page while the AI voice page is open", async () => {
    const { nav } = await renderNav({ activeView: "ai-voice" });
    expect(nav?.getAttribute("aria-current")).toBe("page");
  });

  it("shows the same entry in icons-only density", async () => {
    const value = { state: initialState, dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
    await act(async () => {
      root.render(createElement(BotEditorStore, { value, children: createElement(SidebarFooterNav, { density: "icons" }) }));
    });
    const nav = host.querySelector<HTMLButtonElement>('[data-sidebar-nav="ai-voice"]');
    expect(nav).not.toBeNull();
    expect(nav!.getAttribute("aria-label")).toBe("AI voice");
  });
});

describe("showAiVoice navigation", () => {
  it("switches the main view to ai-voice and clears overlays, and showChat returns to chat", () => {
    const busy: AppState = {
      ...initialState, activeView: "chat", selectedId: "atlas",
      settingsOpen: true, computerOpen: true, inspectorOpen: true, activityOpen: true, notificationsOpen: true, appSettingsOpen: true, pluginsOpen: true,
    };
    const next = reducer(busy, { type: "showAiVoice" });
    expect(next.activeView).toBe("ai-voice");
    expect(next.selectedId).toBe("atlas");
    expect(next.settingsOpen).toBe(false);
    expect(next.computerOpen).toBe(false);
    expect(next.inspectorOpen).toBe(false);
    expect(next.activityOpen).toBe(false);
    expect(next.notificationsOpen).toBe(false);
    expect(next.appSettingsOpen).toBe(false);
    expect(next.pluginsOpen).toBe(false);
    expect(reducer(next, { type: "showChat" }).activeView).toBe("chat");
  });
});
