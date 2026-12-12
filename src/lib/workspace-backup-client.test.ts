import { describe, expect, it } from "vitest";
import { applyWorkspaceClientState, collectWorkspaceClientState } from "./workspace-backup-client";
import { SEND_KEY_KEY } from "./send-key";

function memory(values: Record<string, string>) {
  const entries = new Map(Object.entries(values));
  return {
    entries,
    get length() { return entries.size; },
    key: (index: number) => [...entries.keys()][index] ?? null,
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => { entries.set(key, value); },
    removeItem: (key: string) => { entries.delete(key); },
  };
}

describe("full-backup browser state", () => {
  it("exports exact app drafts/preferences, never saved webhook credentials or auth/cache keys", () => {
    const storage = memory({ "mengbot-drafts": "draft", "mengbot-webhook-credentials": "private URL", "mengbot-skin": "daylight", "auth-token": "secret", "mengbot-connected-apps": "cached accounts", "mengbot-email-gate": "identity", "mengbot-pending-workspace-restore": "old" });
    expect(collectWorkspaceClientState(storage)).toEqual({ "mengbot-drafts": "draft", "mengbot-skin": "daylight" });
  });

  it("collects keyed drafts into the backup table and clears them on restore", () => {
    const storage = memory({ "mengbot-draft:bot:a:thread": "keyed", "mengbot-skin": "daylight" });
    expect(collectWorkspaceClientState(storage)).toEqual({
      "mengbot-drafts": JSON.stringify({ "bot:a:thread": "keyed" }),
      "mengbot-skin": "daylight",
    });
    applyWorkspaceClientState({ "mengbot-drafts": JSON.stringify({ "bot:b:thread": "restored" }) }, storage);
    expect(storage.getItem("mengbot-draft:bot:a:thread")).toBeNull();
    expect(storage.getItem("mengbot-drafts")).toBe(JSON.stringify({ "bot:b:thread": "restored" }));
  });

  it("replaces only allowlisted keys and clears old drafts absent from the backup", () => {
    const storage = memory({ "mengbot-drafts": "old", "mengbot-draft-attachments": "old attachment", "auth-token": "keep", "mengbot-webhook-credentials": "destination URL" });
    applyWorkspaceClientState({ "mengbot-drafts": "restored", "mengbot-show-threads": "false" }, storage);
    expect(Object.fromEntries(storage.entries)).toEqual({ "mengbot-drafts": "restored", "mengbot-show-threads": "false", "auth-token": "keep", "mengbot-webhook-credentials": "destination URL" });
  });

  it("carries the run card visibility choice in a workspace backup", () => {
    const storage = memory({ "mengbot-show-run-card": "0" });
    expect(collectWorkspaceClientState(storage)).toEqual({ "mengbot-show-run-card": "0" });
    applyWorkspaceClientState({ "mengbot-show-run-card": "1" }, storage);
    expect(storage.getItem("mengbot-show-run-card")).toBe("1");
  });

  it("carries the send key choice in a workspace backup", () => {
    const storage = memory({ [SEND_KEY_KEY]: "mod-enter" });
    expect(collectWorkspaceClientState(storage)).toEqual({ "mengbot-send-key": "mod-enter" });
    applyWorkspaceClientState({ "mengbot-send-key": "enter" }, storage);
    expect(storage.getItem(SEND_KEY_KEY)).toBe("enter");
  });

  it("carries the message color choice and leaves older backups opted out", () => {
    const storage = memory({ "mengbot-color-user-bubbles": "1" });
    expect(collectWorkspaceClientState(storage)).toEqual({ "mengbot-color-user-bubbles": "1" });
    applyWorkspaceClientState({ "mengbot-color-user-bubbles": "0" }, storage);
    expect(storage.getItem("mengbot-color-user-bubbles")).toBe("0");
    applyWorkspaceClientState({}, storage);
    expect(storage.getItem("mengbot-color-user-bubbles")).toBeNull();
  });

  it("carries the chat width choice and clears it for older backups", () => {
    const storage = memory({ "mengbot-chat-width": "full" });
    expect(collectWorkspaceClientState(storage)).toEqual({ "mengbot-chat-width": "full" });
    applyWorkspaceClientState({ "mengbot-chat-width": "wide" }, storage);
    expect(storage.getItem("mengbot-chat-width")).toBe("wide");
    applyWorkspaceClientState({}, storage);
    expect(storage.getItem("mengbot-chat-width")).toBeNull();
  });

  it.each([null, [], { "auth-token": "injected" }, { "mengbot-webhook-credentials": "source URL" }, { "mengbot-drafts": 1 }])("rejects invalid client state before clearing anything (%j)", (value) => {
    const storage = memory({ "mengbot-drafts": "old", "auth-token": "keep" });
    expect(() => applyWorkspaceClientState(value, storage)).toThrow("Invalid backup browser state");
    expect(Object.fromEntries(storage.entries)).toEqual({ "mengbot-drafts": "old", "auth-token": "keep" });
  });

  it("rolls browser state back if restored values exceed storage quota", () => {
    const storage = memory({ "mengbot-drafts": "old", "mengbot-skin": "daylight", "auth-token": "keep" });
    const original = storage.setItem;
    storage.setItem = (key, value) => { if (value === "too large") throw new Error("quota"); original(key, value); };
    expect(() => applyWorkspaceClientState({ "mengbot-drafts": "too large" }, storage)).toThrow("quota");
    expect(Object.fromEntries(storage.entries)).toEqual({ "mengbot-drafts": "old", "mengbot-skin": "daylight", "auth-token": "keep" });
  });
});
