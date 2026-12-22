import { useState } from "react";
import { createPortal } from "react-dom";
import { Check, X } from "lucide-react";

import { t } from "@/lib/i18n";
import { api, useStore, type ConfigStatus } from "@/state/store";
import { domesticLiveProvider } from "../../shared/live-providers";
import type { LiveRole, LiveSettings } from "../../shared/live-call-wire";
import { BotAvatar } from "./Avatar";
import { botModel, modelVendor } from "./BotModelBadge";

/** The opening line shown in a fresh call role until the person writes their own. */
export const DEFAULT_CALL_GREETING = "您好，我是{name}，请问有什么可以帮到您？";

/** Ready-made characters. Picking one fills the prompt; editing it turns the chip into 自定义. */
export const CALL_ROLE_PRESETS = [
  { id: "gentle", label: "call.role.type.gentle", prompt: "你是一位耐心、温柔的私人助理，说话简洁自然，像朋友一样称呼对方「您」。回答先给结论，再补一句关键原因；不确定就直说不确定。" },
  { id: "advisor", label: "call.role.type.advisor", prompt: "你是一位专业、严谨的顾问，说话条理清晰、直接给可执行的建议，先结论后依据，不夸大、不承诺做不到的事。" },
  { id: "energetic", label: "call.role.type.energetic", prompt: "你是一位元气满满、反应轻快的伙伴，语气亲切有活力，回答简短利落，适当给予鼓励。" },
  { id: "calm", label: "call.role.type.calm", prompt: "你是一位冷静沉稳的军师，用词克制、条理分明，先讲关键判断与取舍，不说空话。" },
  { id: "custom", label: "call.role.type.custom", prompt: "" },
] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FIELD = "w-full rounded-lg border border-hairline/60 bg-inset px-3 py-2 text-[13px] text-ink outline-none focus:border-accent-border";

/**
 * 通话角色: one bot's name, style, voice and opening line for voice calls. Saved into config.live.roles[botId].
 * `applyTiming` only adjusts the voice hint: edits opened from the live-call bar are not hot-applied to the running call,
 * they take effect from the next call. Bot settings keeps the default wording.
 */
