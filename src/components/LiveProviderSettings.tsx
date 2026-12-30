import { useState } from "react";

import { t } from "@/lib/i18n";
import { api, useStore } from "@/state/store";
import { DOMESTIC_LIVE_PROVIDERS, domesticLiveProvider } from "../../shared/live-providers";
import type { LiveProviderChoice, LiveSettings } from "../../shared/wire";
import { Select } from "./Select";

type ProviderPatch = Partial<Pick<LiveSettings, "provider" | "azureEndpoint" | "azureDeployment" | "liveEndpoint" | "liveModel" | "voice">>;

const FIELD = "w-full rounded-lg border border-hairline bg-inset px-2.5 py-1.5 text-[13px] text-ink outline-none focus:border-accent/60";

/** The provider a Live call runs on: OpenAI itself, Azure, or one China-hosted realtime model.
 * A China-hosted provider keeps its address and model here, editable, because a vendor that
 * renames either is a settings change rather than a new release. */
export function LiveProviderSettings() {
  const { state, dispatch } = useStore();
  const live: LiveSettings = state.config?.live ?? { configured: false, voice: "", readTypedReplies: true, idleMinutes: 5 };
  const provider: LiveProviderChoice = live.provider ?? "openai";
  const domestic = domesticLiveProvider(provider);
  // Seeduplex has one published address/model and its own Speech API Key; do not offer editable relay fields.
  const native = domestic?.protocol === "seeduplex";

  const [endpoint, setEndpoint] = useState(live.azureEndpoint ?? "");
  const [deployment, setDeployment] = useState(live.azureDeployment ?? "");
  const [socket, setSocket] = useState(live.liveEndpoint ?? "");
  const [model, setModel] = useState(live.liveModel ?? "");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [verdict, setVerdict] = useState<{ ok: boolean; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const azureChanged = endpoint.trim() !== (live.azureEndpoint ?? "") || deployment.trim() !== (live.azureDeployment ?? "");
  const domesticChanged = socket.trim() !== (live.liveEndpoint ?? "") || model.trim() !== (live.liveModel ?? "");

  /** Opens one real session to the chosen provider, so a wrong key or address shows here and not mid-call. */
  const test = async () => {
    if (testing) return;
    setTesting(true);
    setVerdict(null);
    setError(null);
    try {
      const result = await api<{ ok: true; latencyMs: number; provider: string } | { ok: false; reason: string }>(
        "/api/live/domestic/test",
        { method: "POST", body: "{}", timeoutMs: 25_000 },
      );
      setVerdict(result.ok
        ? { ok: true, text: t("call.live.testOk", { provider: result.provider, ms: String(result.latencyMs) }) }
        : { ok: false, text: t("call.live.testFailed", { reason: result.reason }) });
    } catch (failure) {
      setVerdict({ ok: false, text: failure instanceof Error ? failure.message : String(failure) });
    } finally {
      setTesting(false);
    }
  };

  const save = async (patch: ProviderPatch) => {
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

  return (
    <div className="flex flex-col gap-2">
      <label className="flex items-center justify-between gap-2">
        <span className="text-[13px] text-ink-secondary">{t("call.live.provider")}</span>
        <Select
          size="sm"
          value={provider}
          disabled={saving}
          onChange={(event) => void save({ provider: event.target.value as LiveProviderChoice })}
        >
          <option value="openai">{t("call.live.provider.openai")}</option>
          <option value="azure">{t("call.live.provider.azure")}</option>
          {DOMESTIC_LIVE_PROVIDERS.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
        </Select>
      </label>
      {provider === "mengbot" && live.activeVoice && (
        <div data-live-active-voice className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg border border-hairline/50 bg-inset px-2.5 py-1.5 text-[11.5px] text-ink-secondary">
          <span className="font-medium text-ink">{live.activeVoice.providerName}</span>
          <code data-live-active-model dir="ltr" className="max-w-full break-all font-mono text-[11px] text-ink-tertiary">{live.activeVoice.model}</code>
        </div>
      )}
      {provider === "azure" && (
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void save({ azureEndpoint: endpoint.trim(), azureDeployment: deployment.trim() });
          }}
        >
          <label className="flex flex-col gap-1">
            <span className="text-[12px] text-ink-secondary">{t("call.live.azureEndpoint")}</span>
            <input
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              value={endpoint}
              placeholder="https://my-resource.openai.azure.com"
              onChange={(event) => setEndpoint(event.target.value)}
              className={FIELD}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] text-ink-secondary">{t("call.live.azureDeployment")}</span>
            <input
              type="text"
              autoComplete="off"
              spellCheck={false}
              value={deployment}
              placeholder="gpt-live-1"
              onChange={(event) => setDeployment(event.target.value)}
              className={FIELD}
            />
          </label>
          <div className="text-[12px] text-ink-tertiary">{t("call.live.azureHint")}</div>
          {azureChanged && (
            <button
              type="submit"
              disabled={saving}
              className="self-start rounded-lg bg-accent px-3 py-1.5 text-[13px] font-medium text-white hover:brightness-110 disabled:opacity-50"
            >
              {t("common.save")}
            </button>
          )}
        </form>
      )}
      {domestic && (
        <form
          className="flex flex-col gap-2"
          data-live-provider={domestic.id}
          onSubmit={(event) => {
            event.preventDefault();
            void save(native ? { voice: live.voice } : { liveEndpoint: socket.trim(), liveModel: model.trim() });
          }}
        >
          {native ? (
            <>
              <div data-live-native-pins className="rounded-lg border border-hairline bg-inset px-2.5 py-1.5 font-mono text-[11px] leading-relaxed text-ink-secondary">
                <div>{domestic.endpoint}</div>
                <div>{domestic.model} · PCM 16 kHz → 24 kHz · audio only</div>
              </div>
              <label className="flex flex-col gap-1">
                <span className="text-[12px] text-ink-secondary">{t("call.live.voice")}</span>
                <Select size="sm" value={live.voice} disabled={saving} onChange={(event) => void save({ voice: event.target.value })}>
                  {domestic.voices.map((voice) => <option key={voice.id} value={voice.id}>{voice.label}</option>)}
                </Select>
              </label>
              <div className="text-[12px] text-ink-tertiary">Volcengine Speech API Key · X-Api-Key · 豆包 Seeduplex 1.2.6.1</div>
            </>
          ) : (
            <>
              <label className="flex flex-col gap-1">
                <span className="text-[12px] text-ink-secondary">{t("call.live.endpoint")}</span>
                <input type="url" inputMode="url" autoComplete="off" spellCheck={false} value={socket} placeholder={domestic.endpoint || "wss://…"} onChange={(event) => setSocket(event.target.value)} className={FIELD} />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[12px] text-ink-secondary">{t("call.live.model")}</span>
                <input type="text" autoComplete="off" spellCheck={false} value={model} placeholder={domestic.model || "model-id"} onChange={(event) => setModel(event.target.value)} className={FIELD} />
              </label>
              <div className="text-[12px] text-ink-tertiary">{t("call.live.domesticHint")}</div>
              <div data-live-domestic-pending className="text-[12px] text-ink-tertiary">{t("call.live.domesticPending")}</div>
            </>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-live-test
              disabled={testing || saving}
              onClick={() => void test()}
              className="rounded-lg bg-control px-3 py-1.5 text-[13px] text-ink hover:bg-raised-hover disabled:opacity-50"
            >
              {testing ? t("call.live.testing") : t("call.live.test")}
            </button>
            {domesticChanged && (
              <button
                type="submit"
                disabled={saving}
                className="self-start rounded-lg bg-accent px-3 py-1.5 text-[13px] font-medium text-white hover:brightness-110 disabled:opacity-50"
              >
                {t("common.save")}
              </button>
            )}
            {domestic.docsUrl && (
              <a className="text-[12px] text-accent hover:underline" href={domestic.docsUrl} target="_blank" rel="noreferrer">
                {t("call.live.domesticDocs")}
              </a>
            )}
          </div>
        </form>
      )}
      {verdict && (
        <div role="status" data-live-test-result={verdict.ok ? "ok" : "failed"} className={verdict.ok ? "text-[12px] text-success" : "text-[12px] text-danger"}>
          {verdict.text}
        </div>
      )}
      {error && <div className="text-[12px] text-danger">{error}</div>}
    </div>
  );
}
