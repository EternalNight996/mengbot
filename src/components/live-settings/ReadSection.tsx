import type { ReactNode } from "react";

import { t } from "@/lib/i18n";
import { useStore, type Bot } from "@/state/store";
import type { LiveSettings } from "../../../shared/live-call-wire";
import { VoiceSettings } from "../VoiceSettings";
import { Switch } from "../SettingsPrimitives";
import { InfoNote, SettingsCard } from "./parts";
import type { LiveDraftState } from "./model";

type BotVoicePatch = Partial<Pick<Bot, "voice" | "speakReplies" | "voiceNotes">>;

/** One switch row with its title, optional small subtitle, help text and control on the right. */
function ReadRow({ title, subtitle, help, children, dataAttr }: { title: string; subtitle?: string; help: string; children: ReactNode; dataAttr?: string }) {
  return (
    <div data-live-read-row={dataAttr} className="flex flex-wrap items-start justify-between gap-x-5 gap-y-2 border-t border-hairline/35 py-3 first:border-t-0 first:pt-1">
      <div className="min-w-0 flex-1 basis-56">
        <div className="text-[12.5px] font-medium leading-5 text-ink-secondary">{title}</div>
        {subtitle && <div className="text-[11px] leading-4 text-ink-tertiary">{subtitle}</div>}
        <p className="mt-1 text-[11.5px] leading-5 text-ink-tertiary">{help}</p>
      </div>
      <div className="shrink-0 pt-0.5">{children}</div>
    </div>
  );
}

/**
 * Read-aloud tab. The automatic read-aloud reply switch patches the chosen bot directly (the same optimistic update as
 * the composer's read-aloud button); reading typed text during calls is a global saved Live field in the shared draft;
 * the rest is the existing VoiceSettings component, so there is one source for the read-aloud voice and its options.
 */
export function ReadSection({ bot, draft, onReadTypedReplies, onBotPatch, surface = "dialog" }: {
  bot: Bot | undefined;
  live: LiveSettings;
  draft: LiveDraftState;
  onReadTypedReplies: (on: boolean) => void;
  onBotPatch: (patch: BotVoicePatch) => void;
  surface?: "dialog" | "page";
}) {
  const { state } = useStore();
  const hasTts = Boolean(state.config?.tts);

  return (
    <div className="flex flex-col gap-4" data-live-read-section>
      <InfoNote>{t(surface === "page" ? "call.settings.read.pageHint" : "call.settings.read.sameAsPage")}</InfoNote>

      <SettingsCard title={t("call.settings.read.whenTitle")} data-live-read-when-card>
        <div className="flex flex-col">
          <ReadRow dataAttr="auto-replies" title={t("call.settings.read.autoReplies")} subtitle={t("call.settings.read.autoRepliesSub")} help={t("call.settings.read.autoRepliesHelp")}>
            <Switch data-live-read-auto-replies checked={Boolean(bot?.speakReplies)} disabled={!bot} aria-label={t("call.settings.read.autoReplies")}
              onClick={() => { if (bot) onBotPatch({ speakReplies: !bot.speakReplies }); }} />
          </ReadRow>
          <ReadRow dataAttr="per-message" title={t("call.settings.read.perMessageTitle")} help={t("call.settings.read.perMessageHelp")}>
            <span aria-hidden="true" className="text-[11px] text-ink-tertiary">—</span>
          </ReadRow>
          <ReadRow dataAttr="typed" title={t("call.settings.read.typed")} subtitle={t("call.settings.read.typedSub")} help={t("call.settings.read.typedHelp")}>
            <Switch data-live-read-typed-replies checked={draft.readTypedReplies} aria-label={t("call.settings.read.typed")} onClick={() => onReadTypedReplies(!draft.readTypedReplies)} />
          </ReadRow>
        </div>
      </SettingsCard>

      <SettingsCard title={t("call.settings.read.voiceTitle")} hint={t("call.settings.read.voiceHint")} data-live-read-voice-card>
        {bot && hasTts ? (
          <div data-live-read-voice-settings className="overflow-hidden rounded-xl border border-hairline/40">
            <VoiceSettings bot={bot} onPatch={onBotPatch} />
          </div>
        ) : (
          <p role="status" data-live-read-voice-unavailable className="rounded-xl border border-hairline/50 bg-inset/50 px-3.5 py-3 text-[12px] leading-5 text-ink-tertiary">
            {t("call.settings.read.voiceUnavailable")}
          </p>
        )}
      </SettingsCard>
    </div>
  );
}
