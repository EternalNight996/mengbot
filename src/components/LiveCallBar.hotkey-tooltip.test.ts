// @vitest-environment happy-dom
// The Float button on a running Live call is the real-time voice assistant shortcut's other action: it reuses the
// tooltip with the float copy and the keys that really answer.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { JarvisHotkeyInfo } from "@/lib/jarvis-orb-bridge";
import { endCall } from "@/lib/call";
import { configureLiveMedia, resetLiveMedia, startLiveCall } from "@/lib/live-call-media";
import { StoreProvider, type Bot } from "@/state/store";
import { LiveCallBar } from "./LiveCallBar";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BASE = { primary: "Alt+Space", fallback: "Control+Alt+Space", failures: [] as Array<{ accelerator: string; reason: string }> };
const PRIMARY: JarvisHotkeyInfo = { ...BASE, registered: "Alt+Space", accelerator: "Alt+Space", label: "Alt + Space", usingFallback: false };
const FALLBACK: JarvisHotkeyInfo = { ...BASE, registered: "Control+Alt+Space", accelerator: "Control+Alt+Space", label: "", usingFallback: true, failures: [{ accelerator: "Alt+Space", reason: "refused" }] };
const bot: Bot = {
  id: "atlas", threadId: "thread-atlas", name: "Atlas", title: "", description: "", notifications: true,
  color: "green", unread: false, modelSelection: { instanceId: "claude", model: "test" }, messages: [],
};
const bridge = (hotkeyInfo: () => Promise<JarvisHotkeyInfo | null>) => ({
  start: vi.fn(async () => ({ ok: true })), stop: vi.fn(async () => ({ ok: true })), publish: vi.fn(),
  onMode: vi.fn(() => () => {}), onAction: vi.fn(() => () => {}), hotkeyInfo,
});
let host: HTMLDivElement;
let root: Root;
const mount = async () => {
  await act(async () => {
    root.render(createElement(StoreProvider, null, createElement(LiveCallBar, { bot })));
    await Promise.resolve(); await Promise.resolve();
  });
};
const jarvisButton = () => host.querySelector<HTMLButtonElement>("button[data-call-jarvis]");
const tooltip = () => host.querySelector<HTMLElement>('[role="tooltip"]');
const kbds = () => [...host.querySelectorAll("kbd")].map((key) => key.textContent);
const beginCall = () => {
  configureLiveMedia({ getUserMedia: () => new Promise<MediaStream>(() => {}) });
  void startLiveCall({ botId: bot.id, threadId: bot.threadId });
};
const focusFloat = async () => { await act(async () => { jarvisButton()!.focus(); await Promise.resolve(); }); };

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => { root.unmount(); });
  host.remove();
  resetLiveMedia();
  endCall();
  delete window.ogb;
  vi.restoreAllMocks();
});

describe("LiveCallBar Float button shortcut tooltip", () => {
  it("shows the float copy and the registered Alt + Space keys on keyboard focus, linked by aria-describedby, and hides on Escape", async () => {
    const hotkeyInfo = vi.fn(async () => PRIMARY);
    window.ogb = { platform: "win32", jarvis: bridge(hotkeyInfo) } as unknown as typeof window.ogb;
    beginCall();
    await mount();
    const button = jarvisButton()!;
    expect(button).not.toBeNull();
    expect(button.getAttribute("aria-label")).toBe("Float");
    expect(hotkeyInfo).toHaveBeenCalledTimes(1);
    // The custom tooltip replaces the native title on a bridge that reports the hotkey; the accessible name stays.
    expect(button.getAttribute("title")).toBeNull();
    expect(button.getAttribute("aria-keyshortcuts")).toBe("Alt+Space");
    expect(button.getAttribute("aria-describedby")).toBeNull();
    expect(tooltip()).toBeNull();
    await focusFloat();
    const tip = tooltip()!;
    expect(tip).not.toBeNull();
    expect(tip.getAttribute("data-variant")).toBe("float");
    expect(tip.getAttribute("data-placement")).toBe("top");
    expect(tip.getAttribute("data-hotkey-state")).toBe("keys");
    expect(tip.className.split(" ")).toEqual(expect.arrayContaining(["pointer-events-none", "absolute", "z-50", "bottom-full", "right-0"]));
    expect(button.getAttribute("aria-describedby")).toBe(tip.id);
    expect(tip.textContent).toContain("Real-time voice assistant");
    expect(tip.textContent).toContain("Float");
    expect(tip.textContent).not.toContain("Live call");
    expect(host.querySelector('[data-testid="hotkey-hint"]')!.textContent).toBe("Folds the call into a floating bar without hanging up");
    expect(kbds()).toEqual(["Alt", "Space"]);
    expect(host.querySelector('[data-testid="hotkey-keys"]')!.getAttribute("data-hotkey-fallback")).toBeNull();
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(tooltip()).toBeNull();
    expect(button.getAttribute("aria-describedby")).toBeNull();
    expect(jarvisButton()).toBe(button);
  });

  it("shows the real fallback keys Ctrl + Alt + Space on the Float tooltip when Alt + Space was taken", async () => {
    window.ogb = { platform: "win32", jarvis: bridge(async () => FALLBACK) } as unknown as typeof window.ogb;
    beginCall();
    await mount();
    const button = jarvisButton()!;
    expect(button.getAttribute("aria-keyshortcuts")).toBe("Control+Alt+Space");
    await focusFloat();
    expect(tooltip()!.getAttribute("data-variant")).toBe("float");
    expect(kbds()).toEqual(["Ctrl", "Alt", "Space"]);
    const keys = host.querySelector('[data-testid="hotkey-keys"]')!;
    expect(keys.getAttribute("aria-label")).toBe("Ctrl + Alt + Space");
    expect(keys.getAttribute("data-hotkey-fallback")).toBe("true");
    expect(keys.getAttribute("title")).toContain("alternate shortcut");
    expect(host.querySelector('[data-testid="hotkey-hint"]')!.textContent).toBe("Folds the call into a floating bar without hanging up");
    expect(button.getAttribute("aria-describedby")).toBe(tooltip()!.id);
  });

  it("keeps the native Float title and shows no custom tooltip on an older bridge without hotkeyInfo", async () => {
    window.ogb = { platform: "win32", jarvis: { start: vi.fn(async () => ({ ok: true })), stop: vi.fn(async () => ({ ok: true })), publish: vi.fn(), onMode: vi.fn(() => () => {}), onAction: vi.fn(() => () => {}) } } as unknown as typeof window.ogb;
    beginCall();
    await mount();
    const button = jarvisButton()!;
    expect(button.getAttribute("title")).toContain("always-on-top");
    expect(button.getAttribute("aria-keyshortcuts")).toBeNull();
    await focusFloat();
    expect(tooltip()).toBeNull();
    expect(button.getAttribute("aria-describedby")).toBeNull();
  });
});
