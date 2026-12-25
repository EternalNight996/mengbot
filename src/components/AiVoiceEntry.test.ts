// @vitest-environment happy-dom
// AI voice has no standalone surface any more: not a workspace tool and not a Settings section. Call voice and
// read-aloud settings live in Call settings (LiveRoleDialog); this suite keeps the absence checks and the legacy
// showAiVoice route, which now lands on Settings → AI.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale, t } from "@/lib/i18n";
import { BotEditorStore, initialState, reducer, type AppState } from "@/state/store";
import { addWorkspaceMember, isWorkspaceMember, resetWorkspaceMembersForTests } from "@/lib/workspace-preferences";
import {
  builtinToolById,
  workspaceHubToolEntries,
  workspaceMembershipKeyForAction,
  workspaceOptions,
} from "@/lib/workspace-entries";
import { SIMPLE_PAGES, SECTIONS } from "./SettingsModal";
import { SidebarFooterNav } from "./SidebarFooterNav";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  localStorage.clear();
  resetWorkspaceMembersForTests();
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  localStorage.clear();
  resetWorkspaceMembersForTests();
  setLocale("en");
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
  return { dispatch };
};
const navIds = () => [...host.querySelectorAll<HTMLElement>("[data-sidebar-nav]")].map((row) => row.dataset.sidebarNav);

describe("AI voice is not a workspace tool", () => {
  it.each(["comfortable", "icons"] as const)("is absent from the default MengBot workspace even after the old member key was joined (density: %s)", async (density) => {
    addWorkspaceMember("tool:ai-voice");
    await renderNav({}, density);
    expect(navIds()).toEqual([]);
    expect(host.querySelector('[data-sidebar-nav="tool:ai-voice"]')).toBeNull();
    expect(host.textContent).not.toContain("AI voice");
    expect(host.textContent).not.toContain("Automations");
  });

  it.each(["comfortable", "icons"] as const)("falls back to the empty default tools nav for a stale tool:ai-voice selection instead of showing a tool row (density: %s)", async (density) => {
    addWorkspaceMember("tool:ai-voice");
    await renderNav({ activeView: "ai-voice" as AppState["activeView"], activeWorkspaceId: "tool:ai-voice" }, density);
    expect(navIds()).toEqual([]);
    expect(host.querySelector('[data-sidebar-nav="tool:ai-voice"]')).toBeNull();
    expect(host.textContent).not.toContain("AI voice");
  });

  it("never appears in the workspace options or the built-in tool entries of the hub, even when the old key lingers in membership", () => {
    const options = workspaceOptions({
      members: ["tool:ai-voice", "tool:team-map"],
      catalog: { status: "ready", entries: [], error: null, refreshing: false },
      prefs: { status: "ready", enabled: {} },
      webPanels: [],
      availability: { cloudConsole: true, filesReady: true },
    });
    expect(options.map((option) => option.activeId)).toEqual(["tool:team-map"]);
    expect(options.some((option) => option.name === "AI voice")).toBe(false);
    const entries = workspaceHubToolEntries({ webPanels: [], availability: { cloudConsole: true, filesReady: true } });
    expect(entries.map((entry) => entry.memberKey)).toEqual(["tool:video-assembly", "tool:automations", "tool:mall", "tool:canvas-workflow", "tool:team-map", "tool:cloud-console", "tool:market", "tool:files", "tool:apps", "tool:doubao-work"]);
    expect(entries.some((entry) => entry.activeId === "tool:ai-voice" || entry.name === "AI voice")).toBe(false);
    expect(builtinToolById("ai-voice")).toBeUndefined();
  });
});

