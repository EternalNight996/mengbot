/** One hard ceiling for text that may enter the composer draft. */
export const DRAFT_MAX_CHARS = 64 * 1024;

/** A single line longer than this is treated as a paste, not typed text. */
export const DRAFT_MAX_LINE_CHARS = 20_000;

/**
 * Whether `text` is too large for the composer.
 *
 * The length check answers the 11 MB case before any scanning; the line walk
 * only runs for text that is already under the character ceiling, so a single
 * 64 KB line still gets the 20,000-character guard without a second pass over
 * a huge string.
 */
export function draftTooLarge(text: string): boolean {
  if (text.length > DRAFT_MAX_CHARS) return true;
  let lineStart = 0;
  for (let index = 0; index <= text.length; index += 1) {
    if (index === text.length || text.charCodeAt(index) === 10) {
      if (index - lineStart > DRAFT_MAX_LINE_CHARS) return true;
      lineStart = index + 1;
    }
  }
  return false;
}
