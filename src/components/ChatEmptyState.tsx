import { api, useStore, type Bot } from "@/state/store";
import { useAdvancedMode } from "@/lib/interface-mode";
import { t } from "@/lib/i18n";
import { BotAvatar } from "./Avatar";
import { MengBotMascotFigure, type MengBotMascotMood } from "./MengBotMascot";
import { RenameTitle } from "./RenameTitle";

/** The MengBot's own empty chat shows its full figure: a size up from the 64px avatar a bot of the person's own gets. */
const FIGURE_SIZE = 120;

/**
 * Which face the MengBot's figure wears: 专注 while one of its turns is running, 开心 otherwise. The empty chat is
 * drawn only while the thread on screen is idle, so the bot's own row is not enough — a second thread of the same bot
 * that is working (a task, a delegated job) still means the bot is at work.
 */
export function mengBotFigureMood(bot: Pick<Bot, "busy" | "activity" | "tasks">): MengBotMascotMood {
  const working = (thread: Pick<Bot, "busy" | "activity">) => thread.busy === true || thread.activity === "working";
  return [bot, ...(bot.tasks ?? [])].some(working) ? "focus" : "happy";
}

/** A chat with no messages yet: the bot, its name (renamable in Advanced) and what it is for. */
export function EmptyChat({ bot }: { bot: Bot }) {
  const { dispatch } = useStore();
  const advanced = useAdvancedMode();
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 py-24 text-center">
      {bot.defaultBot
        ? <MengBotMascotFigure size={FIGURE_SIZE} mood={mengBotFigureMood(bot)} />
        : <BotAvatar bot={bot} state="idle" size={64} motion="none" motionKey={0} />}
      {!advanced ? <div className="text-[17px] font-semibold text-ink">{bot.name}</div> : <RenameTitle
        value={bot.name}
        onCommit={(name) => {
          if (window.ogb?.remoteClient?.active) {
            void api(`/api/bots/${bot.id}/profile`, { method: "PATCH", body: JSON.stringify({ name }) })
              .then(({ bot: updated }) => dispatch({ type: "botPatched", bot: updated }))
              .catch((cause) => dispatch({ type: "error", message: cause instanceof Error ? cause.message : String(cause) }));
          } else {
            dispatch({ type: "updateBot", botId: bot.id, patch: { name } });
          }
        }}
        className="text-[17px] font-semibold text-ink"
        inputClassName="rounded bg-inset px-1.5 py-0.5 text-center text-[17px] font-semibold"
      />}
      <div className="max-w-[360px] text-[14px] text-ink-secondary">
        {bot.description || t("chat.emptyPrompt")}
      </div>
    </div>
  );
}
