import { Fragment } from "react";
import { Plug, Sparkles } from "lucide-react";

import { keywordTokenRanges, type ComposerTokenKind } from "@/lib/composer-commands";
import { t } from "@/lib/i18n";
import { pluginDisplayName } from "@/lib/plugin-labels";

/**
 * One recognised `#plugin` / `/skill` token in already-sent text: the same amber/violet pill language as the
 * composer reference chips. Known plugins show their friendly name (jianying -> 剪映); the canonical `#jianying`
 * stays in the title/aria label and in the stored message text the bot receives.
 */
export function KeywordTokenPill({ kind, name }: { kind: ComposerTokenKind; name: string }) {
  const plugin = kind === "plugin";
  const friendly = plugin ? pluginDisplayName(name) : undefined;
  const label = plugin ? friendly ?? `#${name}` : name;
  const title = plugin
    ? friendly ? t("composer.token.pluginTitle", { label: friendly, name }) : t("composer.token.pluginIdTitle", { name })
    : t("composer.token.skillTitle", { name });
  const Icon = plugin ? Plug : Sparkles;
  return (
    <span className={`keyword-pill keyword-pill-${kind}`} data-keyword-pill={kind} data-keyword-name={name} title={title} aria-label={title}>
      <Icon size={11} strokeWidth={2.25} aria-hidden="true" className="shrink-0" />
      <span>{label}</span>
    </span>
  );
}

/** Plain text with completed `#plugin` (amber pill) and `/skill` (violet pill) keyword tokens, for queued rows and sent bubbles. */
export function KeywordText({ text }: { text: string }) {
  const ranges = keywordTokenRanges(text);
  if (!ranges.length) return <>{text}</>;
  const parts = [];
  let end = 0;
  for (const range of ranges) {
    if (range.start < end) continue;
    parts.push(
      <Fragment key={range.start}>
        {text.slice(end, range.start)}
        <KeywordTokenPill kind={range.kind} name={text.slice(range.start + 1, range.end)} />
      </Fragment>,
    );
    end = range.end;
  }
  return <>{parts}{text.slice(end)}</>;
}
