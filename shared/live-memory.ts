// How much past a domestic Live call carries into its fresh vendor session, and whether the call is written back.
// One source of truth for defaults and bounds: the zod schema, the server resolver, tests and the settings UI all use these.
import type { LiveCallMemory } from "./live-call-wire.ts";

/** Complete user/assistant exchanges kept before a call starts. 15 matches the old 30-message snapshot. */
export const LIVE_CALL_HISTORY_TURNS_DEFAULT = 15;
/** Seeduplex accepts at most 20 turns (40 items) of initial history in one injection; both tracks share the bound. */
export const LIVE_CALL_HISTORY_TURNS_MAX = 20;
/** Total characters (UTF-16 code units) across the history taken into a call. 12,000 matches the old snapshot. */
export const LIVE_CALL_HISTORY_CHARS_DEFAULT = 12_000;
export const LIVE_CALL_HISTORY_CHARS_MAX = 30_000;

/** Effective per-call memory settings after defaults and bounds are applied. */
export interface ResolvedLiveCallMemory {
  /** 0..20, default 15. 0 = no history. */
  historyTurns: number;
  /** 0..30000, default 12000. 0 = no history. */
  historyChars: number;
  /** Default true. */
  includeLongTerm: boolean;
  /** Default true. */
  rememberCall: boolean;
}

/** Applies defaults to omitted fields and clamps out-of-range numbers, so a hand-edited config can never ask for more than
 * the wire allows (Seeduplex: 20 turns / 40 paired items). Never mutates its input and never throws. */
export function resolveLiveCallMemory(memory?: LiveCallMemory | null): ResolvedLiveCallMemory {
  const turns = memory?.historyTurns;
  const chars = memory?.historyChars;
  return {
    historyTurns: typeof turns === "number" && Number.isFinite(turns)
      ? Math.min(LIVE_CALL_HISTORY_TURNS_MAX, Math.max(0, Math.trunc(turns)))
      : LIVE_CALL_HISTORY_TURNS_DEFAULT,
    historyChars: typeof chars === "number" && Number.isFinite(chars)
      ? Math.min(LIVE_CALL_HISTORY_CHARS_MAX, Math.max(0, Math.trunc(chars)))
      : LIVE_CALL_HISTORY_CHARS_DEFAULT,
    includeLongTerm: memory?.includeLongTerm !== false,
    rememberCall: memory?.rememberCall !== false,
  };
}
