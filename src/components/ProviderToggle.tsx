import { useState } from "react";
import { api, useStore, type InstanceInfo } from "@/state/store";
import { ApiError } from "@/state/api";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { setEngineDisabled, useDisabledEngines } from "@/lib/engine-disable";
import { ConfirmDialog } from "./ConfirmDialog";

/** The switch that takes a provider in and out of every model list. The server owns it: off while in use asks first,
 * then moves every bot and default that names it to another provider that is on. */
export function ProviderToggle({ instance, title, hint, className }: {
  instance: InstanceInfo;
  title?: string;
  /** One sentence on what this switch does *not* mean, for the cards where a second switch sits beside it. */
  hint?: string;
  className?: string;
}) {
  const { dispatch } = useStore();
  const locallyDisabled = useDisabledEngines();
  const [switching, setSwitching] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = title ?? instance.displayName;
  const disabled = instance.enabled === false || locallyDisabled.has(instance.instanceId);
  const label = t(disabled ? "engines.switchOn" : "engines.switchOff", { name });
  const switchProvider = async (nextDisabled: boolean, reassign = false) => {
    if (switching) return;
    setSwitching(true);
    setError(null);
    setEngineDisabled(instance.instanceId, nextDisabled);
    try {
      const answer = await api<{ instances?: InstanceInfo[] }>(`/api/instances/${encodeURIComponent(instance.instanceId)}`, {
        method: "PATCH",
        body: JSON.stringify(nextDisabled ? { enabled: false, ...(reassign ? { reassign: true } : {}) } : { enabled: true }),
      });
      if (Array.isArray(answer?.instances)) dispatch({ type: "instances", instances: answer.instances });
      setEngineDisabled(instance.instanceId, false);
      setConfirmOff(false);
    } catch (cause) {
      setEngineDisabled(instance.instanceId, !nextDisabled);
      if (nextDisabled && cause instanceof ApiError && cause.status === 409) {
        if (cause.body?.canReassign === true) { setConfirmOff(true); return; }
        setError(t("engines.switchOffNone"));
        return;
      }
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSwitching(false);
    }
  };
  return (
    <span className={cn("inline-flex flex-col items-end gap-1", className)}>
      <button
        type="button"
        role="switch"
        aria-checked={!disabled}
        data-engine-switch={instance.instanceId}
        aria-label={label}
        title={hint ? `${label} · ${hint}` : label}
        disabled={switching}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          void switchProvider(!disabled);
        }}
        className={cn("relative flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50", disabled ? "bg-control" : "bg-success")}
      >
        <span aria-hidden="true" className={cn("absolute size-4 rounded-full bg-white shadow transition-all", disabled ? "start-0.5" : "start-4")} />
      </button>
      {error && <span role="alert" className="max-w-[220px] text-right text-[11px] leading-3 text-danger">{error}</span>}
      <ConfirmDialog
        open={confirmOff}
        title={t("engines.switchOffTitle", { name })}
        body={t("engines.switchOffBody")}
        confirmLabel={t("engines.switchOffConfirm")}
        onCancel={() => { setConfirmOff(false); setEngineDisabled(instance.instanceId, false); }}
        onConfirm={() => void switchProvider(true, true)}
        pending={switching}
        tone="neutral"
      />
    </span>
  );
}
