import { useCallback, useEffect, useRef, useState } from "react";
import { Check, LayoutGrid, Loader2, RefreshCw } from "lucide-react";

import { t } from "@/lib/i18n";
import { loadWorkbenchCatalog, useWorkbenchCatalog } from "@/lib/workbench-catalog";
import { addWorkspaceMember } from "@/lib/workspace-preferences";
import {
  fetchWorkbenchMarket,
  isWorkbenchMarketUnavailable,
  mutateWorkbenchRelease,
  workbenchMarketActionPlan,
  workbenchMarketErrorMessage,
  type WorkbenchMarketItem,
  type WorkbenchReleaseAction,
} from "@/lib/workbench-market";

/**
 * The app market's Workbench tab: official, free, declarative workbenches distributed by the host.
 *
 * The host is the only authority: it fetches and verifies the signed index, owns local install
 * records and performs install / rollback / activate. This panel renders exactly what the host
 * answered (including records that exist but cannot be verified), never changes state optimistically,
 * and after a confirmed mutation refreshes both the market view and the shared workbench catalog so
 * an open gallery or workbench home switches to the new active version.
 */

type MarketState =
  | { status: "loading" }
  | { status: "ready"; items: WorkbenchMarketItem[] }
  | { status: "unavailable" }
  | { status: "error"; message: string };

interface PendingAction {
  key: string;
  id: string;
  kind: WorkbenchReleaseAction;
  version: string;
}

interface FailedAction {
  key: string;
  id: string;
  kind: WorkbenchReleaseAction;
  version: string;
  message: string;
}

interface PanelNotice {
  tone: "ok" | "error";
  text: string;
}

function matchesQuery(item: WorkbenchMarketItem, needle: string): boolean {
  if (!needle) return true;
  return `${item.title}\n${item.summary}\n${item.id}`.toLowerCase().includes(needle);
}

function successNotice(kind: WorkbenchReleaseAction, version: string, item: WorkbenchMarketItem | undefined): string {
  if (kind === "rollback") return t("workbench.market.notice.rolledBack", { version });
  if (kind === "activate") return t("workbench.market.notice.activated", { version });
  return item?.activeVersion === null
    ? t("workbench.market.notice.installed", { version })
    : t("workbench.market.notice.updated", { version });
}

function pendingLabel(kind: WorkbenchReleaseAction, version: string, updating: boolean): string {
  if (kind === "rollback") return t("workbench.market.pending.rollback", { version });
  if (kind === "activate") return t("workbench.market.pending.activate", { version });
  return updating ? t("workbench.market.pending.update", { version }) : t("workbench.market.pending.install", { version });
}

interface MarketCardProps {
  item: WorkbenchMarketItem;
  pending: PendingAction | null;
  failure: FailedAction | null;
  onAction: (item: WorkbenchMarketItem, kind: WorkbenchReleaseAction, version: string) => void;
  onRetry: (failure: FailedAction) => void;
}

