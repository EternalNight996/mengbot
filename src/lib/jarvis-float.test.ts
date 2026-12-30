import { describe, expect, it } from "vitest";
import { EMPTY_LIVE_DIALOG, applyLiveTranscript, interruptLiveDialog, latestLiveDialogLines, liveDialogHistory } from "./live-dialog";
import { ORB_DEFAULT_SETTINGS, ORB_IDLE_FRAME, orbDialogView, orbStripConfigOf, shouldAutoEnterOrb, type OrbFrame, type OrbVideoView } from "./jarvis-orb-state";
import { ORB_STRIP_AUTO_COLLAPSE_MS, initialOrbStripState, orbStripActive, orbStripLine, orbStripOnClick, orbStripOnConfig, orbStripOnDragging, orbStripOnFrame, orbStripOnHistory, orbStripOnSettings, orbStripOnTouch } from "./jarvis-orb-strip";
import { ORB_WAVE_BARS, orbMeterSegments, orbWaveBars } from "./jarvis-orb-waves";

const liveFrame = (over: Partial<OrbFrame> = {}): OrbFrame => ({ ...ORB_IDLE_FRAME, phase: "live", ...over });
const cfg = { autoCollapse: true };

describe("floating preferences default ON and explicit OFF", () => {
  it("defaults every switch including auto entry to on", () => {
    expect(ORB_DEFAULT_SETTINGS).toMatchObject({ enabled: true, autoOrb: true, showWave: true, showCaptions: true, autoCollapse: true, alwaysOnTop: true, size: 112 });
    expect(shouldAutoEnterOrb(ORB_DEFAULT_SETTINGS)).toBe(true);
    expect(shouldAutoEnterOrb(null)).toBe(true);
    expect(shouldAutoEnterOrb({ enabled: false, autoOrb: true })).toBe(false);
    expect(shouldAutoEnterOrb({ enabled: true, autoOrb: false })).toBe(false);
    expect(orbStripConfigOf(ORB_DEFAULT_SETTINGS)).toEqual({ autoCollapse: true, showWave: true, showCaptions: true });
  });
});

