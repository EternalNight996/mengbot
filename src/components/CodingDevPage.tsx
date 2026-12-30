// Main view of the built-in Coding workbench. It keeps the recent-task list, stages prompts and skill
// references in the shared composer (nothing auto-sends) and docks the selected sidebar bot's composer.
import { useCallback, useEffect, useState } from "react";

import { t } from "@/lib/i18n";
import { listCodingTasks } from "@/lib/workbench-artifacts";
import { useStore, type Bot } from "@/state/store";
import type { CodingTaskSummary } from "../../shared/workbench-artifacts.ts";
import { CodingDevHome } from "./coding-dev/CodingDevHome";
import {
  CODING_REFERENCES, OPEN_PROJECT_FALLBACK_PROMPT, openedProjectPrompt,
  type CodingStage, type CodingTemplate, type CodingTool,
} from "./coding-dev/catalog";
import { WorkbenchComposerDock } from "./workbench/WorkbenchComposerDock";
import { useWorkbenchComposer } from "./workbench/use-workbench-composer";

function readableError(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export function CodingDevPage({ bot }: { bot?: Bot }) {
  const { state, dispatch } = useStore();
  const { activeReferences, apply, remove, handleSent } = useWorkbenchComposer(bot, CODING_REFERENCES);
  const [tasks, setTasks] = useState<CodingTaskSummary[]>([]);
  const [tasksLoading, setTasksLoading] = useState(true);
  const [tasksError, setTasksError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadTasks = useCallback(async (): Promise<void> => {
    setTasksLoading(true);
    setTasksError(null);
    try {
      setTasks(await listCodingTasks());
    } catch (error) {
      setTasksError(readableError(error, t("workbench.recent.errorFallback")));
    } finally {
      setTasksLoading(false);
    }
  }, []);

  useEffect(() => { void loadTasks(); }, [loadTasks]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  /** Stage references and prompt in the shared composer; never sends by itself. */
  const stage = (refs: readonly string[], prompt: string): void => {
    if (!apply(refs, prompt)) setNotice(t("workbench.composer.noBot"));
  };

  const openProject = async (): Promise<void> => {
    if (!bot) { setNotice(t("workbench.composer.noBot")); return; }
    const picker = window.ogb?.pickFolder;
    if (!picker) { stage(["coding-workflow"], OPEN_PROJECT_FALLBACK_PROMPT); return; }
    try {
      const chosen = await picker(undefined);
      if (typeof chosen === "string" && chosen.trim()) stage(["coding-workflow"], openedProjectPrompt(chosen.trim()));
    } catch (error) {
      setNotice(readableError(error, t("codingDev.tool.openProject.failed")));
    }
  };

  const handleTemplate = (template: CodingTemplate): void => stage(template.refs, template.prompt);
  const handleStage = (item: CodingStage): void => stage(item.refs, item.prompt);
  const handleTool = (tool: CodingTool): void => {
    if (tool.id === "open-project") { void openProject(); return; }
    stage(tool.refs, tool.prompt ?? "");
  };

  const openTask = (task: CodingTaskSummary): void => {
    if (!state.bots.some((candidate) => candidate.id === task.botId)) { setNotice(t("workbench.recent.missingBot")); return; }
    dispatch({ type: "switchTask", botId: task.botId, threadId: task.threadId });
  };

  return (
    <div data-coding-dev="" data-coding-view="home" className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[#0b0c0e] text-[#eef0f3]">
      <CodingDevHome
        tasks={tasks}
        tasksLoading={tasksLoading}
        tasksError={tasksError}
        refreshTasks={() => { void loadTasks(); }}
        onSelectTemplate={handleTemplate}
        onSelectStage={handleStage}
        onSelectTool={handleTool}
        onOpenTask={openTask}
      />
      <WorkbenchComposerDock bot={bot} scope="coding-dev" references={activeReferences} onRemove={remove} onSent={handleSent} />
      {notice && (
        <div role="status" data-workbench-notice="" className="pointer-events-none absolute inset-x-4 bottom-20 z-30 mx-auto w-fit rounded-full border border-[#2b3038] bg-[#121417]/95 px-3 py-1.5 text-[12px] text-[#c9d1dc]">
          {notice}
        </div>
      )}
    </div>
  );
}
