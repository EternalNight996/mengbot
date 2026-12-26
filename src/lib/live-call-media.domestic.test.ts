import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DomesticAudioHandlers } from "./live-domestic-call";

const fakes = vi.hoisted(() => ({
  handlers: null as DomesticAudioHandlers | null,
  audio: { mute: vi.fn(), interrupt: vi.fn(), continueWaiting: vi.fn(), cancelTask: vi.fn(), hangUp: vi.fn() },
  open: vi.fn(),
}));

vi.mock("./live-domestic-call", () => ({ openDomesticAudio: fakes.open }));

import { cancelLiveTask, continueWaitingLiveTask, hangUpLiveCall, interruptLiveCall, isLiveCallRunning, liveMedia, resetLiveMedia, setLiveMuted, startLiveCall } from "./live-call-media";

beforeEach(() => {
  vi.stubGlobal("window", { ogb: { speechStop: vi.fn(async () => {}) } });
  fakes.handlers = null;
  fakes.open.mockReset();
  fakes.audio.mute.mockReset();
  fakes.audio.interrupt.mockReset();
  fakes.audio.continueWaiting.mockReset();
  fakes.audio.cancelTask.mockReset();
  fakes.audio.hangUp.mockReset();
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
});
