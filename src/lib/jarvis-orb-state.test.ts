import { describe, expect, it } from "vitest";
import {
  ORB_ACTIVITIES, ORB_SPEAKING_THRESHOLD, audioRms, createOrbTracker, normalizeAudioLevel, smoothLevel, orbCaption, type OrbCallInput,
} from "./jarvis-orb-state";
import { ORB_THEMES, orbBlendColors, orbColorStep, orbColors, orbRgba, orbTheme, orbWords, resolveOrbLanguage } from "./jarvis-orb-theme";

const LIVE: OrbCallInput = { phase: "live", muted: false, caption: "", heard: "" };
/** Runs a steady input for long enough to settle the smoothed levels. */
function settle(tracker: ReturnType<typeof createOrbTracker>, input: OrbCallInput, levels: { mic: number; play: number }, from = 0, ms = 1_200) {
  let frame = tracker.update(input, levels, from);
  for (let at = from + 40; at <= from + ms; at += 40) frame = tracker.update(input, levels, at);
  return frame;
}

describe("orb level mapping and smoothing", () => {
  it("maps RMS to decibels, clamps and ignores silence or nonsense", () => {
    expect(normalizeAudioLevel(0)).toBe(0);
    expect(normalizeAudioLevel(-1)).toBe(0);
    expect(normalizeAudioLevel(Number.NaN)).toBe(0);
    expect(normalizeAudioLevel(0.0005)).toBe(0);
    expect(normalizeAudioLevel(0.5)).toBe(1);
    expect(normalizeAudioLevel(0.05)).toBeCloseTo(0.654, 2);
    expect(normalizeAudioLevel(0.005)).toBeCloseTo(0.269, 2);
  });
  it("computes RMS of sample blocks", () => {
    expect(audioRms([])).toBe(0);
    expect(audioRms([0.5, -0.5, 0.5, -0.5])).toBeCloseTo(0.5, 5);
    expect(audioRms([1, -1])).toBeCloseTo(1, 5);
  });
  it("attacks fast and releases slowly", () => {
    const rise = smoothLevel(0, 1, 40);
    const fall = smoothLevel(1, 0, 40);
    expect(rise).toBeGreaterThan(0.5);
    expect(fall).toBeGreaterThan(0.75);
    expect(smoothLevel(0.3, 1, 0)).toBe(0.3);
    expect(smoothLevel(0.3, Number.NaN, 40)).toBeLessThan(0.3);
    expect(smoothLevel(0.3, 1, 100_000)).toBeLessThanOrEqual(1);
  });
});

describe("orb activity", () => {
  it("stays idle when quiet and breathes listening when the microphone is loud", () => {
    const tracker = createOrbTracker();
    expect(settle(tracker, LIVE, { mic: 0, play: 0 }).activity).toBe("idle");
    const listening = settle(tracker, LIVE, { mic: 0.9, play: 0 });
    expect(listening.activity).toBe("listening");
    expect(listening.mic).toBeGreaterThan(0.8);
  });
  it("shows thinking after the person spoke until the bot answers", () => {
    const tracker = createOrbTracker();
    let frame = settle(tracker, { ...LIVE, heard: "帮我画一只猫" }, { mic: 0.9, play: 0 });
    expect(frame.activity).toBe("listening");
    frame = settle(tracker, { ...LIVE, heard: "帮我画一只猫" }, { mic: 0, play: 0 }, 2_000, 1_500);
    expect(frame.activity).toBe("thinking");
    expect(frame.caption).toBe("帮我画一只猫");
    expect(frame.captionRole).toBe("user");
    frame = settle(tracker, { ...LIVE, heard: "帮我画一只猫", caption: "好的，我来画" }, { mic: 0, play: 0 }, 4_000, 300);
    expect(frame.activity).toBe("idle");
    expect(frame.caption).toBe("好的，我来画");
    expect(frame.captionRole).toBe("assistant");
  });
  it("speaks with the bot voice, acts on a real tool step, and reports failure or a broken link in red", () => {
    const tracker = createOrbTracker();
    const speaking = settle(tracker, { ...LIVE, caption: "画好了" }, { mic: 0, play: 0.9 });
    expect(speaking.activity).toBe("speaking");
    expect(speaking.play).toBeGreaterThan(0.8);
    const acting = settle(createOrbTracker(), { ...LIVE, acting: true }, { mic: 0, play: 0 });
    expect(acting.activity).toBe("acting");
    expect(settle(createOrbTracker(), { ...LIVE }, { mic: 0, play: 0.9 }).play).toBeGreaterThan(ORB_SPEAKING_THRESHOLD);
    expect(settle(createOrbTracker(), { ...LIVE, phase: "failed" }, { mic: 0, play: 0 }).activity).toBe("error");
    expect(settle(createOrbTracker(), { ...LIVE, connection: "failed" }, { mic: 0, play: 0 }).activity).toBe("error");
    expect(settle(createOrbTracker(), { ...LIVE, phase: "starting" }, { mic: 0, play: 0 }).activity).toBe("thinking");
  });
  it("forces the microphone quiet while muted", () => {
    const frame = settle(createOrbTracker(), { ...LIVE, muted: true }, { mic: 0.9, play: 0 });
    expect(frame.activity).toBe("idle");
    expect(frame.muted).toBe(true);
    expect(frame.mic).toBe(0);
  });
  it("keeps one trimmed line of the newest words", () => {
    expect(orbCaption("  hello   world\n again ")).toBe("hello world again");
    const long = orbCaption("一二三四五六七八九十".repeat(12), 24);
    expect(long.startsWith("…")).toBe(true);
    expect(long.length).toBeLessThanOrEqual(24);
    const frame = settle(createOrbTracker(), { ...LIVE, caption: "final words here" }, { mic: 0, play: 0 });
    expect(frame.caption).toBe("final words here");
  });
  it("mirrors coarse task progress in activity and caption, and lets the bot\u2019s own speech win while it talks", () => {
    const tracker = createOrbTracker();
    const acted = settle(tracker, { ...LIVE, caption: "正在操作电脑…", progressActivity: "acting" }, { mic: 0, play: 0 });
    expect(acted.activity).toBe("acting");
    expect(acted.caption).toBe("正在操作电脑…");
    const thinking = settle(tracker, { ...LIVE, caption: "还在处理，比预期久一点…", progressActivity: "thinking" }, { mic: 0, play: 0 }, 1_300);
    expect(thinking.activity).toBe("thinking");
    expect(thinking.caption).toContain("还在处理");
    const speaking = settle(tracker, { ...LIVE, caption: "画好了", progressActivity: "thinking" }, { mic: 0, play: 0.8 }, 2_600);
    expect(speaking.activity).toBe("speaking");
    expect(speaking.caption).toBe("画好了");
  });
});

