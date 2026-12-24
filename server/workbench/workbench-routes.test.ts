// Host workbench API: persisted preferences, launch refusals and the binding the host writes for a real task.
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createOfficialWorkbenchRegistry } from "../../shared/workbench/registry.ts";
import { workbenchHostFacts } from "../../shared/workbench/host.ts";
import { parseWorkbenchBinding, type WorkbenchTaskBinding } from "../../shared/workbench/binding.ts";
import { resolveWorkbenchTurnPolicy } from "../../shared/workbench/enforcement.ts";
import { resolveWorkbenchContext } from "../../shared/workbench/context.ts";
import { officialWorkbenchCopy } from "./official.ts";
import { DATA_DIR } from "../config.ts";
import { Store, type TaskRecord } from "../store.ts";
const BOTS_FILE = "bots.json";
import { WorkbenchPrefsStore } from "./prefs.ts";
import { WorkbenchProjectsStore } from "./projects.ts";
import { SEES_EVERYTHING, VisibleSet } from "../bot/bot-visibility.ts";
import { createWorkbenchRoutes, type WorkbenchBotLike, type WorkbenchRouteDeps } from "../routes/workbenches.ts";

const WORKBENCH_ID = "official-short-video";
const registry = createOfficialWorkbenchRegistry(workbenchHostFacts("0.1.36"), officialWorkbenchCopy);
const workbench = (() => { const found = registry.resolve(WORKBENCH_ID); if (!found.ok) throw new Error("missing official workbench"); return found.workbench; })();
const IMAGE_TASK = "shot-image";
const CHAT_TASK = "script";

let tempDir: string;
beforeAll(() => { tempDir = mkdtempSync(join(tmpdir(), "mengbot-workbench-")); });
afterAll(() => { rmSync(tempDir, { recursive: true, force: true }); });

