import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { CODING_TASKS_ROUTE, VIDEO_WORKFLOW_PROJECTS_ROUTE } from "../shared/workbench-artifacts.ts";
import { listCodingTasks, listVideoWorkflowProjects } from "./workbench-artifacts.ts";
import { createWorkbenchArtifactRoutes } from "./routes/workbench-artifacts.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function dataDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "mb-workbench-artifacts-"));
  dirs.push(dir);
  return dir;
}
function put(root: string, rel: string, content = "x", when?: Date): void {
  const file = join(root, rel);
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, content);
  if (when) utimesSync(file, when, when);
}

describe("workbench artifact summaries", () => {
  it("derives coding task stages from the files under task-workspaces/<bot>/<thread>/coding/<slug>/", () => {
    const root = dataDir();
    put(root, "task-workspaces/bot-1/thread-1/coding/add-login/brief.md", "brief");
    put(root, "task-workspaces/bot-1/thread-1/coding/add-login/spec.md", "spec");
    put(root, "task-workspaces/bot-1/thread-1/coding/add-login/tasks.md", "tasks");
    put(root, "task-workspaces/bot-1/thread-1/coding/add-login/notes.md", "notes");
    put(root, "task-workspaces/bot-1/thread-1/coding/add-login/verification.md", "ok");
    put(root, "task-workspaces/bot-1/thread-1/coding/add-login/delivery.md", "done");
    put(root, "task-workspaces/bot-1/thread-1/coding/add-login/meta.json", JSON.stringify({ title: "Add login", project: "acme/app", branch: "feat/login", engine: "opencode" }));
    put(root, "task-workspaces/bot-1/thread-1/coding/wip/brief.md", "brief");
    // Not a lower-kebab slug: ignored rather than guessed.
    put(root, "task-workspaces/bot-1/thread-1/coding/Bad_Slug/brief.md", "brief");
    // A folder outside coding/ is not a coding task.
    put(root, "task-workspaces/bot-1/thread-1/video-workflows/not-coding/brief.md", "brief");

    const tasks = listCodingTasks(root);
    expect(tasks.map((task) => task.slug).sort()).toEqual(["add-login", "wip"]);
    const login = tasks.find((task) => task.slug === "add-login")!;
    expect(login).toMatchObject({
      id: "bot-1/thread-1/add-login", botId: "bot-1", threadId: "thread-1", title: "Add login",
      project: "acme/app", branch: "feat/login", engine: "opencode", artifactCount: 7,
      completedStages: ["requirement", "spec", "plan", "implement", "verify", "delivery"],
    });
    expect(login.updatedAt).toBeGreaterThan(0);
    const wip = tasks.find((task) => task.slug === "wip")!;
    expect(wip).toMatchObject({ title: "wip", completedStages: ["requirement"], artifactCount: 1 });
  });

  it("orders coding tasks by newest artifact first and honours the limit", () => {
    const root = dataDir();
    put(root, "task-workspaces/bot-1/thread-1/coding/older/brief.md", "x", new Date("2026-01-01T00:00:00Z"));
    put(root, "task-workspaces/bot-1/thread-2/coding/newer/brief.md", "x", new Date("2026-02-01T00:00:00Z"));
    const tasks = listCodingTasks(root, 1);
    expect(tasks.map((task) => task.slug)).toEqual(["newer"]);
    expect(listCodingTasks(join(root, "missing"))).toEqual([]);
  });

  it("derives video workflow stages from brief/script/assets/voice/assembly/export artifacts", () => {
    const root = dataDir();
    const base = "task-workspaces/bot-1/thread-1/video-workflows/launch-teaser/";
    put(root, base + "project.json", JSON.stringify({ title: "Launch teaser", template: "marketing" }));
    for (const name of ["brief.md", "script.md", "storyboard.md", "assets/shot-01.png", "voice/line-01.mp3", "subtitles.srt", "draft/timeline.json", "export/final.mp4"]) put(root, base + name);
    put(root, "task-workspaces/bot-1/thread-1/video-workflows/blank/script.md", "script only");
    put(root, "task-workspaces/bot-1/thread-1/video-workflows/bad slug/brief.md", "ignored");

    const projects = listVideoWorkflowProjects(root);
    expect(projects.map((project) => project.slug).sort()).toEqual(["blank", "launch-teaser"]);
    const teaser = projects.find((project) => project.slug === "launch-teaser")!;
    expect(teaser).toMatchObject({
      id: "bot-1/thread-1/launch-teaser", botId: "bot-1", threadId: "thread-1", title: "Launch teaser", template: "marketing",
      completedStages: ["topic", "script", "assets", "voice", "assembly", "export"],
    });
    // project.json plus the eight artifacts listed above.
    expect(teaser.artifactCount).toBe(9);
    expect(projects.find((project) => project.slug === "blank")).toMatchObject({ title: "blank", completedStages: ["script"] });
    expect(listVideoWorkflowProjects(join(root, "missing"))).toEqual([]);
  });

  it("serves GET summaries through the route, declines other methods and paths, and stays read-only", async () => {
    const root = dataDir();
    put(root, "task-workspaces/bot-1/thread-1/coding/demo/brief.md", "brief");
    put(root, "task-workspaces/bot-1/thread-1/video-workflows/demo/brief.md", "brief");
    const route = createWorkbenchArtifactRoutes({ dataDir: root });
    const call = async (path: string, method = "GET") => {
      let status = 0; let body: Record<string, unknown> | null = null;
      const ctx = {
        req: {} as never,
        res: {} as never,
        url: new URL("http://127.0.0.1" + path), path, method, auth: {} as never,
        json: ((_res: unknown, code: number, value: Record<string, unknown>) => { status = code; body = value; }) as never,
        readBody: (async () => "") as never,
      };
      const out = await route(ctx);
      return { status, body, out };
    };
    const coding = await call(CODING_TASKS_ROUTE);
    expect(coding.status).toBe(200);
    expect(coding.body).toEqual({ tasks: listCodingTasks(root) });
    const video = await call(VIDEO_WORKFLOW_PROJECTS_ROUTE);
    expect(video.status).toBe(200);
    expect(video.body).toEqual({ projects: listVideoWorkflowProjects(root) });
    const post = await call(CODING_TASKS_ROUTE, "POST");
    expect(post.status).toBe(0);
    expect(post.out).not.toBeUndefined();
    const other = await call("/api/unknown");
    expect(other.status).toBe(0);
    // Repeated listing never creates or modifies anything in the data directory.
    const before = listCodingTasks(root);
    await call(CODING_TASKS_ROUTE);
    expect(listCodingTasks(root)).toEqual(before);
  });
});
