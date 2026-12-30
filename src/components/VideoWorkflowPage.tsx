// Main view of the built-in Video workflow workbench. It keeps recent project summaries, the current
// assistant's enabled skills and shared composer references; external skills/connectors are staged, never installed.
import { useCallback, useEffect, useState } from "react";

import { JIANYING_SERVER_NAME } from "@/lib/jianying-mcp";
import { t } from "@/lib/i18n";
import { listVideoWorkflowProjects } from "@/lib/workbench-artifacts";
import { api, currentTaskBot, useStore, type Bot } from "@/state/store";
import type { VideoWorkflowProjectSummary } from "../../shared/workbench-artifacts.ts";
import { VideoWorkflowHome } from "./video-workflow/VideoWorkflowHome";
import {
  skillInstallPrompt, VIDEO_WORKFLOW_REFERENCES,
  type VideoWorkflowApp, type VideoWorkflowStage, type VideoWorkflowTemplate,
} from "./video-workflow/catalog";
import { WorkbenchComposerDock } from "./workbench/WorkbenchComposerDock";
import { useWorkbenchComposer } from "./workbench/use-workbench-composer";

interface BotSkillsBody {
  skills?: Array<{ name?: unknown; enabled?: unknown }>;
}

function readableError(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export function VideoWorkflowPage({ bot }: { bot?: Bot }) {
  const { state, dispatch } = useStore();
  const { activeTarget, activeReferences, apply, remove, handleSent: finishSend } = useWorkbenchComposer(bot, VIDEO_WORKFLOW_REFERENCES);
  const [projects, setProjects] = useState<VideoWorkflowProjectSummary[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [enabledSkills, setEnabledSkills] = useState<string[] | null>(null);
  const [skillsLoading, setSkillsLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const loadProjects = useCallback(async (): Promise<void> => {
    setProjectsLoading(true);
    setProjectsError(null);
    try {
      setProjects(await listVideoWorkflowProjects());
    } catch (error) {
      setProjectsError(readableError(error, t("workbench.recent.errorFallback")));
    } finally {
      setProjectsLoading(false);
    }
  }, []);

  useEffect(() => { void loadProjects(); }, [loadProjects]);

  const skillBotId = activeTarget?.id;
  const skillThreadId = activeTarget?.threadId;
  useEffect(() => {
    if (!skillBotId || !skillThreadId) { setEnabledSkills(null); setSkillsLoading(false); return; }
    let cancelled = false;
    setSkillsLoading(true);
    api<BotSkillsBody>("/api/bots/" + encodeURIComponent(skillBotId) + "/skills?threadId=" + encodeURIComponent(skillThreadId))
      .then((body) => {
        if (cancelled) return;
        const names = (Array.isArray(body?.skills) ? body.skills : [])
          .filter((skill) => skill && skill.enabled === true && typeof skill.name === "string" && skill.name)
          .map((skill) => skill.name as string);
        setEnabledSkills(names);
      })
      .catch(() => { if (!cancelled) setEnabledSkills(null); })
      .finally(() => { if (!cancelled) setSkillsLoading(false); });
    return () => { cancelled = true; };
  }, [skillBotId, skillThreadId]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const stage = (refs: readonly string[], prompt: string): void => {
    if (!apply(refs, prompt)) setNotice(t("workbench.composer.noBot"));
  };

  /** Missing primary skill for the current assistant: stage an install/verify prompt instead of pretending it runs. */
  const missingSkill = (skill: string): boolean => !skillsLoading && enabledSkills !== null && !enabledSkills.includes(skill);

  const handleTemplate = (template: VideoWorkflowTemplate): void => {
    if (missingSkill(template.skill)) { stage([], skillInstallPrompt(template.skill)); return; }
    stage(template.refs, template.prompt);
  };

  const handleStage = (item: VideoWorkflowStage, template: VideoWorkflowTemplate): void => {
    if (missingSkill(template.skill)) { stage([], skillInstallPrompt(template.skill)); return; }
    stage(template.refs, item.prompt);
  };

  const handleApp = (app: VideoWorkflowApp): void => {
    const prompt = app.prompt ?? (app.promptKey ? t(app.promptKey) : "");
    stage(app.refs, prompt);
  };

  /** Jianying needs an explicit MCP allow-list entry on a bot that has one; only grant it after the person pressed Send. */
  const handleSent = (): void => {
    if (bot && activeReferences.some((reference) => reference.id === "jianying")) {
      const target = currentTaskBot(bot);
      if (Array.isArray(target.mcpServers) && !target.mcpServers.includes(JIANYING_SERVER_NAME)) {
        dispatch({ type: "updateBot", botId: target.id, patch: { mcpServers: [...target.mcpServers, JIANYING_SERVER_NAME] } });
      }
    }
    finishSend();
  };

  const openProject = (project: VideoWorkflowProjectSummary): void => {
    if (!state.bots.some((candidate) => candidate.id === project.botId)) { setNotice(t("workbench.recent.missingBot")); return; }
    dispatch({ type: "switchTask", botId: project.botId, threadId: project.threadId });
  };

  return (
    <div data-video-workflow="" data-video-workflow-view="home" className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[#0b0c0e] text-[#eef0f3]">
      <VideoWorkflowHome
        projects={projects}
        projectsLoading={projectsLoading}
        projectsError={projectsError}
        refreshProjects={() => { void loadProjects(); }}
        enabledSkills={enabledSkills}
        skillsLoading={skillsLoading}
        onSelectTemplate={handleTemplate}
        onSelectStage={handleStage}
        onSelectApp={handleApp}
        onOpenProject={openProject}
        onGoAssembly={() => dispatch({ type: "showVideoAssembly" })}
      />
      <WorkbenchComposerDock bot={bot} scope="video-workflow" references={activeReferences} onRemove={remove} onSent={handleSent} />
      {notice && (
        <div role="status" data-workbench-notice="" className="pointer-events-none absolute inset-x-4 bottom-20 z-30 mx-auto w-fit rounded-full border border-[#2b3038] bg-[#121417]/95 px-3 py-1.5 text-[12px] text-[#c9d1dc]">
          {notice}
        </div>
      )}
    </div>
  );
}