describe("breathing strip state machine", () => {
  it("starts as the quiet ball, opens on real speech/answers and auto-collapses after about four quiet seconds", () => {
    let s = initialOrbStripState(cfg, 0);
    expect(s.open).toBe(false);
    expect(orbStripActive(liveFrame({ activity: "idle", mic: 0, play: 0 }))).toBe(false);
    s = orbStripOnFrame(s, liveFrame({ activity: "listening", mic: 0.5 }), 1000, cfg);
    expect(s.open).toBe(true);
    s = orbStripOnFrame(s, liveFrame({ activity: "idle" }), 2500, cfg);
    expect(s.open).toBe(true); // only 1.5 s quiet
    s = orbStripOnFrame(s, liveFrame({ activity: "idle" }), 1000 + ORB_STRIP_AUTO_COLLAPSE_MS - 1, cfg);
    expect(s.open).toBe(true);
    s = orbStripOnFrame(s, liveFrame({ activity: "idle" }), 1000 + ORB_STRIP_AUTO_COLLAPSE_MS, cfg);
    expect(s.open).toBe(false);
    // A later spoken word reopens it and restarts the quiet countdown.
    s = orbStripOnFrame(s, liveFrame({ activity: "speaking", play: 0.4 }), 9000, cfg);
    expect(s.open).toBe(true);
  });
  it("a growing real transcript counts as activity even below the level threshold", () => {
    let s = initialOrbStripState(cfg, 0);
    s = orbStripOnFrame(s, liveFrame({ dialog: { user: { text: "帮我看", final: false }, assistant: null, history: [] } }), 100, cfg);
    expect(s.open).toBe(true);
    s = orbStripOnFrame(s, liveFrame({ dialog: { user: { text: "帮我看一下", final: false }, assistant: null, history: [] } }), 3000, cfg);
    s = orbStripOnFrame(s, liveFrame({ dialog: { user: { text: "帮我看一下", final: false }, assistant: null, history: [] } }), 5000, cfg);
    expect(s.open).toBe(true);
    s = orbStripOnFrame(s, liveFrame({ dialog: { user: { text: "帮我看一下", final: false }, assistant: null, history: [] } }), 3000 + ORB_STRIP_AUTO_COLLAPSE_MS, cfg);
    expect(s.open).toBe(false);
  });
  it("single click toggles, double interaction keeps open while settings/history/drag is active, autoCollapse=false stays open", () => {
    let s = initialOrbStripState(cfg, 0);
    s = orbStripOnClick(s, 100, cfg); expect(s.open).toBe(true);
    s = orbStripOnSettings(s, true, 200); expect(s.settingsOpen).toBe(true);
    s = orbStripOnFrame(s, liveFrame(), 200 + 20_000, cfg); expect(s.open).toBe(true); // never folds under the pointer while settings are open
    s = orbStripOnSettings(s, false, 20_500); expect(s.settingsOpen).toBe(false);
    expect(orbStripOnFrame(s, liveFrame(), 20_500 + ORB_STRIP_AUTO_COLLAPSE_MS - 1, cfg).open).toBe(true);
    s = orbStripOnFrame(s, liveFrame(), 20_500 + ORB_STRIP_AUTO_COLLAPSE_MS, cfg); expect(s.open).toBe(false);
    s = orbStripOnClick(s, 30_000, cfg); expect(s.open).toBe(true);
    s = orbStripOnHistory(s, true, 30_100); expect(s.historyOpen).toBe(true);
    expect(orbStripOnFrame(s, liveFrame(), 60_000, cfg).open).toBe(true);
    s = orbStripOnHistory(s, false, 60_000);
    s = orbStripOnDragging(s, true, 60_100); expect(orbStripOnFrame(s, liveFrame(), 90_000, cfg).open).toBe(true);
    s = orbStripOnDragging(s, false, 90_000); s = orbStripOnFrame(s, liveFrame(), 90_000 + ORB_STRIP_AUTO_COLLAPSE_MS, cfg); expect(s.open).toBe(false);
    s = orbStripOnClick(s, 100_000, cfg); expect(s.open).toBe(true); s = orbStripOnClick(s, 100_200, cfg); expect(s.open).toBe(false);
    const always = { autoCollapse: false };
    let a = initialOrbStripState(always, 0); expect(a.open).toBe(true);
    a = orbStripOnFrame(a, liveFrame(), 100_000, always); expect(a.open).toBe(true);
    const reopened = orbStripOnConfig({ ...initialOrbStripState(cfg, 0), open: false }, always, 500); expect(reopened.open).toBe(true);
    expect(orbStripOnFrame(initialOrbStripState(cfg, 0), liveFrame(), 10, { autoCollapse: true }).open).toBe(false);
  });
  it("keeps the strip open while Camera/Desktop prepares and refreshes the quiet countdown when the person operates a button", () => {
    const video = (over: Partial<OrbVideoView> = {}): OrbVideoView => ({ camera: "off", desktop: "off", active: null, available: true, ...over });
    // Even a folded strip opens for a real preparing frame and never auto-collapses mid-switch.
    let s = initialOrbStripState(cfg, 0);
    s = orbStripOnFrame(s, liveFrame({ video: video({ camera: "preparing", active: "camera" }) }), 100, cfg);
    expect(s.open).toBe(true);
    expect(s.lastActivityAt).toBe(100);
    s = orbStripOnFrame(s, liveFrame({ video: video({ camera: "preparing", active: "camera" }) }), 100 + ORB_STRIP_AUTO_COLLAPSE_MS + 500, cfg);
    expect(s.open).toBe(true); // still preparing: the quiet timer cannot fold it away
    expect(s.lastActivityAt).toBe(100 + ORB_STRIP_AUTO_COLLAPSE_MS + 500);
    // Once video is on (steady, not preparing), normal quiet folding resumes.
    s = orbStripOnFrame(s, liveFrame({ video: video({ camera: "on", active: "camera" }) }), s.lastActivityAt + ORB_STRIP_AUTO_COLLAPSE_MS - 1, cfg);
    expect(s.open).toBe(true);
    s = orbStripOnFrame(s, liveFrame({ video: video({ camera: "on", active: "camera" }) }), s.lastActivityAt + ORB_STRIP_AUTO_COLLAPSE_MS, cfg);
    expect(s.open).toBe(false);
    // A button click while open restarts the 4 s countdown from that interaction.
    let touched = orbStripOnClick(initialOrbStripState(cfg, 0), 100, cfg);
    touched = orbStripOnFrame(touched, liveFrame(), 3500, cfg);
    touched = orbStripOnTouch(touched, 3900);
    expect(orbStripOnFrame(touched, liveFrame(), 5000, cfg).open).toBe(true);
    expect(orbStripOnFrame(touched, liveFrame(), 3900 + ORB_STRIP_AUTO_COLLAPSE_MS - 1, cfg).open).toBe(true);
    expect(orbStripOnFrame(touched, liveFrame(), 3900 + ORB_STRIP_AUTO_COLLAPSE_MS, cfg).open).toBe(false);
    expect(orbStripOnTouch({ ...touched, open: false }, 9999)).toMatchObject({ open: false, lastActivityAt: 3900 });
  });
});

