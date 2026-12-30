// Read-only scan of task-workspace artifacts produced by the Coding and Video workflow workbenches.
// Nothing here writes to disk or follows symlinks; only direct, pattern-checked child folder names select a project.
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import {
  CODING_STAGES, VIDEO_WORKFLOW_STAGES,
  type CodingStageId, type CodingTaskSummary, type VideoWorkflowProjectSummary, type VideoWorkflowStageId,
} from "../shared/workbench-artifacts.ts";

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
const MAX_SCAN_FILES = 500;
const MAX_META_BYTES = 16 * 1024;
const MAX_WALK_DEPTH = 3;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

interface FileTree {
  paths: Set<string>;
  files: number;
  updatedAt: number;
}

type Meta = Record<string, unknown>;

function childDirectories(dir: string, pattern: RegExp): string[] {
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  return entries
    .filter((entry) => entry.isDirectory() && !entry.isSymbolicLink() && pattern.test(entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));
}

function scanTree(root: string): FileTree {
  const state: FileTree = { paths: new Set(), files: 0, updatedAt: 0 };
  const noteTime = (file: string) => {
    try { const time = lstatSync(file).mtimeMs; if (time > state.updatedAt) state.updatedAt = time; } catch { /* vanished meanwhile */ }
  };
  const walk = (dir: string, depth: number): void => {
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (state.files >= MAX_SCAN_FILES) return;
      if (entry.isSymbolicLink()) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (depth < MAX_WALK_DEPTH) walk(full, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      state.files += 1;
      state.paths.add(relative(root, full).split(sep).join("/"));
      noteTime(full);
    }
  };
  walk(root, 0);
  noteTime(root);
  return state;
}

function readMeta(dir: string, fileName: string): Meta {
  const file = join(dir, fileName);
  try {
    const info = lstatSync(file);
    if (!info.isFile() || info.isSymbolicLink() || info.size > MAX_META_BYTES) return {};
    const data: unknown = JSON.parse(readFileSync(file, "utf8"));
    return data && typeof data === "object" && !Array.isArray(data) ? data as Meta : {};
  } catch { return {}; }
}

function textValue(value: unknown, maxChars: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxChars) : undefined;
}

function clampLimit(limit: number): number {
  if (!Number.isFinite(limit)) return DEFAULT_LIMIT;
  return Math.max(1, Math.min(MAX_LIMIT, Math.trunc(limit)));
}

function taskWorkspaces(dataDir: string): Array<{ botId: string; threadId: string; dir: string }> {
  const root = resolve(join(dataDir, "task-workspaces"));
  const found: Array<{ botId: string; threadId: string; dir: string }> = [];
  for (const botId of childDirectories(root, ID_PATTERN)) {
    const botDir = join(root, botId);
    for (const threadId of childDirectories(botDir, ID_PATTERN)) {
      found.push({ botId, threadId, dir: join(botDir, threadId) });
    }
  }
  return found;
}

function hasPrefix(paths: ReadonlySet<string>, prefix: string): boolean {
  for (const path of paths) if (path.startsWith(prefix)) return true;
  return false;
}

/** A coding stage is done when its documented artifact exists in coding/<slug>/. */
function codingStageDone(stage: CodingStageId, paths: ReadonlySet<string>): boolean {
  switch (stage) {
    case "requirement": return paths.has("brief.md");
    case "spec": return paths.has("spec.md");
    case "plan": return paths.has("plan.md") || paths.has("tasks.md");
    case "implement": return paths.has("notes.md") || paths.has("diff.patch") || paths.has("changes.md");
    case "verify": return paths.has("verification.md");
    case "delivery": return paths.has("delivery.md");
  }
}

/** A video stage is done when its documented artifact exists in video-workflows/<slug>/. */
function videoStageDone(stage: VideoWorkflowStageId, paths: ReadonlySet<string>): boolean {
  switch (stage) {
    case "topic": return paths.has("brief.md");
    case "script": return paths.has("script.md") || paths.has("storyboard.md");
    case "assets": return hasPrefix(paths, "assets/");
    case "voice": return paths.has("subtitles.srt") || paths.has("subtitles.vtt") || hasPrefix(paths, "voice/");
    case "assembly": return paths.has("assembly.md") || hasPrefix(paths, "draft/");
    case "export": return paths.has("delivery.md") || hasPrefix(paths, "export/");
  }
}

/** Recent coding tasks under <dataDir>/task-workspaces/<bot>/<thread>/coding/<slug>/, newest first. */
export function listCodingTasks(dataDir: string, limit = DEFAULT_LIMIT): CodingTaskSummary[] {
  const tasks: CodingTaskSummary[] = [];
  for (const workspace of taskWorkspaces(dataDir)) {
    for (const slug of childDirectories(join(workspace.dir, "coding"), SLUG_PATTERN)) {
      const dir = join(workspace.dir, "coding", slug);
      const tree = scanTree(dir);
      const meta = readMeta(dir, "meta.json");
      const project = textValue(meta.project, 260);
      const branch = textValue(meta.branch, 200);
      const engine = textValue(meta.engine, 80);
      tasks.push({
        id: `${workspace.botId}/${workspace.threadId}/${slug}`,
        botId: workspace.botId, threadId: workspace.threadId, slug,
        title: textValue(meta.title, 120) ?? slug,
        ...(project ? { project } : {}),
        ...(branch ? { branch } : {}),
        ...(engine ? { engine } : {}),
        completedStages: CODING_STAGES.filter((stage) => codingStageDone(stage, tree.paths)),
        artifactCount: tree.files,
        updatedAt: tree.updatedAt,
      });
    }
  }
  tasks.sort((a, b) => b.updatedAt - a.updatedAt || a.title.localeCompare(b.title));
  return tasks.slice(0, clampLimit(limit));
}

/** Recent video workflow projects under <dataDir>/task-workspaces/<bot>/<thread>/video-workflows/<slug>/, newest first. */
export function listVideoWorkflowProjects(dataDir: string, limit = DEFAULT_LIMIT): VideoWorkflowProjectSummary[] {
  const projects: VideoWorkflowProjectSummary[] = [];
  for (const workspace of taskWorkspaces(dataDir)) {
    for (const slug of childDirectories(join(workspace.dir, "video-workflows"), SLUG_PATTERN)) {
      const dir = join(workspace.dir, "video-workflows", slug);
      const tree = scanTree(dir);
      const meta = readMeta(dir, "project.json");
      const template = textValue(meta.template, 64);
      projects.push({
        id: `${workspace.botId}/${workspace.threadId}/${slug}`,
        botId: workspace.botId, threadId: workspace.threadId, slug,
        title: textValue(meta.title, 120) ?? slug,
        ...(template ? { template } : {}),
        completedStages: VIDEO_WORKFLOW_STAGES.filter((stage) => videoStageDone(stage, tree.paths)),
        artifactCount: tree.files,
        updatedAt: tree.updatedAt,
      });
    }
  }
  projects.sort((a, b) => b.updatedAt - a.updatedAt || a.title.localeCompare(b.title));
  return projects.slice(0, clampLimit(limit));
}
