// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiMock = vi.hoisted(() => vi.fn());

vi.mock("@/state/api", () => {
  class ApiError extends Error {
    status: number;
    body?: Record<string, unknown>;
    rawMessage?: string;
    constructor(message: string, status: number, body?: Record<string, unknown>, rawMessage?: string) {
      super(message);
      this.name = "ApiError";
      this.status = status;
      this.body = body;
      this.rawMessage = rawMessage;
    }
  }
  return { api: apiMock, ApiError };
});

async function fresh() {
  vi.resetModules();
  return import("./workbench-api");
}

const ID = "official-short-video";

beforeEach(() => {
  apiMock.mockReset();
});

describe("host preferences client", () => {
  it("loads switches from the host, shares an in-flight read and adopts the host answer", async () => {
    let release!: (value: unknown) => void;
    apiMock.mockReturnValueOnce(new Promise((resolve) => { release = resolve; }));
    const client = await fresh();
    expect(client.workbenchPrefsSnapshot()).toMatchObject({ status: "idle", enabled: {} });
    const first = client.loadWorkbenchPrefs();
    const second = client.loadWorkbenchPrefs();
    expect(client.workbenchPrefsSnapshot().status).toBe("loading");
    expect(apiMock).toHaveBeenCalledTimes(1);
    expect(apiMock).toHaveBeenCalledWith("/api/workbenches/prefs");
    release({ enabled: { [ID]: false, evil: "yes" } });
    await Promise.all([first, second]);
    expect(client.workbenchPrefsSnapshot()).toMatchObject({ status: "ready", enabled: { [ID]: false }, error: null });
    // A ready snapshot is reused without another request.
    await client.loadWorkbenchPrefs();
    expect(apiMock).toHaveBeenCalledTimes(1);
  });

  it("keeps the host unreachable state honest and recovers only after a successful forced reload", async () => {
    apiMock.mockRejectedValueOnce(new Error("offline"));
    const client = await fresh();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await client.loadWorkbenchPrefs();
      expect(client.workbenchPrefsSnapshot()).toMatchObject({ status: "error", enabled: {}, error: "offline" });
      // Nothing may be toggled while the host state is unknown.
      await expect(client.setWorkbenchEnabled(ID, false)).rejects.toThrow("not loaded from the host");
      expect(apiMock).toHaveBeenCalledTimes(1);
      apiMock.mockResolvedValueOnce({ enabled: { [ID]: true } });
      await client.loadWorkbenchPrefs(true);
      expect(client.workbenchPrefsSnapshot()).toMatchObject({ status: "ready", enabled: { [ID]: true }, error: null });
      expect(apiMock).toHaveBeenCalledTimes(2);
    } finally {
      warn.mockRestore();
    }
  });

  it("persists a switch through PUT, prevents a double submit and keeps the old value when the host refuses", async () => {
    apiMock.mockResolvedValueOnce({ enabled: { [ID]: true } });
    const client = await fresh();
    await client.loadWorkbenchPrefs();
    apiMock.mockReset();

    let rejectSave!: (error: Error) => void;
    apiMock.mockReturnValueOnce(new Promise((_resolve, reject) => { rejectSave = reject; }));
    const saving = client.setWorkbenchEnabled(ID, false);
    expect(client.workbenchPrefsSnapshot().pending[ID]).toBe(true);
    await expect(client.setWorkbenchEnabled(ID, false)).rejects.toThrow("already being saved");
    expect(apiMock).toHaveBeenCalledTimes(1);
    expect(apiMock).toHaveBeenCalledWith("/api/workbenches/prefs", { method: "PUT", body: JSON.stringify({ workbenchId: ID, enabled: false }) });
    // No optimistic flip: the switch still reads enabled until the host answers.
    expect(client.workbenchPrefsSnapshot().enabled[ID]).toBe(true);
    rejectSave(new Error("disk full"));
    await expect(saving).rejects.toThrow("disk full");
    expect(client.workbenchPrefsSnapshot()).toMatchObject({ enabled: { [ID]: true }, pending: {} });

    apiMock.mockResolvedValueOnce({ enabled: { [ID]: false } });
    await client.setWorkbenchEnabled(ID, false);
    expect(client.workbenchPrefsSnapshot()).toMatchObject({ status: "ready", enabled: { [ID]: false }, pending: {} });
  });
});

