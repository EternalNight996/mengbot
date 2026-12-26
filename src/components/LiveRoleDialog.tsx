import { useId, useState } from "react";
import { createPortal } from "react-dom";
import { AudioLines, SlidersHorizontal, UserRound, Volume2, X } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { api, useStore, type ConfigStatus } from "@/state/store";
import type { LocaleKey } from "@/locales";
import type { LiveSettings } from "../../shared/live-call-wire";
import { BasicSection } from "./live-settings/BasicSection";
import { ReadSection } from "./live-settings/ReadSection";
import { RoleSection } from "./live-settings/RoleSection";
import { VoiceSection } from "./live-settings/VoiceSection";
import { useLiveSettingsDraft } from "./live-settings/useLiveSettingsDraft";
import { activeVoiceTrack, draftVoicesValid, EMPTY_LIVE_SETTINGS, staticLineFor } from "./live-settings/model";

export { CALL_ROLE_PRESETS, DEFAULT_CALL_GREETING } from "./live-settings/model";

type CallSettingsTab = "basic" | "role" | "voice" | "read";

const TABS: ReadonlyArray<{ id: CallSettingsTab; label: LocaleKey; Icon: typeof SlidersHorizontal }> = [
  { id: "basic", label: "call.settings.tab.basic", Icon: SlidersHorizontal },
  { id: "role", label: "call.settings.tab.role", Icon: UserRound },
  { id: "voice", label: "call.settings.tab.voice", Icon: AudioLines },
  { id: "read", label: "call.settings.tab.read", Icon: Volume2 },
];

/**
 * 通话设置: the one place for one bot's voice and read-aloud settings, in four sections — basics (sound, memory, call
 * permission, idle hang-up), character, call voice line, and read-aloud. The Read aloud tab also owns the ordinary
 * chat read-aloud settings (reply voice engine, provider, model, timbre, automatic reading and voice notes) through the
 * shared VoiceSettings component. Live fields are saved into config.live through one PATCH /api/live/settings carrying
 * every changed Live field together; bot voice fields go through updateBot and TTS engine settings through /api/config.
 * Audio preferences are local and apply immediately. `applyTiming` only picks the footer wording: opened mid-call the
 * note says the running call is not affected; bot settings keeps the plain note.
 *
 * The modal is what LiveCallBar's gear and bot settings open. `embedded` renders the exact same header, four sections
 * and save/cancel footer inline (no portal, backdrop, dialog role or close button) for Settings → AI voice. There the
 * save keeps the panel open with a saved status and Cancel asks the host to reset it; nothing is duplicated.
 */