function MarketCard({ item, pending, failure, onAction, onRetry }: MarketCardProps) {
  const plan = workbenchMarketActionPlan(item);
  const brokenRecords = item.versions.filter((version) => version.installed && !version.usable);
  const usableInstalled = item.versions.filter((version) => version.installed && version.usable);
  const active = item.active && item.activeVersion !== null && item.activeSource !== null;
  // A market-active version is already verified by the host even when the index no longer lists it
  // (delisted after install). It must never be counted as a damaged record just because it is absent
  // from `versions`, and its rollback targets are limited to what the index still lists plus the
  // bundled baseline, which is all this API exposes.
  const activeMarketInstalled = active && item.activeSource === "market";
  const activeDelisted = activeMarketInstalled && !item.versions.some((version) => version.version === item.activeVersion);
  // "All records unusable" is only claimed when the index actually lists installed records as
  // unusable and no verified record (listed or the active local install) exists. Unlisted records
  // are unknown, not broken.
  const installedButUnusable = item.installed && !activeMarketInstalled && usableInstalled.length === 0 && brokenRecords.length > 0;
  const updating = item.activeVersion !== null;

  interface CardAction {
    kind: WorkbenchReleaseAction;
    version: string;
    label: string;
    primary: boolean;
  }
  const actions: CardAction[] = [];
  if (plan.install) {
    actions.push({
      kind: "install",
      version: plan.install.version,
      label: updating
        ? t("workbench.market.update", { version: plan.install.version })
        : t("workbench.market.install", { version: plan.install.version }),
      primary: true,
    });
  }
  if (plan.activate) {
    actions.push({
      kind: "activate",
      version: plan.activate.version,
      label: t("workbench.market.activate", { version: plan.activate.version }),
      primary: plan.install === null,
    });
  }
  for (const target of plan.rollbacks) {
    actions.push({
      kind: "rollback",
      version: target.version,
      label: target.builtin
        ? t("workbench.market.rollbackBuiltin", { version: target.version })
        : t("workbench.market.rollback", { version: target.version }),
      primary: false,
    });
  }

  return (
    <article
      data-workbench-market-item={item.id}
      data-workbench-market-active={active ? "true" : "false"}
      data-workbench-market-installed={item.installed ? "true" : "false"}
      data-workbench-market-update={item.updateAvailable ? "true" : "false"}
      data-workbench-market-usable={installedButUnusable ? "false" : "true"}
      data-workbench-market-delisted={activeDelisted ? "true" : "false"}
      className="flex min-w-0 flex-col gap-2 rounded-xl border border-hairline/40 bg-card p-4"
    >
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent/12 text-accent">
          <LayoutGrid size={19} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h4 data-workbench-market-title className="text-[15px] font-semibold text-ink">{item.title}</h4>
            <span data-workbench-market-badge="official" className="rounded-full bg-accent/12 px-2 py-0.5 text-[11px] font-medium text-accent">
              {t("workbench.market.source.official")}
            </span>
            {active && (
              <span data-workbench-market-badge="active" className="rounded-full bg-success/15 px-2 py-0.5 text-[11px] font-medium text-success">
                {t("workbench.market.badge.active")}
              </span>
            )}
            {item.updateAvailable && (
              <span data-workbench-market-badge="update" className="rounded-full bg-warning/15 px-2 py-0.5 text-[11px] font-medium text-warning">
                {t("workbench.market.badge.update")}
              </span>
            )}
          </div>
          <p data-workbench-market-summary className="mt-1 whitespace-pre-line text-[13px] leading-relaxed text-ink-secondary">{item.summary}</p>
        </div>
      </div>

      <div data-workbench-market-meta className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-tertiary">
        <span data-workbench-market-latest>{t("workbench.market.latest", { version: item.latestVersion })}</span>
        {item.builtinVersion !== null && (
          <span data-workbench-market-builtin>{t("workbench.market.builtinVersion", { version: item.builtinVersion })}</span>
        )}
        <span data-workbench-market-installed-state>
          {t(item.installed ? "workbench.market.installedState" : "workbench.market.notInstalledState")}
        </span>
      </div>

      {active ? (
        <p data-workbench-market-active-line className="text-[12px] font-medium text-ink">
          {t("workbench.market.activeLine", {
            version: item.activeVersion!,
            source: t(item.activeSource === "market" ? "workbench.market.source.market" : "workbench.market.source.builtin"),
          })}
        </p>
      ) : (
        <p data-workbench-market-no-active className="text-[12px] font-medium text-warning">{t("workbench.market.noActive")}</p>
      )}

      {installedButUnusable && (
        <p role="status" data-workbench-market-unusable className="rounded-lg bg-warning/10 px-3 py-2 text-[12px] leading-relaxed text-warning">
          {t("workbench.market.integrityWarning")}
        </p>
      )}

      {activeDelisted && item.activeVersion !== null && (
        <p data-workbench-market-delisted className="rounded-lg bg-accent/10 px-3 py-2 text-[12px] leading-relaxed text-ink-secondary">
          {t("workbench.market.delistedActive", { version: item.activeVersion })}
        </p>
      )}

      <div>
        <div className="text-[11px] font-medium uppercase tracking-wide text-ink-tertiary">{t("workbench.market.versionsTitle")}</div>
        <div data-workbench-market-versions className="mt-1 flex flex-col gap-1">
          {item.versions.map((version) => {
            const isActive = active && version.version === item.activeVersion;
            return (
              <div
                key={version.version}
                data-workbench-market-version={version.version}
                data-installed={version.installed ? "true" : "false"}
                data-usable={version.usable ? "true" : "false"}
                data-active={isActive ? "true" : "false"}
                data-builtin={version.builtin ? "true" : "false"}
                className="flex flex-wrap items-center gap-1.5 text-[12px]"
              >
                <span className="font-mono text-ink-secondary">v{version.version}</span>
                {isActive && (
                  <span data-workbench-market-version-badge="active" className="rounded-md bg-success/15 px-1.5 py-0.5 text-[11px] font-medium text-success">
                    {t("workbench.market.version.active")}
                  </span>
                )}
                {version.builtin && (
                  <span data-workbench-market-version-badge="builtin" className="rounded-md bg-control px-1.5 py-0.5 text-[11px] text-ink-secondary">
                    {t("workbench.market.version.builtin")}
                  </span>
                )}
                {version.installed && (
                  <span data-workbench-market-version-badge="installed" className="rounded-md bg-control px-1.5 py-0.5 text-[11px] text-ink-secondary">
                    {t("workbench.market.version.installed")}
                  </span>
                )}
                {version.installed && version.usable && (
                  <span data-workbench-market-version-badge="usable" className="rounded-md bg-success/15 px-1.5 py-0.5 text-[11px] text-success">
                    {t("workbench.market.version.usable")}
                  </span>
                )}
                {version.installed && !version.usable && (
                  <span data-workbench-market-version-badge="broken" className="rounded-md bg-danger/15 px-1.5 py-0.5 text-[11px] font-medium text-danger">
                    {t("workbench.market.version.broken")}
                  </span>
                )}
              </div>
            );
          })}
        </div>
        {brokenRecords.length > 0 && (
          <p data-workbench-market-broken-hint className="mt-1.5 text-[12px] leading-relaxed text-ink-tertiary">
            {t("workbench.market.version.brokenHint")}
          </p>
        )}
      </div>

      {actions.length > 0 && (
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {actions.map((action) => {
            const key = `${item.id}:${action.kind}:${action.version}`;
            const isPending = pending?.key === key;
            const busy = pending !== null;
            return (
              <button
                key={key}
                type="button"
                data-workbench-market-action={action.kind}
                data-workbench-market-target={action.version}
                disabled={busy}
                aria-busy={isPending}
                onClick={() => onAction(item, action.kind, action.version)}
                className={action.primary
                  ? "inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-[13px] font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55"
                  : "inline-flex items-center gap-1.5 rounded-lg border border-hairline/50 px-3 py-1.5 text-[13px] font-medium text-ink-secondary transition-colors hover:bg-raised hover:text-ink disabled:cursor-not-allowed disabled:opacity-55"}
              >
                {isPending && <Loader2 size={13} className="animate-spin" aria-hidden="true" />}
                {isPending ? pendingLabel(action.kind, action.version, updating) : action.label}
              </button>
            );
          })}
        </div>
      )}

      {failure && failure.id === item.id && (
        <div
          role="alert"
          data-workbench-market-action-error={failure.key}
          className="mt-1 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-danger/10 px-3 py-2 text-[12px] leading-relaxed text-danger"
        >
          <span>{failure.message}</span>
          <button
            type="button"
            data-workbench-market-action-retry
            disabled={pending !== null}
            onClick={() => onRetry(failure)}
            className="rounded-lg border border-danger/30 px-2.5 py-1 text-[12px] font-medium disabled:opacity-55"
          >
            {t("workbench.market.retryAction")}
          </button>
        </div>
      )}
    </article>
  );
}

