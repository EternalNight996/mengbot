import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronRight, Download, Loader2, Monitor, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/cn";
import { activeLocale, documentLanguage, t } from "@/lib/i18n";
import { listenLiveFrames } from "@/lib/live-events";
import { formatTokens, hasFiniteCost, headlineTokens } from "@/lib/usage";
import { fetchTraces, formatCost, formatDuration, USAGE_PERIODS, usageExportHref, usagePeriodRange, type UsagePeriod } from "@/lib/usage-trace";
import { api, useStore } from "@/state/store";
import type { LocaleKey } from "@/locales";
import { LEGACY_IMAGE_PLACEHOLDER_MODELS, type TraceList, type TraceRootSummary } from "../../shared/usage-trace";
import { BotAvatar } from "./Avatar";
import { PlanUsage } from "./PlanUsage";
import { Select } from "./Select";
import { UsageBudgetCards, type BudgetState } from "./UsageBudget";
import { TraceView } from "./usage/TraceView";
import { ApikeyCalibrationPanel, useApikeyCalibrationSnapshot } from "./usage/ApikeyCalibrationPanel";
import { readUsageSourcePreference, resolveUsageSourceView, writeUsageSourcePreference, type UsageSourceView } from "./usage/source-view";
import { costBasis, LiveBadge, modelName, spentCost, StatStrip, totalsStats } from "./usage/TraceWaterfall";
import { mediaUsageLine, unitLines } from "./usage/units";

export type UsageGroupBy = "bot" | "model" | "user" | "day" | "engine" | "routine" | "department";
const OTHER_GROUPINGS: readonly UsageGroupBy[] = ["model", "user", "department", "day", "engine", "routine"];

export interface UsageGroup {
  key: string;
  label: string;
  turns: number;
  input: number;
  output: number;
  cachedInput: number;
  costUsd: number | null;
  /** Turns in this group that reported no price: their cost is unknown, not free (see summarizeUsage on the server). */
  unpriced?: number;
  /** The part of costUsd that came from a price list rather than the provider. */
  estimatedUsd?: number | null;
  /**
   * What the group measured when money was not counted in tokens: seconds of calls, characters of speech, pictures.
   * Kept apart from the token totals so the page never adds a token to a second (see summarizeUsage on the server).
   */
  units?: Partial<Record<string, number>>;
  /** costUsd split by those same meters, so each line can show what one unit cost. */
  unitCostUsd?: Partial<Record<string, number>>;
  /** Bots and engines that contributed rows to this group (added by the ledger summary for attribution). */
  sources?: UsageGroupSource[];
  /** Older standalone picture/video rows here whose model or quantity was not recorded faithfully. */
  legacyMedia?: number;
}

export interface UsageGroupSource {
  botId: string;
  botName: string;
  driverKind: string;
  instanceId: string;
}

interface UsageSummary {
  groupBy: UsageGroupBy;
  groups: UsageGroup[];
  total?: UsageGroup;
  budget?: BudgetState | null;
}

const GROUP_LABEL_KEYS: Record<UsageGroupBy, LocaleKey> = {
  bot: "usage.history.byBot",
  model: "usage.history.byModel",
  user: "usage.history.byUser",
  day: "usage.history.byDay",
  engine: "usage.history.byEngine",
  routine: "usage.history.byRoutine",
  department: "usage.history.byDepartment",
};

const PERIOD_LABEL_KEYS: Record<UsagePeriod, LocaleKey> = {
  today: "usage.page.today",
  week: "usage.page.week",
  month: "usage.history.thisMonth",
  lastMonth: "usage.history.lastMonth",
  days30: "usage.history.last30Days",
};

const LIVE_REFRESH_MS = 2_000;

export function usageGroupLabel(groupBy: UsageGroupBy, group: Pick<UsageGroup, "key" | "label">): string {
  if (groupBy === "routine") return group.key === "manual" ? t("usage.history.notRoutine") : group.label;
  if (groupBy === "department") return group.label || t("usage.history.noDepartment");
  if (groupBy !== "user") return group.label;
  if (group.key === "owner") return t("usage.history.owner");
  if (group.key === "bot") return t("usage.history.botToBot");
  if (group.key.startsWith("routine:")) return t("usage.history.routine", { name: group.label.replace(/^Routine: /, "") });
  return group.label;
}

