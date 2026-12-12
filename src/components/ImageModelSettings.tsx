import { useEffect, useState } from "react";
import { t } from "@/lib/i18n";
import { api, useStore, type ConfigStatus } from "@/state/store";
import { CustomImagePanel, ImagePresetPanel } from "./keys/DomesticPanels";
import { IMAGE_PRESETS } from "./keys/domestic-presets";
import { Switch } from "./SettingsPrimitives";

/** The picture capability's own switches, above the services they govern: the whole capability, and whether a bot may
 * make a picture inside a conversation. Both are off until the person turns them on, so a fresh workspace spends nothing. */
export function ImageCapabilitySwitches() {
  const { state, dispatch } = useStore();
  const image = state.config?.imageGen;
  const [enabled, setEnabled] = useState(image?.enabled === true);
  const [chat, setChat] = useState(image?.chat === true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The panel mounts before the first config arrives, and another window may save while it is open.
  useEffect(() => {
    setEnabled(image?.enabled === true);
    setChat(image?.chat === true);
  }, [image?.enabled, image?.chat]);

  const save = async (patch: { enabled?: boolean; chat?: boolean }) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const config = await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ imageGen: patch }) });
      dispatch({ type: "configStatus", config });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("settings.imageModel.error"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-image-switches className="rounded-xl bg-card p-4">
      <div className="flex items-center justify-between gap-4">
        <label htmlFor="image-gen-enabled" className="text-[13px] font-medium text-ink">{t("settings.imageModel.enable")}</label>
        <Switch id="image-gen-enabled" checked={enabled} disabled={busy} onClick={() => void save({ enabled: !enabled })} />
      </div>
      <p className="mt-2 text-[12px] leading-relaxed text-ink-secondary">{t("settings.imageModel.enableHelp")}</p>
      <div className="mt-3 flex items-center justify-between gap-4">
        <label htmlFor="image-gen-chat" className="text-[13px] font-medium text-ink">{t("settings.imageModel.chat")}</label>
        <Switch id="image-gen-chat" checked={chat} disabled={busy || !enabled} onClick={() => void save({ chat: !chat })} />
      </div>
      <p className="mt-2 text-[12px] leading-relaxed text-ink-secondary">{t("settings.imageModel.chatHelp")}</p>
      {error && <p role="alert" className="mt-2 text-[12px] leading-4 text-danger">{error}</p>}
    </div>
  );
}

/** Picture models: the China-hosted presets and one custom endpoint, configured where models are (Settings > AI).
 * The keys page only points here, so an address, model and key are never typed on two screens. */
export function ImageModelSettings() {
  return (
    <section data-image-settings aria-label={t("settings.imageModel.title")} className="flex min-w-0 flex-col gap-3 px-4">
      <div className="space-y-2">
        <h2 className="text-[22px] font-semibold tracking-tight text-ink">{t("settings.imageModel.title")}</h2>
        <p className="max-w-lg text-[13px] leading-relaxed text-ink-secondary">{t("settings.imageModel.intro")}</p>
      </div>
      <ImageCapabilitySwitches />
      {IMAGE_PRESETS.map((preset) => (
        <div key={preset.id} data-image-card={preset.id} className="rounded-xl bg-card p-4">
          <h3 className="mb-2 text-[14px] font-medium leading-5 text-ink">{t(preset.labelKey)}</h3>
          <ImagePresetPanel preset={preset} />
        </div>
      ))}
      <div data-image-card="custom" className="rounded-xl bg-card p-4">
        <h3 className="mb-2 text-[14px] font-medium leading-5 text-ink">{t("keys.label.imageCustom")}</h3>
        <CustomImagePanel />
      </div>
    </section>
  );
}
