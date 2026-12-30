import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DomesticAudio, DomesticAudioHandlers } from "./live-domestic-call";

const fakes = vi.hoisted(() => ({
  calls: [] as Array<{ target: { botId: string; threadId: string; video?: "camera" | "desktop" }; handlers: DomesticAudioHandlers; audio: DomesticAudio & { hangUp: ReturnType<typeof vi.fn>; setVideoSource: ReturnType<typeof vi.fn> } }>,
  open: vi.fn(),
}));

vi.mock("./live-domestic-call", () => ({ openDomesticAudio: fakes.open }));

import { hangUpLiveCall, liveMedia, resetLiveMedia, setLiveVideoSource, startLiveCall } from "./live-call-media";

beforeEach(() => {
  vi.stubGlobal("window", { ogb: { speechStop: vi.fn(async () => {}), jarvis: { captureDesktopFrame: vi.fn(async () => ({ ok: false })) } } });
  fakes.calls.length = 0;
  fakes.open.mockReset();
  fakes.open.mockImplementation(async (target: { botId: string; threadId: string; video?: "camera" | "desktop" }, handlers: DomesticAudioHandlers) => {
    const audio = { mute: vi.fn(), interrupt: vi.fn(), continueWaiting: vi.fn(), cancelTask: vi.fn(), hangUp: vi.fn(), setVideoSource: vi.fn(), setCameraEnabled: vi.fn() };
    fakes.calls.push({ target, handlers, audio });
    return audio;
  });
  resetLiveMedia();
});

afterEach(async () => {
  await hangUpLiveCall();
  resetLiveMedia();
  vi.unstubAllGlobals();
});

const ready = (index: number, video: boolean, provider = video ? "MengBot 聚合 · SeedRealtime" : "MengBot 聚合 · Seeduplex", inputRate = 16_000, outputRate = 24_000) => {
  fakes.calls[index]!.handlers.onReady({ provider, inputRate, outputRate, ...(video ? { video: true } : {}) });
};

