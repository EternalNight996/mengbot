import { useEffect, useState } from "react";

import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import type { Bot } from "@/state/store";
import type { LiveSettings, LiveVoiceTrack } from "../../../shared/live-call-wire";
import { DEFAULT_CALL_ROLE_NAME, liveRoleDisplayName } from "../../../shared/live-role";
import { BotAvatar } from "../Avatar";
import { Chip, FIELD } from "./parts";
import { TrackCards } from "./TrackCards";
import {
  activeVoiceTrack, CALL_ROLE_PRESETS, DEFAULT_CALL_GREETING, voiceLabelFor, type EditableTrackRole, type LiveDraftState,
} from "./model";

const TRACK_NAME = { seeduplex: "call.settings.track.seeduplex", moss: "call.settings.track.moss" } as const;

/**
 * Character tab: one bot's character for each voice line. The two tracks are edited independently in the shared draft;
 * the saved role keeps both sets and mirrors the active one at the top level for older readers.
 */
export function RoleSection({ bot, live, draft, onTrackChange, currentOnly = false }: {
  bot: Bot | undefined;
  live: LiveSettings;
  draft: LiveDraftState;
  onTrackChange: (track: LiveVoiceTrack, patch: Partial<EditableTrackRole>) => void;
  /** Redesigned AI voice page: edit only the current line's profile; no fixed two-track cards. */
  currentOnly?: boolean;
}) {
  const activeTrack = activeVoiceTrack(live) ?? "seeduplex";
  const activeName = t(TRACK_NAME[activeTrack]);
  const [editingTrackState, setEditingTrackState] = useState<LiveVoiceTrack>(activeTrack);
  useEffect(() => { setEditingTrackState(activeTrack); }, [activeTrack]);
  const editingTrack = currentOnly ? activeTrack : editingTrackState;

  const role = draft.tracks[editingTrack];
  const trackName = t(TRACK_NAME[editingTrack]);
  const displayName = liveRoleDisplayName(role);
  const typeLabel = t(CALL_ROLE_PRESETS.find((preset) => preset.id === role.type)?.label ?? "call.role.type.custom");
  const voiceLabel = voiceLabelFor(editingTrack, role.voice, live) ?? (role.voice.trim() ? t("call.role.customVoice") : undefined);
  const greetingTemplate = role.greeting.trim() || DEFAULT_CALL_GREETING;
  const previewGreeting = greetingTemplate.replace(/\{name\}/g, displayName);
  const promptHint = editingTrack === "seeduplex" ? "call.settings.role.promptBySeeduplex" : "call.settings.role.promptByMoss";

  return (
    <div className="flex flex-col gap-4" data-live-role-section>
      {!currentOnly && <TrackCards live={live} variant="role" selectedTrack={editingTrack} onSelect={setEditingTrackState} />}
      <div className="flex flex-col gap-1 text-[11.5px] leading-5 text-ink-tertiary">
        <p data-live-role-active-note>{t("call.settings.role.switchNote", { track: activeName })}</p>
        <p data-live-role-editing-note>{t("call.settings.role.editTrackNote", { track: trackName })}</p>
      </div>

      <div data-call-role-preview className="flex flex-wrap items-center gap-x-3.5 gap-y-2 rounded-xl border border-hairline/50 bg-inset/50 p-3">
        <BotAvatar bot={{ name: bot?.name ?? displayName, color: bot?.color ?? "orange" }} animated={false} />
        <div className="min-w-0 flex-1 basis-52">
          <div className="flex flex-wrap items-center gap-1.5">
            <span data-call-role-preview-name className="text-[14px] font-semibold text-ink">{displayName}</span>
            <Chip>{typeLabel}</Chip>
            {voiceLabel && <Chip tone="accent"><span data-call-role-preview-voice title={role.voice}>{voiceLabel}</span></Chip>}
          </div>
          <div data-call-role-preview-greeting className="mt-1 break-words text-[12.5px] leading-5 text-ink-secondary">
            {role.greetingEnabled ? previewGreeting : t("call.role.greetingOffPreview")}
          </div>
        </div>
        <span className="shrink-0 text-[10.5px] uppercase tracking-wide text-ink-tertiary">{t("call.role.preview")}</span>
      </div>

      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <label className="flex flex-col gap-1.5 text-[12px] font-medium text-ink-secondary">
          {t("call.role.name")}
          <input data-call-role-name value={role.name} maxLength={80} onChange={(event) => onTrackChange(editingTrack, { name: event.target.value })} placeholder={DEFAULT_CALL_ROLE_NAME} className={FIELD} />
          <span className="text-[11px] font-normal leading-4 text-ink-tertiary">{t("call.role.nameHint")}</span>
        </label>
        <div className="flex flex-col gap-1.5">
          <span className="text-[12px] font-medium text-ink-secondary">{t("call.role.type")}</span>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("call.role.type")}>
            {CALL_ROLE_PRESETS.map((preset) => (
              <button key={preset.id} type="button" data-call-role-preset={preset.id} aria-pressed={role.type === preset.id}
                onClick={() => onTrackChange(editingTrack, preset.id === "custom" ? { type: "custom" } : { type: preset.id, prompt: preset.prompt, ...(role.name.trim() ? {} : { name: DEFAULT_CALL_ROLE_NAME }) })}
                className={cn(
                  "rounded-full border px-3 py-1.5 text-[12px] transition-colors",
                  role.type === preset.id ? "border-accent bg-accent/15 text-ink" : "border-hairline/60 bg-control/20 text-ink-secondary hover:bg-control/50",
                )}>
                {t(preset.label)}
              </button>
            ))}
          </div>
        </div>
      </div>

      <label className="flex flex-col gap-1.5 text-[12px] font-medium text-ink-secondary">
        {t("call.role.prompt")}
        <textarea data-call-role-prompt value={role.prompt} maxLength={8000} rows={4}
          onChange={(event) => onTrackChange(editingTrack, { prompt: event.target.value, type: "custom" })}
          placeholder={t("call.role.promptPlaceholder")} className={cn(FIELD, "resize-y leading-relaxed")} />
        <span className="flex items-center justify-between gap-3 text-[11px] font-normal text-ink-tertiary">
          <span data-live-role-prompt-hint>{t(promptHint)}</span>
          <span className="shrink-0 tabular-nums">{role.prompt.length} / 8000</span>
        </span>
      </label>

      <div className="rounded-xl border border-accent-border/50 bg-accent/[0.06] px-3.5 py-2.5 text-[12px] leading-5 text-ink-secondary">
        {t("call.settings.role.promptHint")}
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[12px] font-medium text-ink-secondary">{t("call.role.greeting")}</span>
          <button type="button" role="switch" aria-checked={role.greetingEnabled} aria-label={t("call.role.greeting")} data-call-role-greeting-toggle
            onClick={() => onTrackChange(editingTrack, { greetingEnabled: !role.greetingEnabled })}
            className={cn("relative h-[22px] w-[38px] shrink-0 rounded-full transition-colors", role.greetingEnabled ? "bg-accent" : "bg-control")}>
            <span className={cn("absolute top-[3px] size-4 rounded-full bg-white transition-all", role.greetingEnabled ? "right-[3px]" : "left-[3px]")} />
          </button>
        </div>
        <textarea data-call-role-greeting value={role.greeting} disabled={!role.greetingEnabled} maxLength={2000} rows={2}
          onChange={(event) => onTrackChange(editingTrack, { greeting: event.target.value })}
          className={cn(FIELD, "resize-none leading-relaxed disabled:opacity-45")} />
        <span className="text-[11px] leading-4 text-ink-tertiary">{t("call.role.greetingHint")}</span>
      </div>
    </div>
  );
}
