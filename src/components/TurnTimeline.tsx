// The chat's turn timeline card: one compact status line under a reply (icon, title, real progress bar, count,
// chevron) that opens into the turn's real steps. Replaces the old orange text block for partly done turns.
import { useId, useState } from "react";
import { ChevronDown, CircleAlert, CircleCheck, CircleX, LoaderCircle, RefreshCw } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { formatElapsed } from "@/lib/working-time";
import {
  failingStep, timelineStatus, timelineStatusKey, summarizeTimeline, progressText,
  type TimelineStatus, type TimelineStep, type TimelineStepStatus, type TimelineSummary,
} from "@/lib/turn-timeline";


const CARD_TONES: Record<TimelineStatus, { border: string; icon: string; chip: string; retry: string }> = {
  partial: { border: "border-warning/25", icon: "text-warning", chip: "bg-warning/15 text-warning", retry: "border-warning/30 text-warning hover:bg-warning/15" },
  success: { border: "border-success/25", icon: "text-success", chip: "bg-success/15 text-success", retry: "border-hairline text-ink-secondary hover:bg-raised" },
  failed: { border: "border-danger/30", icon: "text-danger", chip: "bg-danger/15 text-danger", retry: "border-danger/30 text-danger hover:bg-danger/15" },
  running: { border: "border-sky-500/25", icon: "text-sky-500", chip: "bg-sky-500/15 text-sky-500", retry: "border-hairline text-ink-secondary hover:bg-raised" },
};

const STEP_TONES: Record<TimelineStepStatus, { glyph: string; dot: string; name: string; result: string; spin?: boolean }> = {
  success: { glyph: "✓", dot: "bg-success/15 text-success ring-success/30", name: "text-ink", result: "text-ink-secondary" },
  failed: { glyph: "!", dot: "bg-danger/15 text-danger ring-danger/40", name: "text-danger", result: "text-danger" },
  rejected: { glyph: "⊘", dot: "bg-warning/15 text-warning ring-warning/40", name: "text-warning", result: "text-warning" },
  running: { glyph: "◌", dot: "bg-sky-500/15 text-sky-500 ring-sky-500/30", name: "text-ink", result: "text-sky-500", spin: true },
  unverified: { glyph: "◌", dot: "bg-ink/[0.04] text-ink-tertiary ring-hairline", name: "text-ink-secondary", result: "text-ink-tertiary" },
};

const STEP_RESULT_KEYS: Record<TimelineStepStatus, "chat.timeline.step.done" | "chat.timeline.step.failed" | "chat.timeline.step.rejected" | "chat.timeline.step.running" | "chat.timeline.step.unverified"> = {
  success: "chat.timeline.step.done",
  failed: "chat.timeline.step.failed",
  rejected: "chat.timeline.step.rejected",
  running: "chat.timeline.step.running",
  unverified: "chat.timeline.step.unverified",
};

const BAR_SEGMENTS: ReadonlyArray<{ count: keyof Pick<TimelineSummary, "succeeded" | "rejected" | "failed" | "running" | "unverified">; fill: string; pulse?: boolean }> = [
  { count: "succeeded", fill: "bg-success" },
  { count: "rejected", fill: "bg-warning" },
  { count: "failed", fill: "bg-danger" },
  { count: "running", fill: "bg-sky-400", pulse: true },
  { count: "unverified", fill: "bg-ink-tertiary/50" },
];

/** Real elapsed time for a step, only when a real measurement exists. */
export function stepDurationLabel(durationMs: number | undefined): string | undefined {
  if (typeof durationMs !== "number" || !Number.isFinite(durationMs) || durationMs < 0) return undefined;
  return durationMs >= 1_000 ? formatElapsed(durationMs) : `${Math.round(durationMs)}ms`;
}

export interface TurnTimelineProps {
  steps: readonly TimelineStep[];
  /** A reply came back and a step did not finish: the card stays amber, whatever the steps add up to. */
  partial?: boolean;
  /** Retry of the whole turn, offered at the foot of the opened timeline. */
  onRetry?: () => void;
  /** A real turn title, when the caller has one. Otherwise the failed step's real tool name titles the card. */
  title?: string;
  defaultOpen?: boolean;
  className?: string;
}