describe("manual Seeduplex -> SeedRealtime video switching", () => {
  it("reopens a pure-voice aggregate call on SeedRealtime with the same bot/thread/dialog/start time, then starts the requested source only after video ready", async () => {
    await startLiveCall({ botId: "b1", threadId: "t1" }, { domestic: "mengbot" });
    expect(fakes.calls).toHaveLength(1);
    expect(fakes.calls[0]!.target).toEqual({ botId: "b1", threadId: "t1" });
    ready(0, false);
    const h0 = fakes.calls[0]!.handlers;
    h0.onCaption("user", "我们刚才聊到桌面");
    h0.onCaption("assistant", "是的，继续吧");
    const startedAt = liveMedia().startedAt;
    const dialog = liveMedia().dialog;
    expect(liveMedia()).toMatchObject({ phase: "live", botId: "b1", threadId: "t1", video: { camera: "off", desktop: "off", active: null, available: true } });
    expect(liveMedia().notice).toBeNull();

    const pending = setLiveVideoSource("camera", true);
    // Only the button icon enters the preparing state while the old pure-voice transport closes and the AV session
    // opens; no transient notice is published, so the call bar does not reflow/repaint for the toggle.
    expect(liveMedia().video).toMatchObject({ camera: "preparing", desktop: "off", active: "camera", available: true });
    expect(liveMedia().notice).toBeNull();
    await pending;
    expect(fakes.calls).toHaveLength(2);
    expect(fakes.calls[1]!.target).toEqual({ botId: "b1", threadId: "t1", video: "camera" });
    expect(fakes.calls[0]!.audio.hangUp).toHaveBeenCalledTimes(1);
    expect(liveMedia()).toMatchObject({ phase: "live", botId: "b1", threadId: "t1", startedAt, dialog, muted: false });
    expect(liveMedia().notice).toBeNull();

    // Only the new SeedRealtime ready (video:true) lets the camera start; captions continue in the same dialog.
    ready(1, true);
    const h1 = fakes.calls[1]!.handlers;
    h1.onVideo?.({ source: "camera", state: "preparing" });
    expect(liveMedia().video).toMatchObject({ camera: "preparing", desktop: "off", active: "camera" });
    h1.onVideo?.({ source: "camera", state: "on" });
    expect(liveMedia()).toMatchObject({ phase: "live", startedAt, video: { camera: "on", desktop: "off", active: "camera", available: true, notice: null }, notice: null });
    h1.onCaption("assistant", "我看到画面了");
    expect(JSON.stringify(liveMedia().dialog)).toContain("我看到画面了");
    expect(JSON.stringify(liveMedia().dialog)).toContain("我们刚才聊到桌面");
    expect(fakes.calls[0]!.audio.setVideoSource).not.toHaveBeenCalled();
    expect(fakes.calls[1]!.audio.setVideoSource).not.toHaveBeenCalled();
  });

  it("on an already-video SeedRealtime call switches camera <-> desktop and off locally without reconnecting; off keeps the AV call until hang-up", async () => {
    await startLiveCall({ botId: "b1", threadId: "t1" }, { domestic: "mengbot" });
    ready(0, true);
    const h = fakes.calls[0]!.handlers;
    // Persisted cameraMode: the real transport auto-started the camera after ready; mirror those source events here.
    h.onVideo?.({ source: "camera", state: "preparing" });
    h.onVideo?.({ source: "camera", state: "on" });
    expect(liveMedia().video).toMatchObject({ camera: "on", desktop: "off", active: "camera" });
    expect(await setLiveVideoSource("desktop", true)).toBe(true);
    expect(fakes.calls[0]!.audio.setVideoSource).toHaveBeenLastCalledWith("desktop", true);
    expect(fakes.calls).toHaveLength(1);
    h.onVideo?.({ source: "desktop", state: "preparing" });
    expect(liveMedia().video).toMatchObject({ camera: "off", desktop: "preparing", active: "desktop" });
    h.onVideo?.({ source: "desktop", state: "on" });
    expect(liveMedia().video).toMatchObject({ camera: "off", desktop: "on", active: "desktop" });
    // Switching back to camera replaces desktop on the same AV session.
    expect(await setLiveVideoSource("camera", true)).toBe(true);
    expect(fakes.calls[0]!.audio.setVideoSource).toHaveBeenLastCalledWith("camera", true);
    h.onVideo?.({ source: "camera", state: "preparing" });
    h.onVideo?.({ source: "camera", state: "on" });
    expect(liveMedia().video).toMatchObject({ camera: "on", desktop: "off", active: "camera" });
    expect(fakes.calls).toHaveLength(1);
    // Closing the active source stops only capture; the same AV session stays for audio (no reconnect, no hang-up).
    expect(await setLiveVideoSource("camera", false)).toBe(true);
    expect(fakes.calls[0]!.audio.setVideoSource).toHaveBeenLastCalledWith("camera", false);
    h.onVideo?.({ source: "camera", state: "off" });
    expect(liveMedia()).toMatchObject({ phase: "live", video: { camera: "off", desktop: "off", active: null, notice: null } });
    expect(fakes.calls).toHaveLength(1);
    expect(fakes.calls[0]!.audio.hangUp).not.toHaveBeenCalled();
    // A new source after closing still runs locally on the same video-declared line.
    expect(await setLiveVideoSource("desktop", true)).toBe(true);
    expect(fakes.calls[0]!.audio.setVideoSource).toHaveBeenLastCalledWith("desktop", true);
    expect(fakes.calls).toHaveLength(1);
    await hangUpLiveCall();
    expect(liveMedia().video).toBeUndefined();
    expect(fakes.calls[0]!.audio.hangUp).toHaveBeenCalledTimes(1);
  });

  it("a failed switch (vendor session refused before ready) restores pure voice on the default route, keeps the call/dialog and reports error; retry stays possible", async () => {
    await startLiveCall({ botId: "b1", threadId: "t1" }, { domestic: "mengbot" });
    ready(0, false);
    fakes.calls[0]!.handlers.onCaption("user", "还在吗");
    const startedAt = liveMedia().startedAt;
    const dialog = liveMedia().dialog;
    await setLiveVideoSource("desktop", true);
    expect(fakes.calls).toHaveLength(2);
    expect(fakes.calls[1]!.target.video).toBe("desktop");
    // The bridge rejects/closes the new AV session before it ever sends a video ready.
    fakes.calls[1]!.handlers.onEnded("realtime unavailable");
    expect(fakes.calls).toHaveLength(3);
    expect(fakes.calls[2]!.target).toEqual({ botId: "b1", threadId: "t1" });
    expect(fakes.calls[2]!.target.video).toBeUndefined();
    expect(liveMedia()).toMatchObject({
      phase: "live", botId: "b1", threadId: "t1", startedAt, dialog, action: null,
      video: { camera: "off", desktop: "error", active: null, available: true, notice: "无法切换到桌面画面视频通话，已恢复纯语音通话。" },
      notice: "无法切换到桌面画面视频通话，已恢复纯语音通话。",
    });
    expect(liveMedia().phase).not.toBe("failed");
    ready(2, false);
    expect(liveMedia()).toMatchObject({ phase: "live", connection: "online", startedAt, dialog });
    expect(liveMedia().notice).toBe("无法切换到桌面画面视频通话，已恢复纯语音通话。");
    expect(liveMedia().video).toMatchObject({ desktop: "error", active: null });

    // Error is not terminal: clicking Desktop again retries the switch from the restored pure-voice line.
    await setLiveVideoSource("desktop", true);
    expect(fakes.calls).toHaveLength(4);
    expect(fakes.calls[3]!.target.video).toBe("desktop");
    expect(liveMedia().video).toMatchObject({ desktop: "preparing", camera: "off", active: "desktop" });
  });

  it("clicking the preparing source again cancels the half-opened switch, closes it and returns to pure voice without an error indicator", async () => {
    await startLiveCall({ botId: "b1", threadId: "t1" }, { domestic: "mengbot" });
    ready(0, false);
    await setLiveVideoSource("camera", true);
    expect(fakes.calls).toHaveLength(2);
    expect(liveMedia().video).toMatchObject({ camera: "preparing", active: "camera" });
    expect(await setLiveVideoSource("camera", false)).toBe(true);
    expect(fakes.calls).toHaveLength(3);
    expect(fakes.calls[1]!.audio.hangUp).toHaveBeenCalledTimes(1); // pending AV transport closed
    expect(fakes.calls[2]!.target).toEqual({ botId: "b1", threadId: "t1" });
    expect(fakes.calls[2]!.target.video).toBeUndefined();
    expect(liveMedia()).toMatchObject({ phase: "live", video: { camera: "off", desktop: "off", active: null, notice: null } });
    expect(liveMedia().notice).toBeNull();
    ready(2, false);
    expect(liveMedia()).toMatchObject({ phase: "live", connection: "online", notice: null, video: { camera: "off", active: null } });
    // A fresh explicit click still works after cancelling.
    await setLiveVideoSource("desktop", true);
    expect(fakes.calls).toHaveLength(4);
    expect(fakes.calls[3]!.target.video).toBe("desktop");
  });

  it("if the fallback pure-voice line also dies, the call fails once with the restore message (never pretends to be live)", async () => {
    await startLiveCall({ botId: "b1", threadId: "t1" }, { domestic: "mengbot" });
    ready(0, false);
    await setLiveVideoSource("camera", true);
    fakes.calls[1]!.handlers.onEnded("video refused");
    expect(fakes.calls).toHaveLength(3);
    fakes.calls[2]!.handlers.onEnded("push upstream unavailable");
    expect(liveMedia()).toMatchObject({ phase: "failed", action: "retry", notice: "无法切换到摄像头视频通话，已恢复纯语音通话。" });
    expect(liveMedia().video).toBeUndefined();
  });

  it("non-aggregate or non-domestic calls cannot toggle manual video; no reconnect or frame is faked", async () => {
    await startLiveCall({ botId: "b1", threadId: "t1" }, { domestic: "moss" });
    ready(0, false, "MOSS-Live");
    expect(liveMedia().video).toMatchObject({ available: false, camera: "off", desktop: "off", active: null });
    expect(await setLiveVideoSource("camera", true)).toBe(false);
    expect(await setLiveVideoSource("desktop", true)).toBe(false);
    expect(fakes.calls).toHaveLength(1);
    expect(fakes.calls[0]!.audio.hangUp).not.toHaveBeenCalled();
    expect(fakes.calls[0]!.audio.setVideoSource).not.toHaveBeenCalled();
    await hangUpLiveCall();
    await startLiveCall({ botId: "b1", threadId: "t1" }, { domestic: "mengbot" });
    expect(liveMedia().video).toMatchObject({ desktopAvailable: true });
    expect(await setLiveVideoSource("desktop", true)).toBe(true);
    // calls[1] opened the new pure-voice call; the manual Desktop click reopened it once on AV (calls[2]).
    expect(fakes.calls).toHaveLength(3);
    expect(fakes.calls[1]!.target.video).toBeUndefined();
    expect(fakes.calls[2]!.target.video).toBe("desktop");
  });
});
