import { useState } from "react";
import { AudioLines } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { api, useStore, type Bot, type ConfigStatus } from "@/state/store";
import type { LocaleKey } from "@/locales";
import type { LiveSettings } from "../../shared/live-call-wire";
import { ReadSection } from "./live-settings/ReadSection";
import { VoiceSection } from "./live-settings/VoiceSection";
import { useLiveSettingsDraft } from "./live-settings/useLiveSettingsDraft";
import { draftVoicesValid, EMPTY_LIVE_SETTINGS } from "./live-settings/model";

type AiVoiceTab = "voice" | "read";

const TABS: ReadonlyArray<{ id: AiVoiceTab; label: LocaleKey }> = [
  { id: "voice", label: "call.aiVoice.tab.voice" },
  { id: "read", label: "call.aiVoice.tab.read" },
];

function AiVoiceHeading({ embedded = false }: { embedded?: boolean }) {
  return (
    <>
      {!embedded && <nav aria-label={t("call.aiVoice.breadcrumbLabel")} className="text-[12px] text-ink-tertiary">{t("call.aiVoice.breadcrumb")}</nav>}
      <header className={embedded ? "flex items-start gap-3.5" : "mt-3 flex items-start gap-3.5"}>
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-accent/12 text-accent"><AudioLines size={24} aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[20px] font-semibold tracking-[-0.01em] text-ink">{t("call.aiVoice.title")}</h1>
          <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-ink-secondary">{t("call.aiVoice.subtitle")}</p>
        </div>
      </header>
    </>
  );
}

/**
 * AI语音: the page behind the sidebar's AI voice entry. It edits the very same live settings and local audio preferences
 * as the Call settings dialog through the shared sections, so a save on either side shows up on the other.
 */
export function AiVoicePage({ embedded = false }: { embedded?: boolean } = {}) {
  const { state } = useStore();
  const bots = state.bots ?? [];
  const fallback = bots.find((candidate) => candidate.id === state.selectedId) ?? bots[0];
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [tab, setTab] = useState<AiVoiceTab>("voice");
  const bot = (pickedId ? bots.find((candidate) => candidate.id === pickedId) : undefined) ?? fallback;

  const rootClass = embedded ? "flex min-w-0 flex-col text-ink" : "flex h-full min-w-0 flex-1 flex-col overflow-hidden bg-app text-ink animate-workspace-in";
  const scrollClass = embedded ? "" : "min-h-0 flex-1 overflow-y-auto";
  const innerClass = embedded ? "mx-auto w-full max-w-4xl pb-1" : "mx-auto w-full max-w-4xl px-4 py-6 sm:px-8 animate-pop-in";
  const Root = embedded ? "div" : "main";
  if (!bot) {
    return (
      <Root data-ai-voice-page className={rootClass}>
        <div className={scrollClass}>
          <div className={innerClass}>
            <AiVoiceHeading embedded={embedded} />
            <div data-ai-voice-empty className="mt-6 rounded-2xl border border-hairline/50 bg-card/60 px-5 py-6">
              <div className="text-[14px] font-semibold text-ink">{t("call.aiVoice.emptyTitle")}</div>
              <p className="mt-1.5 max-w-xl text-[12.5px] leading-6 text-ink-secondary">{t("call.aiVoice.emptyBody")}</p>
            </div>
          </div>
        </div>
      </Root>
    );
  }

  return <AiVoiceEditor key={bot.id} bot={bot} bots={bots} onSelectBot={setPickedId} tab={tab} onTab={setTab} embedded={embedded} rootClass={rootClass} scrollClass={scrollClass} innerClass={innerClass} />;
}