function useUsageGroups(range: { from: string; to: string }, groupBy: UsageGroupBy, version: number): UsageSummary | null {
  const [summary, setSummary] = useState<UsageSummary | null>(null);
  useEffect(() => {
    let current = true;
    void api(`/api/usage?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}&groupBy=${groupBy}`)
      .then((next: UsageSummary) => { if (current) setSummary(next); })
      .catch(() => { if (current) setSummary(null); });
    return () => { current = false; };
  }, [range.from, range.to, groupBy, version]);
  return summary;
}

/**
 * How much work a group stands for, for the bar's width: its tokens, or — for a group measured by the second or the
 * picture, which has no tokens at all — the quantity it measured. The two are never added together into one figure;
 * this number only sets a bar's length.
 */
function barWeight(group: UsageGroup): number {
  const tokens = headlineTokens(group);
  if (tokens > 0) return tokens;
  return Object.values(group.units ?? {}).reduce<number>((sum, quantity) => sum + (typeof quantity === "number" ? quantity : 0), 0);
}

/** True when every row behind a group is a picture or clip, so its units can be named as such. */
function groupMediaKind(group: UsageGroup): "image" | "video" | "mixed" | undefined {
  const fromKey = /^model:(image|video)\//.exec(group.key)?.[1];
  if (fromKey === "image" || fromKey === "video") return fromKey;
  const sources = group.sources ?? [];
  if (!sources.length || !sources.every((source) => source.driverKind === "image" || source.driverKind === "video")) return undefined;
  const kinds = new Set(sources.map((source) => source.driverKind));
  return kinds.size === 1 ? (sources[0]!.driverKind as "image" | "video") : "mixed";
}

/** A model group named the way a person can audit it: full model id, whose it is, and whether the record is old. */
export function groupModelLabel(group: UsageGroup, instances: Parameters<typeof modelName>[1]): string {
  const raw = group.label.trim();
  if (!raw) return t("usage.model.unrecorded");
  if ((group.legacyMedia ?? 0) > 0 && LEGACY_IMAGE_PLACEHOLDER_MODELS.has(raw)) return t("usage.model.legacyPlaceholder");
  return modelName(raw, instances);
}

