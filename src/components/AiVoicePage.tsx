import { useState } from "react";

import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import { Select } from "./Select";
import { LiveRoleDialog } from "./LiveRoleDialog";

/**
 * AI语音 (Settings → AI → AI voice, and the same page in Simple mode): a thin bot picker over the one Call settings
 * surface. The four sections, draft, validation and save APIs are LiveRoleDialog itself — this file owns no voice
 * state and saves nothing on its own. The default bot is the selected one (or the first available); switching the
 * picker remounts the same embedded settings for that bot, and Cancel resets the draft to the saved values.
 */
export function AiVoicePage({ embedded = false }: { embedded?: boolean } = {}) {
  const { state } = useStore();
  const bots = state.bots ?? [];
  const fallback = bots.find((candidate) => candidate.id === state.selectedId) ?? bots[0];
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const bot = (pickedId ? bots.find((candidate) => candidate.id === pickedId) : undefined) ?? fallback;
  const rootClass = embedded ? "flex min-w-0 flex-col gap-3 text-ink" : "mx-auto flex w-full max-w-4xl flex-col gap-4 px-4 py-6 text-ink sm:px-8";

  if (!bot) {
    return (
      <div data-ai-voice-page className={rootClass}>
        <div data-ai-voice-empty className="rounded-2xl border border-hairline/50 bg-card/60 px-5 py-6">
          <div className="text-[14px] font-semibold text-ink">{t("call.aiVoice.emptyTitle")}</div>
          <p className="mt-1.5 max-w-xl text-[12.5px] leading-6 text-ink-secondary">{t("call.aiVoice.emptyBody")}</p>
        </div>
      </div>
    );
  }

  return (
    <div data-ai-voice-page data-ai-voice-bot-id={bot.id} className={rootClass}>
      <div data-ai-voice-botbar className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-hairline/40 bg-card/40 px-3 py-2">
        <label htmlFor="ai-voice-bot" className="text-[12px] font-medium text-ink-secondary">{t("call.aiVoice.bot")}</label>
        <Select id="ai-voice-bot" data-ai-voice-bot value={bot.id} onChange={(event) => setPickedId(event.target.value)}
          aria-label={t("call.aiVoice.bot")} size="sm" className="max-w-[280px] min-w-[150px]">
          {bots.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}
        </Select>
        <span className="min-w-0 flex-1 truncate text-[11.5px] text-ink-tertiary" title={t("call.aiVoice.botHint")}>{t("call.aiVoice.botHint")}</span>
      </div>
      <LiveRoleDialog key={`${bot.id}:${revision}`} botId={bot.id} embedded onClose={() => setRevision((current) => current + 1)} />
    </div>
  );
}