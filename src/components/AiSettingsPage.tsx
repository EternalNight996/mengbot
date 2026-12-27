import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Check, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, Image as ImageIcon, KeyRound, LockKeyhole,
  MessageSquare, Mic, Monitor, Phone, RefreshCw, ScanSearch, Settings2, ShieldCheck, Sparkles, Video, Volume2,
} from "lucide-react";

import { api, useStore, type ConfigStatus } from "@/state/store";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import type { AggregateUsage } from "@/lib/aggregate-quota";
import { remainingCny } from "@/lib/aggregate-quota";
import type { AiCapabilityChoice, AiCapabilityId, AiSettingsView } from "../../shared/ai-settings";
import type { LiveUseCaseView } from "../../shared/live-call-wire";
import {
  CAPABILITY_DESCRIPTION_KEY, CAPABILITY_LABEL_KEY, CAPABILITY_ORDER, aggregateUsableCapabilities, aggregateCanTakeover,
  capabilityModels, catalogRows, choiceForMode, modelGroups, normalizeAiCatalog, normalizeAiSettingsView, pickerOptions, purposeGroups, resolveAiSelection, takeoverOffPatch,
  type AiCatalogModel, type AiCatalogResponse, type AiModelSource, type ModelAvailability, type ResolvedAiSelection,
} from "@/lib/ai-capabilities";
import { displayedCapabilityModel, type CapabilityModelDisplay } from "@/lib/ai-capability-display";
import { botSelectionForModel, planGlobalApply } from "@/lib/ai-global-apply";
import { ownModelOptions } from "@/lib/own-model-options";
import { MODEL_TYPES_CHANGED_EVENT } from "@/lib/model-types";
import { ClaudeMark, CodexMark, DeepSeekMark, GrokMark, KimiMark, QwenMark } from "./ProviderIcons";
import { OwnModelProviders } from "./own/OwnModelProviders";
import { UnifiedModelRegistryPanel } from "./own/UnifiedModelRegistryPanel";
import { ImageModelSettings } from "./ImageModelSettings";
import { VideoModelSettings } from "./VideoModelSettings";
import { DecisionModelSettings } from "./DecisionModelSettings";
import { LiveProviderSettings } from "./LiveProviderSettings";
import { KeysPage } from "./keys/KeysPage";
import { AggregateQuotaCard } from "./keys/AggregateQuotaCard";
import { MengBotAccountCard } from "./keys/MengBotAccountCard";
import { openKeySettings, useKeyFocus } from "./keys/key-focus";
import { SettingsGroup, Switch } from "./SettingsPrimitives";
import { useMengBotAccount } from "@/hooks/use-mengbot-account";
import { summarizeOwnProviders } from "@/lib/own-provider-directory";
import { useSpeechRouting } from "@/lib/speech-routing";
import { SpeechRoutingSummary } from "./SpeechRoutingSummary";

type AiView = "home" | "mengbot" | "own" | { capability: AiCapabilityId };

const CARD = "rounded-xl bg-card max-md:rounded-2xl in-data-[settings-look=simple]:rounded-[12px] in-data-[settings-look=simple]:border-[0.5px] in-data-[settings-look=simple]:border-(--settings-edge) in-data-[settings-look=simple]:bg-menu";

/** No aggregate shelf at all; used while signed out instead of the compiled fallback list. */
const EMPTY_CATALOG: AiCatalogResponse = {
  origin: "aggregate",
  capabilities: { chat: [], image: [], video: [], call: [], tts: [], asr: [], judge: [] },
  recent: [],
};

/**
 * Drop every aggregate row from a catalogue already on screen, keeping only the person's own
 * providers (and never the app-managed MengBot account instance, which is account data too).
 * Used the moment the account leaves "connected" and whenever the gateway refuses the credential.
 */
function ownOnlyCatalog(catalog: AiCatalogResponse | null | undefined): AiCatalogResponse {
  const normalized = normalizeAiCatalog(catalog);
  if (!normalized) return EMPTY_CATALOG;
  const own = (list: readonly AiCatalogModel[] | undefined) => (list ?? []).filter((entry) =>
    entry.source === "own" && entry.provider !== "mengbotAccount" && !entry.id.startsWith("own:mengbotAccount/"));
  return {
    origin: normalized.origin,
    capabilities: {
      chat: own(normalized.capabilities.chat),
      image: own(normalized.capabilities.image),
      video: own(normalized.capabilities.video),
      call: own(normalized.capabilities.call),
      tts: own(normalized.capabilities.tts),
      asr: own(normalized.capabilities.asr),
      judge: own(normalized.capabilities.judge),
    },
    recent: [],
  };
}

function CapabilityIcon({ capability, size = 18 }: { capability: AiCapabilityId; size?: number }) {
  const Icon = capability === "chat" ? MessageSquare : capability === "image" ? ImageIcon : capability === "video" ? Video : capability === "call" ? Phone
    : capability === "tts" ? Volume2 : capability === "asr" ? Mic : ScanSearch;
  return <Icon size={size} aria-hidden="true" />;
}

/** A clickable settings row. The whole row is one button so the card and its chevron share a hit area. */
function AiCard({ icon, title, subtitle, right, locked, onClick, children }: {
  icon: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  right?: ReactNode;
  locked?: boolean;
  onClick: () => void;
  children?: ReactNode;
}) {
  return (
    <div data-ai-card className={cn(CARD, "overflow-hidden", locked && "opacity-70")}>
      <button type="button" onClick={onClick} className="flex w-full cursor-pointer items-center gap-4 px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus/60">
        <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-[11px] border border-hairline/50 bg-raised text-ink-secondary">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 text-[14.5px] font-semibold leading-5 text-ink">{title}</span>
          {subtitle && <span className="mt-0.5 block truncate text-[12.5px] leading-[18px] text-ink-secondary">{subtitle}</span>}
        </span>
        <span className="flex shrink-0 items-center gap-2">{right}<ChevronRight size={17} aria-hidden="true" className="text-ink-tertiary" /></span>
      </button>
      {children}
    </div>
  );
}

function Badge({ tone, children }: { tone: "auto" | "fixed" | "warn" | "plain"; children: ReactNode }) {
  return <span data-ai-badge={tone} className={cn(
    "rounded-full border px-2 py-0.5 text-[11.5px] leading-4",
    tone === "auto" && "border-accent/35 bg-accent/10 text-accent-text",
    tone === "fixed" && "border-success/30 bg-success/10 text-success",
    tone === "warn" && "border-warning/30 bg-warning/10 text-warning",
    tone === "plain" && "border-hairline/50 bg-raised text-ink-secondary",
  )}>{children}</span>;
}

/** The source, in the words of the picker's own group titles: one vocabulary for the heading and the places a model
 *  is reported (the effective line, the detail rows). Rows under a group heading do not repeat it. */
function sourceOf(model: ModelAvailability | undefined): string {
  if (!model) return "";
  return t(model.source === "mengbot" ? "settings.ai.source.mengbot"
    : model.source === "subscription" ? "settings.ai.source.subscription"
      : "settings.ai.source.own");
}

function nameOf(model: ModelAvailability | undefined): string {
  if (!model) return t("settings.ai.noModel");
  return model.labelKey ? t(model.labelKey) : model.label;
}

/**
 * What a row says when nothing answers. “The model you picked is off” is a different sentence from
 * “nothing here works”: the first points at one choice, the second at the capability itself.
 */
function stateText(shown: CapabilityModelDisplay): string {
  if (shown.model) return "";
  return shown.state === "pinned-unavailable" ? t("settings.ai.selectedUnavailable") : t("settings.ai.noModel");
}

function reasonOf(selection: ResolvedAiSelection): string {
  return t(selection.reason === "auto-mengbot" ? "settings.ai.reason.auto.mengbot"
    : selection.reason === "auto-own" ? "settings.ai.reason.auto.own"
      : selection.reason === "fixed" ? "settings.ai.reason.fixed"
        : selection.reason === "unknown-fixed" ? "settings.ai.reason.unknown"
          : "settings.ai.reason.none");
}

function noteOf(model: ModelAvailability): string {
  if (model.note === "upstream-off") return model.upstreamReason?.trim() || t("settings.ai.upstreamOff");
  if (model.note === "plan-off") return t("settings.ai.planOff");
  if (model.note === "balance") return t("settings.ai.balanceUnknown");
  if (model.note === "not-connected") return t("settings.ai.notConnected");
  if (model.note === "unknown-fixed") return t("settings.ai.modelUnavailable");
  return t("settings.ai.unconnected");
}

function serverReason(reason: string): string {
  const map: Record<string, string> = {
    "takeover-mengbot": "settings.ai.reason.auto.mengbot",
    "takeover-fallback": "settings.ai.reason.auto.own",
    "own-auto": "settings.ai.reason.auto.own",
    fixed: "settings.ai.reason.fixed",
    "no-gateway": "settings.ai.reason.none",
    "no-model": "settings.ai.reason.none",
    "fixed-unavailable": "settings.ai.modelUnavailable",
    "not-wired": "settings.ai.modelNotWired",
  };
  return t((map[reason] ?? "settings.ai.reason.none") as never);
}

/** The vendor's own mark when we have one, the capability's icon otherwise: a row names its maker. */
export function VendorMark({ vendor, size = 13, fallback }: { vendor?: string; size?: number; fallback: ReactNode }) {
  const name = (vendor ?? "").toLowerCase();
  if (name.includes("deepseek")) return <DeepSeekMark size={size} />;
  if (name.includes("moonshot") || name.includes("kimi")) return <KimiMark size={size} />;
  if (name.includes("qwen") || name.includes("alibaba")) return <QwenMark size={size} />;
  if (name.includes("anthropic") || name.includes("claude")) return <ClaudeMark size={size} />;
  if (name.includes("openai")) return <CodexMark size={size} />;
  if (name.includes("xai") || name.includes("grok")) return <GrokMark size={size} />;
  return <>{fallback}</>;
}

