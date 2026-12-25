// The workbench shelf on the app market's default page.
//
// It shows only what the host actually answers, from two authoritative reads:
// - `/api/workbenches` (through the shared catalog store): workbenches that are active and
//   confirmed on this host right now, e.g. the bundled short-video studio or an active signed
//   market release. These open directly through the same workbench navigation the gallery uses.
// - `/api/workbenches/market`: official releases the market lists but this host has not activated.
//   They are not opened here; their card routes to the existing Workbenches tab, where the real
//   install / update / rollback controls live.
//
// Loading, unavailable and failed answers stay distinct from an empty shelf: no placeholder card,
// and a retained entry from a failed or in-flight catalog refresh is marked outdated and cannot be
// opened until the host confirms the current version again.
import { ArrowUpRight, LayoutGrid, Loader2, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { t } from "@/lib/i18n";
import { selectMarketHubTab } from "@/lib/market-hub";
import { useWorkbenchMarket } from "@/lib/use-workbench-market";
import { loadWorkbenchCatalog, useWorkbenchCatalog, type WorkbenchCatalogEntry } from "@/lib/workbench-catalog";
import { workbenchForDisplay } from "@/lib/workbench-host";
import type { WorkbenchMarketItem } from "@/lib/workbench-market";
import { workspaceIconForManifest } from "@/lib/workspace-entries";
import { WorkspaceIcon } from "./WorkspaceIcon";

const CARD_CLASS = "flex min-w-0 flex-col rounded-2xl border border-hairline/40 bg-card p-4 transition-colors hover:border-hairline/70 hover:bg-raised/20";
const TILE_CLASS = "flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent/12 text-accent";
const TITLE_CLASS = "break-words text-[14px] font-medium leading-5 text-ink";
const SUMMARY_CLASS = "mt-3 break-words whitespace-pre-line text-[13px] leading-[1.45] text-ink-secondary [display:-webkit-box] [-webkit-box-orient:vertical] overflow-hidden [-webkit-line-clamp:2]";

/** One workbench the host confirms as active: its real manifest copy, then the existing workbench Open action. */
function ActiveWorkbenchCard({ entry, stale, onOpen }: { entry: WorkbenchCatalogEntry; stale: boolean; onOpen: (id: string) => void }) {
  // Bundled built-ins get their translated copy as a display overlay; market manifests stay untouched plain data.
  const workbench = workbenchForDisplay(entry.manifest, entry.origin);
  return <article data-hub-workbench-card={workbench.id} data-hub-workbench-origin={entry.origin} data-hub-workbench-stale={stale ? "true" : "false"} className={CARD_CLASS}>
    <div className="flex items-start gap-3">
      <span className={TILE_CLASS}><WorkspaceIcon name={workspaceIconForManifest(workbench.icon)} size={19} /></span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className={TITLE_CLASS}>{workbench.name}</h4>
          <span data-hub-workbench-badge={entry.origin} className="rounded-full bg-accent/12 px-2 py-0.5 text-[11px] font-medium text-accent">
            {t(entry.origin === "market" ? "workbench.gallery.fromMarket" : "workbench.gallery.builtIn")}
          </span>
          {stale && <span data-hub-workbench-badge="stale" className="rounded-full bg-warning/15 px-2 py-0.5 text-[11px] font-medium text-warning">
            {t("workbench.gallery.stale")}
          </span>}
        </div>
        <p className="mt-0.5 text-[12px] text-ink-tertiary">
          <span data-hub-workbench-version={workbench.version} className="rounded bg-raised/70 px-1 py-px text-[10px] font-medium tabular-nums">{t("workbench.gallery.version", { version: workbench.version })}</span>
        </p>
      </div>
    </div>
    {workbench.tagline && <p className={SUMMARY_CLASS}>{workbench.tagline}</p>}
    <div className="mt-3 flex items-center justify-end">
      <button type="button" data-hub-workbench-open={workbench.id} disabled={stale} onClick={() => onOpen(workbench.id)}
        className="flex h-8 shrink-0 items-center gap-1 rounded-full bg-accent px-3 text-[12px] font-medium text-white hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-55">
        {t("workbench.gallery.open")}
      </button>
    </div>
  </article>;
}

/** One official workbench the market lists but this host has not confirmed as active: routes to the real shelf. */
function MarketWorkbenchCard({ item }: { item: WorkbenchMarketItem }) {
  return <article data-hub-workbench-market-card={item.id} className={CARD_CLASS}>
    <div className="flex items-start gap-3">
      <span className={TILE_CLASS}><LayoutGrid size={19} aria-hidden="true" /></span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className={TITLE_CLASS}>{item.title}</h4>
          <span data-hub-workbench-badge="official" className="rounded-full bg-accent/12 px-2 py-0.5 text-[11px] font-medium text-accent">
            {t("marketHub.workbenchOfficial")}
          </span>
        </div>
        <p className="mt-0.5 text-[12px] text-ink-tertiary">{t("workbench.market.latest", { version: item.latestVersion })}</p>
      </div>
    </div>
    {item.summary && <p className={SUMMARY_CLASS}>{item.summary}</p>}
    <div className="mt-3 flex items-center justify-end">
      <button type="button" data-hub-workbench-market-open={item.id} onClick={() => selectMarketHubTab("workbenches")}
        className="flex h-8 shrink-0 items-center gap-1 rounded-full bg-raised px-3 text-[12px] font-medium text-ink hover:bg-raised-hover">
        {t("workspace.hub.addMoreAction")}
      </button>
    </div>
  </article>;
}

function ShelfNotice({ tone, children }: { tone: "danger" | "warning"; children: ReactNode }) {
  return <div role="alert" className={tone === "danger"
    ? "flex flex-wrap items-center gap-3 rounded-xl bg-danger/10 px-4 py-3 text-[13px] leading-relaxed text-danger"
    : "flex flex-wrap items-center gap-3 rounded-xl bg-warning/10 px-4 py-3 text-[13px] leading-relaxed text-warning"}>
    {children}
  </div>;
}

function RetryButton({ label, onClick, scope }: { label: string; onClick: () => void; scope: "catalog" | "market" }) {
  return <button type="button" data-hub-workbenches-retry={scope} onClick={onClick} className="flex shrink-0 items-center gap-1 rounded-lg border border-current/30 px-2.5 py-1 text-[12px] font-medium">
    <RefreshCw size={12} aria-hidden="true" />{label}
  </button>;
}

/** The default page's workbench section: real host catalog entries first, then market-only official releases. */
export function MarketWorkbenchShelf({ onOpenWorkbench }: { onOpenWorkbench: (id: string) => void }) {
  const catalog = useWorkbenchCatalog();
  const { market, reload: reloadMarket } = useWorkbenchMarket();

  const catalogReady = catalog.status === "ready";
  // Entries retained across an in-flight refresh or a failed refresh are the last answer, not a confirmation
  // of the active version: they stay visible as Outdated cards, which cannot be opened (same as the gallery).
  const catalogStale = catalog.status === "error" || (catalogReady && catalog.refreshing);
  const catalogEntries = catalog.entries;
  const catalogLoading = catalog.status === "idle" || catalog.status === "loading";
  const activeIds = new Set(catalogEntries.map((entry) => entry.manifest.id));
  const marketItems = market.status === "ready" ? market.items : [];
  // A workbench the host already confirms as active is shown once, as the openable catalog card.
  const marketOnly = marketItems.filter((item) => !activeIds.has(item.id));
  const hasCards = catalogEntries.length > 0 || marketOnly.length > 0;
  // The host answered that the catalog is empty and the market lists nothing: the one honest empty state.
  const empty = catalogReady && catalogEntries.length === 0 && market.status === "ready" && marketOnly.length === 0;

  return <section data-hub-workbenches="" aria-label={t("marketHub.tab.workbenches")} className="mb-7">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-[13px] font-medium text-ink-secondary">{t("marketHub.tab.workbenches")}</h3>
      <button type="button" data-hub-workbenches-all onClick={() => selectMarketHubTab("workbenches")}
        className="flex items-center gap-1 rounded-full bg-raised px-3 py-1.5 text-[12px] font-medium text-ink hover:bg-raised-hover">
        {t("marketHub.workbenchAll")}<ArrowUpRight size={12} aria-hidden="true" />
      </button>
    </div>
    <div data-hub-workbenches-body className="flex flex-col gap-3">
      {!hasCards && catalogLoading && market.status === "loading" && (
        <div role="status" data-hub-workbenches-loading className="flex items-center justify-center gap-2 rounded-xl bg-raised/70 px-4 py-6 text-[13px] text-ink-secondary">
          <Loader2 size={14} className="animate-spin" aria-hidden="true" />{t("workbench.catalog.loading")}
        </div>
      )}
      {catalog.status === "error" && (
        <ShelfNotice tone="danger">
          <span data-hub-workbenches-error="catalog" className="min-w-0 flex-1">{t(catalog.entries.length > 0 ? "workbench.catalog.refreshFailed" : "workbench.catalog.loadFailed")}</span>
          <RetryButton scope="catalog" label={t("workbench.catalog.retry")} onClick={() => void loadWorkbenchCatalog(true)} />
        </ShelfNotice>
      )}
      {catalogStale && (
        <p role="status" data-hub-workbenches-refreshing className="rounded-xl bg-warning/10 px-4 py-3 text-[13px] leading-relaxed text-warning">{t("workbench.catalog.refreshing")}</p>
      )}
      {market.status === "unavailable" && (
        <ShelfNotice tone="warning">
          <span data-hub-workbenches-unavailable className="min-w-0 flex-1">{t("workbench.market.unavailable")}</span>
          <RetryButton scope="market" label={t("workbench.market.retryAction")} onClick={() => void reloadMarket()} />
        </ShelfNotice>
      )}
      {market.status === "error" && (
        <ShelfNotice tone="danger">
          <span data-hub-workbenches-error="market" className="min-w-0 flex-1">{market.message}</span>
          <RetryButton scope="market" label={t("workbench.market.retryAction")} onClick={() => void reloadMarket()} />
        </ShelfNotice>
      )}
      {empty && (
        <p data-hub-workbenches-empty className="rounded-xl bg-raised/50 px-4 py-6 text-center text-[13px] text-ink-secondary">{t("workbench.gallery.empty")}</p>
      )}
      {hasCards && (
        <div data-hub-workbenches-list className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {catalogEntries.map((entry) => <ActiveWorkbenchCard key={entry.manifest.id} entry={entry} stale={catalogStale} onOpen={onOpenWorkbench} />)}
          {marketOnly.map((item) => <MarketWorkbenchCard key={item.id} item={item} />)}
        </div>
      )}
    </div>
  </section>;
}
