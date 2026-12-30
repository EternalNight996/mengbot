import { useEffect, useState } from "react";
import { Check, Volume2 } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { LiveSettings, LiveVoiceTrack } from "../../../shared/live-call-wire";
import { InfoNote, SettingsCard } from "./parts";
import { TrackCards } from "./TrackCards";
import {
  activeVoiceTrack, isCustomMossVoice, isVoiceAcceptable, LIVE_VOICE_TRACKS, voiceOptionsForTrack, type EditableTrackRole, type LiveDraftState,
} from "./model";

const TRACK_NAME = { seeduplex: "call.settings.track.seeduplex", moss: "call.settings.track.moss" } as const;

/**
 * Voice tab of Call settings: the real call voice line (read-only) and the per-track voice picker. Selecting a voice
 * writes only that track's draft; 豆包 lists official Seeduplex voices only and never shows MOSS voices, while MOSS
 * lists its relay voices plus a custom UUID field.
 */
export function VoiceSection({ live, draft, onTrackChange, currentOnly = false }: {
  live: LiveSettings;
  draft: LiveDraftState;
  onTrackChange: (track: LiveVoiceTrack, patch: Partial<EditableTrackRole>) => void;
  /** Redesigned AI voice page: pick a voice for the current line only; no fixed track cards or switcher. */
  currentOnly?: boolean;
}) {
  const activeTrack = activeVoiceTrack(live);
  const [voiceTrackState, setVoiceTrack] = useState<LiveVoiceTrack>(activeTrack ?? "seeduplex");
  useEffect(() => { if (activeTrack) setVoiceTrack(activeTrack); }, [activeTrack]);
  const voiceTrack = currentOnly ? (activeTrack ?? "seeduplex") : voiceTrackState;

  const storedMoss = draft.tracks.moss.voice.trim();
  const [customPicked, setCustomPicked] = useState(() => Boolean(storedMoss) && isCustomMossVoice(storedMoss, live));
  const [customVoice, setCustomVoice] = useState(() => (storedMoss && isCustomMossVoice(storedMoss, live) ? storedMoss : ""));

  // Follow the shared draft when it is reseeded or a card is picked: a custom UUID becomes the custom entry, a listed
  // voice (or the default) leaves custom mode. An empty value is a custom entry still being typed, so it is left alone.
  useEffect(() => {
    if (!storedMoss) return;
    if (isCustomMossVoice(storedMoss, live)) {
      setCustomVoice(storedMoss);
      setCustomPicked(true);
    } else {
      setCustomPicked(false);
    }
  }, [storedMoss, live]);

  const options = voiceOptionsForTrack(voiceTrack, live);
  const role = draft.tracks[voiceTrack];
  const customInvalid = voiceTrack === "moss" && customPicked && !isVoiceAcceptable("moss", draft.tracks.moss.voice);
  const trackName = t(TRACK_NAME[voiceTrack]);

  const pickCustom = () => {
    setCustomPicked(true);
    const next = customVoice.trim();
    onTrackChange("moss", { voice: isVoiceAcceptable("moss", next) ? next : "" });
  };
  const typeCustom = (value: string) => {
    setCustomVoice(value);
    const next = value.trim();
    onTrackChange("moss", { voice: isVoiceAcceptable("moss", next) ? next : "" });
  };

  return (
    <div className="flex flex-col gap-4" data-live-voice-section>
      <InfoNote>{t("call.settings.voice.sameAsPage")}</InfoNote>

      {!currentOnly && (
        <SettingsCard title={t("call.settings.voice.lineTitle")} hint={t("call.settings.voice.lineHint")} data-live-voice-line-card>
          <TrackCards live={live} variant="voice" />
          <p className="mt-3 text-[11.5px] leading-5 text-ink-tertiary">{t("call.settings.voice.lineSwitchNote")}</p>
          {!activeTrack && <p role="status" data-live-voice-no-line className="mt-2 text-[11.5px] leading-5 text-warning">{t("call.settings.voice.noLine")}</p>}
        </SettingsCard>
      )}

      <SettingsCard title={t("call.settings.voice.voiceTitle")} hint={t("call.settings.voice.voiceHint")} data-live-voice-picker>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {!currentOnly && <div role="radiogroup" aria-label={t("call.settings.voice.trackLabel")} className="inline-flex rounded-lg border border-hairline/50 bg-inset p-0.5">
            {LIVE_VOICE_TRACKS.map((track) => {
              const checked = voiceTrack === track;
              return (
                <button key={track} type="button" role="radio" aria-checked={checked} data-live-voice-track={track} onClick={() => setVoiceTrack(track)}
                  className={cn(
                    "rounded-md px-3 py-1 text-[12px] font-medium transition-colors",
                    checked ? "bg-accent text-white shadow-sm" : "text-ink-secondary hover:text-ink",
                  )}>
                  {t(TRACK_NAME[track])}
                </button>
              );
            })}
          </div>}
          <span data-live-voice-editing-track className="text-[11px] text-ink-tertiary">{t("call.settings.voice.editingTrack", { track: trackName })}</span>
        </div>

        <div role="radiogroup" aria-label={t("call.settings.voice.voiceTitle")} className="grid gap-2 sm:grid-cols-2">
          {options.map((option) => {
            const selected = !(voiceTrack === "moss" && customPicked) && role.voice === option.id;
            return (
              <button key={option.id} type="button" role="radio" aria-checked={selected} data-call-role-voice={option.id} data-live-voice-option={option.id}
                onClick={() => { if (voiceTrack === "moss") setCustomPicked(false); onTrackChange(voiceTrack, { voice: option.id }); }}
                className={cn(
                  "relative flex min-w-0 items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors",
                  selected ? "border-accent bg-accent/10" : "border-hairline/60 bg-control/20 hover:bg-control/40",
                )}>
                <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full", selected ? "bg-accent text-white" : "bg-inset text-ink-secondary")}>
                  <Volume2 size={14} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-ink">{option.label}</span>
                {selected && <Check size={15} className="shrink-0 text-accent" aria-hidden="true" />}
              </button>
            );
          })}
          {voiceTrack === "moss" && (
            <button type="button" role="radio" aria-checked={customPicked} data-call-role-voice="__custom__" data-live-voice-option="__custom__" onClick={pickCustom}
              className={cn(
                "relative flex min-w-0 items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors",
                customPicked ? "border-accent bg-accent/10" : "border-hairline/60 bg-control/20 hover:bg-control/40",
              )}>
              <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full text-[15px] leading-none", customPicked ? "bg-accent text-white" : "bg-inset text-ink-secondary")} aria-hidden="true">+</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold text-ink">{t("call.role.customVoice")}</span>
                <span className="block truncate text-[11px] text-ink-tertiary">{t("call.role.customVoiceShort")}</span>
              </span>
              {customPicked && <Check size={15} className="shrink-0 text-accent" aria-hidden="true" />}
            </button>
          )}
        </div>

        {voiceTrack === "moss" && customPicked && (
          <div className="mt-3 flex flex-col gap-1.5">
            <input data-call-role-custom-voice value={customVoice} maxLength={80} spellCheck={false} autoComplete="off"
              aria-label={t("call.role.customVoice")} aria-invalid={customInvalid || undefined}
              onChange={(event) => typeCustom(event.target.value)} placeholder={t("call.role.customVoicePlaceholder")}
              className="w-full rounded-lg border border-hairline/60 bg-inset px-3 py-2 font-mono text-[12px] text-ink outline-none placeholder:text-ink-tertiary focus:border-accent-border" />
            {customInvalid ? (
              <p role="alert" data-live-custom-voice-invalid className="text-[11.5px] leading-5 text-danger">{t("call.settings.voice.customInvalid")}</p>
            ) : (
              <p data-live-custom-voice-note className="text-[11px] leading-5 text-ink-tertiary">{t("call.settings.voice.customUnknown")}</p>
            )}
          </div>
        )}

        <p data-live-voice-track-hint className="mt-3 text-[11.5px] leading-5 text-ink-tertiary">
          {t(voiceTrack === "seeduplex" ? "call.settings.voice.seedHint" : "call.settings.voice.mossHint")}
        </p>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-hairline/35 pt-3">
          <div className="min-w-0">
            <div className="text-[12.5px] font-medium leading-5 text-ink-secondary">{t("call.settings.voice.rateTitle")}</div>
            <div data-live-voice-rate-unsupported className="text-[11px] leading-4 text-ink-tertiary">{t("call.settings.voice.rateUnsupported")}</div>
          </div>
          <span className="text-[11px] leading-4 text-ink-tertiary">{t("call.settings.voice.noPreview")}</span>
        </div>
      </SettingsCard>
    </div>
  );
}
