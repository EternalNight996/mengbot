import { useEffect, useRef, useState } from "react";
import { Check, Loader2 } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { useStore, type Bot, type BotAnnouncement } from "@/state/store";
import { parseWorkMode, WORK_MODES, type WorkMode } from "../../../shared/work-mode";
import { useBotEditor } from "./BotEditorContext";

/** The label and the one-line meaning per mode. The ids themselves stay the option values. */
const MODE_KEYS = {
  standard: ["botSettings.workMode.standard.title", "botSettings.workMode.standard.description"],
  chat: ["botSettings.workMode.chat.title", "botSettings.workMode.chat.description"],
  minimal: ["botSettings.workMode.minimal.title", "botSettings.workMode.minimal.description"],
} as const satisfies Record<WorkMode, readonly [LocaleKey, LocaleKey]>;

/** Direct, acknowledged saves: a mode the engine refuses must never appear selected, so the choice
 *  is not put through the optimistic patch queue. Until the server answers, the saved mode stays on. */
export function WorkModeSection({ bot }: { bot: Bot }) {
  const { dispatch } = useStore();
  const { request } = useBotEditor();
  const current = parseWorkMode(bot.workMode);
  const [saving, setSaving] = useState(false);
  const [pending, setPending] = useState<WorkMode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  const inFlight = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const choose = async (mode: WorkMode) => {
    if (mode === current || inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setPending(mode);
    setError(null);
    try {
      const result = await request(`/api/bots/${bot.id}`, {
        method: "PATCH",
        body: JSON.stringify({ workMode: mode }),
      }) as { bot?: BotAnnouncement } | undefined;
      if (!alive.current) return;
      const saved = result?.bot;
      // The server's answer is the new value; an answer without a bot still acknowledges the choice.
      const next: BotAnnouncement = saved
        ? { ...saved, workMode: parseWorkMode(saved.workMode ?? mode) }
        : { ...bot, workMode: mode };
      dispatch({ type: "botPatched", bot: next });
    } catch (cause) {
      // Keep the saved mode selected and show the server's own words (for example an engine refusal).
      if (alive.current) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      inFlight.current = false;
      if (alive.current) {
        setSaving(false);
        setPending(null);
      }
    }
  };

  return (
    <div className="rounded-xl bg-card p-4" data-work-mode-field>
      <div className="flex items-center justify-between gap-2">
        <div className="text-[15px] font-medium text-ink">{t("botSettings.workMode.title")}</div>
        {saving && <span role="status" className="text-[12px] text-ink-secondary">{t("botSettings.workMode.saving")}</span>}
      </div>
      <div className="mt-0.5 text-[13px] text-ink-secondary">{t("botSettings.workMode.subtitle")}</div>
      <div
        role="radiogroup"
        aria-label={t("botSettings.workMode.title")}
        aria-busy={saving}
        className="mt-3 flex flex-col gap-2"
      >
        {WORK_MODES.map((mode) => {
          const active = current === mode;
          const busy = saving && pending === mode;
          return (
            <label
              key={mode}
              data-work-mode={mode}
              className={cn(
                "flex items-start gap-3 rounded-lg border px-3 py-2.5",
                active ? "border-accent/40 bg-accent/10" : "border-hairline/40 bg-inset hover:border-hairline",
                saving ? "cursor-default" : "cursor-pointer",
                saving && !active && "opacity-60",
              )}
            >
              <input
                type="radio"
                name={`work-mode-${bot.id}`}
                value={mode}
                checked={active}
                disabled={saving}
                onChange={() => void choose(mode)}
                className="mt-0.5 shrink-0 accent-accent"
              />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 text-[14px] font-medium text-ink">
                  {t(MODE_KEYS[mode][0])}
                  {active && <Check size={13} aria-hidden="true" className="shrink-0 text-accent" />}
                  {busy && <Loader2 size={13} aria-hidden="true" className="shrink-0 animate-spin text-ink-secondary" />}
                </span>
                <span className="mt-0.5 block text-[13px] leading-relaxed text-ink-secondary">{t(MODE_KEYS[mode][1])}</span>
              </span>
            </label>
          );
        })}
      </div>
      {error && <p role="alert" className="mt-3 break-words text-[12px] text-danger">{error}</p>}
    </div>
  );
}
