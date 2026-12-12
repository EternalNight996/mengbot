import { useState } from "react";
import { api, useStore, type Bot, type Group } from "@/state/store";
import { t } from "@/lib/i18n";
import { Select } from "../Select";

/**
 * The room's org lead (组长): any member may lead, and clearing the choice makes the room unled. PATCHed directly, so a
 * rejected change never sticks in local state; the server's answer is merged only after it accepts.
 */
export function RoomLead({ group }: { group: Group }) {
  const { state, dispatch } = useStore();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const members = group.memberIds
    .map((id) => state.bots.find((bot) => bot.id === id))
    .filter((bot): bot is Bot => Boolean(bot));
  const current = members.find((bot) => bot.id === group.leadBotId);

  const save = async (leadBotId: string) => {
    setSaving(true);
    setError(null);
    try {
      const answer = await api<{ group: Group }>(`/api/groups/${group.id}`, {
        method: "PATCH",
        body: JSON.stringify({ leadBotId: leadBotId || null }),
      });
      if (answer?.group) {
        // The wire omits a cleared lead, so name it explicitly or the merge would keep the old value.
        dispatch({ type: "groupPatched", group: { ...answer.group, leadBotId: leadBotId || undefined } });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div data-room-lead>
      <label className="block text-[12px] text-ink-secondary">
        {t("sidebar.newChannel.leader")}
        <Select
          size="lg"
          className="mt-1 w-full"
          value={current?.id ?? ""}
          disabled={saving}
          onChange={(event) => void save(event.target.value)}
        >
          <option value="">{t("sidebar.newChannel.noLeader")}</option>
          {members.map((bot) => <option key={bot.id} value={bot.id}>{bot.name}</option>)}
        </Select>
      </label>
      <p className="mt-2 text-[12px] leading-[1.4] text-ink-secondary">
        {t("sidebar.newChannel.leaderHint")}
      </p>
      {error && <div className="mt-2 text-[12px] text-danger">{error}</div>}
    </div>
  );
}
