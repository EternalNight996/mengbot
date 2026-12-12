import { useEffect, useState } from "react";
import { api, useStore, type ConfigStatus } from "@/state/store";
import { t } from "@/lib/i18n";
import { Card, Switch } from "./SettingsPrimitives";

/** The same field look the key screens use; kept local so this screen never depends on the keys page. */
const FIELD = "h-8 w-full min-w-0 rounded-lg border border-hairline/60 bg-inset px-3 font-mono text-[13px] leading-8 text-ink placeholder:text-ink-tertiary focus:outline-none focus-visible:ring-2 focus-visible:ring-focus/60 disabled:opacity-60";

/** An outside video model: its address, model and key, plus the switch that lets bots ask it for a clip.
 * Nothing is reached while the switch is off, and the key is write-only: the server answers with whether one is on file.
 * The address and model are saved together, so a half-filled service never looks ready. */
export function VideoModelSettings() {
  const { state, dispatch } = useStore();
  const video = state.config?.videoGen;
  const [enabled, setEnabled] = useState(video?.enabled === true);
  const [baseUrl, setBaseUrl] = useState(video?.baseUrl ?? "");
  const [model, setModel] = useState(video?.model ?? "");
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  // The settings screen mounts before the first config arrives, and another window may save while it is open.
  useEffect(() => {
    setEnabled(video?.enabled === true);
    setBaseUrl(video?.baseUrl ?? "");
    setModel(video?.model ?? "");
  }, [video?.enabled, video?.baseUrl, video?.model]);

  const send = async (patch: Record<string, unknown>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const config = await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ videoGen: patch }) });
      dispatch({ type: "configStatus", config });
      setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("settings.video.error"));
    } finally {
      setBusy(false);
    }
  };

  const saveConnection = async () => {
    const typed = apiKey.trim();
    setApiKey("");
    if (!typed) {
      await send({ baseUrl: baseUrl.trim(), model: model.trim() });
      return;
    }
    // The desktop keeps the key in the OS store under its own name; elsewhere it is saved with the connection.
    if (window.ogb?.setCredential) {
      setBusy(true);
      setError(null);
      setSaved(false);
      try {
        dispatch({ type: "configStatus", config: await window.ogb.setCredential("videoGenApiKey", typed) });
        await send({ baseUrl: baseUrl.trim(), model: model.trim() });
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : t("settings.video.error"));
        setBusy(false);
      }
      return;
    }
    await send({ baseUrl: baseUrl.trim(), model: model.trim(), apiKey: typed });
  };

  const ready = video?.configured === true && enabled;
  return (
    <Card title={t("settings.video.title")} subtitle={t("settings.video.intro")}>
      <div data-video-settings className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-4">
          <label htmlFor="video-gen-enabled" className="text-[13px] font-medium text-ink">{t("settings.video.enable")}</label>
          <Switch id="video-gen-enabled" checked={enabled} disabled={busy}
            onClick={() => void send({ enabled: !enabled, baseUrl: baseUrl.trim(), model: model.trim() })} />
        </div>
        <p className="text-[12px] leading-relaxed text-ink-secondary">{t("settings.video.enableHelp")}</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-[12px] leading-4 text-ink-secondary">
            {t("settings.video.address")}
            <input
              data-video-address
              type="url"
              value={baseUrl}
              onChange={(event) => { setError(null); setSaved(false); setBaseUrl(event.target.value); }}
              placeholder="https://ark.cn-beijing.volces.com/api/v3"
              autoComplete="off"
              spellCheck={false}
              className={FIELD}
            />
          </label>
          <label className="flex flex-col gap-1 text-[12px] leading-4 text-ink-secondary">
            {t("settings.video.model")}
            <input
              data-video-model
              type="text"
              value={model}
              onChange={(event) => { setError(null); setSaved(false); setModel(event.target.value); }}
              placeholder={t("settings.video.modelPlaceholder")}
              autoComplete="off"
              spellCheck={false}
              className={FIELD}
            />
          </label>
        </div>
        <p className="text-[12px] leading-relaxed text-ink-secondary">{t("settings.video.addressHint")}</p>
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex min-w-[min(100%,14rem)] flex-1 flex-col gap-1 text-[12px] leading-4 text-ink-secondary">
            {t("settings.video.key")}
            <input
              data-video-key
              type="password"
              value={apiKey}
              onChange={(event) => { setError(null); setSaved(false); setApiKey(event.target.value); }}
              autoComplete="off"
              spellCheck={false}
              placeholder={video?.keyConfigured ? t("settings.video.keySaved") : t("settings.video.keyPlaceholder")}
              className={FIELD}
            />
          </label>
          <button type="button" data-video-save className="ui-button ui-button-primary shrink-0" disabled={busy} onClick={() => void saveConnection()}>
            {busy ? t("settings.threads.saving") : t("settings.video.save")}
          </button>
        </div>
        <p className="text-[12px] leading-relaxed text-ink-secondary">{t("settings.video.keyHint")}</p>
        {ready
          ? <p role="status" className="text-[12px] leading-4 text-success">{t("settings.video.ready")}</p>
          : <p className="text-[12px] leading-4 text-ink-secondary">{t("settings.video.notReady")}</p>}
        {saved && <p role="status" className="text-[12px] leading-4 text-success">{t("settings.video.saved")}</p>}
        {error && <p role="alert" className="text-[12px] leading-4 text-danger">{error}</p>}
      </div>
    </Card>
  );
}
