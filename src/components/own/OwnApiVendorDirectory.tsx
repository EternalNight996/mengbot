import { useId, useMemo, useState } from "react";
import { Check, ChevronDown, Search, ShieldAlert, Trash2 } from "lucide-react";
import type { DomesticPreset } from "../OpenAiCompatServers";
import { EngineRow } from "../EnginesSettings";
import { ProviderToggle } from "../ProviderToggle";
import { VendorConnectForm, VendorMark } from "../UnconnectedVendors";
import { AnthropicEveryClaudeBot } from "../keys/KeyPanels";
import { KeyMarkIcon, KeyRow } from "../keys/KeyRow";
import type { KeyEntry } from "../keys/key-catalog";
import { api, useStore, type InstanceInfo } from "@/state/store";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import {
  API_VENDORS, isApiVendorConnected, matchingPresetInstances, RESTRICTED_PRESETS, subscriptionSeatForVendor,
  type ApiVendor, type ApiVendorCategory,
} from "@/lib/own-provider-directory";

const CATEGORY_LABEL: Readonly<Record<ApiVendorCategory, Parameters<typeof t>[0]>> = {
  model: "own.category.model",
  cloud: "own.category.cloud",
  aggregator: "own.category.aggregator",
  tool: "own.category.tool",
};

type VendorFilter = "all" | "recommended" | "free" | ApiVendorCategory;

function vendorMatches(vendor: ApiVendor, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const strings = [
    vendor.name,
    ...vendor.words,
    ...vendor.keyEntries.flatMap((entry) => [entry.name, t(entry.labelKey), t(entry.purposeKey)]),
  ];
  return strings.some((part) => part.toLowerCase().includes(q));
}

function VendorIcon({ vendor }: { vendor: ApiVendor }) {
  if (vendor.preset) return <VendorMark name={vendor.preset.name} />;
  const entry = vendor.keyEntries[0];
  return entry ? <span className="flex size-[18px] shrink-0 items-center justify-center"><KeyMarkIcon entry={entry} /></span> : null;
}

function statusLine(vendor: ApiVendor): { text: string; title?: string } {
  if (vendor.preset) {
    const parts = [vendor.preset.price ?? (vendor.preset.pricingUrl ? "价格见官网" : "价格以控制台为准")];
    if (vendor.preset.since) parts.push(`发布 ${vendor.preset.since}`);
    return { text: parts.join(" · "), title: parts.join(" · ") };
  }
  const entry = vendor.keyEntries[0];
  return entry ? { text: t(entry.purposeKey), title: t(entry.purposeKey) } : { text: "" };
}

/** Management for a dynamically added OpenAI-compatible endpoint (a preset vendor or a custom/local server).
 *  Keeps the existing engine controls, plus the provider switch and removal that an unnamed engine card used to own. */
export function AddedEndpointCard({ instance }: { instance: InstanceInfo & { url?: string } }) {
  const { dispatch, refreshInstances } = useStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remove = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const answer = await api<{ instances?: InstanceInfo[] }>(`/api/instances/${encodeURIComponent(instance.instanceId)}`, { method: "DELETE" });
      if (Array.isArray(answer?.instances)) dispatch({ type: "instances", instances: answer.instances });
      else await refreshInstances();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div data-added-endpoint={instance.instanceId} className="flex flex-col gap-2 rounded-xl border border-hairline/40 bg-card/60 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-medium text-ink">{instance.displayName}</div>
          {instance.url && <div className="truncate font-mono text-[11px] text-ink-tertiary">{instance.url}</div>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <ProviderToggle instance={instance} title={instance.displayName} />
          <button type="button" disabled={busy} onClick={() => void remove()} aria-label={t("apiInstances.remove", { name: instance.displayName })}
            title={t("apiInstances.remove", { name: instance.displayName })}
            className="ui-icon-button shrink-0 text-ink-tertiary hover:bg-danger/10 hover:text-danger disabled:opacity-50">
            <Trash2 size={14} aria-hidden="true" />
          </button>
        </div>
      </div>
      {error && <p role="alert" className="text-[12px] leading-4 text-danger">{error}</p>}
      <EngineRow instance={instance} bare />
    </div>
  );
}

/** The controls under a China-hosted preset: its key form until connected, then the same engine controls every
 *  added endpoint gets (key replacement, model switches, endpoint settings). */
function PresetChannel({ preset, instances }: { preset: DomesticPreset; instances: readonly InstanceInfo[] }) {
  const { dispatch, refreshInstances } = useStore();
  const matched = matchingPresetInstances(preset, instances);
  if (matched.length > 0) {
    return (
      <div data-vendor-endpoint={preset.url} className="flex flex-col gap-3">
        {matched.map((instance) => <AddedEndpointCard key={instance.instanceId} instance={instance} />)}
      </div>
    );
  }
  return <VendorConnectForm vendor={preset} onDone={() => {}} refresh={() => refreshInstances()} dispatch={dispatch} />;
}