describe("WorkbenchPrefsStore", () => {
  it("defaults to enabled and persists an explicit disable/enable atomically", () => {
    const dir = join(tempDir, "prefs-roundtrip");
    const store = new WorkbenchPrefsStore(dir);
    expect(store.read()).toEqual({ enabled: {} });
    expect(store.isEnabled(WORKBENCH_ID)).toBe(true);
    store.setEnabled(WORKBENCH_ID, false);
    expect(store.read().enabled[WORKBENCH_ID]).toBe(false);
    expect(new WorkbenchPrefsStore(dir).isEnabled(WORKBENCH_ID)).toBe(false);
    const disk = JSON.parse(readFileSync(join(dir, "workbench-prefs.json"), "utf8"));
    expect(disk).toEqual({ version: 1, enabled: { [WORKBENCH_ID]: false } });
    store.setEnabled(WORKBENCH_ID, true);
    expect(new WorkbenchPrefsStore(dir).isEnabled(WORKBENCH_ID)).toBe(true);
  });

  it("falls back to defaults on corrupt, wrong-shaped or non-boolean data and ignores prototype keys", () => {
    const dir = join(tempDir, "prefs-corrupt");
    const store = new WorkbenchPrefsStore(dir);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "workbench-prefs.json"), "{not json");
    expect(store.read()).toEqual({ enabled: {} });
    writeFileSync(join(dir, "workbench-prefs.json"), JSON.stringify({ enabled: [] }));
    expect(store.isEnabled(WORKBENCH_ID)).toBe(true);
    writeFileSync(join(dir, "workbench-prefs.json"), '{"enabled":{"official-short-video":"no","__proto__":true,"other":false}}');
    expect(store.read().enabled).toEqual({ other: false });
    expect(store.read().enabled["official-short-video"]).toBeUndefined();
    expect(store.isEnabled(WORKBENCH_ID)).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

interface FakeResponse { status: number; body: any }
function exchange(handler: ReturnType<typeof createWorkbenchRoutes>, method: string, path: string, body?: unknown) {
  let result: FakeResponse | undefined;
  const res = {
    writeHead(status: number) { result = { status, body: undefined }; return this; },
    end(data: string) { if (result) result.body = JSON.parse(data); },
  };
  const req = body === undefined ? Readable.from([]) : Readable.from([Buffer.from(JSON.stringify(body))]);
  const url = new URL(path, "http://localhost");
  return handler({ req, res, path: url.pathname, method, url } as never).then((outcome) => ({ outcome, ...(result ?? { status: 0, body: undefined }) }));
}

describe("workbench routes", () => {
  const prefs = () => new WorkbenchPrefsStore(join(tempDir, "routes"));
  const engine = { value: "claudeAgent" as string | undefined };
  const bots: Array<WorkbenchBotLike & { movedTo?: unknown }> = [
    { id: "bot-a", threadId: "thread-a", modelSelection: { instanceId: "claude" }, voiceNotes: false },
  ];
  let availability: Record<string, boolean> = { "mcp:agents:generate_image": true, "mcp:agents:generate_video": false, "mcp:agents:send_voice_note": false };
  const created: Array<{ botId: string; binding: unknown; title?: string }> = [];
  let nextThread = 0;
  const deps = (): WorkbenchRouteDeps => ({
    registry, prefs: prefs(), bots: () => bots, bot: (id) => bots.find((bot) => bot.id === id),
    projects: new WorkbenchProjectsStore(join(tempDir, "routes-projects")),
    visibleFor: () => new VisibleSet(bots as never, [], SEES_EVERYTHING),
    artifactMessages: () => [],
    engineOf: () => engine.value, toolAvailability: () => availability,
    createBoundTask: (botId, binding, title) => { created.push({ botId, binding, title }); nextThread += 1; return { threadId: `thread-new-${nextThread}` }; },
    deleteTask: () => null,
  });
  afterEach(() => { rmSync(join(tempDir, "routes"), { recursive: true, force: true }); rmSync(join(tempDir, "routes-projects"), { recursive: true, force: true }); bots.splice(0, bots.length, { id: "bot-a", threadId: "thread-a", modelSelection: { instanceId: "claude" }, voiceNotes: false }); created.length = 0; engine.value = "claudeAgent"; availability = { "mcp:agents:generate_image": true, "mcp:agents:generate_video": false, "mcp:agents:send_voice_note": false }; });
  const launch = (handler: ReturnType<typeof createWorkbenchRoutes>, body: unknown) => exchange(handler, "POST", "/api/workbenches/tasks", body);

  it("passes through other paths and methods", async () => {
    const handler = createWorkbenchRoutes(deps());
    expect(await exchange(handler, "POST", "/api/workbenches/prefs", {})).toMatchObject({ outcome: expect.any(Symbol) });
    expect(await exchange(handler, "DELETE", "/api/workbenches/tasks", {})).toMatchObject({ outcome: expect.any(Symbol) });
    expect(await exchange(handler, "POST", "/api/elsewhere", {})).toMatchObject({ status: 0 });
  });

  it("preflights every task card with the same authority as launch and creates nothing", async () => {
    const handler = createWorkbenchRoutes(deps());
    const reply = await exchange(handler, "GET", `/api/workbenches/tasks?workbenchId=${WORKBENCH_ID}&botId=bot-a`);
    expect(reply.status).toBe(200);
    expect(reply.body.tasks.script).toEqual({ ok: true });
    expect(reply.body.tasks.storyboard).toEqual({ ok: true });
    expect(reply.body.tasks["shot-image"]).toEqual({ ok: true });
    expect(reply.body.tasks.voiceover).toMatchObject({ ok: false, code: "tools_unavailable", missing: ["mcp:agents:send_voice_note"] });
    expect(reply.body.tasks["shot-video"]).toMatchObject({ ok: false, code: "tools_unavailable", missing: ["mcp:agents:generate_video"] });
    expect(created).toHaveLength(0);
    expect((await exchange(handler, "GET", "/api/workbenches/tasks")).status).toBe(400);
    expect((await exchange(handler, "GET", "/api/workbenches/tasks?workbenchId=nope")).status).toBe(404);
  });

  it("preflight reports unsupported engine, disabled switch, missing assistant and the bot's own scope", async () => {
    const handler = createWorkbenchRoutes(deps());
    engine.value = "copilotAgent";
    let reply = await exchange(handler, "GET", `/api/workbenches/tasks?workbenchId=${WORKBENCH_ID}&botId=bot-a`);
    expect(reply.status).toBe(200);
    for (const task of Object.values(reply.body.tasks) as Array<Record<string, unknown>>) {
      expect(task).toMatchObject({ ok: false, code: "engine_unsupported", engine: "copilotAgent" });
    }
    engine.value = "claudeAgent";
    await exchange(handler, "PUT", "/api/workbenches/prefs", { workbenchId: WORKBENCH_ID, enabled: false });
    reply = await exchange(handler, "GET", `/api/workbenches/tasks?workbenchId=${WORKBENCH_ID}&botId=bot-a`);
    expect(reply.body.tasks.script).toMatchObject({ ok: false, code: "workbench_disabled" });
    await exchange(handler, "PUT", "/api/workbenches/prefs", { workbenchId: WORKBENCH_ID, enabled: true });
    bots[0].toolScope = { deny: ["mcp:agents:generate_image"] };
    reply = await exchange(handler, "GET", `/api/workbenches/tasks?workbenchId=${WORKBENCH_ID}&botId=bot-a`);
    expect(reply.body.tasks["shot-image"]).toMatchObject({ ok: false, code: "tools_unavailable", missing: ["mcp:agents:generate_image"] });
    expect(reply.body.tasks.script).toEqual({ ok: true });
    bots[0].toolScope = undefined;
    reply = await exchange(handler, "GET", `/api/workbenches/tasks?workbenchId=${WORKBENCH_ID}&botId=ghost`);
    expect(reply.body.tasks.script).toMatchObject({ ok: false, code: "bot_unavailable" });
    expect(created).toHaveLength(0);
  });

  it("reads and updates preferences through the host with strict input checks", async () => {
    const handler = createWorkbenchRoutes(deps());
    let reply = await exchange(handler, "GET", "/api/workbenches/prefs");
    expect(reply.status).toBe(200);
    expect(reply.body.enabled[WORKBENCH_ID]).toBe(true);
    for (const bad of [{ workbenchId: WORKBENCH_ID, enabled: "false" }, { workbenchId: WORKBENCH_ID, enabled: false, extra: 1 }, { workbenchId: 4, enabled: false }, [], null]) {
      reply = await exchange(handler, "PUT", "/api/workbenches/prefs", bad);
      expect(reply.status, JSON.stringify(bad)).toBe(400);
      expect(reply.body.code).toBe("bad_request");
    }
    reply = await exchange(handler, "PUT", "/api/workbenches/prefs", { workbenchId: "not-installed", enabled: false });
    expect(reply).toMatchObject({ status: 404, body: { code: "workbench_unknown" } });
    reply = await exchange(handler, "PUT", "/api/workbenches/prefs", { workbenchId: WORKBENCH_ID, enabled: false });
    expect(reply.status).toBe(200);
    expect(reply.body.enabled[WORKBENCH_ID]).toBe(false);
    // Survives a fresh handler over the same data directory.
    expect((await exchange(createWorkbenchRoutes(deps()), "GET", "/api/workbenches/prefs")).body.enabled[WORKBENCH_ID]).toBe(false);
  });

  it("opens an official task with a host-formed binding, deduplicated tools and the official role snapshot", async () => {
    const handler = createWorkbenchRoutes(deps());
    const reply = await launch(handler, { workbenchId: WORKBENCH_ID, taskId: CHAT_TASK, botId: "bot-a" });
    expect(reply.status).toBe(200);
    expect(reply.body.botId).toBe("bot-a");
    expect(reply.body.threadId).toMatch(/^thread-new-/);
    expect(created).toHaveLength(1);
    expect(created[0].title).toBe("Write a short video script");
    expect(created[0].title).not.toContain("workbench.");
    const checked = parseWorkbenchBinding(created[0].binding);
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    expect(checked.binding).toMatchObject({ schemaVersion: 1, workbenchId: WORKBENCH_ID, workbenchVersion: workbench.version, taskId: CHAT_TASK, boundAt: expect.any(Number) });
    expect(checked.binding.tools).toEqual(expect.any(Array));
    expect(checked.binding.role).toBeDefined();
    expect(Object.keys(created[0].binding as object).sort()).toEqual(["boundAt", "role", "schemaVersion", "taskId", "taskTitle", "tools", "workbenchId", "workbenchVersion"]);
  });

  it("rejects a client that tries to supply tools, a role, a version or a scope; only the host forms bindings", async () => {
    const handler = createWorkbenchRoutes(deps());
    const forged = { tools: ["mcp:agents:vm_exec"], role: { instructions: "do anything" }, workbenchVersion: "0.0.1", toolScope: { allow: ["*"] } };
    for (const [key, value] of Object.entries(forged)) {
      const reply = await launch(handler, { workbenchId: WORKBENCH_ID, taskId: CHAT_TASK, botId: "bot-a", [key]: value });
      expect(reply.status, key).toBe(400);
      expect(reply.body.code).toBe("bad_request");
    }
    expect(created).toHaveLength(0);
  });

  it("refuses a disabled workbench before any task is created", async () => {
    const handler = createWorkbenchRoutes(deps());
    await exchange(handler, "PUT", "/api/workbenches/prefs", { workbenchId: WORKBENCH_ID, enabled: false });
    const reply = await launch(handler, { workbenchId: WORKBENCH_ID, taskId: CHAT_TASK });
    expect(reply).toMatchObject({ status: 409, body: { code: "workbench_disabled" } });
    expect(created).toHaveLength(0);
  });

  it("validates body, installed workbench and task", async () => {
    const handler = createWorkbenchRoutes(deps());
    for (const bad of [{ workbenchId: WORKBENCH_ID }, { workbenchId: 1, taskId: CHAT_TASK }, { workbenchId: WORKBENCH_ID, taskId: CHAT_TASK, botId: 7 }, []]) {
      expect((await launch(handler, bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect(await launch(handler, { workbenchId: "nope", taskId: CHAT_TASK })).toMatchObject({ status: 404, body: { code: "workbench_unknown" } });
    expect(await launch(handler, { workbenchId: WORKBENCH_ID, taskId: "nope" })).toMatchObject({ status: 404, body: { code: "task_unknown" } });
    expect(created).toHaveLength(0);
  });

  it("refuses bots that are missing, moved, a cloud client or have no thread", async () => {
    const handler = createWorkbenchRoutes(deps());
    expect(await launch(handler, { workbenchId: WORKBENCH_ID, taskId: CHAT_TASK, botId: "ghost" })).toMatchObject({ status: 404, body: { code: "bot_unavailable" } });
    for (const patch of [{ movedTo: { id: "elsewhere" } }, { clientKind: "cloud" }, { threadId: null }]) {
      Object.assign(bots[0], patch);
      const reply = await launch(handler, { workbenchId: WORKBENCH_ID, taskId: CHAT_TASK, botId: "bot-a" });
      expect(reply.status, JSON.stringify(patch)).toBe(409);
      expect(reply.body.code).toBe("bot_unavailable");
      delete (bots[0] as any).movedTo; delete (bots[0] as any).clientKind; bots[0].threadId = "thread-a";
    }
    bots.length = 0;
    expect(await launch(handler, { workbenchId: WORKBENCH_ID, taskId: CHAT_TASK })).toMatchObject({ status: 404, body: { code: "bot_unavailable" } });
    expect(created).toHaveLength(0);
  });

  it("picks the first usable bot when none is named", async () => {
    bots.push({ id: "bot-b", threadId: "thread-b", modelSelection: { instanceId: "claude" } });
    const handler = createWorkbenchRoutes(deps());
    const reply = await launch(handler, { workbenchId: WORKBENCH_ID, taskId: CHAT_TASK });
    expect(reply.status).toBe(200);
    expect(created[0].botId).toBe("bot-a");
  });

  it("refuses unsupported or unknown engines with 409 and creates nothing", async () => {
    const handler = createWorkbenchRoutes(deps());
    for (const value of ["copilotAgent", "dshGui", "futureEngine", undefined]) {
      engine.value = value;
      const reply = await launch(handler, { workbenchId: WORKBENCH_ID, taskId: CHAT_TASK, botId: "bot-a" });
      expect(reply.status, String(value)).toBe(409);
      expect(reply.body.code).toBe("engine_unsupported");
      expect(reply.body.engine).toBe(value ?? null);
      expect(typeof reply.body.error).toBe("string");
    }
    expect(created).toHaveLength(0);
  });

  it("refuses an image task when the media tool is unavailable or excluded by the bot's own selection", async () => {
    const handler = createWorkbenchRoutes(deps());
    availability = { "mcp:agents:generate_image": false };
    let reply = await launch(handler, { workbenchId: WORKBENCH_ID, taskId: IMAGE_TASK, botId: "bot-a" });
    expect(reply).toMatchObject({ status: 409, body: { code: "tools_unavailable", missing: ["mcp:agents:generate_image"] } });
    availability = { "mcp:agents:generate_image": true };
    bots[0].toolScope = { deny: ["mcp:agents:generate_image"] };
    reply = await launch(handler, { workbenchId: WORKBENCH_ID, taskId: IMAGE_TASK, botId: "bot-a" });
    expect(reply).toMatchObject({ status: 409, body: { code: "tools_unavailable", missing: ["mcp:agents:generate_image"] } });
    bots[0].toolScope = { allow: ["mcp:agents:generate_video"] };
    reply = await launch(handler, { workbenchId: WORKBENCH_ID, taskId: IMAGE_TASK, botId: "bot-a" });
    expect(reply.status).toBe(409);
    bots[0].toolScope = { allow: "every tool" };
    reply = await launch(handler, { workbenchId: WORKBENCH_ID, taskId: IMAGE_TASK, botId: "bot-a" });
    expect(reply).toMatchObject({ status: 409, body: { code: "tool_policy_invalid" } });
    expect(created).toHaveLength(0);
    bots[0].toolScope = undefined;
    // With the provider ready and the bot's own scope compatible, the same task binds.
    reply = await launch(handler, { workbenchId: WORKBENCH_ID, taskId: IMAGE_TASK, botId: "bot-a" });
    expect(reply.status).toBe(200);
    expect(created).toHaveLength(1);
  });

  it("preflight and launch use the same resolver as beginTurn: a bot narrowing native tools is refused on an mcp-only engine", async () => {
    const handler = createWorkbenchRoutes(deps());
    bots[0].toolScope = { allow: ["native:read_file"] };
    engine.value = "claudeAgent";
    let reply = await exchange(handler, "GET", `/api/workbenches/tasks?workbenchId=${WORKBENCH_ID}&botId=bot-a`);
    expect(reply.body.tasks.script).toMatchObject({ ok: false, code: "tool_policy_invalid" });
    expect(reply.body.tasks.script.error).toContain("narrows native tools");
    reply = await launch(handler, { workbenchId: WORKBENCH_ID, taskId: CHAT_TASK, botId: "bot-a" });
    expect(reply).toMatchObject({ status: 409, body: { code: "tool_policy_invalid" } });
    expect(created).toHaveLength(0);
    // The same selection is enforceable by a native-and-mcp engine, so there the task can start.
    engine.value = "grokAgent";
    reply = await exchange(handler, "GET", `/api/workbenches/tasks?workbenchId=${WORKBENCH_ID}&botId=bot-a`);
    expect(reply.body.tasks.script).toEqual({ ok: true });
    reply = await launch(handler, { workbenchId: WORKBENCH_ID, taskId: CHAT_TASK, botId: "bot-a" });
    expect(reply.status).toBe(200);
    expect(created).toHaveLength(1);
  });

  it("projects the engine of the task that would actually be reopened, not only the bot's current selection", async () => {
    const context = resolveWorkbenchContext(workbench, { taskId: CHAT_TASK });
    if (!context.ok || !context.context.task) throw new Error("script task missing");
    const role = context.context.role;
    const binding = parseWorkbenchBinding({
      schemaVersion: 1, workbenchId: WORKBENCH_ID, workbenchVersion: workbench.version, taskId: CHAT_TASK,
      taskTitle: context.context.task.title,
      ...(role ? { role: { id: role.id, name: role.name, title: role.title, instructions: role.instructions } } : {}),
      tools: [...context.context.tools], boundAt: 1,
    });
    if (!binding.ok) throw new Error(binding.error);
    bots[0].tasks = [{ threadId: "existing-script", archivedAt: undefined, workbench: binding.binding, modelSelection: { instanceId: "gui", model: "gui-model" } }];
    const seen: Array<{ threadId: string } | undefined> = [];
    const handler = createWorkbenchRoutes({
      ...deps(),
      // The shared projection in index.ts would yield this engine for the task's own model selection.
      engineOf: (_bot, task) => { seen.push(task ? { threadId: task.threadId } : undefined); return task ? "dshGui" : "claudeAgent"; },
    });
    let reply = await exchange(handler, "GET", `/api/workbenches/tasks?workbenchId=${WORKBENCH_ID}&botId=bot-a`);
    expect(reply.body.tasks.script).toMatchObject({ ok: false, code: "engine_unsupported", engine: "dshGui" });
    expect(reply.body.tasks.storyboard).toEqual({ ok: true });
    expect(seen).toContainEqual({ threadId: "existing-script" });
    expect(seen).toContainEqual(undefined);
    reply = await launch(handler, { workbenchId: WORKBENCH_ID, taskId: CHAT_TASK, botId: "bot-a" });
    expect(reply).toMatchObject({ status: 409, body: { code: "engine_unsupported", engine: "dshGui" } });
    expect(created).toHaveLength(0);
    // An archived task is never reopened, so its stale model selection must not drive the projection.
    bots[0].tasks = [{ ...bots[0].tasks[0]!, archivedAt: 123 }];
    seen.length = 0;
    reply = await exchange(handler, "GET", `/api/workbenches/tasks?workbenchId=${WORKBENCH_ID}&botId=bot-a`);
    expect(reply.body.tasks.script).toEqual({ ok: true });
    expect(seen).not.toContainEqual({ threadId: "existing-script" });
  });

  it("chat-only tasks bind no media tool and do not consult provider availability", async () => {
    availability = {};
    const reply = await launch(createWorkbenchRoutes(deps()), { workbenchId: WORKBENCH_ID, taskId: CHAT_TASK, botId: "bot-a" });
    expect(reply.status).toBe(200);
    const binding = parseWorkbenchBinding(created[0].binding);
    expect(binding.ok && binding.binding.tools).toEqual([]);
  });

  it("reports bot_unavailable if the store cannot write the bound task", async () => {
    const handler = createWorkbenchRoutes({ ...deps(), bot: (id) => bots.find((bot) => bot.id === id), createBoundTask: () => null });
    expect(await launch(handler, { workbenchId: WORKBENCH_ID, taskId: CHAT_TASK, botId: "bot-a" })).toMatchObject({ status: 404, body: { code: "bot_unavailable" } });
  });
});

describe("Store.createBoundWorkbenchTask", () => {
  const defaultSelection = () => ({ instanceId: "claude", model: "test-model" });
  const binding = (taskId: string, overrides: Partial<WorkbenchTaskBinding> = {}) => {
    const parsed = parseWorkbenchBinding({ schemaVersion: 1, workbenchId: WORKBENCH_ID, workbenchVersion: workbench.version, taskId, taskTitle: `Host ${taskId}`, role: { id: "role", name: "Role", title: "Role title", instructions: "Official guidance." }, tools: ["mcp:agents:generate_image"], boundAt: 1234, ...overrides });
    if (!parsed.ok) throw new Error(parsed.error);
    return parsed.binding;
  };
  const freshBot = (name: string) => store.createBot({ name }, { seedMessages: false }).id;
  let store: Store;
  let botId: string;
  beforeAll(() => {
    rmSync(DATA_DIR, { recursive: true, force: true });
    store = new Store(defaultSelection);
    botId = store.createBot({ name: "Bound bot" }, { seedMessages: false }).id;
  });
  afterAll(() => { rmSync(DATA_DIR, { recursive: true, force: true }); });

  it("creates a real persisted task carrying the host binding and reopens it without duplicating", () => {
    const source = binding("shot-image");
    const task = store.createBoundWorkbenchTask(botId, source, "Storyboard shot")!;
    expect(task.title).toBe("Storyboard shot");
    expect(task.workbench).toEqual(source);
    expect(task.threadId).toBeTruthy();
    // Caller's object is copied; later mutation cannot reach the store.
    source.tools.push("mcp:agents:vm_exec");
    expect(store.bot(botId)!.tasks!.find((entry) => entry.threadId === task.threadId)!.workbench!.tools).toEqual(["mcp:agents:generate_image"]);
    const count = store.bot(botId)!.tasks!.length;
    const reopened = store.createBoundWorkbenchTask(botId, binding("shot-image"), "Different title")!;
    expect(reopened.threadId).toBe(task.threadId);
    expect(store.bot(botId)!.tasks).toHaveLength(count);
    // A different workbench task gets its own thread and preserves the first binding.
    const other = store.createBoundWorkbenchTask(botId, binding("script"))!;
    expect(other.threadId).not.toBe(task.threadId);
    expect(store.bot(botId)!.tasks!.find((entry) => entry.threadId === task.threadId)!.workbench!.taskId).toBe("shot-image");
  });

  it("persists into bots.json and survives a reload", () => {
    const task = store.bot(botId)!.tasks!.find((entry) => entry.workbench?.taskId === "shot-image")!;
    const disk = JSON.parse(readFileSync(join(DATA_DIR, BOTS_FILE), "utf8"));
    expect(JSON.stringify(disk)).toContain(task.workbench!.workbenchId);
    const reloaded = new Store(defaultSelection);
    expect(reloaded.bot(botId)!.tasks!.find((entry: TaskRecord) => entry.threadId === task.threadId)!.workbench).toEqual(task.workbench);
  });

  it("has no general setter: patchTask and patchBot cannot replace or clear a binding", () => {
    const task = store.bot(botId)!.tasks!.find((entry) => entry.workbench?.taskId === "shot-image")!;
    const forged = { ...task.workbench!, tools: ["mcp:agents:vm_exec"], role: { id: "x", name: "x", title: "x", instructions: "evil" } };
    store.patchTask(botId, task.threadId, { title: "Renamed", workbench: forged } as never);
    expect(store.bot(botId)!.tasks!.find((entry) => entry.threadId === task.threadId)!.workbench).toEqual(task.workbench);
    store.patchTask(botId, task.threadId, { workbench: undefined } as never);
    expect(store.bot(botId)!.tasks!.find((entry) => entry.threadId === task.threadId)!.workbench).toEqual(task.workbench);
    store.patchBot(botId, { toolScope: undefined, workbench: forged } as never);
    expect(store.bot(botId)!.tasks!.find((entry) => entry.threadId === task.threadId)!.workbench).toEqual(task.workbench);
  });

  it("leaves ordinary tasks unbound and returns null for an unknown bot", () => {
    const ordinary = store.createTask(botId, "Ordinary chat", false)!;
    expect(ordinary.workbench).toBeUndefined();
    expect(store.createBoundWorkbenchTask("no-such-bot", binding("script"))).toBeNull();
  });

  it("reopens on a later stamp, but a changed version, role, tools or title creates a new task and leaves the old binding untouched", () => {
    const fresh = freshBot("Changed plan bot");
    const current = binding("shot-image");
    const first = store.createBoundWorkbenchTask(fresh, current)!;
    // Same semantic binding: boundAt is bookkeeping only, so this is the same task reopened.
    const again = store.createBoundWorkbenchTask(fresh, { ...current, boundAt: current.boundAt + 60_000 })!;
    expect(again.threadId).toBe(first.threadId);
    const changes: Array<[string, Partial<WorkbenchTaskBinding>]> = [
      ["version", { workbenchVersion: "1.1.0" }],
      ["role instructions", { role: { ...current.role!, instructions: "Updated official guidance." } }],
      ["role name", { role: { ...current.role!, name: "Renamed role" } }],
      ["tools", { tools: ["mcp:agents:generate_video"] }],
      ["task title", { taskTitle: "Renamed official task" }],
    ];
    const threads = new Set([first.threadId]);
    for (const [label, change] of changes) {
      const next = store.createBoundWorkbenchTask(fresh, { ...current, ...change })!;
      expect(threads.has(next.threadId), label).toBe(false);
      threads.add(next.threadId);
      expect(next.workbench, label).toEqual({ ...current, ...change });
    }
    // The original task was never rebound in place: it still carries the old plan and fails closed.
    const original = store.bot(fresh)!.tasks!.find((task) => task.threadId === first.threadId)!;
    expect(original.workbench).toEqual(current);
    const stale = resolveWorkbenchTurnPolicy({ ...current, workbenchVersion: "1.1.0" }, registry, { engine: "claudeAgent", baseScope: undefined });
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.error).toContain("changed version");
    // And the stale persisted task itself (old version) still cannot run under the installed manifest.
    const staleBot = freshBot("Stale plan bot");
    const oldVersion = binding("shot-image", { workbenchVersion: "0.9.0" });
    const oldTask = store.createBoundWorkbenchTask(staleBot, oldVersion)!;
    const replacement = store.createBoundWorkbenchTask(staleBot, binding("shot-image"))!;
    expect(replacement.threadId).not.toBe(oldTask.threadId);
    const persistedOld = store.bot(staleBot)!.tasks!.find((task) => task.threadId === oldTask.threadId)!;
    expect(persistedOld.workbench).toEqual(oldVersion);
    expect(resolveWorkbenchTurnPolicy(persistedOld.workbench, registry, { engine: "claudeAgent", baseScope: undefined }).ok).toBe(false);
  });

  it("never reopens an archived task, even when its binding still matches", () => {
    const fresh = freshBot("Archived plan bot");
    const current = binding("script");
    const first = store.createBoundWorkbenchTask(fresh, current)!;
    store.patchTask(fresh, first.threadId, { archivedAt: 1_700_000_500_000 });
    const reopened = store.createBoundWorkbenchTask(fresh, { ...current, boundAt: current.boundAt + 10 })!;
    expect(reopened.threadId).not.toBe(first.threadId);
    expect(reopened.archivedAt).toBeUndefined();
    expect(reopened.workbench).toEqual({ ...current, boundAt: current.boundAt + 10 });
    const tasks = store.bot(fresh)!.tasks!;
    expect(tasks.find((task) => task.threadId === first.threadId)!.archivedAt).toBe(1_700_000_500_000);
    expect(tasks.find((task) => task.threadId === first.threadId)!.workbench).toEqual(current);
    // The new task is the one a further launch reopens.
    expect(store.createBoundWorkbenchTask(fresh, current)!.threadId).toBe(reopened.threadId);
  });
});
