// Startup history for a China-hosted Live call. The vendor voice model starts every call with an
// empty conversation ("call amnesia"), so the route snapshots the visible chat once when the call
// is accepted and the MOSS session replays that frozen slice as plain user/assistant messages.
//
// Only ordinary chat text is eligible: no tool calls, activities, widgets, options/ask cards,
// secrets, sign-in or connector cards, digests or other system rows. The snapshot goes only to the
// provider the person chose for this call, and its text is never logged.
import type { WireMessage } from "../../shared/wire.ts";

/** The most recent ordinary messages kept from the active chat path. */
export const DOMESTIC_HISTORY_MESSAGES = 30;
/** Per-message bound. MOSS-Live rejects oversized history content (its error table names 2,000
 * Unicode characters; 1,500 stays inside both that and the 8,000-character field description). */
export const DOMESTIC_HISTORY_MESSAGE_CHARS = 1_500;
/** Total text budget across the whole startup snapshot. */
export const DOMESTIC_HISTORY_TOTAL_CHARS = 12_000;

export interface DomesticHistoryMessage {
  role: "user" | "assistant";
  text: string;
}

/** The fields the snapshot reads; the store's WireMessage rows satisfy this structurally. */
export type DomesticHistorySource = Pick<WireMessage, "role" | "kind" | "text">;

function clipHistoryText(raw: string): string {
  const clean = raw.trim();
  if (clean.length <= DOMESTIC_HISTORY_MESSAGE_CHARS) return clean;
  let clipped = clean.slice(0, DOMESTIC_HISTORY_MESSAGE_CHARS);
  // Never leave half of a surrogate pair at the cut.
  if (/[\uD800-\uDBFF]$/.test(clipped)) clipped = clipped.slice(0, -1);
  return clipped.trimEnd();
}

/**
 * Turns the active chat path into a bounded startup snapshot, oldest first.
 *
 * Only rows whose kind is exactly "text" and whose role is "user" or "bot" are eligible; a bot row
 * becomes an assistant message. Blank text is skipped. At most the newest 30 eligible messages are
 * taken, each clipped to 1,500 characters after trimming outer whitespace, and older messages are
 * dropped whole once the next one would push the total past 12,000 characters, so the result is
 * always a contiguous, chronological tail. The input is never modified.
 */
export function domesticHistoryFrom(messages: readonly DomesticHistorySource[]): DomesticHistoryMessage[] {
  const picked: DomesticHistoryMessage[] = [];
  let total = 0;
  for (let index = messages.length - 1; index >= 0 && picked.length < DOMESTIC_HISTORY_MESSAGES; index -= 1) {
    const message = messages[index]!;
    if (message.kind !== "text" || typeof message.text !== "string") continue;
    if (message.role !== "user" && message.role !== "bot") continue;
    const text = clipHistoryText(message.text);
    if (!text) continue;
    if (total + text.length > DOMESTIC_HISTORY_TOTAL_CHARS) break;
    total += text.length;
    picked.push({ role: message.role === "user" ? "user" : "assistant", text });
  }
  return picked.reverse();
}
