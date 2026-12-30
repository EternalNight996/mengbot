// @vitest-environment happy-dom
import { act, createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { endCall } from "@/lib/call";
import { configureLiveMedia, liveMedia, resetLiveMedia, startLiveCall } from "@/lib/live-call-media";
import { StoreProvider, type Bot } from "@/state/store";
import { LiveCallBar } from "./LiveCallBar";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const bot: Bot = {
  id: "atlas", threadId: "thread-atlas", name: "Atlas", title: "", description: "", notifications: true,
  color: "green", unread: false, modelSelection: { instanceId: "claude", model: "test" }, messages: [],
};
const bridge = (start: () => Promise<{ ok: boolean; reason?: string }>) => ({
  start: vi.fn(start), stop: vi.fn(async () => ({ ok: true })), publish: vi.fn(),
  onMode: vi.fn(() => () => {}), onAction: vi.fn(() => () => {}),
});
let host: HTMLDivElement;
let root: Root;
const mount = () => flushSync(() => root.render(createElement(StoreProvider, null, createElement(LiveCallBar, { bot }))));
const jarvisButton = () => host.querySelector<HTMLButtonElement>("button[data-call-jarvis]");
const beginCall = () => {
  configureLiveMedia({ getUserMedia: () => new Promise<MediaStream>(() => {}) });
  void startLiveCall({ botId: bot.id, threadId: bot.threadId });
};

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  resetLiveMedia();
  endCall();
  delete window.ogb;
  vi.unstubAllGlobals();
});

describe("LiveCallBar's real-time voice assistant orb entry", () => {
  it("is hidden in a browser preview or an older desktop without the orb bridge", () => {
    beginCall();
    mount();
    expect(host.textContent).toContain("Live with Atlas");
    expect(jarvisButton()).toBeNull();
  });

  it("shows a clear Float entry during a Live call when the desktop bridge is there", () => {
    window.ogb = { platform: "win32", jarvis: bridge(async () => ({ ok: true })) } as unknown as typeof window.ogb;
    beginCall();
    mount();
    const button = jarvisButton();
    expect(button).not.toBeNull();
    expect(button?.getAttribute("aria-label")).toBe("Float");
    expect(button?.title).toContain("always-on-top");
    expect(button?.disabled).toBe(false);
    expect(host.textContent).toContain("Float");
  });

  it("asks main to collapse into the orb and never cancels or replaces the running call", async () => {
    const jarvis = bridge(async () => ({ ok: true }));
    window.ogb = { platform: "win32", jarvis } as unknown as typeof window.ogb;
    beginCall();
    mount();
    await act(async () => { jarvisButton()!.click(); await Promise.resolve(); });
    expect(jarvis.start).toHaveBeenCalledTimes(1);
    expect(liveMedia().phase).toBe("starting");
    expect(host.querySelector("[role=status].text-warning")).toBeNull();
  });

  it("tells the person when the orb refused to open, and leaves the call bar in place", async () => {
    const jarvis = bridge(async () => ({ ok: false, reason: "window-failed" }));
    window.ogb = { platform: "win32", jarvis } as unknown as typeof window.ogb;
    beginCall();
    mount();
    await act(async () => { jarvisButton()!.click(); await Promise.resolve(); await Promise.resolve(); });
    expect(jarvis.start).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain("The floating bar could not open. The call is still running in this window.");
    expect(liveMedia().phase).toBe("starting");
    expect(jarvisButton()).not.toBeNull();
  });

  it("is not offered for a call notice or a remote call held on another device", () => {
    window.ogb = { platform: "win32", jarvis: bridge(async () => ({ ok: true })) } as unknown as typeof window.ogb;
    mount();
    expect(jarvisButton()).toBeNull();
  });
});
