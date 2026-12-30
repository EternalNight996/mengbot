// One served tool call can be reported twice: by the engine as its own item, and by MengBot as a receipt of the time it
// measured on the server. Both carry the same call under engine-specific spellings of the tool's name; these helpers
// recognise that they are one call, so a turn counts it once. The engine's span keeps its id and detail, while the
// receipt's clock, outcome and canonical name are authoritative.
import { TOOL_NAMESPACE } from "../../shared/tool-surface.ts";
import type { ToolSpan } from "./spans.ts";

/** How far apart an engine item and MengBot's receipt for the same call may be reported. */
export const RECEIPT_SLACK_MS = 3_000;

/** The tool's canonical name, across engines: `agents_generate_video`, `mcp__agents__generate_video`, `generate_video`. */
export function toolCallName(name: string): string {
  const bare = name.replace(TOOL_NAMESPACE, "");
  return bare.startsWith("agents_") ? bare.slice("agents_".length) : bare;
}

function overlaps(engine: ToolSpan, receipt: ToolSpan): boolean {
  const engineEnd = engine.endedAt ?? Number.POSITIVE_INFINITY;
  const receiptEnd = receipt.endedAt ?? Number.POSITIVE_INFINITY;
  return engine.startedAt <= receiptEnd + RECEIPT_SLACK_MS && engineEnd >= receipt.startedAt - RECEIPT_SLACK_MS;
}

/** Whether an engine item and a served receipt describe the same call in the same turn. */
export function sameToolCall(engine: ToolSpan, receipt: ToolSpan): boolean {
  return engine.threadId === receipt.threadId && engine.turnId === receipt.turnId && toolCallName(engine.name) === toolCallName(receipt.name) && overlaps(engine, receipt);
}

/** The one span kept for a call both reported: the engine's identity, with MengBot's timing and the outcome either saw. */
export function mergeToolReceipt(engine: ToolSpan, receipt: ToolSpan): ToolSpan {
  const failed = engine.status === "error" || receipt.status === "error";
  const detail = receipt.detail ?? engine.detail;
  const error = receipt.error ?? engine.error;
  return {
    ...engine,
    startedAt: receipt.startedAt,
    endedAt: receipt.endedAt ?? engine.endedAt,
    timedBy: "mengbot",
    status: failed ? "error" : receipt.status === "ended" ? (engine.status === "ended" ? "ended" : "ok") : receipt.status,
    ...(detail ? { detail } : {}),
    ...(error ? { error } : {}),
  };
}

/** One span per tool call: legacy engine/receipt duplicates fold into one, and unpaired spans pass through untouched. */
export function uniqueToolSpans(spans: readonly ToolSpan[]): ToolSpan[] {
  const engines = spans.filter((span) => span.timedBy === "engine");
  const taken = new Set<ToolSpan>();
  const out: ToolSpan[] = [];
  for (const receipt of spans) {
    if (receipt.timedBy !== "mengbot") continue;
    const match = engines
      .filter((engine) => !taken.has(engine) && sameToolCall(engine, receipt))
      .sort((a, b) => Math.abs(a.startedAt - receipt.startedAt) - Math.abs(b.startedAt - receipt.startedAt))[0];
    if (match) { taken.add(match); out.push(mergeToolReceipt(match, receipt)); }
    else out.push(receipt);
  }
  for (const engine of engines) if (!taken.has(engine)) out.push(engine);
  return out;
}