describe("real-level double sound waves", () => {
  it("24 bars per ring, exactly silent at zero and rising with the real smoothed level", () => {
    expect(ORB_WAVE_BARS).toBe(24);
    expect(orbWaveBars(0)).toEqual(new Array(24).fill(0));
    expect(orbWaveBars(0.01, 1.2)).toEqual(new Array(24).fill(0));
    const low = orbWaveBars(0.25, 0.3); const high = orbWaveBars(0.9, 0.3);
    expect(low).toHaveLength(24); expect(high).toHaveLength(24);
    expect(Math.max(...high)).toBeGreaterThan(Math.max(...low));
    expect(Math.max(...high)).toBeLessThanOrEqual(1);
    expect(high.reduce((a, b) => a + b, 0)).toBeGreaterThan(low.reduce((a, b) => a + b, 0));
    expect(high).toEqual(orbWaveBars(0.9, 0.3)); // deterministic for a fixed true level and phase
  });
  it("five-segment meters fill gradually from zero and stop at five", () => {
    expect(orbMeterSegments(0)).toEqual([0, 0, 0, 0, 0]);
    expect(orbMeterSegments(0.5)).toEqual([1, 1, 0.5, 0, 0]);
    expect(orbMeterSegments(1)).toEqual([1, 1, 1, 1, 1]);
    expect(orbMeterSegments(Number.NaN)).toEqual([0, 0, 0, 0, 0]);
  });
});

describe("recent real conversation state", () => {
  it("user ASR partial is replace-style, becomes final on done, then the assistant streams and later commits", () => {
    let s = applyLiveTranscript(EMPTY_LIVE_DIALOG, { role: "user", text: "帮我画", final: false });
    expect(latestLiveDialogLines(s).user).toEqual({ text: "帮我画", final: false });
    s = applyLiveTranscript(s, { role: "user", text: "帮我画一只猫", final: false });
    expect(latestLiveDialogLines(s).user).toEqual({ text: "帮我画一只猫", final: false });
    s = applyLiveTranscript(s, { role: "user", text: "帮我画一只橘猫", final: true, kind: "done" });
    expect(latestLiveDialogLines(s).user).toEqual({ text: "帮我画一只橘猫", final: true });
    s = applyLiveTranscript(s, { role: "assistant", text: "好的，", final: false });
    s = applyLiveTranscript(s, { role: "assistant", text: "好的，我来画一只橘猫", final: false, kind: "output.updated" });
    expect(latestLiveDialogLines(s).assistant).toEqual({ text: "好的，我来画一只橘猫", final: false });
    s = applyLiveTranscript(s, { role: "assistant", text: "好的，我来画一只橘猫", final: false, kind: "output.done" });
    expect(latestLiveDialogLines(s).assistant?.final).toBe(true);
    expect(liveDialogHistory(s)).toEqual([
      { role: "user", text: "帮我画一只橘猫", final: true },
      { role: "assistant", text: "好的，我来画一只橘猫", final: true },
    ]);
  });
  it("delta transcripts append, a new user turn starts a new turn, history keeps the newest six and interruption keeps real text", () => {
    let s = EMPTY_LIVE_DIALOG;
    for (const text of ["你", "好", "呀"]) s = applyLiveTranscript(s, { role: "user", text, delta: true, final: false });
    expect(latestLiveDialogLines(s).user?.text).toBe("你好呀");
    s = applyLiveTranscript(s, { role: "assistant", text: "Hel", delta: true });
    s = applyLiveTranscript(s, { role: "assistant", text: "lo", delta: true });
    expect(latestLiveDialogLines(s).assistant?.text).toBe("Hello");
    s = applyLiveTranscript(s, { role: "user", text: "第二个问题", final: true });
    for (let i = 0; i < 5; i += 1) {
      s = applyLiveTranscript(s, { role: "user", text: `问${i}`, final: true });
      s = applyLiveTranscript(s, { role: "assistant", text: `答${i}`, kind: "output.done" });
    }
    const history = liveDialogHistory(s);
    expect(history).toHaveLength(6);
    expect(history.at(-1)?.text).toBe("答4");
    const view = orbDialogView(s);
    expect(view.history).toHaveLength(6);
    expect(view.user?.text).toBe("问4");
    const stopped = interruptLiveDialog(s);
    expect(latestLiveDialogLines(stopped).assistant?.final).toBe(true);
    expect(latestLiveDialogLines(stopped).assistant?.text).toBe("答4");
    // Hang-up clears the state used by the next call.
    expect(EMPTY_LIVE_DIALOG.turns).toEqual([]);
  });
  it("keeps one latest line per side with the newest words when truncated", () => {
    const line = orbStripLine("一二三四五六七八九十".repeat(4), 12);
    expect(line.startsWith("…")).toBe(true);
    expect(line.endsWith("九十")).toBe(true);
    expect(line.length).toBeLessThanOrEqual(12);
    expect(orbStripLine("  hi   there ")).toBe("hi there");
  });
});