export function GroupBars({ groupBy, groups }: { groupBy: UsageGroupBy; groups: readonly UsageGroup[] }) {
  const { state } = useStore();
  const top = [...groups].sort((a, b) => barWeight(b) - barWeight(a)).slice(0, 6);
  // A legacy media row may have no known quantity at all: it still happened, so it still gets a (minimal) bar.
  const max = Math.max(...top.map(barWeight), 1);
  if (!top.length) return <p className="text-[13px] text-ink-secondary">{t("usage.page.whereEmpty")}</p>;
  return (
    <ul className="flex flex-col gap-3">
      {top.map((group) => {
        const bot = groupBy === "bot" ? state.bots.find((item) => `bot:${item.id}` === group.key) : undefined;
        const tokens = headlineTokens(group);
        // A voice, speech or picture group has no token figure: it says what it measured and what one unit cost.
        const measured = unitLines(group.units, group.unitCostUsd, groupMediaKind(group));
        const unpricedCount = group.unpriced ?? 0;
        const showTokens = tokens > 0 || (!measured.length && unpricedCount === 0);
        // A group with no price shows no cost at all: "$0" there would claim it was free.
        // "~" plus a visible badge marks a figure from the local price list: an estimate, not a payment.
        const estimated = hasFiniteCost(group.costUsd) && group.costUsd > 0 && (group.estimatedUsd ?? 0) > 0;
        const money = hasFiniteCost(group.costUsd) && group.costUsd > 0 ? `${estimated ? "~" : ""}${formatCost(group.costUsd)}` : null;
        const estimatedBadge = estimated
          ? <span className="ml-1.5 inline-block whitespace-nowrap rounded bg-raised px-1 py-0.5 align-middle text-[10px] font-medium text-ink-secondary">{t("usage.cost.estimatedShort")}</span>
          : null;
        const unpriced = unpricedCount > 0
          ? <span className="ml-1 whitespace-nowrap text-ink-tertiary" title={t("usage.cost.unpricedHint")}>{t("usage.cost.unpricedCount", { count: String(unpricedCount) })}</span>
          : null;
        const rawLabel = group.label.trim();
        const legacy = groupBy === "model" && (group.legacyMedia ?? 0) > 0;
        const placeholder = legacy && LEGACY_IMAGE_PLACEHOLDER_MODELS.has(rawLabel);
        const label = groupBy === "model" ? groupModelLabel(group, state.instances) : usageGroupLabel(groupBy, group);
        const labelHint = groupBy !== "model" ? undefined
          : !rawLabel ? t("usage.model.unrecorded")
            : placeholder ? t("usage.model.legacyPlaceholderHint", { model: rawLabel })
              : rawLabel;
        // Which bots and instances this model usage belongs to: the same model id can be booked under several, and a
        // placeholder like `gui` names an app, not the bot it belongs to.
        const attribution = groupBy === "model"
          ? [...new Set((group.sources ?? []).map((source) => `${source.botName || source.botId} · ${source.instanceId || source.driverKind}`))].join(" / ")
          : "";
        return (
          <li key={group.key} className="flex flex-col gap-1.5 text-[13px]" title={t("usage.page.turns", { count: String(group.turns) })}>
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 flex-1 items-start gap-2 text-ink">
                {bot && <span className="mt-px shrink-0"><BotAvatar bot={bot} state="idle" size={18} animated={false} /></span>}
                <span className="min-w-0 flex-1">
                  <span className="block break-words leading-snug [overflow-wrap:anywhere]" title={labelHint} data-testid="usage-group-label">{label}</span>
                  {attribution && <span className="mt-0.5 block break-words text-[11px] leading-snug text-ink-tertiary" title={t("usage.attributionHint")}>{attribution}</span>}
                  {legacy && <span className="mt-0.5 block text-[11px] leading-snug text-warning">{t("usage.group.legacyNote")}</span>}
                </span>
              </div>
              <span className="max-w-[55%] shrink-0 text-right tabular-nums leading-relaxed text-ink-secondary">
                {showTokens && (
                  <span className="block">
                    {formatTokens(tokens)}
                    {money && ` · ${money}`}
                    {estimatedBadge}
                    {unpriced}
                  </span>
                )}
                {measured.map((line) => <span key={line} className="block">{line}</span>)}
                {!showTokens && (money || unpriced) && <span className="block">{money}{estimatedBadge}{unpriced}</span>}
              </span>
            </div>
            <span className="block h-2 overflow-hidden rounded-full bg-raised">
              <span className="block h-full rounded-full bg-accent/70" style={{ width: `${Math.max(2, (barWeight(group) / max) * 100)}%` }} />
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** How many rows had no price at all, said in words: those rows show no cost instead of a silent $0. */
export function UnpricedFootnote({ summary }: { summary: UsageSummary | null }) {
  const unpriced = summary?.total?.unpriced ?? 0;
  if (unpriced <= 0) return null;
  return (
    <p className="mt-3 text-[12px] text-ink-tertiary" data-testid="usage-unpriced">
      {t("usage.cost.unpricedRows", { count: String(unpriced) })}
    </p>
  );
}

function WhereItWent({ range, version, onBudget }: { range: { from: string; to: string }; version: number; onBudget: (budget: BudgetState | null) => void }) {
  const [other, setOther] = useState<UsageGroupBy>("model");
  const byBot = useUsageGroups(range, "bot", version);
  const byOther = useUsageGroups(range, other, version);
  useEffect(() => { onBudget(byBot?.budget ?? null); }, [byBot, onBudget]);
  return (
    <section className="rounded-2xl border border-hairline/50 bg-card p-5" aria-label={t("usage.page.where")}>
      <h3 className="text-[15px] font-medium text-ink">{t("usage.page.where")}</h3>
      <div className="mt-4 grid gap-6 md:grid-cols-2">
        <div>
          <div className="mb-3 text-[11px] font-medium uppercase tracking-[0.08em] text-ink-secondary">{t(GROUP_LABEL_KEYS.bot)}</div>
          {byBot ? <GroupBars groupBy="bot" groups={byBot.groups} /> : <Loader2 size={14} className="animate-spin text-ink-secondary" />}
        </div>
        <div>
          <div role="tablist" aria-label={t("usage.history.groupBy")} className="-mt-1 mb-2 flex flex-wrap gap-1">
            {OTHER_GROUPINGS.map((option) => (
              <button
                key={option}
                type="button"
                role="tab"
                aria-selected={other === option}
                onClick={() => setOther(option)}
                className={cn("rounded-md px-2 py-0.5 text-[11px] font-medium uppercase tracking-[0.06em]",
                  other === option ? "bg-accent/12 text-accent" : "text-ink-secondary hover:bg-raised/60 hover:text-ink")}
              >{t(GROUP_LABEL_KEYS[option])}</button>
            ))}
          </div>
          {byOther?.groupBy === other ? <GroupBars groupBy={other} groups={byOther.groups} /> : <Loader2 size={14} className="animate-spin text-ink-secondary" />}
        </div>
      </div>
      <UnpricedFootnote summary={byBot} />
    </section>
  );
}

function startedLabel(at: number): string {
  return new Date(at).toLocaleString(documentLanguage(activeLocale()), { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function RunRow({ root, onOpen }: { root: TraceRootSummary; onOpen: () => void }) {
  const { state } = useStore();
  const media = root.media;
  const title = media ? t(media.kind === "image" ? "trace.media.imageTitle" : "trace.media.videoTitle")
    : root.title || t(`trace.source.${root.source}`, { bot: root.bots[0]?.name ?? "" });
  const subtitle = [startedLabel(root.startedAt), root.bots.map((bot) => bot.name).join(", "), ...(media ? [mediaUsageLine(media)] : [])].filter(Boolean).join(" · ");
  const costTitle = media ? (hasFiniteCost(root.costUsd) && root.costUsd > 0 ? (root.estimatedUsd ? t("trace.media.estimatedHint") : t("usage.cost.note")) : t("trace.media.unpricedHint")) : undefined;
  return (
    <li>
      <button type="button" onClick={onOpen} className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-raised/50" data-testid="usage-run">
        <span className="flex w-[38px] shrink-0 -space-x-1.5 sm:w-[74px]">
          {root.bots.slice(0, 4).map((entry, index) => {
            const bot = state.bots.find((item) => item.id === entry.id);
            return bot
              ? <span key={entry.id} className={cn("rounded-full ring-2 ring-card", index > 1 && "hidden sm:block")}><BotAvatar bot={bot} state="idle" size={22} animated={false} /></span>
              : <span key={entry.id} className={cn("flex size-[22px] items-center justify-center rounded-full bg-raised text-[10px] font-semibold text-ink-secondary ring-2 ring-card", index > 1 && "hidden sm:flex")}>{entry.name.slice(0, 1).toUpperCase()}</span>;
          })}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[14px] text-ink">{title}</span>
          <span className="block truncate text-[12px] text-ink-tertiary">{subtitle}</span>
        </span>
        <span className="flex items-center gap-3 text-[13px] tabular-nums text-ink-secondary">
          {root.running && <LiveBadge />}
          {root.errors > 0 && <span className="rounded-md bg-danger/12 px-1.5 py-0.5 text-[12px] font-medium text-danger">{t("trace.groupErrors", { count: String(root.errors) })}</span>}
          {root.timed ? <span className="hidden min-w-[3.5rem] text-right sm:inline">{formatDuration(root.durationMs)}</span>
            : <span className="hidden rounded bg-raised px-1.5 text-[11px] sm:inline">{media ? t("trace.media.noTiming") : t("trace.notTimed")}</span>}
          <span className="min-w-[3.5rem] text-right text-ink" title={costTitle}>{spentCost(root.costUsd, root.tokens, root.usageStatus, { estimated: costBasis(root.costUsd, root.estimatedUsd) === "estimated", media: Boolean(media) })}</span>
          <ChevronRight size={14} className="text-ink-tertiary" />
        </span>
      </button>
    </li>
  );
}

/** The Usage page: a period's totals, where the money went, and every run as a trace. */
/** Two mutually exclusive sources: MengBot account charges (authoritative) or this device's records. */
export function UsageSourceTabs({ value, onChange }: { value: UsageSourceView; onChange: (view: UsageSourceView) => void }) {
  const tabs = [
    { id: "apikey" as const, label: "usage.source.apikey" as const, Icon: ShieldCheck },
    { id: "local" as const, label: "usage.source.local" as const, Icon: Monitor },
  ];
  return (
    <div role="tablist" aria-label={t("usage.source.label")} aria-describedby="usage-source-hint" className="inline-grid w-full max-w-sm grid-cols-2 gap-1 rounded-xl border border-hairline/50 bg-raised p-1 sm:w-auto" data-testid="usage-source-tabs">
      {tabs.map(({ id, label, Icon }) => {
        const selected = value === id;
        return (
          <button
            key={id} type="button" role="tab" id={`usage-source-tab-${id}`} aria-selected={selected} aria-controls={`usage-source-panel-${id}`}
            data-testid={`usage-source-tab-${id}`} data-selected={selected ? "true" : "false"} onClick={() => onChange(id)}
            className={cn(
              "inline-flex min-w-0 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:px-3",
              selected
                ? id === "apikey" ? "bg-success/15 text-success shadow-sm" : "bg-accent/15 text-accent shadow-sm"
                : "text-ink-secondary hover:bg-card hover:text-ink",
            )}
          >
            <Icon size={14} className="shrink-0" aria-hidden />
            <span className="whitespace-nowrap">{t(label)}</span>
          </button>
        );
      })}
    </div>
  );
}

export function UsageSection() {
  const [period, setPeriod] = useState<UsagePeriod>("month");
  const range = useMemo(() => usagePeriodRange(period), [period]);
  const [list, setList] = useState<TraceList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [budget, setBudget] = useState<BudgetState | null>(null);
  const [open, setOpen] = useState<{ id: string; at: number } | null>(null);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  // One local-snapshot poller for the whole page; the authoritative panel is a controlled presentation of its result.
  const { snapshot: apikeySnapshot, error: apikeyError } = useApikeyCalibrationSnapshot();
  const [preference, setPreference] = useState<UsageSourceView | null>(() => readUsageSourcePreference());
  const [explicitThisVisit, setExplicitThisVisit] = useState(false);
  const view = resolveUsageSourceView(apikeySnapshot?.status ?? null, preference, explicitThisVisit);
  const chooseView = (next: UsageSourceView) => {
    setPreference(next);
    setExplicitThisVisit(true);
    writeUsageSourcePreference(next);
  };

  useEffect(() => {
    if (view !== "local") return;
    let current = true;
    setError(null);
    void fetchTraces(range)
      .then((next) => { if (current) { setList(next); setError(null); } })
      .catch((cause) => { if (current) setError(cause instanceof Error ? cause.message : String(cause)); });
    return () => { current = false; };
  }, [range, version, view]);

  useEffect(() => listenLiveFrames({
    onFrame: (frame) => {
      if (frame.kind !== "runtime" || pending.current) return;
      const type = (frame.event as { type?: string } | undefined)?.type;
      if (type !== "turn.started" && type !== "turn.completed") return;
      pending.current = setTimeout(() => { pending.current = null; setVersion((value) => value + 1); }, LIVE_REFRESH_MS);
    },
    onMissedFrames: () => setVersion((value) => value + 1),
  }), []);
  useEffect(() => () => { if (pending.current) clearTimeout(pending.current); }, []);

  const more = () => {
    if (!list?.next) return;
    void fetchTraces(range, list.next).then((page) => setList((current) => current ? { ...page, roots: [...current.roots, ...page.roots] } : page));
  };
  const untimed = list?.roots.some((root) => !root.timed);
  const local = view === "local";

  return (
    <div className="flex flex-col gap-4" data-testid="usage-page" data-source-view={view}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
        <p className="min-w-0 flex-1 text-[13px] leading-relaxed text-ink-secondary">{t("usage.page.subtitle")}</p>
        {local && (
          <div className="flex items-center gap-2" data-testid="usage-local-controls">
            <Select size="sm" value={period} onChange={(event) => { setPeriod(event.target.value as UsagePeriod); setOpen(null); }} aria-label={t("usage.history.period")}>
              {USAGE_PERIODS.map((option) => <option key={option} value={option}>{t(PERIOD_LABEL_KEYS[option])}</option>)}
            </Select>
            <a href={usageExportHref(range)} download className="flex items-center gap-1.5 rounded-lg border border-hairline/40 px-2.5 py-1 text-[12px] text-ink-secondary hover:bg-raised/50 hover:text-ink">
              <Download size={13} />{t("usage.history.export")}
            </a>
          </div>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <UsageSourceTabs value={view} onChange={chooseView} />
        <p id="usage-source-hint" data-testid="usage-source-hint" className="text-[12px] leading-relaxed text-ink-tertiary">
          {t(local ? "usage.source.localHint" : "usage.source.apikeyHint")}
        </p>
      </div>
      {local ? (
        <div id="usage-source-panel-local" role="tabpanel" aria-labelledby="usage-source-tab-local" data-testid="usage-source-panel-local" className="flex flex-col gap-4">
          {error && <p role="alert" className="text-[12px] text-danger">{error}</p>}
          {open ? (
            <TraceView id={open.id} at={open.at} actions={(
              <button type="button" onClick={() => setOpen(null)} className="flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[13px] text-ink-secondary hover:bg-raised hover:text-ink">
                <ArrowLeft size={13} />{t("trace.back")}
              </button>
            )} />
          ) : (
            <>
              <section className="overflow-hidden rounded-2xl border border-hairline/50 bg-card" data-testid="usage-totals">
                {list ? <StatStrip items={totalsStats(list.totals, t("trace.stat.time"))} />
                  : <div className="flex items-center gap-2 p-5 text-[13px] text-ink-secondary"><Loader2 size={14} className="animate-spin" />{t("common.checking")}</div>}
              </section>
              <p className="-mt-1 px-1 text-[12px] leading-relaxed text-ink-tertiary" data-testid="usage-cost-note">{t("usage.cost.note")}</p>
              <WhereItWent range={range} version={version} onBudget={setBudget} />
              <section className="rounded-2xl border border-hairline/50 bg-card p-2" aria-label={t("usage.page.runs")}>
                <div className="px-3 pb-1 pt-3">
                  <h3 className="text-[15px] font-medium text-ink">{t("usage.page.runs")}</h3>
                  <p className="mt-0.5 text-[13px] text-ink-secondary">{t("usage.page.runsHint")}</p>
                </div>
                {list && !list.roots.length && <p className="px-3 py-3 text-[13px] text-ink-secondary">{t("usage.page.runsEmpty")}</p>}
                <ul className="mt-1 flex flex-col">
                  {list?.roots.map((root) => <RunRow key={root.id} root={root} onOpen={() => setOpen({ id: root.id, at: root.startedAt })} />)}
                </ul>
                {list?.next !== undefined && (
                  <button type="button" onClick={more} className="m-2 rounded-lg px-3 py-1.5 text-[13px] text-accent hover:bg-raised/50">{t("usage.page.more")}</button>
                )}
                {untimed && <p className="px-3 pb-3 pt-1 text-[12px] text-ink-tertiary">{t("usage.page.untimedNote")}</p>}
              </section>
            </>
          )}
          <PlanUsage />
          <UsageBudgetCards budget={budget} />
        </div>
      ) : (
        <div id="usage-source-panel-apikey" role="tabpanel" aria-labelledby="usage-source-tab-apikey" data-testid="usage-source-panel-apikey">
          <ApikeyCalibrationPanel snapshot={apikeySnapshot} localError={apikeyError} />
        </div>
      )}
    </div>
  );
}
