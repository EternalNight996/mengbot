import { useState } from "react";
import { ChevronDown, Loader2, Sparkles } from "lucide-react";
import { api, useStore, type Bot } from "@/state/store";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import type { LocaleKey } from "@/locales";
import type { AutoAssignCandidateView, ModelAssignment } from "../../shared/auto-assign";

const COST_LABEL: Record<AutoAssignCandidateView["costTier"], LocaleKey> = {
  free: "autoAssign.costFree",
  subscription: "autoAssign.costSubscription",
  metered: "autoAssign.costMetered",
};

const QUALITY_LABEL: Record<AutoAssignCandidateView["capabilityTier"], LocaleKey> = {
  high: "autoAssign.qualityHigh",
  medium: "autoAssign.qualityMedium",
  any: "autoAssign.qualityAny",
};

/** Machine tokens from the assignment explainer, in the person's language. */
const REASON_LABEL: Record<string, LocaleKey> = {
  "cost:free": "autoAssign.reason.costFree",
  "cost:subscription": "autoAssign.reason.costSubscription",
  "cost:metered": "autoAssign.reason.costMetered",
  balanced: "autoAssign.reason.balanced",
  "demoted:latency": "autoAssign.reason.demotedLatency",
  "demoted:failure-rate": "autoAssign.reason.demotedFailureRate",
  "last-resort:failure": "autoAssign.reason.lastResortFailure",
  "demoted:low-balance": "autoAssign.reason.demotedLowBalance",
  "demoted:provider-share": "autoAssign.reason.demotedProviderShare",
  "demoted:model-share": "autoAssign.reason.demotedModelShare",
  "last-resort:latency": "autoAssign.reason.lastResortLatency",
  "last-resort:timeout": "autoAssign.reason.lastResortTimeout",
  "no-available-target": "autoAssign.reason.noTarget",
};

/** Why the assignment fell back to the default model, in the person's language. */
const FALLBACK_REASON_LABEL: Record<string, LocaleKey> = {
  exception: "autoAssign.fallbackReason.exception",
  "invalid-selection": "autoAssign.fallbackReason.invalidSelection",
  "no-available-target": "autoAssign.fallbackReason.noAvailableTarget",
};

const EXCLUSION_LABEL: Record<string, LocaleKey> = {
  disabled: "autoAssign.exclude.disabled",
  hidden: "autoAssign.exclude.hidden",
  "not-available": "autoAssign.exclude.notAvailable",
  "not-authenticated": "autoAssign.exclude.notAuthenticated",
  "free-fallback": "autoAssign.exclude.freeFallback",
  "circuit-open": "autoAssign.exclude.circuitOpen",
  "capability-below-floor": "autoAssign.exclude.capabilityBelowFloor",
  "subscription-quota-exhausted": "autoAssign.exclude.subscriptionQuotaExhausted",
  "free-quota-exhausted": "autoAssign.exclude.freeQuotaExhausted",
};

function label(map: Record<string, LocaleKey>, token: string): string {
  const key = map[token];
  return key ? t(key) : token;
}

function isWarning(token: string): boolean {
  return token.startsWith("demoted:") || token.startsWith("last-resort:");
}

function candidateKey(candidate: AutoAssignCandidateView): string {
  return `${candidate.instanceId}/${candidate.model}`;
}

function sameModel(bot: Bot, candidate: AutoAssignCandidateView): boolean {
  return bot.modelSelection.instanceId === candidate.instanceId && bot.modelSelection.model === candidate.model;
}

function costLabel(candidate: AutoAssignCandidateView): string {
  if (candidate.costTier !== "metered") return t(COST_LABEL[candidate.costTier]);
  if (candidate.unitTaskCostUsd === null) return t("autoAssign.costUnknown");
  const digits = candidate.unitTaskCostUsd > 0 && candidate.unitTaskCostUsd < 0.01 ? 4 : 2;
  return t("autoAssign.costMetered", { cost: `$${candidate.unitTaskCostUsd.toFixed(digits)}` });
}