/** One compact turn status card with an expandable, inline, accessible step timeline. */
export function TurnTimeline({ steps, partial = false, onRetry, title, defaultOpen = false, className }: TurnTimelineProps) {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();
  const summary = summarizeTimeline(steps);
  const status = timelineStatus(summary, { partial });
  const tone = CARD_TONES[status];
  const count = progressText(summary);
  const statusWord = t(timelineStatusKey(status));
  const stopped = failingStep(steps);
  // Only a real tool call (or a caller-supplied title) titles the card; a generic runtime cause falls back to the status word.
  const realTitle = title ?? (stopped?.toolName ? stopped.name : undefined);
  const shownTitle = realTitle ?? statusWord;
  const showStateChip = Boolean(realTitle) && realTitle !== statusWord;
  const Icon = status === "success" ? CircleCheck : status === "failed" ? CircleX : status === "partial" ? CircleAlert : LoaderCircle;
  const action = t(open ? "chat.timeline.hideSteps" : "chat.timeline.showSteps");
  const announcement = partial ? t("chat.timeline.announce", { done: summary.succeeded, total: summary.total, percent: summary.percent }) : `${statusWord} · ${count}`;
  return (
    <div data-testid="turn-timeline-row" className={cn("flex w-full justify-start", className)}>
      <div data-testid="turn-timeline" data-status={status} className={cn("w-full max-w-[min(28rem,100%)] overflow-hidden rounded-xl border bg-card text-ink shadow-sm", tone.border)}>
        <button
          type="button"
          data-testid="turn-timeline-toggle"
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={t("chat.timeline.toggle", { title: shownTitle, status: statusWord, progress: count, action })}
          onClick={() => setOpen((value) => !value)}
          className="group/timeline flex w-full items-center gap-2 px-3 py-2 text-left outline-none transition-colors hover:bg-raised/60 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
        >
          <Icon size={15} aria-hidden="true" data-testid="turn-timeline-icon" className={cn("shrink-0", tone.icon, status === "running" && "motion-safe:animate-spin")} />
          <span className="flex min-w-0 flex-1 items-center gap-1.5">
            <span className="min-w-0 truncate text-[13px] font-medium leading-5 text-ink" title={realTitle ?? undefined}>{shownTitle}</span>
            {showStateChip && <span data-testid="turn-timeline-state" className={cn("shrink-0 rounded-full px-1.5 py-px text-[10px] font-semibold leading-4", tone.chip)}>{statusWord}</span>}
          </span>
          <span
            role="progressbar"
            data-testid="turn-timeline-progress"
            aria-label={t("chat.timeline.progressLabel")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={summary.percent}
            aria-valuetext={count}
            className="flex h-1.5 w-16 shrink-0 items-stretch overflow-hidden rounded-full bg-inset ring-1 ring-inset ring-hairline/50 sm:w-24"
          >
            {summary.total > 0 && BAR_SEGMENTS.map(({ count: key, fill, pulse }) => {
              const amount = summary[key];
              return amount > 0 ? (
                <span
                  key={key}
                  aria-hidden="true"
                  data-segment={key === "succeeded" ? "success" : key}
                  className={cn("h-full min-w-0", fill, pulse && "motion-safe:animate-pulse")}
                  style={{ width: `${(amount / summary.total) * 100}%` }}
                />
              ) : null;
            })}
          </span>
          <span data-testid="turn-timeline-count" className="shrink-0 whitespace-nowrap text-[11.5px] font-medium leading-4 tabular-nums text-ink-secondary">{count}</span>
          <ChevronDown size={14} aria-hidden="true" className={cn("shrink-0 text-ink-tertiary transition-transform duration-150", open && "rotate-180")} />
        </button>
        {open && (
          <div id={panelId} role="region" aria-label={t("chat.timeline.region")} data-testid="turn-timeline-panel" className="border-t border-hairline/60 px-3 pb-3 pt-2.5">
            {partial && <p data-testid="turn-timeline-note" className="mb-2 text-[11.5px] leading-4 text-ink-secondary">{t("chat.timeline.partialNote")}</p>}
            <ol aria-label={t("chat.timeline.stepsLabel")} className="m-0 flex list-none flex-col p-0">
              {steps.map((step, index) => <TimelineStepRow key={step.id} step={step} index={index} total={steps.length} />)}
            </ol>
            {onRetry && (
              <div className="mt-2 flex justify-end">
                <button type="button" data-testid="turn-timeline-retry" onClick={onRetry} className={cn("ui-button ui-button-md rounded-full bg-transparent", tone.retry)}>
                  <RefreshCw size={12} aria-hidden="true" /> {t("chat.retry")}
                </button>
              </div>
            )}
          </div>
        )}
        <span role="status" aria-live="polite" aria-atomic="true" data-testid="turn-timeline-live" className="sr-only">{announcement}</span>
      </div>
    </div>
  );
}

function TimelineStepRow({ step, index, total }: { step: TimelineStep; index: number; total: number }) {
  const tone = STEP_TONES[step.status];
  const duration = stepDurationLabel(step.durationMs);
  const highlight = step.status === "failed" ? "bg-danger/[0.07] ring-1 ring-inset ring-danger/25" : step.status === "rejected" ? "bg-warning/[0.07] ring-1 ring-inset ring-warning/25" : undefined;
  return (
    <li data-testid="turn-timeline-step" data-step-status={step.status} className={cn("relative -mx-2 flex gap-2.5 rounded-lg px-2 py-1.5", highlight)}>
      <span className="relative flex w-[18px] shrink-0 flex-col items-center">
        <span aria-hidden="true" data-testid="turn-timeline-dot" className={cn("relative z-[1] grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full text-[11px] font-bold leading-none ring-1", tone.dot, tone.spin && "motion-safe:animate-spin")}>{tone.glyph}</span>
        {index < total - 1 && <span aria-hidden="true" data-testid="turn-timeline-connector" className="absolute left-1/2 top-[20px] bottom-[-15px] w-px -translate-x-1/2 bg-hairline/80" />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-x-2">
          <span className={cn("min-w-0 break-words text-[12.5px] font-medium leading-[18px]", tone.name)}>{step.name}</span>
          {step.toolName && step.toolName !== step.name && <span data-testid="turn-timeline-tool-name" className="hidden min-w-0 truncate font-mono text-[10.5px] leading-4 text-ink-tertiary sm:inline" title={step.toolName}>{step.toolName}</span>}
          {duration && <span data-testid="turn-timeline-duration" className="ml-auto shrink-0 text-[11px] tabular-nums leading-4 text-ink-tertiary">{duration}</span>}
        </div>
        <p data-testid="turn-timeline-result" className={cn("mt-0.5 break-words text-[11.5px] leading-4", tone.result)}>{step.result ?? t(STEP_RESULT_KEYS[step.status])}</p>
        {step.detail && (
          <p data-testid="turn-timeline-detail" className={cn("mt-1.5 break-words rounded-lg border px-2 py-1.5 text-[11.5px] leading-relaxed text-ink-secondary", step.status === "rejected" ? "border-warning/20 bg-warning/[0.06]" : "border-danger/20 bg-danger/[0.06]")}>{step.detail}</p>
        )}
      </div>
    </li>
  );
}
