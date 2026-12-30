import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Sparkles, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { formatTokens, hasFiniteCost } from "@/lib/usage";
import {
  formatCost, formatDuration, formatTick, groupLabel, timeAxis, toolLabel, traceBadges, traceRows, type TraceRow,
} from "@/lib/usage-trace";
import { useStore, type InstanceInfo } from "@/state/store";
import type { TraceDetail, TraceMedia, TraceNode, TraceRootSummary, TraceTotals } from "../../../shared/usage-trace";
import { appName, StepIcon, ToolIcon, TurnAvatar, useAppCards } from "./TraceIcon";
import { mediaUsageLine } from "./units";

export function modelName(model: string, instances: readonly InstanceInfo[]): string {
  const id = model.trim();
  // `gui` is a placeholder for "the desktop app decides", not a model id; naming the app is honest, guessing a model is not.
  if (!id) return t("usage.model.unrecorded");
  if (id === "gui") return t("usage.model.guiPlaceholder");
  for (const instance of instances) {
    const label = instance.models?.options?.find((option) => option.id === model)?.label;
    if (label) return label === id ? id : `${label} · ${id}`;
  }
  return id;
}

export function LiveBadge() {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-accent/12 px-2.5 py-1 text-[13px] font-medium text-accent" data-testid="trace-live">
      <span className="size-1.5 animate-pulse rounded-full bg-accent" />{t("trace.live")}
    </span>
  );
}

type StatItem = { label: string; value: string; tone?: "danger"; hint?: string; wrap?: boolean };

