import { describe, expect, it } from "vitest";

import type { WorkbenchSessionMeta } from "../../shared/workbench/index.ts";
import { initialState, reducer, type AppState } from "./store";

const SHORT_VIDEO = "official-short-video";

const scriptContext: WorkbenchSessionMeta = {
  workbenchId: SHORT_VIDEO,
  version: "1.0.0",
  taskId: "script",
  roleId: "director",
  tools: [],
};

const opened = (state: AppState = initialState): AppState =>
  reducer(state, { type: "openWorkbenchTask", botId: "bot-1", threadId: "thread-1", context: scriptContext });

describe("workbench navigation reducer", () => {
  it("starts on the gallery with no active workbench session", () => {
    expect(initialState.workbenchFocus).toEqual({ view: "gallery" });
    expect(initialState.workbenchSession).toBeNull();
  });

  it("showWorkbenches opens the gallery and clears stale session and overlays", () => {
    const busy: AppState = {
      ...opened(),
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
    expect(next.workbenchSession).toBeNull();
    expect(next.filesSuggest).toBeNull();
    expect(next.settingsOpen).toBe(false);
    expect(next.computerOpen).toBe(false);
    expect(next.inspectorOpen).toBe(false);
    expect(next.activityOpen).toBe(false);
    expect(next.notificationsOpen).toBe(false);
    expect(next.appSettingsOpen).toBe(false);
    expect(next.pluginsOpen).toBe(false);
    // The previous state is not mutated.
    expect(busy.workbenchSession?.botId).toBe("bot-1");
    expect(busy.settingsOpen).toBe(true);
  });

  it("showWorkbench opens one workbench home and clears a stale session", () => {
    const next = reducer({ ...opened(), activeView: "chat", settingsOpen: true }, { type: "showWorkbench", id: SHORT_VIDEO });
    expect(next.activeView).toBe("workbench");
    expect(next.workbenchFocus).toEqual({ view: "home", workbenchId: SHORT_VIDEO });
    expect(next.workbenchSession).toBeNull();
    expect(next.settingsOpen).toBe(false);
    expect(next.selectedId).toBe("bot-1");
  });

  it("openWorkbenchTask returns to chat with the selected assistant and launched context", () => {
    const before = Date.now();
    const next = opened({ ...initialState, activeView: "workbench", workbenchFocus: { view: "home", workbenchId: SHORT_VIDEO }, selectedId: "other-bot", settingsOpen: true });
    const after = Date.now();
    expect(next.activeView).toBe("chat");
    expect(next.selectedId).toBe("bot-1");
    expect(next.workbenchSession).toEqual({
      ...scriptContext,
      botId: "bot-1",
      threadId: "thread-1",
      launchedAt: expect.any(Number),
    });
    expect(next.workbenchSession!.launchedAt).toBeGreaterThanOrEqual(before);
    expect(next.workbenchSession!.launchedAt).toBeLessThanOrEqual(after);
    expect(next.settingsOpen).toBe(false);
    // The workbench home stays the place to go back to from the gallery.
    expect(next.workbenchFocus).toEqual({ view: "home", workbenchId: SHORT_VIDEO });
  });

  it("showChat keeps the active workbench session and is a no-op while already in chat", () => {
    const inChat = opened();
    const next = reducer(inChat, { type: "showChat" });
    expect(next.workbenchSession).toBe(inChat.workbenchSession);
    expect(next.activeView).toBe("chat");
    const fromWorkbench = reducer({ ...inChat, activeView: "workbench", workbenchFocus: { view: "home", workbenchId: SHORT_VIDEO } }, { type: "showChat" });
    expect(fromWorkbench.activeView).toBe("chat");
    expect(fromWorkbench.workbenchSession).toBe(inChat.workbenchSession);
  });

  it("a new launch overwrites the previous workbench session with its own tool scope", () => {
    const first = opened();
    const imageContext: WorkbenchSessionMeta = {
      workbenchId: SHORT_VIDEO,
      version: "1.0.0",
      taskId: "shot-image",
      roleId: "storyboard-artist",
      tools: ["mcp:agents:generate_image"],
    };
    const second = reducer({ ...first, activeView: "workbench", workbenchFocus: { view: "home", workbenchId: SHORT_VIDEO } }, { type: "openWorkbenchTask", botId: "bot-2", threadId: "thread-2", context: imageContext });
    expect(second.workbenchSession).toMatchObject({ ...imageContext, botId: "bot-2", threadId: "thread-2" });
    expect(second.workbenchSession?.taskId).toBe("shot-image");
    expect(second.selectedId).toBe("bot-2");
  });
});
