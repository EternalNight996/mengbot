import type { ReactNode } from "react";

import { useLiveAudioPreferences, setLiveAudioPreferences } from "@/lib/live-audio-prefs";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { LiveCallFollowUp, LiveSettings } from "../../../shared/live-call-wire";
import type { ResolvedLiveCallMemory } from "../../../shared/live-memory";
import { Switch } from "../SettingsPrimitives";
import { InfoNote, SettingsCard } from "./parts";
import { JarvisHotkeyHint } from "./JarvisHotkeyHint";
import { OrbSettingsCard } from "./OrbSettingsCard";
import {
  CALL_MEMORY_CHARS_MAX, CALL_MEMORY_CHARS_MIN, CALL_MEMORY_CHARS_STEP, CALL_MEMORY_TURN_CHOICES, LIVE_IDLE_MINUTES_CHOICES, type LiveDraftState,
} from "./model";

const NOISE_LEVELS = [
  { id: "off", label: "call.settings.basic.levelOff" },
  { id: "weak", label: "call.settings.basic.levelWeak" },
  { id: "standard", label: "call.settings.basic.levelStandard" },
  { id: "strong", label: "call.settings.basic.levelStrong" },
] as const;

/** Small label + control row used throughout the basics tab. */
function Row({ title, subtitle, children, htmlFor }: { title: string; subtitle?: string; children?: ReactNode; htmlFor?: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2">
      <div className="min-w-0 flex-1 basis-48">
        <label htmlFor={htmlFor} className="block text-[12.5px] font-medium leading-5 text-ink-secondary">{title}</label>
        {subtitle && <div className="text-[11px] leading-4 text-ink-tertiary">{subtitle}</div>}
      </div>
      <div className="min-w-0 shrink-0">{children}</div>
    </div>
  );
}

/**
 * Basics tab. Audio preferences are local and apply immediately (even mid-call); memory and action permission belong
 * to the bot's saved role and go out with the dialog's single PATCH; idle minutes are a global saved Live field.
 */
