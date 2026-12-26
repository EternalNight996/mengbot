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
const resolutionLabels: Record<QuickRecordResolution, string> = { original: "原始", "1440p": "2K", "2160p": "4K", "4320p": "8K", "1080p": "1080p", "720p": "720p" };
const nominalSizes: Record<string, [number, number]> = { "1080p": [1920, 1080], "2K": [2560, 1440], "4K": [3840, 2160], "8K": [7680, 4320] };
/** Mirrors core.computeVideoBitsPerSecond for ACTUAL output width x height: <=1080p exact base, larger sub-linear (^0.87), 60fps ×1.25, 150 Mbps cap. */
function actualBits(quality: QuickRecordQuality, fps: 30 | 60, width: number, height: number): number {
  const profile = profiles[quality]!;
  const factor = Math.pow(Math.max(1, (width * height) / (1920 * 1080)), 0.87);
  const raw = profile.bitrate * (fps === 60 ? 1.25 : 1) * factor;
  return Math.min(150_000_000, factor > 1 ? Math.round(raw / 1_000_000) * 1_000_000 : Math.round(raw));
}
function viewOf(settings: QuickRecordSettings): QuickRecordSettingsView {
  const profile = profiles[settings.quality]!;
  const label = resolutionLabels[settings.resolution];
  const example = (exampleLabel: string) => { const [width, height] = nominalSizes[exampleLabel]!; return { label: exampleLabel, width, height, videoBitsPerSecond: actualBits(settings.quality, settings.fps, width, height) }; };
  const examples = settings.resolution === "original" ? ["1080p", "2K", "4K", "8K"].map(example)
    : ["1080p", "720p", "1080p"].includes(settings.resolution) ? [example("1080p")] : [example("1080p"), example(label)];
  // No final videoBitsPerSecond: only the base/reference rates and explanatory nominal examples exist before recording.
  return { ...settings, resolutionLabel: label, maxHeight: settings.resolution === "original" ? null : Number.parseInt(settings.resolution, 10), qualityLabel: profile.label, baseVideoBitsPerSecond: profile.bitrate, fpsBitrateFactor: settings.fps === 60 ? 1.25 : 1, referenceVideoBitsPerSecond: actualBits(settings.quality, settings.fps, 1920, 1080), bitrateExamples: examples, audioBitsPerSecond: 128_000, transcode: { crf: profile.crf, preset: profile.preset }, summary: label + " · " + settings.fps + "fps · " + profile.label };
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
    for (const id of ["original", "1440p", "2160p", "4320p", "1080p", "720p"]) expect(button("recording-resolution-" + id).getAttribute("aria-checked")).toBe(id === "original" ? "true" : "false");
    expect(button("recording-resolution-1440p").textContent).toBe("2K (2560×1440)");
    expect(button("recording-resolution-2160p").textContent).toBe("4K (3840×2160)");
    expect(button("recording-resolution-4320p").textContent).toBe("8K (7680×4320) · Experimental");
    expect(host.querySelector('[data-testid="recording-8k-warning"]')?.textContent).toContain("8K is experimental");
    expect(host.querySelector('[data-testid="recording-8k-warning"]')?.textContent).toContain("real 8K display source");
    expect(button("recording-fps-30").getAttribute("aria-checked")).toBe("true");
    expect(button("recording-fps-60").getAttribute("aria-checked")).toBe("false");
    expect(button("recording-quality-standard").getAttribute("aria-checked")).toBe("true");
    expect(button("recording-quality-high").textContent).toBe("High");
    expect(host.querySelector('[role="status"]')?.textContent).toContain("原始 · 30fps · 标准");
    expect(host.textContent).toContain("6 Mbps");
    expect(host.querySelector('[role="status"]')?.textContent).toContain("final bitrate is calculated from the actual output pixels");
    expect(host.querySelector('[role="status"]')?.textContent).toContain("2K ≈10 Mbps");
    expect(host.querySelector('[role="status"]')?.textContent).toContain("4K ≈20 Mbps");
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

  it("offers 4K/8K, shows the experimental warning, and reports pixel-scaled bitrates for 4K 30/60 and capped 8K High", async () => {
    render();
    await settle();
    flushSync(() => button("recording-resolution-2160p").click());
    await settle();
    expect(set).toHaveBeenLastCalledWith({ resolution: "2160p" });
    expect(host.querySelector("[data-screen-recording-settings]")?.getAttribute("data-recording-summary")).toBe("4K · 30fps · 标准");
    expect(host.querySelector('[role="status"]')?.textContent).toContain("20 Mbps");
    expect(host.querySelector('[role="status"]')?.textContent).toContain("H.264 CRF23 veryfast");
    // A 4K CAP with Standard is phrased as base + example, not as a fixed final bitrate; actual output decides.
    const fourKStatus = host.querySelector('[role="status"]')?.textContent ?? "";
    expect(fourKStatus).toContain("selected cap 4K · 30fps · 标准");
    expect(fourKStatus).toContain("1080p ≈6 Mbps");
    expect(fourKStatus).toContain("4K ≈20 Mbps");
    expect(fourKStatus).not.toContain("· 20 Mbps recording");
    expect(button("recording-resolution-2160p").getAttribute("aria-checked")).toBe("true");

    flushSync(() => button("recording-fps-60").click());
    await settle();
    expect(set).toHaveBeenLastCalledWith({ fps: 60 });
    expect(host.querySelector("[data-screen-recording-settings]")?.getAttribute("data-recording-summary")).toBe("4K · 60fps · 标准");
    expect(host.querySelector('[role="status"]')?.textContent).toContain("25 Mbps");

    flushSync(() => button("recording-quality-high").click());
    await settle();
    expect(set).toHaveBeenLastCalledWith({ quality: "high" });
    expect(host.querySelector("[data-screen-recording-settings]")?.getAttribute("data-recording-summary")).toBe("4K · 60fps · 高清");
    expect(host.querySelector('[role="status"]')?.textContent).toContain("50 Mbps");
    expect(host.querySelector('[role="status"]')?.textContent).toContain("H.264 CRF20 fast");

    flushSync(() => button("recording-resolution-4320p").click());
    await settle();
    expect(set).toHaveBeenLastCalledWith({ resolution: "4320p" });
    expect(host.querySelector("[data-screen-recording-settings]")?.getAttribute("data-recording-summary")).toBe("8K · 60fps · 高清");
    expect(host.querySelector('[role="status"]')?.textContent).toContain("150 Mbps");
    expect(host.querySelector('[role="status"]')?.textContent).toContain("H.264 CRF20 fast");
    expect(button("recording-resolution-4320p").getAttribute("aria-checked")).toBe("true");
    expect(button("recording-resolution-4320p").getAttribute("title")).toContain("8K is experimental");
    expect(host.querySelector('[data-testid="recording-8k-warning"]')?.textContent).toContain("slow to convert");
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
