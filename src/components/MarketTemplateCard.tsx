import { useEffect, useState, type ReactNode } from "react";
import { ArrowUpRight, ChevronDown } from "lucide-react";
import { openExternalLink } from "@/lib/app-links";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import type { MarketTemplateEntry, MarketTemplateMember } from "../../shared/market-templates";

/** One market item's card, the same in the Templates gallery and the app market: its community icon, its name, what it
 * is, where it comes from, its tags, and the actions a person takes here. Clicking the card expands the full summary. */
export function MarketTemplateCard({ library, entry, glyph, iconUrls, members, marketVersion = "", installedVersion = "", action, note, expanded = false, onToggle, onOpen, onDetails }: {
  library: string;
  entry: MarketTemplateEntry;
  glyph: ReactNode;
  /** The people inside a team or workflow pack: two or more draw stacked avatars, so a pack never reads as one employee. */
  members?: readonly MarketTemplateMember[];
  /** The build the market publishes, and the build installed here: different builds read as "有更新". */
  marketVersion?: string;
  installedVersion?: string;
  /** The community's own icon for this item, tried in order; the glyph stands in when none of them loads. */
  iconUrls?: readonly string[];
  /** What the card offers in place of a plain "View": the app market adds "Add to MengBot" before it. */
  action?: ReactNode;
  /** One extra line under the summary, such as the connector an app installs through. */
  note?: ReactNode;
  expanded?: boolean;
  /** The card expands in place: the full summary, its tags and who published it. */
  onToggle?: () => void;
  /** Where this card's trailing button goes; without it the market page opens in the browser. */
  onOpen?: () => void;
  /** Opens the item's own document in a dialog. When given, tapping the card opens this instead of expanding it. */
  onDetails?: () => void;
}) {
  const [iconIndex, setIconIndex] = useState(0);
  const first = iconUrls?.[0] ?? "";
  useEffect(() => setIconIndex(0), [first]);
  const stacked = members && members.length > 1
    ? <span className="flex size-10 shrink-0 items-center justify-center" aria-label={entry.title}>
        <span className="flex items-center">
          {members.slice(0, 3).map((member, index) => <span key={`${member.name}:${index}`} title={member.name}
            className="flex size-7 items-center justify-center overflow-hidden rounded-full border-2 border-card bg-raised text-[11px] leading-none"
            style={{ marginLeft: index === 0 ? 0 : -9, zIndex: 3 - index, background: member.color || undefined }}>
            {member.avatar
              ? <img src={member.avatar} alt="" loading="lazy" className="size-full object-cover" />
              : <span>{member.emoji || member.name.slice(0, 1)}</span>}
          </span>)}
        </span>
      </span>
    : null;
  const icon = stacked ?? (iconUrls && iconIndex < iconUrls.length
    ? <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-raised">
        <img key={iconUrls[iconIndex]} src={iconUrls[iconIndex]} alt="" loading="lazy" className="size-7 object-contain"
          onError={() => setIconIndex((index) => index + 1)} />
      </span>
    : glyph);
  const source = entry.author ? t("templates.market.source", { author: entry.author }) : "";
  const version = marketVersion || entry.version || "";
  // Installed and the market moved on: the card says so before the person clicks anything.
  const updatable = Boolean(installedVersion && version && installedVersion !== version);
  return <article
    data-market-template={`${library}:${entry.id}`}
    data-expanded={expanded ? "true" : undefined}
    aria-expanded={onToggle ? expanded : undefined}
    onClick={onDetails ?? onToggle}
    className={cn(
      "flex min-w-0 flex-col rounded-2xl border border-hairline/40 bg-card p-4 transition-[transform,box-shadow,border-color,background-color] duration-150 ease-out",
      "hover:-translate-y-0.5 hover:border-hairline/70 hover:bg-raised/20 hover:shadow-lg hover:shadow-black/10",
      "active:translate-y-0 active:scale-[0.992] active:shadow-sm",
      (onDetails || onToggle) && "cursor-pointer",
      expanded && "border-hairline/80 bg-raised/25 shadow-sm",
    )}
  >
    <div className="flex items-start gap-3">
      {icon}
      <div className="min-w-0 flex-1">
        <h4 className={cn("break-words text-[14px] font-medium leading-5 text-ink [display:-webkit-box] [-webkit-box-orient:vertical] overflow-hidden", expanded ? "[-webkit-line-clamp:unset]" : "[-webkit-line-clamp:2]")}>{entry.title}</h4>
        <p className="flex min-w-0 items-center gap-1.5 text-[12px] text-ink-secondary">
          {entry.category && <span className="truncate">{entry.category}</span>}
          {version && (
            <span data-market-version={version}
              className={cn("shrink-0 rounded px-1 py-px text-[10px] font-medium tabular-nums",
                updatable ? "bg-amber-500/15 text-amber-600" : "bg-raised/70 text-ink-tertiary")}
              title={updatable ? t("sidebar.update.check") + " · " + version : version}>
              v{version}
            </span>
          )}
          {updatable && <span className="shrink-0 text-[10px] font-medium text-amber-600">{t("sidebar.update.check")}</span>}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1" onClick={(event) => event.stopPropagation()}>
        {onToggle && <button type="button" aria-label={t("marketHub.openItem")} onClick={() => onToggle()} className={cn("flex size-8 items-center justify-center rounded-full text-ink-tertiary transition-transform", expanded && "rotate-180")}>
          <ChevronDown size={14} aria-hidden="true" />
        </button>}
        <button type="button" onClick={() => { if (onDetails) onDetails(); else if (onOpen) onOpen(); else void openExternalLink(entry.detailUrl); }} aria-label={onOpen || onDetails ? t("marketHub.openItem") : t("templates.market.viewAria", { name: entry.title })}
          className="flex size-8 items-center justify-center rounded-full bg-raised text-ink hover:bg-raised-hover focus-visible:outline-2 focus-visible:outline-accent">
          <ArrowUpRight size={14} aria-hidden="true" />
        </button>
      </div>
    </div>
    {entry.summary && <p className={cn("mt-3 break-words text-[13px] leading-[1.45] text-ink-secondary [display:-webkit-box] [-webkit-box-orient:vertical] overflow-hidden", expanded ? "animate-pop-in [-webkit-line-clamp:unset]" : "[-webkit-line-clamp:2]")}>{entry.summary}</p>}
    {note && <p className="mt-1 text-[12px] text-ink-tertiary">{note}</p>}
    {(entry.tags.length > 0 || source) && <p className={cn("break-words pt-2 text-[12px] text-ink-tertiary", !expanded && "line-clamp-1")}>
      {entry.tags.join(" · ")}{entry.tags.length > 0 && source ? " · " : ""}{source}
    </p>}
    {expanded && entry.author && <p className="mt-1 text-[12px] text-ink-tertiary">{t("marketHub.publisher", { author: entry.author })}</p>}
    {action && (
      // 右下角：动作跟内容分开，不会和标题抢第一眼，也不会在中上部把长标题挤成两行。
      <div className="mt-3 flex items-center justify-end gap-2" onClick={(event) => event.stopPropagation()}>{action}</div>
    )}
  </article>;
}
