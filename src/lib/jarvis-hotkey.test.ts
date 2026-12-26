import { describe, expect, it } from "vitest";
import { hotkeyLabel, jarvisHotkeyKeys, jarvisHotkeyText, orbAutoEnterKey, pickJarvisCallBot, planJarvisHotkey } from "./jarvis-hotkey";

const bots = [
  { id: "no-thread", threadId: "" },
  { id: "atlas", threadId: "thread-atlas" },
  { id: "bea", threadId: "thread-bea" },
];

describe("Alt+Space bot choice", () => {
  it("prefers the selected bot and ignores bots that cannot hold a call", () => {
    expect(pickJarvisCallBot(bots, "bea")?.id).toBe("bea");
    expect(pickJarvisCallBot(bots, "no-thread")?.id).toBe("atlas");
    expect(pickJarvisCallBot(bots, "missing")?.id).toBe("atlas");
    expect(pickJarvisCallBot(bots, null)?.id).toBe("atlas");
  });
  it("falls back to the most recent usable bot and reports none when every bot lacks a thread", () => {
    expect(pickJarvisCallBot([{ id: "archived", threadId: null }, { id: "bea", threadId: "t" }], "archived")?.id).toBe("bea");
    expect(pickJarvisCallBot([{ id: "archived", threadId: null }], "archived")).toBeNull();
    expect(pickJarvisCallBot([], "atlas")).toBeNull();
    expect(pickJarvisCallBot(null, "atlas")).toBeNull();
  });
});

describe("Alt+Space plan", () => {
  it("switches an existing starting or live call back into the orb without starting another", () => {
    for (const phase of ["starting", "live"] as const) {
      expect(planJarvisHotkey({ phase, bots: [], selectedId: null, configured: false })).toEqual({ kind: "enter-orb" });
    }
    expect(planJarvisHotkey({ phase: "ending", bots, selectedId: "atlas", configured: true })).toEqual({ kind: "ending" });
  });
  it("starts a call for the selected bot when configured, or for the first usable bot", () => {
    expect(planJarvisHotkey({ phase: "idle", bots, selectedId: "bea", configured: true })).toEqual({ kind: "start", botId: "bea", threadId: "thread-bea" });
    expect(planJarvisHotkey({ phase: "ended", bots, selectedId: "no-thread", configured: true })).toEqual({ kind: "start", botId: "atlas", threadId: "thread-atlas" });
    expect(planJarvisHotkey({ phase: "failed", bots, selectedId: "atlas", configured: true })).toEqual({ kind: "start", botId: "atlas", threadId: "thread-atlas" });
  });
  it("explains what is missing instead of doing nothing", () => {
    expect(planJarvisHotkey({ phase: "idle", bots: [], selectedId: "atlas", configured: true })).toEqual({ kind: "no-bot" });
    expect(planJarvisHotkey({ phase: "idle", bots: [{ id: "x", threadId: null }], selectedId: "x", configured: true })).toEqual({ kind: "no-bot" });
    expect(planJarvisHotkey({ phase: "idle", bots, selectedId: "atlas", configured: false })).toEqual({ kind: "not-configured" });
  });
});

describe("automatic fold key", () => {
  it("uses the WebRTC call id, else the domestic call start identity, and nothing before a call is live", () => {
    expect(orbAutoEnterKey({ callId: "c1", botId: "atlas", threadId: "t", startedAt: 10 })).toBe("call:c1");
    expect(orbAutoEnterKey({ callId: null, botId: "atlas", threadId: "t", startedAt: 10 })).toBe("live:atlas:t:10");
    expect(orbAutoEnterKey({ callId: null, botId: "atlas", threadId: "t", startedAt: 11 })).not.toBe(orbAutoEnterKey({ callId: null, botId: "atlas", threadId: "t", startedAt: 10 }));
    expect(orbAutoEnterKey({ callId: null, botId: "atlas", threadId: "t", startedAt: null })).toBeNull();
  });
});

