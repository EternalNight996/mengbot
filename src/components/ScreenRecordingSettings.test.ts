// @vitest-environment happy-dom
// Settings → 录屏 card: renders only with the desktop preload bridge, shows the same persisted values as the overlay,
// sends validated partial patches, reflects the resolved bitrate/CRF summary and reports failures honestly.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ScreenRecordingSettings, recordSettingsBridge, screenRecordingSettingsAvailable } from "./ScreenRecordingSettings";

const profiles: Record<string, { label: string; bitrate: number; crf: number; preset: string }> = {
  standard: { label: "标准", bitrate: 6_000_000, crf: 23, preset: "veryfast" },
  high: { label: "高清", bitrate: 12_000_000, crf: 20, preset: "fast" },
  small: { label: "小文件", bitrate: 3_000_000, crf: 26, preset: "veryfast" },
};
function viewOf(settings: QuickRecordSettings): QuickRecordSettingsView {
  const profile = profiles[settings.quality]!;
  const label = settings.resolution === "original" ? "原始" : settings.resolution;
  return { ...settings, resolutionLabel: label, maxHeight: settings.resolution === "original" ? null : Number.parseInt(settings.resolution, 10), qualityLabel: profile.label, videoBitsPerSecond: profile.bitrate * (settings.fps === 60 ? 1.25 : 1), audioBitsPerSecond: 128_000, transcode: { crf: profile.crf, preset: profile.preset }, summary: label + " · " + settings.fps + "fps · " + profile.label };
}

let settings: QuickRecordSettings;
const get = vi.fn(async () => viewOf(settings));
const set = vi.fn(async (patch: Partial<QuickRecordSettings>) => { settings = { ...settings, ...patch }; return viewOf(settings); });
let root: Root;
let host: HTMLDivElement;
const render = () => flushSync(() => root.render(createElement(ScreenRecordingSettings)));
const button = (id: string) => host.querySelector<HTMLButtonElement>('[data-testid="' + id + '"]')!;
const settle = async () => { for (let i = 0; i < 3; i += 1) { await new Promise((resolve) => setTimeout(resolve, 0)); flushSync(() => {}); } };

beforeEach(() => {
  settings = { resolution: "original", fps: 30, quality: "standard" };
  get.mockClear(); set.mockClear();
  Object.defineProperty(window, "ogb", { value: { quickRecordSettings: { get, set } }, configurable: true, writable: true });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  Reflect.deleteProperty(window, "ogb");
  vi.restoreAllMocks();
});

describe("Settings → Screen recording", () => {
  it("is hidden when the desktop bridge is absent (plain browser renderer)", () => {
    Reflect.deleteProperty(window, "ogb");
    render();
    expect(recordSettingsBridge()).toBeNull();
    expect(screenRecordingSettingsAvailable()).toBe(false);
    expect(host.innerHTML).toBe("");
  });

  it("renders resolution cap, frame rate and quality controls from the persisted values with defaults checked", async () => {
    render();
    await settle();
    expect(get).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain("Screen recording");
    expect(host.querySelector("[data-screen-recording-settings]")?.getAttribute("data-recording-summary")).toBe("原始 · 30fps · 标准");
    for (const id of ["original", "1440p", "1080p", "720p"]) expect(button("recording-resolution-" + id).getAttribute("aria-checked")).toBe(id === "original" ? "true" : "false");
    expect(button("recording-fps-30").getAttribute("aria-checked")).toBe("true");
    expect(button("recording-fps-60").getAttribute("aria-checked")).toBe("false");
    expect(button("recording-quality-standard").getAttribute("aria-checked")).toBe("true");
    expect(button("recording-quality-high").textContent).toBe("High");
    expect(host.querySelector('[role="status"]')?.textContent).toContain("原始 · 30fps · 标准");
    expect(host.textContent).toContain("6 Mbps");
    expect(host.textContent).toContain("H.264 CRF23 veryfast");
    expect(host.textContent).toContain("screenshot selection toolbar");
  });

  it("sends validated patches through preload IPC and shows the newly resolved summary after each save", async () => {
    render();
    await settle();
    flushSync(() => button("recording-resolution-1080p").click());
    await settle();
    expect(set).toHaveBeenLastCalledWith({ resolution: "1080p" });
    expect(host.querySelector("[data-screen-recording-settings]")?.getAttribute("data-recording-summary")).toBe("1080p · 30fps · 标准");
    expect(button("recording-resolution-1080p").getAttribute("aria-checked")).toBe("true");

    flushSync(() => button("recording-fps-60").click());
    await settle();
    expect(set).toHaveBeenLastCalledWith({ fps: 60 });
    expect(host.querySelector("[data-screen-recording-settings]")?.getAttribute("data-recording-summary")).toBe("1080p · 60fps · 标准");
    expect(host.querySelector('[role="status"]')?.textContent).toContain("7.5 Mbps");
    expect(host.querySelector('[role="status"]')?.textContent).toContain("H.264 CRF23 veryfast");

    flushSync(() => button("recording-quality-high").click());
    await settle();
    expect(set).toHaveBeenLastCalledWith({ quality: "high" });
    expect(host.querySelector("[data-screen-recording-settings]")?.getAttribute("data-recording-summary")).toBe("1080p · 60fps · 高清");
    expect(host.querySelector('[role="status"]')?.textContent).toContain("15 Mbps");
    expect(host.querySelector('[role="status"]')?.textContent).toContain("H.264 CRF20 fast");
    expect(button("recording-quality-high").getAttribute("aria-checked")).toBe("true");
    expect(host.textContent).toContain("CRF20 fast");
  });

  it("falls back to the nested quickRecord bridge on older preloads and reports save/load failures", async () => {
    const nestedGet = vi.fn(async () => viewOf(settings));
    const nestedSet = vi.fn(async () => { throw new Error("disk full"); });
    Object.defineProperty(window, "ogb", { value: { quickRecord: { getSettings: nestedGet, setSettings: nestedSet } }, configurable: true, writable: true });
    expect(recordSettingsBridge()).not.toBeNull();
    render();
    await settle();
    expect(nestedGet).toHaveBeenCalledTimes(1);
    flushSync(() => button("recording-quality-small").click());
    await settle();
    expect(nestedSet).toHaveBeenCalledWith({ quality: "small" });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Couldn't save recording settings");
    expect(host.querySelector("[data-screen-recording-settings]")?.getAttribute("data-recording-summary")).toBe("原始 · 30fps · 标准");
  });

  it("reloads persisted values on a fresh mount (next Settings visit or next app launch)", async () => {
    settings = { resolution: "720p", fps: 60, quality: "small" };
    render();
    await settle();
    expect(host.querySelector("[data-screen-recording-settings]")?.getAttribute("data-recording-summary")).toBe("720p · 60fps · 小文件");
    expect(button("recording-resolution-720p").getAttribute("aria-checked")).toBe("true");
    expect(button("recording-fps-60").getAttribute("aria-checked")).toBe("true");
    expect(button("recording-quality-small").getAttribute("aria-checked")).toBe("true");
    expect(host.querySelector('[role="status"]')?.textContent).toContain("3.75 Mbps");
    expect(host.querySelector('[role="status"]')?.textContent).toContain("H.264 CRF26 veryfast");
  });
});
