import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export function handoffDir(): string {
  return join(process.env.MB_DATA_DIR || join(homedir(), ".mengbot"), "handoffs");
}

export interface HandoffInput {
  threadId: string;
  turnId: string;
  model?: string;
  usage?: { input: number; output: number };
  hasUsage?: boolean;
  failure?: string;
  toolCalls: number;
  messages: Array<{
    role: string;
    content?: unknown;
    tool_calls?: Array<{ function?: { name?: string; arguments?: string } }>;
  }>;
}

/** A continuation reads this file, so it stays small: the goal, what is left, the next three actions, and how to
 * accept the work. The old 30 KB transcript copy is gone — re-reading it cost more steps than the work itself. */
const HANDOFF_BYTES = 2_000;
const GOAL_CHARS = 300;
const STOP_CHARS = 300;
const SAID_CHARS = 400;

export function writeTurnHandoff(input: HandoffInput): string | null {
  try {
    const dir = handoffDir();
    mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const file = join(dir, `cap-${String(input.threadId).slice(0, 8)}-${String(input.turnId).slice(0, 8)}-${stamp}.md`);
    const L: string[] = [];
    L.push("# Work item", "");
    L.push(oneLine(firstUserText(input.messages), GOAL_CHARS), "");
    L.push("## Left", "");
    L.push(`- ${oneLine(input.failure ?? "the turn ended without a final answer", STOP_CHARS)}`);
    const said = lastAssistantText(input.messages);
    if (said) L.push("", `Where it stopped: ${oneLine(said, SAID_CHARS)}`);
    L.push("", "## Next 3", "");
    L.push("1. Check what the calls above already did (files, commands, messages sent).");
    L.push("2. Finish only what is left.");
    L.push("3. Verify it and report in text.", "");
    L.push("## Acceptance", "", "(none declared)");
    L.push("", `Turn: ${input.turnId} · ${input.toolCalls} tool calls · model ${input.model ?? "unknown"}`);
    writeFileSync(file, fitBytes(L.join("\n"), HANDOFF_BYTES), { mode: 0o600 });
    return file;
  } catch {
    return null;
  }
}

function oneLine(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

function firstUserText(messages: HandoffInput["messages"]): string {
  const first = messages.find((message) => message.role === "user");
  if (!first) return "(no user message recorded)";
  return typeof first.content === "string" ? first.content : JSON.stringify(first.content ?? null);
}

function lastAssistantText(messages: HandoffInput["messages"]): string | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i]!;
    if (message.role === "assistant" && typeof message.content === "string" && message.content.trim()) return message.content;
  }
  return null;
}

/** Keep the file under the byte budget, cutting whole characters so a multi-byte language never splits one. */
function fitBytes(text: string, max: number): string {
  if (Buffer.byteLength(text, "utf8") <= max) return text;
  let cut = text;
  while (Buffer.byteLength(cut, "utf8") > max) cut = cut.slice(0, Math.max(0, Math.floor(cut.length * 0.95)));
  return `${cut.trimEnd()}…`;
}

/** Matched from the start of the failure, so a provider's error text ("HTTP 429: Rate limit reached") never reads as a spent budget. */
const CAP_STOP = /^(?:stopped after \d+ [a-z ]+ without a final answer|model-call limit reached)/i;

/** Only a spent budget continues: a provider error would fail the same way again, and a denied tool would be retried unattended. */
export function classifyContinuable(_stopReason: string | null | undefined, failure: string | undefined): "cap" | null {
  return failure && CAP_STOP.test(failure) ? "cap" : null;
}
