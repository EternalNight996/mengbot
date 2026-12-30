// Security: the harness holds the cloud provider keys; the renderer never talks to ElevenLabs or Fish Audio itself.
import { useEffect, useRef, useState } from "react";
import { Check, Loader2, Volume2 } from "lucide-react";

import { api, useStore, type Bot, type ConfigStatus } from "@/state/store";
import { useDesktopCapabilities } from "@/components/DesktopCapabilities";
import { speaker } from "@/lib/voice";
import { useSpeech } from "@/lib/voice/useSpeech";
import {
  listLocalSystemVoices,
  localSystemVoicesAvailable,
  remoteSystemVoice,
  remoteVoiceProvider,
  setRemoteSystemVoice,
  setRemoteVoiceProvider,
  type RemoteVoiceProvider,
} from "@/lib/local-voice";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { refreshSpeechRouting, useSpeechRouting } from "@/lib/speech-routing";
import { voiceKeyDraftValue, type VoiceKeyDraft } from "@/lib/voice-key-draft";
import { VoicePicker, type PickerVoice } from "./VoicePicker";
import { Select } from "./Select";
import { Switch } from "./SettingsPrimitives";
import { KeysLink } from "./keys/KeysLink";

const SAMPLE = "Morning. Overnight the tests went green, and I left two notes for you in the thread.";
const FISH_MODELS = [
  { value: "s2.1-pro", label: "voice.fish.modelPro" },
  { value: "s2.1-pro-free", label: "voice.fish.modelFree" },
] as const;
type FishModel = (typeof FISH_MODELS)[number]["value"];