export function StatStrip({ items }: { items: StatItem[] }) {
  return (
    <dl className="grid grid-cols-3 sm:grid-cols-6">
      {items.map((item, index) => (
        <div
          key={item.label}
          className={cn("min-w-0 px-4 py-3.5 sm:px-5", index % 3 !== 0 && "border-l border-hairline/40", index >= 3 && "border-t border-hairline/40 sm:border-t-0", index === 3 && "sm:border-l")}
          title={item.hint}
        >
          <dt className="truncate text-[11px] font-medium uppercase tracking-[0.08em] text-ink-secondary">{item.label}</dt>
          <dd className={cn("mt-1 tabular-nums", item.wrap ? "break-words text-[15px] leading-snug sm:text-[16px]" : "truncate text-[20px] font-medium sm:text-[22px]", item.tone === "danger" ? "text-danger" : "text-ink")}>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * A period whose runs reported no tokens has no measured cost: printing "$0" there would read as "this was free",
 * so the figure is named as missing instead (the same rule the trace view uses for an unknown token count).
 */
export function spentCost(usd: number | null | undefined, tokens: number, usageStatus?: TraceRootSummary["usageStatus"], options: { estimated?: boolean; media?: boolean } = {}): string {
  // A call, a piece of speech or a picture is booked without tokens: real money, no token count. A $0 there is a price
  // multiplied by zero tokens, so it stays unnamed instead. A missing price is named unpriced, never drawn as free.
  if (hasFiniteCost(usd)) {
    if (usd > 0) return `${options.estimated ? "~" : ""}${formatCost(usd)}`;
    if (options.media || tokens > 0) return formatCost(usd);
  }
  if (options.media || tokens > 0) return t("usage.cost.unpriced");
  return usageStatus === "partial" || usageStatus === "unavailable" ? t("trace.partial") : "—";
}

/** What a cost figure is made of: locally estimated, provider-reported, or a mix. */
export function costBasis(costUsd: number | null | undefined, estimatedUsd: number | undefined): "estimated" | "mixed" | "reported" | "none" {
  const estimated = estimatedUsd ?? 0;
  if (!hasFiniteCost(costUsd) || costUsd <= 0 || estimated <= 0) return hasFiniteCost(costUsd) && costUsd > 0 ? "reported" : "none";
  return estimated >= costUsd - 1e-9 ? "estimated" : "mixed";
}

export function totalsStats(totals: TraceTotals & { usageStatus?: TraceRootSummary["usageStatus"]; media?: TraceMedia; timed?: boolean }, timeLabel: string): StatItem[] {
  const partial = totals.usageStatus === "partial" || totals.usageStatus === "unavailable";
  const basis = costBasis(totals.costUsd, totals.estimatedUsd);
  const media = totals.media;
  const hasPrice = hasFiniteCost(totals.costUsd) && totals.costUsd > 0;
  const costLabel = media ? t("trace.stat.cost")
    : basis === "estimated" ? t("trace.stat.costEstimated")
      : basis === "mixed" ? t("trace.stat.costMixed") : t("trace.stat.cost");
  const costHint = media
    ? (hasPrice ? (totals.estimatedUsd ? t("trace.media.estimatedHint") : t("usage.cost.note")) : t("trace.media.unpricedHint"))
    : basis === "estimated" || basis === "mixed" || (totals.unpriced ?? 0) > 0 ? t("usage.cost.note") : undefined;
  const cost: StatItem = {
    label: costLabel,
    value: spentCost(totals.costUsd, totals.tokens, totals.usageStatus, { estimated: basis === "estimated", media: Boolean(media) }),
    ...(costHint ? { hint: costHint } : {}),
  };
  // A picture/clip never reports tokens. Its own meter (pictures, requested seconds) takes the place of the token cell,
  // and its unpriced cost is a billing fact to settle, not an incomplete AI token report.
  const usage: StatItem = media ? {
    label: t("trace.media.usageLabel"), value: mediaUsageLine(media), wrap: true, hint: t("trace.media.unitsHint"),
  } : {
    label: t("trace.stat.tokens"), value: totals.tokens ? `${formatTokens(totals.tokens)}${partial ? "*" : ""}` : partial ? t("trace.partial") : "0",
    hint: t("trace.tokensHover", { input: formatTokens(totals.input), cached: formatTokens(totals.cachedInput), output: formatTokens(totals.output) }) +
      (partial ? `\n${t("trace.partialHint")}` : ""),
  };
  return [
    { label: timeLabel, value: media && totals.timed === false ? "—" : formatDuration(totals.durationMs) || "—" },
    cost,
    usage,
    { label: t("trace.stat.steps"), value: String(totals.steps) },
    { label: t("trace.stat.tools"), value: String(totals.tools) },
    { label: t("trace.stat.errors"), value: String(totals.errors), ...(totals.errors ? { tone: "danger" as const } : {}) },
  ];
}

function rowFailed(node: TraceNode): boolean {
  if (node.kind === "tool" || node.kind === "turn") return node.status === "error";
  return node.kind === "group" && node.errors > 0;
}

function tokenLine(node: TraceNode): string | null {
  if (node.kind === "turn" && node.media) {
    const lines = [mediaUsageLine(node.media)];
    if (node.media.legacy) lines.push(legacyHint(node.media, node.model));
    lines.push(t("trace.media.unitsHint"));
    return lines.join("\n");
  }
  const tokens = node.kind === "turn" || node.kind === "step" ? node.tokens : undefined;
  if (!tokens) return node.kind === "step" ? t("trace.partialHint") : null;
  const lines = [t("trace.tokensHover", { input: formatTokens(tokens.input), cached: formatTokens(tokens.cachedInput), output: formatTokens(tokens.output) })];
  if (tokens.cacheWrite) lines.push(t("trace.cacheWrite", { tokens: formatTokens(tokens.cacheWrite) }));
  if (tokens.reasoning) lines.push(t("trace.reasoning", { tokens: formatTokens(tokens.reasoning) }));
  const context = node.kind === "turn" || node.kind === "step" ? node : null;
  if (context?.contextTokens && context.contextWindow) {
    lines.push(t("trace.context", { tokens: formatTokens(context.contextTokens), window: formatTokens(context.contextWindow) }));
  }
  if (node.kind === "turn" && node.usageStatus !== "complete") lines.push(t("trace.partialHint"));
  return lines.join("\n");
}

/** Why an older picture/clip row cannot be read as recorded fact; the raw placeholder stays in the tooltip only. */
function legacyHint(media: TraceMedia, model: string): string {
  return media.legacy === "placeholder-model"
    ? t("trace.media.legacyPlaceholderHint", { model })
    : t("trace.media.legacyIncompleteHint");
}

function turnDetail(node: Extract<TraceNode, { kind: "turn" }>, models: readonly InstanceInfo[]): string {
  if (!node.media) return modelName(node.model, models);
  const parts = [mediaUsageLine(node.media)];
  if (node.media.legacy === "placeholder-model") parts.push(t("trace.media.legacyPlaceholder"));
  else parts.push(node.model.trim() ? modelName(node.model, models) : t("usage.model.unrecorded"));
  if (node.media.legacy && node.media.legacy !== "placeholder-model") parts.push(t("trace.media.legacyIncomplete"));
  return parts.join(" · ");
}

function RowName({ row, models }: { row: TraceRow; models: readonly InstanceInfo[] }) {
  const { state } = useStore();
  const catalog = useAppCards();
  const node = row.node;
  const failed = rowFailed(node);
  let icon: ReactNode;
  let name: string;
  let detail: string | undefined;
  switch (node.kind) {
    case "turn":
      icon = <TurnAvatar bot={state.bots.find((bot) => bot.id === node.botId)} name={node.botName} />;
      name = node.botName || t("trace.unknownBot");
      detail = turnDetail(node, models);
      break;
    case "step":
      icon = <StepIcon />;
      name = t("trace.step");
      detail = node.tokens ? t("trace.stepTokens", { tokens: formatTokens(node.tokens.output) }) : undefined;
      break;
    case "group":
      icon = <ToolIcon icon={node.icon} app={node.app} catalog={catalog} error={failed} />;
      name = groupLabel(node, appName(node.app, catalog));
      detail = node.errors ? t("trace.groupErrors", { count: String(node.errors) }) : undefined;
      break;
    default:
      icon = <ToolIcon icon={node.icon} app={node.app} catalog={catalog} error={failed} />;
      name = node.icon === "app" && node.app ? `${appName(node.app, catalog)} · ${toolLabel(node)}` : toolLabel(node);
      detail = failed && node.error ? node.error : node.status === "ended" ? t("trace.endedWithTurn") : node.detail;
  }
  return (
    <>
      {icon}
      <span className={cn("shrink-0 truncate text-[14px]", node.kind === "turn" ? "font-medium text-ink" : "text-ink", failed && "text-danger")}>{name}</span>
      {node.kind === "turn" && node.media && <span className="shrink-0 rounded bg-raised px-1.5 text-[11px] text-ink-secondary">{t("trace.media.badge")}</span>}
      {detail && <span title={node.kind === "turn" && node.media && node.media.legacy ? legacyHint(node.media, node.model) : detail} className={cn("min-w-0 truncate text-[13px]", failed ? "text-danger/80" : "text-ink-tertiary")}>{detail}</span>}
      {node.kind === "turn" && !node.timed && <span className="shrink-0 rounded bg-raised px-1.5 text-[11px] text-ink-secondary">{node.media ? t("trace.media.noTiming") : t("trace.notTimed")}</span>}
    </>
  );
}

function barClass(row: TraceRow): string {
  const node = row.node;
  if (rowFailed(node) && node.kind !== "turn" && node.kind !== "group") return "trace-bar trace-bar-error";
  if (node.kind === "turn") return cn("trace-bar trace-bar-span", node.running && "trace-bar-running", node.status === "error" && "trace-bar-span-error");
  if (node.kind === "group") return cn("trace-bar trace-bar-tool trace-bar-group", node.errors > 0 && "trace-bar-span-error");
  if (node.kind === "step") return cn("trace-bar trace-bar-step", node.running && "trace-bar-running");
  return cn("trace-bar trace-bar-tool", node.running && "trace-bar-running");
}

function Badge({ kind }: { kind: "slowest" | "costliest" }) {
  return (
    <span className={cn(
      "ml-2 rounded-md px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.06em]",
      kind === "slowest" ? "bg-warning/15 text-warning" : "bg-accent/12 text-accent",
    )}>{t(kind === "slowest" ? "trace.slowest" : "trace.costliest")}</span>
  );
}

/** Where a bar's label fits: after the bar, before it, or over its end. */
export function labelPlace(startPct: number, endPct: number, labelPx: number, trackPx: number): "after" | "before" | "inside" {
  const room = (pct: number) => (pct / 100) * trackPx;
  if (trackPx - room(endPct) >= labelPx + 12) return "after";
  if (room(startPct) >= labelPx + 12) return "before";
  return "inside";
}

const BADGE_PX = 112;
const CHAR_PX = 7.2;

function RowBar({ row, origin, axisMax, badges, now, trackPx }: {
  row: TraceRow; origin: number; axisMax: number; badges: { slowest?: string; costliest?: string }; now: number; trackPx: number;
}) {
  const node = row.node;
  const point = (node.kind === "turn" && !node.timed) || (node.kind === "tool" && node.endedAt === undefined && !node.running);
  const startPct = Math.max(0, Math.min(100, ((row.start - origin) / axisMax) * 100));
  const endPct = Math.max(startPct, Math.min(100, (((node.running ? now : row.end) - origin) / axisMax) * 100));
  const width = endPct - startPct;
  const label = [
    point ? null : formatDuration(row.durationMs),
    // Only real money is printed: a row whose price multiplied zero tokens would read as a $0 receipt.
    hasFiniteCost(row.costUsd) && row.costUsd > 0 ? `${node.kind === "turn" && node.costSource === "estimated" ? "~" : ""}${formatCost(row.costUsd)}` : null,
  ].filter(Boolean).join(" · ");
  const badgeCount = (badges.slowest === node.id ? 1 : 0) + (badges.costliest === node.id ? 1 : 0);
  const place = labelPlace(startPct, endPct, label.length * CHAR_PX + badgeCount * BADGE_PX, trackPx);
  const labelStyle: CSSProperties = place === "after" ? { left: `calc(${endPct}% + 8px)` }
    : place === "before" ? { right: `calc(${100 - startPct}% + 8px)` } : { right: `calc(${100 - endPct}% + 8px)` };
  return (
    <>
      {point
        ? <span className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[2px] bg-ink-tertiary" style={{ left: `${startPct}%` }} />
        : <span className={cn("absolute top-1/2 h-[18px] -translate-y-1/2 rounded-md", barClass(row))} style={{ left: `${startPct}%`, width: `max(${width}%, 3px)` }} />}
      <span className={cn("absolute top-1/2 flex -translate-y-1/2 items-center whitespace-nowrap text-[13px] tabular-nums", place === "inside" ? "text-ink" : "text-ink-secondary")} style={labelStyle}>
        {label}
        {badges.slowest === node.id && <Badge kind="slowest" />}
        {badges.costliest === node.id && <Badge kind="costliest" />}
      </span>
    </>
  );
}

/** The trace waterfall: a stat strip, then a collapsible span tree beside a time axis. */
export function TraceWaterfall({ detail, now, actions }: { detail: TraceDetail; now: number; actions?: ReactNode }) {
  const { state } = useStore();
  const [toggled, setToggled] = useState<ReadonlySet<string>>(() => new Set());
  const root = detail.root;
  const live = root.running;
  const rows = useMemo(() => traceRows(detail.turns, toggled, now), [detail, toggled, now]);
  const badges = useMemo(() => traceBadges(detail.turns, now), [detail, now]);
  const origin = root.startedAt;
  const span = Math.max((live ? now : root.endedAt) - origin, 1);
  const axis = timeAxis(span);
  const track = useRef<HTMLDivElement>(null);
  const [trackPx, setTrackPx] = useState(600);
  useEffect(() => {
    const node = track.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => { if (entry) setTrackPx(entry.contentRect.width); });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const nowPct = live ? ((now - origin) / axis.max) * 100 : null;
  const grid: CSSProperties = {
    backgroundImage: "linear-gradient(to right, color-mix(in srgb, var(--color-hairline) 55%, transparent) 1px, transparent 1px)",
    backgroundSize: `${100 / (axis.ticks.length - 1)}% 100%`,
  };
  const toggle = (id: string) => setToggled((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const title = root.media
    ? t(root.media.kind === "image" ? "trace.media.imageTitle" : "trace.media.videoTitle")
    : root.title || t(`trace.source.${root.source}`, { bot: root.bots[0]?.name ?? "" });

  return (
    <section className="overflow-hidden rounded-2xl border border-hairline/50 bg-card" data-testid="trace-waterfall" aria-label={t("trace.title")}>
      <header className="flex items-center gap-3 border-b border-hairline/40 px-5 py-4">
        <Sparkles size={16} className="shrink-0 text-accent" aria-hidden />
        <span className="shrink-0 text-[15px] font-semibold text-ink">{t("trace.title")}</span>
        <span className="min-w-0 flex-1 truncate text-[15px] text-ink-secondary" title={title}>{title}</span>
        {live && <LiveBadge />}
        {actions}
      </header>
      <StatStrip items={totalsStats(root, t("trace.stat.duration"))} />
      <p className="border-t border-hairline/30 px-5 py-2 text-[11px] leading-relaxed text-ink-tertiary" data-testid="trace-cost-note">{t("usage.cost.note")}</p>
      <div role="tree" aria-label={t("trace.spans")} className="border-t border-hairline/40">
        <div className="grid grid-cols-1 border-b border-hairline/40 sm:grid-cols-[minmax(220px,38%)_1fr]">
          <div className="hidden px-5 py-2.5 text-[11px] font-medium uppercase tracking-[0.08em] text-ink-secondary sm:block">{t("trace.span")}</div>
          <div ref={track} className="relative mx-4 h-9 sm:ml-0 sm:mr-6 sm:border-l sm:border-hairline/40">
            {axis.ticks.map((tick, index) => (
              <span
                key={tick}
                className={cn("absolute top-1/2 -translate-y-1/2 text-[12px] tabular-nums text-ink-tertiary", index === axis.ticks.length - 1 ? "-translate-x-full" : index > 0 && "-translate-x-1/2", index === 0 && "pl-2")}
                style={{ left: `${(tick / axis.max) * 100}%` }}
              >{formatTick(tick)}</span>
            ))}
            {nowPct !== null && <span className="absolute bottom-0 size-2 -translate-x-1/2 translate-y-1/2 rounded-full bg-accent" style={{ left: `${nowPct}%` }} />}
          </div>
        </div>
        <div className="py-1.5">
          {rows.map((row) => {
            const tokens = tokenLine(row.node);
            return (
              <div
                key={row.node.id}
                role="treeitem"
                aria-level={row.depth + 1}
                aria-expanded={row.expandable ? row.open : undefined}
                className="group grid grid-cols-1 hover:bg-raised/40 sm:grid-cols-[minmax(220px,38%)_1fr]"
                title={tokens ?? undefined}
                data-kind={row.node.kind}
              >
                <div className="flex h-9 min-w-0 items-center gap-2 pr-3" style={{ paddingLeft: 12 + row.depth * 18 }}>
                  {row.expandable ? (
                    <button
                      type="button"
                      onClick={() => toggle(row.node.id)}
                      className="flex size-5 shrink-0 items-center justify-center rounded text-ink-secondary hover:bg-raised hover:text-ink"
                      aria-label={t(row.open ? "trace.collapse" : "trace.expand")}
                    >
                      {row.open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    </button>
                  ) : <span className="w-5 shrink-0" />}
                  <RowName row={row} models={state.instances} />
                  {rowFailed(row.node) && row.node.kind === "turn" && <X size={13} className="shrink-0 text-danger" aria-label={t("trace.failed")} />}
                </div>
                <div className="relative mx-4 h-7 sm:ml-0 sm:mr-6 sm:h-9 sm:border-l sm:border-hairline/40" style={grid}>
                  <RowBar row={row} origin={origin} axisMax={axis.max} badges={badges} now={now} trackPx={trackPx} />
                  {nowPct !== null && <span className="absolute inset-y-0 w-px bg-accent/70" style={{ left: `${nowPct}%` }} />}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
