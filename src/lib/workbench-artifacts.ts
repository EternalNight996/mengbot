// Renderer client for the read-only Coding and Video workflow artifact lists.
import { api } from "@/state/store";
import {
  CODING_TASKS_ROUTE, VIDEO_WORKFLOW_PROJECTS_ROUTE,
  type CodingTaskSummary, type CodingTasksResponse, type VideoWorkflowProjectSummary, type VideoWorkflowProjectsResponse,
} from "../../shared/workbench-artifacts.ts";

const TIMEOUT_MS = 5000;

/** Recent coding tasks (newest first) scanned from task-workspaces/coding artifacts. */
export async function listCodingTasks(signal?: AbortSignal): Promise<CodingTaskSummary[]> {
  const data = await api<Partial<CodingTasksResponse>>(CODING_TASKS_ROUTE, { signal, timeoutMs: TIMEOUT_MS });
  if (!data || !Array.isArray(data.tasks)) throw new Error("Task list returned an unexpected shape.");
  return data.tasks;
}

/** Recent video workflow projects (newest first) scanned from task-workspaces/video-workflows artifacts. */
export async function listVideoWorkflowProjects(signal?: AbortSignal): Promise<VideoWorkflowProjectSummary[]> {
  const data = await api<Partial<VideoWorkflowProjectsResponse>>(VIDEO_WORKFLOW_PROJECTS_ROUTE, { signal, timeoutMs: TIMEOUT_MS });
  if (!data || !Array.isArray(data.projects)) throw new Error("Project list returned an unexpected shape.");
  return data.projects;
}