function KeyChannel({ entry, label }: { entry: KeyEntry; label?: string }) {
  return (
    <div data-vendor-key-channel={entry.id} className="flex flex-col gap-1.5">
      {label && <div className="text-[12px] font-medium leading-4 text-ink-secondary">{label}</div>}
      <KeyRow id={entry.id} bare className="px-0 py-0" />
      {entry.id === "anthropic" && <AnthropicEveryClaudeBot />}
    </div>
  );
}

function VendorBody({ vendor, instances }: { vendor: ApiVendor; instances: readonly InstanceInfo[] }) {
  const seat = subscriptionSeatForVendor(vendor);
  return (
    <div className="flex flex-col gap-3">
      {vendor.preset && (
        <div data-vendor-channel="openai-compat" className="flex flex-col gap-2">
          {vendor.keyEntries.length > 0 && <div className="text-[12px] font-medium leading-4 text-ink-secondary">{t("own.api.generalChannel")}</div>}
          <PresetChannel preset={vendor.preset} instances={instances} />
        </div>
      )}
      {vendor.keyEntries.map((entry) => (
        <KeyChannel key={entry.id} entry={entry} label={vendor.preset ? t("own.api.harnessChannel") : undefined} />
      ))}
      {vendor.preset && vendor.keyEntries.length > 0 && (
        <p className="text-[12px] leading-4 text-ink-tertiary">{t("own.api.twoChannelsHint")}</p>
      )}
      {seat && (
        <a data-vendor-subscription-link href="#own-subscription-accounts" className="self-start text-[12px] leading-4 font-medium text-accent-text hover:underline">
          {t("own.api.alsoSubscription", { name: seat.name })}
        </a>
      )}
    </div>
  );
}

function ApiVendorRow({ vendor }: { vendor: ApiVendor }) {
  const { state } = useStore();
  const [open, setOpen] = useState(false);
  const connected = isApiVendorConnected(vendor, state.instances, state.config);
  const line = statusLine(vendor);
  return (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)} data-api-vendor={vendor.id} data-api-vendor-connected={connected ? "true" : "false"} className="group border-t border-hairline/30 first:border-t-0">
      <summary data-api-vendor-summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-2.5 outline-none hover:bg-control/30 focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
        <VendorIcon vendor={vendor} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="min-w-0 truncate text-[13px] font-medium text-ink">{vendor.name}</span>
            <span className="shrink-0 rounded bg-control/60 px-1 text-[10px] leading-4 text-ink-secondary">{t(CATEGORY_LABEL[vendor.category])}</span>
            {vendor.recommended && <span className="shrink-0 rounded bg-accent/15 px-1 text-[10px] leading-4 text-accent">{t("own.badge.recommended")}</span>}
            {vendor.free && <span className="shrink-0 rounded bg-success/15 px-1 text-[10px] leading-4 text-success">{t("own.badge.free")}</span>}
          </span>
          <span className="mt-0.5 flex truncate text-[11.5px] leading-4 text-ink-tertiary" title={line.title ?? line.text}>{line.text}</span>
        </span>
        <span className={cn("flex shrink-0 items-center gap-1 text-[11.5px]", connected ? "text-success" : "text-ink-tertiary")}>
          {connected && <Check size={12} aria-hidden="true" />}{t(connected ? "own.api.configured" : "own.api.notConfigured")}
        </span>
        <ChevronDown size={14} aria-hidden="true" className="shrink-0 text-ink-tertiary transition-transform group-open:rotate-180" />
      </summary>
      {open && <div data-api-vendor-body className="border-t border-hairline/30 bg-inset/30 px-4 pb-3 pt-3">
        <VendorBody vendor={vendor} instances={state.instances} />
      </div>}
    </details>
  );
}

