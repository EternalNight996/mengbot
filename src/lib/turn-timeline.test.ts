import { beforeEach, describe, expect, it } from "vitest";
import type { Message } from "@/state/store";
import { failedTurnTool } from "../../shared/failed-turn";
import { setLocale } from "@/lib/i18n";
import {
  failedToolNames, failureKind, progressText, runtimeFailureStep, stepsForPartialTurn, summarizeTimeline,
  timelineStatus, toolRefused, toolStepStatus, type TimelineStep, type TimelineStepStatus,
} from "./turn-timeline";

const READ_CAUSE = "Stopped because the tool call “read_file” failed. The bot's reply isn't proof the work was done; the failed step shows the error.";
const DENIED_CAUSE = "Stopped because the tool call “gmail_send” wasn't allowed. The bot's reply isn't proof the work was done; that step didn't run.";
const MIXED_CAUSE = "Stopped because the tool call “notion_search” failed and “gmail_send” wasn't allowed. The bot's reply isn't proof the work was done; the failed step shows the error.";
const GENERIC_CAUSE = "Stopped because a tool call failed. The bot's reply isn't proof the work was done; the failed step shows the error.";

type Tool = NonNullable<Message["tool"]>;
const activity = (id: string, turnId: string | undefined, tool: Tool): Message => ({
  id, role: "bot", kind: "activity", at: 1, ...(turnId ? { turnId } : {}), tool,
});
const reply = (id: string, turnId: string): Message => ({ id, role: "bot", kind: "text", at: 2, turnId, turnTerminal: true, text: "Here is what I found." });
const partialRow = (id: string, cause: string): Message => ({ id, role: "bot", kind: "activity", at: 3, tool: failedTurnTool(cause, { terminal: true, partial: true }) });
const step = (id: string, status: TimelineStepStatus): TimelineStep => ({ id, name: id, status });

beforeEach(() => setLocale("en"));

describe("stored tool rows become timeline steps", () => {
  it("maps ok to success, ok=false to failed or refused, and no result yet to running while live, else unverified", () => {
    expect(toolStepStatus({ ok: true })).toBe("success");
    expect(toolStepStatus({ ok: false })).toBe("failed");
    expect(toolStepStatus({ ok: false, output: '{"ok":false,"result":"ENOENT: no such file"}' })).toBe("failed");
    expect(toolStepStatus({ ok: false, output: '{"ok":false,"result":"Permission denied or expired; the tool was not executed."}' })).toBe("rejected");
    expect(toolStepStatus({ ok: false, output: "wasn't allowed" })).toBe("rejected");
    expect(toolStepStatus({ ok: undefined }, true)).toBe("running");
    expect(toolStepStatus({ ok: undefined }, false)).toBe("unverified");
    expect(toolRefused({ output: "bash: permission denied: /etc/shadow" })).toBe(false);
  });
});

describe("the runtime failure cause", () => {
  it("names the tools the engine named, and reads refusal, failure and mixed causes apart", () => {
    expect(failedToolNames(READ_CAUSE)).toEqual(["read_file"]);
    expect(failedToolNames(DENIED_CAUSE)).toEqual(["gmail_send"]);
    expect(failedToolNames(MIXED_CAUSE)).toEqual(["notion_search", "gmail_send"]);
    expect(failedToolNames("Stopped because the tool calls “a” and “b” failed. More.")).toEqual(["a", "b"]);
    expect(failedToolNames(GENERIC_CAUSE)).toEqual([]);
    expect(failureKind(READ_CAUSE)).toBe("failed");
    expect(failureKind(DENIED_CAUSE)).toBe("rejected");
    expect(failureKind(MIXED_CAUSE)).toBe("failed");
    expect(failureKind("rate limited")).toBe("failed");
  });

  it("is a single real failed step when only the cause is known: one tool name, the whole cause, no duration or success", () => {
    const named = runtimeFailureStep("failure-1", READ_CAUSE);
    expect(named).toEqual({ id: "failure-1", name: "Read a file", toolName: "read_file", status: "failed", detail: READ_CAUSE });
    expect(named.durationMs).toBeUndefined();
    expect(named.result).toBeUndefined();
    const denied = runtimeFailureStep("failure-2", DENIED_CAUSE);
    expect(denied).toMatchObject({ status: "rejected", toolName: "gmail_send", detail: DENIED_CAUSE });
    expect(denied.name).not.toBe("");
  });

  it("does not pick one tool out of many, nor invent a tool name for a generic cause", () => {
    for (const cause of ["Stopped because the tool calls “a” and “b” failed. More.", GENERIC_CAUSE]) {
      const fallback = runtimeFailureStep("failure", cause);
      expect(fallback).toEqual({ id: "failure", name: "Unsuccessful step", status: "failed", detail: cause });
      expect(fallback.toolName).toBeUndefined();
    }
  });
});

