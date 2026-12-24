// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  MAX_WORKSPACE_MEMBERS,
  WORKSPACE_MEMBERS_KEY,
  addWorkspaceMember,
  clearWorkspaceMembers,
  isWorkspaceMember,
  normalizeWorkspaceMemberKey,
  parseWorkspaceMembers,
  removeWorkspaceMember,
  resetWorkspaceMembersForTests,
  sanitizeWorkspaceMembers,
  setWorkspaceMembers,
  subscribeWorkspaceMembers,
  workspaceMembersSnapshot,
} from "./workspace-preferences";

beforeEach(() => {
  localStorage.clear();
  resetWorkspaceMembersForTests();
});
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  resetWorkspaceMembersForTests();
});

describe("workspace membership preferences", () => {
  it("starts empty, so the default workspace is the only one until something is joined", () => {
    expect(workspaceMembersSnapshot()).toEqual([]);
    expect(localStorage.getItem(WORKSPACE_MEMBERS_KEY)).toBeNull();
    expect(isWorkspaceMember("tool:ai-voice")).toBe(false);
    expect(isWorkspaceMember("official-short-video")).toBe(false);
  });

  it("normalizes stable member keys: built-in tools, pinned pages and bare manifest ids", () => {
    expect(normalizeWorkspaceMemberKey("tool:ai-voice")).toBe("tool:ai-voice");
    expect(normalizeWorkspaceMemberKey("web:panel-1")).toBe("web:panel-1");
    expect(normalizeWorkspaceMemberKey("official-short-video")).toBe("official-short-video");
    for (const bad of ["", " ", "MengBot", "official_short", "-leading", "tool:", "tool:Upper", "web:", "web:bad space", "workbench:official-short-video", "tool:" + "a".repeat(60), 42, null, undefined, {}]) {
      expect(normalizeWorkspaceMemberKey(bad), String(bad)).toBeNull();
    }
    // "mengbot" is the reserved default workspace, never a member key.
    expect(normalizeWorkspaceMemberKey("mengbot")).toBeNull();
  });

  it("never throws on corrupt, wrong-version or wrongly shaped storage and reads it as empty", () => {
    for (const raw of [null, undefined, "", "not json", "[]", "\"tool:ai-voice\"", "{}", JSON.stringify({ version: 2, added: ["tool:ai-voice"] }), JSON.stringify({ version: 1, added: "tool:ai-voice" }), JSON.stringify({ version: 1, members: ["tool:ai-voice"] })]) {
      expect(parseWorkspaceMembers(raw as string | null | undefined), String(raw)).toEqual([]);
    }
  });

  it("drops invalid, reserved and duplicate entries while keeping the original order", () => {
    const raw = JSON.stringify({
      version: 1,
      added: ["tool:ai-voice", "official-short-video", "tool:ai-voice", "mengbot", "Bad Id", "workbench:x", 7, null, "web:panel-1", "tool:market", "official-short-video"],
    });
    expect(parseWorkspaceMembers(raw)).toEqual(["tool:ai-voice", "official-short-video", "web:panel-1", "tool:market"]);
    expect(sanitizeWorkspaceMembers(["tool:ai-voice", "tool:ai-voice", "tool:market"])).toEqual(["tool:ai-voice", "tool:market"]);
  });

  it("adds in order, is idempotent, rejects invalid keys and keeps a bounded list", () => {
    expect(addWorkspaceMember("official-short-video")).toBe(true);
    expect(addWorkspaceMember("tool:ai-voice")).toBe(true);
    expect(addWorkspaceMember("tool:ai-voice")).toBe(false);
    expect(addWorkspaceMember("Bad Id")).toBe(false);
    expect(addWorkspaceMember("mengbot")).toBe(false);
    expect(workspaceMembersSnapshot()).toEqual(["official-short-video", "tool:ai-voice"]);
    expect(isWorkspaceMember("official-short-video")).toBe(true);

    resetWorkspaceMembersForTests();
    localStorage.clear();
    for (let index = 0; index < MAX_WORKSPACE_MEMBERS; index += 1) expect(addWorkspaceMember(`tool:t-${index}`)).toBe(true);
    expect(workspaceMembersSnapshot()).toHaveLength(MAX_WORKSPACE_MEMBERS);
    expect(addWorkspaceMember("tool:one-too-many")).toBe(false);
    expect(workspaceMembersSnapshot()).toHaveLength(MAX_WORKSPACE_MEMBERS);
  });

  it("persists a versioned list and removes or clears only membership", () => {
    addWorkspaceMember("tool:ai-voice");
    addWorkspaceMember("web:panel-1");
    addWorkspaceMember("official-short-video");
    expect(JSON.parse(localStorage.getItem(WORKSPACE_MEMBERS_KEY)!)).toEqual({ version: 1, added: ["tool:ai-voice", "web:panel-1", "official-short-video"] });

    expect(removeWorkspaceMember("web:panel-1")).toBe(true);
    expect(removeWorkspaceMember("web:panel-1")).toBe(false);
    expect(workspaceMembersSnapshot()).toEqual(["tool:ai-voice", "official-short-video"]);

    // A fresh window (memory forgotten) reads the same stored list.
    resetWorkspaceMembersForTests();
    expect(workspaceMembersSnapshot()).toEqual(["tool:ai-voice", "official-short-video"]);

    expect(clearWorkspaceMembers()).toBe(true);
    expect(clearWorkspaceMembers()).toBe(false);
    expect(workspaceMembersSnapshot()).toEqual([]);
    expect(JSON.parse(localStorage.getItem(WORKSPACE_MEMBERS_KEY)!)).toEqual({ version: 1, added: [] });
  });

  it("notifies subscribers on every real change and leaves them alone on no-ops", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeWorkspaceMembers(listener);
    expect(addWorkspaceMember("tool:ai-voice")).toBe(true);
    expect(addWorkspaceMember("tool:ai-voice")).toBe(false);
    expect(removeWorkspaceMember("tool:missing")).toBe(false);
    expect(clearWorkspaceMembers()).toBe(true);
    expect(clearWorkspaceMembers()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    addWorkspaceMember("tool:market");
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("follows another window's edit through the storage event", () => {
    addWorkspaceMember("tool:ai-voice");
    const listener = vi.fn();
    const unsubscribe = subscribeWorkspaceMembers(listener);
    localStorage.setItem(WORKSPACE_MEMBERS_KEY, JSON.stringify({ version: 1, added: ["official-short-video", "web:panel-2"] }));
    window.dispatchEvent(new StorageEvent("storage", { key: WORKSPACE_MEMBERS_KEY, newValue: localStorage.getItem(WORKSPACE_MEMBERS_KEY) }));
    expect(listener).toHaveBeenCalled();
    expect(workspaceMembersSnapshot()).toEqual(["official-short-video", "web:panel-2"]);
    // Unrelated keys are ignored.
    listener.mockClear();
    window.dispatchEvent(new StorageEvent("storage", { key: "something-else", newValue: "1" }));
    expect(listener).not.toHaveBeenCalled();
    // A full storage clear (key null) re-reads too.
    localStorage.clear();
    window.dispatchEvent(new StorageEvent("storage", { key: null }));
    expect(workspaceMembersSnapshot()).toEqual([]);
    unsubscribe();
  });

  it("keeps the session list in memory when storage refuses writes", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
    expect(addWorkspaceMember("tool:ai-voice")).toBe(true);
    expect(workspaceMembersSnapshot()).toEqual(["tool:ai-voice"]);
    expect(isWorkspaceMember("tool:ai-voice")).toBe(true);
    expect(removeWorkspaceMember("tool:ai-voice")).toBe(true);
    expect(workspaceMembersSnapshot()).toEqual([]);
  });

  it("replaces the list through setWorkspaceMembers with the same sanitizing rules", () => {
    setWorkspaceMembers(["tool:ai-voice", "bad key", "tool:ai-voice", "official-short-video"]);
    expect(workspaceMembersSnapshot()).toEqual(["tool:ai-voice", "official-short-video"]);
  });
});