describe("hotkey note in settings", () => {
  const base = { primary: "Alt+Space", fallback: "Control+Alt+Space", failures: [] as Array<{ accelerator: string; reason: string }> };
  it("names the accelerator that actually works", () => {
    const primary = jarvisHotkeyText({ ...base, registered: "Alt+Space", accelerator: "Alt+Space", label: "Alt + Space", usingFallback: false })!;
    expect(primary).toContain("Alt + Space");
    expect(primary).toContain("automatically");
    // The assistant is called the real-time voice assistant; the Float button keeps its own name.
    expect(primary).toContain("Real-time voice assistant shortcut");
    expect(primary).not.toMatch(/Jarvis|Float hotkey/);
    const fallback = jarvisHotkeyText({ ...base, registered: "Control+Alt+Space", accelerator: "Control+Alt+Space", label: "", usingFallback: true, failures: [{ accelerator: "Alt+Space", reason: "refused" }] });
    expect(fallback).toContain("Ctrl + Alt + Space");
    expect(fallback).toContain("Alt+Space is taken");
    expect(fallback).toContain("Real-time voice assistant alternate shortcut");
    expect(fallback).not.toMatch(/Jarvis|Float hotkey/);
  });
  it("says when neither accelerator could be registered, and stays quiet before registration has answered", () => {
    const failures = [{ accelerator: "Alt+Space", reason: "refused" }, { accelerator: "Control+Alt+Space", reason: "already-registered" }];
    const text = jarvisHotkeyText({ ...base, registered: null, accelerator: null, label: "", usingFallback: false, failures });
    expect(text).toContain("could not be registered");
    expect(text).toContain("Real-time voice assistant global shortcut");
    expect(text).toContain("Float button");
    expect(text).not.toMatch(/Jarvis/);
    expect(jarvisHotkeyText({ ...base, registered: null, accelerator: null, label: "", usingFallback: false, failures: [] })).toBeNull();
    expect(jarvisHotkeyText(null)).toBeNull();
    expect(hotkeyLabel("Control+Alt+Space")).toBe("Ctrl + Alt + Space");
  });
});

describe("hotkey keycaps for the hover tooltip", () => {
  const base = { primary: "Alt+Space", fallback: "Control+Alt+Space", failures: [] as Array<{ accelerator: string; reason: string }> };
  it("shows the accelerator that actually registered, with its friendly keycap label", () => {
    expect(jarvisHotkeyKeys({ ...base, registered: "Alt+Space", accelerator: "Alt+Space", label: "Alt + Space", usingFallback: false }))
      .toEqual({ kind: "keys", keys: "Alt + Space", accelerator: "Alt+Space", usingFallback: false });
    // A bridge that leaves label empty still gets friendly keycaps from the real accelerator.
    expect(jarvisHotkeyKeys({ ...base, registered: "Alt+Space", accelerator: "Alt+Space", label: "", usingFallback: false }))
      .toEqual({ kind: "keys", keys: "Alt + Space", accelerator: "Alt+Space", usingFallback: false });
    expect(jarvisHotkeyKeys({ ...base, registered: "Alt+Space", accelerator: "Alt+Space", label: "Alt+Space", usingFallback: false }))
      .toMatchObject({ kind: "keys", keys: "Alt+Space" });
  });
  it("shows the real fallback accelerator as the alternate shortcut", () => {
    const fallback = jarvisHotkeyKeys({ ...base, registered: "Control+Alt+Space", accelerator: "Control+Alt+Space", label: "", usingFallback: true, failures: [{ accelerator: "Alt+Space", reason: "refused" }] });
    expect(fallback).toEqual({ kind: "keys", keys: "Ctrl + Alt + Space", accelerator: "Control+Alt+Space", usingFallback: true });
    expect(jarvisHotkeyKeys({ ...base, registered: "Control+Alt+Space", accelerator: null, label: "", usingFallback: true }))
      .toEqual({ kind: "keys", keys: "Ctrl + Alt + Space", accelerator: "Control+Alt+Space", usingFallback: true });
  });
  it("says unavailable only when registration failed, and stays unknown for a null or missing answer", () => {
    const failures = [{ accelerator: "Alt+Space", reason: "refused" }, { accelerator: "Control+Alt+Space", reason: "already-registered" }];
    expect(jarvisHotkeyKeys({ ...base, registered: null, accelerator: null, label: "", usingFallback: false, failures })).toEqual({ kind: "unavailable" });
    expect(jarvisHotkeyKeys({ ...base, registered: null, accelerator: null, label: "", usingFallback: false, failures: failures.slice(0, 1) })).toEqual({ kind: "unavailable" });
    expect(jarvisHotkeyKeys({ ...base, registered: null, accelerator: null, label: "", usingFallback: false, failures: [] })).toEqual({ kind: "unknown" });
    expect(jarvisHotkeyKeys(null)).toEqual({ kind: "unknown" });
    expect(jarvisHotkeyKeys(undefined)).toEqual({ kind: "unknown" });
  });
});