describe("gathering the real steps of a partly done turn", () => {
  it("keeps only that turn's tool rows in stored order and attaches the runtime cause to the step that stopped it", () => {
    const messages: Message[] = [
      { id: "ask", role: "user", kind: "text", at: 0, text: "Run it" },
      activity("older", "T0", { name: "bash", ok: true }),
      activity("s1", "T1", { name: "read_file", ok: true }),
      activity("notice", "T1", { name: "notice: still working", ok: true }),
      activity("s2", "T1", { name: "bash", ok: true }),
      activity("s3", "T1", { name: "bash", ok: true }),
      activity("s4", "T1", { name: "read_file", ok: true }),
      activity("f5", "T1", { name: "read_file", ok: false, output: '{"ok":false,"result":"ENOENT"}' }),
      reply("answer", "T1"),
      partialRow("failure", READ_CAUSE),
      activity("next", "T2", { name: "bash", ok: true }),
    ];
    const steps = stepsForPartialTurn(messages, "failure", READ_CAUSE);
    expect(steps.map((entry) => entry.id)).toEqual(["s1", "s2", "s3", "s4", "f5"]);
    expect(steps.map((entry) => entry.status)).toEqual(["success", "success", "success", "success", "failed"]);
    expect(steps[0]).toMatchObject({ name: "Read a file", toolName: "read_file" });
    expect(steps[1]).toMatchObject({ name: "Run a command", toolName: "bash" });
    expect(steps[4]).toMatchObject({ toolName: "read_file", status: "failed", detail: READ_CAUSE });
    expect(steps[0]!.detail).toBeUndefined();
    expect(steps.every((entry) => entry.durationMs === undefined && entry.result === undefined)).toBe(true);
    const summary = summarizeTimeline(steps);
    expect(summary).toEqual({ total: 5, succeeded: 4, failed: 1, rejected: 0, running: 0, unverified: 0, percent: 80 });
    expect(timelineStatus(summary, { partial: true })).toBe("partial");
    expect(timelineStatus(summary)).toBe("partial");
    expect(progressText(summary)).toBe("4/5 · 80%");
  });

  it("marks a refused tool row as not allowed and still highlights the real cause", () => {
    const messages: Message[] = [
      activity("s1", "T1", { name: "bash", ok: true }),
      activity("f2", "T1", { name: "gmail_send", ok: false, output: '{"ok":false,"result":"Permission denied or expired; the tool was not executed."}' }),
      reply("answer", "T1"),
      partialRow("failure", DENIED_CAUSE),
    ];
    const steps = stepsForPartialTurn(messages, "failure", DENIED_CAUSE);
    expect(steps.map((entry) => entry.status)).toEqual(["success", "rejected"]);
    expect(steps[1]).toMatchObject({ toolName: "gmail_send", status: "rejected", detail: DENIED_CAUSE });
    const summary = summarizeTimeline(steps);
    expect(summary).toMatchObject({ total: 2, succeeded: 1, rejected: 1, failed: 0, percent: 50 });
    expect(timelineStatus(summary, { partial: true })).toBe("partial");
    expect(progressText(summary)).toBe("1/2 · 50%");
  });

  it("appends the runtime failure as the one step of its own when every recorded tool row succeeded", () => {
    const messages: Message[] = [
      activity("s1", "T1", { name: "read_file", ok: true }),
      reply("answer", "T1"),
      partialRow("failure", READ_CAUSE),
    ];
    const steps = stepsForPartialTurn(messages, "failure", READ_CAUSE);
    expect(steps.map((entry) => [entry.id, entry.status])).toEqual([["s1", "success"], ["failure", "failed"]]);
    expect(steps[1]).toMatchObject({ toolName: "read_file", detail: READ_CAUSE });
    const summary = summarizeTimeline(steps);
    expect(summary).toMatchObject({ total: 2, succeeded: 1, failed: 1, percent: 50 });
    expect(progressText(summary)).toBe("1/2 · 50%");
  });

  it("counts still-running and unverified rows honestly while the runtime failure closes the turn", () => {
    const messages: Message[] = [
      activity("s1", "T1", { name: "bash", ok: true }),
      activity("r2", "T1", { name: "read_file" }),
      activity("u3", "T1", { name: "bash" }),
      reply("answer", "T1"),
      partialRow("failure", GENERIC_CAUSE),
    ];
    const steps = stepsForPartialTurn(messages, "failure", GENERIC_CAUSE, new Set(["r2"]));
    expect(steps.map((entry) => entry.status)).toEqual(["success", "running", "unverified", "failed"]);
    expect(steps[3]).toMatchObject({ id: "failure", name: "Unsuccessful step", detail: GENERIC_CAUSE });
    expect(summarizeTimeline(steps)).toEqual({ total: 4, succeeded: 1, failed: 1, rejected: 0, running: 1, unverified: 1, percent: 25 });
    expect(timelineStatus(summarizeTimeline(steps), { partial: true })).toBe("partial");
  });

  it("falls back to exactly one failed step with no turnId, and never borrows a previous turn's rows", () => {
    const messages: Message[] = [
      activity("old", "T0", { name: "bash", ok: true }),
      { id: "old-answer", role: "bot", kind: "text", at: 1, turnId: "T0", turnTerminal: true, text: "Done before." },
      { id: "ask", role: "user", kind: "text", at: 2, text: "Run it" },
      partialRow("failure", READ_CAUSE),
    ];
    const steps = stepsForPartialTurn(messages, "failure", READ_CAUSE);
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ id: "failure", name: "Read a file", toolName: "read_file", status: "failed", detail: READ_CAUSE });
    expect(steps[0]!.durationMs).toBeUndefined();
    const summary = summarizeTimeline(steps);
    expect(summary).toMatchObject({ total: 1, succeeded: 0, failed: 1, percent: 0 });
    expect(timelineStatus(summary)).toBe("failed");
    expect(timelineStatus(summary, { partial: true })).toBe("partial");
    expect(progressText(summary)).toBe("1 step didn't finish");
  });

  it("is a single failed step when the failure row is not in the transcript or its turn has no tool rows", () => {
    const messages: Message[] = [reply("answer", "T1"), partialRow("failure", READ_CAUSE)];
    expect(stepsForPartialTurn(messages, "missing", READ_CAUSE)).toEqual([runtimeFailureStep("missing", READ_CAUSE)]);
    expect(stepsForPartialTurn(messages, "failure", READ_CAUSE)).toEqual([runtimeFailureStep("failure", READ_CAUSE)]);
  });
});

