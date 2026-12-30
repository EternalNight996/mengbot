// @vitest-environment happy-dom
// AI voice has no workspace tool any more; its one home is Settings → AI → AI voice (Advanced) / AI voice (Simple).
// That page renders the same Call settings surface as the call bar gear. This suite covers the metadata / labels, the
// absence from every workspace surface, and the legacy showAiVoice route that opens the Settings section.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { AudioLines } from "lucide-react";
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

describe("AI voice lives in Settings, not in the workspace tools column", () => {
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
    expect(entries.map((entry) => entry.memberKey)).toEqual(["tool:video-assembly", "tool:coding-dev", "tool:video-workflow", "tool:memory-eternal", "tool:automations", "tool:mall", "tool:team-map", "tool:cloud-console", "tool:market", "tool:files", "tool:apps"]);
    expect(entries.some((entry) => entry.activeId === "tool:ai-voice" || entry.name === "AI voice")).toBe(false);
    expect(builtinToolById("ai-voice")).toBeUndefined();
  });
});

describe("AI voice is a Settings section in the AI group", () => {
  it("sits immediately after AI and before Skills in SECTIONS, labelled by a locale key with the AudioLines icon", () => {
    const aiIndex = SECTIONS.findIndex((entry) => entry.id === "ai");
    const voiceIndex = SECTIONS.findIndex((entry) => entry.id === "aiVoice");
    expect(aiIndex).toBeGreaterThanOrEqual(0);
    expect(voiceIndex).toBe(aiIndex + 1);
    expect(SECTIONS[voiceIndex]).toMatchObject({ id: "aiVoice", group: "ai", labelKey: "settings.section.aiVoice", icon: AudioLines });
    expect(SECTIONS.filter((entry) => entry.group === "ai").map((entry) => entry.id)).toEqual(["ai", "aiVoice", "skills"]);
    expect(SECTIONS[voiceIndex]!.keywords).toEqual(expect.arrayContaining(["ai voice", "tts", "语音配置", "朗读配置"]));
  });

  it("localizes the rail label through t() in every updated pack: AI语音 / AI voice / AI語音", () => {
    const entry = SECTIONS.find((candidate) => candidate.id === "aiVoice")!;
    setLocale("zh");
    expect(t("settings.section.aiVoice")).toBe("AI语音");
    expect(t(entry.labelKey)).toBe("AI语音");
    setLocale("zh-tw");
    expect(t(entry.labelKey)).toBe("AI語音");
    setLocale("en");
    expect(t("settings.section.aiVoice")).toBe("AI voice");
    expect(t(entry.labelKey)).toBe("AI voice");
  });

  it("is also a Simple-mode page right after AI, holding only the aiVoice section", () => {
    const ids = SIMPLE_PAGES.map((page) => page.id);
    const aiIndex = ids.indexOf("ai");
    expect(ids.indexOf("aiVoice")).toBe(aiIndex + 1);
    expect(ids.slice(aiIndex, aiIndex + 3)).toEqual(["ai", "aiVoice", "computer"]);
    expect(SIMPLE_PAGES.find((page) => page.id === "aiVoice")).toMatchObject({ id: "aiVoice", labelKey: "settings.section.aiVoice", icon: AudioLines, sections: ["aiVoice"] });
    expect(SIMPLE_PAGES.find((page) => page.id === "aiVoice")!.keywords).toEqual(expect.arrayContaining(["ai voice", "tts", "voice", "朗读"]));
  });
});

describe("legacy showAiVoice navigation", () => {
  it("opens Settings on the real aiVoice section without switching workspace, view or bot, and closes every other overlay", () => {
    const busy: AppState = {
      ...initialState, activeView: "workbench", activeWorkspaceId: "workbench:official-short-video", selectedId: "atlas",
      workbenchFocus: { view: "home", workbenchId: "official-short-video" }, filesSuggest: ["a.md"],
      settingsOpen: true, computerOpen: true, inspectorOpen: true, activityOpen: true, notificationsOpen: true, appSettingsOpen: false, pluginsOpen: true,
    };
    const next = reducer(busy, { type: "showAiVoice" });
    expect(next.appSettingsOpen).toBe(true);
    expect(next.appSettingsSection).toBe("aiVoice");
    expect(next.activeView).toBe("workbench");
    expect(next.activeWorkspaceId).toBe("workbench:official-short-video");
    expect(next.workbenchFocus).toEqual(busy.workbenchFocus);
    expect(next.selectedId).toBe("atlas");
    expect(next.filesSuggest).toBeNull();
    for (const flag of ["settingsOpen", "computerOpen", "inspectorOpen", "activityOpen", "notificationsOpen", "pluginsOpen"] as const) expect(next[flag], flag).toBe(false);
  });

  it("lands on Settings → AI voice from the fresh default state and leaves the default workspace in place", () => {
    const next = reducer(initialState, { type: "showAiVoice" });
    expect(next).toMatchObject({ appSettingsOpen: true, appSettingsSection: "aiVoice", activeWorkspaceId: "mengbot", activeView: "chat", selectedId: initialState.selectedId });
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
