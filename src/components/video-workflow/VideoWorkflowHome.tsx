// Home of the built-in Video workflow workbench: video templates, six-stage pipeline, pro apps and recent
// projects. Picking anything only stages a prompt and reference chips in the shared composer; sending is manual.
import { useState, type KeyboardEvent } from "react";
import { ArrowRight, Loader2, RefreshCw, Workflow } from "lucide-react";

import { t } from "@/lib/i18n";
import type { VideoWorkflowProjectSummary } from "../../../shared/workbench-artifacts.ts";
import {
  VIDEO_WORKFLOW_APPS, VIDEO_WORKFLOW_STAGES_UI, VIDEO_WORKFLOW_TEMPLATES,
  type VideoWorkflowApp, type VideoWorkflowStage, type VideoWorkflowTemplate, type VideoWorkflowTemplateId,
} from "./catalog";

function formatWhen(at: number): string {
  try {
    return new Intl.DateTimeFormat(undefined, { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(at));
  } catch { return ""; }
}

export type SkillAvailability = "installed" | "missing" | "unknown";

export interface VideoWorkflowHomeProps {
  projects: readonly VideoWorkflowProjectSummary[];
  projectsLoading: boolean;
  projectsError: string | null;
  refreshProjects: () => void;
  enabledSkills: readonly string[] | null;
  skillsLoading: boolean;
  onSelectTemplate: (template: VideoWorkflowTemplate) => void;
  onSelectStage: (stage: VideoWorkflowStage, template: VideoWorkflowTemplate) => void;
  onSelectApp: (app: VideoWorkflowApp) => void;
  onOpenProject: (project: VideoWorkflowProjectSummary) => void;
  onGoAssembly: () => void;
}

export function VideoWorkflowHome({
  projects, projectsLoading, projectsError, refreshProjects, enabledSkills, skillsLoading,
  onSelectTemplate, onSelectStage, onSelectApp, onOpenProject, onGoAssembly,
}: VideoWorkflowHomeProps) {
  const [template, setTemplate] = useState<VideoWorkflowTemplateId>("talking-head");
  const selectedTemplate = VIDEO_WORKFLOW_TEMPLATES.find((item) => item.id === template) ?? VIDEO_WORKFLOW_TEMPLATES[0]!;

  const statusOf = (skill: string): SkillAvailability => {
    if (skillsLoading || enabledSkills === null) return "unknown";
    return enabledSkills.includes(skill) ? "installed" : "missing";
  };

  const pickTemplate = (item: VideoWorkflowTemplate) => {
    setTemplate(item.id);
    onSelectTemplate(item);
  };

  const onTabsKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const index = VIDEO_WORKFLOW_TEMPLATES.findIndex((item) => item.id === template);
    const next = VIDEO_WORKFLOW_TEMPLATES[(index + (event.key === "ArrowRight" ? 1 : VIDEO_WORKFLOW_TEMPLATES.length - 1)) % VIDEO_WORKFLOW_TEMPLATES.length]!;
    setTemplate(next.id);
    onSelectTemplate(next);
    event.currentTarget.querySelector<HTMLButtonElement>('[data-video-workflow-template="' + next.id + '"]')?.focus();
  };

  return (
    <div data-video-workflow-home="" className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[1240px] px-4 pb-[168px] pt-6 sm:px-8 sm:pt-8 lg:px-12">
        <header className="flex flex-col items-center text-center">
          <div className="flex items-center gap-3 sm:gap-3.5">
            <span
              aria-hidden="true"
              className="flex size-11 shrink-0 items-center justify-center rounded-full text-[#1c1033] shadow-[0_6px_24px_rgba(167,139,250,0.28)] sm:size-12"
              style={{ background: "linear-gradient(135deg,#c4b5fd,#a78bfa)" }}
            >
              <Workflow size={23} strokeWidth={2.1} />
            </span>
            <h1 data-video-workflow-title="" className="text-[22px] font-bold leading-tight tracking-[0.3px] text-[#f3f4f6] sm:text-[27px]">
              {t("videoWorkflow.title")}
            </h1>
          </div>
          <p className="mt-2 text-[12.5px] leading-relaxed text-[#8f96a0]">{t("videoWorkflow.subtitle")}</p>
        </header>

        <section className="mt-6 sm:mt-7" aria-labelledby="video-workflow-templates-title">
          <p id="video-workflow-templates-title" className="text-[14px] font-medium text-[#e7e9ed]">{t("videoWorkflow.templates.question")}</p>
          <div
            role="tablist"
            aria-label={t("videoWorkflow.section.templates")}
            onKeyDown={onTabsKeyDown}
            className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3"
          >
            {VIDEO_WORKFLOW_TEMPLATES.map((item) => {
              const selected = item.id === template;
              const status = statusOf(item.skill);
              const statusTone = status === "installed" ? "bg-emerald-500/15 text-emerald-300" : status === "missing" ? "bg-amber-500/15 text-amber-300" : "bg-slate-500/20 text-slate-300";
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  id={"video-workflow-template-" + item.id}
                  aria-selected={selected}
                  data-video-workflow-template={item.id}
                  data-video-workflow-skill={item.skill}
                  data-video-workflow-skill-status={status}
                  onClick={() => pickTemplate(item)}
                  className={
                    "flex flex-col rounded-xl border px-3.5 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a78bfa] " +
                    (selected ? "border-[#a78bfa]/60 bg-[#1c1830]" : "border-[#22252b] bg-[#14161a] hover:border-[#30353d] hover:bg-[#181b20]")
                  }
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-[13.5px] font-semibold text-[#eef0f3]">{t(item.nameKey)}</span>
                    <span data-video-workflow-skill-badge={item.skill} className={"shrink-0 rounded-full px-2 py-px text-[10px] font-medium " + statusTone}>
                      {t(status === "installed" ? "videoWorkflow.status.installed" : status === "missing" ? "videoWorkflow.status.missing" : "videoWorkflow.status.unknown")}
                    </span>
                  </span>
                  <span className="mt-1 text-[12px] leading-relaxed text-[#9aa3ae]">{t(item.descKey)}</span>
                  <span className="mt-2 truncate text-[11px] text-[#7f8791]">{t(item.inputKey)}</span>
                  <span className="mt-0.5 truncate text-[11px] text-[#7f8791]">{t(item.outputKey)}</span>
                  <span className="mt-1.5 truncate text-[10.5px] text-[#a5abb4]">{t("videoWorkflow.skill.label", { name: item.skill })}</span>
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[11.5px] text-[#7f8791]" data-video-workflow-selected-template={selectedTemplate.id}>
            {t("videoWorkflow.template.selected", { name: t(selectedTemplate.nameKey) })}
          </p>
        </section>

        <section className="mt-5" aria-labelledby="video-workflow-flow-title">
          <h2 id="video-workflow-flow-title" className="text-[15px] font-semibold text-[#f0f2f5]">{t("videoWorkflow.section.flow")}</h2>
          <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
            {VIDEO_WORKFLOW_STAGES_UI.map((stage, index) => (
              <button
                key={stage.id}
                type="button"
                data-video-workflow-stage={stage.id}
                onClick={() => onSelectStage(stage, selectedTemplate)}
                className="flex flex-col rounded-xl border border-[#22252b] bg-[#14161a] px-3 py-2.5 text-left transition-colors hover:border-[#30353d] hover:bg-[#181b20] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a78bfa]"
              >
                <span className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[#eef0f3]">
                  <span aria-hidden="true" className="grid size-[18px] shrink-0 place-items-center rounded-full bg-[#241d3d] text-[10.5px] font-bold text-[#c4b5fd]">{index + 1}</span>
                  <span className="truncate">{t(stage.nameKey)}</span>
                </span>
                <span className="mt-1 text-[11px] leading-4 text-[#7f8791]">{t(stage.hintKey)}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="mt-5" aria-labelledby="video-workflow-apps-title">
          <h2 id="video-workflow-apps-title" className="text-[15px] font-semibold text-[#f0f2f5]">{t("videoWorkflow.section.apps")}</h2>
          <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {VIDEO_WORKFLOW_APPS.map((app) => (
              <button
                key={app.id}
                type="button"
                data-video-workflow-app={app.id}
                onClick={() => onSelectApp(app)}
                className="flex items-center gap-3 rounded-xl border border-[#22252b] bg-[#14161a] px-3.5 py-3 text-left transition-colors hover:border-[#30353d] hover:bg-[#181b20] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a78bfa]"
              >
                <span aria-hidden="true" className="flex size-[34px] shrink-0 items-center justify-center rounded-[9px] text-[15px] font-extrabold" style={{ background: app.glyphBackground, color: app.glyphColor }}>
                  {app.glyph}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-1 gap-y-0.5">
                    <span className="truncate text-[13px] font-semibold text-[#eef0f3]">{t(app.nameKey)}</span>
                    {app.tagKey && (
                      <span className="shrink-0 rounded-[5px] bg-[#1e3a5f] px-1.5 py-px text-[10px] font-medium text-[#7db8ff]">{t(app.tagKey)}</span>
                    )}
                  </span>
                  <span className="mt-0.5 block text-[11px] leading-4 text-[#7f8791]">{t(app.descKey)}</span>
                </span>
              </button>
            ))}
            <button
              type="button"
              data-video-assembly-link=""
              onClick={onGoAssembly}
              className="flex items-center gap-3 rounded-xl border border-[#22252b] bg-[#14161a] px-3.5 py-3 text-left transition-colors hover:border-[#30353d] hover:bg-[#181b20] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a78bfa]"
            >
              <span aria-hidden="true" className="flex size-[34px] shrink-0 items-center justify-center rounded-[9px] bg-[#1d2635] text-[#63a8ff]">
                <ArrowRight size={17} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold text-[#eef0f3]">{t("videoWorkflow.apps.goAssembly")}</span>
                <span className="mt-0.5 block text-[11px] leading-4 text-[#7f8791]">{t("videoWorkflow.apps.goAssemblyDesc")}</span>
              </span>
            </button>
          </div>
        </section>

        <section data-video-workflow-recent="" className="mt-7" aria-labelledby="video-workflow-recent-title">
          <div className="flex items-center justify-between gap-3">
            <h2 id="video-workflow-recent-title" className="text-[15px] font-semibold text-[#f0f2f5]">{t("videoWorkflow.section.recent")}</h2>
            <button
              type="button"
              data-video-workflow-recent-refresh=""
              onClick={refreshProjects}
              disabled={projectsLoading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#262a31] px-2.5 py-1 text-[12px] text-[#a5abb4] transition-colors hover:border-[#343a44] hover:text-[#e6e8ec] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a78bfa]"
            >
              {projectsLoading ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={12} aria-hidden="true" />}
              {t("workbench.recent.refresh")}
            </button>
          </div>
          {projectsError && (
            <div role="alert" data-video-workflow-recent-error="" className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-[12.5px] text-rose-200">
              <span>{t("workbench.recent.error", { message: projectsError })}</span>
              <button type="button" data-video-workflow-recent-retry="" onClick={refreshProjects} className="rounded-lg border border-rose-400/30 px-2.5 py-1 text-[12px] font-medium hover:bg-rose-500/15">
                {t("workbench.recent.retry")}
              </button>
            </div>
          )}
          {projectsLoading && projects.length === 0 && !projectsError && (
            <p role="status" data-video-workflow-recent-loading="" className="mt-2.5 flex items-center gap-2 text-[12.5px] text-[#8f96a0]">
              <Loader2 size={14} className="animate-spin" aria-hidden="true" />{t("workbench.recent.loading")}
            </p>
          )}
          {!projectsLoading && !projectsError && projects.length === 0 && (
            <p data-video-workflow-recent-empty="" className="mt-2.5 rounded-xl border border-dashed border-[#262a31] bg-[#101215]/60 px-4 py-3.5 text-[12.5px] leading-relaxed text-[#8b929c]">
              {t("videoWorkflow.recent.empty")}
            </p>
          )}
          {projects.length > 0 && (
            <ul className="mt-2.5 grid gap-2 sm:grid-cols-2">
              {projects.slice(0, 8).map((project) => {
                const matched = VIDEO_WORKFLOW_TEMPLATES.find((item) => item.id === project.template);
                return (
                  <li key={project.id}>
                    <button
                      type="button"
                      data-video-workflow-recent-item={project.id}
                      onClick={() => onOpenProject(project)}
                      aria-label={t("workbench.recent.openAria", { title: project.title })}
                      className="flex w-full items-center gap-3 rounded-xl border border-[#22252b] bg-[#14161a] px-3.5 py-2.5 text-left transition-colors hover:border-[#30353d] hover:bg-[#181b20] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a78bfa]"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="truncate text-[13px] font-semibold text-[#eef0f3]">{project.title}</span>
                          <span className="shrink-0 rounded-full bg-violet-500/15 px-2 py-px text-[10.5px] font-medium text-violet-300">
                            {t("workbench.recent.meta", { done: String(project.completedStages.length), total: String(VIDEO_WORKFLOW_STAGES_UI.length), count: String(project.artifactCount) })}
                          </span>
                        </span>
                        <span className="mt-0.5 block truncate text-[11.5px] text-[#868d97]">
                          {[matched ? t(matched.nameKey) : project.template, formatWhen(project.updatedAt)].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