/** The explainer behind a new employee's model: which rules picked it, every candidate's score, and what was excluded. */
export function AutoAssignExplanation({ bot, className }: { bot: Bot; className?: string }) {
  const { state, dispatch } = useStore();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const assignment: ModelAssignment | undefined = bot.modelAssignment;
  if (!assignment) return null;
  const top = assignment.candidates[0];
  const fallbackReason = assignment.fallbackReason;
  const fellBack = Boolean(fallbackReason) || assignment.noAvailableTarget;
  // A hand-picked model makes the old explanation history, not the reason for what runs now. A fallback still does:
  // the default model that runs is the point of the note, even when it is not the top candidate.
  if (!fallbackReason && !assignment.noAvailableTarget && (!top || !sameModel(bot, top))) return null;

  const nameOf = (instanceId: string) =>
    state.instances.find((instance) => instance.instanceId === instanceId)?.displayName ?? instanceId;
  const modelOf = (candidate: AutoAssignCandidateView) => {
    const instance = state.instances.find((entry) => entry.instanceId === candidate.instanceId);
    return instance?.models.options.find((option) => option.id === candidate.model)?.label ?? candidate.model;
  };

  const switchTo = async (candidate: AutoAssignCandidateView) => {
    const key = candidateKey(candidate);
    if (busy) return;
    setBusy(key);
    setError("");
    try {
      const result = await api<{ bot: Bot }>(`/api/bots/${encodeURIComponent(bot.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ modelSelection: { instanceId: candidate.instanceId, model: candidate.model } }),
      });
      // The assignment no longer explains this model: drop it here and let the server do the same.
      dispatch({ type: "botPatched", bot: { ...result.bot, modelAssignment: undefined } });
    } catch (cause) {
      setError(t("autoAssign.switchFailed", { error: cause instanceof Error ? cause.message : String(cause) }));
    } finally {
      setBusy(null);
    }
  };

  const selected = top;
  return (
    <section
      data-auto-assign
      className={cn(
        "rounded-xl border p-4 text-left",
        fellBack ? "border-warning/40 bg-warning/10" : "border-hairline/40 bg-card",
        className,
      )}
    >
      <div className="flex items-center gap-2 text-[15px] font-medium text-ink">
        <Sparkles size={16} className={cn("shrink-0", fellBack ? "text-warning" : "text-accent")} />
        {t("autoAssign.title")}
      </div>

      {fallbackReason && (
        <p data-auto-assign-fallback={fallbackReason} className="mt-1.5 text-[13px] leading-relaxed text-ink">
          <span className="font-medium">{t("autoAssign.fallbackLabel")}</span>
          <span className="text-ink-secondary"> · {label(FALLBACK_REASON_LABEL, fallbackReason)}</span>
        </p>
      )}

      {assignment.noAvailableTarget && (
        <p className="mt-1.5 text-[13px] leading-relaxed text-ink-secondary">{t("autoAssign.noTarget")}</p>
      )}

      {!fallbackReason && selected && (
        <p className="mt-1 text-[13px] leading-relaxed text-ink-secondary">
          {t("autoAssign.autoChosen", { model: modelOf(selected), provider: nameOf(selected.instanceId) })}
        </p>
      )}

      {!fallbackReason && selected && assignment.assignmentReason.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {assignment.assignmentReason.map((reason) => (
            <span key={reason} className="rounded-full border border-accent-border/40 bg-accent/[0.08] px-2 py-0.5 text-[11px] text-ink">
              {label(REASON_LABEL, reason)}
            </span>
          ))}
        </div>
      )}

      {!fallbackReason && assignment.candidates.length > 0 && (
        <div className="mt-3">
          <div className="text-[12px] font-medium uppercase tracking-wide text-ink-tertiary">{t("autoAssign.candidates")}</div>
          <ol className="mt-1.5 divide-y divide-hairline/30">
            {assignment.candidates.map((candidate, index) => {
              const current = sameModel(bot, candidate);
              const key = candidateKey(candidate);
              return (
                <li key={key} data-auto-assign-candidate={key} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2">
                  <span className="w-6 shrink-0 text-[12px] tabular-nums text-ink-tertiary">#{index + 1}</span>
                  <span className="flex min-w-0 flex-1 basis-40 flex-col">
                    <span className="truncate text-[13px] text-ink">
                      {modelOf(candidate)}
                      <span className="text-ink-secondary"> · {nameOf(candidate.instanceId)}</span>
                    </span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-tertiary">
                      <span>{t(QUALITY_LABEL[candidate.capabilityTier])}</span>
                      <span aria-hidden="true">·</span>
                      <span>{costLabel(candidate)}</span>
                      {candidate.latencyP50Ms !== null && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{t("autoAssign.latency", { seconds: (candidate.latencyP50Ms / 1000).toFixed(1) })}</span>
                        </>
                      )}
                      {candidate.failureRate !== null && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{t("autoAssign.failureRate", { percent: String(Math.round(candidate.failureRate * 100)) })}</span>
                        </>
                      )}
                    </span>
                    {(candidate.demoted || candidate.reasons.some(isWarning)) && (
                      <span className="mt-1 flex flex-wrap gap-1">
                        {candidate.reasons.filter(isWarning).map((reason) => (
                          <span key={reason} className="rounded bg-warning/10 px-1.5 py-0.5 text-[11px] text-warning">
                            {label(REASON_LABEL, reason)}
                          </span>
                        ))}
                        {candidate.demoted && !candidate.reasons.some(isWarning) && (
                          <span className="rounded bg-warning/10 px-1.5 py-0.5 text-[11px] text-warning">{t("autoAssign.demoted")}</span>
                        )}
                      </span>
                    )}
                  </span>
                  {current ? (
                    <span className="shrink-0 rounded-full bg-success/10 px-2 py-0.5 text-[11px] text-success">{t("autoAssign.current")}</span>
                  ) : (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void switchTo(candidate)}
                      className="ui-button shrink-0 disabled:cursor-wait disabled:opacity-50"
                    >
                      {busy === key ? <Loader2 size={13} className="animate-spin" /> : null}
                      {busy === key ? t("autoAssign.switching") : t("autoAssign.switch")}
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      )}

      {assignment.excluded.length > 0 && (
        <details className="group mt-2 border-t border-hairline/30 pt-2">
          <summary className="flex cursor-pointer items-center gap-1 text-[12px] text-ink-secondary">
            <ChevronDown size={13} className="transition-transform group-open:rotate-180" />
            {t("autoAssign.excluded", { count: String(assignment.excluded.length) })}
          </summary>
          <ul className="mt-1.5 space-y-1">
            {assignment.excluded.map((entry) => (
              <li key={`${entry.instanceId}/${entry.model ?? "*"}`} className="text-[12px] leading-relaxed text-ink-secondary">
                <span className="text-ink">{nameOf(entry.instanceId)}{entry.model ? ` · ${entry.model}` : ""}</span>
                {": "}
                {entry.reasons.map((reason) => label(EXCLUSION_LABEL, reason)).join("；")}
              </li>
            ))}
          </ul>
        </details>
      )}

      {error && <p role="alert" className="mt-2 text-[12px] text-danger">{error}</p>}
    </section>
  );
}