describe("summary, status and wording", () => {
  it("derives the percentage only from succeeded steps out of all recorded steps", () => {
    expect(summarizeTimeline([])).toEqual({ total: 0, succeeded: 0, failed: 0, rejected: 0, running: 0, unverified: 0, percent: 0 });
    expect(summarizeTimeline([step("a", "success"), step("b", "success")])).toMatchObject({ total: 2, succeeded: 2, percent: 100 });
    expect(summarizeTimeline([step("a", "success"), step("b", "success"), step("c", "running")])).toMatchObject({ total: 3, succeeded: 2, running: 1, percent: 67 });
    expect(summarizeTimeline([step("a", "success"), step("b", "rejected"), step("c", "failed"), step("d", "unverified")]))
      .toMatchObject({ total: 4, succeeded: 1, rejected: 1, failed: 1, unverified: 1, percent: 25 });
  });

  it("maps steps to success, partial, failed and running tones, with a partly done row always amber", () => {
    const status = (...statuses: TimelineStepStatus[]) => timelineStatus(summarizeTimeline(statuses.map((value, index) => step(String(index), value))));
    expect(status("success", "success")).toBe("success");
    expect(status("success", "failed")).toBe("partial");
    expect(status("success", "rejected")).toBe("partial");
    expect(status("success", "unverified")).toBe("partial");
    expect(status("failed")).toBe("failed");
    expect(status("rejected")).toBe("failed");
    expect(status("success", "running")).toBe("running");
    expect(status("running", "failed")).toBe("running");
    expect(status()).toBe("failed");
    expect(timelineStatus(summarizeTimeline([step("f", "failed")]), { partial: true })).toBe("partial");
    expect(timelineStatus(summarizeTimeline([step("a", "success"), step("b", "success")]), { partial: true })).toBe("partial");
  });

  it("words progress from real counts: a ratio for several or finished steps, plain wording for one failed step", () => {
    const of = (...statuses: TimelineStepStatus[]) => progressText(summarizeTimeline(statuses.map((value, index) => step(String(index), value))));
    expect(of("success", "success", "success", "success", "failed")).toBe("4/5 · 80%");
    expect(of("success")).toBe("1/1 · 100%");
    expect(of("failed")).toBe("1 step didn't finish");
    expect(of("rejected")).toBe("1 step didn't finish");
    expect(of("running")).toBe("0/1 · 0%");
    expect(of("unverified")).toBe("0/1 · 0%");
    expect(of("failed", "failed")).toBe("0/2 · 0%");
  });
});
