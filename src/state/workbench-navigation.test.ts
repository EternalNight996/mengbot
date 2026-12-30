import { describe, expect, it } from "vitest";

import { initialState, reducer, type AppState, type Bot } from "./store";

const SHORT_VIDEO = "official-short-video";

const withBot = (state: AppState = initialState): AppState => ({
  ...state,
  bots: [{ id: "bot-1", threadId: "main-thread", tasks: [] } as unknown as Bot],
});

describe("workbench navigation reducer", () => {
  it("starts on the gallery with no workbench overlay or draft session state", () => {
    expect(initialState.workbenchFocus).toEqual({ view: "gallery" });
    expect(initialState).not.toHaveProperty("workbenchSession");
  });

  it("showWorkbenches opens the gallery and clears overlays", () => {
    const busy: AppState = {
      ...withBot(),
      activeView: "chat",
      filesSuggest: ["a.md"],
      settingsOpen: true,
      computerOpen: true,
      inspectorOpen: true,
      activityOpen: true,
      notificationsOpen: true,
      appSettingsOpen: true,
      pluginsOpen: true,
    };
    const next = reducer(busy, { type: "showWorkbenches" });
    expect(next.activeView).toBe("workbench");
    expect(next.workbenchFocus).toEqual({ view: "gallery" });
    expect(next.filesSuggest).toBeNull();
    expect(next.settingsOpen).toBe(false);
    expect(next.computerOpen).toBe(false);
    expect(next.inspectorOpen).toBe(false);
    expect(next.activityOpen).toBe(false);
    expect(next.notificationsOpen).toBe(false);
    expect(next.appSettingsOpen).toBe(false);
    expect(next.pluginsOpen).toBe(false);
    // The previous state is not mutated.
    expect(busy.settingsOpen).toBe(true);
  });

  it("showWorkbench opens one workbench home and keeps the selected assistant", () => {
    const next = reducer({ ...withBot(), activeView: "chat", selectedId: "bot-1", settingsOpen: true }, { type: "showWorkbench", id: SHORT_VIDEO });
    expect(next.activeView).toBe("workbench");
    expect(next.workbenchFocus).toEqual({ view: "home", workbenchId: SHORT_VIDEO });
    expect(next.settingsOpen).toBe(false);
    expect(next.selectedId).toBe("bot-1");
  });

  it("switchTask — the action used after the host creates a bound task — returns to chat on that thread", () => {
    const before = withBot({ ...initialState, activeView: "workbench", workbenchFocus: { view: "home", workbenchId: SHORT_VIDEO }, selectedId: "other", settingsOpen: true });
    const next = reducer(before, { type: "switchTask", botId: "bot-1", threadId: "bound-thread" });
    expect(next.activeView).toBe("chat");
    expect(next.selectedId).toBe("bot-1");
    expect(next.bots[0]!.switchingTo).toBe("bound-thread");
    expect(next.revealThread?.threadId).toBe("bound-thread");
    // Opening a conversation never changes the workbench gallery/home focus, so Back still works.
    expect(next.workbenchFocus).toEqual({ view: "home", workbenchId: SHORT_VIDEO });
  });

  it("a failed switch clears the pending thread so the previous conversation stays usable", () => {
    const pending = reducer({ ...withBot(), activeView: "workbench", workbenchFocus: { view: "home", workbenchId: SHORT_VIDEO } }, { type: "switchTask", botId: "bot-1", threadId: "bound-thread" });
    const failed = reducer(pending, { type: "switchTaskFailed", botId: "bot-1", threadId: "bound-thread" });
    expect(failed.bots[0]!.switchingTo).toBeUndefined();
    expect(failed.bots[0]!.threadId).toBe("main-thread");
  });

  it("showChat keeps the workbench home focus and is a no-op while already in chat", () => {
    const inChat = withBot();
    expect(reducer(inChat, { type: "showChat" })).toBe(inChat);
    const fromWorkbench = reducer({ ...inChat, activeView: "workbench", workbenchFocus: { view: "home", workbenchId: SHORT_VIDEO } }, { type: "showChat" });
    expect(fromWorkbench.activeView).toBe("chat");
    expect(fromWorkbench.workbenchFocus).toEqual({ view: "home", workbenchId: SHORT_VIDEO });
  });
});
