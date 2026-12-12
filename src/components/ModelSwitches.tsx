import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { api, useStore, type InstanceInfo } from "@/state/store";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { modelPriceText, modelPriceTooltip } from "@/lib/model-price";

/** One provider's models, each with its own switch. Models fall in two kinds: the vendor's own catalog (a vendor
 * switch takes all of them along) and models typed by hand, which belong to no vendor and answer only to their own
 * switch. Settings is the only place a switched-off model is still listed; every picker skips it. */
export function ModelSwitches({ instance }: { instance: InstanceInfo }) {
  const { dispatch, refreshModels } = useStore();
  const [busy, setBusy] = useState<string | null>(null);
  const [fetching, setFetching] = useState(false);
  const [testing, setTesting] = useState(false);
  const [tested, setTested] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  if (instance.readOnly) return null;
  const options = instance.models.options;
  const all = [...new Set([instance.models.default, ...options.map((option) => option.id)].filter((id): id is string => Boolean(id?.trim())))];
  if (all.length === 0) return null;
  const meta = (id: string) => options.find((option) => option.id === id);
  const vendorModels = all.filter((id) => !meta(id)?.unassociated);
  const ownModels = all.filter((id) => meta(id)?.unassociated);
  const recommended = new Set(instance.recommendedModels?.length
    ? instance.recommendedModels
    : all.length <= 8 ? all : [instance.models.default].filter(Boolean));
  const recommendedModels = vendorModels.filter((id) => recommended.has(id));
  const longTailModels = vendorModels.filter((id) => !recommended.has(id));
  const filterText = filter.trim().toLowerCase();
  const matchesFilter = (id: string) => !filterText || `${id} ${meta(id)?.label ?? ""}`.toLowerCase().includes(filterText);
  const off = new Set(instance.disabledModels ?? []);
  const ownIds = ownModels;
  const providerOff = instance.enabled === false;
  const save = async (patch: Record<string, unknown>): Promise<boolean> => {
    try {
      const answer = await api<{ instances?: InstanceInfo[] }>(`/api/instances/${encodeURIComponent(instance.instanceId)}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      if (Array.isArray(answer?.instances)) dispatch({ type: "instances", instances: answer.instances });
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("engines.modelsSaveFailed"));
      return false;
    }
  };
  const toggle = async (id: string) => {
    if (busy || providerOff) return;
    const next = new Set(off);
    if (next.has(id)) next.delete(id);
    else if (all.every((model) => model === id || next.has(model))) {
      setError(t("engines.modelsKeepOne"));
      return;
    } else next.add(id);
    setBusy(id);
    setError(null);
    const saved = await save({ disabledModels: [...next] });
    setBusy(null);
    if (!saved) setError(t("engines.modelsSaveFailed"));
  };
  const setRecommended = async () => {
    if (busy || providerOff) return;
    const keep = recommendedModels.length ? recommendedModels : [instance.models.default].filter(Boolean);
    setBusy("all");
    setError(null);
    const saved = await save({ disabledModels: all.filter((id) => !keep.includes(id)) });
    setBusy(null);
    if (!saved) setError(t("engines.modelsSaveFailed"));
  };
  const setAll = async (enabled: boolean) => {
    if (busy || providerOff) return;
    // The provider keeps one model so a bot always has somewhere to run; "clear all" means all but that one.
    const keep = all.find((id) => id === instance.models.default) ?? all[0]!;
    setBusy("all");
    setError(null);
    const saved = await save({ disabledModels: enabled ? [] : all.filter((id) => id !== keep) });
    setBusy(null);
    if (!saved) setError(t("engines.modelsSaveFailed"));
  };
  const test = async () => {
    if (testing || providerOff) return;
    setTesting(true);
    setTested(null);
    setError(null);
    try {
      await api(`/api/instances/${encodeURIComponent(instance.instanceId)}/check`, { method: "POST", body: "{}" });
      await refreshModels(instance.instanceId);
      setTested(t("engines.modelsTestOk"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("engines.modelsSaveFailed"));
    } finally {
      setTesting(false);
    }
  };
  const addModel = async () => {
    const id = draft.trim();
    if (busy || !id) return;
    if (all.includes(id)) { setError(t("engines.modelsAlreadyListed")); return; }
    setBusy("add");
    setError(null);
    const saved = await save({ extraModels: [...ownIds, id] });
    setBusy(null);
    if (saved) { setDraft(""); setError(null); }
  };
  const removeModel = async (id: string) => {
    if (busy) return;
    setBusy(id);
    setError(null);
    const saved = await save({ extraModels: ownIds.filter((model) => model !== id) });
    setBusy(null);
    if (!saved) setError(t("engines.modelsSaveFailed"));
  };
  const row = (id: string, unassociated: boolean) => {
    const label = meta(id)?.label ?? id;
    const vendor = meta(id)?.vendor ?? instance.displayName;
    const individuallyOn = !off.has(id);
    const effective = individuallyOn && !providerOff;
    const disabled = busy !== null || providerOff;
    return (
      <div key={id} className="flex min-h-8 items-center justify-between gap-3 rounded-lg px-1">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className={cn("min-w-0 truncate text-[12px]", effective ? "text-ink" : "text-ink-secondary")} title={id}>{label}</span>
          <span className="shrink-0 text-[11px] text-ink-tertiary">{unassociated ? t("engines.modelsNoVendor") : vendor}</span>
          <span data-model-price className="hidden shrink-0 text-[11px] text-ink-tertiary sm:inline" title={modelPriceTooltip(meta(id)?.price)}>
            {modelPriceText(meta(id)?.price) ?? t("model.price.unknown")}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {unassociated && (
            <button type="button" disabled={busy !== null} onClick={() => void removeModel(id)}
              className="text-[11px] text-danger hover:underline disabled:opacity-50">{t("engines.modelsRemove")}</button>
          )}
          <button
            type="button"
            role="switch"
            aria-checked={effective}
            data-model-switch={id}
            aria-label={t(individuallyOn ? "engines.switchOff" : "engines.switchOn", { name: label })}
            title={providerOff ? t("engines.modelsProviderOff") : undefined}
            disabled={disabled}
            onClick={() => void toggle(id)}
            className={cn("relative flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-40", individuallyOn ? "bg-success" : "bg-control")}
          >
            <span aria-hidden="true" className={cn("absolute size-4 rounded-full bg-white shadow transition-all", individuallyOn ? "start-4" : "start-0.5")} />
          </button>
        </span>
      </div>
    );
  };
  return (
    <details data-model-switches={instance.instanceId} className="group mt-3 border-t border-hairline/40 pt-3">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-md py-1 text-[12px] font-medium text-ink-secondary outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
        <span>{t("engines.modelsTitle")} · {t("engines.modelsMore", { count: String(all.length) })}</span>
        <ChevronDown size={13} aria-hidden="true" className="shrink-0 transition-transform group-open:rotate-180" />
      </summary>
      <p className="mt-1 text-[12px] leading-relaxed text-ink-secondary">{t("engines.modelsHint")}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" data-model-select-all={instance.instanceId} disabled={busy !== null || providerOff}
          onClick={() => void setAll(true)} className="ui-button h-7 px-2 text-[11px] disabled:opacity-50">
          {t("engines.modelsSelectAll")}
        </button>
        <button type="button" data-model-select-none={instance.instanceId} disabled={busy !== null || providerOff}
          title={t("engines.modelsKeepOne")} onClick={() => void setAll(false)} className="ui-button h-7 px-2 text-[11px] disabled:opacity-50">
          {t("engines.modelsSelectNone")}
        </button>
        <button type="button" data-model-only-recommended={instance.instanceId} disabled={busy !== null || providerOff || recommendedModels.length === 0}
          onClick={() => void setRecommended()} className="ui-button h-7 px-2 text-[11px] disabled:opacity-50">
          {t("engines.modelsOnlyRecommended")}
        </button>
        <button type="button" data-model-test={instance.instanceId} disabled={testing || busy !== null || providerOff}
          onClick={() => void test()} className="ui-button h-7 px-2 text-[11px] disabled:opacity-50">
          {testing ? t("engines.modelsTesting") : t("engines.modelsTest")}
        </button>
        {tested && <span role="status" className="text-[11px] text-success">{tested}</span>}
      </div>
      <div className="mt-2 flex items-center justify-between gap-3">
        <span className="text-[11px] text-ink-tertiary">{instance.displayName}</span>
        <button type="button" data-model-fetch={instance.instanceId} disabled={fetching}
          onClick={() => { setFetching(true); setError(null); void refreshModels(instance.instanceId).catch((cause: Error) => setError(cause.message || t("engines.modelsSaveFailed"))).finally(() => setFetching(false)); }}
          className="shrink-0 text-[12px] font-medium text-accent hover:underline disabled:opacity-50">
          {t("engines.modelsFetch")}
        </button>
      </div>
      {providerOff && <p className="mt-2 text-[11px] leading-4 text-warning">{t("engines.modelsProviderOff")}</p>}
      {all.length > 8 && (
        <input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder={t("engines.modelsFilterPlaceholder")}
          aria-label={t("engines.modelsFilterPlaceholder")} spellCheck={false}
          className="mt-2 h-7 w-full rounded-lg border border-hairline/60 bg-inset px-2 text-[12px] text-ink placeholder:text-ink-tertiary focus:outline-none focus:ring-1 focus:ring-accent" />
      )}
      <div className="mt-2 flex flex-col gap-1">
        {filterText ? vendorModels.filter(matchesFilter).map((id) => row(id, false)) : <>
          {recommendedModels.length > 0 && <>
            <div className="px-1 pt-1 text-[11px] font-medium text-ink-tertiary">{t("engines.modelsRecommended")}</div>
            {recommendedModels.map((id) => row(id, false))}
          </>}
          {longTailModels.length > 0 && (recommendedModels.length > 0 ? (
            <details data-model-all={instance.instanceId} className="group/all mt-1">
              <summary className="flex cursor-pointer list-none items-center justify-between rounded-md px-1 py-1 text-[11px] font-medium text-ink-tertiary hover:text-ink-secondary [&::-webkit-details-marker]:hidden">
                <span>{t("engines.modelsAll", { count: String(longTailModels.length) })}</span>
                <ChevronDown size={12} aria-hidden="true" className="transition-transform group-open/all:rotate-180" />
              </summary>
              <div className="flex flex-col gap-1 pt-1">{longTailModels.map((id) => row(id, false))}</div>
            </details>
          ) : (
            <>{longTailModels.map((id) => row(id, false))}</>
          ))}
        </>}
        {ownModels.length > 0 && !filterText && <div className="px-1 pt-2 text-[11px] font-medium text-ink-tertiary">{t("engines.modelsOwnGroup")}</div>}
        {ownModels.filter(matchesFilter).map((id) => row(id, true))}
      </div>
      <div className="mt-2 flex items-center gap-1.5">
        <input value={draft} onChange={(event) => { setDraft(event.target.value); setError(null); }} disabled={busy !== null}
          onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void addModel(); } }}
          placeholder={t("engines.modelsAddPlaceholder")} aria-label={t("engines.modelsAddPlaceholder")} spellCheck={false}
          className="h-7 min-w-0 flex-1 rounded-lg border border-hairline/60 bg-inset px-2 font-mono text-[12px] text-ink placeholder:font-sans placeholder:text-ink-tertiary focus:outline-none focus:ring-1 focus:ring-accent disabled:opacity-50" />
        <button type="button" disabled={busy !== null || !draft.trim()} onClick={() => void addModel()}
          className="ui-button h-7 shrink-0 disabled:opacity-50">{t("engines.modelsAdd")}</button>
      </div>
      {error && <p role="alert" className="mt-1 text-[12px] leading-4 text-danger">{error}</p>}
    </details>
  );
}
