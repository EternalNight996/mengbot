import { useEffect, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { ArrowUpRight, Check, ChevronDown, Clapperboard, Loader2, Plus, RefreshCw, Server, Sparkles } from "lucide-react";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { cn } from "@/lib/cn";
import type { MarketTemplateEntry, MarketTemplateList } from "../../shared/market-templates";
import { MCP_INSTALL_CATALOG } from "../../shared/mcp-market-installs";
import { mcpInstallManifest, type McpInstallManifest } from "../../shared/mcp-install";
import { installedVersion } from "@/lib/market-install";
import {
  filterMcpsByCategory,
  mcpCategoryCounts,
  normalizeMcpCategory,
  partitionMcpsByAvailability,
  sortMcpsNewestFirst,
  splitMcpShelf,
  type McpCategoryFilter,
  type McpCategoryId,
} from "@/lib/mcp-categories";

type McpShelfState =
  | { phase: "loading" }
  | { phase: "ready"; list: MarketTemplateList }
  | { phase: "unavailable" };

/** Locale keys for the unified category labels; the pure module owns the canonical Chinese taxonomy. */
const CATEGORY_KEYS: Record<McpCategoryId, LocaleKey> = {
  video: "marketHub.mcp.category.video",
  search: "marketHub.mcp.category.search",
  developer: "marketHub.mcp.category.developer",
  browser: "marketHub.mcp.category.browser",
  documents: "marketHub.mcp.category.documents",
  finance: "marketHub.mcp.category.finance",
  social: "marketHub.mcp.category.social",
  lifestyle: "marketHub.mcp.category.lifestyle",
  knowledge: "marketHub.mcp.category.knowledge",
  design: "marketHub.mcp.category.design",
  other: "marketHub.mcp.category.other",
};

const GRID = "grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3";
const PILL = "inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 text-[12px] font-medium transition-colors";

/** Search an MCP entry by its published fields and by the localized unified category name (so 搜索「视频创作」 works). */
export function mcpEntryMatchesQuery(entry: MarketTemplateEntry, query: string, matches: (entry: MarketTemplateEntry, query: string) => boolean): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return matches(entry, query) || t(CATEGORY_KEYS[normalizeMcpCategory(entry)]).toLowerCase().includes(needle);
}

/** Whether an entry is officially marked as not installable here; installed entries always keep their own card state. */
function isOfficiallyUnavailable(entry: MarketTemplateEntry, installed: boolean): boolean {
  if (installed) return false;
  return mcpInstallManifest(MCP_INSTALL_CATALOG, entry.id)?.status === "unavailable";
}

export interface McpMarketShelfProps {
  state: McpShelfState;
  /** The page's own search text and matcher, so MCP search behaves like every other shelf. */
  query: string;
  matches: (entry: MarketTemplateEntry, query: string) => boolean;
  busy: string | null;
  installed: (entry: MarketTemplateEntry) => boolean;
  onRetry: () => void;
  onAdd: (entry: MarketTemplateEntry) => void;
  onDetails: (entry: MarketTemplateEntry) => void;
  onOpenMcpSettings: () => void;
  onMcpManual: (entry: MarketTemplateEntry) => void;
}

/**
 * The MCP shelf of the plugins page: unified category pills with counts, video creation pinned first, then every
 * other entry newest first by its version date. Entries the official manifest marks unavailable move to a fold at
 * the end of their section, reason visible, so they never crowd the installable list.
 */
