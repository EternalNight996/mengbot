import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DomesticAudioHandlers } from "./live-domestic-call";

const fakes = vi.hoisted(() => ({
  handlers: null as DomesticAudioHandlers | null,
  audio: { mute: vi.fn(), interrupt: vi.fn(), continueWaiting: vi.fn(), cancelTask: vi.fn(), hangUp: vi.fn(), setCameraEnabled: vi.fn() },
  open: vi.fn(),
}));

vi.mock("./live-domestic-call", () => ({ openDomesticAudio: fakes.open }));

import { cancelLiveTask, configureLiveMedia, continueWaitingLiveTask, hangUpLiveCall, interruptLiveCall, isLiveCallRunning, liveMedia, resetLiveMedia, setLiveCameraEnabled, setLiveMuted, startLiveCall } from "./live-call-media";
import { liveTaskCopy, type LiveTaskEvent } from "../../shared/live-feedback";
import { ApiError } from "@/state/store";

beforeEach(() => {
  vi.stubGlobal("window", { ogb: { speechStop: vi.fn(async () => {}) } });
  fakes.handlers = null;
  fakes.open.mockReset();
  fakes.audio.mute.mockReset();
  fakes.audio.interrupt.mockReset();
  fakes.audio.continueWaiting.mockReset();
  fakes.audio.cancelTask.mockReset();
  fakes.audio.hangUp.mockReset();
  fakes.audio.setCameraEnabled.mockReset();
  fakes.open.mockImplementation(async (_target: unknown, handlers: DomesticAudioHandlers) => {
    fakes.handlers = handlers;
    return fakes.audio;
  });
  resetLiveMedia();
});

