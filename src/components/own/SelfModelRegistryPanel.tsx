import { useState, type ComponentType } from "react";
import { ChevronDown, Image as ImageIcon, Loader2, MessageSquare, Mic, Phone, ScanSearch, Settings2, TriangleAlert, Video, Volume2 } from "lucide-react";

import { api, useStore, type ConfigStatus } from "@/state/store";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import {
  SELF_MODEL_TYPES, useSelfModelRegistry, type SelfModelRecord, type SelfModelRegistryResponse, type SelfModelRegistryState,
  type SelfModelType, type SelfModelTypeSource,
} from "@/lib/self-models";

type TypeIcon = ComponentType<{ size?: number | string; className?: string; "aria-hidden"?: boolean | "true" | "false" }>;

const TYPE_ORDER = SELF_MODEL_TYPES;

const TYPE_STYLE: Record<SelfModelType, string> = {
  chat: "border-accent/30 bg-accent/10 text-accent-text",
  image: "border-success/30 bg-success/10 text-success",
  video: "border-violet-500/30 bg-violet-500/10 text-violet-500",
  tts: "border-sky-500/30 bg-sky-500/10 text-sky-500",
  asr: "border-teal-500/30 bg-teal-500/10 text-teal-500",
  realtime: "border-warning/30 bg-warning/10 text-warning",
  decision: "border-fuchsia-500/30 bg-fuchsia-500/10 text-fuchsia-500",
};

const TYPE_ICON: Record<SelfModelType, TypeIcon> = {
  chat: MessageSquare,
  image: ImageIcon,
  video: Video,
  tts: Volume2,
  asr: Mic,
  realtime: Phone,
  decision: ScanSearch,
};

const TYPE_LABEL: Record<SelfModelType, "selfModels.type.chat" | "selfModels.type.image" | "selfModels.type.video" | "selfModels.type.tts" | "selfModels.type.asr" | "selfModels.type.realtime" | "selfModels.type.decision"> = {
  chat: "selfModels.type.chat",
  image: "selfModels.type.image",
  video: "selfModels.type.video",
  tts: "selfModels.type.tts",
  asr: "selfModels.type.asr",
  realtime: "selfModels.type.realtime",
  decision: "selfModels.type.decision",
};

const SOURCE_LABEL: Record<SelfModelTypeSource, "selfModels.typeSource.declared" | "selfModels.typeSource.adapter" | "selfModels.typeSource.legacy"> = {
  declared: "selfModels.typeSource.declared",
  adapter: "selfModels.typeSource.adapter",
  legacy: "selfModels.typeSource.legacy",
};

function TypeBadge({ type }: { type: SelfModelType }) {
  const Icon = TYPE_ICON[type];
  return (
    <span data-self-model-type-badge={type} className={cn("inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11.5px] font-medium leading-4", TYPE_STYLE[type])}>
      <Icon size={12} aria-hidden="true" />
      {t(TYPE_LABEL[type])}
    </span>
  );
}

function StatusBadge({ model }: { model: SelfModelRecord }) {
  if (!model.enabled) {
    return <span data-self-model-status="disabled" className="shrink-0 rounded-full border border-hairline/50 bg-raised px-2 py-0.5 text-[11.5px] leading-4 text-ink-tertiary">{t("selfModels.status.disabled")}</span>;
  }
  if (model.ready) {
    return <span data-self-model-status="ready" className="shrink-0 rounded-full border border-success/30 bg-success/10 px-2 py-0.5 text-[11.5px] leading-4 text-success">{t("selfModels.status.ready")}</span>;
  }
  return <span data-self-model-status="not-ready" className="shrink-0 rounded-full border border-warning/30 bg-warning/10 px-2 py-0.5 text-[11.5px] leading-4 text-warning">{t("selfModels.status.notReady")}</span>;
}

