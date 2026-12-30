import { describe, expect, it } from "vitest";
import {
  DEFAULT_LIVE_FEEDBACK_SETTINGS, LIVE_ACK_TEXT, LIVE_TASK_ANSWER_MAX_CHARS, liveTaskCopy, normalizeLiveFeedbackSettings, parseLiveFeedbackSettings, readLiveTaskEvent,
} from "./live-feedback";

describe("live feedback vocabulary", () => {
  it("defaults to a calm earcon and visual progress, with local speech opt-in", () => {
    expect(DEFAULT_LIVE_FEEDBACK_SETTINGS).toEqual({ ackSound: true, ackSpeech: false, progress: true });
    expect(parseLiveFeedbackSettings(null)).toEqual(DEFAULT_LIVE_FEEDBACK_SETTINGS);
    expect(parseLiveFeedbackSettings("{broken")).toEqual(DEFAULT_LIVE_FEEDBACK_SETTINGS);
    expect(parseLiveFeedbackSettings(JSON.stringify({ ackSound: false, ackSpeech: true, progress: false }))).toEqual({ ackSound: false, ackSpeech: true, progress: false });
    expect(normalizeLiveFeedbackSettings({ ackSound: "no", extra: true })).toEqual(DEFAULT_LIVE_FEEDBACK_SETTINGS);
    expect(LIVE_ACK_TEXT).toBe("好，我来处理。");
  });

  it("reads only known, bounded, content-free task fields from the socket", () => {
    const running = readLiveTaskEvent({ kind: "task", id: "op-1", seq: 1, phase: "running", stage: "acting", step: "screen", elapsedMs: 12.6, ack: true, canCancel: true, request: "秘密", tool: "mcp__secret", answer: "not allowed on running" });
    expect(running).toEqual({ kind: "task", id: "op-1", seq: 1, phase: "running", stage: "acting", step: "screen", elapsedMs: 13, ack: true, canCancel: true });
    const slow = readLiveTaskEvent({ kind: "task", id: "op-1", seq: 2, phase: "slow", stage: "thinking", step: "think", elapsedMs: 30001, heartbeat: true, canWait: true });
    expect(slow).toMatchObject({ phase: "slow", heartbeat: true, canWait: true });
    const late = readLiveTaskEvent({ kind: "task", id: "op-1", seq: 9, phase: "late_completed", stage: "acting", step: "tool", elapsedMs: 150000, answer: "  已" + "经".repeat(LIVE_TASK_ANSWER_MAX_CHARS) + "  " });
    expect(late?.answer?.length).toBeLessThanOrEqual(LIVE_TASK_ANSWER_MAX_CHARS);
    expect(late?.answer?.startsWith("已")).toBe(true);
  });

  it("rejects malformed or foreign task frames", () => {
    for (const bad of [null, "task", {}, { kind: "task", id: "", seq: 1, phase: "running", stage: "thinking", step: "think", elapsedMs: 0 },
      { kind: "task", id: "x", seq: 1, phase: "exploded", stage: "thinking", step: "think", elapsedMs: 0 },
      { kind: "task", id: "x", seq: 1, phase: "running", stage: "typing", step: "think", elapsedMs: 0 },
      { kind: "task", id: "x", seq: -1, phase: "running", stage: "thinking", step: "think", elapsedMs: 0 },
      { kind: "task", id: "x", seq: 1, phase: "running", stage: "thinking", step: "think", elapsedMs: Number.NaN }]) {
      expect(readLiveTaskEvent(bad)).toBeNull();
    }
  });

  it("gives one short caption for each stage and terminal state", () => {
    expect(liveTaskCopy({ phase: "running", stage: "queued", step: "queue" })).toContain("排队");
    expect(liveTaskCopy({ phase: "running", stage: "thinking", step: "think" })).toBe("正在思考…");
    expect(liveTaskCopy({ phase: "running", stage: "acting", step: "screen" })).toBe("正在操作电脑…");
    expect(liveTaskCopy({ phase: "running", stage: "acting", step: "tool" })).toBe("正在处理…");
    expect(liveTaskCopy({ phase: "slow", stage: "acting", step: "screen" })).toContain("还在操作电脑");
    expect(liveTaskCopy({ phase: "slow", stage: "thinking", step: "think" })).toContain("还在处理");
    expect(liveTaskCopy({ phase: "timed_out", stage: "thinking", step: "think" })).toContain("可以继续等");
    expect(liveTaskCopy({ phase: "cancelled", stage: "thinking", step: "think" })).toContain("已取消");
    expect(liveTaskCopy({ phase: "failed", stage: "thinking", step: "think" })).toContain("没办成");
    expect(liveTaskCopy({ phase: "late_completed", stage: "thinking", step: "think" })).toContain("已经处理好了");
  });
});