describe("orb theme", () => {
  it("maps every activity to its approved colour family and motion", () => {
    expect(ORB_ACTIVITIES).toEqual(["idle", "listening", "thinking", "acting", "speaking", "error"]);
    expect(ORB_THEMES.idle).toMatchObject({ palette: "cyan", motion: "breathe" });
    expect(ORB_THEMES.listening).toMatchObject({ palette: "cyan", motion: "breathe" });
    expect(ORB_THEMES.thinking).toMatchObject({ palette: "violet", motion: "swirl" });
    expect(ORB_THEMES.acting).toMatchObject({ palette: "amber", motion: "pulse" });
    expect(ORB_THEMES.speaking).toMatchObject({ palette: "green", motion: "ripple" });
    expect(ORB_THEMES.error).toMatchObject({ palette: "red", motion: "shake" });
    const [r, g, b] = ORB_THEMES.thinking.primary as [number, number, number];
    expect(r).toBeGreaterThan(g); expect(b).toBeGreaterThan(g);
    const amber = ORB_THEMES.acting.primary as [number, number, number];
    expect(amber[0]).toBeGreaterThan(amber[1]); expect(amber[1]).toBeGreaterThan(amber[2]);
    const green = ORB_THEMES.speaking.primary as [number, number, number];
    expect(green[1]).toBeGreaterThan(green[0]); expect(green[1]).toBeGreaterThan(green[2]);
    const red = ORB_THEMES.error.primary as [number, number, number];
    expect(red[0]).toBeGreaterThan(red[1]);
    const cyan = ORB_THEMES.idle.primary as [number, number, number];
    expect(cyan[2]).toBeGreaterThan(cyan[0]);
  });
  it("falls back to idle for unknown activities and formats rgba safely", () => {
    expect(orbTheme("dancing")).toBe(ORB_THEMES.idle);
    expect(orbTheme(null)).toBe(ORB_THEMES.idle);
    expect(orbRgba([1, 2, 3], 2)).toBe("rgba(1,2,3,1.000)");
    expect(orbRgba([300, -4, 3.6], 0.5)).toBe("rgba(255,0,4,0.500)");
  });
  it("eases state colours smoothly instead of snapping between palettes", () => {
    const cyan = orbColors(ORB_THEMES.listening);
    const violet = orbColors(ORB_THEMES.thinking);
    const half = orbBlendColors(cyan, violet, 0.5);
    expect(half.primary).toEqual([(cyan.primary[0]! + violet.primary[0]!) / 2, (cyan.primary[1]! + violet.primary[1]!) / 2, (cyan.primary[2]! + violet.primary[2]!) / 2]);
    expect(orbBlendColors(cyan, violet, 0).primary).toEqual(cyan.primary);
    expect(orbBlendColors(cyan, violet, 5).primary).toEqual(violet.primary);
    // One 16 ms frame moves only part of the way; after a second the colour has almost arrived.
    const oneFrame = orbColorStep(cyan, violet, 16, 6);
    expect(oneFrame.primary[0]!).toBeGreaterThan(cyan.primary[0]!);
    expect(oneFrame.primary[0]!).toBeLessThan(half.primary[0]!);
    const settled = orbColorStep(cyan, violet, 2_000, 6);
    expect(settled.primary[0]!).toBeCloseTo(violet.primary[0]!, 1);
    expect(orbColorStep(cyan, violet, Number.NaN, 6).primary).toEqual(cyan.primary);
  });
  it("speaks Chinese chrome on Chinese desktops and English otherwise", () => {
    expect(resolveOrbLanguage("zh-CN")).toBe("zh");
    expect(resolveOrbLanguage("zh_TW")).toBe("zh-tw");
    expect(resolveOrbLanguage("zh-HK")).toBe("zh-tw");
    expect(resolveOrbLanguage("en-US")).toBe("en");
    expect(resolveOrbLanguage(null)).toBe("en");
    expect(orbWords("zh").hangUp).toBe("挂断");
    expect(orbWords("zh-tw").hangUp).toBe("掛斷");
    expect(orbWords("zh").orbLabel).toBe("悬浮");
    expect(orbWords("zh-tw").orbLabel).toBe("懸浮");
    expect(orbWords("en").orbLabel).toBe("Float");
    expect(orbWords("en").status.speaking).toBe("Speaking");
  });
});
