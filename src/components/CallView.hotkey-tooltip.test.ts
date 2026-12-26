// @vitest-environment happy-dom
// The real-time call entry in the composer (CallButton -> CallTargetButton): hovering or keyboard-focusing it shows
// the shortcut window.ogb.jarvis.hotkeyInfo reports as really registered, with Escape/blur/hover-leave hiding it.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppState, Bot } from "@/state/store";
import type { JarvisHotkeyInfo } from "@/lib/jarvis-orb-bridge";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fixture = vi.hoisted(() => ({ dictation: false }));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return {
    ...original,
    useStore: () => ({
      state: { ...original.initialState, config: { tts: { configured: true, ready: true, voice: "v" } } as AppState["config"] },
      dispatch: vi.fn(),
    }),
  };
});
vi.mock("./DesktopCapabilities", async (importOriginal) => ({
  ...await importOriginal<typeof import("./DesktopCapabilities")>(),
  useDesktopCapabilities: () => ({
    capabilities: fixture.dictation
      ? { dictation: { available: true, engine: "apple-speech", onDevice: true }, host: { platform: "darwin", packaged: true }, localComputer: { available: false } }
      : { dictation: { available: false, reasonCode: "unsupported-platform" }, host: { platform: "win32", packaged: true }, localComputer: { available: false } },
    ready: true,
  }),
}));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));

const { CallButton } = await import("./CallView");
const { configureLiveMedia, resetLiveMedia } = await import("@/lib/live-call-media");
const { setCallMode } = await import("@/lib/call-mode");
const { endCall } = await import("@/lib/call");

const BASE = { primary: "Alt+Space", fallback: "Control+Alt+Space", failures: [] as Array<{ accelerator: string; reason: string }> };
const PRIMARY: JarvisHotkeyInfo = { ...BASE, registered: "Alt+Space", accelerator: "Alt+Space", label: "Alt + Space", usingFallback: false };
const FALLBACK: JarvisHotkeyInfo = { ...BASE, registered: "Control+Alt+Space", accelerator: "Control+Alt+Space", label: "", usingFallback: true, failures: [{ accelerator: "Alt+Space", reason: "refused" }] };
const UNAVAILABLE: JarvisHotkeyInfo = { ...BASE, registered: null, accelerator: null, label: "", usingFallback: false, failures: [{ accelerator: "Alt+Space", reason: "refused" }, { accelerator: "Control+Alt+Space", reason: "already-registered" }] };

const atlas: Bot = {
  id: "atlas", threadId: "thread-atlas", name: "Atlas", title: "", description: "", notifications: true, color: "green",
  unread: false, messages: [], voice: "v", modelSelection: { instanceId: "fake", model: "fake" },
};

let root: Root;
let host: HTMLDivElement;
const button = () => host.querySelector<HTMLButtonElement>('[data-call-button="composer"]')!;
const tooltip = () => host.querySelector<HTMLElement>('[role="tooltip"]');
const byTestId = <T extends Element = HTMLElement>(id: string) => host.querySelector<T>(`[data-testid="${id}"]`);
const kbds = () => [...host.querySelectorAll("kbd")].map((key) => key.textContent);
const bridge = (hotkeyInfo: () => Promise<JarvisHotkeyInfo | null>) => ({
  platform: "win32", speechStart: vi.fn(), speechStop: vi.fn(async () => ({})), jarvis: { hotkeyInfo },
}) as unknown as NonNullable<Window["ogb"]>;

const settle = async () => { await Promise.resolve(); await Promise.resolve(); };
const mount = async () => {
  await act(async () => {
    root.render(createElement(CallButton, { bot: atlas, placement: "composer" }));
    await settle();
  });
};
const hover = async () => {
  await act(async () => { button().dispatchEvent(new MouseEvent("mouseover", { bubbles: true, relatedTarget: null })); });
};
const wait = async (ms: number) => { await act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); }); };
const focus = async () => { await act(async () => { button().focus(); await settle(); }); };
const escape = async () => { await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); }); };

beforeEach(() => {
  fixture.dictation = false;
  setCallMode("turns");
  configureLiveMedia({ getUserMedia: () => new Promise<MediaStream>(() => {}) });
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
  setCallMode("turns");
  vi.restoreAllMocks();
});