afterEach(() => {
  resetLiveMedia();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function startDomestic(): Promise<DomesticAudioHandlers> {
  await startLiveCall({ botId: "b1", threadId: "t1" }, { domestic: "moss" });
  expect(fakes.open).toHaveBeenCalledTimes(1);
  expect(fakes.handlers).not.toBeNull();
  return fakes.handlers!;
}

describe("choosing the audio channel from server-resolved routing", () => {
  it("reroutes a stale WebRTC start to the China-hosted provider instead of showing the transport mismatch", async () => {
    const track = { enabled: true, stopped: false, stop() { this.stopped = true; } };
    const peer = {
      iceGatheringState: "complete", localDescription: null as { type: string; sdp: string } | null,
      addTrack() {}, createDataChannel() { return {}; },
      async createOffer() { return { type: "offer", sdp: "v=0" }; },
      async setLocalDescription(description: { type: string; sdp: string }) { this.localDescription = description; },
      addEventListener() {}, removeEventListener() {}, close() {},
    };
    const message = "This Live call is set to a China-hosted provider, which opens its own audio channel rather than this WebRTC session. Update MengBot, or pick a GPT-Live provider in Settings → API keys → Voice and calls.";
    const request = vi.fn(async (path: string) => {
      if (path === "/api/live/session") throw new ApiError(message, 501, { error: message }, message);
      if (path === "/api/config") return { live: { configured: true, provider: "mengbot" } };
      throw new Error(`unexpected ${path}`);
    });
    configureLiveMedia({
      getUserMedia: async () => ({ getTracks: () => [track], getAudioTracks: () => [track] }) as unknown as MediaStream,
      createPeer: () => peer as unknown as RTCPeerConnection,
      request: request as never, playRemote() {}, stopRemote() {}, iceTimeoutMs: 50,
    });

    // The caller's local config was not hydrated yet, so it asked for the default WebRTC channel.
    await startLiveCall({ botId: "b1", threadId: "t1" });
    expect(request.mock.calls.map(([path]) => path)).toEqual(["/api/live/session", "/api/config"]);
    expect(fakes.open).toHaveBeenCalledTimes(1);
    expect(fakes.open.mock.calls[0]![0]).toEqual({ botId: "b1", threadId: "t1" });
    expect(liveMedia()).toMatchObject({ phase: "starting", botId: "b1", threadId: "t1", notice: null, video: { available: true } });
    expect(track.stopped).toBe(true);
  });
});

describe("a China-hosted call's non-terminal transport states", () => {
  it("maps reconnecting/reconnected/repeated-ready/warnings into visible call state without finishing, dropping or reinitializing the call", async () => {
    const handlers = await startDomestic();
    expect(liveMedia().phase).toBe("starting");
    handlers.onReady({ provider: "MOSS-Live", inputRate: 16_000, outputRate: 24_000 });
    const startedAt = liveMedia().startedAt;
    expect(startedAt).not.toBeNull();
    expect(liveMedia()).toMatchObject({ phase: "live", connection: "online", notice: null, startedAt });
    handlers.onCaption("assistant", "hello");
    handlers.onCaption("user", "hi");
    setLiveMuted(true);
    expect(liveMedia()).toMatchObject({ muted: true, caption: "hello", heard: "hi" });
    expect(fakes.audio.mute).toHaveBeenCalledWith(true);

    handlers.onStatus?.({ state: "reconnecting", reason: "upstream dropped", attempt: 1, maxAttempts: 5 });
    expect(liveMedia()).toMatchObject({
      phase: "live", connection: "reconnecting", connectionReason: "upstream dropped", startedAt,
      muted: true, caption: "hello", heard: "hi", hangingUp: false, action: null,
    });
    expect(liveMedia().notice).toContain("连接波动，正在重连");
    expect(liveMedia().notice).toContain("1/5");
    handlers.onNotice?.("连上了，但 25 秒内没有收到任何语音");
    expect(liveMedia().notice).toContain("连接波动，正在重连"); // a reception hint cannot hide reconnect status
    expect(isLiveCallRunning(liveMedia().phase)).toBe(true);
    expect(fakes.audio.hangUp).not.toHaveBeenCalled();
    expect(fakes.open).toHaveBeenCalledTimes(1);

    // Recovery clears only our hint; the call timer and transcript state are preserved.
    handlers.onStatus?.({ state: "reconnected" });
    expect(liveMedia()).toMatchObject({
      phase: "live", connection: "online", connectionReason: null, startedAt, muted: true, caption: "hello", heard: "hi", notice: null,
    });
    expect(fakes.audio.hangUp).not.toHaveBeenCalled();

    // The bridge repeats ready after a reconnect; it must not restart the call clock or re-open the transport.
    handlers.onReady({ provider: "MOSS-Live", inputRate: 16_000, outputRate: 24_000 });
    expect(liveMedia()).toMatchObject({ phase: "live", connection: "online", startedAt, muted: true, caption: "hello", heard: "hi" });
    expect(fakes.open).toHaveBeenCalledTimes(1);
    expect(fakes.audio.hangUp).not.toHaveBeenCalled();

    // Ordinary provider warnings are shown while the call stays live.
    handlers.onWarning?.({ code: "provider_error", reason: "temporary hiccup", providerCode: "E-1" });
    expect(liveMedia()).toMatchObject({ phase: "live", connection: "warning", connectionReason: "temporary hiccup", startedAt, muted: true, caption: "hello", heard: "hi" });
    expect(liveMedia().notice).toContain("通话仍在继续");
    expect(liveMedia().notice).toContain("temporary hiccup");
    expect(isLiveCallRunning(liveMedia().phase)).toBe(true);
    expect(fakes.audio.hangUp).not.toHaveBeenCalled();

    // Exhausted automatic retries are an explicit error state, but still not a terminal phase.
    handlers.onStatus?.({ state: "failed", reason: "upstream unavailable" });
    handlers.onWarning?.({ code: "reconnect_exhausted", reason: "upstream unavailable" });
    expect(liveMedia()).toMatchObject({
      phase: "live", connection: "failed", connectionReason: "upstream unavailable", startedAt,
      muted: true, caption: "hello", heard: "hi", hangingUp: false, action: null,
    });
    expect(liveMedia().notice).toBe("连接暂时中断，仍在保留通话");
    handlers.onNotice?.("连上了，但 25 秒内没有收到任何语音");
    expect(liveMedia().notice).toBe("连接暂时中断，仍在保留通话");
    expect(isLiveCallRunning(liveMedia().phase)).toBe(true);
    expect(fakes.audio.hangUp).not.toHaveBeenCalled();
    expect(fakes.open).toHaveBeenCalledTimes(1);

    // Only the person's explicit hang-up tears the call down here.
    await hangUpLiveCall();
    expect(fakes.audio.hangUp).toHaveBeenCalledTimes(1);
    expect(liveMedia()).toMatchObject({ phase: "idle", connection: "online", notice: null, muted: false, caption: "", heard: "" });
  });

  it("reports an insufficient-balance disconnect as an account problem, never as a flaky network", async () => {
    const handlers = await startDomestic();
    handlers.onReady({ provider: "MengBot 聚合 · Seeduplex", inputRate: 16_000, outputRate: 24_000 });
    expect(liveMedia()).toMatchObject({ phase: "live", connection: "online" });
    // The gateway refused the re-dial with HTTP 402 after its metered tick could not be charged.
    handlers.onStatus?.({ state: "failed", reason: "额度不足，无法开始实时通话。服务返回：梦币余额不足，无法开始实时通话。" });
    expect(liveMedia()).toMatchObject({ phase: "live", connection: "failed", connectionReason: expect.stringContaining("余额不足") });
    expect(liveMedia().notice).toBe("账户余额不足，通话已中断，请充值后重新通话");
    expect(liveMedia().notice).not.toContain("连接暂时中断");
    expect(liveMedia().notice).not.toContain("连接波动");
    expect(isLiveCallRunning(liveMedia().phase)).toBe(true);
    expect(fakes.audio.hangUp).not.toHaveBeenCalled();

    // The bridge's explicit warning code carries the same meaning even when the human text is terse.
    handlers.onWarning?.({ code: "insufficient_balance", reason: "insufficient balance" });
    expect(liveMedia()).toMatchObject({ phase: "live", connection: "failed" });
    expect(liveMedia().notice).toBe("账户余额不足，通话已中断，请充值后重新通话");
    await hangUpLiveCall();
    expect(fakes.audio.hangUp).toHaveBeenCalledTimes(1);
  });
  it("tracks camera privacy state and fallback notices without ending the audio call or switching provider", async () => {
    const handlers = await startDomestic();
    handlers.onReady({ provider: "MengBot 聚合 · SeedRealtime", inputRate: 16_000, outputRate: 24_000, video: true });
    expect(liveMedia()).toMatchObject({ phase: "live" });
    expect(liveMedia().camera).toBeUndefined(); // no camera work until the session says camera is declared/started
    handlers.onCamera?.("starting");
    expect(liveMedia()).toMatchObject({ phase: "live", camera: "starting", cameraNotice: null });
    handlers.onCamera?.("on");
    expect(liveMedia()).toMatchObject({ phase: "live", camera: "on", cameraNotice: null, connection: "online" });
    // Permission denied: an explicit notice, camera shows off, but the call stays live with the same audio transport.
    handlers.onCamera?.("denied", "摄像头权限被拒绝，已降级为纯语音。");
    expect(liveMedia()).toMatchObject({ phase: "live", camera: "denied", cameraNotice: "摄像头权限被拒绝，已降级为纯语音。", notice: "摄像头权限被拒绝，已降级为纯语音。", connection: "online" });
    expect(isLiveCallRunning(liveMedia().phase)).toBe(true);
    expect(fakes.audio.hangUp).not.toHaveBeenCalled();
    expect(fakes.open).toHaveBeenCalledTimes(1);
    // Turning the camera back on clears only the camera notice.
    handlers.onCamera?.("starting"); handlers.onCamera?.("on");
    expect(liveMedia()).toMatchObject({ camera: "on", cameraNotice: null, notice: null, phase: "live" });
    // Closing the camera locally stops only the video uplink; audio keeps running and the notice clears.
    setLiveCameraEnabled(false);
    expect(fakes.audio.setCameraEnabled).toHaveBeenLastCalledWith(false);
    handlers.onCamera?.("off");
    expect(liveMedia()).toMatchObject({ phase: "live", camera: "off", cameraNotice: null, notice: null });
    setLiveCameraEnabled(true);
    expect(fakes.audio.setCameraEnabled).toHaveBeenLastCalledWith(true);
    // Hidden page / device loss detail stays visible as the hint and remains non-terminal.
    handlers.onCamera?.("off", "页面已切换到后台，摄像头已关闭。");
    expect(liveMedia()).toMatchObject({ phase: "live", camera: "off", notice: "页面已切换到后台，摄像头已关闭。" });
    await hangUpLiveCall();
    expect(fakes.audio.hangUp).toHaveBeenCalledTimes(1);
    expect(fakes.audio.setCameraEnabled).toHaveBeenCalledTimes(2);
    expect(liveMedia()).toMatchObject({ phase: "idle", notice: null });
  });
  it("still treats a provider-confirmed terminal end as the end of the call", async () => {
    const handlers = await startDomestic();
    handlers.onReady({ provider: "MOSS-Live", inputRate: 16_000, outputRate: 24_000 });
    handlers.onEnded("provider refused the session");
    expect(liveMedia()).toMatchObject({ phase: "failed", notice: "provider refused the session", action: "retry" });
    expect(isLiveCallRunning(liveMedia().phase)).toBe(false);
  });

  it("finishes a user-initiated spoken hang-up as a normal ended call, never as dropped or failed", async () => {
    vi.useFakeTimers();
    const handlers = await startDomestic();
    handlers.onReady({ provider: "MOSS-Live", inputRate: 16_000, outputRate: 24_000 });
    handlers.onCaption("assistant", "something");
    handlers.onCaption("user", "结束了");
    setLiveMuted(true);
    expect(liveMedia()).toMatchObject({ phase: "live", muted: true, caption: "something", heard: "结束了" });

    // The transport already sent close and released its resources; it reports the explicit user-initiated end.
    handlers.onEnded("user hung up", { userInitiated: true });
    expect(liveMedia()).toMatchObject({
      phase: "ended", notice: "Call ended.", action: null, hangingUp: false,
      connection: "online", connectionReason: null, muted: false, caption: "", heard: "",
    });
    expect(liveMedia().notice).not.toMatch(/drop|fail|error/i);
    expect(isLiveCallRunning(liveMedia().phase)).toBe(false);
    expect(fakes.audio.hangUp).not.toHaveBeenCalled(); // no second close/hang-up of an already released transport
    expect(fakes.open).toHaveBeenCalledTimes(1);

    // The normal ended notice clears itself; no retry action or error state is left behind.
    vi.advanceTimersByTime(4_100);
    expect(liveMedia()).toMatchObject({ phase: "idle", notice: null, action: null });
  });
});

describe("task feedback shown by the live call bar and orb", () => {
  it("folds coarse progress into media state, clears it on completion, and wires wait / cancel / interrupt controls", async () => {
    vi.useFakeTimers();
    const handlers = await startDomestic();
    handlers.onReady({ provider: "MOSS-Live", inputRate: 16_000, outputRate: 24_000 });
    const base = { kind: "task" as const, id: "op-1", stage: "acting" as const, step: "screen" as const, elapsedMs: 10 };
    handlers.onTask?.({ ...base, seq: 1, phase: "running", ack: true, canCancel: true });
    expect(liveMedia().task).toMatchObject({ id: "op-1", phase: "running", stage: "acting", step: "screen" });
    handlers.onTask?.({ ...base, seq: 2, phase: "slow", heartbeat: true, canWait: true, canCancel: true });
    expect(liveMedia().task).toMatchObject({ phase: "slow", canWait: true });

    continueWaitingLiveTask("op-1");
    expect(fakes.audio.continueWaiting).toHaveBeenCalledWith("op-1");
    expect(liveMedia().task).toMatchObject({ phase: "running", extended: true, canWait: false });

    handlers.onTask?.({ ...base, seq: 3, phase: "timed_out", canWait: true, canCancel: true });
    cancelLiveTask("op-1");
    expect(fakes.audio.cancelTask).toHaveBeenCalledWith("op-1");
    expect(liveMedia().task).toMatchObject({ phase: "cancelled" });
    vi.advanceTimersByTime(5_100);
    expect(liveMedia().task).toBeNull();

    handlers.onTask?.({ ...base, seq: 4, phase: "running", ack: true, canCancel: true });
    interruptLiveCall();
    expect(fakes.audio.interrupt).toHaveBeenCalledTimes(1);
    expect(liveMedia().task).toMatchObject({ phase: "cancelled", canCancel: false });
    vi.advanceTimersByTime(5_100);
    expect(liveMedia().task).toBeNull();

    // A sturdier late completion is shown briefly with its bounded answer, then cleared; the normal completion clears at once.
    handlers.onTask?.({ ...base, seq: 5, phase: "timed_out", canWait: true, canCancel: true });
    handlers.onTask?.({ ...base, seq: 6, phase: "late_completed", answer: "已经画好了" });
    expect(liveMedia().task).toMatchObject({ phase: "late_completed", answer: "已经画好了" });
    vi.advanceTimersByTime(9_100);
    expect(liveMedia().task).toBeNull();
    handlers.onTask?.({ ...base, seq: 7, phase: "running", ack: true });
    handlers.onTask?.({ ...base, seq: 8, phase: "completed" });
    expect(liveMedia().task).toBeNull();
  });

  it("merges concurrent delegate and pointer tasks: the newest active line wins, the remaining task returns, terminals never hide active work", async () => {
    vi.useFakeTimers();
    const handlers = await startDomestic();
    handlers.onReady({ provider: "MOSS-Live", inputRate: 16_000, outputRate: 24_000 });
    const task = (id: string, seq: number, phase: LiveTaskEvent["phase"], stage: LiveTaskEvent["stage"], step: LiveTaskEvent["step"], extra: Partial<LiveTaskEvent> = {}): LiveTaskEvent => ({
      kind: "task", id, seq, phase, stage, step, elapsedMs: 10, ...extra,
    });
    // Delegate turn starts thinking; then the fast pointer gesture starts while the delegate is still running.
    handlers.onTask?.(task("op-1", 1, "running", "thinking", "think", { ack: true, canCancel: true }));
    expect(liveMedia().task).toMatchObject({ id: "op-1", stage: "thinking", phase: "running" });
    handlers.onTask?.(task("op-2", 2, "running", "acting", "screen", { canCancel: true }));
    expect(liveMedia().task).toMatchObject({ id: "op-2", stage: "acting", step: "screen", phase: "running" });
    expect(liveMedia().task?.ack).toBeUndefined(); // pointer task does not ask for the local acknowledgment sound
    expect(liveTaskCopy(liveMedia().task!)).toBe("正在操作电脑…");
    // Heartbeat on the fast task keeps it visible and does not touch the delegate task.
    handlers.onTask?.(task("op-2", 2, "running", "acting", "screen", { heartbeat: true, canCancel: true }));
    expect(liveMedia().task).toMatchObject({ id: "op-2", heartbeat: true });
    // Fast gesture completes: the bar falls back to the still-running delegate turn instead of clearing to null.
    handlers.onTask?.(task("op-2", 2, "completed", "acting", "screen"));
    expect(liveMedia().task).toMatchObject({ id: "op-1", stage: "thinking", phase: "running" });
    // A failed third task leaves a terminal notice, but active delegate work stays on screen.
    handlers.onTask?.(task("op-3", 3, "running", "acting", "screen", { canCancel: true }));
    expect(liveMedia().task).toMatchObject({ id: "op-3", phase: "running" });
    handlers.onTask?.(task("op-3", 3, "failed", "acting", "screen"));
    expect(liveMedia().task).toMatchObject({ id: "op-1", phase: "running" }); // active beats the newer terminal notice
    // Ending the delegate exposes the newest terminal notice, which then fades on its own timer and finally leaves nothing behind.
    vi.advanceTimersByTime(1_000); // the failed op-3 notice has 4 s left; cancel op-1 now, whose notice will live until t=6 s
    cancelLiveTask("op-1");
    expect(liveMedia().task).toMatchObject({ id: "op-3", phase: "failed" });
    vi.advanceTimersByTime(4_100); // t=5.1 s: op-3's notice faded, op-1's cancelled notice is now the newest remaining
    expect(liveMedia().task).toMatchObject({ id: "op-1", phase: "cancelled" });
    vi.advanceTimersByTime(1_000); // t=6.1 s: nothing left
    expect(liveMedia().task).toBeNull();
  });

  it("keeps an active pointer gesture visible when the delegate completes first, and interrupt cancels every active task once", async () => {
    vi.useFakeTimers();
    const handlers = await startDomestic();
    handlers.onReady({ provider: "MOSS-Live", inputRate: 16_000, outputRate: 24_000 });
    const task = (id: string, seq: number, phase: LiveTaskEvent["phase"], stage: LiveTaskEvent["stage"], step: LiveTaskEvent["step"], extra: Partial<LiveTaskEvent> = {}): LiveTaskEvent => ({
      kind: "task", id, seq, phase, stage, step, elapsedMs: 10, ...extra,
    });
    handlers.onTask?.(task("op-1", 1, "running", "thinking", "think", { ack: true, canCancel: true }));
    handlers.onTask?.(task("op-2", 2, "running", "acting", "screen", { canCancel: true }));
    // The delegate completes while the stroke is still streaming: the pointer task remains visible.
    handlers.onTask?.(task("op-1", 1, "completed", "thinking", "think"));
    expect(liveMedia().task).toMatchObject({ id: "op-2", phase: "running", stage: "acting" });
    interruptLiveCall();
    expect(fakes.audio.interrupt).toHaveBeenCalledTimes(1);
    expect(liveMedia().task).toMatchObject({ id: "op-2", phase: "cancelled", canCancel: false, canWait: false });
    vi.advanceTimersByTime(5_100);
    expect(liveMedia().task).toBeNull();
  });
});
