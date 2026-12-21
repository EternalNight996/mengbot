import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { api, useStore, type InstanceInfo } from "@/state/store";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { modelPriceText, modelPriceTooltip } from "@/lib/model-price";
import { Select } from "./Select";
import {
  AUTO_MODEL_TYPE, INSTANCE_MODEL_TYPES, MODEL_TYPES_CHANGED_EVENT, effectiveInstanceModelType, hasInstanceModelTypeMetadata,
  instanceModelTypeLabelKey, isInstanceModelType, selectableInstanceModelTypes, type InstanceModelType, type ModelTypeChoice,
} from "@/lib/model-types";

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
  const [addType, setAddType] = useState<ModelTypeChoice>("chat");
  const [typeDrafts, setTypeDrafts] = useState<Record<string, ModelTypeChoice>>({});
  const [typeErrors, setTypeErrors] = useState<Record<string, string>>({});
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
  // The server decides which types each provider can really route. A server that sends no type
  // metadata keeps the old model list untouched: no badge, no dropdown, no modelTypes in a PATCH.
  const hasTypeMetadata = all.some((id) => hasInstanceModelTypeMetadata(meta(id)));
  const addTypes = INSTANCE_MODEL_TYPES.filter((type) => options.some((option) => selectableInstanceModelTypes(option).includes(type)));
  // Only a provider that can really route something besides chat gets a choice while adding.
  const canChooseAddType = addTypes.includes("realtime");
  const chosenAddType: ModelTypeChoice = addType !== AUTO_MODEL_TYPE && isInstanceModelType(addType) && addTypes.includes(addType) ? addType : AUTO_MODEL_TYPE;
  const patchInstance = async (patch: Record<string, unknown>): Promise<void> => {
    const answer = await api<{ instances?: InstanceInfo[] }>(`/api/instances/${encodeURIComponent(instance.instanceId)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    if (Array.isArray(answer?.instances)) dispatch({ type: "instances", instances: answer.instances });
    // A type change moves rows between /api/ai-models buckets; tell an open AI settings page to reload them.
    if ((Object.hasOwn(patch, "modelTypes") || Object.hasOwn(patch, "extraModels")) && typeof window !== "undefined") {
      window.dispatchEvent(new Event(MODEL_TYPES_CHANGED_EVENT));
    }
  };
  const save = async (patch: Record<string, unknown>): Promise<boolean> => {
    try {
      await patchInstance(patch);
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("engines.modelsSaveFailed"));
      return false;
    }
  };
  /** Every explicit choice on this instance, so one row can be changed without another losing its override. */
  const declaredModelTypes = (): Record<string, InstanceModelType> => {
    const declared: Record<string, InstanceModelType> = {};
    for (const option of options) {
      if (isInstanceModelType(option.declaredType)) declared[option.id] = option.declaredType;
    }
    return declared;
  };
  const saveType = async (id: string, raw: string) => {
    if (busy !== null || providerOff) return;
    const option = meta(id);
    if (!hasInstanceModelTypeMetadata(option)) return;
    if (raw !== AUTO_MODEL_TYPE && !selectableInstanceModelTypes(option).includes(raw as InstanceModelType)) return;
    const choice: ModelTypeChoice = raw === AUTO_MODEL_TYPE ? AUTO_MODEL_TYPE : raw as InstanceModelType;
    setTypeDrafts((current) => ({ ...current, [id]: choice }));
    setTypeErrors((current) => { const next = { ...current }; delete next[id]; return next; });
    setError(null);
    setBusy(`type:${id}`);
    try {
      // null clears the override; the adapter chooses the type again. Other explicit choices stay as they were.
      await patchInstance({ modelTypes: { ...declaredModelTypes(), [id]: choice === AUTO_MODEL_TYPE ? null : choice } });
      setTypeDrafts((current) => { const next = { ...current }; delete next[id]; return next; });
    } catch (cause) {
      // Drop the optimistic value: the select shows the instance record again, with the reason beside that row.
      setTypeDrafts((current) => { const next = { ...current }; delete next[id]; return next; });
      const message = cause instanceof Error && cause.message ? cause.message : t("engines.modelType.saveFailed");
      setTypeErrors((current) => ({ ...current, [id]: message }));
    } finally {
      setBusy(null);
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
    await save({ disabledModels: [...next] });
    // save() keeps the server's explanation (for example why no chat-capable model can be turned off).
    setBusy(null);
  };
  const setRecommended = async () => {
    if (busy || providerOff) return;
    const keep = recommendedModels.length ? recommendedModels : [instance.models.default].filter(Boolean);
    setBusy("all");
    setError(null);
    await save({ disabledModels: all.filter((id) => !keep.includes(id)) });
    setBusy(null);
  };
  const setAll = async (enabled: boolean) => {
    if (busy || providerOff) return;
    // The provider keeps one model so a bot always has somewhere to run; "clear all" means all but that one.
    const keep = all.find((id) => id === instance.models.default) ?? all[0]!;
    setBusy("all");
    setError(null);
    await save({ disabledModels: enabled ? [] : all.filter((id) => id !== keep) });
    setBusy(null);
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
    const patch: Record<string, unknown> = { extraModels: [...ownIds, id] };
    // Automatic writes no override. An explicit choice is saved with the model in one PATCH.
    if (canChooseAddType && chosenAddType !== AUTO_MODEL_TYPE) {
      patch.modelTypes = { ...declaredModelTypes(), [id]: chosenAddType };
    }
    const saved = await save(patch);
    setBusy(null);
    if (saved) { setDraft(""); setAddType("chat"); setError(null); }
  };
  const removeModel = async (id: string) => {
    if (busy) return;
    setBusy(id);
    setError(null);
    // Removing an extra model also drops its type override on the server. Sending that removed id in
    // modelTypes would now be rejected as a ghost key, so only extraModels belongs in this PATCH.
    // A refusal (for example, no chat-capable model would remain) keeps the server's message visible.
    await save({ extraModels: ownIds.filter((model) => model !== id) });
    setBusy(null);
  };
  /** The adapter's type for a row with no override: shown as "Auto · Chat" until a person pins one. */
  const autoTypeLabel = (option: InstanceInfo["models"]["options"][number] | undefined) => {
    if (isInstanceModelType(option?.declaredType)) return t("engines.modelType.autoAdapter");
    return `${t("engines.modelType.auto")} · ${t(instanceModelTypeLabelKey(effectiveInstanceModelType(option)))}`;
  };
  const typeControl = (id: string, label: string) => {
    const option = meta(id);
    if (!hasInstanceModelTypeMetadata(option)) return null;
    const allowed = selectableInstanceModelTypes(option);
    const effective = effectiveInstanceModelType(option);
    const declared = isInstanceModelType(option?.declaredType) ? option.declaredType : undefined;
    // A hand-edited or older config may declare a type this provider cannot run. Say that loudly:
    // showing the provider's available type instead would label the unusable row as if it were usable.
    if (option?.routable === false || (declared !== undefined && !allowed.includes(declared))) {
      const text = t("engines.modelType.unsupported", { type: t(instanceModelTypeLabelKey(effective)) });
      return (
        <span data-model-type-unsupported={id} role="status" title={text} aria-label={text}
          className="shrink-0 rounded-full border border-warning/30 bg-warning/10 px-1.5 text-[11px] leading-4 text-warning">
          {text}
        </span>
      );
    }
    // One possible type is not a choice: read it as a tag. This also keeps chat-only plans honest.
    if (allowed.length <= 1) {
      const only = allowed[0] ?? effective;
      return (
        <span data-model-type-readonly={id} title={t("engines.modelType.label")}
          className="shrink-0 rounded-full border border-hairline/50 bg-raised px-1.5 text-[11px] leading-4 text-ink-secondary">
          {t(instanceModelTypeLabelKey(only))}
        </span>
      );
    }
    const value = typeDrafts[id] ?? declared ?? AUTO_MODEL_TYPE;
    return (
      <Select size="sm" data-model-type={id} value={value} title={t("engines.modelType.hint")}
        aria-label={t("engines.modelType.forModel", { name: label })} disabled={busy !== null || providerOff}
        onChange={(event) => void saveType(id, event.target.value)} className="w-40 shrink-0">
        <option value={AUTO_MODEL_TYPE}>{autoTypeLabel(option)}</option>
        {allowed.includes("chat") && <option value="chat">{t("engines.modelType.chat")}</option>}
        {allowed.includes("realtime") && <option value="realtime">{t("engines.modelType.realtime")}</option>}
      </Select>
    );
  };
  const row = (id: string, unassociated: boolean) => {
    const option = meta(id);
    const label = option?.label ?? id;
    const vendor = option?.vendor ?? instance.displayName;
    const individuallyOn = !off.has(id);
    const effective = individuallyOn && !providerOff;
    const disabled = busy !== null || providerOff;
    return (
      <div key={id} className="flex flex-col">
        <div data-model-row={id} className="flex min-h-8 items-center justify-between gap-3 rounded-lg px-1">
          <span className="flex min-w-0 items-baseline gap-2">
            <span className={cn("min-w-0 truncate text-[12px]", effective ? "text-ink" : "text-ink-secondary")} title={id}>{label}</span>
            <span className="shrink-0 text-[11px] text-ink-tertiary">{unassociated ? t("engines.modelsNoVendor") : vendor}</span>
            <span data-model-price className="hidden shrink-0 text-[11px] text-ink-tertiary sm:inline" title={modelPriceTooltip(option?.price)}>
              {modelPriceText(option?.price) ?? t("model.price.unknown")}
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-2">
            {typeControl(id, label)}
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
        {typeErrors[id] && <p role="alert" data-model-type-error={id} className="mt-0.5 rounded-lg px-1 text-[11px] leading-4 text-danger">{typeErrors[id]}</p>}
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
      {hasTypeMetadata && <p data-model-type-hint className="mt-1 text-[11px] leading-4 text-ink-tertiary">{t("engines.modelType.hint")}</p>}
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
        {canChooseAddType && (
          <Select size="sm" data-model-add-type value={chosenAddType} disabled={busy !== null} title={t("engines.modelType.hint")}
            aria-label={t("engines.modelType.add")} onChange={(event) => setAddType(event.target.value === AUTO_MODEL_TYPE ? AUTO_MODEL_TYPE : isInstanceModelType(event.target.value) ? event.target.value : AUTO_MODEL_TYPE)}
            className="w-36 shrink-0">
            <option value={AUTO_MODEL_TYPE}>{t("engines.modelType.autoAdapter")}</option>
            {addTypes.includes("chat") && <option value="chat">{t("engines.modelType.chat")}</option>}
            {addTypes.includes("realtime") && <option value="realtime">{t("engines.modelType.realtime")}</option>}
          </Select>
        )}
        <button type="button" disabled={busy !== null || !draft.trim()} onClick={() => void addModel()}
          className="ui-button h-7 shrink-0 disabled:opacity-50">{t("engines.modelsAdd")}</button>
      </div>
      {error && <p role="alert" className="mt-1 text-[12px] leading-4 text-danger">{error}</p>}
    </details>
  );
}