describe("host launch client", () => {
  it("sends only ids to the host and returns the bound thread", async () => {
    apiMock.mockResolvedValueOnce({ botId: "bot-1", threadId: "thread-bound", task: { threadId: "thread-bound", title: "Script" } });
    const client = await fresh();
    const opened = await client.launchWorkbenchTask({ workbenchId: ID, taskId: "script", botId: "bot-1" });
    expect(opened).toMatchObject({ botId: "bot-1", threadId: "thread-bound" });
    expect(apiMock).toHaveBeenCalledWith("/api/workbenches/tasks", {
      method: "POST",
      body: JSON.stringify({ workbenchId: ID, taskId: "script", botId: "bot-1" }),
    });
    const sent = JSON.parse((apiMock.mock.calls[0]![1] as { body: string }).body);
    expect(Object.keys(sent).sort()).toEqual(["botId", "taskId", "workbenchId"]);
    expect(JSON.stringify(sent)).not.toMatch(/role|tools|system|instructions|scope/i);
  });

  it("rejects a malformed success answer instead of pretending a task opened", async () => {
    apiMock.mockResolvedValueOnce({ ok: true });
    const client = await fresh();
    await expect(client.launchWorkbenchTask({ workbenchId: ID, taskId: "script" })).rejects.toThrow("invalid workbench launch answer");
  });

  it("reads the host preflight for the chosen assistant and normalizes each task result", async () => {
    apiMock.mockResolvedValueOnce({ tasks: {
      script: { ok: true },
      "shot-image": { ok: false, code: "tools_unavailable", error: "missing", missing: ["mcp:agents:generate_image", 4] },
      voiceover: { ok: false, code: "engine_unsupported", engine: null, error: "no" },
    } });
    const client = await fresh();
    const tasks = await client.checkWorkbenchTasks({ workbenchId: ID, botId: "bot-1" });
    expect(apiMock).toHaveBeenCalledWith(`/api/workbenches/tasks?workbenchId=${ID}&botId=bot-1`);
    expect(tasks.script).toEqual({ ok: true });
    expect(tasks["shot-image"]).toEqual({ ok: false, code: "tools_unavailable", error: "missing", missing: ["mcp:agents:generate_image"] });
    expect(tasks.voiceover).toEqual({ ok: false, code: "engine_unsupported", error: "no", engine: null });
    expect(client.workbenchCheckMessage(tasks.script)).toBe("");
    expect(client.workbenchCheckMessage({ ok: false, code: "tools_unavailable", missing: ["mcp:agents:generate_image"] })).toContain("generate_image");
  });

  it("turns host refusals into specific, visible reasons and keeps unknown failures generic", async () => {
    const { ApiError } = await import("@/state/api");
    const client = await fresh();
    expect(client.workbenchErrorMessage(new ApiError("x", 409, { code: "workbench_disabled" }))).toContain("turned off");
    expect(client.workbenchErrorMessage(new ApiError("x", 409, { code: "engine_unsupported", engine: "copilotAgent" }))).toContain("copilotAgent");
    expect(client.workbenchErrorMessage(new ApiError("x", 409, { code: "engine_unsupported", engine: null }))).toContain("this assistant's engine");
    expect(client.workbenchErrorMessage(new ApiError("x", 409, { code: "tools_unavailable", missing: ["mcp:agents:generate_video"] }))).toContain("generate_video");
    expect(client.workbenchErrorMessage(new ApiError("x", 409, { code: "tool_policy_invalid" }))).toContain("tool selection");
    expect(client.workbenchErrorMessage(new ApiError("x", 409, { code: "bot_unavailable" }))).toContain("can't host");
    expect(client.workbenchErrorMessage(new Error("offline"))).toContain("Couldn't start this workbench task");
  });
});