function MarketView({ query }: { query: string }) {
  const [market, setMarket] = useState<MarketState>({ status: "loading" });
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [failure, setFailure] = useState<FailedAction | null>(null);
  const [notice, setNotice] = useState<PanelNotice | null>(null);
  const mountedRef = useRef(false);
  const pendingRef = useRef<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const loadMarket = useCallback(async (): Promise<void> => {
    if (!mountedRef.current) return;
    setMarket({ status: "loading" });
    try {
      const answer = await fetchWorkbenchMarket();
      if (!mountedRef.current) return;
      setMarket(answer.available ? { status: "ready", items: answer.workbenches } : { status: "unavailable" });
    } catch (error) {
      if (!mountedRef.current) return;
      setMarket(isWorkbenchMarketUnavailable(error)
        ? { status: "unavailable" }
        : { status: "error", message: workbenchMarketErrorMessage(error) });
    }
  }, []);

  useEffect(() => { void loadMarket(); }, [loadMarket]);

  const runAction = async (item: WorkbenchMarketItem, kind: WorkbenchReleaseAction, version: string): Promise<void> => {
    const key = `${item.id}:${kind}:${version}`;
    if (pendingRef.current !== null) return;
    pendingRef.current = key;
    setPending({ key, id: item.id, kind, version });
    setFailure(null);
    setNotice(null);
    try {
      const result = await mutateWorkbenchRelease(kind, { id: item.id, version });
      // The host confirmed the install: the new workbench joins the workspace list right away, so the
      // top-left switcher (subscribed to both the membership store and the catalog) offers it.
      // Updates, rollbacks and activations of an existing workbench never add a new member here.
      if (kind === "install") addWorkspaceMember(item.id);
      if (!mountedRef.current) {
        // The panel closed mid-flight; the host still changed state, so keep the shared catalog fresh.
        void loadWorkbenchCatalog(true);
        return;
      }
      setNotice({ tone: "ok", text: successNotice(kind, result.version, item) });
      // Both answers are authoritative and may have changed: the gallery/home follows the catalog.
      await Promise.all([loadWorkbenchCatalog(true), loadMarket()]);
    } catch (error) {
      if (!mountedRef.current) return;
      setFailure({ key, id: item.id, kind, version, message: workbenchMarketErrorMessage(error) });
    } finally {
      pendingRef.current = null;
      if (mountedRef.current) setPending(null);
    }
  };

  const retryFailed = (failed: FailedAction): void => {
    const item = market.status === "ready" ? market.items.find((candidate) => candidate.id === failed.id) : undefined;
    if (!item) {
      setFailure(null);
      return;
    }
    void runAction(item, failed.kind, failed.version);
  };

  const refresh = (): void => {
    setFailure(null);
    setNotice(null);
    // A manual refresh re-reads both authorities: the market shelf AND the host's active workbench
    // catalog, so changes made elsewhere (another window, an administrator's recovery or reset)
    // show up here and in an open gallery instead of leaving last session's active version on screen.
    void loadMarket();
    void loadWorkbenchCatalog(true);
  };

  const needle = query.trim().toLowerCase();
  const visible = market.status === "ready" ? market.items.filter((item) => matchesQuery(item, needle)) : [];

  return (
    <section data-workbench-market="" aria-label={t("workbench.market.title")} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold text-ink">{t("workbench.market.title")}</h3>
          <p className="mt-1 max-w-3xl text-[12px] leading-relaxed text-ink-secondary">{t("workbench.market.subtitle")}</p>
        </div>
        <button
          type="button"
          data-workbench-market-refresh
          onClick={refresh}
          disabled={market.status === "loading" || pending !== null}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-hairline/50 px-2.5 py-1.5 text-[12px] font-medium text-ink-secondary transition-colors hover:bg-raised hover:text-ink disabled:cursor-not-allowed disabled:opacity-55"
        >
          <RefreshCw size={12} aria-hidden="true" />
          {t("workbench.market.refresh")}
        </button>
      </div>

      {notice && (
        <div
          role="status"
          data-workbench-market-notice={notice.tone}
          className={notice.tone === "ok"
            ? "flex items-center gap-2 rounded-lg bg-success/10 px-3 py-2 text-[13px] font-medium text-success"
            : "rounded-lg bg-danger/10 px-3 py-2 text-[13px] text-danger"}
        >
          {notice.tone === "ok" && <Check size={14} aria-hidden="true" />}
          {notice.text}
        </div>
      )}

      {market.status === "loading" && (
        <div role="status" data-workbench-market-loading className="rounded-xl border border-hairline/40 bg-card px-4 py-6 text-center text-[13px] text-ink-secondary">
          {t("workbench.market.loading")}
        </div>
      )}

      {market.status === "unavailable" && (
        <div role="alert" data-workbench-market-unavailable className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-3 text-[13px] leading-relaxed text-warning">
          <span className="min-w-0 flex-1">{t("workbench.market.unavailable")}</span>
          <button
            type="button"
            data-workbench-market-retry
            onClick={refresh}
            className="rounded-lg border border-warning/30 px-2.5 py-1 text-[12px] font-medium"
          >
            {t("workbench.market.retryAction")}
          </button>
        </div>
      )}

      {market.status === "error" && (
        <div role="alert" data-workbench-market-error className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/30 bg-danger/10 px-3.5 py-3 text-[13px] leading-relaxed text-danger">
          <span className="min-w-0 flex-1" data-workbench-market-error-message>{market.message}</span>
          <button
            type="button"
            data-workbench-market-retry
            onClick={refresh}
            className="rounded-lg border border-danger/30 px-2.5 py-1 text-[12px] font-medium"
          >
            {t("workbench.market.retryAction")}
          </button>
        </div>
      )}

      {market.status === "ready" && market.items.length === 0 && (
        <div data-workbench-market-empty className="rounded-xl border border-hairline/40 bg-card px-4 py-6 text-center text-[13px] text-ink-secondary">
          {t("workbench.market.empty")}
        </div>
      )}

      {market.status === "ready" && market.items.length > 0 && visible.length === 0 && (
        <div data-workbench-market-nomatch className="rounded-xl border border-hairline/40 bg-card px-4 py-6 text-center text-[13px] text-ink-secondary">
          {t("workbench.market.noMatches")}
        </div>
      )}

      {market.status === "ready" && visible.length > 0 && (
        <div data-workbench-market-list className="grid gap-3 lg:grid-cols-2">
          {visible.map((item) => (
            <MarketCard
              key={item.id}
              item={item}
              pending={pending}
              failure={failure}
              onAction={(target, kind, version) => { void runAction(target, kind, version); }}
              onRetry={retryFailed}
            />
          ))}
        </div>
      )}
    </section>
  );
}

