import { useState } from "react";
import { requestNotificationPermission } from "@/lib/notify";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { Switch } from "../SettingsPrimitives";
import { VoiceSettings } from "../VoiceSettings";
import { LiveRoleDialog } from "../LiveRoleDialog";
import type { useBotSettingsDerived } from "./useBotSettingsDerived";
import { useBotEditor } from "./BotEditorContext";

export function VoiceSection({
  bot,
  derived,
}: {
  bot: Bot;
  derived: ReturnType<typeof useBotSettingsDerived>;
}) {
  const { patch } = derived;
  const { draft } = useBotEditor();
  const [roleOpen, setRoleOpen] = useState(false);

  return (
    <div className="flex flex-col gap-4">
      <button type="button" data-call-role-open onClick={() => setRoleOpen(true)}
        className="flex items-center justify-between gap-2 rounded-xl border border-accent-border/70 bg-accent/[0.07] px-4 py-3 text-left text-[13px] font-medium text-ink hover:bg-accent/15">
        <span><span className="block">{t("call.live.role")}</span><span className="mt-0.5 block text-[11.5px] font-normal text-ink-secondary">{t("call.role.entryHint")}</span></span>
        <span className="shrink-0 text-[11.5px] font-normal text-accent">{t("call.live.roleOpen")} →</span>
      </button>
      {roleOpen && <LiveRoleDialog botId={bot.id} onClose={() => setRoleOpen(false)} />}
      <VoiceSettings bot={bot} onPatch={patch} />

      <div className="flex items-center justify-between gap-4 rounded-xl bg-card p-4">
        <div>
          <div className="text-[15px] font-medium text-ink">{t("voice.notifications.title")}</div>
          <div className="mt-0.5 text-[13px] text-ink-secondary">
            {t("voice.notifications.help")}
          </div>
        </div>
        <Switch
          checked={bot.notifications}
          aria-label={t("voice.notifications.label")}
          onClick={() => {
            const enabled = !bot.notifications;
            if (enabled && !draft) void requestNotificationPermission();
            patch({ notifications: enabled });
          }}
        />
      </div>
    </div>
  );
}