export function LiveRoleDialog({ botId, onClose, applyTiming = "nextUtterance" }: {
  botId: string;
  onClose: () => void;
  applyTiming?: "nextUtterance" | "nextCall";
}) {
  const { state, dispatch } = useStore();
  const bot = state.bots.find((candidate) => candidate.id === botId);
  const model = bot ? botModel(bot, state.instances) : null;
  const modelLabel = model?.label.trim() || bot?.modelSelection.model.trim() || "";
  const modelDetail = model && bot
    ? t("sidebar.bot.modelBadge", { model: modelLabel, engine: modelVendor(bot, state.instances) ?? model.instance.displayName })
    : modelLabel;
  const live: LiveSettings = state.config?.live ?? { configured: false, voice: "", readTypedReplies: true, idleMinutes: 5 };
  const stored: LiveRole = live.roles?.[botId] ?? {};
  const provider = domesticLiveProvider(live.provider);
  const offered = provider?.id === "mengbot" ? provider.voices : [];
  const storedVoice = stored.voice?.trim() ?? "";
  const [name, setName] = useState(stored.name ?? "");
  const [type, setType] = useState(stored.type ?? "gentle");
  const [prompt, setPrompt] = useState(stored.prompt ?? CALL_ROLE_PRESETS[0]!.prompt);
  const [voiceChoice, setVoiceChoice] = useState(storedVoice ? (offered.some((option) => option.id === storedVoice) ? storedVoice : "__custom__") : offered[0]?.id ?? "__custom__");
  const [customVoice, setCustomVoice] = useState(storedVoice && !offered.some((option) => option.id === storedVoice) ? storedVoice : "");
  const [greeting, setGreeting] = useState(stored.greeting ?? DEFAULT_CALL_GREETING);
  const [greetingOn, setGreetingOn] = useState(stored.greetingEnabled !== false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const displayName = name.trim() || bot?.name || "您的智能助手";
  const greetingTemplate = greeting.trim() || DEFAULT_CALL_GREETING;
  const previewGreeting = greetingTemplate.replace(/\{name\}/g, displayName);
  const chosenVoice = voiceChoice === "__custom__" ? customVoice.trim() : voiceChoice;
  const voiceLabel = offered.find((option) => option.id === (voiceChoice === "__custom__" ? customVoice.trim() : voiceChoice))?.label;
  const voiceValid = voiceChoice !== "__custom__" || UUID.test(customVoice.trim());

  const save = async () => {
    if (saving || !bot) return;
    if (!voiceValid) { setError(t("call.role.voiceInvalid")); return; }
    setSaving(true);
    setError(null);
    const role: LiveRole = {
      name: name.trim(),
      type,
      prompt: prompt.trim().slice(0, 8_000),
      voice: chosenVoice,
      greeting: greeting.trim().slice(0, 2_000),
      greetingEnabled: greetingOn,
    };
    try {
      const body = await api<{ live: LiveSettings }>("/api/live/settings", {
        method: "PATCH",
        body: JSON.stringify({ roles: { ...(live.roles ?? {}), [botId]: role } }),
      });
      if (state.config) dispatch({ type: "configStatus", config: { ...state.config, live: body.live } as ConfigStatus });
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div data-call-role-dialog className="fixed inset-0 z-[95] flex items-center justify-center bg-black/60 p-4">
      <div role="dialog" aria-modal="true" aria-label={t("call.role.title")} className="flex max-h-[92dvh] w-full max-w-[960px] flex-col overflow-hidden rounded-2xl border border-hairline/60 bg-panel shadow-2xl">
        <div className="flex flex-wrap items-start gap-x-3 gap-y-2 border-b border-hairline/50 px-6 py-4">
          <div className="min-w-0 flex-1 basis-48">
            <h2 className="text-[18px] font-semibold text-ink">{t("call.role.title")}</h2>
            <p className="mt-1 text-[12.5px] text-ink-secondary">{t("call.role.subtitle")}</p>
          </div>
          <div className="ml-auto flex min-w-0 max-w-full shrink-0 items-center gap-2">
            {modelLabel && (
              <span
                data-call-role-model
                title={modelDetail}
                aria-label={modelDetail}
                className="min-w-0 max-w-full rounded-full border border-hairline/60 bg-control/40 px-2.5 py-1 text-[11.5px] leading-4 break-words text-ink-secondary"
              >{t("call.role.currentModel", { model: modelLabel })}</span>
            )}
            <button type="button" data-call-role-close onClick={onClose} aria-label={t("common.close")} className="flex size-8 shrink-0 items-center justify-center rounded-lg text-ink-secondary hover:bg-control hover:text-ink"><X size={18} /></button>
          </div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-6 py-5 md:flex-row">
          <div className="flex w-full shrink-0 flex-col gap-3 md:w-[280px]">
            <div className="flex flex-col items-center gap-2.5 rounded-2xl border border-hairline/50 bg-gradient-to-b from-accent/15 to-control/20 p-5 text-center">
              <span className="text-[11px] tracking-wide text-ink-tertiary">{t("call.role.preview")}</span>
              <BotAvatar bot={{ name: bot?.name ?? displayName, color: bot?.color ?? "orange" }} animated={false} />
              <span data-call-role-preview-name className="text-[16px] font-semibold text-ink">{displayName}</span>
              <span className="flex flex-wrap justify-center gap-1.5">
                <span className="rounded-full border border-hairline/60 bg-control px-2 py-0.5 text-[11px] text-ink-secondary">{t(CALL_ROLE_PRESETS.find((preset) => preset.id === type)?.label ?? "call.role.type.custom")}</span>
                {voiceLabel && <span data-call-role-preview-voice className="rounded-full border border-accent-border bg-accent/10 px-2 py-0.5 text-[11px] text-accent">{voiceLabel}</span>}
                {greetingOn && <span className="rounded-full border border-hairline/60 bg-control px-2 py-0.5 text-[11px] text-ink-secondary">{t("call.role.greetingOn")}</span>}
              </span>
              <div data-call-role-preview-greeting className="mt-1 w-full rounded-2xl rounded-tl-md border border-hairline/50 bg-control/40 px-3.5 py-2.5 text-left text-[13px] leading-relaxed text-ink">
                {greetingOn ? previewGreeting : t("call.role.greetingOffPreview")}
              </div>
            </div>
            <p className="text-[11.5px] leading-5 text-ink-tertiary">{t("call.role.note")}</p>
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-4">
            <label className="flex flex-col gap-1.5 text-[12px] font-medium text-ink-secondary">
              {t("call.role.name")}
              <input data-call-role-name value={name} maxLength={80} onChange={(event) => setName(event.target.value)} placeholder={bot?.name ?? ""} className={FIELD} />
              <span className="text-[11px] font-normal text-ink-tertiary">{t("call.role.nameHint")}</span>
            </label>
            <div className="flex flex-col gap-1.5">
              <span className="text-[12px] font-medium text-ink-secondary">{t("call.role.type")}</span>
              <div className="flex flex-wrap gap-2">
                {CALL_ROLE_PRESETS.map((preset) => (
                  <button key={preset.id} type="button" data-call-role-preset={preset.id} aria-pressed={type === preset.id}
                    onClick={() => { setType(preset.id); if (preset.id !== "custom") setPrompt(preset.prompt); }}
                    className={`rounded-full border px-3 py-1.5 text-[12.5px] transition-colors ${type === preset.id ? "border-accent bg-accent/15 text-ink" : "border-hairline/60 bg-control/20 text-ink-secondary hover:bg-control/50"}`}>
                    {t(preset.label)}
                  </button>
                ))}
              </div>
            </div>
            <label className="flex flex-col gap-1.5 text-[12px] font-medium text-ink-secondary">
              {t("call.role.prompt")}
              <textarea data-call-role-prompt value={prompt} maxLength={8000} rows={4} onChange={(event) => { setPrompt(event.target.value); setType("custom"); }} placeholder={t("call.role.promptPlaceholder")} className={`${FIELD} resize-y leading-relaxed`} />
              <span className="text-right text-[11px] font-normal text-ink-tertiary">{prompt.length} / 8000</span>
            </label>
            <div className="flex flex-col gap-1.5">
              <span className="text-[12px] font-medium text-ink-secondary">{t("call.role.voice")}</span>
              <div role="radiogroup" aria-label={t("call.role.voice")} className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {offered.map((option) => (
                  <button key={option.id} type="button" role="radio" aria-checked={voiceChoice === option.id} data-call-role-voice={option.id}
                    onClick={() => setVoiceChoice(option.id)}
                    className={`relative flex flex-col items-start gap-0.5 rounded-xl border px-3 py-2.5 text-left ${voiceChoice === option.id ? "border-accent bg-accent/10" : "border-hairline/60 bg-control/20 hover:bg-control/40"}`}>
                    <span className="text-[13px] font-semibold text-ink">{option.label}</span>
                    {voiceChoice === option.id && <Check size={14} className="absolute right-2.5 top-2.5 text-accent" />}
                  </button>
                ))}
                <button type="button" role="radio" aria-checked={voiceChoice === "__custom__"} data-call-role-voice="__custom__"
                  onClick={() => setVoiceChoice("__custom__")}
                  className={`flex flex-col items-start gap-0.5 rounded-xl border px-3 py-2.5 text-left ${voiceChoice === "__custom__" ? "border-accent bg-accent/10" : "border-hairline/60 bg-control/20 hover:bg-control/40"}`}>
                  <span className="text-[13px] font-semibold text-ink">{t("call.role.customVoice")}</span>
                  <span className="text-[11px] text-ink-tertiary">{t("call.role.customVoiceShort")}</span>
                </button>
              </div>
              {voiceChoice === "__custom__" && (
                <input data-call-role-custom-voice value={customVoice} maxLength={80} spellCheck={false} onChange={(event) => setCustomVoice(event.target.value)} placeholder={t("call.role.customVoicePlaceholder")} className={`${FIELD} font-mono text-[12px]`} />
              )}
              <span className="text-[11px] text-ink-tertiary">{t(applyTiming === "nextCall" ? "call.role.voiceHintNextCall" : "call.role.voiceHint")}</span>
            </div>
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-ink-secondary">{t("call.role.greeting")}</span>
                <button type="button" role="switch" aria-checked={greetingOn} aria-label={t("call.role.greeting")} data-call-role-greeting-toggle onClick={() => setGreetingOn((on) => !on)}
                  className={`relative h-[22px] w-[38px] rounded-full transition-colors ${greetingOn ? "bg-accent" : "bg-control"}`}>
                  <span className={`absolute top-[3px] size-4 rounded-full bg-white transition-all ${greetingOn ? "right-[3px]" : "left-[3px]"}`} />
                </button>
              </div>
              <textarea data-call-role-greeting value={greeting} disabled={!greetingOn} maxLength={2000} rows={2} onChange={(event) => setGreeting(event.target.value)} className={`${FIELD} resize-none leading-relaxed disabled:opacity-45`} />
              <span className="text-[11px] text-ink-tertiary">{t("call.role.greetingHint")}</span>
            </div>
            {error && <p role="alert" className="text-[12px] text-danger">{error}</p>}
          </div>
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-hairline/50 px-6 py-4">
          <span className="hidden text-[11.5px] text-ink-tertiary sm:block">{t("call.role.footer")}</span>
          <div className="ml-auto flex shrink-0 gap-2">
            <button type="button" onClick={onClose} disabled={saving} className="rounded-lg px-4 py-2 text-[13px] text-ink-secondary hover:bg-control disabled:opacity-50">{t("common.cancel")}</button>
            <button type="button" data-call-role-save disabled={saving || !bot || !voiceValid} onClick={() => void save()} className="ui-button-primary rounded-lg bg-accent px-5 py-2 text-[13px] font-medium text-white hover:brightness-110 disabled:opacity-40">{saving ? t("call.role.saving") : t("call.role.save")}</button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