describe("real-time call button shortcut tooltip", () => {
  it("shows Alt + Space on hover after the intent delay, links it with aria-describedby and hides it on Escape", async () => {
    const hotkeyInfo = vi.fn(async () => PRIMARY);
    window.ogb = bridge(hotkeyInfo);
    await mount();
    const control = button();
    expect(control.getAttribute("aria-label")).toBe("Live call with Atlas");
    expect(hotkeyInfo).toHaveBeenCalledTimes(1);
    // The custom tooltip replaces the native title; the accessible name stays on the button.
    expect(control.getAttribute("title")).toBeNull();
    expect(control.getAttribute("aria-keyshortcuts")).toBe("Alt+Space");
    expect(control.getAttribute("aria-describedby")).toBeNull();
    expect(tooltip()).toBeNull();
    await hover();
    // 300ms intent delay: not shown on the first frame of hover.
    expect(tooltip()).toBeNull();
    await wait(340);
    const tip = tooltip()!;
    expect(tip).not.toBeNull();
    expect(tip.getAttribute("data-hotkey-state")).toBe("keys");
    expect(tip.className.split(" ")).toEqual(expect.arrayContaining(["pointer-events-none", "absolute", "z-50", "bottom-full", "right-0"]));
    expect(control.getAttribute("aria-describedby")).toBe(tip.id);
    expect(tip.textContent).toContain("Real-time voice assistant");
    expect(tip.textContent).toContain("Live call");
    expect(tip.textContent).toContain("Folds into the floating bar once connected");
    expect(kbds()).toEqual(["Alt", "Space"]);
    expect(byTestId("hotkey-keys")!.getAttribute("aria-label")).toBe("Alt + Space");
    expect(byTestId("hotkey-keys")!.getAttribute("data-hotkey-fallback")).toBeNull();
    await escape();
    expect(tooltip()).toBeNull();
    expect(control.getAttribute("aria-describedby")).toBeNull();
    // Leaving the button closes the hint too; the real shortcut stays advertised on the button.
    await hover();
    await wait(340);
    expect(tooltip()).not.toBeNull();
    await act(async () => { control.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body })); });
    expect(tooltip()).toBeNull();
    expect(control.getAttribute("aria-keyshortcuts")).toBe("Alt+Space");
  });

  it("opens at once for keyboard focus-visible and closes on blur", async () => {
    window.ogb = bridge(async () => PRIMARY);
    await mount();
    expect(tooltip()).toBeNull();
    await focus();
    const tip = tooltip()!;
    expect(tip).not.toBeNull();
    expect(button().getAttribute("aria-describedby")).toBe(tip.id);
    expect(kbds()).toEqual(["Alt", "Space"]);
    await act(async () => { button().blur(); await settle(); });
    expect(tooltip()).toBeNull();
    expect(button().getAttribute("aria-describedby")).toBeNull();
  });

  it("shows the actual fallback keys Ctrl + Alt + Space when Alt + Space was taken", async () => {
    window.ogb = bridge(async () => FALLBACK);
    await mount();
    expect(button().getAttribute("aria-keyshortcuts")).toBe("Control+Alt+Space");
    await focus();
    const keys = byTestId("hotkey-keys")!;
    expect(kbds()).toEqual(["Ctrl", "Alt", "Space"]);
    expect(keys.getAttribute("aria-label")).toBe("Ctrl + Alt + Space");
    expect(keys.getAttribute("data-hotkey-fallback")).toBe("true");
    expect(keys.getAttribute("title")).toContain("alternate shortcut");
    expect(byTestId("hotkey-hint")!.textContent).toBe("Folds into the floating bar once connected");
    expect(button().getAttribute("aria-describedby")).toBe(tooltip()!.id);
  });

  it("says the shortcut is unavailable, with no keycaps and no aria-keyshortcuts, when both accelerators were refused", async () => {
    window.ogb = bridge(async () => UNAVAILABLE);
    await mount();
    expect(button().getAttribute("aria-keyshortcuts")).toBeNull();
    await focus();
    expect(tooltip()!.getAttribute("data-hotkey-state")).toBe("unavailable");
    expect(kbds()).toEqual([]);
    expect(byTestId("hotkey-keys")).toBeNull();
    expect(byTestId("hotkey-unavailable")!.textContent).toBe("Shortcut unavailable");
    expect(byTestId("hotkey-unavailable")!.getAttribute("title")).toBe("Alt + Space and Ctrl + Alt + Space are both taken on this computer.");
    expect(byTestId("hotkey-hint")!.textContent).toBe("Alt + Space and Ctrl + Alt + Space are both taken on this computer.");
  });

  it("keeps the ordinary hint without keycaps in a browser with no jarvis bridge, or an older bridge without hotkeyInfo", async () => {
    window.ogb = { platform: "win32", speechStart: vi.fn(), speechStop: vi.fn(async () => ({})) } as unknown as NonNullable<Window["ogb"]>;
    await mount();
    expect(button().getAttribute("aria-label")).toBe("Live call with Atlas");
    expect(button().getAttribute("aria-keyshortcuts")).toBeNull();
    await focus();
    expect(tooltip()).not.toBeNull();
    expect(tooltip()!.getAttribute("data-hotkey-state")).toBe("unknown");
    expect(kbds()).toEqual([]);
    expect(byTestId("hotkey-keys")).toBeNull();
    expect(byTestId("hotkey-unavailable")).toBeNull();
    expect(byTestId("hotkey-hint")!.textContent).toBe("Folds into the floating bar once connected");
    expect(host.textContent).toContain("Real-time voice assistant");
    await escape();
    // Leave the focused button before re-rendering it with another bridge, so focus-visible fires again.
    await act(async () => { button().blur(); await settle(); });
    // An older desktop bridge exposes jarvis without hotkeyInfo: same ordinary hint, no keycaps.
    window.ogb = { platform: "win32", speechStart: vi.fn(), speechStop: vi.fn(async () => ({})), jarvis: { start: vi.fn() } } as unknown as NonNullable<Window["ogb"]>;
    await mount();
    await focus();
    expect(tooltip()!.getAttribute("data-hotkey-state")).toBe("unknown");
    expect(kbds()).toEqual([]);
  });

  it("leaves the turns call button untouched: native title, no hotkey lookup and no tooltip", async () => {
    fixture.dictation = true;
    setCallMode("turns");
    const hotkeyInfo = vi.fn(async () => PRIMARY);
    window.ogb = bridge(hotkeyInfo);
    await mount();
    const control = button();
    expect(control.getAttribute("aria-label")).toBe("Call Atlas");
    expect(control.getAttribute("title")).toBe("Call Atlas");
    expect(control.getAttribute("aria-keyshortcuts")).toBeNull();
    expect(hotkeyInfo).not.toHaveBeenCalled();
    await hover();
    await wait(340);
    await focus();
    expect(tooltip()).toBeNull();
    expect(control.getAttribute("aria-describedby")).toBeNull();
  });
});
