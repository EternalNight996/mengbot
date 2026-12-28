import { describe, expect, it } from "vitest";

import { t } from "@/lib/i18n";
import { builtinToolById, resolveWorkspace, workspaceMembershipKeyForAction, workspaceOptions, workspaceRows, workspaceSelectTarget } from "@/lib/workspace-entries";
import { initialState, reducer, type AppState } from "./store";

const OPEN_INPUT = {
  members: ["tool:video-assembly"],
  catalog: { status: "idle" as const, entries: [], refreshing: false },
  prefs: { status: "idle" as const, enabled: {} },
  webPanels: [],
  availability: { cloudConsole: false, filesReady: false },
};

describe("video assembly workspace navigation", () => {
  it("is a built-in workspace tool that opens the video-assembly main view", () => {
    expect(builtinToolById("video-assembly")).toMatchObject({
      memberKey: "tool:video-assembly", activeId: "tool:video-assembly", labelKey: "workspace.tool.videoAssembly",
      icon: "clapperboard", tone: "amber", view: "video-assembly",
    });
    expect(workspaceSelectTarget("tool:video-assembly")).toEqual({ activeView: "video-assembly" });
    expect(t("workspace.tool.videoAssembly" as never)).toBe("Video assembly workbench");
  });

  it("lists it under joined workspaces without needing the host workbench catalog", () => {
    const options = workspaceOptions(OPEN_INPUT);
    expect(options).toHaveLength(1);
    expect(options[0]).toMatchObject({
      activeId: "tool:video-assembly", memberKey: "tool:video-assembly", kind: "tool", toolId: "video-assembly",
      name: "Video assembly workbench", icon: "clapperboard", tone: "amber", hint: t("workspace.option.toolHint"),
    });
    const resolved = resolveWorkspace({ ...OPEN_INPUT, activeWorkspaceId: "tool:video-assembly" });
    expect(resolved).toMatchObject({ kind: "tool", pending: false, fallback: false, activeId: "tool:video-assembly", name: "Video assembly workbench" });
    expect(resolveWorkspace({ ...OPEN_INPUT, members: [], activeWorkspaceId: "tool:video-assembly" })).toMatchObject({ kind: "default", fallback: true });
  });

  it("derives the single sidebar row for the active video workspace", () => {
    const rows = workspaceRows({
      ...OPEN_INPUT, activeWorkspaceId: "tool:video-assembly", activeView: "video-assembly", workbenchFocus: { view: "gallery" },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      navId: "tool:video-assembly", label: "Video assembly workbench", icon: "clapperboard", tone: "amber", active: true,
      subtitle: t("workspace.option.toolHint"), action: { type: "selectWorkspace", id: "tool:video-assembly" },
    });
    expect(rows[0]!.overlay).toBeUndefined();
    expect(workspaceMembershipKeyForAction({ type: "showVideoAssembly" })).toBe("tool:video-assembly");
    expect(workspaceMembershipKeyForAction({ type: "selectWorkspace", id: "tool:video-assembly" })).toBe("tool:video-assembly");
  });

  it("showVideoAssembly opens the view, selects the matching workspace and clears transient overlays", () => {
    const busy: AppState = {
      ...initialState, activeView: "chat", filesSuggest: ["a.md"], selectedId: "bot-7",
      settingsOpen: true, computerOpen: true, inspectorOpen: true, activityOpen: true, notificationsOpen: true, appSettingsOpen: true, pluginsOpen: true,
    };
    const next = reducer(busy, { type: "showVideoAssembly" });
    expect(next.activeView).toBe("video-assembly");
    expect(next.activeWorkspaceId).toBe("tool:video-assembly");
    expect(next.selectedId).toBe("bot-7");
    expect(next.workbenchFocus).toBe(busy.workbenchFocus);
    expect(next.filesSuggest).toBeNull();
    expect(next).toMatchObject({ settingsOpen: false, computerOpen: false, inspectorOpen: false, activityOpen: false, notificationsOpen: false, appSettingsOpen: false, pluginsOpen: false });
    // The previous state is not mutated.
    expect(busy.settingsOpen).toBe(true);
  });

  it("selectWorkspace routes the tool id to the same view as other built-in tools do", () => {
    const next = reducer({ ...initialState, activeView: "chat", filesSuggest: ["x"], appSettingsOpen: true }, { type: "selectWorkspace", id: "tool:video-assembly" });
    expect(next.activeView).toBe("video-assembly");
    expect(next.activeWorkspaceId).toBe("tool:video-assembly");
    expect(next.filesSuggest).toBeNull();
    expect(next.appSettingsOpen).toBe(false);
    // An unknown tool id leaves state untouched.
    const unknown: AppState = { ...initialState, activeView: "chat" };
    expect(reducer(unknown, { type: "selectWorkspace", id: "tool:does-not-exist" })).toBe(unknown);
    // Existing workbench navigation keeps its own semantics.
    const workbench = reducer(unknown, { type: "showWorkbenches" });
    expect(workbench.activeView).toBe("workbench");
    expect(workbench.activeWorkspaceId).toBe("mengbot");
  });

  it("switches the composer's bot in place without leaving the video assembly view", () => {
    const bots = [{ id: "bot-a", name: "小梦" }, { id: "bot-b", name: "小马" }] as unknown as AppState["bots"];
    const video: AppState = { ...initialState, bots, activeView: "video-assembly", selectedId: "bot-a" };
    const next = reducer(video, { type: "selectBotInPlace", id: "bot-b" });
    expect(next).not.toBe(video);
    expect(next.activeView).toBe("video-assembly");
    expect(next.selectedId).toBe("bot-b");
    expect(reducer(next, { type: "selectBotInPlace", id: "missing" })).toBe(next);
  });
});
