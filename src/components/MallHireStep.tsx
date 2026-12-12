// 三入口共用的商城检索面板：输入岗位名/职责，自动检索内置模板与市场，按 exact / approx / none / offline
// 四态展示。面板只负责检索和选择；创建动作由入口自己执行，硬门槛状态通过 onGate 回传。
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Loader2, Search, ShoppingBag, UserRound, Users } from "lucide-react";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { openExternalLink } from "@/lib/app-links";
import {
  searchMallHire,
  type MallHireCandidate,
  type MallHireGate,
  type MallHireMatch,
  type MallHireResult,
} from "@/lib/mall-hire";
import { cn } from "@/lib/cn";

const KIND_KEYS: Record<string, LocaleKey> = {
  employee: "mallHire.kind.employee",
  staff: "mallHire.kind.staff",
  teams: "mallHire.kind.teams",
  workflows: "mallHire.kind.workflows",
  skills: "mallHire.kind.skills",
  apps: "mallHire.kind.apps",
  mcp: "mallHire.kind.mcp",
};

function CandidateGlyph({ candidate }: { candidate: MallHireCandidate }) {
  const icon = candidate.kind === "teams" || candidate.kind === "workflows"
    ? <Users size={17} aria-hidden="true" />
    : candidate.install === "market-template"
      ? <ShoppingBag size={17} aria-hidden="true" />
      : <UserRound size={17} aria-hidden="true" />;
  return <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-raised text-ink-secondary">{icon}</span>;
}

function installLabel(candidate: MallHireCandidate): string {
  if (candidate.install === "builtin-bot" || candidate.install === "builtin-team") return t("mallHire.install.builtin");
  return candidate.entry.installUrl ? t("mallHire.install.market") : t("mallHire.install.detail");
}

function CandidateCard({ match, tone, busy, onExact, onApprox, onDetails }: {
  match: MallHireMatch;
  tone: "exact" | "approx";
  busy: boolean;
  onExact: (match: MallHireMatch) => void;
  onApprox: (match: MallHireMatch) => void;
  onDetails: (match: MallHireMatch) => void;
}) {
  const { candidate } = match;
  const kind = KIND_KEYS[candidate.kind] ?? "mallHire.kind.employee";
  return <article data-mall-hire={candidate.key} data-mall-state={tone}
    className="flex flex-col gap-2 rounded-xl border border-hairline/40 bg-card px-3 py-3">
    <div className="flex items-start gap-2.5">
      <CandidateGlyph candidate={candidate} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <h5 className="min-w-0 break-words text-[13px] font-medium text-ink">{candidate.name}</h5>
          <span className={cn("rounded-full px-1.5 py-0.5 text-[10px] font-medium",
            tone === "exact" ? "bg-accent/15 text-accent-text" : "bg-raised text-ink-secondary")}>
            {t(tone === "exact" ? "mallHire.exactBadge" : "mallHire.approxBadge")}
          </span>
          <span className="text-[11px] text-ink-tertiary">{t(kind)}</span>
        </div>
        {candidate.title && candidate.title !== candidate.name && <p className="mt-0.5 line-clamp-1 text-[12px] text-ink-secondary">{candidate.title}</p>}
        {candidate.description && <p className="mt-1 line-clamp-2 text-[12px] leading-[1.45] text-ink-secondary">{candidate.description}</p>}
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-ink-tertiary">
          <span>{t("mallHire.source", { source: candidate.install === "market-template" ? (candidate.source || t("mallHire.source.market")) : t("mallHire.source.builtin") })}</span>
          <span aria-hidden="true">·</span>
          <span>{installLabel(candidate)}</span>
        </p>
      </div>
    </div>
    <div className="flex flex-wrap items-center justify-end gap-2">
      {candidate.install === "market-template" && candidate.entry.detailUrl && <button type="button" onClick={() => onDetails(match)}
        className="flex items-center gap-0.5 rounded-md px-2 py-1 text-[12px] text-ink-secondary hover:bg-control hover:text-ink">
        {t("mallHire.details")}<ArrowUpRight size={12} aria-hidden="true" />
      </button>}
      {tone === "exact"
        ? <button type="button" disabled={busy} onClick={() => onExact(match)}
          className="rounded-lg bg-accent px-3 py-1.5 text-[12px] font-medium text-white hover:brightness-110 disabled:opacity-60">
          {busy ? t("mallHire.adding") : t("mallHire.add")}
        </button>
        : <button type="button" disabled={busy} onClick={() => onApprox(match)}
          className="rounded-lg bg-control px-3 py-1.5 text-[12px] font-medium text-ink hover:bg-raised-hover disabled:opacity-60">
          {busy ? t("mallHire.adding") : t("mallHire.useAsDraft")}
        </button>}
    </div>
  </article>;
}