describe("host project and artifact client", () => {
  const session = {
    botId: "bot-1", threadId: "thread-1", addedAt: 1_700_000_000_000, botName: "Muse", title: "Script", taskTitle: "Write a short video script",
    roleName: "Director", busy: false, activity: "idle",
  };
  const project = { id: "prj_12345678", workbenchId: ID, name: "Launch", createdAt: 1_700_000_000_000, updatedAt: 1_700_000_100_000, sessions: [session] };
  const artifact = {
    id: "thread-1:m1:0", messageId: "m1", threadId: "thread-1", botId: "bot-1", at: 1_700_000_200_000,
    kind: "video", origin: "generated", mime: "video/mp4", displayName: "clip.mp4", attachmentName: "clip-abc.mp4", model: "video-1", source: "own",
  };

  it("sends projectId only when requested and keeps the launch body ids-only", async () => {
    apiMock.mockResolvedValueOnce({ botId: "bot-1", threadId: "thread-bound", projectId: "prj_12345678", task: { threadId: "thread-bound", title: "Script" } });
    const client = await fresh();
    const opened = await client.launchWorkbenchTask({ workbenchId: ID, taskId: "script", botId: "bot-1", projectId: "prj_12345678" });
    expect(opened.projectId).toBe("prj_12345678");
    const sent = JSON.parse((apiMock.mock.calls[0]![1] as { body: string }).body);
    expect(sent).toEqual({ workbenchId: ID, taskId: "script", botId: "bot-1", projectId: "prj_12345678" });
    expect(Object.keys(sent).sort()).toEqual(["botId", "projectId", "taskId", "workbenchId"]);
  });

  it("lists and parses real project/session DTOs strictly and builds CRUD/member requests", async () => {
    apiMock.mockResolvedValueOnce({ projects: [project] });
    const client = await fresh();
    expect(await client.listWorkbenchProjects(ID)).toEqual([project]);
    expect(apiMock).toHaveBeenLastCalledWith(`/api/workbenches/projects?workbenchId=${ID}`);

    apiMock.mockResolvedValueOnce({ project });
    expect(await client.createWorkbenchProject({ workbenchId: ID, name: "Launch" })).toEqual(project);
    expect(apiMock).toHaveBeenLastCalledWith("/api/workbenches/projects", { method: "POST", body: JSON.stringify({ workbenchId: ID, name: "Launch" }) });

    apiMock.mockResolvedValueOnce({ project: { ...project, name: "Renamed" } });
    expect((await client.renameWorkbenchProject({ workbenchId: ID, projectId: project.id, name: "Renamed" })).name).toBe("Renamed");
    expect(apiMock).toHaveBeenLastCalledWith(`/api/workbenches/projects/${project.id}`, { method: "PATCH", body: JSON.stringify({ workbenchId: ID, name: "Renamed" }) });

    apiMock.mockResolvedValueOnce({ ok: true });
    await client.deleteWorkbenchProject({ workbenchId: ID, projectId: project.id });
    expect(apiMock).toHaveBeenLastCalledWith(`/api/workbenches/projects/${project.id}?workbenchId=${ID}`, { method: "DELETE" });

    apiMock.mockResolvedValueOnce({ project });
    await client.addWorkbenchProjectSession({ workbenchId: ID, projectId: project.id, botId: "bot-1", threadId: "thread-1" });
    expect(apiMock).toHaveBeenLastCalledWith(`/api/workbenches/projects/${project.id}/sessions`, {
      method: "POST", body: JSON.stringify({ workbenchId: ID, botId: "bot-1", threadId: "thread-1" }),
    });
    apiMock.mockResolvedValueOnce({ project: { ...project, sessions: [] } });
    expect((await client.removeWorkbenchProjectSession({ workbenchId: ID, projectId: project.id, botId: "bot-1", threadId: "thread-1" })).sessions).toEqual([]);
    expect(apiMock).toHaveBeenLastCalledWith(`/api/workbenches/projects/${project.id}/sessions?workbenchId=${ID}&botId=bot-1&threadId=thread-1`, { method: "DELETE" });

    apiMock.mockResolvedValueOnce({ projects: [{ ...project, sessions: [{ ...session, activity: "invented" }] }] });
    await expect(client.listWorkbenchProjects(ID)).rejects.toThrow("invalid workbench project session");
    apiMock.mockResolvedValueOnce({ project: { ...project, name: 4 } });
    await expect(client.createWorkbenchProject({ workbenchId: ID, name: "x" })).rejects.toThrow("invalid workbench project");
  });

  it("reads artifact pages with a bounded cursor request, keeps only safe fields, and rejects malformed answers", async () => {
    apiMock.mockResolvedValueOnce({ artifacts: [artifact], hasMore: true, nextCursor: "cur-2" });
    const client = await fresh();
    const page = await client.listWorkbenchProjectArtifacts({ workbenchId: ID, projectId: "prj_12345678", limit: 12, before: "cur-1" });
    expect(page).toEqual({ artifacts: [artifact], hasMore: true, nextCursor: "cur-2" });
    expect(apiMock).toHaveBeenLastCalledWith(`/api/workbenches/projects/prj_12345678/artifacts?workbenchId=${ID}&limit=12&before=cur-1`);
    // Even a hostile extra field cannot smuggle an absolute path into the typed client object.
    apiMock.mockResolvedValueOnce({ artifacts: [{ ...artifact, path: "/home/person/.mengbot/x.mp4" }], hasMore: false, nextCursor: null });
    const clean = await client.listWorkbenchProjectArtifacts({ workbenchId: ID, projectId: "prj_12345678" });
    expect(clean.artifacts[0]).not.toHaveProperty("path");
    expect(JSON.stringify(clean)).not.toContain("/home/person");
    for (const bad of [
      { artifacts: "no", hasMore: false, nextCursor: null },
      { artifacts: [], hasMore: true, nextCursor: null },
      { artifacts: [{ ...artifact, kind: "made-up" }], hasMore: false, nextCursor: null },
      { artifacts: [artifact], hasMore: false },
    ]) {
      apiMock.mockResolvedValueOnce(bad);
      await expect(client.listWorkbenchProjectArtifacts({ workbenchId: ID, projectId: "prj_12345678" })).rejects.toThrow("invalid workbench");
    }
  });

  it("turns project refusals into specific honest messages and never throws from the formatter", async () => {
    const { ApiError } = await import("@/state/api");
    const client = await fresh();
    expect(client.workbenchProjectErrorMessage(new ApiError("x", 409, { code: "session_other_project" }))).toContain("already belongs to another project");
    expect(client.workbenchProjectErrorMessage(new ApiError("x", 500, { code: "projects_corrupt" }))).toContain("unreadable");
    expect(client.workbenchProjectErrorMessage(new ApiError("x", 500, { code: "projects_write_failed" }))).toContain("couldn't save the project book");
    expect(client.workbenchProjectErrorMessage(new ApiError("x", 500, { code: "project_attach_failed", rollback: "complete" }))).toContain("rolled back");
    const failedRollback = client.workbenchProjectErrorMessage(new ApiError("x", 500, { code: "project_attach_failed", rollback: "failed" }));
    expect(failedRollback).toContain("still exists");
    expect(failedRollback).toContain("not added to the project");
    expect(failedRollback).not.toContain("was rolled back");
    const reused = client.workbenchProjectErrorMessage(new ApiError("x", 500, { code: "project_attach_failed", rollback: "not_needed" }));
    expect(reused).toContain("left unchanged");
    expect(reused).not.toContain("rolled back");
    const unknown = client.workbenchProjectErrorMessage(new ApiError("x", 500, { code: "project_attach_failed" }));
    expect(unknown).toContain("could not confirm");
    expect(client.workbenchProjectErrorMessage(new ApiError("x", 404, { code: "session_unavailable" }))).toContain("not available to you");
    expect(client.workbenchProjectErrorMessage(new Error("offline"))).toContain("Couldn't complete the project request");
    expect(client.workbenchErrorMessage(new ApiError("x", 409, { code: "session_other_project" }))).toContain("another project");
    expect(client.workbenchErrorMessage(new ApiError("x", 500, { code: "project_attach_failed", rollback: "failed" }))).toContain("still exists");
  });

  it("asks preflight for the target project only when one is selected", async () => {
    apiMock.mockResolvedValueOnce({ tasks: { script: { ok: true } } });
    const client = await fresh();
    await client.checkWorkbenchTasks({ workbenchId: ID, botId: "bot-1", projectId: "prj_12345678" });
    expect(apiMock).toHaveBeenLastCalledWith(`/api/workbenches/tasks?workbenchId=${ID}&botId=bot-1&projectId=prj_12345678`);
    apiMock.mockResolvedValueOnce({ tasks: {} });
    await client.checkWorkbenchTasks({ workbenchId: ID, botId: "bot-1" });
    expect(apiMock).toHaveBeenLastCalledWith(`/api/workbenches/tasks?workbenchId=${ID}&botId=bot-1`);
  });
});
