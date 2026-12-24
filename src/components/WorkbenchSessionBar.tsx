import { LayoutGrid, ShieldCheck } from "lucide-react";

import { t } from "@/lib/i18n";
import { officialWorkbenchRegistry } from "@/lib/workbench-host";
import { parseWorkbenchBinding } from "../../shared/workbench/binding.ts";
import { workbenchToolShortName } from "../../shared/workbench/index.ts";
import { useStore } from "@/state/store";

/**
 * The workbench banner above the chat composer.
 *
 * It reads the host-written binding from the server snapshot of the conversation on screen
 * (`task.workbench`). Draft text plays no part: typing or deleting a workbench-looking comment
 * changes nothing, and the banner has no close button because the person cannot lift the host's
 * policy from the browser. Switching to an ordinary conversation is the way out.
 */
export function WorkbenchSessionBar({ bot }: { bot: { id: string; threadId: string } }) {
  const { state } = useStore();
  const current = state.bots.find((candidate) => candidate.id === bot.id);
  const threadId = current?.switchingTo ?? current?.threadId ?? bot.threadId;
  const raw = current?.tasks?.find((task) => task.threadId === threadId)?.workbench;
  if (raw === undefined) return null;
  const parsed = parseWorkbenchBinding(raw);
  // A malformed binding is refused by the host on the next turn; never render a guess from it.
  if (!parsed.ok) return null;
  const binding = parsed.binding;
  const resolved = officialWorkbenchRegistry().resolve(binding.workbenchId);
  const workbenchName = resolved.ok ? resolved.workbench.name : binding.workbenchId;
  const tools = binding.tools.map(workbenchToolShortName);
  return (
    <div
      data-workbench-session={binding.workbenchId}
      data-workbench-bound="host"
      role="status"
      aria-label={t("workbench.session.aria")}
      className="pointer-events-auto mx-auto mb-1.5 flex w-full max-w-[860px] flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-hairline/40 bg-card px-3 py-2 text-[12px] text-ink-secondary shadow-sm"
    >
      <span className="flex items-center gap-1.5 font-medium text-ink">
        <LayoutGrid size={13} aria-hidden="true" className="text-accent" />
        {t("workbench.session.label")} · {workbenchName}
      </span>
      {binding.role && <span data-workbench-role>{t("workbench.session.role", { role: binding.role.name })}</span>}
      <span data-workbench-task-title>{t("workbench.session.task", { task: binding.taskTitle })}</span>
      <span data-workbench-tools className={tools.length === 0 ? undefined : "text-ink"}>
        {tools.length === 0 ? t("workbench.session.noTools") : t("workbench.session.tools", { tools: tools.join(", ") })}
      </span>
      <span data-workbench-enforced className="flex w-full items-start gap-1.5 text-ink-tertiary">
        <ShieldCheck size={13} aria-hidden="true" className="mt-0.5 shrink-0 text-accent" />
        {t("workbench.session.enforced")}
      </span>
    </div>
  );
}