export function MallHireStep({ query, onQueryChange, onGate, onExact, onApprox, onSelfBuild, compact = false, autoSearch = true }: {
  /** The words searched for; the parent keeps it so it can seed it from the role name or a ready template. */
  query: string;
  onQueryChange: (value: string) => void;
  onGate: (gate: MallHireGate) => void;
  onExact: (match: MallHireMatch) => Promise<void> | void;
  onApprox: (match: MallHireMatch) => Promise<void> | void;
  onSelfBuild?: () => void;
  compact?: boolean;
  autoSearch?: boolean;
}) {
  const [result, setResult] = useState<MallHireResult | null>(null);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [skipped, setSkipped] = useState(false);
  const requestRef = useRef(0);
  const gateRef = useRef(onGate);
  gateRef.current = onGate;
  const trimmed = query.trim();

  useEffect(() => {
    if (!autoSearch) return;
    if (trimmed.length < 2) {
      setResult(null);
      setSearching(false);
      setSkipped(false);
      gateRef.current("idle");
      return;
    }
    if (skipped) return;
    const request = ++requestRef.current;
    setError("");
    setSearching(true);
    gateRef.current("searching");
    const timer = setTimeout(() => {
      void searchMallHire(trimmed).then((answer) => {
        if (request !== requestRef.current) return;
        setResult(answer);
        setSearching(false);
        gateRef.current("ready");
      }).catch(() => {
        if (request !== requestRef.current) return;
        setResult({ query: trimmed, state: "offline", exact: [], approx: [], offlineReason: "unreachable" });
        setSearching(false);
        gateRef.current("ready");
      });
    }, 400);
    return () => clearTimeout(timer);
  }, [trimmed, retry, skipped, autoSearch]);

  // A new query reopens the gate: the previous search no longer describes this role.
  useEffect(() => {
    setSkipped(false);
  }, [trimmed]);

  const selfBuild = () => {
    setSkipped(true);
    gateRef.current("skipped");
    onSelfBuild?.();
  };

  const runExact = async (match: MallHireMatch) => {
    setBusy(match.candidate.key);
    setError("");
    try {
      await onExact(match);
    } catch (cause) {
      setError(t("mallHire.addFailed", { reason: cause instanceof Error ? cause.message : String(cause) }));
    } finally {
      setBusy(null);
    }
  };

  const runApprox = async (match: MallHireMatch) => {
    setBusy(match.candidate.key);
    setError("");
    try {
      await onApprox(match);
    } catch (cause) {
      setError(t("mallHire.addFailed", { reason: cause instanceof Error ? cause.message : String(cause) }));
    } finally {
      setBusy(null);
    }
  };

  const details = (match: MallHireMatch) => {
    if (match.candidate.install !== "market-template") return;
    void openExternalLink(match.candidate.entry.detailUrl);
  };

  const show = result && result.query === trimmed ? result : null;
  const localMatches = show && show.state === "offline" ? show : null;
  return <section data-mall-hire-step className={cn("rounded-xl border border-hairline/40 bg-raised/20", compact ? "px-3 py-2.5" : "px-3.5 py-3")}>
    <div className="flex items-center gap-2">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-raised text-ink-secondary"><Search size={15} aria-hidden="true" /></span>
      <div className="min-w-0 flex-1">
        <h3 className="text-[13px] font-medium text-ink">{t("mallHire.title")}</h3>
        <p className="text-[11px] leading-[1.4] text-ink-tertiary">{t("mallHire.intro")}</p>
      </div>
      {skipped && <span className="shrink-0 rounded-full bg-raised px-2 py-0.5 text-[11px] text-ink-secondary">{t("mallHire.selfBuildChosen")}</span>}
    </div>
    <label className="mt-2.5 block">
      <span className="sr-only">{t("mallHire.queryLabel")}</span>
      <input value={query} maxLength={120} onChange={(event) => onQueryChange(event.target.value)}
        placeholder={t("mallHire.placeholder")} data-mall-hire-query
        className="w-full rounded-lg border border-hairline/40 bg-inset px-3 py-2 text-[13px] text-ink placeholder:text-ink-tertiary focus:outline-none focus:ring-2 focus:ring-accent/40" />
    </label>

    {searching && <p role="status" className="mt-2 flex items-center gap-1.5 text-[12px] text-ink-secondary">
      <Loader2 size={13} className="animate-spin" aria-hidden="true" />{t("mallHire.searching")}
    </p>}

    {!searching && show?.state === "offline" && <div data-mall-offline className="mt-2.5 rounded-lg bg-warning/10 px-3 py-2 text-[12px] text-ink-secondary">
      <p className="font-medium text-ink">{t("mallHire.offlineTitle")}</p>
      <p className="mt-0.5 leading-[1.45]">{t("mallHire.offlineBody")}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" onClick={() => setRetry((value) => value + 1)}
          className="rounded-md bg-control px-2.5 py-1 text-[12px] text-ink hover:bg-raised-hover">{t("mallHire.retry")}</button>
        <button type="button" onClick={selfBuild}
          className="rounded-md bg-accent px-2.5 py-1 text-[12px] font-medium text-white hover:brightness-110">{t("mallHire.selfBuild")}</button>
      </div>
    </div>}

    {!searching && show && show.state === "none" && <div data-mall-none className="mt-2.5 rounded-lg bg-card px-3 py-2 text-[12px] text-ink-secondary">
      <p className="font-medium text-ink">{t("mallHire.noneTitle")}</p>
      <p className="mt-0.5 leading-[1.45]">{t("mallHire.noneBody")}</p>
      <button type="button" onClick={selfBuild}
        className="mt-2 rounded-md bg-accent px-2.5 py-1 text-[12px] font-medium text-white hover:brightness-110">{t("mallHire.selfBuild")}</button>
    </div>}

    {!searching && show && show.state !== "none" && show.exact.length > 0 && <div data-mall-exact className="mt-3">
      <p className="mb-1.5 text-[11px] font-medium text-ink-secondary">{t("mallHire.exactTitle")}</p>
      <div className="space-y-2">{show.exact.map((match) => <CandidateCard key={match.candidate.key} match={match} tone="exact"
        busy={busy === match.candidate.key} onExact={(value) => void runExact(value)} onApprox={(value) => void runApprox(value)} onDetails={details} />)}</div>
    </div>}

    {!searching && show && show.state !== "none" && show.state !== "offline" && show.approx.length > 0 && <div data-mall-approx className="mt-3">
      <p className="mb-1.5 text-[11px] font-medium text-ink-secondary">{t("mallHire.approxTitle")}</p>
      <div className="space-y-2">{show.approx.map((match) => <CandidateCard key={match.candidate.key} match={match} tone="approx"
        busy={busy === match.candidate.key} onExact={(value) => void runExact(value)} onApprox={(value) => void runApprox(value)} onDetails={details} />)}</div>
    </div>}

    {!searching && localMatches && (localMatches.exact.length > 0 || localMatches.approx.length > 0) && <div className="mt-3">
      <p className="mb-1.5 text-[11px] font-medium text-ink-secondary">{t("mallHire.localFallback")}</p>
      <div className="space-y-2">
        {localMatches.exact.map((match) => <CandidateCard key={match.candidate.key} match={match} tone="exact"
          busy={busy === match.candidate.key} onExact={(value) => void runExact(value)} onApprox={(value) => void runApprox(value)} onDetails={details} />)}
        {localMatches.approx.map((match) => <CandidateCard key={match.candidate.key} match={match} tone="approx"
          busy={busy === match.candidate.key} onExact={(value) => void runExact(value)} onApprox={(value) => void runApprox(value)} onDetails={details} />)}
      </div>
    </div>}

    {!searching && !show && trimmed.length >= 2 && <p className="mt-2 text-[12px] text-ink-secondary">{t("mallHire.readyToSearch")}</p>}
    {!searching && trimmed.length < 2 && <p className="mt-2 text-[11px] leading-[1.4] text-ink-tertiary">{t("mallHire.needWords")}</p>}

    {error && <p role="alert" className="mt-2 text-[12px] text-danger">{error}</p>}
    {!skipped && trimmed.length >= 2 && !searching && <button type="button" onClick={selfBuild}
      className="mt-2 text-[12px] text-ink-secondary underline-offset-2 hover:text-ink hover:underline">{t("mallHire.nothingFits")}</button>}
  </section>;
}
