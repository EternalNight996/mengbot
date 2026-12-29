import { Fragment } from "react";

import { keywordTokenRanges } from "@/lib/composer-commands";

/** Plain text with completed `#plugin` (amber) and `/skill` (violet) keyword tokens coloured, for queued rows and sent bubbles. */
export function KeywordText({ text }: { text: string }) {
  const ranges = keywordTokenRanges(text);
  if (!ranges.length) return <>{text}</>;
  const parts = [];
  let end = 0;
  for (const range of ranges) {
    if (range.start < end) continue;
    parts.push(<Fragment key={range.start}>{text.slice(end, range.start)}<span className={`composer-token composer-token-${range.kind}`} data-composer-token={range.kind}>{text.slice(range.start, range.end)}</span></Fragment>);
    end = range.end;
  }
  return <>{parts}{text.slice(end)}</>;
}