export function McpMarketShelf({ state, query, matches, busy, installed, onRetry, onAdd, onDetails, onOpenMcpSettings, onMcpManual }: McpMarketShelfProps) {
  const [category, setCategory] = useState<McpCategoryFilter>("all");
  const searching = query.trim() !== "";
  const effective: McpCategoryFilter = searching ? "all" : category;
  const header = <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
    <h3 className="text-[13px] font-medium text-ink-secondary">{t("marketHub.marketMcp")}</h3>
    <span data-hub-mcp-sort className="text-[11px] text-ink-tertiary">{t("marketHub.mcpShelf.sortNote")}</span>
  </div>;
  if (state.phase === "loading") return <section data-hub-mcp-shelf data-phase="loading">{header}<ShelfLoading /></section>;
  if (state.phase === "unavailable") return <section data-hub-mcp-shelf data-phase="unavailable">{header}<ShelfUnavailable onRetry={onRetry} /></section>;
  const items = state.list.items;
  const counts = mcpCategoryCounts(items);
  // Raw fields first (title, summary, category, author, tags), then the localized unified label so 搜索「视频创作」 works.
  const visible = searching ? items.filter((entry) => mcpEntryMatchesQuery(entry, query, matches)) : items;
  const sections: Array<{ key: string; id: string; title: string; icon: ReactNode; items: MarketTemplateEntry[]; hint?: string; sortNote?: boolean }> = [];
  if (searching) {
    sections.push({ key: "search", id: "search", title: t("marketHub.mcpShelf.results", { count: visible.length }), icon: <Sparkles size={14} className="text-ink-tertiary" aria-hidden="true" />, items: sortMcpsNewestFirst(visible) });
  } else if (effective === "all") {
    const { video, latest } = splitMcpShelf(items);
    sections.push({
      key: "video", id: "video", title: t("marketHub.mcpShelf.video"),
      icon: <Clapperboard size={14} className="text-accent-text" aria-hidden="true" />,
      items: video,
      ...(video.length === 0 ? { hint: t("marketHub.mcpShelf.videoHint") } : {}),
    });
    if (latest.length > 0) {
      sections.push({ key: "latest", id: "latest", title: t("marketHub.mcpShelf.latest"), icon: <Sparkles size={14} className="text-ink-tertiary" aria-hidden="true" />, items: latest, sortNote: false });
    }
  } else {
    const filtered = sortMcpsNewestFirst(filterMcpsByCategory(items, effective));
    sections.push({
      key: effective, id: effective, title: t(CATEGORY_KEYS[effective]),
      icon: effective === "video" ? <Clapperboard size={14} className="text-accent-text" aria-hidden="true" /> : <Server size={14} className="text-ink-tertiary" aria-hidden="true" />,
      items: filtered,
      ...(filtered.length === 0 ? { hint: effective === "video" ? t("marketHub.mcpShelf.videoHint") : t("marketHub.marketEmpty") } : {}),
    });
  }
  return <section data-hub-mcp-shelf data-phase="ready" data-mcp-active-category={effective}>
    {header}
    {!searching && <div role="group" aria-label={t("marketHub.mcpShelf.categoriesAria")} data-hub-mcp-categories className="mb-4 flex items-center gap-1.5 overflow-x-auto pb-1">
      <button type="button" data-hub-mcp-category="all" aria-pressed={effective === "all"} onClick={() => setCategory("all")}
        className={cn(PILL, effective === "all" ? "border-hairline bg-card text-ink shadow-sm" : "border-transparent bg-raised/60 text-ink-secondary hover:bg-raised hover:text-ink")}>
        {t("marketHub.mcpShelf.all")}<span data-mcp-category-count className="text-[11px] text-ink-tertiary tabular-nums">{counts.all}</span>
      </button>
      {counts.categories.filter((option) => option.count > 0 || option.id === "video").map((option) => (
        <button key={option.id} type="button" data-hub-mcp-category={option.id} aria-pressed={effective === option.id} onClick={() => setCategory(option.id)}
          className={cn(PILL, effective === option.id ? "border-hairline bg-card text-ink shadow-sm" : "border-transparent bg-raised/60 text-ink-secondary hover:bg-raised hover:text-ink")}>
          {t(CATEGORY_KEYS[option.id])}<span data-mcp-category-count className="text-[11px] text-ink-tertiary tabular-nums">{option.count}</span>
        </button>
      ))}
    </div>}
    <div className="flex flex-col gap-5">
      {sections.map((section) => {
        const split = partitionMcpsByAvailability(section.items, (entry) => isOfficiallyUnavailable(entry, installed(entry)));
        return <section key={section.key} data-hub-mcp-section={section.id} className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <h4 className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">{section.icon}{section.title}</h4>
            <span data-hub-mcp-section-count className="text-[11px] text-ink-tertiary tabular-nums">{section.items.length}</span>
          </div>
          {section.items.length === 0 && section.hint && <p data-hub-mcp-video-hint className="rounded-xl border border-dashed border-hairline/60 bg-raised/20 px-3 py-4 text-center text-[12px] text-ink-tertiary">{section.hint}</p>}
          {split.available.length > 0 && <div className={GRID}>
            {split.available.map((entry) => <McpShelfCard key={entry.id} entry={entry} busy={busy === `mcp:${entry.id}`} installed={installed(entry)} onAdd={onAdd} onDetails={onDetails} onOpenMcpSettings={onOpenMcpSettings} onMcpManual={onMcpManual} />)}
          </div>}
          {split.unavailable.length > 0 && <UnavailableFold entries={split.unavailable} busy={busy} installed={installed} onAdd={onAdd} onDetails={onDetails} onOpenMcpSettings={onOpenMcpSettings} onMcpManual={onMcpManual} nested={split.available.length > 0} />}
        </section>;
      })}
    </div>
  </section>;
}

