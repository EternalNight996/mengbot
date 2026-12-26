// @vitest-environment happy-dom
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { TimelineStep } from "@/lib/turn-timeline";
import { PartlyDoneRow } from "./PartlyDoneRow";
import { TurnTimeline, stepDurationLabel } from "./TurnTimeline";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CAUSE = "Stopped because the tool call “gmail_send” failed. The bot's reply isn't proof the work was done; the failed step shows the error.";
const READ_CAUSE = "Stopped because the tool call “read_file” failed. The bot's reply isn't proof the work was done; the failed step shows the error.";
const GENERIC_CAUSE = "Stopped because a tool call failed. The bot's reply isn't proof the work was done; the failed step shows the error.";
const OLD_BLOCK = "Partly done. The reply came back, but a step didn't work";

const fiveSteps: TimelineStep[] = [
  { id: "s1", name: "Read a file", toolName: "read_file", status: "success" },
  { id: "s2", name: "Search the web", toolName: "web_search", status: "success" },
  { id: "s3", name: "Run a command", toolName: "bash", status: "success" },
  { id: "s4", name: "Read a file", toolName: "read_file", status: "success" },
  { id: "s5", name: "Send email", toolName: "gmail_send", status: "failed", detail: CAUSE },
];

let host: HTMLDivElement;
let root: Root;
const mount = (element: ReactElement) => { act(() => { root.render(element); }); };
const byTestId = <T extends Element = HTMLElement>(id: string) => host.querySelector<T>(`[data-testid="${id}"]`);
const allByTestId = <T extends Element = HTMLElement>(id: string) => [...host.querySelectorAll<T>(`[data-testid="${id}"]`)];
const toggle = () => byTestId<HTMLButtonElement>("turn-timeline-toggle")!;
const click = (element: HTMLElement) => { act(() => { element.click(); }); };
const classOf = (element: Element) => element.getAttribute("class") ?? "";

beforeEach(() => {
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => { root.unmount(); });
  host.remove();
  setLocale("en");
});

describe("collapsed turn timeline card", () => {
  it("replaces the orange text block with an amber status card: real tool title, progress bar, count and a native toggle button", () => {
    mount(createElement(TurnTimeline, { steps: fiveSteps, partial: true, onRetry: vi.fn() }));
    const card = byTestId("turn-timeline")!;
    expect(card.getAttribute("data-status")).toBe("partial");
    expect(classOf(card).split(" ")).toEqual(expect.arrayContaining(["rounded-xl", "border-warning/25", "bg-card"]));
    expect(host.textContent).not.toContain(OLD_BLOCK);
    expect(host.textContent).not.toContain("Partly done. The reply came back");
    expect(byTestId("turn-timeline-icon")!.getAttribute("class")).toEqual(expect.stringContaining("lucide-circle-alert"));
    expect(classOf(byTestId("turn-timeline-icon")!)).toContain("text-warning");
    // The failed step's real tool name titles the card; the amber chip says the turn is partly done.
    expect(byTestId("turn-timeline-state")!.textContent).toBe("Partly done");
    const button = toggle();
    expect(button.tagName).toBe("BUTTON");
    expect(button.getAttribute("type")).toBe("button");
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(button.getAttribute("aria-controls")).toBeTruthy();
    expect(button.getAttribute("aria-label")).toBe("Send email, Partly done, 4/5 · 80%. Show steps");
    expect(button.textContent).toContain("Send email");
    const bar = byTestId("turn-timeline-progress")!;
    expect(bar.getAttribute("role")).toBe("progressbar");
    expect(bar.getAttribute("aria-valuemin")).toBe("0");
    expect(bar.getAttribute("aria-valuemax")).toBe("100");
    expect(bar.getAttribute("aria-valuenow")).toBe("80");
    expect(bar.getAttribute("aria-valuetext")).toBe("4/5 · 80%");
    expect(bar.getAttribute("aria-label")).toBe("Step progress");
    // The bar is segmented from real counts only: four green fifths, one red fifth.
    const segments = [...bar.querySelectorAll<HTMLElement>("[data-segment]")].map((segment) => [segment.getAttribute("data-segment"), segment.style.width]);
    expect(segments).toEqual([["success", "80%"], ["failed", "20%"]]);
    expect(byTestId("turn-timeline-count")!.textContent).toBe("4/5 · 80%");
    expect(byTestId("turn-timeline-panel")).toBeNull();
    expect(byTestId("turn-timeline-detail")).toBeNull();
    expect(byTestId("turn-timeline-retry")).toBeNull();
    const live = byTestId("turn-timeline-live")!;
    expect(live.getAttribute("role")).toBe("status");
    expect(live.getAttribute("aria-live")).toBe("polite");
    expect(live.getAttribute("aria-atomic")).toBe("true");
    expect(live.textContent).toBe("Partly done. 4 of 5 steps succeeded (80%).");
  });
});

