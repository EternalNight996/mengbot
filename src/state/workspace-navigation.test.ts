import { describe, expect, it } from "vitest";

import { workspaceMembershipKeyForAction } from "@/lib/workspace-entries";
import { initialState, reducer, type AppState, type Bot } from "./store";

const SHORT_VIDEO = "official-short-video";

const withBot = (state: AppState = initialState): AppState => ({
  ...state,
  bots: [{ id: "bot-1", threadId: "main-thread", tasks: [] } as unknown as Bot],
});
const busy: AppState = {
  ...withBot(),
  activeView: "workbench",
  activeWorkspaceId: "workbench:official-short-video",
  workbenchFocus: { view: "home", workbenchId: SHORT_VIDEO },
  selectedId: "bot-1",
  filesSuggest: ["a.md"],
  settingsOpen: true,
  computerOpen: true,
  inspectorOpen: true,
  activityOpen: true,
  notificationsOpen: true,
  appSettingsOpen: true,
  pluginsOpen: true,
};

describe("workspace navigation state", () => {
  it("starts in the default MengBot workspace on chat with no workbench tool focus", () => {
    expect(initialState.activeWorkspaceId).toBe("mengbot");
    expect(initialState.activeView).toBe("chat");
    expect(initialState.workbenchFocus).toEqual({ view: "gallery" });
  });

  it("selecting the default workspace returns to chat, records the default id and clears overlays without touching selectedId", () => {
    const next = reducer(busy, { type: "selectWorkspace", id: "mengbot" });
    expect(next.activeWorkspaceId).toBe("mengbot");
    expect(next.activeView).toBe("chat");
    expect(next.selectedId).toBe("bot-1");
    for (const flag of ["settingsOpen", "computerOpen", "inspectorOpen", "activityOpen", "notificationsOpen", "appSettingsOpen", "pluginsOpen"] as const) expect(next[flag]).toBe(false);
    expect(next.filesSuggest).toBeNull();
    expect(next.workbenchFocus).toEqual(busy.workbenchFocus);
  });

  it("selecting a real workbench opens its home through the existing workbench view and keeps the selected assistant", () => {
    const next = reducer(busy, { type: "selectWorkspace", id: "workbench:official-podcast" });
    expect(next.activeWorkspaceId).toBe("workbench:official-podcast");
    expect(next.activeView).toBe("workbench");
    expect(next.workbenchFocus).toEqual({ view: "home", workbenchId: "official-podcast" });
    expect(next.selectedId).toBe("bot-1");
    expect(next.settingsOpen).toBe(false);
    expect(next.pluginsOpen).toBe(false);
    expect(next.filesSuggest).toBeNull();
  });

  it.each([
    ["tool:automations", "routines"],
    ["tool:mall", "web-panel"],
    ["tool:canvas-workflow", "canvas-workflow"],
    ["tool:team-map", "team-map"],
    ["tool:cloud-console", "cloud-console"],
    ["tool:files", "files"],
    ["tool:market", "chat"],
    ["tool:apps", "chat"],
  ] as const)("selecting built-in tool %s opens its existing page %s and clears overlays", (id, view) => {
    const next = reducer(busy, { type: "selectWorkspace", id });
    expect(next.activeWorkspaceId).toBe(id);
    expect(next.activeView).toBe(view);
    expect(next.settingsOpen).toBe(false);
    expect(next.inspectorOpen).toBe(false);
    expect(next.notificationsOpen).toBe(false);
    expect(next.pluginsOpen).toBe(false);
    expect(next.selectedId).toBe("bot-1");
    if (id === "tool:mall") expect(next.webPanelId).toBe("mall");
  });

  it("selecting a pinned custom page opens the web-panel view on that page", () => {
    const next = reducer(busy, { type: "selectWorkspace", id: "web:panel-1" });
    expect(next.activeWorkspaceId).toBe("web:panel-1");
    expect(next.activeView).toBe("web-panel");
    expect(next.webPanelId).toBe("panel-1");
    expect(next.settingsOpen).toBe(false);
  });

  it("ignores unknown or malformed workspace selections without changing state", () => {
    // tool:ai-voice is no longer a built-in tool: a stale selection is ignored exactly like any unknown tool.
    for (const id of ["", "garbage", "workbench:", "tool:ai-voice", "tool:unknown", "tool:", "web:"]) {
      expect(reducer(busy, { type: "selectWorkspace", id }), id).toBe(busy);
    }
  });

  it("showWorkbench records the workbench as the active workspace", () => {
    const next = reducer(withBot(), { type: "showWorkbench", id: SHORT_VIDEO });
    expect(next.activeWorkspaceId).toBe("workbench:official-short-video");
    expect(next.activeView).toBe("workbench");
    expect(next.workbenchFocus).toEqual({ view: "home", workbenchId: SHORT_VIDEO });
  });

  it("the workspace hub stays on the default workspace and the legacy showRoutines keeps working; Automations as a built-in tool records its tool workspace", () => {
    expect(reducer(busy, { type: "showWorkbenches" })).toMatchObject({ activeWorkspaceId: "mengbot", activeView: "workbench", workbenchFocus: { view: "gallery" } });
    expect(reducer(busy, { type: "showRoutines", view: "list" })).toMatchObject({ activeWorkspaceId: "mengbot", activeView: "routines" });
    // Choosing the built-in Automations tool (hub card / switcher) joins tool:automations and opens the real routines page.
    expect(reducer(busy, { type: "selectWorkspace", id: "tool:automations" })).toMatchObject({ activeWorkspaceId: "tool:automations", activeView: "routines", workbenchFocus: busy.workbenchFocus, selectedId: "bot-1", pluginsOpen: false, appSettingsOpen: false });
    expect(workspaceMembershipKeyForAction({ type: "selectWorkspace", id: "tool:automations" })).toBe("tool:automations");
    expect(reducer(busy, { type: "showCanvasWorkflow" })).toMatchObject({ activeWorkspaceId: "tool:canvas-workflow", activeView: "canvas-workflow" });
    expect(reducer(busy, { type: "showTeamMap" })).toMatchObject({ activeWorkspaceId: "tool:team-map", activeView: "team-map" });
    expect(reducer(busy, { type: "showCloudConsole" })).toMatchObject({ activeWorkspaceId: "tool:cloud-console", activeView: "cloud-console" });
    expect(reducer(busy, { type: "showFiles", suggest: ["x"] })).toMatchObject({ activeWorkspaceId: "tool:files", activeView: "files", filesSuggest: ["x"] });
    expect(reducer(busy, { type: "showWebPanel", id: "mall" })).toMatchObject({ activeWorkspaceId: "tool:mall", activeView: "web-panel", webPanelId: "mall" });
    expect(reducer(busy, { type: "showWebPanel", id: "panel-1" })).toMatchObject({ activeWorkspaceId: "web:panel-1", activeView: "web-panel", webPanelId: "panel-1" });
  });

  it("legacy showAiVoice opens Settings on the AI voice section without switching workspace, view or bot and closes other overlays", () => {
    const next = reducer(busy, { type: "showAiVoice" });
    expect(next.appSettingsOpen).toBe(true);
    expect(next.appSettingsSection).toBe("aiVoice");
    // Still inside whatever workspace the person was using; nothing is recorded as a tool workspace.
    expect(next.activeWorkspaceId).toBe(busy.activeWorkspaceId);
    expect(next.activeView).toBe(busy.activeView);
    expect(next.workbenchFocus).toEqual(busy.workbenchFocus);
    expect(next.selectedId).toBe("bot-1");
    expect(next.filesSuggest).toBeNull();
    for (const flag of ["settingsOpen", "computerOpen", "inspectorOpen", "activityOpen", "notificationsOpen", "pluginsOpen"] as const) expect(next[flag]).toBe(false);
    // Same landing from the fresh initial state: the default workspace stays selected.
    const fresh = reducer(initialState, { type: "showAiVoice" });
    expect(fresh).toMatchObject({ appSettingsOpen: true, appSettingsSection: "aiVoice", activeWorkspaceId: "mengbot", activeView: "chat", selectedId: initialState.selectedId });
    // The store's membership wrapper joins only actions with a member key; showAiVoice has none.
    expect(workspaceMembershipKeyForAction({ type: "showAiVoice" })).toBeNull();
  });

  it("keeps aiVoice as a real Settings section through toggleAppSettings", () => {
    const opened = reducer({ ...initialState, appSettingsSection: "general" }, { type: "toggleAppSettings", open: true, section: "aiVoice" });
    expect(opened).toMatchObject({ appSettingsOpen: true, appSettingsSection: "aiVoice" });
    const closed = reducer({ ...initialState, appSettingsOpen: true, appSettingsSection: "aiVoice" }, { type: "toggleAppSettings", open: false });
    expect(closed).toMatchObject({ appSettingsOpen: false, appSettingsSection: "aiVoice" });
  });

  it("opening a task from the tools column enters its workbench home with the task focused and bumps the focus nonce", () => {
    const first = reducer(busy, { type: "openWorkspaceTask", workbenchId: SHORT_VIDEO, taskId: "script" });
    expect(first.activeWorkspaceId).toBe("workbench:official-short-video");
    expect(first.activeView).toBe("workbench");
    expect(first.workbenchFocus).toEqual({ view: "home", workbenchId: SHORT_VIDEO, taskId: "script", taskNonce: 1 });
    expect(first.selectedId).toBe("bot-1");
    expect(first.settingsOpen).toBe(false);
    const again = reducer(first, { type: "openWorkspaceTask", workbenchId: SHORT_VIDEO, taskId: "script" });
    expect(again.workbenchFocus).toEqual({ view: "home", workbenchId: SHORT_VIDEO, taskId: "script", taskNonce: 2 });
    const other = reducer(again, { type: "openWorkspaceTask", workbenchId: "official-podcast", taskId: "outline" });
    expect(other.workbenchFocus).toEqual({ view: "home", workbenchId: "official-podcast", taskId: "outline", taskNonce: 1 });
  });

  it("showChat leaves the chat when already there, preserving a workbench task conversation's context", () => {
    const inChat: AppState = { ...withBot(), activeView: "chat", activeWorkspaceId: "workbench:official-short-video", workbenchFocus: { view: "home", workbenchId: SHORT_VIDEO } };
    expect(reducer(inChat, { type: "showChat" })).toBe(inChat);
    const fromHome = reducer({ ...inChat, activeView: "workbench" }, { type: "showChat" });
    expect(fromHome.activeView).toBe("chat");
    expect(fromHome.activeWorkspaceId).toBe("mengbot");
  });

  it("switchTask, bot select and newTask keep the active workspace context; launching a task never resets the switcher", () => {
    const before: AppState = { ...busy, activeView: "workbench", activeWorkspaceId: "workbench:official-short-video" };
    const launched = reducer(before, { type: "switchTask", botId: "bot-1", threadId: "bound-thread" });
    expect(launched.activeView).toBe("chat");
    expect(launched.activeWorkspaceId).toBe("workbench:official-short-video");
    expect(launched.workbenchFocus).toEqual({ view: "home", workbenchId: SHORT_VIDEO });
    const toolContext: AppState = { ...busy, activeView: "chat", activeWorkspaceId: "tool:market" };
    const selected = reducer(toolContext, { type: "select", id: "bot-1" });
    expect(selected.activeWorkspaceId).toBe("tool:market");
  });

  it("a bound conversation opened from a workbench keeps its context through later task switches", () => {
    const inWorkbenchChat: AppState = { ...busy, activeView: "chat", activeWorkspaceId: "workbench:official-short-video", workbenchFocus: { view: "home", workbenchId: SHORT_VIDEO, taskId: "script", taskNonce: 1 } };
    const switched = reducer(inWorkbenchChat, { type: "switchTask", botId: "bot-1", threadId: "another-bound-thread" });
    expect(switched.activeWorkspaceId).toBe("workbench:official-short-video");
    expect(switched.workbenchFocus).toMatchObject({ view: "home", workbenchId: SHORT_VIDEO, taskId: "script" });
    // Only an explicit selection of the default workspace leaves it.
    expect(reducer(switched, { type: "selectWorkspace", id: "mengbot" }).activeWorkspaceId).toBe("mengbot");
  });
});
