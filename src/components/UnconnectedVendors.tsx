import { useState } from "react";
import { ChevronDown, Loader2 } from "lucide-react";
import { api, useStore, type InstanceInfo } from "@/state/store";
import { t } from "@/lib/i18n";
import type { ProviderIconPreset } from "../../shared/provider-icon";
import { DOMESTIC_PRESETS, VENDOR_KIND_LABEL, presetHint, type DomesticPreset } from "./OpenAiCompatServers";
import { openExternalLink } from "@/lib/app-links";
import { MengBotMark } from "./MengBotMark";
import { InstanceProviderMark } from "./ProviderIcons";

/** The vendors whose brand SVG ships in the build; every other row falls back to the preset's own colour and label. */
const VENDOR_ICONS: Readonly<Record<string, ProviderIconPreset>> = {
  "深度求索（DeepSeek）": "deepseek",
  "月之暗面（Kimi）": "moonshot",
  "阿里百炼（Alibaba Qwen）": "qwen",
};

const PRESETS_BY_NAME = new Map(DOMESTIC_PRESETS.map((preset) => [preset.name, preset]));

export function VendorMark({ name }: { name: string }) {
  const preset = PRESETS_BY_NAME.get(name);
  // MengBot's own gateway wears the product mark; a borrowed brand tile would read as a third party.
  if (preset?.kind === "aggregator") return <MengBotMark size={18} />;
  const icon = VENDOR_ICONS[name];
  if (icon) {
    return <InstanceProviderMark instance={{ driverKind: "openai-compat", icon: { kind: "preset", preset: icon } }} size={18} subtle />;
  }
  return (
    <span aria-hidden="true" className="flex size-[18px] shrink-0 items-center justify-center rounded-full text-[8px] font-bold text-white"
      style={{ backgroundColor: preset?.brand.color ?? "#64748b" }}>
      {(preset?.brand.label ?? name.slice(0, 2)).slice(0, 4)}
    </span>
  );
}

const normalize = (url: string) => url.trim().replace(/\/+$/, "").toLowerCase();

/** Where a row sits: MengBot's own gateway, then the vendors we recommend, then everyone else in name order. */
function vendorRank(preset: DomesticPreset): number {
  if (preset.kind === "aggregator") return 0;
  return preset.recommended ? 1 : 2;
}

/** The presets that do not have an account yet, in catalog order: our gateway, the recommended ones, then the rest. */
export function unconnectedVendors(urls: Iterable<string | undefined>): DomesticPreset[] {
  const connected = new Set([...urls].filter((url): url is string => Boolean(url)).map(normalize));
  return DOMESTIC_PRESETS
    .filter((preset) => !preset.url || !connected.has(normalize(preset.url)))
    .sort((a, b) => vendorRank(a) - vendorRank(b) || a.name.localeCompare(b.name, "zh-Hans-CN"));
}

/** Vendors this build can wire with one key but that have no account yet. Sorted by name; a row opens its key form.
 * A vendor with anything free carries a 免费 badge and says what exactly is free, and the list can be filtered down
 * to those — a person who wants to try before paying should not have to open every row to find out. */