/** The heading's own words for a source: the group title carries it, so the rows underneath never repeat it. */
function groupTitle(source: AiModelSource): string {
  return t(source === "mengbot" ? "settings.ai.group.aggregate"
    : source === "subscription" ? "settings.ai.group.subscription"
      : "settings.ai.group.own");
}

/** What a row says under its name: the price the gateway reported, or "usage-based" for a model nobody priced.
 *  A row that reports neither a price nor a tier shows nothing rather than an invented number. */
function priceOf(model: ModelAvailability): string {
  if (model.priceLabel) return model.priceLabel;
  return model.source === "own" ? t("settings.ai.priceByUse") : "";
}

/** The model dropdown of one capability: exported so a test can drive it without the whole page. */
export function ModelSelect({ capability, value, options, onChange, liveUseCases = [], actionBrainModel, onActionBrainModelChange }: {
  capability: AiCapabilityId;
  value: string;
  options: ModelAvailability[];
  onChange: (value: string) => void;
  /** Call capability only: gateway desktop-control use case so all three realtime groups show in one picker. */
  liveUseCases?: readonly LiveUseCaseView[];
  actionBrainModel?: string;
  onActionBrainModelChange?: (model: string) => void;
}) {
  const [open, setOpen] = useState(false);
  // Closed by default: a model whose upstream is not open yet is findable, never a silent choice.
  const [showClosed, setShowClosed] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  // A fixed choice that cannot answer is not shown as selected: the control reads Automatic
  // (recommended) until the stale pin is repaired, never as an unavailable legacy model name.
  const current = options.find((model) => model.id === value && model.connected);
  const label = current ? nameOf(current) : t("settings.ai.auto");
  // Only rows that can really answer are choices. Each source is one labelled section and the title carries the source,
  // so the rows underneath hold a model name and its price and nothing repeated.
  const { selectable, upstreamClosed } = pickerOptions(options);
  const sections = modelGroups(selectable);
  const actionUseCase = capability === "call"
    ? liveUseCases.find((group) => group.id === "voice_assistant_desktop_control" || group.kind === "voice_assistant_with_action_models")
    : undefined;
  const option = (model: ModelAvailability, recommended: boolean) => {
    const price = priceOf(model);
    return (
    <button key={model.id} type="button" role="option" aria-selected={value === model.id} data-ai-option={model.id}
      onClick={() => { onChange(model.id); setOpen(false); }}
      className={cn("flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-raised", value === model.id && "bg-accent/10")}>
      <span className="grid size-6 shrink-0 place-items-center rounded-md bg-raised text-ink-secondary">
        <VendorMark vendor={model.vendor} size={13} fallback={<CapabilityIcon capability={capability} size={13} />} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12px] text-ink">{nameOf(model)}</span>
        <span className="mt-0.5 flex items-center gap-1.5 overflow-hidden">
          {recommended && <span className="shrink-0 rounded-full bg-accent/10 px-1.5 py-0 text-[10px] text-accent-text">推荐👍</span>}
          {model.source === "mengbot" && model.readiness?.state === "verified" && model.readiness.applicable !== false && model.readiness.source !== "not_applicable" && (
            <span data-ai-readiness="verified" className="shrink-0 rounded-full bg-success/10 px-1.5 py-0 text-[10px] text-success">实测可用</span>
          )}
          {model.source === "mengbot" && model.readiness?.state === "unknown" && model.readiness.applicable !== false && model.readiness.source !== "not_applicable" && (
            <span data-ai-readiness="unknown" className="shrink-0 rounded-full bg-raised px-1.5 py-0 text-[10px] text-ink-tertiary">尚未实测</span>
          )}
          {price && <span className="truncate text-[10.5px] text-ink-tertiary">{price}</span>}
        </span>
      </span>
      {value === model.id && <Check size={13} aria-hidden="true" className="shrink-0 text-accent-text" />}
    </button>
    );
  };
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  return (
    <div ref={root} className="relative mt-1.5">
      <button
        type="button"
        aria-label={`${t(CAPABILITY_LABEL_KEY[capability])} · ${t("settings.ai.how")}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        data-ai-aggregate-model={capability}
        onClick={() => setOpen((next) => !next)}
        className="flex w-full items-center justify-between gap-2 rounded-lg border border-hairline/50 bg-card px-2.5 py-1.5 text-left text-[12px] text-ink transition-colors hover:border-accent/40 hover:bg-raised"
      >
        <span className="min-w-0 truncate">{label}</span>
        <ChevronDown size={13} aria-hidden="true" className={cn("shrink-0 text-ink-tertiary transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div role="listbox" aria-label={t(CAPABILITY_LABEL_KEY[capability])} style={{ backgroundColor: "var(--color-app)" }} className="absolute inset-x-0 z-[80] mt-1.5 max-h-72 overflow-auto rounded-xl border border-hairline/60 p-1 shadow-[0_18px_50px_rgba(0,0,0,.45)] ring-1 ring-black/20">
          <button type="button" role="option" aria-selected={value === "auto"} onClick={() => { onChange("auto"); setOpen(false); }}
            className={cn("flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] transition-colors hover:bg-raised", value === "auto" && "bg-accent/10 text-accent-text")}>
            <span className="grid size-6 shrink-0 place-items-center rounded-md bg-raised text-[10px] font-semibold text-ink-tertiary">★</span>
            <span className="min-w-0 flex-1 truncate">{t("settings.ai.auto")}</span>
            {value === "auto" && <Check size={13} aria-hidden="true" />}
          </button>
          {sections.map((section, sectionIndex) => (
            <div key={section.source} data-ai-option-section={section.source}
              className={cn("mt-1 border-t border-hairline/40 pt-1", sectionIndex === 0 && "mt-0")}>
              <div className="flex items-center justify-between gap-2 px-2.5 pb-0.5 pt-1 text-[10.5px] font-medium text-ink-tertiary">
                <span className="min-w-0 truncate">{groupTitle(section.source)}</span>
                <span className="shrink-0 tabular-nums">
                  {section.source === "own" && <span className="me-2 font-normal">{t("settings.ai.group.ownHint")}</span>}
                  {section.models.length}
                </span>
              </div>
              {capability === "call" && section.source === "mengbot" && section.models.some((model) => model.purposeLabel) ? (
                purposeGroups(section.models).map((group) => (
                  <div key={group.purpose || "other"} data-ai-purpose-section={group.purpose || "other"}>
                    {group.label && <div className="px-2.5 pb-0.5 pt-1 text-[10.5px] font-medium text-ink-tertiary">{group.label}</div>}
                    {group.models.map((model) => option(model, model.readiness?.state === "verified" && model.readiness.applicable !== false && model.readiness.source !== "not_applicable"))}
                  </div>
                ))
              ) : section.models.map((model, index) => option(model, section.source === "mengbot"
                ? model.readiness?.state === "verified" && model.readiness.applicable !== false && model.readiness.source !== "not_applicable"
                : index === 0))}
            </div>
          ))}
          {actionUseCase && actionUseCase.models.length > 0 && (
            <div data-ai-option-section="voice_assistant_desktop_control" className="mt-1 border-t border-hairline/40 pt-1">
              <div className="flex items-center justify-between gap-2 px-2.5 pb-0.5 pt-1 text-[10.5px] font-medium text-ink-tertiary">
                <span className="min-w-0 truncate">{actionUseCase.title}</span><span className="shrink-0 tabular-nums">{actionUseCase.models.length}</span>
              </div>
              {actionUseCase.models.map((model) => (
                <button key={model.model} type="button" role="option" aria-selected={actionBrainModel === model.model} data-ai-action-model={model.model}
                  disabled={!model.available || !onActionBrainModelChange}
                  onClick={() => { onActionBrainModelChange?.(model.model); setOpen(false); }}
                  className={cn("flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-raised disabled:opacity-50", actionBrainModel === model.model && "bg-accent/10")}>
                  <span className="grid size-6 shrink-0 place-items-center rounded-md bg-raised text-ink-secondary"><Monitor size={13} aria-hidden="true" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] text-ink">{model.label ?? model.model}</span>
                    <span className="mt-0.5 block truncate text-[10.5px] text-ink-tertiary">{model.available ? (model.price ?? "") : (model.reason ?? "当前不可用")}</span>
                  </span>
                  {actionBrainModel === model.model && <Check size={13} aria-hidden="true" className="shrink-0 text-accent-text" />}
                </button>
              ))}
              <div className="px-2.5 pb-1 pt-0.5 text-[10.5px] leading-4 text-ink-tertiary">语音助手切到桌面控制时由该模型规划操作，不直接接听实时语音。</div>
            </div>
          )}
          {selectable.length === 0 && !actionUseCase && <p className="px-3 py-2 text-[11.5px] text-ink-tertiary">{t("settings.ai.noAggregate")}</p>}
          {upstreamClosed.length > 0 && (
            <div className="mt-1 border-t border-hairline/40 pt-1">
              <button type="button" data-ai-unavailable-group="" aria-expanded={showClosed}
                onClick={() => setShowClosed((next) => !next)}
                className="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-[11px] text-ink-tertiary transition-colors hover:bg-raised">
                <ChevronDown size={12} aria-hidden="true" className={cn("transition-transform", showClosed && "rotate-180")} />
                {t("settings.ai.unavailableGroup", { count: String(upstreamClosed.length) })}
              </button>
              {showClosed && upstreamClosed.map((model) => (
                <div key={model.id} data-ai-model-closed={model.id} aria-disabled="true"
                  className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 opacity-55">
                  <span className="grid size-6 shrink-0 place-items-center rounded-md bg-raised text-ink-tertiary">
                    <VendorMark vendor={model.vendor} size={13} fallback={<CapabilityIcon capability={capability} size={13} />} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] text-ink-secondary">{nameOf(model)}</span>
                    <span className="block truncate text-[10.5px] text-ink-tertiary">{noteOf(model)}</span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function AiSettingsPage() {
const { state, dispatch, flushBotPatches } = useStore();
const speechRouting = useSpeechRouting(state.config);
  const config = state.config;
  const [view, setView] = useState<AiView>("home");
  const [usage, setUsage] = useState<AggregateUsage | null>(null);
  const [usageUnreachable, setUsageUnreachable] = useState(false);
  const [catalog, setCatalog] = useState<AiCatalogResponse | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [otherKeysOpen, setOtherKeysOpen] = useState(false);
  const [forceConfirm, setForceConfirm] = useState(false);
  // The model name while the “apply to every bot” confirmation is open, null when it is closed.
  const [applyConfirm, setApplyConfirm] = useState<string | null>(null);
  const accountInstanceRepair = useRef(false);
  const migrationStarted = useRef(false);
  const keyFocus = useKeyFocus();
  // One live view of the desktop account bridge. Besides drawing the card, this is how the page
  // hears connect / signOut / refresh / main-pushed state changes even while the card is not mounted.
  const account = useMengBotAccount(typeof window === "undefined" ? undefined : window.ogb?.mengbotAccount, config?.mengbotAccount);
  // Every aggregate request belongs to a generation. Signing out (or any account transition) opens a
  // new one, so a slow answer from the previous session can never write the old models/balance back.
  const generation = useRef(0);
  const usageRef = useRef<AggregateUsage | null>(null);
  // Bumped whenever a usage answer is applied; lets the zero-repair effect retry after a resync
  // invalidated its save, without retrying a failed save against the same answer.
  const usageEpoch = useRef(0);
  const accountSnapshotSeen = useRef<unknown>(undefined);
  const configAccountSeen = useRef<boolean | null>(null);

  // New tts/asr slots win. An older response that only knows `voice` is folded once: tts inherits it, asr starts automatic.
  const normalizedAi = config?.ai ? normalizeAiSettingsView(config.ai) : null;
  const ai: AiSettingsView = normalizedAi
    ? {
      ...normalizedAi,
      caps: normalizedAi.caps ?? {},
      // A server older than these fields omits them; every row reads them, so they are never left undefined.
      capsBeforeForce: normalizedAi.capsBeforeForce ?? {},
      assigned: normalizedAi.assigned ?? {},
      disabled: normalizedAi.disabled ?? [],
      advanced: normalizedAi.advanced ?? { reasoning: "auto", fallbackOrder: ["mengbot", "own", "error"] },
      revision: normalizedAi.revision ?? 0,
    }
    : {
      takeover: false, clientHosted: false, forceTakeover: false, selfModelsEnabled: true, caps: {}, capsBeforeForce: {}, assigned: {}, disabled: [], advanced: { reasoning: "auto", fallbackOrder: ["mengbot", "own", "error"] }, migrationVersion: 0, revision: 0,
    };

  const configAccountConnected = config?.mengbotAccount?.connected === true;
  const accountStatus = account.state?.status ?? null;
  // The bridge knows the live state first (a revoked token can still sit in an old config status).
  // Without a desktop bridge the server's said-connected flag is all there is.
  const accountConnected = accountStatus !== null ? accountStatus === "connected" : configAccountConnected;
  const manualUsage = usage?.source === "manual";
  // Account-sourced numbers are only believable while the account is connected. A manually saved
  // gateway key is its own credential and stays usable with the MengBot account signed out.
  const trustedUsage = usage && (accountConnected || manualUsage) ? usage : null;
  const usableCapabilities = useMemo(() => aggregateUsableCapabilities(trustedUsage), [trustedUsage]);
  const usableCaps = usableCapabilities.length;
  const aggregateHealthy = usableCaps > 0;
  const aggregateConnected = trustedUsage?.configured === true || accountConnected;
  // Never fall back to the compiled aggregate list while the account/gateway is not proving a shelf.
  const catalogAllowed = trustedUsage ? trustedUsage.configured === true && trustedUsage.failure === null : accountConnected;
  const visibleCatalog = useMemo(
    () => (catalogAllowed ? catalog : catalog ? ownOnlyCatalog(catalog) : EMPTY_CATALOG),
    [catalog, catalogAllowed],
  );
  // Only what the live gateway can really answer may light up as taken over.
  const takeoverActive = ai.takeover && aggregateHealthy;
  const forceActive = takeoverActive && ai.forceTakeover;

  const reloadConfig = useCallback(async () => {
    const issued = generation.current;
    const next = await Promise.resolve(api<ConfigStatus>("/api/config"));
    if (issued !== generation.current) return undefined;
    if (next) dispatch({ type: "configStatus", config: next });
    return next;
  }, [dispatch]);

  const ensureAccountInstance = useCallback(async () => {
    const account = config?.mengbotAccount;
    if (account?.connected !== true) return;
    if (accountInstanceRepair.current) return;
    accountInstanceRepair.current = true;
    try {
      await Promise.resolve(api("/api/config", {
        method: "PUT",
        body: JSON.stringify({
          instances: {
            mengbotAccount: {
              driver: "openai-compat",
              displayName: "MengBot 账号",
              access: "api",
              enabled: true,
              config: {
                url: account.baseUrl?.trim() || "https://apikey.mengbot.com.cn/api/v1",
                apiKeyEnv: "MB_ACCOUNT_TOKEN",
                exclusiveKeyEnv: true,
              },
            },
          },
        }),
      }));
      await reloadConfig();
    } catch {
      accountInstanceRepair.current = false;
      // The force resolver will fall back to the normal selection if this repair is refused.
    }
  }, [config?.mengbotAccount, reloadConfig]);

  const loadUsage = useCallback(async () => {
    const issued = generation.current;
    setUsageUnreachable(false);
    try {
      const next = await Promise.resolve(api<AggregateUsage>("/api/aggregate/usage"));
      if (issued !== generation.current) return null;
      if (next) {
        usageRef.current = next;
        usageEpoch.current += 1;
        setUsage(next);
      }
      return next ?? null;
    } catch {
      if (issued === generation.current) setUsageUnreachable(true);
      return null;
    }
  }, []);

  const loadCatalog = useCallback(async (force = false) => {
    const issued = generation.current;
    try {
      const raw = await Promise.resolve(api<AiCatalogResponse>("/api/ai-models", force ? { headers: { "x-mengbot-refresh": "1" } } : undefined));
      if (issued !== generation.current) return null;
      // Old servers nest read-aloud and voice-input under `voice`; everything above reads canonical tts/asr shelves.
      const next = normalizeAiCatalog(raw);
      if (next) setCatalog(next);
      return next;
    } catch {
      return null;
    }
  }, []);

  /**
   * Account state changed: open a new request generation, drop account-derived state at once when
   * the account is no longer connected (a still-valid manual gateway key keeps its data), then ask
   * usage, models and config again. Every answer from an older generation is ignored by the loaders.
   */
  const resyncAggregate = useCallback((dropAccountData: boolean) => {
    generation.current += 1;
    if (dropAccountData) {
      if (usageRef.current?.source !== "manual") {
        usageRef.current = null;
        setUsage(null);
        setUsageUnreachable(false);
        setCatalog((current) => ownOnlyCatalog(current));
      }
      setForceConfirm(false);
    }
    void loadUsage();
    void loadCatalog();
    void reloadConfig().catch(() => {});
  }, [loadCatalog, loadUsage, reloadConfig]);

  const refreshModels = useCallback(async () => {
    setBusy("models");
    const issued = generation.current;
    try {
      await loadCatalog(true);
      await loadUsage();
      if (issued !== generation.current) return;
      await reloadConfig();
      if (issued === generation.current) setNote(t("settings.ai.modelsFetched"));
    } finally {
      setBusy(null);
    }
  }, [loadCatalog, loadUsage, reloadConfig]);

  useEffect(() => { void loadUsage(); void loadCatalog(); }, [loadUsage, loadCatalog]);

  // A model type saved in Settings moves its own-provider row between the chat and call shelves of
  // `/api/ai-models`. Reload the catalogue, otherwise the old shelf would keep offering it until refresh.
  useEffect(() => {
    const reload = () => { void loadCatalog(); };
    window.addEventListener(MODEL_TYPES_CHANGED_EVENT, reload);
    return () => window.removeEventListener(MODEL_TYPES_CHANGED_EVENT, reload);
  }, [loadCatalog]);

  // Bridge pushes cover the card's own connect / signOut / refresh as well as changes made from
  // elsewhere. A new snapshot always resyncs; leaving "connected" clears before anything refetches.
  useEffect(() => {
    const snapshot = account.state;
    if (!snapshot || snapshot === accountSnapshotSeen.current) return;
    accountSnapshotSeen.current = snapshot;
    resyncAggregate(snapshot.status !== "connected");
  }, [account.state, resyncAggregate]);

  // Browser tab / plain config reload path: if the server-reported connection flips without a bridge
  // snapshot, treat it as the same transition. Initial mount is already covered above.
  useEffect(() => {
    const previous = configAccountSeen.current;
    configAccountSeen.current = configAccountConnected;
    if (previous === null || previous === configAccountConnected) return;
    resyncAggregate(!configAccountConnected);
  }, [configAccountConnected, resyncAggregate]);

  // Older accounts connected before the aggregate instance existed need it before force takeover
  // can point chat at MengBot. A stale force flag on a zero-capability gateway must not run this.
  useEffect(() => { if (forceActive) void ensureAccountInstance(); }, [forceActive, ensureAccountInstance]);

  // The first open on an older workspace migrates the old picks into `ai` once. The server writes
  // config.json.ai-migration-*.bak before touching the file, and the call is a no-op after that.
  useEffect(() => {
    if (!config) return;
    if (config.ai?.migrationVersion) return;
    if (migrationStarted.current) return;
    migrationStarted.current = true;
    void Promise.resolve(api("/api/ai-settings/migrate", { method: "POST" }))
      .then(() => reloadConfig())
      .catch(() => { migrationStarted.current = false; });
  }, [config, reloadConfig]);

  // A key row opened from a capability's “set up” starts on the self-configured page; the key row
  // then lands itself and lights up.
  useEffect(() => {
    if (keyFocus) {
      setView("own");
      setOtherKeysOpen(true);
    }
  }, [keyFocus]);

  useEffect(() => {
    if (!note) return;
    const timer = window.setTimeout(() => setNote(null), 3200);
    return () => window.clearTimeout(timer);
  }, [note]);

  const saveAi = useCallback(async (patch: Partial<AiSettingsView>, message?: string) => {
    const issued = generation.current;
    setBusy("save");
    try {
      const next = await Promise.resolve(api<ConfigStatus>("/api/config", {
        method: "PUT",
        body: JSON.stringify({ ai: { ...patch, revision: ai.revision } }),
      }));
      // A response that was already on the wire when the account signed out describes the old
      // session; the resync that followed owns the screen now.
      if (issued !== generation.current) return undefined;
      if (next) dispatch({ type: "configStatus", config: next });
      if (message) setNote(message);
      return next;
    } catch (cause) {
      const messageText = cause instanceof Error ? cause.message : String(cause);
      setNote(/revision|another window/i.test(messageText) ? t("settings.ai.revisionConflict") : t("settings.ai.error.save"));
      await reloadConfig().catch(() => {});
      return undefined;
    } finally {
      setBusy(null);
    }
  }, [ai.revision, dispatch, reloadConfig]);

  // Own models this computer can really run right now, each typed by the server. Chat rows join
  // conversation and realtime rows join calls; capabilityModels selects the rows for each capability.
  const ownModels = useMemo(() => ownModelOptions(state.instances), [state.instances]);

  const modelFor = useCallback((capability: AiCapabilityId) => {
    // The own providers this computer can run join the aggregate shelf, so a capability can be pinned
    // to one of them even while MengBot handles the rest.
    const models = capabilityModels(capability, config, trustedUsage, visibleCatalog, ownModels, speechRouting);
    return { models, selection: resolveAiSelection(capability, ai.caps[capability], models) };
  }, [config, trustedUsage, visibleCatalog, ownModels, ai.caps, speechRouting]);
  // A stale fixed choice whose model cannot answer must not win the row. When the capability has a usable
  // automatic model (for example the aggregate picture models), rewrite that one capability to automatic.
  // The row then reads Automatic (recommended) and really runs that choice; a capability with nothing usable
  // stays untouched so its unavailable warning remains honest.
  const stalePinnedRepair = useMemo(() => {
    // Before both live answers land every aggregate row looks offline; never rewrite a pin from that half-loaded view.
    if (usage === null || catalog === null) return null;
    let caps: AiSettingsView["caps"] | null = null;
    const stale: string[] = [];
    for (const capability of CAPABILITY_ORDER) {
      const choice = ai.caps[capability];
      if (choice?.mode !== "fixed" || !choice.modelId) continue;
      const { models, selection } = modelFor(capability);
      if (selection.status !== "unavailable" || !models.some((model) => model.connected)) continue;
      caps = caps ?? { ...ai.caps };
      caps[capability] = choiceForMode(capability, "auto");
      stale.push(`${capability}:${choice.modelId}`);
    }
    return caps ? { caps, signature: stale.join("|") } : null;
  }, [ai.caps, catalog, modelFor, usage]);
  // “Apply to every bot” works on the language model, the one capability a bot's own model selection
  // is about. The plan names the engine selection and the bots that would really change.
  const globalApply = useMemo(() => {
    const modelId = ai.caps.chat?.mode === "fixed" ? ai.caps.chat.modelId : undefined;
    const picked = modelId ? modelFor("chat").models.find((model) => model.id === modelId) : undefined;
    // Unknown-but-routable aggregate rows may be chosen deliberately by the person; degraded or
    // unavailable rows must never be written to bots or offered by "apply to every bot".
    const readinessBlocks = picked?.readiness !== undefined && picked.readiness.applicable !== false && picked.readiness.source !== "not_applicable"
      && (picked.readiness.state === "degraded" || picked.readiness.state === "unavailable");
    const eligible = Boolean(picked?.connected) && !readinessBlocks;
    return planGlobalApply({ modelId, instances: state.instances, bots: state.bots, eligible });
  }, [ai.caps.chat, modelFor, state.instances, state.bots]);
  const globalApplyReason = useMemo(() => {
    if (ai.caps.chat?.mode !== "fixed" || globalApply.target) return '';
    const picked = modelFor("chat").models.find((model) => model.id === ai.caps.chat?.modelId);
    return picked && !picked.connected ? noteOf(picked) : '';
  }, [ai.caps.chat, globalApply.target, modelFor]);

  const updateCap = useCallback(async (capability: AiCapabilityId, choice: AiCapabilityChoice, message: string) => {
    if (capability === "chat" && choice.mode === "fixed" && choice.modelId) {
      const picked = modelFor("chat").models.find((model) => model.id === choice.modelId);
      const unavailable = picked?.readiness !== undefined && picked.readiness.applicable !== false && picked.readiness.source !== "not_applicable"
        && (picked.readiness.state === "degraded" || picked.readiness.state === "unavailable");
      if (!picked?.connected || unavailable) {
        setNote(picked ? noteOf(picked) : t("settings.ai.modelUnavailable"));
        return;
      }
    }
    // Only a takeover the live gateway can actually serve is persisted as on; a stale flag is not
    // carried forward by an unrelated capability edit.
    // A hand-picked model also replaces what takeover had assigned to this capability, so the row
    // shows and runs the person's choice while the other capabilities keep theirs.
    const assigned = { ...ai.assigned };
    delete assigned[capability];
    await saveAi({ takeover: takeoverActive, caps: { ...ai.caps, [capability]: choice }, assigned }, message);
    // Language model: a fixed choice also becomes the chat default, so "pin it here" is visible in the
    // model switcher and in new turns instead of staying a settings-only flag.
    if (capability !== "chat" || choice.mode !== "fixed" || !choice.modelId) return;
    const bot = state.bots.find((candidate) => candidate.id === state.selectedId);
    const target = botSelectionForModel(choice.modelId, state.instances);
    if (bot && target) {
      dispatch({ type: "setModel", botId: bot.id, selection: target, updateBotDefault: true });
    }
  }, [ai.assigned, ai.caps, saveAi, state, dispatch, takeoverActive, modelFor]);

  const saveActionBrainModel = useCallback(async (model: string) => {
    setBusy("models");
    setNote(null);
    try {
      const body = await api<{ live: NonNullable<ConfigStatus["live"]> }>("/api/live/settings", { method: "PATCH", body: JSON.stringify({ actionBrainModel: model }) });
      if (state.config) dispatch({ type: "configStatus", config: { ...state.config, live: body.live } });
      setNote(`桌面控制模型已切换：${model}`);
    } catch (saveError) {
      setNote(saveError instanceof Error ? saveError.message : String(saveError));
    } finally {
      setBusy(null);
    }
  }, [state.config, dispatch]);

  const toggleForceTakeover = useCallback(async (enabled: boolean) => {
    if (enabled) {
      // Ask the gateway now, not the catalogue on screen: zero usable capabilities must never reach
      // the confirmation dialog (and confirmForceTakeover checks again for a stale dialog).
      const liveUsage = await loadUsage();
      if (!aggregateCanTakeover(liveUsage)) {
        setForceConfirm(false);
        setNote(t("settings.ai.zeroDefault"));
        return;
      }
      setForceConfirm(true);
      return;
    }
    // Switching force off is always allowed, even when the gateway is unreachable: restoring the
    // person's own choices is the safe direction.
    await saveAi({
      forceTakeover: false,
      caps: ai.capsBeforeForce,
      capsBeforeForce: {},
      assigned: {},
    }, t("settings.ai.forceOff"));
  }, [ai.capsBeforeForce, loadUsage, saveAi]);

  const assignedModels = useCallback((fresh: AiCatalogResponse | null, liveUsage: AggregateUsage | null) => {
    const assigned: NonNullable<AiSettingsView["assigned"]> = {};
    // A failed or empty gateway has nothing to assign; never build force products for it.
    if (!aggregateCanTakeover(liveUsage)) return assigned;
    for (const capability of CAPABILITY_ORDER) {
      // Disabled or not-entitled capabilities are never assigned; fixed choices stay untouched.
      if (ai.disabled.includes(capability) || ai.caps[capability]?.mode === "fixed") continue;
      // Each slot has its own entitlement: read-aloud is tts, voice input is asr, never one shared voice flag.
      const capKey = capability === "call" ? "realtime" : capability === "judge" ? "decision" : capability;
      if (liveUsage?.caps?.[capKey] !== true) continue;
      const list = catalogRows(fresh?.capabilities, capability).filter((entry) => {
        const gatewayReadiness = entry.readiness !== undefined && entry.readiness.applicable !== false && entry.readiness.source !== "not_applicable";
        return entry.available !== false && (!gatewayReadiness || (entry.readiness!.state !== "unavailable" && entry.readiness!.state !== "degraded"
          && !(entry.readiness!.state === "unknown" && entry.readiness!.routeReady !== true)));
      });
      // Prefer a verified aggregate model; an explicitly assigned healthy row wins if it still is.
      const chosen = list.find((entry) => entry.id === ai.assigned[capability])
        ?? list.find((entry) => entry.id.startsWith("mb:") && entry.readiness?.state === "verified" && entry.readiness.applicable !== false && entry.readiness.source !== "not_applicable")
        ?? list.find((entry) => entry.id.startsWith("mb:"));
      if (chosen) assigned[capability] = chosen.id;
    }
    return assigned;
  }, [ai.assigned, ai.caps, ai.disabled]);

  const confirmForceTakeover = useCallback(async () => {
    setForceConfirm(false);
    // Live usage decides, not the maybe-cached numbers the screen opened with. Zero means: leave
    // whatever state was already stored alone (the zero-repair effect turns a stale force off),
    // close the dialog and say why.
    const [liveUsage, fresh] = await Promise.all([loadUsage(), catalog ?? loadCatalog()]);
    if (!aggregateCanTakeover(liveUsage)) {
      setNote(t("settings.ai.zeroDefault"));
      return;
    }
    await ensureAccountInstance();
    await saveAi({
      takeover: true,
      forceTakeover: true,
      capsBeforeForce: ai.caps,
      caps: ai.caps,
      assigned: assignedModels(fresh, liveUsage),
    }, t("settings.ai.forceOn"));
  }, [ai.caps, catalog, ensureAccountInstance, assignedModels, loadCatalog, loadUsage, saveAi]);

  const reassignForcedModels = useCallback(async () => {
    if (busy !== null) return;
    setBusy("models");
    try {
      const [liveUsage, fresh] = await Promise.all([loadUsage(), catalog ?? loadCatalog()]);
      if (!aggregateCanTakeover(liveUsage)) {
        setNote(t("settings.ai.zeroDefault"));
        return;
      }
      await saveAi({ takeover: true, forceTakeover: true, caps: ai.caps, assigned: assignedModels(fresh, liveUsage) }, t("settings.ai.reassigned"));
    } finally {
      setBusy(null);
    }
  }, [ai.caps, assignedModels, busy, catalog, loadCatalog, loadUsage, saveAi]);

  const toggleCapability = useCallback(async (capability: AiCapabilityId) => {
    const disabled = ai.disabled.includes(capability)
      ? ai.disabled.filter((entry) => entry !== capability)
      : [...ai.disabled, capability];
    await saveAi({ takeover: takeoverActive, disabled });
  }, [ai.disabled, saveAi, takeoverActive]);

  /**
   * “Apply to every bot now”: the pinned language model becomes every bot's own model, overriding the
   * model each bot had. Every bot is written and then read back, so a save that did not land is
   * reported instead of looking like it worked; switching a bot back in its model picker undoes it.
   */
  const applyModelToAllBots = useCallback(async (modelName: string) => {
    setApplyConfirm(null);
    const { target, bots } = globalApply;
    if (!target || bots.length === 0 || busy !== null) return;
    setBusy("applyAll");
    try {
      for (const bot of bots) dispatch({ type: "setModel", botId: bot.id, selection: target });
      const settled = await Promise.all(bots.map((bot) => Promise.resolve(flushBotPatches(bot.id)).catch(() => null)));
      const changed = bots.filter((_bot, index) => {
        const saved = settled[index];
        return saved?.modelSelection?.instanceId === target.instanceId && saved.modelSelection.model === target.model;
      });
      setNote(changed.length
        ? t("settings.ai.applyAllDone", { model: modelName, count: String(changed.length) })
        : t("settings.ai.error.applyAll"));
    } catch {
      setNote(t("settings.ai.error.applyAll"));
    } finally {
      setBusy(null);
    }
  }, [busy, dispatch, flushBotPatches, globalApply]);

  const toggleTakeover = useCallback(async () => {
    // Follow what the switch shows: a stale flag on a zero-capability gateway is not "on".
    if (takeoverActive) {
      await saveAi(takeoverOffPatch(ai), t("settings.ai.takeoverOff"));
      return;
    }
    // Turning takeover on is only allowed after the gateway itself confirms a usable capability.
    const liveUsage = await loadUsage();
    if (!aggregateCanTakeover(liveUsage)) {
      setForceConfirm(false);
      setNote(t("settings.ai.zeroDefault"));
      return;
    }
    await saveAi({ takeover: true, forceTakeover: false }, t("settings.ai.takeoverOn"));
  }, [ai, loadUsage, saveAi, takeoverActive]);

  const allDefault = useCallback(async () => {
    // `usableCapabilities` is the same healthy, entitled list the switches are drawn from.
    const usable = usableCapabilities;
    if (usable.length === 0) {
      setNote(t("settings.ai.zeroDefault"));
      return;
    }
    const caps: AiSettingsView["caps"] = { ...ai.caps };
    for (const capability of usable) caps[capability] = { mode: "auto" };
    const skipped = CAPABILITY_ORDER.filter((capability) => !usable.includes(capability));
    await saveAi(
      { takeover: true, caps },
      skipped.length ? t("settings.ai.skipped", { list: skipped.map((capability) => t(CAPABILITY_LABEL_KEY[capability])).join(", ") }) : t("settings.ai.allDefaultDone"),
    );
  }, [ai.caps, saveAi, usableCapabilities]);

  const restore = useCallback(async () => {
    setBusy("restore");
    try {
      await Promise.resolve(api("/api/ai-settings/restore", { method: "POST" }));
      await reloadConfig();
      setNote(t("settings.ai.restoreDone"));
      setView("own");
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setNote(/already|恢复过|restored/i.test(message) ? t("settings.ai.restoreAlready") : t("settings.ai.error.restore"));
    } finally {
      setBusy(null);
    }
  }, [reloadConfig]);

  // Counts for the self-configured models card use the same records as the layered page itself:
  // direct-login seats that are really signed in, and deduplicated API vendors that are configured.
  // Legacy key slots from voice/apps/pictures never inflate this number again.
  const ownSummary = useMemo(() => summarizeOwnProviders(state.instances, config), [state.instances, config]);
  const ownSummaryText = t("settings.ai.ownSummary", {
    signedIn: String(ownSummary.subscriptionSignedIn), seats: String(ownSummary.subscriptionSeats),
    apiConfigured: String(ownSummary.apiConfigured), apiTotal: String(ownSummary.apiTotal),
  });

  // Count only the shelf that is actually this session's: filtered-out account rows never inflate it.
  const catalogCount = useMemo(() => {
    if (!visibleCatalog) return 0;
    const ids = new Set<string>();
    for (const capability of CAPABILITY_ORDER) {
      for (const entry of catalogRows(visibleCatalog.capabilities, capability)) ids.add(entry.id);
    }
    return ids.size;
  }, [visibleCatalog]);

  // Stale-takeover repair: once a usage answer is in and the gateway really offers nothing, any
  // takeover/force flag still in config is rewritten to the same consistent off state the switches
  // write (force flag cleared, pre-force choices restored, assignments dropped). One attempt per
  // config revision, so a failing save cannot loop; success bumps the revision and clears the flags.
  const staleTakeover = ai.takeover || ai.forceTakeover;
  // Force without takeover is never a valid state, even while the gateway is healthy; stale
  // takeover flags on a zero-capability gateway are the other case. Both go to the same off state.
  const takeoverContradiction = ai.forceTakeover === true && ai.takeover !== true;
  const zeroRepairKey = useRef<string | null>(null);
  const pinnedRepairKey = useRef<string | null>(null);
  useEffect(() => {
    if (!staleTakeover || (aggregateHealthy && !takeoverContradiction)) {
      zeroRepairKey.current = null;
      return;
    }
    if (!usage || busy !== null) return;
    const key = `${ai.revision}:${ai.takeover}:${ai.forceTakeover}:${usageEpoch.current}`;
    if (zeroRepairKey.current === key) return;
    zeroRepairKey.current = key;
    void saveAi(takeoverOffPatch(ai), t("settings.ai.takeoverZero"));
  }, [aggregateHealthy, ai, busy, saveAi, staleTakeover, takeoverContradiction, usage]);

  // Repair an unavailable fixed capability to automatic once per config revision. If the save fails the same
  // signature is not retried in a loop; a later revision or a different stale choice may try again.
  useEffect(() => {
    if (!stalePinnedRepair || busy !== null) return;
    const key = `${ai.revision}:${stalePinnedRepair.signature}`;
    if (pinnedRepairKey.current === key) return;
    pinnedRepairKey.current = key;
    void saveAi({ takeover: takeoverActive, caps: stalePinnedRepair.caps }, t("settings.ai.resetAuto"));
  }, [ai.revision, busy, saveAi, stalePinnedRepair, takeoverActive]);

  const balance = trustedUsage?.period ? remainingCny(trustedUsage.period) : null;
  const balanceReadable = trustedUsage?.dreamcoin !== null && trustedUsage?.dreamcoin !== undefined;
  const accountLine = aggregateHealthy
    ? t("settings.ai.connected")
    : aggregateConnected
      ? (trustedUsage?.failure ? t("settings.ai.connectionTrouble") : usableCaps === 0 ? t("settings.ai.noAggregate") : t("settings.ai.connectionTrouble"))
      : t("settings.ai.notConnected");
  const balanceLine = balanceReadable
    ? `${t("settings.ai.balance", { points: String(trustedUsage!.dreamcoin) })}${balance !== null ? ` · ¥${balance.toFixed(2)}` : ""}`
    : t("settings.ai.balanceUnknown");
  const aggregateBadge = aggregateHealthy
    ? t("settings.ai.connected")
    : aggregateConnected
      ? (trustedUsage?.failure || usableCaps > 0 ? t("settings.ai.connectionTrouble") : t("settings.ai.noAggregate"))
      : t("settings.ai.connect");

  const openKey = (keyId: Parameters<typeof openKeySettings>[0]) => {
    setView("own");
    if (keyId) dispatch(openKeySettings(keyId));
  };

  const home = (
    <>
      <SettingsGroup label={t("settings.ai.sources")} block="ai-sources">
        <AiCard
          icon={<Sparkles size={18} />}
          title={<>{t("settings.ai.mengbot")} {aggregateHealthy && <span aria-hidden="true" className="size-1.5 rounded-full bg-success shadow-[0_0_8px_var(--color-success)]" />}</>}
          subtitle={trustedUsage ? `${accountLine} · ${balanceLine} · ${t("settings.ai.supports", { count: String(usableCaps) })}` : accountLine}
          right={<Badge tone={aggregateHealthy ? "fixed" : aggregateConnected ? "warn" : "plain"}>{aggregateBadge}</Badge>}
          onClick={() => setView("mengbot")}
        >
          <div className="flex flex-wrap items-center gap-3 border-t border-hairline/40 px-4 py-3">
            <Switch checked={takeoverActive} disabled={busy !== null} aria-label={t("settings.ai.takeover")} data-ai-takeover
              onClick={() => void toggleTakeover()} />
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-ink">{t("settings.ai.takeover")}</div>
              <div className="text-[12px] leading-4 text-ink-secondary">{forceActive ? t("settings.ai.forceActiveNote") : takeoverActive ? t("settings.ai.takeoverOn") : t("settings.ai.takeoverOff")}</div>
            </div>
            <button type="button" className="ui-button shrink-0" data-ai-fetch-models disabled={busy !== null} onClick={() => void refreshModels()}>
              <RefreshCw size={13} aria-hidden="true" />{busy === "models" ? t("settings.ai.fetchingModels") : t("settings.ai.fetchModels")}
            </button>
            <span data-ai-catalog-count className="shrink-0 text-[12px] text-ink-tertiary">{t("settings.ai.catalogCount", { count: String(catalogCount) })}</span>
            <button type="button" className="ui-button shrink-0" data-ai-all-default disabled={busy !== null} onClick={() => void allDefault()}>{t("settings.ai.allDefault")}</button>
          </div>
          {takeoverActive && (
            <div className="flex flex-wrap items-center gap-3 border-t border-hairline/40 px-4 py-2.5" data-ai-force-takeover>
              <Switch checked={forceActive} disabled={busy !== null} aria-label={t("settings.ai.forceTakeover")}
                onClick={() => void toggleForceTakeover(!forceActive)} />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium text-ink">{t("settings.ai.forceTakeover")}</div>
                <div className="text-[12px] leading-4 text-ink-secondary">{t("settings.ai.forceTakeoverDesc")}</div>
              </div>
              <button type="button" className="ui-button shrink-0" data-ai-reassign-models disabled={busy !== null} onClick={() => void reassignForcedModels()}>
                <RefreshCw size={13} aria-hidden="true" />{t("settings.ai.reassignModels")}
              </button>
            </div>
          )}
          {(ai.takeover || ai.forceTakeover) && usableCaps === 0 && (
            <p role="alert" data-ai-zero className="flex items-start gap-2 border-t border-danger/30 bg-danger/5 px-4 py-2.5 text-[12px] leading-4 text-danger">
              <CircleAlert size={13} aria-hidden="true" className="mt-0.5 shrink-0" />{t("settings.ai.takeoverZero")}
            </p>
          )}
          <div className="flex flex-wrap gap-1.5 px-4 pb-3">
            {CAPABILITY_ORDER.map((capability) => {
              const { models, selection } = modelFor(capability);
              const shown = displayedCapabilityModel({ selection, models, takeover: takeoverActive, assignedId: ai.assigned[capability] });
              // Same rules as the capability cards below: no name without a model, and an assignment reads
              // as automatic. The price belongs to the model that would answer, never to a stub.
              const state = !shown.model ? stateText(shown)
                : shown.assigned || selection.status !== "fixed" ? t("settings.ai.auto") : t("settings.ai.fixed");
              const price = shown.model?.priceLabel;
              return (
                <span key={capability} className="rounded-full border border-hairline/50 bg-raised px-2 py-0.5 text-[11.5px] text-ink-secondary">
                  <b className="font-semibold text-ink">{t(CAPABILITY_LABEL_KEY[capability])}</b>{" "}{state}
                  {price && <span className="ml-1 text-ink-tertiary">· {price}</span>}
                </span>
              );
            })}
          </div>
        </AiCard>

        <AiCard
          icon={<KeyRound size={18} />}
          title={t("settings.ai.own")}
          subtitle={ownSummaryText}
          locked={takeoverActive}
          right={<Badge tone={takeoverActive ? "warn" : "plain"}>{takeoverActive ? t("settings.ai.takenOver") : t("settings.ai.configurable")}</Badge>}
          onClick={() => setView("own")}
        >
          {takeoverActive && (
            <div className="flex items-center gap-2 border-t border-hairline/40 px-4 py-2.5 text-[12px] leading-4 text-warning">
              <LockKeyhole size={13} aria-hidden="true" />
              {t("settings.ai.locked")}
            </div>
          )}
        </AiCard>
      </SettingsGroup>

      <SettingsGroup label={t("settings.ai.capabilities")} block="ai-capabilities">
        <div className="flex flex-col gap-2">
          {CAPABILITY_ORDER.map((capability) => {
            const { models, selection } = modelFor(capability);
            // A model that cannot answer is never named; under takeover the assigned aggregate model is
            // the one shown, and it reads as automatic because the app picked it.
            const shown = displayedCapabilityModel({ selection, models, takeover: takeoverActive, assignedId: ai.assigned[capability] });
            const fixed = !shown.assigned && ai.caps[capability]?.mode === "fixed";
            return (
              <AiCard
                key={capability}
                icon={<CapabilityIcon capability={capability} />}
                title={t(CAPABILITY_LABEL_KEY[capability])}
                subtitle={
                  <>
                    {t(CAPABILITY_DESCRIPTION_KEY[capability])}{" · "}
                    {shown.model ? `${nameOf(shown.model)} (${sourceOf(shown.model)})` : stateText(shown)}
                    {shown.pinnedUnavailable && <span className="text-ink-tertiary">{" · "}{t("settings.ai.modelUnavailable")}</span>}
                  </>
                }
                right={<Badge tone={!shown.model ? "warn" : fixed ? "fixed" : "auto"}>{!shown.model ? stateText(shown) : fixed ? t("settings.ai.fixed") : t("settings.ai.auto")}</Badge>}
                onClick={() => setView({ capability })}
              />
            );
          })}
        </div>
      </SettingsGroup>

      <SettingsGroup label={t("settings.ai.group.own")} block="ai-self-models">
        <UnifiedModelRegistryPanel />
      </SettingsGroup>

      <SettingsGroup label={t("settings.ai.extensions")} block="ai-extensions">
        <div className="flex flex-col gap-2">
          <AiCard
            icon={<Settings2 size={18} />}
            title={t("settings.ai.apps")}
            subtitle={t("settings.ai.appsDesc", { status: state.config?.composio?.configured ? t("settings.ai.connected") : t("settings.ai.notConnected") })}
            right={<Badge tone="plain">{t("settings.ai.original")}</Badge>}
            onClick={() => dispatch({ type: "togglePlugins", open: true, surface: "apps" })}
          />
          <AiCard
            icon={<Monitor size={18} />}
            title={t("settings.ai.computers")}
            subtitle={t("settings.ai.computersDesc")}
            right={<Badge tone="plain">{t("settings.ai.original")}</Badge>}
            onClick={() => dispatch({ type: "toggleAppSettings", open: true, section: "computer" })}
          />
        </div>
      </SettingsGroup>

      {visibleCatalog?.recent && visibleCatalog.recent.some((entry) => entry.fallbackFrom) && (
        <SettingsGroup label={t("settings.ai.recent")} block="ai-recent">
          <div className={cn(CARD, "flex flex-col gap-1.5 px-4 py-3 text-[12px] leading-4 text-ink-secondary")}>
            {visibleCatalog.recent.filter((entry) => entry.fallbackFrom).slice(0, 3).map((entry, index) => (
              <p key={`${entry.at}-${index}`}>{t("settings.ai.recentLine", { from: entry.fallbackFrom!, to: entry.model, reason: serverReason(entry.reason) })}</p>
            ))}
          </div>
        </SettingsGroup>
      )}
      <p className="px-1 text-[12px] leading-5 text-ink-tertiary">{t("settings.ai.samePage")}</p>
    </>
  );

  const mengbotDetail = (
    <>
      <Back onBack={() => setView("home")} />
      <div className="flex items-start gap-3 px-1">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent-text"><Sparkles size={20} /></span>
        <div className="min-w-0">
          <h2 className="text-[20px] font-semibold tracking-tight text-ink">{t("settings.ai.mengbot")}</h2>
          <p className="mt-1 text-[13px] leading-[18px] text-ink-secondary">{t("settings.ai.autoDesc")}</p>
        </div>
      </div>
      <MengBotAccountCard />
      <AggregateQuotaCard />
      <div className={cn(CARD, "p-4")}>
        <div className="flex flex-wrap items-center gap-3">
          <Switch checked={takeoverActive} disabled={busy !== null} aria-label={t("settings.ai.takeover")}
            onClick={() => void toggleTakeover()} />
          <div className="min-w-0 flex-1">
            <div className="text-[14px] font-medium text-ink">{t("settings.ai.takeover")}</div>
            <div className="mt-0.5 text-[12px] leading-4 text-ink-secondary">{forceActive ? t("settings.ai.forceActiveNote") : takeoverActive ? t("settings.ai.takeoverOn") : t("settings.ai.takeoverOff")}</div>
          </div>
          <button type="button" className="ui-button shrink-0" disabled={busy !== null} onClick={() => void allDefault()}>{t("settings.ai.allDefault")}</button>
        </div>
        {takeoverActive && (
          <div className="mt-3 flex items-center gap-3 rounded-lg border border-hairline/40 bg-raised px-3 py-2.5" data-ai-force-takeover>
            <Switch checked={forceActive} disabled={busy !== null} aria-label={t("settings.ai.forceTakeover")}
              onClick={() => void toggleForceTakeover(!forceActive)} />
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-ink">{t("settings.ai.forceTakeover")}</div>
              <div className="text-[12px] leading-4 text-ink-secondary">{t("settings.ai.forceTakeoverDesc")}</div>
            </div>
            <button type="button" className="ui-button shrink-0" disabled={busy !== null} onClick={() => void reassignForcedModels()}>
              <RefreshCw size={13} aria-hidden="true" />{t("settings.ai.reassignModels")}
            </button>
          </div>
        )}
        {(ai.takeover || ai.forceTakeover) && usableCaps === 0 && <p role="alert" className="mt-3 flex items-start gap-2 text-[12px] leading-4 text-danger"><CircleAlert size={13} className="mt-0.5 shrink-0" />{t("settings.ai.takeoverZero")}</p>}
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          {CAPABILITY_ORDER.map((capability) => {
            const { models, selection } = modelFor(capability);
            const shown = displayedCapabilityModel({ selection, models, takeover: takeoverActive, assignedId: ai.assigned[capability] });
            const choice = ai.caps[capability];
            const fixed = !shown.assigned && choice?.mode === "fixed";
            const included = !ai.disabled.includes(capability);
            // A take-over switch may only look on while the gateway really answers something. With
            // zero usable capabilities every row is off and disabled instead of a blue "enabled" switch.
            const available = aggregateHealthy && included;
            // Every row the shelf listed, so an upstream that is closed still shows its models greyed
            // instead of an empty picker that reads "no model".
            const options = models;
            const pick = (value: string) => {
              if (value === "auto") {
                void updateCap(capability, choiceForMode(capability, "auto"), t("settings.ai.auto"));
                return;
              }
              const model = options.find((candidate) => candidate.id === value);
              void updateCap(capability, choiceForMode(capability, "fixed", value),
                model ? `${t("settings.ai.fixed")}: ${nameOf(model)}` : t("settings.ai.fixed"));
            };
            return (
              <div key={capability} className="rounded-lg border border-hairline/40 bg-raised px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-medium text-ink">{t(CAPABILITY_LABEL_KEY[capability])}</span>
                  <span className="flex items-center gap-2">
                    <Switch checked={available} disabled={busy !== null || !aggregateHealthy} aria-label={t("settings.ai.capabilityEnabled")}
                      onClick={() => void toggleCapability(capability)} />
                    <Badge tone={!included || !shown.model ? "warn" : "auto"}>{!included ? t("settings.ai.capabilityDisabled") : !shown.model ? stateText(shown) : fixed ? t("settings.ai.fixed") : t("settings.ai.auto")}</Badge>
                  </span>
                </div>
                <div className="mt-0.5 truncate text-[11.5px] text-ink-secondary">{shown.model ? nameOf(shown.model) : stateText(shown)}</div>
                {available ? (
                  <ModelSelect
                    capability={capability}
                    value={fixed ? (choice?.modelId ?? "") : "auto"}
                    options={options}
                    onChange={pick}
                    liveUseCases={state.config?.live?.useCases ?? []}
                    actionBrainModel={state.config?.live?.actionBrain?.model}
                    onActionBrainModelChange={(model) => void saveActionBrainModel(model)}
                  />
                ) : <p className="mt-1.5 rounded-lg border border-hairline/40 bg-card px-2.5 py-1.5 text-[11px] text-ink-tertiary">{aggregateHealthy ? t("settings.ai.capabilityDisabledHint") : t("settings.ai.noAggregate")}</p>}
                {available && options.length === 0 && <p className="mt-1 text-[11px] text-ink-tertiary">{t("settings.ai.noAggregate")}</p>}
              </div>
            );
          })}
        </div>
        {ai.caps.chat?.mode === "fixed" && ai.caps.chat.modelId && (() => {
          const pinned = modelFor("chat").models.find((model) => model.id === ai.caps.chat?.modelId);
          const label = pinned ? nameOf(pinned) : ai.caps.chat.modelId;
          return <div data-ai-quick-apply-all className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-accent/30 bg-accent/[0.07] px-3 py-2.5">
            <div className="min-w-0 flex-1"><div className="text-[12.5px] font-medium text-ink">把《{label}》推送给全部机器人</div><div className="mt-0.5 text-[11.5px] leading-4 text-ink-secondary">{!globalApply.target ? globalApplyReason || t("settings.ai.applyAllNoTarget") : globalApply.bots.length === 0 ? t("settings.ai.applyAllNothing") : t("settings.ai.applyAllHint", { count: String(globalApply.bots.length) })}</div></div>
            <button type="button" data-ai-quick-apply-all-bots className="ui-button shrink-0" disabled={busy !== null || !globalApply.target || globalApply.bots.length === 0} onClick={() => setApplyConfirm(label)}>{t("settings.ai.applyAllBots")}</button>
          </div>;
        })()}
      </div>
      {usageUnreachable && <p role="status" className="px-1 text-[12px] text-ink-tertiary">{t("settings.ai.balanceReadFailed")}</p>}
      <div className="flex flex-wrap justify-start gap-2 px-1">
        <button type="button" className="ui-button" disabled={busy !== null} onClick={() => void refreshModels()}>
          <RefreshCw size={13} aria-hidden="true" />{busy === "models" ? t("settings.ai.fetchingModels") : t("settings.ai.fetchModels")}
        </button>
        <button type="button" className="ui-button" disabled={busy !== null} onClick={() => void loadUsage()}>
          <RefreshCw size={13} aria-hidden="true" />{t("settings.ai.refresh")}
        </button>
      </div>
    </>
  );

  const ownDetail = (
    <>
      <Back onBack={() => setView("home")} />
      <div className="flex items-start gap-3 px-1">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-raised text-ink-secondary"><KeyRound size={20} /></span>
        <div className="min-w-0">
          <h2 className="text-[20px] font-semibold tracking-tight text-ink">{t("settings.ai.own")}</h2>
          <p className="mt-1 text-[13px] leading-[18px] text-ink-secondary">{ownSummaryText}</p>
        </div>
      </div>
      {ai.migrationVersion > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-hairline/40 bg-raised px-4 py-3">
          <ShieldCheck size={16} aria-hidden="true" className="shrink-0 text-success" />
          <span className="min-w-0 flex-1 text-[12px] leading-4 text-ink-secondary">
            {ai.restoredAt ? t("settings.ai.restored") : ai.backupFile ? t("settings.ai.restoreNote", { file: ai.backupFile }) : t("settings.ai.restoreNote", { file: "-" })}
          </span>
          <button type="button" className="ui-button shrink-0" disabled={busy !== null || !ai.backupFile || Boolean(ai.restoredAt)} onClick={() => void restore()}>{t("settings.ai.restore")}</button>
        </div>
      )}
      <OwnModelProviders />
      <details open={otherKeysOpen} onToggle={(event) => setOtherKeysOpen(event.currentTarget.open)} className="rounded-xl border border-hairline/40 bg-card" data-ai-other-keys>
        <summary className="cursor-pointer list-none px-4 py-3 text-[13px] font-medium text-ink-secondary [&::-webkit-details-marker]:hidden">{t("settings.ai.otherKeys")}</summary>
        <div className="border-t border-hairline/40 p-3"><KeysPage /></div>
      </details>
    </>
  );

  const capabilityDetail = (capability: AiCapabilityId) => {
    const { models, selection } = modelFor(capability);
    const shown = displayedCapabilityModel({ selection, models, takeover: takeoverActive, assignedId: ai.assigned[capability] });
    const choice = ai.caps[capability];
    const fixed = choice?.mode === "fixed";
    const pinned = models.find((model) => model.id === choice?.modelId);
    const pinnedName = pinned ? nameOf(pinned) : t("settings.ai.noModel");
    const connected = models.filter((model) => model.connected);
    const disconnected = models.filter((model) => !model.connected);
    const reason = selection.status === "unavailable" ? (selection.model?.note === "unknown-fixed" ? t("settings.ai.modelNotWired") : t("settings.ai.fixedUnavailable")) : reasonOf(selection);
    return (
      <>
        <Back onBack={() => setView("home")} />
        <div className="flex items-start gap-3 px-1">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-raised text-ink-secondary"><CapabilityIcon capability={capability} size={20} /></span>
          <div className="min-w-0">
            <h2 className="text-[20px] font-semibold tracking-tight text-ink">{t(CAPABILITY_LABEL_KEY[capability])}</h2>
            <p className="mt-1 text-[13px] leading-[18px] text-ink-secondary">{t(CAPABILITY_DESCRIPTION_KEY[capability])} · {t("settings.ai.autoDesc")}</p>
          </div>
        </div>

        <div className={cn(CARD, "p-4")}>
          <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-ink-tertiary">{t("settings.ai.how")}</p>
          <div className="flex flex-col gap-2">
            <button type="button" data-ai-mode="auto" onClick={() => void updateCap(capability, choiceForMode(capability, "auto"), t("settings.ai.auto"))}
              className={cn("flex items-start gap-3 rounded-xl border px-3 py-3 text-left transition-colors", !fixed ? "border-accent/50 bg-accent/8" : "border-hairline/50 bg-inset hover:bg-raised")}>
              <span className={cn("mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border", !fixed ? "border-accent" : "border-ink-tertiary")}>{!fixed && <span className="size-2 rounded-full bg-accent" />}</span>
              <span className="min-w-0">
                <span className="block text-[13.5px] font-semibold text-ink">{t("settings.ai.auto")}</span>
                <span className="mt-0.5 block text-[12px] leading-4 text-ink-secondary">{t("settings.ai.autoDesc")}</span>
              </span>
            </button>
            <button type="button" data-ai-mode="fixed" onClick={() => void updateCap(capability, choiceForMode(capability, "fixed", connected[0]?.id), connected[0] ? `${t("settings.ai.fixed")}: ${nameOf(connected[0])}` : t("settings.ai.noModel"))}
              className={cn("flex items-start gap-3 rounded-xl border px-3 py-3 text-left transition-colors", fixed ? "border-accent/50 bg-accent/8" : "border-hairline/50 bg-inset hover:bg-raised")}>
              <span className={cn("mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border", fixed ? "border-accent" : "border-ink-tertiary")}>{fixed && <span className="size-2 rounded-full bg-accent" />}</span>
              <span className="min-w-0">
                <span className="block text-[13.5px] font-semibold text-ink">{t("settings.ai.fixed")}</span>
                <span className="mt-0.5 block text-[12px] leading-4 text-ink-secondary">{t("settings.ai.fixedDesc")}</span>
              </span>
            </button>
          </div>
        </div>

        {fixed && (
          <div className={cn(CARD, "p-4")} data-ai-picker>
            <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-ink-tertiary">{t("settings.ai.pickFrom")}</p>
            {connected.length > 0 && <>
              <p className="mb-1.5 text-[11.5px] text-ink-tertiary">{t("settings.ai.connectedAvailable")}</p>
              <div className="mb-3 flex flex-col gap-1.5">
                {connected.map((model, index) => (
                  <button key={model.id} type="button" data-ai-model={model.id}
                    onClick={() => void updateCap(capability, choiceForMode(capability, "fixed", model.id), `${t("settings.ai.fixed")}: ${nameOf(model)}`)}
                    className={cn("flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left", choice?.modelId === model.id ? "border-accent/50 bg-accent/8" : "border-hairline/50 bg-inset hover:bg-raised")}>
                    <span className={cn("grid size-4 shrink-0 place-items-center rounded-full border", choice?.modelId === model.id ? "border-accent" : "border-ink-tertiary")}>{choice?.modelId === model.id && <span className="size-2 rounded-full bg-accent" />}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-ink">{nameOf(model)}</span>
                      <span className="flex items-center gap-1.5 overflow-hidden text-[11.5px] text-ink-secondary">
                        <span className="truncate">{model.kindKey ? t(model.kindKey) : model.kind}</span>
                        {index === 0 && <span className="shrink-0 rounded-full bg-accent/10 px-1.5 text-[10px] text-accent-text">推荐👍</span>}
                        <span className="shrink-0 text-ink-tertiary">{model.priceLabel ?? t("settings.ai.priceByUse")}</span>
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1">
                      {model.offline && <Badge tone="plain">{t("settings.ai.offline")}</Badge>}
                      <Badge tone={model.source === "mengbot" ? "auto" : "plain"}>{sourceOf(model)}</Badge>
                    </span>
                  </button>
                ))}
              </div>
            </>}
            {disconnected.length > 0 && <>
              <p className="mb-1.5 text-[11.5px] text-ink-tertiary">{t("settings.ai.unconnected")}</p>
              <div className="flex flex-col gap-1.5">
                {disconnected.map((model) => (
                  <div key={model.id} data-ai-model={model.id} className="flex items-center gap-3 rounded-xl border border-hairline/40 bg-inset px-3 py-2.5 opacity-80">
                    <span className="grid size-4 shrink-0 place-items-center rounded-full border border-ink-tertiary" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-ink">{nameOf(model)}</span>
                      <span className="block truncate text-[11.5px] text-ink-secondary">{noteOf(model)}{model.priceLabel ? ` · ${model.priceLabel}` : ""}</span>
                    </span>
                    {model.offline && <Badge tone="plain">{t("settings.ai.offline")}</Badge>}
                    <button type="button" className="ui-button shrink-0" data-ai-configure={model.id}
                      onClick={() => model.source === "mengbot" ? setView("mengbot") : openKey(model.keyId)}>{t("settings.ai.configure")}</button>
                  </div>
                ))}
              </div>
            </>}
            {models.length === 0 && <p className="text-[12px] text-ink-tertiary">{t("settings.ai.noModel")}</p>}
            {models.length > 0 && connected.length === 0 && <p className="text-[12px] text-ink-tertiary">{t("settings.ai.planOff")}</p>}
            {/* A bot's own model is the language model, so this is the one capability a global apply can move. */}
            {capability === "chat" && choice?.modelId && (
              <div data-ai-apply-all className="mt-3 flex flex-col items-start gap-2 border-t border-hairline/40 pt-3">
                <button type="button" className="ui-button" data-ai-apply-all-bots
                  disabled={busy !== null || !globalApply.target || globalApply.bots.length === 0}
                  onClick={() => setApplyConfirm(pinnedName)}>{t("settings.ai.applyAllBots")}</button>
                <p className="text-[11.5px] leading-4 text-ink-tertiary">
                  {!globalApply.target ? globalApplyReason || t("settings.ai.applyAllNoTarget")
                    : globalApply.bots.length === 0 ? t("settings.ai.applyAllNothing")
                      : t("settings.ai.applyAllHint", { count: String(globalApply.bots.length) })}
                </p>
              </div>
            )}
          </div>
        )}

        <div role="status" data-ai-effective className={cn(
          "flex items-start gap-3 rounded-xl border px-4 py-3",
          selection.status === "unavailable" || selection.status === "none" ? "border-danger/30 bg-danger/5" : "border-success/25 bg-success/5",
        )}>
          {selection.status === "unavailable" || selection.status === "none"
            ? <CircleAlert size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-danger" />
            : <Check size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-success" />}
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-semibold text-ink">{t("settings.ai.current", {
              model: shown.model ? nameOf(shown.model) : t("settings.ai.noModel"),
              source: sourceOf(shown.model) || "-",
              reason,
            })}</div>
            {/* A pin that cannot answer is not an empty capability: say which of the two it is. */}
            {shown.state === "pinned-unavailable" && (
              <p data-ai-switch-model className="mt-1 text-[12px] leading-4 text-ink-secondary">{t("settings.ai.switchModelHint")}</p>
            )}
            {selection.status === "unavailable" && selection.model && (
              <p data-ai-unavailable-reason className="mt-1 text-[12px] leading-4 text-ink-secondary">{noteOf(selection.model)}</p>
            )}
            {selection.status === "unavailable" && (
              <button type="button" className="mt-2 rounded-lg bg-danger px-3 py-1.5 text-[12px] font-medium text-white" onClick={() => void updateCap(capability, choiceForMode(capability, "auto"), t("settings.ai.resetAuto"))}>
                {t("settings.ai.resetAuto")}
              </button>
            )}
          </div>
        </div>

        <details className="rounded-xl border border-hairline/40 bg-card" data-ai-capability-config>
          <summary className="cursor-pointer list-none px-4 py-3 text-[13px] font-medium text-ink-secondary [&::-webkit-details-marker]:hidden">
            {t("settings.ai.config")}
          </summary>
          <div className="border-t border-hairline/40 p-3">
            {capability === "image" && <ImageModelSettings />}
            {capability === "video" && <VideoModelSettings />}
            {capability === "call" && <LiveProviderSettings />}
            {capability === "judge" && <DecisionModelSettings />}
            {(capability === "tts" || capability === "asr") && (
              <div data-ai-speech-routing={capability} className="flex flex-col gap-3 px-1 text-[12.5px] leading-5 text-ink-secondary">
                <p>{t(capability === "tts" ? "settings.ai.ttsConfig" : "settings.ai.asrConfig")}</p>
                <SpeechRoutingSummary routing={speechRouting} />
              </div>
            )}
          </div>
        </details>
      </>
    );
  };

  return (
    <div data-ai-settings data-ai-view={typeof view === "string" ? view : "capability"} className="flex min-w-0 flex-col gap-5 pb-2">
      {typeof view === "object" ? capabilityDetail(view.capability) : view === "mengbot" ? mengbotDetail : view === "own" ? ownDetail : home}
      {note && <div role="status" className="pointer-events-none sticky bottom-2 z-10 mx-auto rounded-full border border-hairline/60 bg-[#22222e] px-4 py-2 text-[12.5px] text-ink shadow-lg">{note}</div>}
      {forceConfirm && (
        <div className="fixed inset-0 z-[200] grid place-items-center bg-black/55 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setForceConfirm(false); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="force-takeover-title" style={{ backgroundColor: "var(--color-card)" }} className="w-full max-w-md rounded-2xl border border-hairline/60 p-5 shadow-[0_24px_80px_rgba(0,0,0,.55)]">
            <div className="flex items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-danger/10 text-danger"><LockKeyhole size={20} aria-hidden="true" /></span>
              <div className="min-w-0">
                <h2 id="force-takeover-title" className="text-[16px] font-semibold text-ink">{t("settings.ai.forceConfirmTitle")}</h2>
                <p className="mt-1 text-[12.5px] leading-5 text-ink-secondary">{t("settings.ai.forceConfirm")}</p>
              </div>
            </div>
            <div className="mt-4 rounded-xl border border-hairline/50 bg-inset px-3 py-2.5 text-[12px] leading-5 text-ink-secondary">
              <p>{t("settings.ai.forceTakeoverDesc")}</p>
              <p className="mt-1 text-ink-tertiary">{t("settings.ai.forceRestoreHint")}</p>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="ui-button" onClick={() => setForceConfirm(false)}>{t("common.cancel")}</button>
              <button type="button" className="rounded-lg bg-danger px-4 py-2 text-[12.5px] font-medium text-white hover:opacity-90" onClick={() => void confirmForceTakeover()}>{t("settings.ai.forceConfirmAction")}</button>
            </div>
          </div>
        </div>
      )}
      {applyConfirm !== null && (
        <div className="fixed inset-0 z-[200] grid place-items-center bg-black/55 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setApplyConfirm(null); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="apply-all-title" style={{ backgroundColor: "var(--color-card)" }} className="w-full max-w-md rounded-2xl border border-hairline/60 p-5 shadow-[0_24px_80px_rgba(0,0,0,.55)]">
            <div className="flex items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-warning/10 text-warning"><ShieldCheck size={20} aria-hidden="true" /></span>
              <div className="min-w-0">
                <h2 id="apply-all-title" className="text-[16px] font-semibold text-ink">{t("settings.ai.applyAllConfirmTitle")}</h2>
                <p className="mt-1 text-[12.5px] leading-5 text-ink-secondary">{t("settings.ai.applyAllConfirm", { model: applyConfirm, count: String(globalApply.bots.length) })}</p>
              </div>
            </div>
            <div className="mt-4 rounded-xl border border-hairline/50 bg-inset px-3 py-2.5 text-[12px] leading-5 text-ink-tertiary">
              {t("settings.ai.applyAllUndo")}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="ui-button" onClick={() => setApplyConfirm(null)}>{t("common.cancel")}</button>
              <button type="button" data-ai-apply-all-confirm className="rounded-lg bg-accent px-4 py-2 text-[12.5px] font-medium text-white hover:opacity-90"
                onClick={() => void applyModelToAllBots(applyConfirm ?? "")}>{t("settings.ai.applyAllBots")}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Back({ onBack }: { onBack: () => void }) {
  return (
    <button type="button" onClick={onBack} className="inline-flex w-fit cursor-pointer items-center gap-1 px-1 text-[12.5px] text-ink-secondary hover:text-ink">
      <ChevronLeft size={14} aria-hidden="true" />{t("settings.ai.back")}
    </button>
  );
}
