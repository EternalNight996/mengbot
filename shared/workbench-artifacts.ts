// Shared contract for the Coding and Video workflow workbenches: read-only summaries of the artifacts the
// assistant writes under DATA_DIR/task-workspaces/<botId>/<threadId>/{coding,video-workflows}/<slug>/.
// Stages have no database state: a stage is done when its artifact exists on disk.

export const CODING_STAGES = ["requirement", "spec", "plan", "implement", "verify", "delivery"] as const;
export type CodingStageId = (typeof CODING_STAGES)[number];

export const VIDEO_WORKFLOW_STAGES = ["topic", "script", "assets", "voice", "assembly", "export"] as const;
export type VideoWorkflowStageId = (typeof VIDEO_WORKFLOW_STAGES)[number];

export interface CodingTaskSummary {
  /** `${botId}/${threadId}/${slug}` — stable key for the recent list. */
  id: string;
  botId: string;
  threadId: string;
  slug: string;
  title: string;
  /** Optional project name / path recorded in the task's meta.json. */
  project?: string;
  branch?: string;
  engine?: string;
  completedStages: CodingStageId[];
  artifactCount: number;
  updatedAt: number;
}

export interface VideoWorkflowProjectSummary {
  /** `${botId}/${threadId}/${slug}` — stable key for the recent list. */
  id: string;
  botId: string;
  threadId: string;
  slug: string;
  title: string;
  /** Template id written in project.json (talking-head / marketing / short-drama / commentary / image-to-video). */
  template?: string;
  completedStages: VideoWorkflowStageId[];
  artifactCount: number;
  updatedAt: number;
}

export interface CodingTasksResponse {
  tasks: CodingTaskSummary[];
}

export interface VideoWorkflowProjectsResponse {
  projects: VideoWorkflowProjectSummary[];
}

/** Shared route paths so the renderer and the server tests cannot drift. */
export const CODING_TASKS_ROUTE = "/api/coding-dev/tasks";
export const VIDEO_WORKFLOW_PROJECTS_ROUTE = "/api/video-workflows/projects";