/** Layer ③: one deduplicated, searchable directory of pay-as-you-go API vendors. */
export function ApiVendorDirectory() {
  const { state } = useStore();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<VendorFilter>("all");
  const headingId = useId();
  const connectedCount = useMemo(
    () => API_VENDORS.filter((vendor) => isApiVendorConnected(vendor, state.instances, state.config)).length,
    [state.instances, state.config],
  );
  const allFilters: Array<{ id: VendorFilter; label: string; count: number }> = [
    { id: "all", label: t("own.api.filter.all"), count: API_VENDORS.length },
    { id: "recommended", label: t("own.api.filter.recommended"), count: API_VENDORS.filter((vendor) => vendor.recommended).length },
    { id: "free", label: t("own.api.filter.free"), count: API_VENDORS.filter((vendor) => vendor.free).length },
    ...(["model", "cloud", "aggregator", "tool"] as const).map((category) => ({
      id: category as VendorFilter, label: t(CATEGORY_LABEL[category]), count: API_VENDORS.filter((vendor) => vendor.category === category).length,
    })),
  ];
  const filters = allFilters.filter((entry) => entry.count > 0 || entry.id === "all" || entry.id === "recommended");
  const visible = useMemo(() => {
    const matchesFilter = (vendor: ApiVendor) => {
      if (filter === "all") return true;
      if (filter === "recommended") return vendor.recommended;
      if (filter === "free") return vendor.free;
      return vendor.category === filter;
    };
    const rank = (vendor: ApiVendor) => vendor.recommended ? 1 : 2;
    return API_VENDORS
      .filter((vendor) => matchesFilter(vendor) && vendorMatches(vendor, query))
      .sort((a, b) => Number(isApiVendorConnected(b, state.instances, state.config)) - Number(isApiVendorConnected(a, state.instances, state.config))
        || rank(a) - rank(b)
        || a.name.localeCompare(b.name, "zh-Hans-CN"));
  }, [filter, query, state.instances, state.config]);
  return (
    <section id="own-api-vendors" data-own-layer="api" aria-labelledby={headingId} className="flex min-w-0 flex-col gap-2.5">
      <div className="flex flex-wrap items-end justify-between gap-2 px-4">
        <div className="min-w-0">
          <h2 id={headingId} className="text-[14px] font-semibold tracking-tight text-ink">{t("own.api.title")}</h2>
          <p className="mt-0.5 text-[12px] leading-[18px] text-ink-secondary">{t("own.api.hint")}</p>
        </div>
        <span data-own-api-count className="shrink-0 text-[12px] tabular-nums text-ink-secondary">{t("own.api.count", { connected: String(connectedCount), total: String(API_VENDORS.length) })}</span>
      </div>
      <div className="flex flex-col gap-2 px-4">
        <div className="flex h-8 items-center gap-2 rounded-lg border border-hairline/50 bg-inset px-2.5 focus-within:ring-2 focus-within:ring-focus/60">
          <Search size={14} aria-hidden="true" className="shrink-0 text-ink-tertiary" />
          <input
            data-api-vendor-search
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("own.api.searchPlaceholder")}
            aria-label={t("own.api.searchPlaceholder")}
            autoComplete="off"
            spellCheck={false}
            className="w-full min-w-0 bg-transparent text-[13px] text-ink placeholder:text-ink-tertiary focus:outline-none"
          />
        </div>
        <div data-api-vendor-filters className="flex flex-wrap items-center gap-1.5">
          {filters.map((entry) => (
            <button key={entry.id} type="button" data-api-vendor-filter={entry.id} aria-pressed={filter === entry.id}
              onClick={() => setFilter(entry.id)}
              className={cn("ui-button h-7 px-2 text-[12px]", filter === entry.id && "ring-1 ring-accent/50")}>
              {entry.label} {entry.count}
            </button>
          ))}
        </div>
      </div>
      <div data-api-vendor-list className="mx-4 overflow-hidden rounded-xl border border-hairline/40 bg-card">
        {visible.map((vendor) => <ApiVendorRow key={vendor.id} vendor={vendor} />)}
        {visible.length === 0 && <p data-api-vendor-empty className="px-4 py-4 text-[13px] text-ink-secondary">{t("own.api.noMatch")}</p>}
      </div>
    </section>
  );
}

/** A personal-plan key (e.g. Tencent Token Plan): still manageable, but kept out of the normal vendor list because
 *  its terms forbid bots and automation back ends. */
export function RestrictedPlanVendor({ preset }: { preset: DomesticPreset }) {
  const { state } = useStore();
  const [open, setOpen] = useState(false);
  const connected = matchingPresetInstances(preset, state.instances).length > 0;
  return (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)} data-restricted-vendor={preset.name} className="group rounded-xl border border-warning/30 bg-warning/5">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
        <ShieldAlert size={16} aria-hidden="true" className="shrink-0 text-warning" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium text-ink">{preset.name}</span>
          <span className="mt-0.5 block text-[12px] leading-4 text-warning">{t("own.api.restrictedTag")}</span>
        </span>
        <span className={cn("shrink-0 text-[11.5px]", connected ? "text-success" : "text-ink-tertiary")}>
          {connected && <Check size={12} aria-hidden="true" className="mr-1 inline" />}{t(connected ? "own.api.configured" : "own.api.notConfigured")}
        </span>
        <ChevronDown size={14} aria-hidden="true" className="shrink-0 text-ink-tertiary transition-transform group-open:rotate-180" />
      </summary>
      {open && <div className="border-t border-warning/20 px-4 pb-3 pt-3">
        <p className="mb-3 text-[12px] leading-relaxed text-warning">{t("own.api.restrictedHint")}</p>
        <PresetChannel preset={preset} instances={state.instances} />
      </div>}
    </details>
  );
}

export function RestrictedPlanVendors() {
  if (RESTRICTED_PRESETS.length === 0) return null;
  return (
    <div data-restricted-vendors className="flex flex-col gap-2 px-4">
      <div>
        <div className="text-[13px] font-medium text-ink">{t("own.advanced.restrictedTitle")}</div>
        <p className="mt-0.5 text-[12px] leading-[18px] text-ink-secondary">{t("own.advanced.restrictedHint")}</p>
      </div>
      {RESTRICTED_PRESETS.map((preset) => <RestrictedPlanVendor key={preset.name} preset={preset} />)}
    </div>
  );
}