/** Local shelf: what the host's catalog currently offers as active. Managed on the host, not here. */
function LocalWorkbenches({ query }: { query: string }) {
  const catalog = useWorkbenchCatalog();
  const needle = query.trim().toLowerCase();
  const entries = catalog.entries.filter((entry) => !needle
    || `${entry.manifest.name}\n${entry.manifest.tagline}\n${entry.manifest.id}`.toLowerCase().includes(needle));
  const hasEntries = catalog.entries.length > 0;
  const initialLoading = !hasEntries && (catalog.status === "idle" || catalog.status === "loading");
  return (
    <section data-workbench-market-local="" aria-label={t("workbench.market.local.title")} className="flex flex-col gap-4">
      <div>
        <h3 className="text-[15px] font-semibold text-ink">{t("workbench.market.local.title")}</h3>
        <p className="mt-1 max-w-3xl text-[12px] leading-relaxed text-ink-secondary">{t("workbench.market.local.hint")}</p>
      </div>
      {catalog.status === "error" && (
        <div role="alert" data-workbench-catalog-error className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/30 bg-danger/10 px-3.5 py-3 text-[13px] leading-relaxed text-danger">
          <span className="min-w-0 flex-1">{t(hasEntries ? "workbench.catalog.refreshFailed" : "workbench.catalog.loadFailed")}</span>
          <button
            type="button"
            data-workbench-catalog-retry
            disabled={catalog.refreshing}
            onClick={() => void loadWorkbenchCatalog(true)}
            className="rounded-lg border border-danger/30 px-2.5 py-1 text-[12px] font-medium disabled:opacity-55"
          >
            {t("workbench.catalog.retry")}
          </button>
        </div>
      )}
      {initialLoading && (
        <div role="status" data-workbench-catalog-loading className="rounded-xl border border-hairline/40 bg-card px-4 py-6 text-center text-[13px] text-ink-secondary">
          {t("workbench.catalog.loading")}
        </div>
      )}
      {catalog.status === "ready" && entries.length === 0 && (
        <div data-workbench-local-empty className="rounded-xl border border-hairline/40 bg-card px-4 py-6 text-center text-[13px] text-ink-secondary">
          {t(hasEntries ? "workbench.market.noMatches" : "workbench.market.local.empty")}
        </div>
      )}
      {entries.length > 0 && (
        <div className="grid gap-3 lg:grid-cols-2">
          {entries.map((entry) => (
            <article key={entry.manifest.id} data-workbench-local-item={entry.manifest.id} className="flex items-start gap-3 rounded-xl border border-hairline/40 bg-card p-4">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent/12 text-accent">
                <LayoutGrid size={19} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="text-[14px] font-semibold text-ink">{entry.manifest.name}</h4>
                  <span className="rounded-full bg-accent/12 px-2 py-0.5 text-[11px] font-medium text-accent">
                    {t(entry.origin === "market" ? "workbench.gallery.fromMarket" : "workbench.gallery.builtIn")}
                  </span>
                </div>
                <p className="mt-0.5 text-[12px] text-ink-tertiary">{t("workbench.gallery.version", { version: entry.manifest.version })}</p>
                <p className="mt-1 text-[12px] leading-relaxed text-ink-secondary">{entry.manifest.tagline}</p>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

export function WorkbenchMarketPanel({ query = "", source = "market" }: { query?: string; source?: "market" | "local" }) {
  return source === "local" ? <LocalWorkbenches query={query} /> : <MarketView query={query} />;
}