export function BasicSection({ live, draft, onMemory, onAllowCallActions, onCallFollowUp, onIdleMinutes, showPermissions = true }: {
  live: LiveSettings;
  draft: LiveDraftState;
  onMemory: (patch: Partial<ResolvedLiveCallMemory>) => void;
  onAllowCallActions: (on: boolean) => void;
  onCallFollowUp: (mode: LiveCallFollowUp) => void;
  onIdleMinutes: (minutes: number) => void;
  /** Redesigned AI voice page renders the permission switch under Desktop control instead. */
  showPermissions?: boolean;
}) {
  const audio = useLiveAudioPreferences();
  const noiseOn = audio.noiseSuppression !== "off";
  const memory = draft.memory;
  const turns = [...new Set([...CALL_MEMORY_TURN_CHOICES, memory.historyTurns])].sort((a, b) => a - b);
  const chars = Math.min(CALL_MEMORY_CHARS_MAX, Math.max(CALL_MEMORY_CHARS_MIN, memory.historyChars));
  const idleChoices = [...new Set([...LIVE_IDLE_MINUTES_CHOICES, draft.idleMinutes, live.idleMinutes])].sort((a, b) => a - b);

  return (
    <div className="flex flex-col gap-4" data-live-basic-section>
      <SettingsCard title={t("call.settings.basic.sound")} hint={t("call.settings.basic.soundHint")} data-live-sound-card>
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2">
            <Switch data-live-audio-noise-toggle checked={noiseOn} aria-label={t("call.settings.basic.nearField")} onClick={() => setLiveAudioPreferences({ noiseSuppression: noiseOn ? "off" : "standard" })} />
            <div className="min-w-0 flex-1 basis-48">
              <div className="text-[12.5px] font-medium leading-5 text-ink-secondary">{t("call.settings.basic.nearField")}</div>
              <div className="text-[11px] leading-4 text-ink-tertiary">{t("call.settings.basic.nearFieldSub")}</div>
            </div>
            <p className="min-w-0 flex-1 basis-64 text-[11.5px] leading-5 text-ink-tertiary">{t("call.settings.basic.nearFieldHelp")}</p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-hairline/35 py-2.5">
            <Row title={t("call.settings.basic.level")}>
              <div role="radiogroup" aria-label={t("call.settings.basic.level")} className="inline-flex rounded-lg border border-hairline/50 bg-inset p-0.5">
                {NOISE_LEVELS.map((level) => {
                  const checked = audio.noiseSuppression === level.id;
                  return (
                    <button key={level.id} type="button" role="radio" aria-checked={checked} disabled={!noiseOn}
                      data-live-audio-noise-level={level.id} onClick={() => setLiveAudioPreferences({ noiseSuppression: level.id })}
                      className={cn(
                        "min-w-11 rounded-md px-2.5 py-1 text-[12px] transition-colors disabled:cursor-not-allowed disabled:opacity-45",
                        checked ? "bg-accent text-white shadow-sm" : "text-ink-secondary hover:text-ink",
                      )}>
                      {t(level.label)}
                    </button>
                  );
                })}
              </div>
            </Row>
            <p data-live-audio-noise-note className="w-full text-right text-[11px] leading-4 text-ink-tertiary">
              {noiseOn ? t("call.settings.basic.levelHint") : t("call.settings.basic.levelOffHint")}
            </p>
          </div>

          <div className="border-t border-hairline/35 py-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <div className="min-w-0">
                <label htmlFor="live-mic-gain" className="text-[12.5px] font-medium leading-5 text-ink-secondary">{t("call.settings.basic.micGain")}</label>
                <span className="ml-2 text-[11px] text-ink-tertiary">{t("call.settings.basic.micGainSub")}</span>
              </div>
              <span data-live-audio-mic-gain-value className="shrink-0 text-[12px] font-medium tabular-nums text-ink">{audio.micGainPercent}%</span>
            </div>
            <input id="live-mic-gain" type="range" min={50} max={200} step={1} value={audio.micGainPercent}
              data-live-audio-mic-gain aria-label={t("call.settings.basic.micGain")}
              onChange={(event) => setLiveAudioPreferences({ micGainPercent: Number(event.target.value) })}
              className="mt-2 h-1.5 w-full cursor-pointer accent-accent" />
            <div className="flex justify-between text-[10.5px] tabular-nums text-ink-tertiary"><span>50%</span><span>200%</span></div>
          </div>

          <div className="border-t border-hairline/35 py-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <div className="min-w-0">
                <label htmlFor="live-playback-volume" className="text-[12.5px] font-medium leading-5 text-ink-secondary">{t("call.settings.basic.playbackVolume")}</label>
                <span className="ml-2 text-[11px] text-ink-tertiary">{t("call.settings.basic.playbackVolumeSub")}</span>
              </div>
              <span data-live-audio-playback-volume-value className="shrink-0 text-[12px] font-medium tabular-nums text-ink">{audio.playbackVolumePercent}%</span>
            </div>
            <input id="live-playback-volume" type="range" min={0} max={150} step={1} value={audio.playbackVolumePercent}
              data-live-audio-playback-volume aria-label={t("call.settings.basic.playbackVolume")}
              onChange={(event) => setLiveAudioPreferences({ playbackVolumePercent: Number(event.target.value) })}
              className="mt-2 h-1.5 w-full cursor-pointer accent-accent" />
            <div className="flex justify-between text-[10.5px] tabular-nums text-ink-tertiary"><span>0%</span><span>150%</span></div>
          </div>

          <div className="border-t border-hairline/35 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
              <div className="min-w-0 flex-1 basis-48">
                <div className="text-[12.5px] font-medium leading-5 text-ink-secondary">{t("call.settings.basic.interrupt")}</div>
                <div className="text-[11px] leading-4 text-ink-tertiary">{t("call.settings.basic.interruptHelp")}</div>
              </div>
              <span data-live-audio-interrupt="always" className="shrink-0 rounded-full border border-hairline/60 bg-control/50 px-2.5 py-0.5 text-[11px] leading-4 text-ink-secondary">
                {t("call.settings.basic.interruptValue")}
              </span>
            </div>
          </div>
        </div>
        <div className="mt-2 flex flex-col gap-1.5 border-t border-hairline/35 pt-3">
          <p data-live-audio-immediate className="text-[11px] leading-4 text-ink-tertiary">{t("call.settings.basic.immediate")}</p>
          <p data-live-audio-later className="text-[11px] leading-4 text-ink-tertiary">{t("call.settings.basic.later")}</p>
        </div>
      </SettingsCard>

      <SettingsCard title={t("call.settings.basic.memoryTitle")} hint={t("call.settings.basic.memoryHint")} data-live-memory-card>
        <div className="flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2">
            <div className="min-w-0 flex-1 basis-48">
              <div className="text-[12.5px] font-medium leading-5 text-ink-secondary">{t("call.settings.basic.historyTurns")}</div>
              <div className="text-[11px] leading-4 text-ink-tertiary">{t("call.settings.basic.historyTurnsSub")}</div>
            </div>
            <div role="radiogroup" aria-label={t("call.settings.basic.historyTurns")} className="flex flex-wrap gap-1.5">
              {turns.map((count) => {
                const checked = memory.historyTurns === count;
                return (
                  <button key={count} type="button" role="radio" aria-checked={checked} data-live-memory-turns={count}
                    onClick={() => onMemory({ historyTurns: count })}
                    className={cn(
                      "rounded-lg border px-2.5 py-1 text-[12px] transition-colors",
                      checked ? "border-accent bg-accent/15 text-ink" : "border-hairline/60 bg-control/20 text-ink-secondary hover:bg-control/50",
                    )}>
                    {count === 0 ? t("call.settings.basic.turnsNone") : t("call.settings.basic.turns", { count })}
                  </button>
                );
              })}
            </div>
          </div>

          <div className={cn("border-t border-hairline/35 py-2.5", memory.historyTurns === 0 && "opacity-50")}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <label htmlFor="live-history-chars" className="text-[12.5px] font-medium leading-5 text-ink-secondary">{t("call.settings.basic.historyChars")}</label>
              <span data-live-memory-chars-value className="shrink-0 text-[12px] font-medium tabular-nums text-ink">{t("call.settings.basic.charsValue", { count: chars })}</span>
            </div>
            <input id="live-history-chars" type="range" min={CALL_MEMORY_CHARS_MIN} max={CALL_MEMORY_CHARS_MAX} step={CALL_MEMORY_CHARS_STEP}
              value={chars} disabled={memory.historyTurns === 0} data-live-memory-chars aria-label={t("call.settings.basic.historyChars")}
              onChange={(event) => onMemory({ historyChars: Number(event.target.value) })}
              className="mt-2 h-1.5 w-full cursor-pointer accent-accent disabled:cursor-not-allowed" />
            <div className="flex justify-between text-[10.5px] tabular-nums text-ink-tertiary"><span>{t("call.settings.basic.charsValue", { count: CALL_MEMORY_CHARS_MIN })}</span><span>{t("call.settings.basic.charsValue", { count: CALL_MEMORY_CHARS_MAX })}</span></div>
          </div>

          <Row title={t("call.settings.basic.longTerm")} subtitle={t("call.settings.basic.longTermHelp")}>
            <Switch data-live-memory-long-term checked={memory.includeLongTerm} aria-label={t("call.settings.basic.longTerm")} onClick={() => onMemory({ includeLongTerm: !memory.includeLongTerm })} />
          </Row>
          <div className="border-t border-hairline/35">
            <Row title={t("call.settings.basic.rememberCall")} subtitle={t("call.settings.basic.rememberCallHelp")}>
              <Switch data-live-memory-remember-call checked={memory.rememberCall} aria-label={t("call.settings.basic.rememberCall")} onClick={() => onMemory({ rememberCall: !memory.rememberCall })} />
            </Row>
          </div>
        </div>
        <InfoNote className="mt-2">{t("call.settings.basic.newCallNote")}</InfoNote>
      </SettingsCard>

      {showPermissions && (
        <SettingsCard data-live-permissions-card>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1 basis-56">
              <h3 className="text-[13.5px] font-semibold text-ink">{t("call.settings.basic.permissionsTitle")}</h3>
              <div className="mt-1.5 text-[12.5px] font-medium leading-5 text-ink-secondary">{t("call.settings.basic.allowActions")}</div>
            </div>
            <Switch data-live-allow-call-actions checked={draft.allowCallActions} aria-label={t("call.settings.basic.allowActions")} onClick={() => onAllowCallActions(!draft.allowCallActions)} />
          </div>
          <p data-live-allow-call-actions-help className="mt-2 text-[11.5px] leading-5 text-ink-tertiary">
            {t(draft.allowCallActions ? "call.settings.basic.allowActionsHelpOn" : "call.settings.basic.allowActionsHelpOff")}
          </p>
          <p data-live-allow-call-actions-track className="mt-1.5 text-[11px] leading-4 text-ink-tertiary">{t("call.settings.basic.allowActionsTrack")}</p>
        </SettingsCard>
      )}

      <SettingsCard title={t("call.settings.basic.followUpTitle")} hint={t("call.settings.basic.followUpSub")} data-live-follow-up-card>
        <div role="radiogroup" aria-label={t("call.settings.basic.followUpTitle")} className="flex flex-wrap gap-2">
          {(["steer", "queue"] as const).map((mode) => {
            const checked = draft.callFollowUp === mode;
            return (
              <button key={mode} type="button" role="radio" aria-checked={checked} data-live-follow-up={mode}
                onClick={() => onCallFollowUp(mode)}
                className={cn(
                  "rounded-lg border px-3 py-1.5 text-[12.5px] font-medium transition-colors",
                  checked ? "border-accent bg-accent/15 text-ink" : "border-hairline/60 bg-control/20 text-ink-secondary hover:bg-control/50",
                )}>
                {t(mode === "steer" ? "call.settings.basic.followUpSteer" : "call.settings.basic.followUpQueue")}
              </button>
            );
          })}
        </div>
        <p data-live-follow-up-help className="mt-2 text-[11.5px] leading-5 text-ink-tertiary">
          {t(draft.callFollowUp === "queue" ? "call.settings.basic.followUpQueueHelp" : "call.settings.basic.followUpSteerHelp")}
        </p>
        <p data-live-follow-up-fallback className="mt-1 text-[11px] leading-4 text-ink-tertiary">{t("call.settings.basic.followUpFallback")}</p>
      </SettingsCard>

      <OrbSettingsCard />

      <SettingsCard data-live-other-card>
        <h3 className="mb-1 text-[13.5px] font-semibold text-ink">{t("call.settings.basic.otherTitle")}</h3>
        <Row title={t("call.settings.basic.idle")} subtitle={t("call.settings.basic.idleHelp")} htmlFor="live-idle-minutes">
          <select id="live-idle-minutes" data-live-idle-minutes value={draft.idleMinutes} onChange={(event) => onIdleMinutes(Number(event.target.value))}
            aria-label={t("call.settings.basic.idle")}
            className="rounded-lg border border-hairline/60 bg-inset px-3 py-1.5 text-[12.5px] text-ink outline-none focus:border-accent-border">
            {idleChoices.map((minutes) => <option key={minutes} value={minutes}>{t("call.settings.basic.idleOption", { count: minutes })}</option>)}
          </select>
        </Row>
        <Row title={t("call.settings.basic.greetingTitle")} subtitle={t("call.settings.basic.greetingHelp")} />
        <JarvisHotkeyHint />
      </SettingsCard>
    </div>
  );
}
