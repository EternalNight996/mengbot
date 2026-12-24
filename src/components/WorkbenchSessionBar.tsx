import { LayoutGrid, X } from "lucide-react";

import { currentDraftText, replaceComposerDraftText, useDraft } from "@/lib/drafts";
import { t } from "@/lib/i18n";
import { officialWorkbenchRegistry, workbenchDraftId } from "@/lib/workbench-host";
import { resolveWorkbenchContext, stripWorkbenchEnvelope, workbenchToolShortName, readWorkbenchEnvelope } from "../../shared/workbench/index.ts";
import { useStore } from "@/state/store";

/**
 * The workbench guidance banner above the chat composer.
 *
 * It is derived from the draft text itself: when the draft carries a workbench
 * block for a workbench this host knows, the banner names its role and task.
 * Removing it strips only that block and keeps everything the person typed.
 */
export function WorkbenchSessionBar({ bot }: { bot: { id: string; threadId: string } }) {
  const { state } = useStore();
  const draftId = workbenchDraftId(bot.id, bot.threadId);
  const [text] = useDraft(draftId);
  void state.workbenchSession;
  const parsed = readWorkbenchEnvelope(text);
  if (!parsed) return null;
  const registry = officialWorkbenchRegistry();
  const resolved = registry.resolve(parsed.meta.workbenchId);
  if (!resolved.ok) return null;
  const context = resolveWorkbenchContext(resolved.workbench, { taskId: parsed.meta.taskId, roleId: parsed.meta.roleId });
  if (!context.ok) return null;
  const { workbench, task, role } = context.context;
  const tools = context.context.tools.map(workbenchToolShortName);
  const remove = () => {
    const current = currentDraftText(draftId);
    replaceComposerDraftText(draftId, stripWorkbenchEnvelope(current));
  };
  return (
    <div
      data-workbench-session={workbench.id}
      role="status"
      aria-label={t("workbench.session.aria")}
      className="pointer-events-auto mx-auto mb-1.5 flex w-full max-w-[860px] flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-hairline/40 bg-card px-3 py-2 text-[12px] text-ink-secondary shadow-sm"
    >
      <span className="flex items-center gap-1.5 font-medium text-ink">
        <LayoutGrid size={13} aria-hidden="true" className="text-accent" />
        {t("workbench.session.label")} · {workbench.name}
      </span>
      {role && <span>{t("workbench.session.role", { role: role.name })}</span>}
      {task && <span>{t("workbench.session.task", { task: task.title })}</span>}
      <span className={tools.length === 0 ? undefined : "text-ink"}>
        {tools.length === 0 ? t("workbench.session.noTools") : t("workbench.session.tools", { tools: tools.join(", ") })}
      </span>
      <button
        type="button"
        onClick={remove}
        aria-label={t("workbench.session.remove")}
        title={t("workbench.session.remove")}
        className="ml-auto flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ink-tertiary transition-colors hover:bg-raised hover:text-ink"
      >
        <X size={13} aria-hidden="true" />
      </button>
    </div>
  );
}
