// What the trace says about calls both the engine and MengBot recorded, and about pictures/clips booked beside AI turns.
import { appendFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { TraceNode, TraceTool } from "../../shared/usage-trace.ts";
import { mediaOfRow } from "../usage/media-row.ts";
import { monthKey, summarizeUsage, type UsageRow } from "../usage/usage-ledger.ts";
import { linkTurns, summarizeRoot, traceTurn } from "./build.ts";
import { createTraceService } from "./service.ts";
import { appendSpans, flushSpans, type SpanRecord } from "./spans.ts";

const T0 = Date.UTC(2026, 11, 19, 12, 0, 0);
const iso = (ms: number) => new Date(T0 + ms).toISOString();
const noBot = () => null;

function row(fields: Partial<UsageRow> & Pick<UsageRow, "threadId" | "botId">): UsageRow {
  return {
    at: iso(10_000), botName: fields.botId, instanceId: "claude", driverKind: "claude", model: "claude-sonnet-5-5",
    input: 1_000, output: 100, cachedInput: 600, costUsd: 0.1, costSource: "reported", trigger: { kind: "owner" }, ...fields,
  };
}
const timed = (threadId: string, botId: string, turnId: string, start: number, end: number, extra: Partial<UsageRow> = {}) =>
  row({ threadId, botId, turnId, startedAt: iso(start), endedAt: iso(end), at: iso(end), steps: 1, tools: 0, toolErrors: 0, usageStatus: "complete", ...extra });
const mediaRow = (kind: "image" | "video", fields: Partial<UsageRow> = {}): UsageRow =>
  row({
    threadId: "thread", botId: "xiaoman", botName: "小满", at: iso(59_998), instanceId: kind, driverKind: kind,
    model: kind === "video" ? "doubao-seedance-2-5-flash-261115" : "doubao-seedream-actual-model",
    input: 0, output: 0, cachedInput: undefined, costUsd: null, costSource: undefined,
    unit: kind === "video" ? "second" : "image", units: kind === "video" ? 4 : 1, ...fields,
  });

describe("media ledger rows", () => {
  it("books pictures and clips as media charges, not as AI steps, and marks only older placeholder/missing records", () => {
    expect(mediaOfRow({ driverKind: "image", model: "seedream-image-v5.0-flash", units: 1, unit: "image" })).toEqual({ kind: "image", unit: "image", units: 1, legacy: "placeholder-model" });
    expect(mediaOfRow({ driverKind: "image", model: "doubao-seedream-actual", units: 1 })).toEqual({ kind: "image", unit: "image", units: 1 });
    expect(mediaOfRow({ driverKind: "video", model: "", units: 0, unit: "second" })).toEqual({ kind: "video", unit: "second", units: 0, legacy: "incomplete" });
    expect(mediaOfRow({ driverKind: "video", model: "doubao-seedance-2-5-flash-261115", units: 4, unit: "second" })).toEqual({ kind: "video", unit: "second", units: 4 });
    expect(mediaOfRow({ driverKind: "video", model: "doubao-seedance-2-5-flash-261115", units: 0, unit: "second" })?.legacy).toBe("missing-quantity");
    expect(mediaOfRow({ driverKind: "video", model: "doubao-seedance-2-5-flash-261115", units: 4, turnId: "t1" })).toBeUndefined();
  });

  it("adds no default AI step to a pure media row while a real turn keeps its recorded steps", () => {
    const nodes = linkTurns([
      timed("bot", "bot", "t1", 0, 10_000, { steps: 3 }),
      mediaRow("image", { at: iso(20_000) }),
      mediaRow("video", { at: iso(30_000) }),
    ], [], noBot);
    const byKey = new Map(nodes.map((node) => [node.key, node]));
    expect(byKey.get("bot:t1")).toMatchObject({ steps: 3, tools: 0 });
    const image = nodes.find((node) => node.media?.kind === "image")!;
    const video = nodes.find((node) => node.media?.kind === "video")!;
    expect(image).toMatchObject({ steps: 0, tools: 0, media: { kind: "image", units: 1 }, timed: false });
    expect(video).toMatchObject({ steps: 0, tools: 0, media: { kind: "video", units: 4 }, timed: false });
    expect(summarizeRoot(video, "", T0 + 40_000)).toMatchObject({ steps: 0, tools: 0, errors: 0, unpriced: 1, estimatedUsd: 0, costUsd: null, media: { kind: "video", units: 4 } });
    expect(traceTurn(video, new Map()).children).toEqual([]);
  });
});

describe("usage groups for model attribution", () => {
  it("names the bots and instances behind each model group, and counts only legacy media rows as legacy", () => {
    const summary = summarizeUsage([
      row({ threadId: "a", botId: "guang", botName: "deepseek 小光", driverKind: "dshGui", instanceId: "dshGui", model: "gui", input: 10, output: 0, costUsd: null, costSource: undefined, turnId: "t1" }),
      mediaRow("image", { at: iso(1_000) }),
      mediaRow("image", { at: iso(2_000), model: "seedream-image-v5.0-flash" }),
      mediaRow("video", { at: iso(3_000), model: "", units: 0 }),
    ], "model", null);
    expect(summary.groups.find((group) => group.key === "model:dshGui/gui")).toMatchObject({
      label: "gui", sources: [{ botId: "guang", botName: "deepseek 小光", driverKind: "dshGui", instanceId: "dshGui" }], legacyMedia: 0,
    });
    expect(summary.groups.find((group) => group.key === "model:image/doubao-seedream-actual-model")).toMatchObject({
      legacyMedia: 0, sources: [{ botId: "xiaoman", botName: "小满", driverKind: "image", instanceId: "image" }],
    });
    expect(summary.groups.find((group) => group.key === "model:image/seedream-image-v5.0-flash")).toMatchObject({ legacyMedia: 1 });
    expect(summary.groups.find((group) => group.key === "model:video/")).toMatchObject({ label: "", legacyMedia: 1, unpriced: 1, units: { second: 0 } });
    expect(summary.total.legacyMedia).toBe(2);
    expect(summary.total.sources?.map((source) => `${source.botName} · ${source.instanceId}`)).toEqual(["deepseek 小光 · dshGui", "小满 · image", "小满 · video"]);
  });
});

describe("recorded evidence over a dirty legacy trace", () => {
  const dirs: string[] = [];
  afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

  it("folds six legacy video spans into three calls with two failures, and derives a clip's own clock and success", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "mengbot-trace-clarity-"));
    dirs.push(dataDir);
    mkdirSync(join(dataDir, "usage"), { recursive: true });
    const ledger = join(dataDir, "usage", `${monthKey(new Date(T0))}.jsonl`);
    // The booked AI row carries the old, inflated counts: 6 tools and 4 tool failures for 3 actual calls.
    const ai = timed("thread", "xiaoman", "t1", 0, 100_000, {
      botName: "小满", driverKind: "openai-compat", model: "glm-5-3-flash-260828",
      steps: 4, tools: 6, toolErrors: 4, costUsd: 0.1, costSource: "estimated",
    });
    appendFileSync(ledger, JSON.stringify(ai) + "\n");
    appendFileSync(ledger, JSON.stringify(mediaRow("video")) + "\n");
    const step = (n: number, start: number, end: number): SpanRecord => ({ kind: "step", id: `thread:t1:step-${n}`, threadId: "thread", turnId: "t1", startedAt: T0 + start, endedAt: T0 + end, tokens: { input: 100, cachedInput: 0, output: 10 } });
    const tool = (id: string, name: string, start: number, end: number, status: "ok" | "error", timedBy: "engine" | "mengbot"): SpanRecord => ({
      kind: "tool", id: `thread:t1:${id}`, threadId: "thread", turnId: "t1", name, startedAt: T0 + start, endedAt: T0 + end, status, timedBy,
      ...(status === "error" ? { error: "The video model could not make this clip" } : {}),
    });
    const spans: SpanRecord[] = [
      step(1, 0, 1_000), step(2, 5_005, 6_000), step(3, 10_005, 11_000), step(4, 60_000, 100_000),
      tool("call_1", "agents_generate_video", 1_000, 5_000, "error", "engine"), tool("mengbot-1", "generate_video", 1_005, 5_005, "error", "mengbot"),
      tool("call_2", "agents_generate_video", 6_000, 10_000, "error", "engine"), tool("mengbot-2", "generate_video", 6_005, 10_005, "error", "mengbot"),
      tool("call_3", "agents_generate_video", 11_000, 60_003, "ok", "engine"), tool("mengbot-3", "generate_video", 11_000, 60_000, "ok", "mengbot"),
    ];
    appendSpans(dataDir, spans, true);
    await flushSpans(dataDir);
    const service = createTraceService({ dataDir, recorder: { liveTurns: () => [] }, liveBot: () => null, messages: () => [], now: () => T0 + 200_000 });
    const range = { from: new Date(T0 - 60_000), to: new Date(T0 + 200_000) };
    const list = await service.list(range, { offset: 0, limit: 50 }, () => true);
    expect(list.totals).toMatchObject({ tools: 3, errors: 2, steps: 4, unpriced: 1 });
    expect(list.totals.estimatedUsd).toBeCloseTo(0.1, 9);
    expect(list.totals.durationMs).toBe(100_000);
    const aiRoot = list.roots.find((root) => root.id.endsWith("~t1"))!;
    expect(aiRoot).toMatchObject({ tools: 3, errors: 2, steps: 4, estimatedUsd: 0.1, unpriced: 0, timed: true });
    const clip = list.roots.find((root) => root.media?.kind === "video")!;
    expect(clip).toMatchObject({
      title: "", timed: true, durationMs: 49_000, steps: 0, tools: 0, errors: 0, tokens: 0,
      costUsd: null, estimatedUsd: 0, unpriced: 1, media: { kind: "video", unit: "second", units: 4 },
    });
    expect(clip.startedAt).toBe(T0 + 11_000);
    expect(clip.endedAt).toBe(T0 + 60_000);
    const clipDetail = await service.detail(clip.id, clip.startedAt, () => true);
    expect(clipDetail!.turns[0]).toMatchObject({ kind: "turn", timed: true, status: "ok", media: { kind: "video", units: 4 }, children: [] });
    expect(clipDetail!.turns[0]!.tokens).toEqual({ input: 0, cachedInput: 0, output: 0 });
    const aiDetail = await service.detail(aiRoot.id, aiRoot.startedAt, () => true);
    const tools: TraceTool[] = [];
    const steps: number[] = [];
    const walk = (node: TraceNode) => {
      if (node.kind === "tool") tools.push(node);
      else if (node.kind === "step") steps.push(node.startedAt);
      else node.children.forEach(walk);
    };
    aiDetail!.turns.forEach(walk);
    expect(steps).toHaveLength(4);
    expect(tools.map((entry) => [entry.name, entry.status, entry.timedBy])).toEqual([
      ["agents_generate_video", "error", "mengbot"], ["agents_generate_video", "error", "mengbot"], ["agents_generate_video", "ok", "mengbot"],
    ]);
  });
});