export function LiveRoleDialog({ botId, onClose, applyTiming = "nextUtterance", embedded = false }: {
  botId: string;
  onClose: () => void;
  applyTiming?: "nextUtterance" | "nextCall";
  /** Inline surface for Settings → AI voice: same component, state and save APIs, without modal chrome. */
  embedded?: boolean;
}) {
  const { state, dispatch } = useStore();
  const bot = state.bots.find((candidate) => candidate.id === botId);
  const live: LiveSettings = state.config?.live ?? EMPTY_LIVE_SETTINGS;
  const { draft, patch, updateTrack, updateMemory, setAllowCallActions, setCallFollowUp, setReadTypedReplies, setIdleMinutes, markSaved } = useLiveSettingsDraft(live, bot?.id ?? botId);
  const [tab, setTab] = useState<CallSettingsTab>("basic");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const idPrefix = useId();

  const activeTrack = activeVoiceTrack(live);
  const voiceModel = live.activeVoice?.model?.trim() || live.liveModel?.trim() || (activeTrack ? staticLineFor(activeTrack).model : "");
  const voiceModelDetail = live.activeVoice ? `${live.activeVoice.providerName} · ${live.activeVoice.model}` : voiceModel;
  const voicesOk = draftVoicesValid(draft);
  const footerNote = t(applyTiming === "nextCall" ? "call.settings.footerInCall" : "call.settings.footer");

  const save = async () => {
    if (saving || !bot) return;
    if (!voicesOk) {
      setError(t("call.settings.voice.customInvalid"));
      setTab("voice");
      return;
    }
    setError(null);
    setSaved(false);
    if (!patch) {
      if (embedded) { markSaved(); setSaved(true); } else onClose();
      return;
    }
    setSaving(true);
    try {
      const body = await api<{ live: LiveSettings }>("/api/live/settings", { method: "PATCH", body: JSON.stringify(patch) });
      if (state.config) dispatch({ type: "configStatus", config: { ...state.config, live: body.live } as ConfigStatus });
      if (embedded) { markSaved(); setSaved(true); } else onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      setSaved(false);
    } finally {
      setSaving(false);
    }
  };

  const onBotPatch = (next: Partial<Pick<NonNullable<typeof bot>, "voice" | "speakReplies" | "voiceNotes">>) => {
    if (bot) dispatch({ type: "updateBot", botId: bot.id, patch: next });
  };

  const panel = (
      <div
        role={embedded ? "region" : "dialog"}
        aria-modal={embedded ? undefined : true}
        aria-label={t("call.live.settings")}
        data-call-role-apply-timing={applyTiming}
        data-call-role-surface={embedded ? "embedded" : "modal"}
        onKeyDown={embedded ? undefined : (event) => { if (event.key === "Escape" && !saving) { event.stopPropagation(); onClose(); } }}
        className={embedded
          ? "flex w-full flex-col overflow-hidden rounded-2xl border border-hairline/60 bg-panel text-ink"
          : "flex max-h-[92dvh] w-full max-w-[1000px] flex-col overflow-hidden rounded-2xl border border-hairline/60 bg-panel text-ink shadow-2xl"}
      >
        <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-hairline/50 px-6 py-4">
          <div className="min-w-0 flex-1 basis-48">
            <h2 className="text-[18px] font-semibold text-ink">{t("call.live.settings")}</h2>
            <p className="mt-1 text-[12.5px] leading-5 text-ink-secondary">{t("call.settings.subtitle", { name: bot?.name ?? "" })}</p>
          </div>
          <div className="ml-auto flex min-w-0 max-w-full shrink-0 items-center gap-2">
            {voiceModel && (
              <span
                data-call-role-model
                title={voiceModelDetail}
                aria-label={voiceModelDetail}
                className="min-w-0 max-w-full rounded-full border border-accent-border/60 bg-accent/[0.08] px-3 py-1 text-[11.5px] leading-4 break-words text-ink-secondary"
              >{t("call.settings.voiceModel", { model: voiceModel })}</span>
            )}
            {!embedded && (
              <button type="button" data-call-role-close disabled={saving} onClick={onClose} aria-label={t("common.close")}
                className="flex size-8 shrink-0 items-center justify-center rounded-lg text-ink-secondary hover:bg-control hover:text-ink disabled:opacity-40"><X size={18} /></button>
            )}
          </div>
        </header>

        <div className={embedded ? "flex min-w-0 flex-1 flex-col" : "flex min-h-0 flex-1 flex-col md:flex-row"}>
          <aside className={embedded
            ? "shrink-0 border-b border-hairline/50 px-4 pt-1 sm:px-6"
            : "flex shrink-0 flex-col justify-between gap-4 border-b border-hairline/50 px-3 py-4 md:w-[190px] md:border-b-0 md:border-r"}>
            <div className={embedded ? "" : undefined}>
              <div className={embedded ? "sr-only" : "px-3 pb-2 text-[11px] font-medium tracking-wide text-ink-tertiary"}>{t("call.settings.nav.section")}</div>
              <div role="tablist" aria-label={t("call.settings.tablist")} aria-orientation={embedded ? "horizontal" : "vertical"} data-call-role-tablist data-call-role-tablist-orientation={embedded ? "horizontal" : "vertical"} className={embedded ? "flex flex-row gap-1 overflow-x-auto" : "flex flex-row gap-1 overflow-x-auto md:flex-col"}>
                {TABS.map(({ id, label, Icon }) => {
                  const selected = tab === id;
                  return (
                    <button key={id} type="button" role="tab" id={`${idPrefix}-tab-${id}`} aria-selected={selected} aria-controls={`${idPrefix}-panel-${id}`}
                      data-call-role-tab={id} onClick={() => setTab(id)}
                      className={cn(
                        embedded
                          ? "flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-t-lg px-2 pb-3 pt-2.5 text-center text-[13px] font-medium transition-colors"
                          : "flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] font-medium transition-colors",
                        selected
                          ? embedded
                            ? "bg-transparent text-ink shadow-[inset_0_-2px_0_0_var(--accent)]"
                            : "bg-accent/15 text-ink ring-1 ring-accent-border"
                          : "text-ink-secondary hover:bg-control/60 hover:text-ink",
                      )}>
                      <Icon size={15} aria-hidden="true" className={selected ? "text-accent" : "text-ink-tertiary"} />
                      <span>{t(label)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            {!embedded && (
              <div className="hidden rounded-xl border border-hairline/50 bg-inset/60 p-3 md:block">
                <div className="text-[12px] font-medium text-ink-secondary">{t("call.settings.nav.aside")}</div>
                <p className="mt-1.5 text-[11.5px] leading-5 text-ink-tertiary">{t("call.settings.nav.asideBody")}</p>
              </div>
            )}
          </aside>

          <div className={embedded ? "min-w-0 flex-1 px-4 py-4 sm:px-6" : "min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6"}>
            <div role="tabpanel" id={`${idPrefix}-panel-${tab}`} aria-labelledby={`${idPrefix}-tab-${tab}`} data-call-role-panel={tab}>
              {tab === "basic" && (
                <BasicSection live={live} draft={draft} onMemory={updateMemory} onAllowCallActions={setAllowCallActions} onCallFollowUp={setCallFollowUp} onIdleMinutes={setIdleMinutes} />
              )}
              {tab === "role" && (
                <RoleSection bot={bot} live={live} draft={draft} onTrackChange={updateTrack} />
              )}
              {tab === "voice" && (
                <VoiceSection live={live} draft={draft} onTrackChange={updateTrack} />
              )}
              {tab === "read" && (
                <ReadSection bot={bot} live={live} draft={draft} onReadTypedReplies={setReadTypedReplies} onBotPatch={onBotPatch} />
              )}
            </div>
            {error && <p role="alert" data-call-role-error className="mt-3 text-[12px] text-danger">{error}</p>}
          </div>
        </div>

        <footer className="flex items-center justify-between gap-3 border-t border-hairline/50 px-6 py-4">
          <span data-call-role-footer className="hidden min-w-0 flex-1 text-[11.5px] leading-5 text-ink-tertiary sm:block">{footerNote}</span>
          {embedded && saved && !patch && !error && (
            <span role="status" data-call-role-saved className="shrink-0 text-[12px] font-medium text-success">{t("common.saved")}</span>
          )}
          <div className="ml-auto flex shrink-0 gap-2">
            <button type="button" onClick={onClose} disabled={saving} className="rounded-lg px-4 py-2 text-[13px] text-ink-secondary hover:bg-control disabled:opacity-50">{t("common.cancel")}</button>
            <button type="button" data-call-role-save disabled={saving || !bot || !voicesOk} onClick={() => void save()}
              className="ui-button-primary rounded-lg bg-accent px-5 py-2 text-[13px] font-medium text-white hover:brightness-110 disabled:opacity-40">
              {saving ? t("call.role.saving") : t("common.save")}
            </button>
          </div>
        </footer>
      </div>
  );
  if (embedded) return <div data-call-role-dialog data-call-role-embedded="" className="w-full min-w-0">{panel}</div>;
  return createPortal(<div data-call-role-dialog className="fixed inset-0 z-[95] flex items-center justify-center bg-black/60 p-4">{panel}</div>, document.body);
}