describe("opened turn timeline", () => {
  it("expands on click into a vertical timeline with real step states, failed highlight, the real cause and whole-turn Retry", () => {
    const onRetry = vi.fn();
    mount(createElement(TurnTimeline, { steps: fiveSteps, partial: true, onRetry }));
    click(toggle());
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(toggle().getAttribute("aria-label")).toBe("Send email, Partly done, 4/5 · 80%. Hide steps");
    const panel = byTestId("turn-timeline-panel")!;
    expect(panel.id).toBe(toggle().getAttribute("aria-controls"));
    expect(panel.getAttribute("role")).toBe("region");
    expect(panel.getAttribute("aria-label")).toBe("Step details");
    expect(byTestId("turn-timeline-note")!.textContent).toBe("The reply came back, but not every step succeeded. Check the unfinished steps before relying on it.");
    const list = panel.querySelector("ol")!;
    expect(list.getAttribute("aria-label")).toBe("Step timeline");
    const items = allByTestId("turn-timeline-step");
    expect(items).toHaveLength(5);
    expect(items.map((item) => item.tagName)).toEqual(["LI", "LI", "LI", "LI", "LI"]);
    expect(items.map((item) => item.getAttribute("data-step-status"))).toEqual(["success", "success", "success", "success", "failed"]);
    expect(items.map((item) => item.querySelector("[data-testid=turn-timeline-dot]")!.textContent)).toEqual(["✓", "✓", "✓", "✓", "!"]);
    expect(items.map((item) => item.querySelector("[data-testid=turn-timeline-result]")!.textContent)).toEqual(["Completed", "Completed", "Completed", "Completed", "Failed"]);
    // Only the failed step is highlighted; its real cause is shown under it, not hidden behind Details.
    expect(classOf(items[4]!)).toContain("bg-danger/[0.07]");
    expect(items.slice(0, 4).every((item) => !classOf(item).includes("bg-danger"))).toBe(true);
    const detail = items[4]!.querySelector("[data-testid=turn-timeline-detail]")!;
    expect(detail.textContent).toBe(CAUSE);
    expect(items.slice(0, 4).every((item) => item.querySelector("[data-testid=turn-timeline-detail]") === null)).toBe(true);
    // Four connectors join five steps; no step shows a made-up duration.
    expect(allByTestId("turn-timeline-connector")).toHaveLength(4);
    expect(allByTestId("turn-timeline-duration")).toHaveLength(0);
    const retry = byTestId<HTMLButtonElement>("turn-timeline-retry")!;
    expect(retry.tagName).toBe("BUTTON");
    expect(retry.getAttribute("type")).toBe("button");
    expect(retry.textContent?.trim()).toBe("Retry");
    expect(classOf(retry)).toContain("text-warning");
    click(retry);
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    click(toggle());
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(byTestId("turn-timeline-panel")).toBeNull();
    expect(byTestId("turn-timeline-retry")).toBeNull();
    expect(byTestId("turn-timeline-detail")).toBeNull();
  });

  it("offers no Retry button when no onRetry is given, while keeping the steps and cause", () => {
    mount(createElement(TurnTimeline, { steps: fiveSteps, partial: true }));
    click(toggle());
    expect(byTestId("turn-timeline-retry")).toBeNull();
    expect(allByTestId("turn-timeline-step")).toHaveLength(5);
    expect(byTestId("turn-timeline-detail")!.textContent).toBe(CAUSE);
  });
});