function UnavailableFold({ entries, busy, installed, onAdd, onDetails, onOpenMcpSettings, onMcpManual, nested }: {
  entries: MarketTemplateEntry[];
  busy: string | null;
  installed: (entry: MarketTemplateEntry) => boolean;
  onAdd: (entry: MarketTemplateEntry) => void;
  onDetails: (entry: MarketTemplateEntry) => void;
  onOpenMcpSettings: () => void;
  onMcpManual: (entry: MarketTemplateEntry) => void;
  nested: boolean;
}) {
  return <details data-hub-mcp-unavailable-group className={cn("group rounded-xl border border-hairline/50 bg-raised/20", nested && "mt-2.5")}>
    <summary className="flex cursor-pointer flex-wrap items-center gap-x-2 gap-y-0.5 rounded-xl px-3 py-2 text-[12px] text-ink-secondary hover:text-ink">
      <ChevronDown size={14} aria-hidden="true" className="shrink-0 transition-transform group-open:rotate-180" />
      <span className="font-medium">{t("marketHub.mcpShelf.unavailable", { count: entries.length })}</span>
      <span className="text-[11px] text-ink-tertiary">{t("marketHub.mcpShelf.unavailableHint")}</span>
    </summary>
    <div className={cn(GRID, "px-2.5 pb-2.5")}>
      {entries.map((entry) => <McpShelfCard key={entry.id} entry={entry} busy={busy === `mcp:${entry.id}`} installed={installed(entry)} onAdd={onAdd} onDetails={onDetails} onOpenMcpSettings={onOpenMcpSettings} onMcpManual={onMcpManual} />)}
    </div>
  </details>;
}

