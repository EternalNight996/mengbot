// Recent conversation for the floating bar, folded from real transcript updates only. Pure: the call media state owns one
// instance per call and clears it on hang-up; nothing here invents speech, logs text or persists it.

export const MAX_LIVE_DIALOG_TURNS = 8;
export const MAX_LIVE_DIALOG_TEXT = 600;
export const LIVE_DIALOG_HISTORY_LIMIT = 6;
export const LIVE_DIALOG_LINE_LIMIT = 200;

export interface LiveDialogLine {
  text: string;
  final: boolean;
}

export interface LiveDialogTurn {
  id: number;
  user: LiveDialogLine;
  assistant: LiveDialogLine;
}

export interface LiveDialogState {
  /** Oldest first, newest last; at most MAX_LIVE_DIALOG_TURNS. */
  readonly turns: readonly LiveDialogTurn[];
}

export const EMPTY_LIVE_DIALOG: LiveDialogState = Object.freeze({ turns: Object.freeze([]) });

/**
 * One transcript update as the call page receives it.
 * - `delta: true` means `text` is a new fragment to append (WebRTC / openai-ws assistant deltas).
 * - otherwise `text` is the provider's running full text and replaces the line (Seeduplex, MOSS).
 * - `final === false` or `kind === "updated"` marks a partial; a user update without `final` is a completed utterance.
 */
export interface LiveTranscriptUpdate {
  role: "user" | "assistant";
  text: string;
  final?: boolean;
  delta?: boolean;
  kind?: string;
}

const cap = (text: string): string => (text.length > MAX_LIVE_DIALOG_TEXT ? text.slice(-MAX_LIVE_DIALOG_TEXT) : text);
const hasText = (line: LiveDialogLine): boolean => line.text.replace(/\s+/g, " ").trim().length > 0;
const nextId = (turns: readonly LiveDialogTurn[]): number => (turns[turns.length - 1]?.id ?? 0) + 1;
const frozenTurn = (id: number, user: LiveDialogLine, assistant: LiveDialogLine): LiveDialogTurn => ({ id, user, assistant });

/** Folds one real transcript event into the latest turns. Never mutates its input. */
export function applyLiveTranscript(state: LiveDialogState | null | undefined, event: LiveTranscriptUpdate, _now = 0): LiveDialogState {
  const current = state && Array.isArray(state.turns) ? state.turns : EMPTY_LIVE_DIALOG.turns;
  const raw = typeof event?.text === "string" ? event.text : "";
  if (!raw.trim() && raw !== "") return { turns: current };
  const kind = typeof event.kind === "string" ? event.kind : undefined;
  const delta = event.delta === true;
  const turns = current.slice();
  const last = turns[turns.length - 1];
  if (event.role === "assistant") {
    if (!raw.trim()) {
      // A provider resetting its assistant caption: drop the unfinished streaming line, keep the finished ones.
      if (last && !last.assistant.final && last.assistant.text) {
        turns[turns.length - 1] = frozenTurn(last.id, last.user, { text: "", final: false });
        return { turns };
      }
      return { turns: current };
    }
    const final = kind === "output.done";
    if (!last) return { turns: [frozenTurn(nextId(turns), { text: "", final: false }, { text: cap(raw), final })] };
    if (last.assistant.final && hasText(last.assistant)) {
      // The previous reply had finished; a fresh assistant utterance without a new user turn is its own turn.
      const added = [...turns, frozenTurn(nextId(turns), { text: "", final: false }, { text: cap(raw), final })];
      return { turns: added.slice(-MAX_LIVE_DIALOG_TURNS) };
    }
    const text = delta ? cap(last.assistant.text + raw) : cap(raw);
    turns[turns.length - 1] = frozenTurn(last.id, last.user, { text, final });
    return { turns };
  }

  // User speech.
  if (!raw.trim()) return { turns: current };
  const isRevised = kind === "revised";
  if (isRevised) {
    if (last && hasText(last.user)) {
      turns[turns.length - 1] = frozenTurn(last.id, { text: cap(raw), final: true }, last.assistant);
      return { turns };
    }
  }
  const final = event.final === true || (event.final === undefined && kind !== "updated");
  if (!last) return { turns: [frozenTurn(nextId(turns), { text: cap(raw), final }, { text: "", final: false })] };
  const userOpen = hasText(last.user) && !last.user.final;
  if (!userOpen || hasText(last.assistant)) {
    // A completed user line or a bot reply already in this turn: only an identical duplicate final is ignored.
    if (last.user.final && last.user.text === cap(raw) && !hasText(last.assistant)) return { turns: current };
    const added = [...turns, frozenTurn(nextId(turns), { text: cap(raw), final }, { text: "", final: false })];
    return { turns: added.slice(-MAX_LIVE_DIALOG_TURNS) };
  }
  const text = delta ? cap(last.user.text + raw) : cap(raw);
  turns[turns.length - 1] = frozenTurn(last.id, { text, final }, last.assistant);
  return { turns };
}

/** Barge-in / Esc: what had already been transcribed stays readable, and both current lines stop being open. */
export function interruptLiveDialog(state: LiveDialogState | null | undefined): LiveDialogState {
  const turns = state && Array.isArray(state.turns) ? state.turns : EMPTY_LIVE_DIALOG.turns;
  const last = turns[turns.length - 1];
  if (!last || (!hasText(last.user) && !hasText(last.assistant))) return { turns };
  const user = hasText(last.user) ? { ...last.user, final: true } : last.user;
  const assistant = hasText(last.assistant) ? { ...last.assistant, final: true } : last.assistant;
  const copy = turns.slice();
  copy[copy.length - 1] = frozenTurn(last.id, user, assistant);
  return { turns: copy };
}

/** Whitespace-normalized text, trimmed from the start with an ellipsis when longer than limit (newest words win). */
export function dialogText(text: string, limit = LIVE_DIALOG_LINE_LIMIT): string {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  if (clean.length <= limit) return clean;
  return `…${clean.slice(-(limit - 1)).trimStart()}`;
}

/** The newest non-empty line each side has spoken, independently, so a new question does not blank the last answer. */
export function latestLiveDialogLines(state: LiveDialogState | null | undefined): { user: LiveDialogLine | null; assistant: LiveDialogLine | null } {
  const turns = state && Array.isArray(state.turns) ? state.turns : EMPTY_LIVE_DIALOG.turns;
  let user: LiveDialogLine | null = null;
  let assistant: LiveDialogLine | null = null;
  for (let index = turns.length - 1; index >= 0 && (!user || !assistant); index -= 1) {
    const turn = turns[index]!;
    if (!user && hasText(turn.user)) user = { ...turn.user };
    if (!assistant && hasText(turn.assistant)) assistant = { ...turn.assistant };
  }
  return { user, assistant };
}

export interface LiveDialogHistoryEntry extends LiveDialogLine {
  role: "user" | "assistant";
}

/** The newest entries across both sides, oldest first, at most `limit` (six by default). */
export function liveDialogHistory(state: LiveDialogState | null | undefined, limit = LIVE_DIALOG_HISTORY_LIMIT): LiveDialogHistoryEntry[] {
  const turns = state && Array.isArray(state.turns) ? state.turns : EMPTY_LIVE_DIALOG.turns;
  const entries: LiveDialogHistoryEntry[] = [];
  for (const turn of turns) {
    if (hasText(turn.user)) entries.push({ role: "user", ...turn.user });
    if (hasText(turn.assistant)) entries.push({ role: "assistant", ...turn.assistant });
  }
  return entries.slice(-Math.max(0, limit));
}