function AiVoiceEditor({ bot, bots, onSelectBot, tab, onTab, embedded, rootClass, scrollClass, innerClass }: {
  bot: Bot;
  bots: Bot[];
  onSelectBot: (botId: string) => void;
  tab: AiVoiceTab;
  onTab: (tab: AiVoiceTab) => void;
  embedded: boolean;
  rootClass: string;
  scrollClass: string;
  innerClass: string;
}) {
  const { state, dispatch } = useStore();
  const live: LiveSettings = state.config?.live ?? EMPTY_LIVE_SETTINGS;
  const { draft, patch, updateTrack, setReadTypedReplies, markSaved } = useLiveSettingsDraft(live, bot.id);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const voicesOk = draftVoicesValid(draft);

  const onBotPatch = (next: Partial<Pick<Bot, "voice" | "speakReplies" | "voiceNotes">>) => {
    dispatch({ type: "updateBot", botId: bot.id, patch: next });
  };

  const save = async () => {
    if (saving || !patch) return;
    if (!voicesOk) { setError(t("call.settings.voice.customInvalid")); return; }
    setSaving(true);
    setError(null);
    try {
      const body = await api<{ live: LiveSettings }>("/api/live/settings", { method: "PATCH", body: JSON.stringify(patch) });
      if (state.config) dispatch({ type: "configStatus", config: { ...state.config, live: body.live } as ConfigStatus });
      markSaved();
      setSaved(true);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      setSaved(false);
    } finally {
      setSaving(false);
    }
  };

  const status = error
    ? <span role="alert" data-ai-voice-error className="text-danger">{error}</span>
    : !voicesOk
      ? <span role="alert" data-ai-voice-voice-error className="text-danger">{t("call.settings.voice.customInvalid")}</span>
      : patch
        ? <span data-ai-voice-status="unsaved" className="text-warning">{t("call.aiVoice.unsaved")}</span>
        : saved
          ? <span role="status" data-ai-voice-status="saved" className="text-success">{t("call.aiVoice.saved")}</span>
          : <span data-ai-voice-status="clean" className="text-ink-tertiary">{t("call.aiVoice.note")}</span>;

  // Same root switch as the empty state above: the editor is used standalone (main) or embedded inside Settings (div).
  const Root = embedded ? "div" : "main";
  return (
    <Root data-ai-voice-page data-ai-voice-bot-id={bot.id} className={rootClass}>
      <div className={scrollClass}>
        <div className={innerClass}>
          <AiVoiceHeading embedded={embedded} />

          <div className="mt-4 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
            <label htmlFor="ai-voice-bot" className="text-[12px] font-medium text-ink-secondary">{t("call.aiVoice.bot")}</label>
            <select id="ai-voice-bot" data-ai-voice-bot value={bot.id} onChange={(event) => onSelectBot(event.target.value)}
              aria-label={t("call.aiVoice.bot")}
              className="max-w-full rounded-lg border border-hairline/60 bg-inset px-3 py-1.5 text-[13px] text-ink outline-none focus:border-accent-border">
              {bots.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}
            </select>
            <span className="text-[11.5px] text-ink-tertiary">{t("call.aiVoice.botHint")}</span>
          </div>

          <div role="tablist" aria-label={t("call.aiVoice.tabsLabel")} className="mt-5 flex gap-5 border-b border-hairline/50">
            {TABS.map(({ id, label }) => {
              const selected = tab === id;
              return (
                <button key={id} type="button" role="tab" id={`ai-voice-tab-${id}`} aria-selected={selected} aria-controls={`ai-voice-panel-${id}`}
                  data-ai-voice-tab={id} onClick={() => onTab(id)}
                  className={cn(
                    "-mb-px border-b-2 px-1 pb-2 text-[13px] font-medium transition-colors",
                    selected ? "border-accent text-ink" : "border-transparent text-ink-secondary hover:text-ink",
                  )}>
                  {t(label)}
                </button>
              );
            })}
          </div>

          <div role="tabpanel" id={`ai-voice-panel-${tab}`} aria-labelledby={`ai-voice-tab-${tab}`} data-ai-voice-panel={tab} className="mt-4 pb-6">
            {tab === "voice" ? (
              <VoiceSection live={live} draft={draft} onTrackChange={updateTrack} surface="page" />
            ) : (
              <ReadSection bot={bot} live={live} draft={draft} onReadTypedReplies={setReadTypedReplies} onBotPatch={onBotPatch} surface="page" />
            )}
          </div>
        </div>
      </div>

      <footer className={embedded ? "mt-4 shrink-0 border-t border-hairline/50 py-3" : "shrink-0 border-t border-hairline/50 bg-panel/80 px-4 py-3 sm:px-8"}>
        <div className={embedded ? "flex w-full flex-wrap items-center justify-between gap-3" : "mx-auto flex w-full max-w-4xl flex-wrap items-center justify-between gap-3"}>
          <div className="min-w-0 flex-1 text-[11.5px] leading-5">{status}</div>
          <button type="button" data-ai-voice-save disabled={saving || !voicesOk || !patch} onClick={() => void save()}
            className="ui-button-primary shrink-0 rounded-lg bg-accent px-5 py-2 text-[13px] font-medium text-white hover:brightness-110 disabled:opacity-40">
            {saving ? t("call.role.saving") : t("common.save")}
          </button>
        </div>
      </footer>
    </Root>
  );
}