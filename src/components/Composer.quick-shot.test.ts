// @vitest-environment happy-dom
// Unified capture entry: the composer keeps only its original screenshot camera (Alt+A). Recording lives inside that
// overlay's toolbar, so no separate recorder button renders even when the quickRecord bridge is present. Saved/failed
// recorder events still arrive as composer notices with the real output path.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot } from "@/state/store";
import { restoreComposerDraft } from "@/lib/drafts";

const fixture = vi.hoisted(() => ({ advanced: false, dispatch: vi.fn() }));
const ENGINE = "claude-3f0c2b1e-9d1a-4c55-8a51-0a3a6f1e2b7c";
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({
    state: { ...original.initialState, bots: [bot], liveCall: null, instances: [{
      instanceId: ENGINE, driverKind: "claudeAgent", displayName: "Claude", capabilities: { agentsMcp: false },
    }] },
    dispatch: fixture.dispatch,
  }) };
});
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/cloud-guest", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/cloud-guest")>(), useReactor: () => "user" }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => true }));
vi.mock("@/lib/interface-mode", () => ({ useAdvancedMode: () => fixture.advanced, setAdvancedMode: vi.fn() }));
vi.mock("./CallView", () => ({ CallButton: () => null }));
vi.mock("./GroupCallView", () => ({ GroupCallButton: () => null }));

import { Composer } from "./Composer";

const bot: Bot = {
  id: "atlas", threadId: "atlas-thread", name: "Atlas", title: "", description: "",
  color: "purple", notifications: false, unread: false, busy: false, messages: [], approvalMode: "ask",
  modelSelection: { instanceId: ENGINE, model: "fake" },
};

const capture = vi.fn(async () => null);
const recordStart = vi.fn(async () => ({ ok: true, started: true }));
let onSaved: ((info: { ok: true; path: string; name: string; bytes: number; durationMs: number; width: number; height: number; mimeType: string; format?: "mp4" | "webm"; audio?: { system: boolean; mic: boolean }; fallbackReason?: string | null; transcoded?: boolean; fps?: number; qualityLabel?: string; preset?: string; crf?: number } | null) => void) | undefined;
let onFailed: ((info: { code: string } | null) => void) | undefined;
const bridge = {
  quickShot: { capture, onShortcut: vi.fn(() => () => {}) },
  quickRecord: {
    start: recordStart,
    onSaved: vi.fn((cb: typeof onSaved) => { onSaved = cb; return () => {}; }),
    onFailed: vi.fn((cb: typeof onFailed) => { onFailed = cb; return () => {}; }),
  },
  onVoiceShortcut: vi.fn(() => () => {}),
};

let root: Root;
let container: HTMLDivElement;
const render = (props: Parameters<typeof Composer>[0]) => flushSync(() => root.render(createElement(Composer, props)));
const triggers = () => [...container.querySelectorAll<HTMLButtonElement>("[data-quick-shot-trigger]")];