function SelfModelRow({ model }: { model: SelfModelRecord }) {
  const canEditBelow = model.source === "instance" && model.typeEditable && model.routable;
  const showReason = Boolean(model.reason && model.enabled && !model.ready);
  const connection = model.connectionId && model.connectionId !== model.providerLabel ? model.connectionId : undefined;
  return (
    <li data-self-model-id={model.id} data-self-model-type={model.type} data-self-model-ready={model.enabled && model.ready ? "true" : "false"}
      className="flex min-w-0 items-start gap-3 rounded-xl border border-hairline/40 bg-card px-3 py-2.5">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <TypeBadge type={model.type} />
          <span data-self-model-name className="min-w-0 break-words text-[13px] font-medium leading-5 text-ink">{model.displayName}</span>
        </div>
        <code data-self-model-upstream title={model.upstreamModel} className="block break-all font-mono text-[11.5px] leading-4 text-ink-secondary">{model.upstreamModel}</code>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] leading-4 text-ink-secondary">
          <span data-self-model-provider title={model.connectionId || model.providerId} className="min-w-0 break-words font-medium text-ink-secondary">{model.providerLabel}</span>
          {connection && <span className="break-all font-mono text-[10.5px] text-ink-tertiary">{connection}</span>}
          <span data-self-model-source={model.source} className="rounded border border-hairline/40 bg-raised/60 px-1 text-[10.5px] leading-4 text-ink-tertiary">
            {t(model.source === "native-adapter" ? "selfModels.source.native" : "selfModels.source.instance")}
          </span>
          <span data-self-model-type-source={model.typeSource} className={cn("rounded border px-1 text-[10.5px] leading-4", model.typeSource === "declared" ? "border-accent/25 bg-accent/5 text-accent-text" : "border-hairline/40 bg-raised/60 text-ink-secondary")}>
            {t(SOURCE_LABEL[model.typeSource])}
          </span>
        </div>
        {(model.protocol || model.routeId) && (
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] leading-4 text-ink-tertiary">
            {model.protocol && <span data-self-model-protocol title={model.protocol} className="max-w-full truncate">{model.protocol}</span>}
            {model.routeId && <span data-self-model-route title={model.routeId} className="max-w-full truncate font-mono">{model.routeId}</span>}
          </div>
        )}
        {showReason && (
          <p data-self-model-reason className="flex items-start gap-1.5 break-words text-[11.5px] leading-4 text-warning">
            <TriangleAlert size={12} className="mt-0.5 shrink-0" aria-hidden="true" />{model.reason}
          </p>
        )}
        {canEditBelow && (
          <p data-self-model-edit-hint className="flex items-center gap-1 text-[11px] leading-4 text-ink-tertiary">
            <Settings2 size={11} className="shrink-0" aria-hidden="true" />{t("selfModels.editHint")}
          </p>
        )}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1.5">
        <StatusBadge model={model} />
        {!model.routable && (
          <span data-self-model-unroutable title={t("selfModels.unroutableHint")} className="inline-flex shrink-0 items-center gap-1 rounded-full border border-danger/30 bg-danger/10 px-2 py-0.5 text-[11.5px] font-medium leading-4 text-danger">
            <TriangleAlert size={12} aria-hidden="true" />{t("selfModels.unroutable")}
          </span>
        )}
      </div>
    </li>
  );
}

export interface SelfModelRegistryViewProps {
  state: SelfModelRegistryState;
  enabled?: boolean;
  busy?: boolean;
  saveError?: string | null;
  onEnabledChange?: (enabled: boolean) => void;
}

