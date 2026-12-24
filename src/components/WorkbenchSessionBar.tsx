import { useEffect, useSyncExternalStore } from "react";
import { LayoutGrid, ShieldCheck } from "lucide-react";

import { t } from "@/lib/i18n";
import {
  loadWorkbenchCatalog,
  subscribeWorkbenchCatalog,
  workbenchCatalogSnapshot,
} from "@/lib/workbench-catalog";
import { workbenchForDisplay } from "@/lib/workbench-host";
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
 *
 * Task title, role and tools always come from that frozen binding, never from the current active
 * release. The workbench name is shown only when the host's current, confirmed active catalog entry
 * has the exact same id AND version as the binding. A binding to an older, rolled-back or not yet
 * confirmed version (or a market-only workbench that is not active) gets the neutral label
 * "Workbench" instead of a raw id or another version's name.
 */
export function WorkbenchSessionBar({ bot }: { bot: { id: string; threadId: string } }) {
  const { state } = useStore();
  const catalog = useSyncExternalStore(subscribeWorkbenchCatalog, workbenchCatalogSnapshot, workbenchCatalogSnapshot);
  const current = state.bots.find((candidate) => candidate.id === bot.id);
  const threadId = current?.switchingTo ?? current?.threadId ?? bot.threadId;
  const raw = current?.tasks?.find((task) => task.threadId === threadId)?.workbench;
  const parsed = raw === undefined ? null : parseWorkbenchBinding(raw);
  const binding = parsed?.ok ? parsed.binding : null;
  // Only a confirmed ready snapshot can name the active version. Loading, refreshing or failed
  // catalogs keep the neutral label; they never lend a stale or bundled name to a bound task.
  const confirmed = catalog.status === "ready" && !catalog.refreshing;
  const active = binding && confirmed
    ? catalog.entries.find((entry) => entry.manifest.id === binding.workbenchId && entry.manifest.version === binding.workbenchVersion)
    : undefined;
  const workbenchName = binding && active ? workbenchForDisplay(active.manifest, active.origin).name : null;
  const hasBinding = binding !== null;
  const workbenchId = binding?.workbenchId;
  useEffect(() => {
    // Bound conversations ask the host for the catalog once so an active version can be named; the
    // shared store reuses a ready answer and ordinary conversations trigger nothing.
    if (hasBinding && workbenchId && catalog.status === "idle") void loadWorkbenchCatalog();
  }, [hasBinding, workbenchId, catalog.status]);
  if (!binding) return null;
  const tools = binding.tools.map(workbenchToolShortName);
  return (
    <div
      data-workbench-session={binding.workbenchId}
      data-workbench-bound="host"
      data-workbench-session-name={workbenchName ?? ""}
      role="status"
      aria-label={t("workbench.session.aria")}
      className="pointer-events-auto mx-auto mb-1.5 flex w-full max-w-[860px] flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-hairline/40 bg-card px-3 py-2 text-[12px] text-ink-secondary shadow-sm"
    >
      <span className="flex items-center gap-1.5 font-medium text-ink">
        <LayoutGrid size={13} aria-hidden="true" className="text-accent" />
        {workbenchName ? `${t("workbench.session.label")} · ${workbenchName}` : t("workbench.session.label")}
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
