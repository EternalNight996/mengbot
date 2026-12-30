// Home of the built-in Coding workbench: task templates, six-stage flow, developer tools and recent tasks.
// Picking anything here only hands a prompt and skill references to the page, which stages them in the
// shared composer — nothing runs or sends before the person presses Send.
import { useState, type KeyboardEvent } from "react";
import { Code2, Loader2, RefreshCw } from "lucide-react";

import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import type { CodingTaskSummary } from "../../../shared/workbench-artifacts.ts";
import {
  CODING_STAGES_UI, CODING_TEMPLATES, CODING_TOOLS,
  type CodingStage, type CodingTemplate, type CodingTemplateId, type CodingTool,
} from "./catalog";

function formatWhen(at: number): string {
  try {
    return new Intl.DateTimeFormat(undefined, { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(at));
  } catch { return ""; }
}

export interface CodingDevHomeProps {
  tasks: readonly CodingTaskSummary[];
  tasksLoading: boolean;
  tasksError: string | null;
  refreshTasks: () => void;
  onSelectTemplate: (template: CodingTemplate) => void;
  onSelectStage: (stage: CodingStage) => void;
  onSelectTool: (tool: CodingTool) => void;
  onOpenTask: (task: CodingTaskSummary) => void;
}

export function CodingDevHome({
  tasks, tasksLoading, tasksError, refreshTasks, onSelectTemplate, onSelectStage, onSelectTool, onOpenTask,
}: CodingDevHomeProps) {
  const [template, setTemplate] = useState<CodingTemplateId>("feature");
  const selectedTemplate = CODING_TEMPLATES.find((item) => item.id === template) ?? CODING_TEMPLATES[0]!;

  const pickTemplate = (item: CodingTemplate) => {
    setTemplate(item.id);
    onSelectTemplate(item);
  };

  const onTabsKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const index = CODING_TEMPLATES.findIndex((item) => item.id === template);
    const next = CODING_TEMPLATES[(index + (event.key === "ArrowRight" ? 1 : CODING_TEMPLATES.length - 1)) % CODING_TEMPLATES.length]!;
    setTemplate(next.id);
    onSelectTemplate(next);
    event.currentTarget.querySelector<HTMLButtonElement>('[data-coding-template="' + next.id + '"]')?.focus();
  };

  return (
    <div data-coding-dev-home="" className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[1240px] px-4 pb-[168px] pt-6 sm:px-8 sm:pt-8 lg:px-12">
        <header className="flex flex-col items-center text-center">
          <div className="flex items-center gap-3 sm:gap-3.5">
            <span
              aria-hidden="true"
              className="flex size-11 shrink-0 items-center justify-center rounded-full text-[#062033] shadow-[0_6px_24px_rgba(56,189,248,0.28)] sm:size-12"
              style={{ background: "linear-gradient(135deg,#7dd3fc,#38bdf8)" }}
            >
              <Code2 size={23} strokeWidth={2.1} />
            </span>
            <h1 data-coding-dev-title="" className="text-[22px] font-bold leading-tight tracking-[0.3px] text-[#f3f4f6] sm:text-[27px]">
              {t("codingDev.title")}
            </h1>
          </div>
          <p className="mt-2 text-[12.5px] leading-relaxed text-[#8f96a0]">{t("codingDev.subtitle")}</p>
        </header>

        <section className="mt-6 sm:mt-7" aria-labelledby="coding-templates-title">
          <p id="coding-templates-title" className="text-[14px] font-medium text-[#e7e9ed]">{t("codingDev.templates.question")}</p>
          <div
            role="tablist"
            aria-label={t("codingDev.section.templates")}
            onKeyDown={onTabsKeyDown}
            className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3"
          >
            {CODING_TEMPLATES.map((item) => {
              const selected = item.id === template;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  id={"coding-template-" + item.id}
                  aria-selected={selected}
                  data-coding-template={item.id}
                  onClick={() => pickTemplate(item)}
                  className={
                    "flex flex-col rounded-xl border px-3.5 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38bdf8] " +
                    (selected ? "border-[#38bdf8]/60 bg-[#132230]" : "border-[#22252b] bg-[#14161a] hover:border-[#30353d] hover:bg-[#181b20]")
                  }
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-[13.5px] font-semibold text-[#eef0f3]">{t(item.nameKey)}</span>
                    <span className="shrink-0 rounded-full bg-[#8b5cf6]/20 px-2 py-px text-[10px] font-medium text-[#c4b5fd]">
                      {t("codingDev.template.skills", { count: String(item.refs.length) })}
                    </span>
                  </span>
                  <span className="mt-1 text-[12px] leading-relaxed text-[#9aa3ae]">{t(item.descKey)}</span>
                  <span className="mt-2 truncate text-[11px] text-[#7f8791]">{t(item.outputKey)}</span>
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[11.5px] text-[#7f8791]" data-coding-selected-template={selectedTemplate.id}>
            {t("codingDev.template.selected", { name: t(selectedTemplate.nameKey) })}
          </p>
        </section>

        <section className="mt-5" aria-labelledby="coding-flow-title">
          <h2 id="coding-flow-title" className="text-[15px] font-semibold text-[#f0f2f5]">{t("codingDev.section.flow")}</h2>
          <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
            {CODING_STAGES_UI.map((stage, index) => (
              <button
                key={stage.id}
                type="button"
                data-coding-stage={stage.id}
                onClick={() => onSelectStage(stage)}
                className="flex flex-col rounded-xl border border-[#22252b] bg-[#14161a] px-3 py-2.5 text-left transition-colors hover:border-[#30353d] hover:bg-[#181b20] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38bdf8]"
              >
                <span className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[#eef0f3]">
                  <span aria-hidden="true" className="grid size-[18px] shrink-0 place-items-center rounded-full bg-[#1d2635] text-[10.5px] font-bold text-[#7dd3fc]">{index + 1}</span>
                  <span className="truncate">{t(stage.nameKey)}</span>
                </span>
                <span className="mt-1 text-[11px] leading-4 text-[#7f8791]">{t(stage.hintKey)}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="mt-5" aria-labelledby="coding-tools-title">
          <h2 id="coding-tools-title" className="text-[15px] font-semibold text-[#f0f2f5]">{t("codingDev.section.tools")}</h2>
          <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {CODING_TOOLS.map((tool) => (
              <button
                key={tool.id}
                type="button"
                data-coding-tool={tool.id}
                onClick={() => onSelectTool(tool)}
                className="flex flex-col rounded-xl border border-[#22252b] bg-[#14161a] px-3.5 py-3 text-left transition-colors hover:border-[#30353d] hover:bg-[#181b20] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38bdf8]"
              >
                <span className="text-[13px] font-semibold text-[#eef0f3]">{t(tool.nameKey)}</span>
                <span className="mt-1 text-[11.5px] leading-relaxed text-[#7f8791]">{t(tool.descKey)}</span>
              </button>
            ))}
          </div>
        </section>

        <section data-coding-recent="" className="mt-7" aria-labelledby="coding-recent-title">
          <div className="flex items-center justify-between gap-3">
            <h2 id="coding-recent-title" className="text-[15px] font-semibold text-[#f0f2f5]">{t("codingDev.section.recent")}</h2>
            <button
              type="button"
              data-coding-recent-refresh=""
              onClick={refreshTasks}
              disabled={tasksLoading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#262a31] px-2.5 py-1 text-[12px] text-[#a5abb4] transition-colors hover:border-[#343a44] hover:text-[#e6e8ec] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38bdf8]"
            >
              {tasksLoading ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={12} aria-hidden="true" />}
              {t("workbench.recent.refresh")}
            </button>
          </div>
          {tasksError && (
            <div role="alert" data-coding-recent-error="" className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-[12.5px] text-rose-200">
              <span>{t("workbench.recent.error", { message: tasksError })}</span>
              <button type="button" data-coding-recent-retry="" onClick={refreshTasks} className="rounded-lg border border-rose-400/30 px-2.5 py-1 text-[12px] font-medium hover:bg-rose-500/15">
                {t("workbench.recent.retry")}
              </button>
            </div>
          )}
          {tasksLoading && tasks.length === 0 && !tasksError && (
            <p role="status" data-coding-recent-loading="" className="mt-2.5 flex items-center gap-2 text-[12.5px] text-[#8f96a0]">
              <Loader2 size={14} className="animate-spin" aria-hidden="true" />{t("workbench.recent.loading")}
            </p>
          )}
          {!tasksLoading && !tasksError && tasks.length === 0 && (
            <p data-coding-recent-empty="" className="mt-2.5 rounded-xl border border-dashed border-[#262a31] bg-[#101215]/60 px-4 py-3.5 text-[12.5px] leading-relaxed text-[#8b929c]">
              {t("codingDev.recent.empty")}
            </p>
          )}
          {tasks.length > 0 && (
            <ul className="mt-2.5 grid gap-2 sm:grid-cols-2">
              {tasks.slice(0, 8).map((task) => (
                <li key={task.id}>
                  <button
                    type="button"
                    data-coding-recent-item={task.id}
                    onClick={() => onOpenTask(task)}
                    aria-label={t("workbench.recent.openAria", { title: task.title })}
                    className="flex w-full items-center gap-3 rounded-xl border border-[#22252b] bg-[#14161a] px-3.5 py-2.5 text-left transition-colors hover:border-[#30353d] hover:bg-[#181b20] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38bdf8]"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-[13px] font-semibold text-[#eef0f3]">{task.title}</span>
                        <span className="shrink-0 rounded-full bg-sky-500/15 px-2 py-px text-[10.5px] font-medium text-sky-300">
                          {t("workbench.recent.meta", { done: String(task.completedStages.length), total: String(CODING_STAGES_UI.length), count: String(task.artifactCount) })}
                        </span>
                      </span>
                      <span className="mt-0.5 block truncate text-[11.5px] text-[#868d97]">
                        {[task.project, task.branch, task.engine].filter(Boolean).join(" · ")}{" "}{formatWhen(task.updatedAt)}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

/** Re-exported for tests that need the locale key list without importing i18n. */
export type CodingDevLocaleKey = Extract<LocaleKey, `codingDev.${string}`>;
