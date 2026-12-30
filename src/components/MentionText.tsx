import { Fragment, type CSSProperties, type ReactElement } from "react";
import { composerTokenRanges, keywordTokenRanges, type ComposerTokenKind } from "@/lib/composer-commands";
import { mentionClassName, mentionRanges, type MentionPeer, type MentionPerson } from "@/lib/mentions";
import { KeywordTokenPill } from "./KeywordText";

interface RenderSpan {
  start: number;
  end: number;
  className: string;
  style?: CSSProperties;
  token?: ComposerTokenKind;
  /** Sent text (keywords mode): render a decorative pill instead of the raw token characters. */
  pillName?: string;
}

/** The textarea's visual mirror (text-exact spans) or, in keywords mode, sent text with @mentions and pill tokens. */
export function MentionText({ text, peers, everyone = false, person, plugins = [], skills = [], keywords = false }: {
  text: string; peers: readonly MentionPeer[]; everyone?: boolean; person?: MentionPerson;
  plugins?: readonly { name: string }[]; skills?: readonly { name: string }[];
  /** Sent text has no availability list to check against: colour every recognised #plugin / /skill token. */
  keywords?: boolean;
}) {
  const mentions: RenderSpan[] = mentionRanges(text, peers, everyone, person).map((range) => ({
    start: range.start,
    end: range.end,
    className: mentionClassName(range),
    ...(range.color ? { style: { "--mention-color": range.color } as CSSProperties } : {}),
  }));
  const tokens: RenderSpan[] = (keywords ? keywordTokenRanges(text) : composerTokenRanges(text, plugins, skills)).map((range) => ({
    start: range.start,
    end: range.end,
    className: `composer-token composer-token-${range.kind}`,
    token: range.kind,
    ...(keywords ? { pillName: text.slice(range.start + 1, range.end) } : {}),
  }));
  const spans = [...mentions, ...tokens].sort((a, b) => a.start - b.start || b.end - a.end);
  let end = 0;
  const parts: ReactElement[] = [];
  for (const span of spans) {
    if (span.start < end) continue;
    const prefix = text.slice(end, span.start);
    end = span.end;
    parts.push(
      <Fragment key={span.start}>
        {prefix}
        {span.pillName !== undefined && span.token
          ? <KeywordTokenPill kind={span.token} name={span.pillName} />
          : <span className={span.className} style={span.style} {...(span.token ? { "data-composer-token": span.token } : {})}>{text.slice(span.start, span.end)}</span>}
      </Fragment>,
    );
  }
  return <>{parts}{text.slice(end)}</>;
}