export function UnconnectedVendors() {
  const { state, dispatch, refreshInstances } = useStore();
  const [opened, setOpened] = useState<string | null>(null);
  const [freeOnly, setFreeOnly] = useState(false);
  const available = unconnectedVendors(state.instances.map((instance) => (instance as InstanceInfo & { url?: string }).url));
  if (available.length === 0) return null;
  const freeCount = available.filter((vendor) => vendor.free).length;
  const vendors = freeOnly ? available.filter((vendor) => vendor.free) : available;
  return (
    <details data-unconnected-vendors className="group border-t border-hairline/40">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-2.5 text-[13px] font-medium text-ink-secondary outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
        <span>{t("apiInstances.unconnectedTitle")}</span>
        <span className="flex items-center gap-2 text-[12px] font-normal text-ink-tertiary">
          {available.length}
          <ChevronDown size={14} aria-hidden="true" className="transition-transform group-open:rotate-180" />
        </span>
      </summary>
      <div data-preset-filter className="flex flex-wrap items-center gap-1.5 px-4 py-2">
        <button type="button" onClick={() => setFreeOnly(false)} aria-pressed={!freeOnly}
          className={`ui-button h-7 px-2 text-[12px] ${!freeOnly ? "ring-1 ring-accent/50" : ""}`}>
          全部 {available.length}
        </button>
        <button type="button" onClick={() => setFreeOnly(true)} aria-pressed={freeOnly}
          className={`ui-button h-7 px-2 text-[12px] ${freeOnly ? "ring-1 ring-accent/50" : ""}`}>
          免费 {freeCount}
        </button>
      </div>
      <div className="flex flex-col">
        {vendors.map((vendor) => (
          <div key={vendor.name} data-unconnected-vendor={vendor.name} className="border-t border-hairline/20 first:border-t-0">
            <button type="button" aria-expanded={opened === vendor.name} onClick={() => setOpened(opened === vendor.name ? null : vendor.name)}
              className="flex w-full items-center gap-3 px-4 py-2 text-left outline-none hover:bg-control/40 focus-visible:ring-2 focus-visible:ring-accent">
              <VendorMark name={vendor.name} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="truncate text-[13px] text-ink">{vendor.name}</span>
                  {vendor.recommended && (
                    <span data-vendor-recommended="" className="shrink-0 rounded bg-accent/15 px-1 text-[10px] leading-4 text-accent">推荐</span>
                  )}
                  <span data-vendor-kind={vendor.kind} className="shrink-0 rounded bg-control/60 px-1 text-[10px] leading-4 text-ink-secondary">
                    {VENDOR_KIND_LABEL[vendor.kind]}
                  </span>
                  {vendor.free && (
                    <span data-vendor-free="" className="shrink-0 rounded bg-success/15 px-1 text-[10px] leading-4 text-success">免费</span>
                  )}
                </span>
                <span className="mt-0.5 flex items-center gap-1.5 truncate text-[11px] leading-4 text-ink-tertiary">
                  <span className="truncate" title={presetHint(vendor)}>
                    {vendor.price ?? (vendor.pricingUrl ? "价格见官网" : "价格以控制台为准")}
                  </span>
                  {vendor.since && <span className="shrink-0">· 发布 {vendor.since}</span>}
                </span>
              </span>
              <ChevronDown size={14} aria-hidden="true" className={opened === vendor.name ? "rotate-180 text-ink-secondary" : "text-ink-tertiary"} />
            </button>
            {opened === vendor.name && <VendorConnectForm vendor={vendor} onDone={() => setOpened(null)} refresh={refreshInstances} dispatch={dispatch} />}
          </div>
        ))}
      </div>
    </details>
  );
}