describe("single-step degradation through PartlyDoneRow", () => {
  it("shows the one real failed tool call at 0% with no invented successes, durations or extra rows", () => {
    const onRetry = vi.fn();
    mount(createElement(PartlyDoneRow, { cause: READ_CAUSE, onRetry }));
    const card = byTestId("turn-timeline")!;
    expect(card.getAttribute("data-status")).toBe("partial");
    expect(classOf(card).split(" ")).toEqual(expect.arrayContaining(["rounded-xl", "bg-card", "border-warning/25"]));
    expect(host.textContent).not.toContain(OLD_BLOCK);
    expect(byTestId("turn-timeline-state")!.textContent).toBe("Partly done");
    expect(toggle().textContent).toContain("Read a file");
    expect(toggle().getAttribute("aria-label")).toBe("Read a file, Partly done, 1 step didn't finish. Show steps");
    const bar = byTestId("turn-timeline-progress")!;
    expect(bar.getAttribute("aria-valuenow")).toBe("0");
    expect(bar.getAttribute("aria-valuetext")).toBe("1 step didn't finish");
    const segments = [...bar.querySelectorAll<HTMLElement>("[data-segment]")];
    expect(segments.map((segment) => segment.getAttribute("data-segment"))).toEqual(["failed"]);
    expect(segments[0]!.style.width).toBe("100%");
    expect(bar.querySelector("[data-segment=success]")).toBeNull();
    expect(byTestId("turn-timeline-count")!.textContent).toBe("1 step didn't finish");
    expect(byTestId("turn-timeline-live")!.textContent).toBe("Partly done. 0 of 1 steps succeeded (0%).");
    click(toggle());
    const items = allByTestId("turn-timeline-step");
    expect(items).toHaveLength(1);
    expect(items[0]!.getAttribute("data-step-status")).toBe("failed");
    expect(items[0]!.querySelector("[data-testid=turn-timeline-dot]")!.textContent).toBe("!");
    expect(items[0]!.textContent).toContain("Read a file");
    expect(items[0]!.textContent).toContain("Failed");
    expect(items[0]!.querySelector("[data-testid=turn-timeline-detail]")!.textContent).toBe(READ_CAUSE);
    expect(allByTestId("turn-timeline-result").map((result) => result.textContent)).toEqual(["Failed"]);
    expect(byTestId("turn-timeline-panel")!.textContent).not.toContain("Completed");
    expect(byTestId("turn-timeline-panel")!.textContent).not.toContain("✓");
    expect(allByTestId("turn-timeline-connector")).toHaveLength(0);
    expect(allByTestId("turn-timeline-duration")).toHaveLength(0);
    const retry = byTestId<HTMLButtonElement>("turn-timeline-retry")!;
    click(retry);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("falls back to the status title and one generic step when the cause names no single tool", () => {
    mount(createElement(PartlyDoneRow, { cause: GENERIC_CAUSE }));
    expect(toggle().textContent).toContain("Partly done");
    expect(byTestId("turn-timeline-state")).toBeNull();
    expect(byTestId("turn-timeline-count")!.textContent).toBe("1 step didn't finish");
    click(toggle());
    const items = allByTestId("turn-timeline-step");
    expect(items).toHaveLength(1);
    expect(items[0]!.textContent).toContain("Unsuccessful step");
    expect(items[0]!.querySelector("[data-testid=turn-timeline-detail]")!.textContent).toBe(GENERIC_CAUSE);
    expect(byTestId("turn-timeline-retry")).toBeNull();
  });
});

describe("status tones and step states", () => {
  it("draws a fully successful turn green with check marks and 100%", () => {
    const steps: TimelineStep[] = [
      { id: "a", name: "Read a file", toolName: "read_file", status: "success" },
      { id: "b", name: "Run a command", toolName: "bash", status: "success" },
    ];
    mount(createElement(TurnTimeline, { steps, defaultOpen: true }));
    const card = byTestId("turn-timeline")!;
    expect(card.getAttribute("data-status")).toBe("success");
    expect(classOf(card)).toContain("border-success/25");
    expect(classOf(byTestId("turn-timeline-icon")!)).toEqual(expect.stringContaining("lucide-circle-check"));
    expect(classOf(byTestId("turn-timeline-icon")!)).toContain("text-success");
    expect(toggle().textContent).toContain("Done");
    expect(byTestId("turn-timeline-count")!.textContent).toBe("2/2 · 100%");
    expect(byTestId("turn-timeline-progress")!.getAttribute("aria-valuenow")).toBe("100");
    expect(allByTestId("turn-timeline-dot").map((dot) => dot.textContent)).toEqual(["✓", "✓"]);
    expect(allByTestId("turn-timeline-result").map((result) => result.textContent)).toEqual(["Completed", "Completed"]);
    expect(byTestId("turn-timeline-note")).toBeNull();
  });

  it("draws a failed turn red, highlights the failed step and keeps the status chip next to the real tool title", () => {
    const steps: TimelineStep[] = [{ id: "f", name: "Send email", toolName: "gmail_send", status: "failed", detail: CAUSE }];
    mount(createElement(TurnTimeline, { steps, defaultOpen: true, onRetry: vi.fn() }));
    const card = byTestId("turn-timeline")!;
    expect(card.getAttribute("data-status")).toBe("failed");
    expect(classOf(card)).toContain("border-danger/30");
    expect(classOf(byTestId("turn-timeline-icon")!)).toEqual(expect.stringContaining("lucide-circle-x"));
    expect(classOf(byTestId("turn-timeline-icon")!)).toContain("text-danger");
    expect(byTestId("turn-timeline-state")!.textContent).toBe("Failed");
    expect(toggle().getAttribute("aria-label")).toBe("Send email, Failed, 1 step didn't finish. Hide steps");
    const item = allByTestId("turn-timeline-step")[0]!;
    expect(item.querySelector("[data-testid=turn-timeline-dot]")!.textContent).toBe("!");
    expect(item.querySelector("[data-testid=turn-timeline-result]")!.textContent).toBe("Failed");
    expect(classOf(item)).toContain("bg-danger/[0.07]");
    expect(classOf(byTestId("turn-timeline-retry")!)).toContain("text-danger");
  });

  it("shows refused steps with ⊘ in amber and counts them as unfinished, not as successes", () => {
    const steps: TimelineStep[] = [
      { id: "a", name: "Run a command", toolName: "bash", status: "success" },
      { id: "b", name: "Send email", toolName: "gmail_send", status: "rejected", detail: "Stopped because the tool call “gmail_send” wasn't allowed. That step didn't run." },
    ];
    mount(createElement(TurnTimeline, { steps, defaultOpen: true, onRetry: vi.fn() }));
    const card = byTestId("turn-timeline")!;
    expect(card.getAttribute("data-status")).toBe("partial");
    expect(byTestId("turn-timeline-count")!.textContent).toBe("1/2 · 50%");
    expect(byTestId("turn-timeline-progress")!.getAttribute("aria-valuetext")).toBe("1/2 · 50%");
    const items = allByTestId("turn-timeline-step");
    expect(items.map((item) => item.getAttribute("data-step-status"))).toEqual(["success", "rejected"]);
    expect(items.map((item) => item.querySelector("[data-testid=turn-timeline-dot]")!.textContent)).toEqual(["✓", "⊘"]);
    expect(allByTestId("turn-timeline-result").map((result) => result.textContent)).toEqual(["Completed", "Not allowed"]);
    expect(classOf(items[1]!)).toContain("bg-warning/[0.07]");
    expect(items[1]!.querySelector("[data-testid=turn-timeline-detail]")!.textContent).toContain("wasn't allowed");
    const bar = byTestId("turn-timeline-progress")!;
    expect([...bar.querySelectorAll<HTMLElement>("[data-segment]")].map((segment) => [segment.getAttribute("data-segment"), segment.style.width]))
      .toEqual([["success", "50%"], ["rejected", "50%"]]);
    expect(classOf(byTestId("turn-timeline-retry")!)).toContain("text-warning");
  });

  it("shows a running step in blue with ◌, its real running wording and only its measured share of the progress", () => {
    const steps: TimelineStep[] = [
      { id: "a", name: "Read a file", toolName: "read_file", status: "success" },
      { id: "b", name: "Run a command", toolName: "bash", status: "running" },
    ];
    mount(createElement(TurnTimeline, { steps, defaultOpen: true }));
    const card = byTestId("turn-timeline")!;
    expect(card.getAttribute("data-status")).toBe("running");
    expect(classOf(card)).toContain("border-sky-500/25");
    expect(classOf(byTestId("turn-timeline-icon")!)).toContain("lucide-loader-circle");
    expect(classOf(byTestId("turn-timeline-icon")!)).toContain("text-sky-500");
    expect(classOf(byTestId("turn-timeline-icon")!)).toContain("motion-safe:animate-spin");
    expect(toggle().textContent).toContain("Working");
    expect(byTestId("turn-timeline-count")!.textContent).toBe("1/2 · 50%");
    expect(byTestId("turn-timeline-progress")!.getAttribute("aria-valuenow")).toBe("50");
    const running = allByTestId("turn-timeline-step")[1]!;
    expect(running.getAttribute("data-step-status")).toBe("running");
    const dot = running.querySelector("[data-testid=turn-timeline-dot]")!;
    expect(dot.textContent).toBe("◌");
    expect(classOf(dot)).toContain("text-sky-500");
    expect(classOf(dot)).toContain("motion-safe:animate-spin");
    expect(running.querySelector("[data-testid=turn-timeline-result]")!.textContent).toBe("Running");
    const bar = byTestId("turn-timeline-progress")!;
    expect([...bar.querySelectorAll<HTMLElement>("[data-segment]")].map((segment) => [segment.getAttribute("data-segment"), segment.style.width, classOf(segment).includes("bg-sky-400")]))
      .toEqual([["success", "50%", false], ["running", "50%", true]]);
  });

  it("shows durations only for steps that carry a real measured durationMs, and nothing for the rest", () => {
    const steps: TimelineStep[] = [
      { id: "a", name: "Measured slow", toolName: "bash", status: "success", durationMs: 1_200 },
      { id: "b", name: "Measured fast", toolName: "bash", status: "success", durationMs: 340 },
      { id: "c", name: "Unmeasured", toolName: "bash", status: "success" },
      { id: "d", name: "Zero measured", toolName: "bash", status: "success", durationMs: 0 },
    ];
    mount(createElement(TurnTimeline, { steps, defaultOpen: true }));
    expect(allByTestId("turn-timeline-duration").map((duration) => duration.textContent)).toEqual(["1s", "340ms", "0ms"]);
    const items = allByTestId("turn-timeline-step");
    expect(items[0]!.querySelector("[data-testid=turn-timeline-duration]")).not.toBeNull();
    expect(items[2]!.querySelector("[data-testid=turn-timeline-duration]")).toBeNull();
    expect(stepDurationLabel(1_200)).toBe("1s");
    expect(stepDurationLabel(65_000)).toBe("1m 05s");
    expect(stepDurationLabel(0)).toBe("0ms");
    for (const absent of [undefined, -1, Number.NaN, Number.POSITIVE_INFINITY]) expect(stepDurationLabel(absent)).toBeUndefined();
  });
});
