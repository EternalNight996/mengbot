// Local project book for official workbenches.
//
// A project is an organization record only: it points at real host-bound bot/thread tasks and never owns
// their messages or media. The book lives in DATA_DIR/workbench-projects.json and is deliberately separate
// from bots.json (TaskRecord.projectId belongs to the assistant-folder feature and must not be reused).
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { writeFileAtomic } from "../atomic.ts";

export const WORKBENCH_PROJECTS_SCHEMA_VERSION = 1;
export const WORKBENCH_PROJECTS_FILE = "workbench-projects.json";
export const MAX_WORKBENCH_PROJECT_NAME = 80;
export const MAX_PROJECTS_PER_WORKBENCH = 50;
export const MAX_SESSIONS_PER_PROJECT = 100;

export interface WorkbenchProjectSession {
  botId: string;
  threadId: string;
  addedAt: number;
}

export interface WorkbenchProjectRecord {
  id: string;
  workbenchId: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  sessions: WorkbenchProjectSession[];
}

export interface WorkbenchProjectsDocument {
  schemaVersion: typeof WORKBENCH_PROJECTS_SCHEMA_VERSION;
  projects: WorkbenchProjectRecord[];
}

/**
 * Optional structural liveness supplied by the host route. `projectWorkbenchId` is the workbench
 * that owns the project being checked or cleaned — never the workbench of whichever request happens
 * to trigger cleanup. Members for which `isLive` is false (deleted/archived task, missing bot,
 * binding from another workbench) do not count against the 100-member limit or conflict with a new
 * membership. They are pruned only as part of a successful add; viewer-invisible but structurally
 * live members are deliberately retained and still count.
 */
export interface WorkbenchSessionPolicy {
  isLive?: (session: WorkbenchProjectSession, projectWorkbenchId: string) => boolean;
}

export type WorkbenchProjectErrorCode =
  | "project_name_invalid"
  | "project_not_found"
  | "project_limit"
  | "session_invalid"
  | "session_limit"
  | "session_other_project"
  | "projects_corrupt"
  | "projects_write_failed";

/** A refusal from the project book. The route layer maps these codes to HTTP responses. */
export class WorkbenchProjectError extends Error {
  readonly code: WorkbenchProjectErrorCode;
  constructor(code: WorkbenchProjectErrorCode, message: string) {
    super(message);
    this.name = "WorkbenchProjectError";
    this.code = code;
  }
}

// oxlint-disable-next-line no-control-regex -- deliberately rejects C0/C1 control characters in user-entered names
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const PROJECT_ID = /^[A-Za-z0-9_-]{8,80}$/;
const opaqueId = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 200 && !CONTROL.test(value);

function plainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(value);
  return actual.length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function timestamp(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

/** Names are trimmed, 1..80 user-perceived characters, and never contain control characters. */
export function normalizeWorkbenchProjectName(value: unknown): string {
  if (typeof value !== "string") {
    throw new WorkbenchProjectError("project_name_invalid", "Project name must be a string.");
  }
  const name = value.trim();
  if (!name) throw new WorkbenchProjectError("project_name_invalid", "Project name cannot be empty.");
  if (CONTROL.test(name)) throw new WorkbenchProjectError("project_name_invalid", "Project name cannot contain control characters.");
  if (Array.from(name).length > MAX_WORKBENCH_PROJECT_NAME) {
    throw new WorkbenchProjectError("project_name_invalid", `Project name cannot be longer than ${MAX_WORKBENCH_PROJECT_NAME} characters.`);
  }
  return name;
}

function corrupt(detail: string): never {
  throw new WorkbenchProjectError(
    "projects_corrupt",
    `The workbench projects file is unreadable (${detail}). It was left unchanged; repair or move it before managing projects.`,
  );
}

function parseSession(value: unknown, label: string): WorkbenchProjectSession {
  if (!plainRecord(value) || !exactKeys(value, ["botId", "threadId", "addedAt"])) corrupt(`${label} has an invalid session shape`);
  if (!opaqueId(value.botId) || !opaqueId(value.threadId) || !timestamp(value.addedAt)) corrupt(`${label} has an invalid session`);
  return { botId: value.botId, threadId: value.threadId, addedAt: value.addedAt };
}

function parseProject(value: unknown, index: number): WorkbenchProjectRecord {
  const label = `project ${index + 1}`;
  if (!plainRecord(value) || !exactKeys(value, ["id", "workbenchId", "name", "createdAt", "updatedAt", "sessions"])) corrupt(`${label} has an invalid shape`);
  if (typeof value.id !== "string" || !PROJECT_ID.test(value.id)) corrupt(`${label} has an invalid id`);
  if (!opaqueId(value.workbenchId)) corrupt(`${label} has an invalid workbench id`);
  let name: string;
  try {
    name = normalizeWorkbenchProjectName(value.name);
  } catch {
    corrupt(`${label} has an invalid name`);
  }
  if (!timestamp(value.createdAt) || !timestamp(value.updatedAt) || !Array.isArray(value.sessions)) corrupt(`${label} has invalid metadata`);
  if (value.sessions.length > MAX_SESSIONS_PER_PROJECT) corrupt(`${label} has too many sessions`);
  const sessions = value.sessions.map((session, sessionIndex) => parseSession(session, `${label} session ${sessionIndex + 1}`));
  return { id: value.id, workbenchId: value.workbenchId, name, createdAt: value.createdAt, updatedAt: value.updatedAt, sessions };
}

/** Strict, whole-file validation. Any doubt is a controlled corruption error, never an empty book. */
export function parseWorkbenchProjects(raw: unknown): WorkbenchProjectsDocument {
  if (!plainRecord(raw) || !exactKeys(raw, ["schemaVersion", "projects"])) corrupt("root shape is not recognised");
  if (raw.schemaVersion !== WORKBENCH_PROJECTS_SCHEMA_VERSION) corrupt(`unsupported schemaVersion ${String(raw.schemaVersion)}`);
  if (!Array.isArray(raw.projects)) corrupt("projects is not an array");
  const projects = raw.projects.map((project, index) => parseProject(project, index));
  const ids = new Set<string>();
  const sessionKeys = new Set<string>();
  const counts = new Map<string, number>();
  for (const project of projects) {
    if (ids.has(project.id)) corrupt("duplicate project id");
    ids.add(project.id);
    const count = (counts.get(project.workbenchId) ?? 0) + 1;
    if (count > MAX_PROJECTS_PER_WORKBENCH) corrupt("too many projects in one workbench");
    counts.set(project.workbenchId, count);
    for (const session of project.sessions) {
      const key = `${session.botId}\u0000${session.threadId}`;
      if (sessionKeys.has(key)) corrupt("the same session appears more than once");
      sessionKeys.add(key);
    }
  }
  return { schemaVersion: WORKBENCH_PROJECTS_SCHEMA_VERSION, projects };
}

function cloneProject(project: WorkbenchProjectRecord): WorkbenchProjectRecord {
  return { ...project, sessions: project.sessions.map((session) => ({ ...session })) };
}

/**
 * Synchronous single-process project book. Every mutation re-reads and strictly validates the file before
 * writing the complete next document through atomic rename. A corrupt book therefore blocks all writes
 * and stays byte-for-byte untouched; it is never mistaken for an empty book and overwritten.
 */
export class WorkbenchProjectsStore {
  readonly path: string;
  private readonly dataDir: string;
  private readonly now: () => number;

  constructor(dataDir: string, now: () => number = Date.now) {
    this.dataDir = dataDir;
    this.path = join(dataDir, WORKBENCH_PROJECTS_FILE);
    this.now = now;
  }

  /** A missing file is an empty book. A present but unreadable/invalid file throws projects_corrupt. */
  read(): WorkbenchProjectsDocument {
    let text: string;
    try {
      if (!existsSync(this.path)) return { schemaVersion: WORKBENCH_PROJECTS_SCHEMA_VERSION, projects: [] };
      text = readFileSync(this.path, "utf8");
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code === "ENOENT") return { schemaVersion: WORKBENCH_PROJECTS_SCHEMA_VERSION, projects: [] };
      // Filesystem error details can contain the absolute DATA_DIR path; log them only on the host.
      console.error("[workbench projects] could not read the project book:", error);
      throw new WorkbenchProjectError("projects_corrupt", "The workbench projects file could not be read. It was left unchanged; check the host logs or repair the file.");
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      corrupt("not valid JSON");
    }
    return parseWorkbenchProjects(parsed);
  }

  listForWorkbench(workbenchId: string): WorkbenchProjectRecord[] {
    return this.read().projects.filter((project) => project.workbenchId === workbenchId).map(cloneProject);
  }

  get(workbenchId: string, projectId: string): WorkbenchProjectRecord | null {
    const project = this.read().projects.find((candidate) => candidate.id === projectId && candidate.workbenchId === workbenchId);
    return project ? cloneProject(project) : null;
  }

  /** The project (in any workbench) already naming this session, or null. */
  projectForSession(botId: string, threadId: string): WorkbenchProjectRecord | null {
    const project = this.read().projects.find((candidate) => candidate.sessions.some((session) => session.botId === botId && session.threadId === threadId));
    return project ? cloneProject(project) : null;
  }

  create(workbenchId: string, nameInput: unknown): WorkbenchProjectRecord {
    if (!opaqueId(workbenchId)) throw new WorkbenchProjectError("projects_corrupt", "A valid workbench id is required.");
    const name = normalizeWorkbenchProjectName(nameInput);
    const document = this.read();
    if (document.projects.filter((project) => project.workbenchId === workbenchId).length >= MAX_PROJECTS_PER_WORKBENCH) {
      throw new WorkbenchProjectError("project_limit", `A workbench can hold at most ${MAX_PROJECTS_PER_WORKBENCH} projects.`);
    }
    let id = `prj_${randomUUID()}`;
    while (document.projects.some((project) => project.id === id)) id = `prj_${randomUUID()}`;
    const at = this.now();
    const project: WorkbenchProjectRecord = { id, workbenchId, name, createdAt: at, updatedAt: at, sessions: [] };
    document.projects.push(project);
    this.write(document);
    return cloneProject(project);
  }

  rename(workbenchId: string, projectId: string, nameInput: unknown): WorkbenchProjectRecord {
    const name = normalizeWorkbenchProjectName(nameInput);
    const document = this.read();
    const project = this.requireProject(document, workbenchId, projectId);
    if (project.name !== name) {
      project.name = name;
      project.updatedAt = this.now();
      this.write(document);
    }
    return cloneProject(project);
  }

  /** Removes only the organization record. The referenced tasks, messages and attachments are untouched. */
  remove(workbenchId: string, projectId: string): WorkbenchProjectRecord {
    const document = this.read();
    const index = document.projects.findIndex((project) => project.id === projectId && project.workbenchId === workbenchId);
    if (index < 0) throw new WorkbenchProjectError("project_not_found", "No such project exists in this workbench.");
    const [removed] = document.projects.splice(index, 1);
    this.write(document);
    return cloneProject(removed!);
  }

  /**
   * Checks whether a session can be added without writing. Pass `undefined` as threadId for a task that
   * is about to be created: its fresh thread id cannot collide with an existing membership or consume a slot.
   */
  checkAddSession(workbenchId: string, projectId: string, botId: string, threadId?: string, policy: WorkbenchSessionPolicy = {}): "add" | "unchanged" {
    if (!opaqueId(botId) || (threadId !== undefined && !opaqueId(threadId))) {
      throw new WorkbenchProjectError("session_invalid", "A valid botId and threadId are required.");
    }
    const document = this.read();
    const project = this.requireProject(document, workbenchId, projectId);
    const isLive = policy.isLive ?? (() => true);
    const liveCount = project.sessions.filter((session) => isLive(session, project.workbenchId)).length;
    if (threadId !== undefined) {
      const existing = document.projects.find((candidate) => candidate.sessions.some((session) =>
        isLive(session, candidate.workbenchId) && session.botId === botId && session.threadId === threadId));
      if (existing && existing.id !== project.id) {
        throw new WorkbenchProjectError("session_other_project", "This conversation already belongs to another project; it was not moved.");
      }
      if (existing) return "unchanged";
    }
    if (liveCount >= MAX_SESSIONS_PER_PROJECT) {
      throw new WorkbenchProjectError("session_limit", `A project can hold at most ${MAX_SESSIONS_PER_PROJECT} conversations.`);
    }
    return "add";
  }

  /**
   * Idempotent within one project; refuses to steal a session already in another project (409 at the
   * route). With a liveness policy, structurally dead members are pruned from the document in the
   * same atomic write before the new member is appended; viewer visibility is never consulted here.
   */
  addSession(workbenchId: string, projectId: string, input: { botId: string; threadId: string }, policy: WorkbenchSessionPolicy = {}): { project: WorkbenchProjectRecord; added: boolean } {
    const intent = this.checkAddSession(workbenchId, projectId, input?.botId, input?.threadId, policy);
    const document = this.read();
    let project = this.requireProject(document, workbenchId, projectId);
    if (intent === "unchanged") return { project: cloneProject(project), added: false };
    if (policy.isLive) {
      const isLive = policy.isLive;
      // Each project is validated against its own workbench. A request adding to WB1 must never
      // judge (and clear) WB2's valid members with WB1's binding rules.
      for (const candidate of document.projects) {
        candidate.sessions = candidate.sessions.filter((session) => isLive(session, candidate.workbenchId));
      }
      project = this.requireProject(document, workbenchId, projectId);
    }
    const at = this.now();
    project.sessions.push({ botId: input.botId, threadId: input.threadId, addedAt: at });
    project.updatedAt = at;
    this.write(document);
    return { project: cloneProject(project), added: true };
  }

  /** Removes the membership only. Idempotent when the session is not in the project. */
  removeSession(workbenchId: string, projectId: string, botId: string, threadId: string): { project: WorkbenchProjectRecord; removed: boolean } {
    if (!opaqueId(botId) || !opaqueId(threadId)) throw new WorkbenchProjectError("session_invalid", "A valid botId and threadId are required.");
    const document = this.read();
    const project = this.requireProject(document, workbenchId, projectId);
    const before = project.sessions.length;
    project.sessions = project.sessions.filter((session) => session.botId !== botId || session.threadId !== threadId);
    const removed = project.sessions.length !== before;
    if (removed) {
      project.updatedAt = this.now();
      this.write(document);
    }
    return { project: cloneProject(project), removed };
  }

  private requireProject(document: WorkbenchProjectsDocument, workbenchId: string, projectId: string): WorkbenchProjectRecord {
    const project = document.projects.find((candidate) => candidate.id === projectId && candidate.workbenchId === workbenchId);
    if (!project) throw new WorkbenchProjectError("project_not_found", "No such project exists in this workbench.");
    return project;
  }

  private write(document: WorkbenchProjectsDocument): void {
    // Validate what we are about to write with the same strict parser readers use.
    const checked = parseWorkbenchProjects(document);
    try {
      mkdirSync(this.dataDir, { recursive: true });
      writeFileAtomic(this.path, `${JSON.stringify(checked, null, 2)}\n`, { mode: 0o600 });
    } catch (error) {
      // ENOSPC/EACCES messages often embed the attachment/project path; never copy them into the API body.
      console.error("[workbench projects] could not write the project book:", error);
      throw new WorkbenchProjectError("projects_write_failed", "The workbench projects file could not be saved. Check host storage permissions or free space, then try again.");
    }
  }
}