/** Pure presentation half, so fixtures can exercise every state without touching the network. */
export function SelfModelRegistryView({ state, enabled = true, busy = false, saveError = null, onEnabledChange }: SelfModelRegistryViewProps) {
  const [open, setOpen] = useState(true);
  const [filter, setFilter] = useState<"all" | SelfModelType>("all");
  const registry: SelfModelRegistryResponse | null = state.registry;
  if (state.status === "unsupported") return null;
  const counts = registry?.counts ?? null;
  const shownTypes = counts ? TYPE_ORDER.filter((type) => counts[type] > 0 || registry?.models.some((model) => model.type === type)) : [];
  const activeFilter: "all" | SelfModelType = filter === "all" || shownTypes.includes(filter) ? filter : "all";
  const rows = registry ? (activeFilter === "all" ? registry.models : registry.models.filter((model) => model.type === activeFilter)) : [];
  return (
    <details data-self-model-registry data-self-model-registry-state={state.status} data-self-models-enabled={enabled ? "true" : "false"} open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)} className={cn("group rounded-xl border bg-card transition-colors", enabled ? "border-hairline/40" : "border-hairline/30 opacity-80")}>
      <summary data-self-model-summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-lg border border-hairline/50 bg-raised text-ink-secondary"><Settings2 size={15} /></span>
        <span className="min-w-0 flex-1">
          <span data-self-model-title className="block text-[14px] font-semibold tracking-tight text-ink">{t("selfModels.title")}</span>
          <span data-self-model-subtitle className="mt-0.5 block text-[12px] leading-[18px] text-ink-secondary">{t("selfModels.subtitle")}</span>
        </span>
        {registry && enabled && <span data-self-model-total className="hidden shrink-0 rounded-full border border-hairline/50 bg-raised px-2 py-0.5 text-[11px] tabular-nums leading-4 text-ink-secondary sm:inline">{t("selfModels.total", { count: String(registry.models.length) })}</span>}
        <button type="button" role="switch" data-self-model-master-switch aria-checked={enabled} aria-label={t("selfModels.masterAria")} disabled={busy || !onEnabledChange}
          onClick={(event) => { event.preventDefault(); event.stopPropagation(); onEnabledChange?.(!enabled); }}
          className="inline-flex shrink-0 items-center gap-2 rounded-lg px-1 py-0.5 text-[11px] leading-4 text-ink-secondary enabled:hover:text-ink disabled:cursor-wait disabled:opacity-60">
          <span data-self-model-master-label>{busy ? t("selfModels.masterSaving") : enabled ? t("selfModels.masterOn") : t("selfModels.masterOff")}</span>
          <span aria-hidden="true" className={cn("pointer-events-none relative h-5 w-9 shrink-0 rounded-full transition-colors", enabled ? "bg-accent" : "bg-control ring-1 ring-inset ring-hairline/50")}><span className={cn("absolute top-0.5 size-4 rounded-full bg-white shadow-sm transition-[left]", enabled ? "left-[18px]" : "left-0.5")} /></span>
        </button>
        <span className="shrink-0 rounded border border-hairline/40 px-1.5 py-0.5 text-[10.5px] leading-4 text-ink-tertiary">{t("selfModels.readOnly")}</span>
        <ChevronDown size={15} aria-hidden="true" className="shrink-0 text-ink-tertiary transition-transform group-open:rotate-180" />
      </summary>
      <div data-self-model-body className="border-t border-hairline/40 p-3">
        {!enabled && (
          <div data-self-model-disabled-note role="status" className="rounded-lg border border-hairline/40 bg-inset px-3 py-2.5 text-[12px] leading-5 text-ink-secondary">{t("selfModels.masterOffHint")}</div>
        )}
        {saveError && <p data-self-model-save-error role="alert" className="mt-2 px-1 text-[11.5px] leading-4 text-danger">{saveError}</p>}
        {enabled && state.status === "error" && !registry && (
          <p data-self-model-notice="error" role="status" className="px-1 text-[12px] leading-5 text-ink-tertiary">{t("selfModels.unavailableHint")}</p>
        )}
        {enabled && state.status === "loading" && !registry && (
          <div data-self-model-loading role="status" className="flex items-center gap-2 px-1 py-1 text-[12px] leading-5 text-ink-tertiary">
            <Loader2 size={13} className="shrink-0 animate-spin" aria-hidden="true" />{t("selfModels.loading")}
          </div>
        )}
        {enabled && registry && (
          <>
            {state.status === "error" && <p data-self-model-notice="stale" role="status" className="mb-2 px-1 text-[11.5px] leading-4 text-warning">{t("selfModels.staleHint")}</p>}
            {registry.models.length === 0 ? (
              <p data-self-model-empty className="px-1 py-2 text-[12.5px] leading-5 text-ink-secondary">{t("selfModels.empty")}</p>
            ) : (
              <>
                <div data-self-model-filters role="group" aria-label={t("selfModels.filterLabel")} className="flex flex-wrap items-center gap-1.5 px-1">
                  <button type="button" data-self-model-filter="all" aria-pressed={activeFilter === "all"} onClick={() => setFilter("all")}
                    className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] leading-4 transition-colors", activeFilter === "all" ? "border-accent/50 bg-accent/10 text-accent-text" : "border-hairline/50 bg-raised/60 text-ink-secondary hover:text-ink")}>
                    {t("selfModels.filter.all")}<span data-self-model-count="all" className="tabular-nums opacity-80">{registry.models.length}</span>
                  </button>
                  {shownTypes.map((type) => {
                    const Icon = TYPE_ICON[type];
                    return (
                      <button key={type} type="button" data-self-model-filter={type} aria-pressed={activeFilter === type} onClick={() => setFilter(type)}
                        className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] leading-4 transition-colors", activeFilter === type ? TYPE_STYLE[type] : "border-hairline/50 bg-raised/60 text-ink-secondary hover:text-ink")}>
                        <Icon size={12} aria-hidden="true" />{t(TYPE_LABEL[type])}<span data-self-model-count={type} className="tabular-nums opacity-80">{counts?.[type] ?? 0}</span>
                      </button>
                    );
                  })}
                </div>
                <ul data-self-model-list aria-label={t("selfModels.listLabel")} className="mt-2.5 flex max-h-[26rem] flex-col gap-1.5 overflow-y-auto pe-0.5">
                  {rows.map((model) => <SelfModelRow key={model.id} model={model} />)}
                </ul>
              </>
            )}
          </>
        )}
      </div>
    </details>
  );
}

/** Read-only unified registry shown on Settings → AI → self-configured models. */
export function SelfModelRegistryPanel() {
  const { state, dispatch } = useStore();
  const registry = useSelfModelRegistry(state.config, state.instances);
  const enabled = state.config?.ai?.selfModelsEnabled !== false;
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const changeEnabled = async (next: boolean) => {
    if (busy) return;
    setBusy(true);
    setSaveError(null);
    try {
      const updated = await Promise.resolve(api<ConfigStatus>("/api/config", {
        method: "PUT",
        body: JSON.stringify({ ai: { selfModelsEnabled: next, revision: state.config?.ai?.revision ?? 0 } }),
      }));
      if (updated) dispatch({ type: "configStatus", config: updated });
      else setSaveError(t("selfModels.masterSaveFailed"));
    } catch {
      setSaveError(t("selfModels.masterSaveFailed"));
    } finally {
      setBusy(false);
    }
  };
  return <SelfModelRegistryView state={registry} enabled={enabled} busy={busy} saveError={saveError} onEnabledChange={(next) => void changeEnabled(next)} />;
}