/** One compact MCP row-card: official market icon, title, author + version date, short summary, unified category badge. */
function McpShelfCard({ entry, busy, installed, onAdd, onDetails, onOpenMcpSettings, onMcpManual }: {
  entry: MarketTemplateEntry;
  busy: boolean;
  installed: boolean;
  onAdd: (entry: MarketTemplateEntry) => void;
  onDetails: (entry: MarketTemplateEntry) => void;
  onOpenMcpSettings: () => void;
  onMcpManual: (entry: MarketTemplateEntry) => void;
}) {
  const [iconFailed, setIconFailed] = useState(false);
  useEffect(() => setIconFailed(false), [entry.id]);
  const category = normalizeMcpCategory(entry);
  // The market leaves a title blank now and then (today: @supabase-community/supabase-mcp); its id is the honest fallback.
  const title = entry.title || entry.id;
  const official = mcpInstallManifest(MCP_INSTALL_CATALOG, entry.id);
  const localVersion = installedVersion("mcp", entry.id) || "";
  const updatable = Boolean(localVersion && entry.version && localVersion !== entry.version);
  const note = mcpNote(official);
  const blocked = official?.status === "unavailable";
  const iconUrl = `/api/market/icon?kind=mcp&id=${encodeURIComponent(entry.id)}`;
  const stop = (event: ReactMouseEvent) => event.stopPropagation();
  let action: ReactNode;
  if (installed) {
    action = <>
      <span data-hub-installed className="flex h-7 shrink-0 items-center gap-1 rounded-full bg-raised px-2.5 text-[11px] font-medium text-ink-secondary"><Check size={12} aria-hidden="true" />{t("marketHub.installed")}</span>
      <button type="button" data-hub-mcp-open-settings onClick={() => onOpenMcpSettings()}
        className="flex h-7 shrink-0 items-center rounded-full border border-hairline/60 px-2.5 text-[11px] font-medium text-ink hover:bg-raised">{t("marketHub.mcpOpenSettings")}</button>
    </>;
  } else if (blocked) {
    action = <button type="button" data-hub-mcp-unavailable disabled title={official?.status === "unavailable" ? official.reason : undefined}
      className="flex h-7 shrink-0 cursor-not-allowed items-center rounded-full bg-raised px-2.5 text-[11px] font-medium text-ink-secondary opacity-70">{t("marketHub.mcpUnavailable")}</button>;
  } else if (!official) {
    action = <>
      <button type="button" data-hub-mcp-no-manifest disabled
        className="flex h-7 shrink-0 cursor-not-allowed items-center rounded-full bg-raised px-2.5 text-[11px] font-medium text-ink-secondary opacity-70">{t("marketHub.mcpNoOfficialManifest")}</button>
      <button type="button" data-hub-mcp-manual onClick={() => onMcpManual(entry)}
        className="flex h-7 shrink-0 items-center rounded-full border border-hairline/60 px-2.5 text-[11px] font-medium text-ink hover:bg-raised">{t("marketHub.mcpManual")}</button>
    </>;
  } else {
    action = <button type="button" data-hub-install disabled={busy} onClick={() => onAdd(entry)}
      className="flex h-7 shrink-0 items-center gap-1 rounded-full bg-accent px-2.5 text-[11px] font-medium text-white hover:brightness-110 disabled:opacity-60">
      {busy ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <Plus size={12} aria-hidden="true" />}
      {busy ? t("marketHub.mcpInstalling") : t("marketHub.mcpInstall")}
    </button>;
  }
  return <article data-market-template={`mcp:${entry.id}`} data-mcp-category={category} data-mcp-version-date={entry.version || undefined} onClick={() => onDetails(entry)}
    className="flex min-w-0 cursor-pointer flex-col gap-1.5 rounded-xl border border-hairline/50 bg-card p-3 text-left transition-colors hover:border-hairline hover:bg-raised/30">
    <div className="flex items-start gap-2.5">
      <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-raised">
        {iconFailed ? <Server size={17} className="text-ink-secondary" aria-hidden="true" />
          : <img src={iconUrl} alt="" loading="lazy" className="size-6 object-contain" onError={() => setIconFailed(true)} />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-1.5">
          <h5 className="min-w-0 flex-1 break-words text-[13px] font-medium leading-5 text-ink line-clamp-2">{title}</h5>
          <button type="button" aria-label={t("marketHub.openItem")} onClick={(event) => { event.stopPropagation(); onDetails(entry); }}
            className="flex size-6 shrink-0 items-center justify-center rounded-full text-ink-tertiary hover:bg-raised hover:text-ink">
            <ArrowUpRight size={13} aria-hidden="true" />
          </button>
        </div>
        <p className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] leading-4 text-ink-tertiary">
          {entry.author && <span data-mcp-author className="max-w-full truncate">{entry.author}</span>}
          {entry.version && <span data-market-version={entry.version} title={updatable ? `${t("sidebar.update.check")} · ${entry.version}` : entry.version}
            className={cn("shrink-0 rounded bg-raised/80 px-1 py-px text-[10px] font-medium tabular-nums", updatable && "bg-amber-500/15 text-amber-600")}>{entry.version}</span>}
          {updatable && <span className="shrink-0 text-[10px] font-medium text-amber-600">{t("sidebar.update.check")}</span>}
        </p>
      </div>
    </div>
    {entry.summary && <p className="line-clamp-2 break-words text-[12px] leading-[1.5] text-ink-secondary">{entry.summary}</p>}
    {note && <p data-mcp-note title={note} className={cn("break-words text-[11px] leading-4 text-ink-tertiary", blocked ? "line-clamp-2" : "line-clamp-1")}>{note}</p>}
    <div className="mt-auto flex flex-wrap items-center justify-between gap-1.5 pt-1.5">
      <span data-mcp-category-badge={category} className="shrink-0 rounded-full bg-raised px-2 py-0.5 text-[11px] font-medium text-ink-secondary">{t(CATEGORY_KEYS[category])}</span>
      <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5" onClick={stop}>{action}</div>
    </div>
  </article>;
}

function mcpNote(official: McpInstallManifest | undefined): string {
  if (!official) return t("marketHub.mcpNoOfficialManifest");
  if (official.status === "unavailable") return official.reason;
  if (official.inputs.length) return t("marketHub.mcpNeedsInputNote", { fields: official.inputs.map((field) => field.label || field.key).join(", ") });
  if (official.runtime.kind !== "remote") return t("marketHub.mcpRequiresRuntime", { runtime: official.runtime.label });
  return t("marketHub.mcpReadyNote");
}

function ShelfLoading() {
  return <div role="status" data-hub-loading className="flex items-center justify-center gap-2 py-16 text-[13px] text-ink-secondary">
    <Loader2 size={16} className="animate-spin" aria-hidden="true" />{t("marketHub.loading")}
  </div>;
}

function ShelfUnavailable({ onRetry }: { onRetry: () => void }) {
  return <div role="status" data-hub-unavailable className="flex flex-wrap items-center gap-3 rounded-xl bg-raised/70 px-4 py-3 text-[13px] text-ink-secondary">
    {t("marketHub.unavailable")}
    <button type="button" data-hub-retry onClick={onRetry} className="flex items-center gap-1 font-medium text-accent-text hover:underline">
      <RefreshCw size={13} aria-hidden="true" />{t("marketHub.retry")}
    </button>
  </div>;
}