beforeEach(() => {
  fixture.advanced = false;
  capture.mockClear();
  recordStart.mockClear();
  onSaved = undefined;
  onFailed = undefined;
  Object.defineProperty(window, "ogb", { value: bridge, configurable: true, writable: true });
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
  restoreComposerDraft(`bot:${bot.id}:${bot.threadId}`, { text: "", attachments: [] });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  flushSync(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  Reflect.deleteProperty(window, "ogb");
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("composer capture entry", () => {
  for (const advanced of [false, true]) {
    it(`renders exactly one screenshot camera and no standalone recorder button (${advanced ? "advanced" : "simple"} mode)`, () => {
      fixture.advanced = advanced;
      render({ bot });
      expect(triggers()).toHaveLength(1);
      expect(triggers()[0]!.getAttribute("aria-label")).toBe("Screenshot (Alt+A)");
      expect(triggers()[0]!.getAttribute("title")).toBe("Screenshot (Alt+A)");
      expect(container.querySelectorAll("svg.lucide-camera")).toHaveLength(1);
      expect(container.querySelector("[data-quick-record-trigger]")).toBeNull();
      expect(container.querySelector("svg.lucide-video")).toBeNull();
      expect(container.querySelector('button[aria-label*="Record screen"]')).toBeNull();
      expect(container.querySelector('button[title*="Record screen"]')).toBeNull();
      expect(container.textContent).not.toContain("Record screen");
    });
  }

  it("the only camera button opens the screenshot overlay flow and never calls quickRecord.start", () => {
    render({ bot });
    flushSync(() => triggers()[0]!.click());
    expect(capture).toHaveBeenCalledTimes(1);
    expect(recordStart).not.toHaveBeenCalled();
  });

  it("a finished MP4 recording is auto-attached as a video attachment and the notice names its real path", () => {
    render({ bot });
    expect(bridge.quickRecord.onSaved).toHaveBeenCalledTimes(1);
    expect(typeof onSaved).toBe("function");
    const savedPath = "C:\\Users\\eternal\\Videos\\MengBot\\MengBot-录屏-20261227-033000.mp4";
    flushSync(() => onSaved?.({ ok: true, path: savedPath, name: "MengBot-录屏-20261227-033000.mp4", bytes: 1_234_567, durationMs: 2432, width: 1920, height: 1080, mimeType: "video/mp4", format: "mp4", audio: { system: true, mic: true }, fallbackReason: null, transcoded: true, fps: 30, qualityLabel: "高清", preset: "medium", crf: 17 }));
    expect(container.textContent).toContain("Screen recording saved and added to the input");
    expect(container.textContent).toContain("1920×1080 · 30fps · 高清 · H.264 CRF17 medium");
    expect(container.textContent).toContain(savedPath);
    expect(container.textContent).toContain("MengBot-录屏-20261227-033000.mp4");
    expect(container.textContent).toContain("1.2 MB");
    expect(container.querySelector("svg.lucide-video")).not.toBeNull();
    expect([...container.querySelectorAll("[title]")].some((element) => element.getAttribute("title") === savedPath)).toBe(true);
    expect(container.textContent).toContain("VIDEO");
    expect(triggers()).toHaveLength(1);
    // Still an ordinary composer attachment chip: the person can remove it before sending.
    expect(container.querySelector('button[aria-label="Remove file"]')).not.toBeNull();
  });

  it("a WebM fallback recording is still attached and the notice honestly says MP4 conversion was unavailable", () => {
    render({ bot });
    const savedPath = "C:\\Users\\eternal\\Videos\\MengBot\\MengBot-录屏-20261227-033100.webm";
    flushSync(() => onSaved?.({ ok: true, path: savedPath, name: "MengBot-录屏-20261227-033100.webm", bytes: 193_173, durationMs: 2432, width: 960, height: 540, mimeType: "video/webm", format: "webm", audio: { system: false, mic: true }, fallbackReason: "ffmpeg-not-found", transcoded: false }));
    expect(container.textContent).toContain("Screen recording saved and added to the input (MP4 conversion unavailable; kept as WebM)");
    expect(container.textContent).toContain(savedPath);
    expect(container.querySelector("svg.lucide-video")).not.toBeNull();
    expect(container.textContent).toContain("VIDEO");
  });

  it("an oversized recording is still saved but is not attached, with the path in the notice", () => {
    render({ bot });
    const savedPath = "C:\\Users\\eternal\\Videos\\MengBot\\MengBot-录屏-20261227-033200.mp4";
    flushSync(() => onSaved?.({ ok: true, path: savedPath, name: "MengBot-录屏-20261227-033200.mp4", bytes: 2 * 1024 * 1024 * 1024 + 1, durationMs: 1000, width: 960, height: 540, mimeType: "video/mp4", format: "mp4", audio: { system: true, mic: false }, fallbackReason: null, transcoded: true }));
    expect(container.textContent).toContain("too large to attach automatically");
    expect(container.textContent).toContain(savedPath);
    expect(container.querySelector("svg.lucide-video")).toBeNull();
    expect(container.textContent).not.toContain("VIDEO");
  });

  it("recorder failures still surface a notice, including unsupported platforms", () => {
    render({ bot });
    expect(typeof onFailed).toBe("function");
    flushSync(() => onFailed?.({ code: "unsupported-platform" }));
    expect(container.textContent).toContain("Screen recording is not available on this system yet.");
    // A second record request while one is running is not a failure: the notice says the existing bar must be stopped first.
    flushSync(() => onFailed?.({ code: "busy" }));
    expect(container.textContent).toContain("A recording is already running. Stop or cancel it from the floating control bar first.");
    expect(container.textContent).not.toContain("Screen recording failed. Please try again.");
    flushSync(() => onFailed?.({ code: "capture-denied" }));
    expect(container.textContent).toContain("Screen recording failed. Please try again.");
    flushSync(() => onFailed?.({ code: "invalid-size" }));
    expect(container.textContent).toContain("2 GB safety limit");
    expect(container.textContent).toContain("4K/2K");
  });
});