export function VendorConnectForm({ vendor, onDone, refresh, dispatch }: {
  vendor: DomesticPreset;
  onDone: () => void;
  refresh: () => Promise<void>;
  dispatch: ReturnType<typeof useStore>["dispatch"];
}) {
  const [key, setKey] = useState("");
  const [url, setUrl] = useState<string>(vendor.url);
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const plan = (vendor as { plan?: true }).plan === true;
  const add = async () => {
    if (busy || !key.trim() || !url.trim() || (plan && !ack)) return;
    setBusy(true);
    setError(null);
    try {
      const answer = await api<{ instances?: InstanceInfo[] }>("/api/instances/openai-compat", {
        method: "POST",
        body: JSON.stringify({
          displayName: vendor.name, url: url.trim(), key: key.trim(),
          ...(vendor.models.trim() ? { seedModels: vendor.models.split(/[,，、\s]+/).filter(Boolean) } : {}),
          ...(vendor.modelsUrl ? { modelsUrl: vendor.modelsUrl } : {}),
        }),
      });
      if (Array.isArray(answer?.instances)) dispatch({ type: "instances", instances: answer.instances });
      else await refresh();
      onDone();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("apiInstances.failed"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-2 px-4 pb-3 pl-[44px]">
      {plan && <p className="text-[11px] leading-4 text-warning">{t("apiInstances.planWarning")}</p>}
      {vendor.free && vendor.freeNote && (
        <p data-vendor-free-note="" className="text-[11px] leading-4 text-success">免费：{vendor.freeNote}</p>
      )}
      {(vendor.pricingUrl || vendor.protocols) && (
        <p className="flex flex-wrap items-center gap-2 text-[11px] leading-4 text-ink-secondary">
          {vendor.pricingUrl && (
            <button type="button" onClick={() => void openExternalLink(vendor.pricingUrl!)} className="text-accent hover:underline">
              官方价格页 ↗
            </button>
          )}
          {vendor.protocols && <span className="truncate">{vendor.protocols}</span>}
        </p>
      )}
      {vendor.healthUrl && (
        <dl data-vendor-endpoints="" className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 rounded-lg bg-inset px-2 py-1.5 font-mono text-[10.5px] leading-4 text-ink-secondary">
          <dt className="text-ink-tertiary">Base</dt><dd className="truncate">{vendor.url}</dd>
          <dt className="text-ink-tertiary">对话</dt><dd className="truncate">POST {vendor.url.replace(/\/+$/, "")}/chat/completions</dd>
          <dt className="text-ink-tertiary">模型</dt><dd className="truncate">GET {vendor.modelsUrl}</dd>
          <dt className="text-ink-tertiary">健康</dt>
          <dd className="truncate">
            <button type="button" onClick={() => void openExternalLink(vendor.healthUrl!)} className="font-mono text-accent hover:underline">
              GET {vendor.healthUrl} ↗
            </button>
          </dd>
        </dl>
      )}
      {vendor.verifiedCaps?.length ? (
        <p data-vendor-verified="" className="flex flex-wrap items-center gap-1 text-[11px] leading-4 text-ink-secondary">
          <span className="text-ink-tertiary">已验证</span>
          {vendor.verifiedCaps.map((cap) => (
            <span key={cap} className="rounded bg-success/10 px-1 font-mono text-[10px] leading-4 text-success">{cap}</span>
          ))}
          {vendor.verified && <span className="text-ink-tertiary">· {vendor.verified}</span>}
        </p>
      ) : null}
      {!vendor.url && (
        <input type="url" value={url} onChange={(event) => { setUrl(event.target.value); setError(null); }}
          placeholder="https://api.example.com/v1" aria-label="Base URL" spellCheck={false}
          className="h-8 w-full rounded-lg border border-hairline/60 bg-inset px-3 font-mono text-[12px] text-ink placeholder:text-ink-tertiary focus:outline-none focus:ring-1 focus:ring-accent" />
      )}
      <div className="flex items-center gap-2">
        <input type="password" value={key} onChange={(event) => { setKey(event.target.value); setError(null); }}
          placeholder={t("apiInstances.connectKey")} aria-label={t("apiInstances.connectKey")} autoComplete="off" spellCheck={false}
          className="h-8 min-w-0 flex-1 rounded-lg border border-hairline/60 bg-inset px-3 font-mono text-[12px] text-ink placeholder:font-sans placeholder:text-ink-tertiary focus:outline-none focus:ring-1 focus:ring-accent" />
        <button type="button" onClick={() => void add()} disabled={busy || !key.trim() || !url.trim() || (plan && !ack)}
          className="ui-button ui-button-primary h-8 shrink-0 disabled:opacity-50">
          {busy ? <Loader2 size={13} className="animate-spin" /> : t("apiInstances.connect")}
        </button>
      </div>
      {plan && (
        <label className="flex items-start gap-2 text-[12px] leading-relaxed text-ink-secondary">
          <input type="checkbox" checked={ack} onChange={(event) => setAck(event.target.checked)} className="mt-0.5" />
          <span>{t("apiInstances.planAck")}</span>
        </label>
      )}
      {error && <p role="alert" className="text-[12px] leading-4 text-danger">{error}</p>}
    </div>
  );
}