export function VoiceSettings({
  bot,
  onPatch,
  workspaceConfigurationLocked = false,
}: {
  bot: Bot;
  onPatch: (patch: Partial<Pick<Bot, "voice" | "speakReplies" | "voiceNotes">>) => void;
  workspaceConfigurationLocked?: boolean;
}) {
  const { state, dispatch } = useStore();
  const tts = state.config?.tts;
  const routing = useSpeechRouting(state.config);
  const effectiveTts = routing.tts;

  const [keyDraft, setKeyDraft] = useState<VoiceKeyDraft>({ provider: null, value: "" });
  const [serverUrl, setServerUrl] = useState("");
  const [model, setModel] = useState("");
  const [saving, setSaving] = useState(false);
  const [savingServer, setSavingServer] = useState(false);
  const [savingFishModel, setSavingFishModel] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [voices, setVoices] = useState<Array<{ id: string; label: string; description?: string }>>([]);
  const [loadingVoices, setLoadingVoices] = useState(false);
  const [addingVoice, setAddingVoice] = useState<PickerVoice | null>(null);
  const addGeneration = useRef(0);
  const [addError, setAddError] = useState<string | null>(null);
  const [voiceQuery, setVoiceQuery] = useState("");
  const [searchedQuery, setSearchedQuery] = useState("");

  const { capabilities } = useDesktopCapabilities();
  const speech = useSpeech();
  const preparingSample = speech.status === "preparing" && speech.botId === bot.id && !speech.messageId;
  const localMacClient = workspaceConfigurationLocked && localSystemVoicesAvailable();
  const [deviceProvider, setDeviceProvider] = useState<RemoteVoiceProvider>(() => remoteVoiceProvider());
  const [deviceVoice, setDeviceVoice] = useState(() => remoteSystemVoice(bot.id));
  const usesLocalSystem = localMacClient && deviceProvider === "system";
  const provider = effectiveTts?.source === "mb" ? "mengbot" : tts?.provider ?? "elevenlabs";
  const mengbotActive = provider === "mengbot" || effectiveTts?.source === "mb";
  const searchable = (provider === "fish" || provider === "elevenlabs" || provider === "gemini") && !usesLocalSystem;
  const voiceSearch = searchable && provider !== "gemini" ? searchedQuery : "";
  const pickedVoice = searchable && provider !== "gemini" ? (bot.voice ?? "") : "";
  const cloudProvider = provider === "gemini"
    ? { id: "gemini" as const, name: "Gemini", credential: "geminiTtsKey" as const, configField: "geminiKey" as const,
        placeholder: t("voice.gemini.keyPlaceholder"), keyUrl: "https://aistudio.google.com/api-keys" }
    : provider === "fish"
    ? {
        id: "fish" as const,
        name: "Fish Audio",
        credential: "fishAudioKey" as const,
        configField: "fishKey" as const,
        placeholder: t("voice.fish.keyPlaceholder"),
        keyUrl: "https://fish.audio/app/api-keys/",
      }
    : provider === "elevenlabs"
      ? {
          id: "elevenlabs" as const,
          name: "ElevenLabs",
          credential: "ttsKey" as const,
          configField: "key" as const,
          placeholder: t("voice.elevenlabs.keyPlaceholder"),
          keyUrl: "https://elevenlabs.io/app/settings/api-keys",
        }
      : null;
  const key = cloudProvider ? voiceKeyDraftValue(keyDraft, cloudProvider.id) : "";
  const hostProviderLabel = provider === "gemini" ? t("voice.hostLabel", { provider: "Gemini" }) : provider === "fish"
    ? t("voice.hostLabel", { provider: t("voice.fish.label") })
    : provider === "elevenlabs"
      ? t("voice.hostLabel", { provider: t("voice.elevenlabs.label") })
      : provider === "chatterbox"
        ? t("voice.hostLabel", { provider: t("voice.chatterboxLabel") })
        : provider === "xai" ? t("voice.grok.host") : provider === "deepseek" ? t("voice.deepseek.host") : t("voice.host");
  const systemVoicesAvailable = capabilities.host.platform === "darwin" || capabilities.host.platform === "win32";
  const hostConfigured = Boolean(tts?.configured);
  const included = Boolean(tts?.included);
  const configured = usesLocalSystem || hostConfigured;

  // The bot's own voice only counts when the gateway accepts it; anything else (for example an old ElevenLabs id)
  // falls back to the voice the aggregate will really use.
  const mengbotVoices = mengbotActive ? effectiveTts?.voices ?? [] : [];
  const fallbackMengbotVoice = (mengbotVoices.find((voice) => voice.id === effectiveTts?.voice) ?? mengbotVoices[0])?.id || effectiveTts?.voice || tts?.voice || "female-shaonv";
  const isWhitelistedMengbotVoice = (id: string | undefined): id is string => Boolean(id && (mengbotVoices.length === 0 || mengbotVoices.some((voice) => voice.id === id)));
  const chosenVoice = usesLocalSystem ? deviceVoice : mengbotActive ? (isWhitelistedMengbotVoice(bot.voice) ? bot.voice : fallbackMengbotVoice) : (bot.voice ?? "");
  const voiceOptions = mengbotVoices.length ? mengbotVoices : voices;
  const voiceFallbackApplied = mengbotActive && Boolean(bot.voice) && !isWhitelistedMengbotVoice(bot.voice);
  const chosenMengbotVoice = mengbotVoices.find((voice) => voice.id === chosenVoice);
  const mengbotVoiceLabel = chosenMengbotVoice && chosenMengbotVoice.label !== chosenVoice ? `${chosenMengbotVoice.label} (${chosenVoice})` : chosenVoice || "—";

  useEffect(() => {
    setDeviceVoice(remoteSystemVoice(bot.id));
  }, [bot.id]);

  const sampleVoice = usesLocalSystem ? deviceVoice : mengbotActive ? chosenVoice : bot.voice;
  useEffect(() => () => {
    const playing = speaker.state;
    if (playing.status !== "idle" && playing.botId === bot.id && !playing.messageId) speaker.stop();
  }, [bot.id, sampleVoice, provider]);

  useEffect(() => {
    const timer = setTimeout(() => setSearchedQuery(voiceQuery.trim()), 300);
    return () => clearTimeout(timer);
  }, [voiceQuery]);

  useEffect(() => setVoiceQuery(""), [provider]);

  useEffect(() => {
    setServerUrl(tts?.baseUrl ?? "");
    setModel(tts?.model ?? "");
  }, [tts?.baseUrl, tts?.model]);

  // Security: discard the draft on every provider change, and keep it tagged, so one provider's credential never goes
  // to another service.
  useEffect(() => {
    setKeyDraft({ provider: null, value: "" });
  }, [provider]);

  useEffect(() => setVoices([]), [provider, usesLocalSystem]);

  useEffect(() => {
    if (usesLocalSystem) {
      const load = () => setVoices(listLocalSystemVoices());
      load();
      window.speechSynthesis.addEventListener("voiceschanged", load);
      return () => window.speechSynthesis.removeEventListener("voiceschanged", load);
    }
    if (!hostConfigured) {
      setVoices([]);
      return;
    }
    let alive = true;
    setLoadingVoices(true);
    const params = new URLSearchParams();
    if (voiceSearch) params.set("q", voiceSearch);
    if (provider === "fish" && pickedVoice) params.set("current", pickedVoice);
    const query = params.toString();
    api(`/api/tts/voices${query ? `?${query}` : ""}`)
      .then((r: { voices?: typeof voices; error?: string }) => {
        if (!alive) return;
        setVoices(r.voices ?? []);
        if (r.error) setError(r.error);
      })
      .catch(() => alive && setVoices([]))
      .finally(() => alive && setLoadingVoices(false));
    return () => {
      alive = false;
    };
  }, [hostConfigured, provider, usesLocalSystem, voiceSearch, pickedVoice]);

  const chooseDeviceProvider = (next: RemoteVoiceProvider) => {
    setRemoteVoiceProvider(next);
    setDeviceProvider(next);
    setError(null);
  };

  const chooseVoice = (voiceId: string) => {
    if (usesLocalSystem) {
      setRemoteSystemVoice(bot.id, voiceId);
      setDeviceVoice(voiceId);
      return;
    }
    onPatch({ voice: voiceId });
  };

  // An add that settles after the bot or the provider changed belongs to neither: it must not set this voice.
  useEffect(() => {
    addGeneration.current += 1;
    setAddingVoice(null);
    setAddError(null);
  }, [bot.id, provider]);

  const pickVoice = (voice: PickerVoice) => {
    setAddError(null);
    if (!voice.publicOwnerId) return chooseVoice(voice.id);
    const generation = ++addGeneration.current;
    const current = () => generation === addGeneration.current;
    setAddingVoice(voice);
    api("/api/tts/voices/add", {
      method: "POST",
      body: JSON.stringify({ publicOwnerId: voice.publicOwnerId, voiceId: voice.id, name: voice.label }),
    })
      .then((r: { voiceId: string }) => current() && chooseVoice(r.voiceId))
      .catch((e: Error) => current() && setAddError(e.message))
      .finally(() => current() && setAddingVoice(null));
  };

  const setProvider = (next: "elevenlabs" | "fish" | "system" | "chatterbox" | "xai" | "gemini" | "moss" | "deepseek") => {
    if (next === provider || switching || (next === "system" && !systemVoicesAvailable)) return;
    setSwitching(true);
    setKeyDraft({ provider: null, value: "" });
    setError(null);
    const offered = next === "system" ? undefined : effectiveTts?.ownOptions?.find((option) => option.provider === next)?.id;
    const ownModelId = offered ?? (next === "gemini" ? `own:${tts?.model?.trim() || "gemini-tts"}`
      : next === "chatterbox" ? `own:${tts?.model?.trim() || "chatterbox"}`
        : next === "moss" ? "own:moss-tts"
          : next === "deepseek" ? "own:deepseek-tts"
            : next === "xai" ? "own:xai-tts"
              : next === "fish" ? "own:fish-audio" : "own:elevenlabs");
    const currentAi = state.config?.ai;
    // Picking a cloud self-configured engine is an explicit fixed read-aloud (tts) pin: it takes precedence over
    // the MengBot default and forced takeover for read aloud. Built-in system voices are never a fixed own:* pin:
    // they are selected only by tts.provider="system" (kept local and never falling back to MengBot).
    // Only caps.tts changes; ASR and every other capability keep their choices. Never write the retired voice slot.
    const nextCaps = { ...(currentAi?.caps as Record<string, unknown> | undefined) };
    delete nextCaps.voice;
    nextCaps.tts = next === "system" ? { mode: "auto" as const } : { mode: "fixed" as const, modelId: ownModelId, updatedAt: Date.now() };
    const ai = {
      ...(currentAi?.revision !== undefined ? { revision: currentAi.revision } : {}),
      caps: nextCaps,
    };
    api("/api/config", { method: "PUT", body: JSON.stringify({ tts: { provider: next }, ai }) })
      .then((status: ConfigStatus) => {
        dispatch({ type: "configStatus", config: status });
        void refreshSpeechRouting();
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setSwitching(false));
  };

  const saveKey = () => {
    const nextKey = key.trim();
    if (!nextKey || !cloudProvider || keyDraft.provider !== cloudProvider.id) return Promise.resolve();
    setSaving(true);
    setError(null);
    const request = window.ogb?.setCredential
      ? window.ogb.setCredential(cloudProvider.credential, nextKey)
      : api("/api/config", {
          method: "PUT",
          body: JSON.stringify({ tts: { [cloudProvider.configField]: nextKey } }),
        });
    return request
      .then((status: ConfigStatus) => {
        dispatch({ type: "configStatus", config: status });
        setKeyDraft({ provider: null, value: "" });
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setSaving(false));
  };

  const saveServer = () => {
    const next = serverUrl.trim();
    if (!next || savingServer) return Promise.resolve();
    if (!/^https?:\/\//i.test(next)) {
      setError(t("voice.serverAddressError"));
      return Promise.resolve();
    }
    setSavingServer(true);
    setError(null);
    return api("/api/config", { method: "PUT", body: JSON.stringify({ tts: { baseUrl: next, model: model.trim() } }) })
      .then((status: ConfigStatus) => dispatch({ type: "configStatus", config: status }))
      .catch((e: Error) => setError(e.message))
      .finally(() => setSavingServer(false));
  };

  const saveFishModel = (next: FishModel) => {
    if (next === tts?.fishModel || savingFishModel) return;
    setSavingFishModel(true);
    setError(null);
    api("/api/config", { method: "PUT", body: JSON.stringify({ tts: { fishModel: next } }) })
      .then((status: ConfigStatus) => dispatch({ type: "configStatus", config: status }))
      .catch((e: Error) => setError(e.message))
      .finally(() => setSavingFishModel(false));
  };

  if (!tts) return null;

  const ready = usesLocalSystem || (hostConfigured && (mengbotActive ? Boolean(effectiveTts?.ready ?? true) : provider === "system" ? Boolean(effectiveTts?.ready ?? hostConfigured) : Boolean(chosenVoice || tts.voice)));
  const selectedDescription = voices.find((voice) => voice.id === chosenVoice)?.description;
  const enginePicker = (
    <div className="mt-4">
      <div className="mb-2 text-[13px] text-ink-secondary">{t("voice.engine")}</div>
      <div className="grid grid-cols-6 gap-1 rounded-xl bg-inset p-1" role="radiogroup" aria-label={t("voice.engine")}>
        {([
          { value: "elevenlabs", label: t("voice.elevenlabs.label"), available: true, span: "col-span-2" },
          { value: "fish", label: t("voice.fish.label"), available: true, span: "col-span-2" },
          { value: "xai", label: t("voice.grok.label"), available: true, span: "col-span-2" },
          { value: "gemini", label: "Gemini", available: true, span: "col-span-2" },
          { value: "system", label: t("voice.macBuiltIn"), available: systemVoicesAvailable, span: "col-span-2" },
          { value: "moss", label: "MOSS", available: true, span: "col-span-2" },
          { value: "deepseek", label: "DeepSeek", available: true, span: "col-span-2" },
          { value: "chatterbox", label: t("voice.chatterboxLocal"), available: true, span: "col-span-2" },
        ] as const).map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={provider === option.value}
            disabled={switching || !option.available}
            title={!option.available ? t("voice.macOnly") : undefined}
            onClick={() => setProvider(option.value)}
            className={cn(
              "min-w-0 rounded-lg px-2 py-1.5 text-[13px] leading-tight transition-colors disabled:opacity-50",
              option.span,
              provider === option.value ? "bg-raised text-ink shadow" : "text-ink-secondary hover:text-ink",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <div className="rounded-xl bg-card p-4">
      <div className="text-[15px] font-medium text-ink">{t("voice.title")}</div>
      {mengbotActive ? (
        <div data-voice-route="mb" data-voice-effective-id={chosenVoice} data-voice-fallback={voiceFallbackApplied ? "true" : "false"} className="mt-3 rounded-xl border border-accent/30 bg-accent/10 px-3 py-2.5">
          <div data-voice-route-current className="break-words text-[13px] font-medium leading-5 text-accent-text">
            {t("voice.mengbotCurrent", {
              platform: effectiveTts?.platformLabel ?? "MengBot 聚合",
              model: effectiveTts?.model ?? tts.model ?? "—",
              voice: mengbotVoiceLabel,
            })}
          </div>
          <div data-voice-route-note className="mt-1 break-words text-[12px] leading-4 text-ink-secondary">{t("voice.mengbotNoKey")}</div>
          {voiceFallbackApplied && <div data-voice-fallback-note className="mt-1 break-words text-[11.5px] leading-4 text-ink-secondary">{t("voice.mengbotVoiceFallback", { voice: mengbotVoiceLabel })}</div>}
        </div>
      ) : (
        <>
          <div className="mt-0.5 text-[13px] text-ink-secondary">
            {localMacClient
              ? t("voice.macChoice")
              : workspaceConfigurationLocked
                ? t("voice.agentChoice")
                : <>{t("voice.description")}
                  {provider === "system"
                    ? systemVoicesAvailable
                      ? ` ${t("voice.macInstalled")}`
                      : ` ${t("voice.macUnavailable")}`
                    : provider === "xai"
                      ? ` ${t("voice.grok.sharedKey")}`
                    : provider === "chatterbox"
                      ? ` ${t("voice.chatterboxShared")}`
                      : ` ${t("voice.providerShared", { provider: cloudProvider?.name ?? t("voice.provider") })}`}</>}
          </div>
          {effectiveTts && (
            <div data-voice-route={effectiveTts.source} className="mt-3 rounded-xl border border-hairline/40 bg-inset/50 px-3 py-2">
              <div data-voice-route-current className="break-words text-[12.5px] font-medium leading-4 text-ink">
                {t("voice.ownCurrent", { platform: effectiveTts.platformLabel, model: effectiveTts.model || "—" })}
              </div>
              {!effectiveTts.ready && effectiveTts.reason && <div className="mt-1 break-words text-[11.5px] leading-4 text-ink-secondary">{effectiveTts.reason}</div>}
              <div data-voice-switch-back className="mt-1.5 break-words text-[11.5px] leading-4 text-ink-tertiary">{t("voice.switchBackMengbotHint")}</div>
            </div>
          )}
        </>
      )}

      {localMacClient && (
        <div className="mt-4">
          <div className="mb-2 text-[13px] text-ink-secondary">{t("voice.macOutput")}</div>
          <div className="inline-flex rounded-xl bg-inset p-1" role="radiogroup" aria-label={t("voice.macOutput")}>
            {([
              { value: "system", label: t("voice.macBuiltIn"), available: true },
              { value: "host", label: hostProviderLabel, available: hostConfigured },
            ] as const).map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={deviceProvider === option.value}
                disabled={!option.available}
                title={!option.available ? t("voice.hostNotConfigured") : undefined}
                onClick={() => chooseDeviceProvider(option.value)}
                className={cn(
                  "rounded-lg px-3.5 py-1.5 text-[13px] transition-colors disabled:opacity-50",
                  deviceProvider === option.value ? "bg-raised text-ink shadow" : "text-ink-secondary hover:text-ink",
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {!workspaceConfigurationLocked && (
        mengbotActive ? (
          <details data-voice-self-hosted className="mt-4 rounded-xl border border-hairline/40 bg-inset/40">
            <summary className="cursor-pointer list-none px-3 py-2 text-[12.5px] leading-5 text-ink-secondary [&::-webkit-details-marker]:hidden">{t("voice.selfHostedOptional")}</summary>
            <div className="border-t border-hairline/35 px-3 pb-3">{enginePicker}</div>
          </details>
        ) : enginePicker
      )}

      {!workspaceConfigurationLocked && cloudProvider && (
        <div className="mt-4">
        <div className="mb-1.5 flex items-center gap-2 text-[13px] text-ink-secondary">
          <span className={cn("size-1.5 rounded-full", configured ? "bg-success" : "bg-raised-hover")} />
          <span>{t("voice.providerKey", { provider: cloudProvider.name })}</span>
          {configured && <span className="text-[11px] text-success">{included ? t("keys.includedWithCloudPro") : t("voice.connected")}</span>}
        </div>
        <div className="flex gap-2">
          <input
            type="password"
            value={key}
            onChange={(e) => setKeyDraft({ provider: cloudProvider.id, value: e.target.value })}
            onKeyDown={(e) => e.key === "Enter" && key.trim() && void saveKey()}
            placeholder={configured && !included ? "••••••••  (paste to replace)" : cloudProvider.placeholder}
            aria-label={`${cloudProvider.name} key`}
            autoComplete="off"
            className="w-full rounded-lg border border-hairline/40 bg-inset px-3 py-2 text-[13px] text-ink placeholder:text-ink-secondary focus:outline-none"
          />
          <button
            onClick={() => void saveKey()}
            disabled={saving || !key.trim()}
            className="flex w-[72px] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-control py-2 text-[13px] text-ink hover:bg-raised-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? <Loader2 size={13} className="animate-spin" /> : <><Check size={13} />{t("common.save")}</>}
          </button>
        </div>
        {!configured && (
          <a
            href={cloudProvider.keyUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1.5 inline-block text-[12px] font-medium text-accent hover:underline"
          >
            {t("voice.getKey", { provider: cloudProvider.name })}
          </a>
        )}
        </div>
      )}

      {!workspaceConfigurationLocked && provider === "fish" && (
        <div className="mt-4">
          <div className="mb-1.5 text-[13px] text-ink-secondary">{t("voice.fish.model")}</div>
          <Select
            value={tts.fishModel ?? "s2.1-pro"}
            onChange={(e) => saveFishModel(e.target.value as FishModel)}
            disabled={savingFishModel}
            aria-label={t("voice.fish.model")}
            className="w-full"
          >
            {FISH_MODELS.map((option) => (
              <option key={option.value} value={option.value}>
                {t(option.label)}
              </option>
            ))}
          </Select>
          <div className="mt-1.5 text-[12px] leading-relaxed text-ink-secondary">{t("voice.fish.modelHint")}</div>
        </div>
      )}

      {provider === "xai" && (
        <p className="mt-4 text-[13px] text-ink-secondary">
          {hostConfigured ? t("voice.grok.ready") : <>{t("voice.grok.missingKey")} <KeysLink id="xai" /></>}
        </p>
      )}

      {provider === "deepseek" && (
        <p className="mt-4 text-[13px] text-ink-secondary">
          {hostConfigured ? t("voice.deepseek.ready") : <>{t("voice.deepseek.missingKey")} <KeysLink id="deepseek" /></>}
        </p>
      )}

      {!workspaceConfigurationLocked && provider === "chatterbox" && (
        <div className="mt-4">
        <div className="mb-1.5 flex items-center gap-2 text-[13px] text-ink-secondary">
          <span className={cn("size-1.5 rounded-full", configured ? "bg-success" : "bg-raised-hover")} />
          <span>{t("voice.chatterboxServer")}</span>
          {configured && <span className="text-[11px] text-success">{t("common.saved")}</span>}
        </div>
        <div className="flex gap-2">
          <input
            type="url"
            value={serverUrl}
            onChange={(e) => setServerUrl(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void saveServer()}
            placeholder="http://127.0.0.1:4123"
            aria-label={t("voice.chatterboxAddress")}
            autoComplete="off"
            spellCheck={false}
            className="w-full rounded-lg border border-hairline/40 bg-inset px-3 py-2 text-[13px] text-ink placeholder:text-ink-secondary focus:outline-none"
          />
          <button
            onClick={() => void saveServer()}
            disabled={savingServer || !serverUrl.trim()}
            className="flex w-[72px] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-control py-2 text-[13px] text-ink hover:bg-raised-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            {savingServer ? <Loader2 size={13} className="animate-spin" /> : <><Check size={13} />{t("common.save")}</>}
          </button>
        </div>
        <input
          type="text"
          value={model}
          onChange={(e) => setModel(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && void saveServer()}
          placeholder={t("voice.chatterboxModelPlaceholder")}
          aria-label={t("voice.chatterboxModel")}
          autoComplete="off"
          spellCheck={false}
          className="mt-2 w-full rounded-lg border border-hairline/40 bg-inset px-3 py-2 text-[13px] text-ink placeholder:text-ink-secondary focus:outline-none"
        />
        <div className="mt-1.5 text-[12px] leading-relaxed text-ink-secondary">
          {t("voice.chatterboxHelp")}{" "}
          <a
            href="https://github.com/resemble-ai/chatterbox"
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-accent hover:underline"
          >
            {t("voice.chatterboxHowTo")}
          </a>
        </div>
        </div>
      )}

      {!workspaceConfigurationLocked && provider === "gemini" && (
        <label className="mt-4 block text-[13px] text-ink-secondary">
          {t("voice.gemini.model")}
          <Select value={tts.model || "gemini-3.8-flash-lite-tts"} className="mt-2 w-full" onChange={(event) => {
            void api("/api/config", { method: "PUT", body: JSON.stringify({ tts: { model: event.target.value } }) })
              .then((status: ConfigStatus) => dispatch({ type: "configStatus", config: status }))
              .catch((error: Error) => setError(error.message));
          }}>
            <option value="gemini-3.8-flash-lite-tts">Gemini 3.8 Flash-Lite TTS</option>
            <option value="gemini-3.8-flash-tts">Gemini 3.8 Flash TTS</option>
          </Select>
        </label>
      )}

      {configured && (
        <div className="mt-4">
          <div className="mb-1.5 text-[13px] text-ink-secondary">{t("voice.title")}</div>
          <div className="flex gap-2">
            {searchable ? (
              <VoicePicker
                key={provider}
                value={chosenVoice}
                voices={provider === "gemini" ? voiceOptions.filter((voice) => voice.label.toLowerCase().includes(voiceQuery.trim().toLowerCase())) : voiceOptions}
                loading={loadingVoices || (provider !== "gemini" && voiceQuery.trim() !== searchedQuery)}
                query={voiceQuery}
                onQuery={setVoiceQuery}
                onPick={pickVoice}
                pending={addingVoice ?? undefined}
                defaultLabel={tts.voice ? t("voice.installDefault") : t("voice.pick")}
                ariaLabel={`${bot.name}'s voice`}
              />
            ) : (
              <Select
                value={chosenVoice}
                onChange={(e) => chooseVoice(e.target.value)}
                aria-label={`${bot.name}'s voice`}
                data-voice-picker
                className="w-full"
              >
                <option value="">
                  {loadingVoices
                    ? t("voice.loading")
                    : usesLocalSystem
                      ? t("voice.macDefault")
                      : tts.voice
                        ? t("voice.installDefault")
                        : t("voice.pick")}
                </option>
                {chosenVoice && !voiceOptions.some((voice) => voice.id === chosenVoice) && (
                  <option value={chosenVoice}>{t("voice.current")}</option>
                )}
                {voiceOptions.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </Select>
            )}
            <button
              onClick={() => void speaker.speak(SAMPLE, { voiceId: bot.voice, botId: bot.id })}
              disabled={!ready || preparingSample}
              aria-busy={preparingSample}
              title={ready ? t("voice.hear") : t("voice.pickFirst")}
              aria-label={t("voice.hear")}
              className="flex w-[72px] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-control py-2 text-[13px] text-ink hover:bg-raised-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              {preparingSample ? <Loader2 size={14} className="animate-spin" /> : <Volume2 size={14} />} {t("voice.try")}
            </button>
          </div>
          {addError && <div role="alert" className="mt-1.5 text-[12px] text-danger">{addError}</div>}
          {!searchable && selectedDescription && (
            <div className="mt-1.5 text-[12px] leading-relaxed text-ink-secondary">{selectedDescription}</div>
          )}
        </div>
      )}

      <div className="mt-4 flex items-center justify-between gap-4 border-t border-hairline/40 pt-4">
        <div>
          <div className="text-[13px] font-medium text-ink">{t("voice.readReplies")}</div>
          <div className="mt-0.5 text-[12px] leading-relaxed text-ink-secondary">
            {t("voice.readRepliesHelp")}
          </div>
        </div>
        <Switch
          checked={Boolean(bot.speakReplies)}
          aria-label={t("voice.readReplies")}
          onClick={() => onPatch({ speakReplies: !bot.speakReplies })}
        />
      </div>

      <div className="mt-4 flex items-center justify-between gap-4">
        <div>
          <div className="text-[13px] font-medium text-ink">{t("voice.notes")}</div>
          <div className="mt-0.5 text-[12px] leading-relaxed text-ink-secondary">
            {t("voice.notesHelp")}
          </div>
        </div>
        <Switch
          checked={bot.voiceNotes !== false}
          aria-label={t("voice.notes")}
          onClick={() => onPatch({ voiceNotes: bot.voiceNotes === false })}
        />
      </div>

      {error && <div role="alert" className="mt-2 text-[12px] text-danger">{error}</div>}
    </div>
  );
}
