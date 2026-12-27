// Content-free stage timings for one realtime call leg. Both the renderer and the local server record marks here
// so a slow spoken turn can be split into ASR completion, tool-call handoff, bot turn, model continuation and audio
// playback from the logs alone. Marks only ever carry fixed stage names, a random call suffix and numbers or booleans:
// never spoken text, prompts, tool arguments or audio. Diagnostics never throw into the call path.

/** Fixed, content-free stages a realtime call leg can mark. */
export type LiveLatencyStage =
  | "call.ready"
  | "asr.user_partial_first"
  | "asr.user_final"
  | "model.first_audio_received"
  | "tts.first_audio_received"
  | "tts.first_audio_played"
  | "tool.call_received"
  | "tool.delegate_started"
  | "tool.delegate_returned"
  | "tool.delegate_empty"
  | "tool.delegate_timeout"
  | "tool.delegate_cancelled"
  | "tool.delegate_failed"
  | "tool.results_submitted"
  | "delegation.created"
  | "delegation.answer_sent"
  | "delegation.cancelled"
  | "delegation.failed"
  | "delegate.start"
  | "delegate.brain_check"
  | "delegate.brain_decided"
  | "delegate.accepted"
  | "delegate.steered"
  | "delegate.waiting"
  | "delegate.answer_visible"
  | "delegate.timeout"
  | "delegate.cancelled"
  | "delegate.unmatched"
  // Experience feedback loop (acknowledgment, progress, soft timeout, cancellation, late completion).
  | "task.created"
  | "ack.decision"
  | "filler.play.first"
  | "progress.emit"
  | "task.progress"
  | "task.slow"
  | "task.wait"
  | "task.cancel"
  | "task.completed"
  | "task.failed"
  | "task.timed_out"
  | "task.late_completed";

/** Detail values are numbers or booleans only, so no caller can put user content into a latency line. */
export type LiveLatencyFieldValue = number | boolean;
export type LiveLatencyFields = Readonly<Record<string, LiveLatencyFieldValue>>;

export interface LiveLatencyMark {
  tag: string;
  stage: LiveLatencyStage;
  /** Epoch milliseconds, comparable across the renderer and local server logs on the same machine. */
  at: number;
  /** Milliseconds since the previous mark of this trace, or null for its first mark. */
  stepMs: number | null;
  previous: LiveLatencyStage | null;
  /** Milliseconds since each requested anchor stage that this trace has already marked. */
  since: Readonly<Partial<Record<LiveLatencyStage, number>>>;
  fields: LiveLatencyFields;
}

export interface LiveLatencyMarkOptions {
  /** Earlier stages whose elapsed time belongs on this mark; anchors not yet marked are omitted. */
  since?: readonly LiveLatencyStage[];
  fields?: LiveLatencyFields;
}

export interface LiveLatencyTraceOptions {
  /** Clock override for tests. Defaults to `Date.now` so renderer and server lines share one time base. */
  now?: () => number;
  /** Receives one formatted content-free line per mark. A throwing sink is ignored. */
  emit?: (line: string) => void;
  /** Short label that identifies this leg in the logs (for example `web`, `bridge:1a2b3c4d`). */
  tag?: string;
}

export interface LiveLatencyTrace {
  readonly tag: string;
  mark(stage: LiveLatencyStage, options?: LiveLatencyMarkOptions): LiveLatencyMark;
  /** Milliseconds since this trace last marked `stage`, or undefined when it never did. */
  elapsed(stage: LiveLatencyStage): number | undefined;
}

const SAFE_TAG = /^[A-Za-z0-9_.:-]{1,48}$/;
const SAFE_FIELD_NAME = /^[a-z][A-Za-z0-9_]{0,23}$/;
/** Names the formatter prints itself; a detail field may never shadow them. */
const RESERVED_FIELDS = new Set(["tag", "stage", "at", "stepMs", "prev", "since"]);

/** Keeps a caller-supplied tag to a harmless token; anything else becomes `live`. */
export function liveLatencyTag(tag: unknown): string {
  const text = typeof tag === "string" ? tag.trim() : "";
  return SAFE_TAG.test(text) ? text : "live";
}

function cleanFields(fields: LiveLatencyFields | undefined): LiveLatencyFields {
  if (!fields) return {};
  const out: Record<string, LiveLatencyFieldValue> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (!SAFE_FIELD_NAME.test(key) || RESERVED_FIELDS.has(key)) continue;
    if (typeof value === "boolean") out[key] = value;
    else if (typeof value === "number" && Number.isFinite(value)) out[key] = Math.round(value * 100) / 100;
  }
  return out;
}

/** Renders one mark as a single log line: `[live-latency] tag=web stage=... stepMs=... since.<stage>=... <fields>`. */
export function formatLiveLatencyLine(mark: LiveLatencyMark): string {
  const parts = [`[live-latency] tag=${liveLatencyTag(mark.tag)} stage=${mark.stage} at=${Math.round(mark.at)}`];
  if (mark.stepMs !== null) parts.push(`stepMs=${Math.round(mark.stepMs)}`);
  if (mark.previous !== null) parts.push(`prev=${mark.previous}`);
  for (const [stage, ms] of Object.entries(mark.since)) {
    if (typeof ms === "number" && Number.isFinite(ms)) parts.push(`since.${stage}=${Math.round(ms)}`);
  }
  // Clean again here: a hand-built mark cannot smuggle text or reserved names past the formatter.
  for (const [key, value] of Object.entries(cleanFields(mark.fields))) {
    parts.push(`${key}=${typeof value === "boolean" ? (value ? 1 : 0) : value}`);
  }
  return parts.join(" ");
}

/**
 * Creates one leg's timing trace. Example:
 *   const trace = createLiveLatencyTrace({ tag: "web", emit: console.debug });
 *   trace.mark("asr.user_final");
 *   trace.mark("tts.first_audio_played", { since: ["asr.user_final"], fields: { queueMs: 20 } });
 */
export function createLiveLatencyTrace(options: LiveLatencyTraceOptions = {}): LiveLatencyTrace {
  const now = options.now ?? (() => Date.now());
  const tag = liveLatencyTag(options.tag ?? "live");
  const seen = new Map<LiveLatencyStage, number>();
  let previousStage: LiveLatencyStage | null = null;
  let previousAt: number | null = null;
  return {
    tag,
    mark(stage, config) {
      const at = now();
      const since: Partial<Record<LiveLatencyStage, number>> = {};
      for (const anchor of config?.since ?? []) {
        const anchorAt = seen.get(anchor);
        if (anchorAt !== undefined) since[anchor] = Math.max(0, at - anchorAt);
      }
      const mark: LiveLatencyMark = {
        tag, stage, at,
        stepMs: previousAt === null ? null : Math.max(0, at - previousAt),
        previous: previousStage,
        since,
        fields: cleanFields(config?.fields),
      };
      seen.set(stage, at);
      previousStage = stage;
      previousAt = at;
      try { options.emit?.(formatLiveLatencyLine(mark)); } catch { /* diagnostics never break the call */ }
      return mark;
    },
    elapsed(stage) {
      const seenAt = seen.get(stage);
      return seenAt === undefined ? undefined : Math.max(0, now() - seenAt);
    },
  };
}