describe("AI voice is not a Settings section", () => {
  it("is gone from SECTIONS and SIMPLE_PAGES, leaving AI and Skills in the AI group and six Simple pages", () => {
    expect(SECTIONS.some((entry) => entry.id === "aiVoice")).toBe(false);
    expect(SECTIONS.filter((entry) => entry.group === "ai").map((entry) => entry.id)).toEqual(["ai", "skills"]);
    expect(SIMPLE_PAGES.map((page) => page.id)).toEqual(["general", "botAccess", "ai", "computer", "usage", "cloud", "updates"]);
    for (const page of SIMPLE_PAGES) expect(page.sections, page.id).not.toContain("aiVoice");
  });

  it("keeps the AI page as the settings search home for voice and call words", () => {
    const aiSection = SECTIONS.find((entry) => entry.id === "ai")!;
    const aiPage = SIMPLE_PAGES.find((page) => page.id === "ai")!;
    const sectionWords = [t(aiSection.labelKey), ...aiSection.keywords].map((part) => part.toLowerCase());
    const pageWords = [t(aiPage.labelKey), ...aiPage.keywords ?? []].map((part) => part.toLowerCase());
    for (const word of ["voice", "calls"]) expect(sectionWords, word).toContain(word);
    for (const word of ["voice", "call"]) expect(pageWords, word).toContain(word);
  });

  it("localizes the Call settings read-aloud tab in every updated pack while AI voice labels are gone", () => {
    setLocale("zh");
    expect(t("call.settings.tab.read")).toBe("朗读配置");
    expect(t("call.settings.read.sameAsPage")).toContain("朗读用的语音服务、模型和音色");
    setLocale("zh-tw");
    expect(t("call.settings.tab.read")).toBe("朗讀設定");
    expect(t("call.settings.read.sameAsPage")).toContain("朗讀用的語音服務、模型和音色");
    setLocale("en");
    expect(t("call.settings.tab.read")).toBe("Read aloud");
    expect(t("call.settings.read.sameAsPage")).toContain("voice engine, model and voice used to read aloud");
  });
});

describe("legacy showAiVoice navigation", () => {
  it("opens Settings on the AI page without switching workspace, view or bot, and closes every other overlay", () => {
    const busy: AppState = {
      ...initialState, activeView: "workbench", activeWorkspaceId: "workbench:official-short-video", selectedId: "atlas",
      workbenchFocus: { view: "home", workbenchId: "official-short-video" }, filesSuggest: ["a.md"],
      settingsOpen: true, computerOpen: true, inspectorOpen: true, activityOpen: true, notificationsOpen: true, appSettingsOpen: false, pluginsOpen: true,
    };
    const next = reducer(busy, { type: "showAiVoice" });
    expect(next.appSettingsOpen).toBe(true);
    expect(next.appSettingsSection).toBe("ai");
    expect(next.activeView).toBe("workbench");
    expect(next.activeWorkspaceId).toBe("workbench:official-short-video");
    expect(next.workbenchFocus).toEqual(busy.workbenchFocus);
    expect(next.selectedId).toBe("atlas");
    expect(next.filesSuggest).toBeNull();
    for (const flag of ["settingsOpen", "computerOpen", "inspectorOpen", "activityOpen", "notificationsOpen", "pluginsOpen"] as const) expect(next[flag], flag).toBe(false);
  });

  it("lands on Settings → AI from the fresh default state and leaves the default workspace in place", () => {
    const next = reducer(initialState, { type: "showAiVoice" });
    expect(next).toMatchObject({ appSettingsOpen: true, appSettingsSection: "ai", activeWorkspaceId: "mengbot", activeView: "chat", selectedId: initialState.selectedId });
  });

  it("has no workspace membership key, so the store wrapper never joins it as a workspace tool", () => {
    const key = workspaceMembershipKeyForAction({ type: "showAiVoice" });
    expect(key).toBeNull();
    // Mirror the store wrapper: only a non-null key is recorded.
    if (key) addWorkspaceMember(key);
    expect(isWorkspaceMember("tool:ai-voice")).toBe(false);
    // Other tool routes keep joining exactly as before.
    expect(workspaceMembershipKeyForAction({ type: "showTeamMap" })).toBe("tool:team-map");
  });
});
