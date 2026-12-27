import { useCallback, useId, useState } from "react";

import { LIVE_VOICE_OPTIONS } from "../../shared/live-call";
import { domesticLiveProvider } from "../../shared/live-providers";
import { t } from "@/lib/i18n";
import { liveDisclosure } from "@/lib/call-mode";
import { useSpeechRouting } from "@/lib/speech-routing";
import { api, useStore, type ConfigStatus } from "@/state/store";
import type { LiveSettings } from "../../shared/wire";
import { LiveKeySetup } from "./LiveKeySetup";
import { LiveProviderSettings } from "./LiveProviderSettings";
import { KeysLink } from "./keys/KeysLink";
import { Select } from "./Select";

const IDLE_CHOICES = [1, 2, 3, 5, 10, 15, 30, 60];

export function LiveCallSettings({ onClose }: { onClose: () => void }) {
  const { state, dispatch } = useStore();
  const live: LiveSettings = state.config?.live ?? { configured: false, voice: "", readTypedReplies: true, idleMinutes: 5 };
  const [saving, setSaving] = useState(false);
  const [changingKey, setChangingKey] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const typedHintId = useId();
  // Stable, so this callback ref runs once when the popover mounts, not on every save.
  const focusOnOpen = useCallback((dialog: HTMLDivElement | null) => {
    dialog?.querySelector<HTMLElement>("select, input, button")?.focus();
  }, []);
  const routing = useSpeechRouting(state.config);
  const azure = live.provider === "azure";
  const domestic = domesticLiveProvider(live.provider);
  // The MengBot aggregate is catalogue-driven: the line it resolved (Seeduplex today, MOSS as fallback) names the
  // voices this call accepts. Static provider voices stay for vendor-direct providers.
  const catalogVoices = domestic?.id === "mengbot" && live.activeVoice ? live.activeVoice.voices : [];
  const voices = catalogVoices.length > 0 ? catalogVoices : domestic && domestic.voices.length > 0 ? domestic.voices : LIVE_VOICE_OPTIONS;
  const voice = live.voice || (voices[0]?.id ?? (domestic ? domestic.model : "marin"));
  const known = voices.some((option) => option.id === voice);
  // The directory's own price sentence for the resolved model (tokens for Seeduplex, per-minute tiers for MOSS).
  const directoryPrice = routing.call?.price?.trim();

  const save = async (patch: Partial<Pick<LiveSettings, "voice" | "readTypedReplies" | "idleMinutes">>) => {
    setSaving(true);
    setError(null);
    try {
      const body = await api<{ live: LiveSettings }>("/api/live/settings", { method: "PATCH", body: JSON.stringify(patch) });
      if (state.config) dispatch({ type: "configStatus", config: { ...state.config, live: body.live } });
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : String(saveError));
    } finally {
      setSaving(false);
    }
  };

  const removeKey = async () => {
    setSaving(true);
    setError(null);
    try {
      const status: ConfigStatus = window.ogb?.setCredential
        ? await window.ogb.setCredential(live.provider === "volcengine" ? "volcengineLiveKey" : "openaiLiveKey", "")
        : await api("/api/config", { method: "PUT", body: JSON.stringify({ live: live.provider === "volcengine" ? { volcengineKey: "" } : { key: "" } }) });
      dispatch({ type: "configStatus", config: status });
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : String(removeError));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      ref={focusOnOpen}
      role="dialog"
      tabIndex={-1}
      aria-label={t("call.live.settings")}
      className="flex w-[300px] max-w-[90vw] flex-col gap-3 rounded-xl border border-hairline bg-panel p-3 text-[13px] text-ink shadow-lg"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        onClose();
      }}
    >
      <LiveProviderSettings />
      <label className="flex items-center justify-between gap-2">
        <span className="text-ink-secondary">{t("call.live.voice")}</span>
        <Select
          size="sm"
          value={voice}
          disabled={saving}
          onChange={(event) => void save({ voice: event.target.value })}
        >
          {!known && voice && <option value={voice}>{voice}</option>}
          {voices.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
        </Select>
      </label>
      <div className="-mt-2 text-[12px] text-ink-tertiary">{t("call.live.voiceNext")}</div>
      <label className="flex items-center justify-between gap-2">
        <span className="text-ink-secondary">{t("call.live.readTyped")}</span>
        <input
          type="checkbox"
          checked={live.readTypedReplies}
          disabled={saving}
          aria-describedby={typedHintId}
          onChange={(event) => void save({ readTypedReplies: event.target.checked })}
        />
      </label>
      <div id={typedHintId} className="-mt-2 text-[12px] text-ink-tertiary">{t("call.live.readTypedHint")}</div>
      <label className="flex items-center justify-between gap-2">
        <span className="text-ink-secondary">{t("call.live.idle")}</span>
        <Select
          size="sm"
          value={live.idleMinutes}
          disabled={saving}
          onChange={(event) => void save({ idleMinutes: Number(event.target.value) })}
        >
          {[...new Set([...IDLE_CHOICES, live.idleMinutes])].sort((a, b) => a - b).map((minutes) => (
            <option key={minutes} value={minutes}>{minutes}</option>
          ))}
        </Select>
      </label>
      <div className="flex items-center justify-between gap-2 border-t border-hairline/60 pt-2">
        <span className="text-ink-secondary">{domestic ? domestic.name : t(azure ? "call.live.azureKey" : "call.live.key")}</span>
        <span className="flex gap-2">
          <button type="button" className="text-accent hover:underline" onClick={() => setChangingKey((open) => !open)}>
            {t("call.live.keyChange")}
          </button>
          {live.keySource === "live" && (
            <button type="button" className="text-danger hover:underline" disabled={saving} onClick={() => void removeKey()}>
              {t("call.live.keyRemove")}
            </button>
          )}
        </span>
      </div>
      {live.keySource !== "live" && azure && <div className="-mt-2 text-[12px] text-ink-tertiary">{t("call.live.azureNeedsKey")}</div>}
      {live.keySource !== "live" && domestic && (
        <div className="-mt-2 text-[12px] text-ink-tertiary">{t("call.live.domesticNeedsKey", { provider: domestic.name })} <KeysLink id="liveKey" purpose="liveCalls" /></div>
      )}
      {live.keySource !== "live" && !azure && !domestic && (
        <div className="-mt-2 text-[12px] text-ink-tertiary">{t(live.keySource === "openai" ? "call.live.keyFromApiKeys" : "call.live.needsKey")} <KeysLink id="openai" purpose="liveCalls" /></div>
      )}
      {changingKey && <LiveKeySetup compact onSaved={() => setChangingKey(false)} />}
      <div data-live-cost data-live-price-source={directoryPrice ? "directory" : "provider"} className="break-words text-[12px] leading-4 text-ink-tertiary">
        {directoryPrice ?? (domestic ? t("call.live.domesticCost") : `${liveDisclosure({ cloudHome: state.config?.cloudHome === true, azure })} ${t(azure ? "call.live.azureCost" : "call.live.cost")}`)}
      </div>
      {error && <div className="text-[12px] text-danger">{error}</div>}
    </div>
  );
}
