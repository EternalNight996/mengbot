// Workbench project book, host project/artifact routes and visibility enforcement.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createOfficialWorkbenchRegistry } from "../../shared/workbench/registry.ts";
import { workbenchHostFacts } from "../../shared/workbench/host.ts";
import { parseWorkbenchBinding, type WorkbenchTaskBinding } from "../../shared/workbench/binding.ts";
import { resolveWorkbenchContext } from "../../shared/workbench/context.ts";
import { officialWorkbenchCopy } from "./official.ts";
import { DATA_DIR } from "../config.ts";
import { Store } from "../store.ts";
import { closeMessageDb } from "../message/message-db.ts";
import { SEES_EVERYTHING, VisibleSet, type Viewer } from "../bot/bot-visibility.ts";
import { WorkbenchPrefsStore } from "./prefs.ts";
import {
  MAX_PROJECTS_PER_WORKBENCH, MAX_SESSIONS_PER_PROJECT, MAX_WORKBENCH_PROJECT_NAME,
  WorkbenchProjectError, WorkbenchProjectsStore, WORKBENCH_PROJECTS_FILE, WORKBENCH_PROJECTS_SCHEMA_VERSION,
  type WorkbenchProjectRecord,
} from "./projects.ts";
import {
  collectProjectArtifacts, compareArtifacts, decodeArtifactCursor, encodeArtifactCursor, extractThreadArtifacts,
  type ArtifactPathMessage, type WorkbenchArtifact,
} from "./artifacts.ts";
import { createWorkbenchRoutes, type WorkbenchBotLike, type WorkbenchRouteDeps, type WorkbenchTaskLike } from "../routes/workbenches.ts";

const WB = "official-short-video";
const registry = createOfficialWorkbenchRegistry(workbenchHostFacts("0.1.36"), officialWorkbenchCopy);
const workbench = (() => { const found = registry.resolve(WB); if (!found.ok) throw new Error("missing official workbench"); return found.workbench; })();

let tempDir: string;
beforeEach(() => { tempDir = mkdtempSync(join(tmpdir(), "mengbot-workbench-projects-")); });
afterEach(() => { rmSync(tempDir, { recursive: true, force: true }); });

function expectCode(action: () => unknown, code: string): void {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(WorkbenchProjectError);
    expect((error as WorkbenchProjectError).code).toBe(code);
    return;
  }
  throw new Error(`expected ${code}`);
}

describe("WorkbenchProjectsStore", () => {
  it("creates, renames, persists, reloads and deletes records with strict atomic JSON", () => {
    const dir = join(tempDir, "book");
    let clock = 1_000;
    const store = new WorkbenchProjectsStore(dir, () => clock++);
    expect(store.read()).toEqual({ schemaVersion: WORKBENCH_PROJECTS_SCHEMA_VERSION, projects: [] });
    const created = store.create(WB, "  Autumn launch  ");
    expect(created).toMatchObject({ workbenchId: WB, name: "Autumn launch", createdAt: 1_000, updatedAt: 1_000, sessions: [] });
    expect(created.id).toMatch(/^prj_[0-9a-f-]{36}$/);
    const path = join(dir, WORKBENCH_PROJECTS_FILE);
    const disk = JSON.parse(readFileSync(path, "utf8"));
    expect(disk).toEqual({ schemaVersion: 1, projects: [created] });
    expect(readdirSync(dir).filter((name) => name.endsWith(".tmp"))).toEqual([]);
    // Returned records are copies, not live references.
    created.name = "mutated by caller";
    expect(new WorkbenchProjectsStore(dir).get(WB, created.id)!.name).toBe("Autumn launch");

    const renamed = store.rename(WB, created.id, "Winter cut");
    expect(renamed).toMatchObject({ name: "Winter cut", createdAt: 1_000, updatedAt: 1_001 });
    const same = store.rename(WB, created.id, "Winter cut");
    expect(same.updatedAt).toBe(renamed.updatedAt);

    const added = store.addSession(WB, created.id, { botId: "bot-a", threadId: "thread-a" });
    expect(added.added).toBe(true);
    expect(added.project.sessions).toEqual([{ botId: "bot-a", threadId: "thread-a", addedAt: 1_002 }]);
    expect(added.project.updatedAt).toBe(1_002);
    const duplicate = store.addSession(WB, created.id, { botId: "bot-a", threadId: "thread-a" });
    expect(duplicate.added).toBe(false);
    expect(duplicate.project.sessions).toHaveLength(1);
    expect(duplicate.project.updatedAt).toBe(1_002);

    // Fresh store over same DATA_DIR sees the durable book.
    expect(new WorkbenchProjectsStore(dir).listForWorkbench(WB)).toEqual([added.project]);
    const removedSession = store.removeSession(WB, created.id, "bot-a", "thread-a");
    expect(removedSession.removed).toBe(true);
    expect(removedSession.project.sessions).toEqual([]);
    expect(store.removeSession(WB, created.id, "bot-a", "thread-a").removed).toBe(false);

    expect(store.remove(WB, created.id).id).toBe(created.id);
    expect(store.get(WB, created.id)).toBeNull();
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ schemaVersion: 1, projects: [] });
    expect(existsSync(path)).toBe(true);
  });

  it("validates names: trims, rejects empty/oversized/control input and counts characters, not UTF-16 units", () => {
    const store = new WorkbenchProjectsStore(join(tempDir, "names"));
    for (const bad of ["", "   \t", "x".repeat(MAX_WORKBENCH_PROJECT_NAME + 1), "line\nbreak", "nul\u0000byte", "del\u007f", 7, null, undefined]) {
      expectCode(() => store.create(WB, bad), "project_name_invalid");
    }
    const longest = "x".repeat(MAX_WORKBENCH_PROJECT_NAME);
    expect(store.create(WB, longest).name).toBe(longest);
    const emoji = "🎬".repeat(MAX_WORKBENCH_PROJECT_NAME);
    expect(Array.from(store.create(WB, emoji).name)).toHaveLength(MAX_WORKBENCH_PROJECT_NAME);
    expectCode(() => store.create(WB, "🎬".repeat(MAX_WORKBENCH_PROJECT_NAME + 1)), "project_name_invalid");
    expectCode(() => store.rename(WB, "prj_missing0000", "ok"), "project_not_found");
  });

  it("keeps sessions unique per project and refuses to steal one already organized elsewhere", () => {
    const store = new WorkbenchProjectsStore(join(tempDir, "members"));
    const one = store.create(WB, "One");
    const two = store.create(WB, "Two");
    const otherWorkbench = store.create("another-workbench", "Elsewhere");
    store.addSession(WB, one.id, { botId: "bot-a", threadId: "thread-a" });
    expectCode(() => store.addSession(WB, two.id, { botId: "bot-a", threadId: "thread-a" }), "session_other_project");
    expectCode(() => store.addSession("another-workbench", otherWorkbench.id, { botId: "bot-a", threadId: "thread-a" }), "session_other_project");
    // The failed attempt did not silently move or duplicate the membership.
    expect(store.get(WB, one.id)!.sessions).toHaveLength(1);
    expect(store.get(WB, two.id)!.sessions).toEqual([]);
    expect(store.get("another-workbench", otherWorkbench.id)!.sessions).toEqual([]);
    // Another thread for the same bot is a separate conversation.
    expect(store.addSession(WB, two.id, { botId: "bot-a", threadId: "thread-b" }).added).toBe(true);
    // A project is addressed only through its own workbench.
    expect(store.get("another-workbench", one.id)).toBeNull();
    expectCode(() => store.rename("another-workbench", one.id, "Nope"), "project_not_found");
    expectCode(() => store.remove(WB, "prj_missing0000"), "project_not_found");
  });

  it("enforces project and session limits at their exact boundaries, while idempotent duplicates stay allowed", () => {
    const store = new WorkbenchProjectsStore(join(tempDir, "limits"));
    const projects: WorkbenchProjectRecord[] = [];
    for (let i = 0; i < MAX_PROJECTS_PER_WORKBENCH; i += 1) projects.push(store.create(WB, `Project ${i}`));
    expectCode(() => store.create(WB, "One too many"), "project_limit");
    // Another workbench has its own project budget.
    expect(store.create("another-workbench", "Other").workbenchId).toBe("another-workbench");

    const target = projects[0]!;
    for (let i = 0; i < MAX_SESSIONS_PER_PROJECT; i += 1) {
      expect(store.addSession(WB, target.id, { botId: "bot-a", threadId: `thread-${i}` }).added).toBe(true);
    }
    expectCode(() => store.addSession(WB, target.id, { botId: "bot-a", threadId: "thread-overflow" }), "session_limit");
    expect(store.checkAddSession(WB, target.id, "bot-a", "thread-0")).toBe("unchanged");
    expect(store.addSession(WB, target.id, { botId: "bot-a", threadId: "thread-0" }).added).toBe(false);
    expect(store.get(WB, target.id)!.sessions).toHaveLength(MAX_SESSIONS_PER_PROJECT);
    // A fresh thread about to be created is checked against capacity before the task exists.
    expectCode(() => store.checkAddSession(WB, target.id, "bot-a"), "session_limit");
  });

  it("counts only structurally live members under a liveness policy and prunes dead references atomically on add", () => {
    const store = new WorkbenchProjectsStore(join(tempDir, "live-policy"));
    const project = store.create(WB, "Mostly stale");
    const other = store.create(WB, "Keep live");
    // Seed the raw maximum with doomed members using the default (no policy) path.
    for (let i = 0; i < MAX_SESSIONS_PER_PROJECT; i += 1) store.addSession(WB, project.id, { botId: "bot-a", threadId: `dead-${i}` });
    store.addSession(WB, other.id, { botId: "bot-b", threadId: "live-other-project" });
    const isLive = (session: { threadId: string }) => session.threadId.startsWith("live-");
    expectCode(() => store.addSession(WB, project.id, { botId: "bot-a", threadId: "live-0" }), "session_limit");
    expect(store.checkAddSession(WB, project.id, "bot-a", "live-0", { isLive })).toBe("add");
    const added = store.addSession(WB, project.id, { botId: "bot-a", threadId: "live-0" }, { isLive });
    expect(added.added).toBe(true);
    expect(added.project.sessions.map((session) => session.threadId)).toEqual(["live-0"]);
    // Another project's live membership is untouched and still conflicts with a steal attempt.
    expect(store.get(WB, other.id)!.sessions.map((session) => session.threadId)).toEqual(["live-other-project"]);
    expectCode(() => store.addSession(WB, project.id, { botId: "bot-b", threadId: "live-other-project" }, { isLive }), "session_other_project");
    // Fill the effective limit with live members; a dead raw member no longer grants extra capacity.
    for (let i = 1; i < MAX_SESSIONS_PER_PROJECT; i += 1) store.addSession(WB, project.id, { botId: "bot-a", threadId: `live-${i}` }, { isLive });
    expect(store.get(WB, project.id)!.sessions).toHaveLength(MAX_SESSIONS_PER_PROJECT);
    expectCode(() => store.addSession(WB, project.id, { botId: "bot-a", threadId: "live-overflow" }, { isLive }), "session_limit");
    expect(store.get(WB, project.id)!.sessions).toHaveLength(MAX_SESSIONS_PER_PROJECT);
  });

  it("judges every project's members against that project's own workbench during conflict lookup and cleanup", () => {
    const store = new WorkbenchProjectsStore(join(tempDir, "two-workbenches"));
    const second = "another-workbench";
    const firstProject = store.create(WB, "First workbench project");
    const secondProject = store.create(second, "Second workbench project");
    store.addSession(WB, firstProject.id, { botId: "bot-a", threadId: "wb1-live-existing" });
    store.addSession(WB, firstProject.id, { botId: "bot-a", threadId: "wb1-dead-archived" });
    store.addSession(second, secondProject.id, { botId: "bot-b", threadId: "wb2-live-existing" });
    store.addSession(second, secondProject.id, { botId: "bot-b", threadId: "wb2-dead-archived" });
    // Liveness is structural and depends on the workbench that owns the project. The callback's
    // second argument is the candidate project's workbench, not the requesting workbench.
    const isLive = (session: { threadId: string }, projectWorkbenchId: string) =>
      session.threadId.includes("-live-") && session.threadId.startsWith(projectWorkbenchId === WB ? "wb1-" : "wb2-");

    // Conflict lookup: WB2's live member is live under WB2, so WB1 cannot claim it. The old
    // requesting-workbench closure would have judged it dead, cleared WB2, and added it to WB1.
    expectCode(() => store.addSession(WB, firstProject.id, { botId: "bot-b", threadId: "wb2-live-existing" }, { isLive }), "session_other_project");
    expect(store.get(second, secondProject.id)!.sessions.map((session) => session.threadId)).toContain("wb2-live-existing");
    expect(store.get(WB, firstProject.id)!.sessions.map((session) => session.threadId)).not.toContain("wb2-live-existing");

    const saved = store.addSession(WB, firstProject.id, { botId: "bot-a", threadId: "wb1-live-new" }, { isLive });
    expect(saved.added).toBe(true);
    // WB1: its own dead reference is gone and the new live member is present.
    expect(store.get(WB, firstProject.id)!.sessions.map((session) => session.threadId).sort()).toEqual(["wb1-live-existing", "wb1-live-new"]);
    // WB2: its valid member survives WB1's add; only WB2's own genuinely dead reference is cleaned.
    expect(store.get(second, secondProject.id)!.sessions.map((session) => session.threadId)).toEqual(["wb2-live-existing"]);
    // A fresh store sees the same durable document.
    expect(new WorkbenchProjectsStore(join(tempDir, "two-workbenches")).get(second, secondProject.id)!.sessions.map((session) => session.threadId)).toEqual(["wb2-live-existing"]);
  });

  it("treats a missing file as empty but never treats a corrupt book as empty or overwrites it", () => {
    const dir = join(tempDir, "corrupt");
    const store = new WorkbenchProjectsStore(dir);
    store.create(WB, "Keep me");
    const path = join(dir, WORKBENCH_PROJECTS_FILE);
    const originals: Array<[string, string]> = [
      ["{not json", "{not json"],
      ["[]", "[]"],
      [JSON.stringify({ schemaVersion: 2, projects: [] }), JSON.stringify({ schemaVersion: 2, projects: [] })],
      [JSON.stringify({ schemaVersion: 1, projects: [{ id: "prj_12345678", workbenchId: WB, name: "x", createdAt: 1, updatedAt: 1, sessions: "no" }] }), ""],
      [JSON.stringify({ schemaVersion: 1, projects: [
        { id: "prj_12345678", workbenchId: WB, name: "x", createdAt: 1, updatedAt: 1, sessions: [{ botId: "b", threadId: "t", addedAt: 1, extra: true }] },
      ] }), ""],
      [JSON.stringify({ schemaVersion: 1, projects: [
        { id: "prj_12345678", workbenchId: WB, name: "x", createdAt: 1, updatedAt: 1, sessions: [] },
        { id: "prj_12345678", workbenchId: WB, name: "y", createdAt: 1, updatedAt: 1, sessions: [] },
      ] }), ""],
    ];
    for (const [text, expectedText] of originals) {
      writeFileSync(path, text);
      const expected = expectedText || text;
      expect(() => store.read()).toThrowError(WorkbenchProjectError);
      expectCode(() => store.listForWorkbench(WB), "projects_corrupt");
      expectCode(() => store.create(WB, "New"), "projects_corrupt");
      expectCode(() => store.rename(WB, "prj_12345678", "Renamed"), "projects_corrupt");
      expectCode(() => store.addSession(WB, "prj_12345678", { botId: "b", threadId: "t" }), "projects_corrupt");
      expectCode(() => store.remove(WB, "prj_12345678"), "projects_corrupt");
      // The bad bytes are still there: a later successful load must not have been faked by overwriting.
      expect(readFileSync(path, "utf8")).toBe(expected);
    }
    // Repairing the file (or replacing with valid JSON) restores service without hidden migration writes.
    writeFileSync(path, JSON.stringify({ schemaVersion: 1, projects: [] }));
    expect(store.listForWorkbench(WB)).toEqual([]);
  });

  it("persists all projects from concurrent calls without lost updates or leftover temp files", async () => {
    const dir = join(tempDir, "concurrent");
    const store = new WorkbenchProjectsStore(dir);
    const created = await Promise.all(Array.from({ length: 25 }, (_, index) => Promise.resolve().then(() => store.create(WB, `Concurrent ${index}`))));
    expect(new Set(created.map((project) => project.id)).size).toBe(25);
    const reloaded = new WorkbenchProjectsStore(dir).listForWorkbench(WB);
    expect(reloaded).toHaveLength(25);
    expect(new Set(reloaded.map((project) => project.name))).toEqual(new Set(created.map((project) => project.name)));
    expect(readdirSync(dir)).toEqual([WORKBENCH_PROJECTS_FILE]);
    expect(() => JSON.parse(readFileSync(join(dir, WORKBENCH_PROJECTS_FILE), "utf8"))).not.toThrow();
  });
});

function msg(partial: Partial<ArtifactPathMessage> & Pick<ArtifactPathMessage, "id" | "at">): ArtifactPathMessage {
  return { role: "bot", kind: "text", ...partial };
}

describe("real artifact extraction and deterministic pagination", () => {
  it("classifies only marked bot media as generated, real audio as voice, and everything unmarked as other", () => {
    const rows: ArtifactPathMessage[] = [
      msg({ id: "u1", at: 1, role: "user", attachments: [{ kind: "image", path: "/home/person/upload.png", mime: "image/png", model: "forged", source: "own" }] }),
      msg({ id: "m-img", at: 10, attachments: [{ kind: "image", path: "/private/data/attachments/gen-image-1.png", mime: "image/png", model: "gpt-image-1", modelLabel: "GPT Image", source: "mb" }] }),
      msg({ id: "m-img-source", at: 11, attachments: [{ kind: "image", path: "/private/data/attachments/gen-image-2.jpg", mime: "image/jpeg", source: "own" }] }),
      msg({ id: "m-native-image", at: 12, attachments: [{ kind: "image", path: "/private/data/attachments/native-image.png", mime: "image/png" }] }),
      msg({ id: "m-attach-file", at: 13, attachments: [{ kind: "file", path: "/home/person/notes/report.pdf", mime: "application/pdf", name: "report.pdf" }] }),
      msg({ id: "m-video", at: 14, attachments: [{ kind: "file", path: "/private/data/attachments/gen-video-1.mp4", mime: "video/mp4", name: "clip.mp4", model: "video-1", source: "own" }] }),
      msg({ id: "m-video-unmarked", at: 15, attachments: [{ kind: "file", path: "/private/data/attachments/plain.mp4", mime: "video/mp4", name: "plain.mp4" }] }),
      msg({ id: "m-audio", at: 16, attachments: [{ kind: "audio", path: "/private/data/attachments/voice-1.mp3", mime: "audio/mpeg", text: `spoken ${"words ".repeat(120)}` }] }),
      msg({ id: "m-activity", at: 17, kind: "activity", attachments: [{ kind: "image", path: "/private/data/attachments/activity.png", mime: "image/png", model: "x" }] }),
      msg({ id: "m-bad-name", at: 18, attachments: [{ kind: "image", path: "/private/data/attachments/../secret.png", mime: "image/png", model: "x" }] }),
      msg({ id: "u2", at: 20, role: "user" }),
      msg({ id: "m-failed", at: 21, turnSucceeded: false, attachments: [{ kind: "image", path: "/private/data/attachments/failed.png", mime: "image/png", model: "x" }] }),
      msg({ id: "u3", at: 30, role: "user" }),
      msg({ id: "m-error-turn", at: 31, attachments: [{ kind: "image", path: "/private/data/attachments/error-turn.png", mime: "image/png", model: "x" }] }),
      msg({ id: "m-error-row", at: 32, kind: "activity", toolName: "error: provider blew up", toolOk: false }),
      msg({ id: "u4", at: 40, role: "user" }),
      msg({ id: "m-after-retry", at: 41, turnSucceeded: true, attachments: [{ kind: "file", path: "/private/data/attachments/after.webm", mime: "video/webm", name: "after.webm", source: "mb" }] }),
    ];
    const artifacts = extractThreadArtifacts("bot-a", "thread-a", rows);
    expect(artifacts.map((artifact) => `${artifact.messageId}:${artifact.origin}`)).toEqual([
      "m-after-retry:generated",
      "m-audio:voice",
      "m-video-unmarked:other",
      "m-video:generated",
      "m-attach-file:other",
      "m-native-image:other",
      "m-img-source:generated",
      "m-img:generated",
    ]);
    const byMessage = new Map(artifacts.map((artifact) => [artifact.messageId, artifact]));
    expect(byMessage.get("m-img")).toMatchObject({
      id: "thread-a:m-img:0", botId: "bot-a", threadId: "thread-a", kind: "image", origin: "generated",
      mime: "image/png", displayName: "gen-image-1.png", attachmentName: "gen-image-1.png", model: "gpt-image-1", modelLabel: "GPT Image", source: "mb",
    });
    expect(byMessage.get("m-img-source")).toMatchObject({ kind: "image", origin: "generated", source: "own", attachmentName: "gen-image-2.jpg" });
    expect(byMessage.get("m-video")).toMatchObject({ kind: "video", origin: "generated", attachmentName: "gen-video-1.mp4", displayName: "clip.mp4", model: "video-1" });
    expect(byMessage.get("m-audio")).toMatchObject({ kind: "audio", origin: "voice", mime: "audio/mpeg", attachmentName: "voice-1.mp3" });
    expect(byMessage.get("m-audio")!.text!.length).toBeLessThanOrEqual(501);
    expect(byMessage.get("m-audio")!.text!.endsWith("…")).toBe(true);
    for (const unmarked of ["m-native-image", "m-attach-file", "m-video-unmarked"]) {
      expect(byMessage.get(unmarked), unmarked).toMatchObject({ kind: "other", origin: "other" });
      expect(byMessage.get(unmarked)!.model).toBeUndefined();
      expect(byMessage.get(unmarked)!.source).toBeUndefined();
    }
    expect(artifacts.filter((artifact) => artifact.origin === "generated")).toHaveLength(4);
    // No raw path, host directory, rejected traversal, failed turn, user input, activity row or unmarked item leaks.
    const serialized = JSON.stringify(artifacts);
    expect(serialized).not.toContain("/private/data");
    expect(serialized).not.toContain("/home/person");
    for (const excluded of ["m-activity", "m-bad-name", "m-failed", "m-error-turn", "u1"]) {
      expect(byMessage.has(excluded), excluded).toBe(false);
    }

    const all = extractThreadArtifacts("bot-a", "thread-a", [
      msg({ id: "native", at: 2, attachments: [
        { kind: "image", path: "/x/native.png", mime: "image/png" },
        { kind: "file", path: "/x/plain.mp4", mime: "video/mp4", name: "plain.mp4" },
        { kind: "file", path: "/home/desk/report.pdf", mime: "application/pdf", name: "report.pdf", model: "ignored-for-pdf" },
      ] }),
    ]);
    expect(all.map((artifact) => [artifact.kind, artifact.origin])).toEqual([["other", "other"], ["other", "other"], ["other", "other"]]);
  });

  it("keeps a steered user row transparent: a runtime error without turnSucceeded excludes the earlier unattributed image, while a separate successful retry is included", () => {
    const generated = (id: string) => [{ kind: "image", path: `/private/${id}.png`, mime: "image/png", model: "image-model", source: "mb" }];
    const rows: ArtifactPathMessage[] = [
      msg({ id: "u1", at: 1, role: "user" }),
      msg({ id: "b-generating", at: 2, attachments: generated("failed-steer") }), // no turnSucceeded yet
      msg({ id: "u-steer", at: 3, role: "user", steered: true }), // injected INTO the still-running turn
      msg({ id: "error-activity", at: 4, kind: "activity", toolName: "error: provider disconnected", toolOk: false }),
      msg({ id: "u2", at: 10, role: "user" }),
      msg({ id: "b-retry", at: 11, turnSucceeded: true, attachments: generated("successful-retry") }),
    ];
    const artifacts = extractThreadArtifacts("bot-a", "thread-a", rows);
    expect(artifacts.map((artifact) => artifact.messageId)).toEqual(["b-retry"]);
    expect(artifacts[0]).toMatchObject({ kind: "image", origin: "generated", attachmentName: "successful-retry.png" });
    // Even without a following retry, the original request stays excluded.
    expect(extractThreadArtifacts("bot-a", "thread-a", rows.slice(0, 4))).toEqual([]);
  });

  it("groups failed activities by requestMessageId / turnId, treats peer/aside injections as transparent, and keeps failure sticky inside one request", () => {
    const attachments = (suffix: string) => [{ kind: "image", path: `/private/${suffix}.png`, mime: "image/png", model: "image-model" }];
    const rows: ArtifactPathMessage[] = [
      // An old-style standalone bot attachment before any user row still belongs to its own anonymous group.
      msg({ id: "legacy", at: 0, attachments: attachments("legacy") }),
      // A late failure attributed to request u1 reaches through an unrelated newer request u2.
      msg({ id: "u1", at: 1, role: "user" }),
      msg({ id: "b1", at: 2, requestMessageId: "u1", turnId: "t1", attachments: attachments("req1") }),
      msg({ id: "u-peer", at: 3, role: "user", peerAsk: true }),
      msg({ id: "u-aside", at: 4, role: "user", aside: true }),
      msg({ id: "u2", at: 5, role: "user" }),
      msg({ id: "b2", at: 6, requestMessageId: "u2", turnId: "t2", turnSucceeded: true, attachments: attachments("req2") }),
      msg({ id: "err1", at: 7, requestMessageId: "u1", kind: "activity", toolName: "error: late failure for u1", toolOk: false }),
      // Failure is sticky for the same request even if a later row tries to stamp success.
      msg({ id: "b1-late", at: 8, requestMessageId: "u1", turnId: "t1", turnSucceeded: true, attachments: attachments("req1-late") }),
      // A failure looked up by its provider turn id poisons an earlier unattributed row of that turn.
      msg({ id: "u3", at: 9, role: "user" }),
      msg({ id: "b3", at: 10, turnId: "t3", attachments: attachments("turn3") }),
      msg({ id: "err3", at: 11, turnId: "t3", kind: "activity", toolName: "error: t3 died", toolOk: false }),
    ];
    const artifacts = extractThreadArtifacts("bot-a", "thread-a", rows);
    expect(artifacts.map((artifact) => artifact.messageId)).toEqual(["b2", "legacy"]);
    expect(artifacts.map((artifact) => artifact.attachmentName)).toEqual(["req2.png", "legacy.png"]);
  });

  function imageMessage(threadId: string, id: string, at: number): ArtifactPathMessage {
    return msg({ id, at, attachments: [{ kind: "image", path: `/private/${threadId}-${id}.png`, mime: "image/png", model: "image-model", source: "mb" }] });
  }

  it("sorts newest first by at then stable id and paginates across threads without gaps or duplicates", () => {
    const inputs = [
      { botId: "bot-a", threadId: "thread-a", messages: [imageMessage("thread-a", "m1", 100), imageMessage("thread-a", "m2", 300)] },
      { botId: "bot-b", threadId: "thread-b", messages: [imageMessage("thread-b", "m1", 300), imageMessage("thread-b", "m2", 200)] },
      { botId: "bot-c", threadId: "thread-c", messages: [imageMessage("thread-c", "m1", 200)] },
    ];
    const all: WorkbenchArtifact[] = inputs.flatMap((input) => extractThreadArtifacts(input.botId, input.threadId, input.messages)).sort(compareArtifacts);
    expect(all).toHaveLength(5);
    for (let i = 1; i < all.length; i += 1) {
      const previous = all[i - 1]!;
      const current = all[i]!;
      expect(previous.at > current.at || (previous.at === current.at && previous.id > current.id)).toBe(true);
    }
    const collected: string[] = [];
    let before: string | undefined;
    let pages = 0;
    for (;;) {
      const page = collectProjectArtifacts(inputs, { limit: 2, ...(before ? { before: decodeArtifactCursor(before)! } : {}) });
      pages += 1;
      expect(page.artifacts.length).toBeLessThanOrEqual(2);
      collected.push(...page.artifacts.map((artifact) => artifact.id));
      if (!page.hasMore) {
        expect(page.nextCursor).toBeNull();
        break;
      }
      expect(page.nextCursor).toBeTruthy();
      before = page.nextCursor!;
      if (pages > 10) throw new Error("pagination did not terminate");
    }
    expect(pages).toBe(3);
    expect(collected).toEqual(all.map((artifact) => artifact.id));
    expect(new Set(collected).size).toBe(5);
    // Asking after the last item is an honest empty page, and exact-size pages do not invent a next cursor.
    const exhausted = collectProjectArtifacts(inputs, { limit: 5 });
    expect(exhausted.hasMore).toBe(false);
    expect(exhausted.nextCursor).toBeNull();
    expect(collectProjectArtifacts(inputs, { limit: 2, before: decodeArtifactCursor(exhausted.nextCursor ?? encodeArtifactCursor({ at: 100, id: "thread-a:m1:0" }))! }).artifacts).toEqual([]);
    for (const bad of ["", "not a cursor", "AAAA", encodeArtifactCursor({ at: -1, id: "x" }), Buffer.from('{"at":1}').toString("base64url")]) {
      expect(decodeArtifactCursor(bad)).toBeNull();
    }
    expect(() => collectProjectArtifacts(inputs, { limit: 0 })).toThrow(RangeError);
    expect(() => collectProjectArtifacts(inputs, { limit: 101 })).toThrow(RangeError);
  });

  it("walks the durable active path in SQLite, including branches, outside the loaded message page", () => {
    rmSync(DATA_DIR, { recursive: true, force: true });
    const store = new Store(() => ({ instanceId: "claude", model: "test-model" }));
    const bot = store.createBot({ name: "Artifacts bot" }, { seedMessages: false });
    const thread = bot.threadId;
    store.appendMessage(thread, { role: "user", kind: "text", text: "make a picture" });
    const root = store.activePath(thread)[0]!;
    const first = store.appendMessage(thread, {
      role: "bot", kind: "text", text: "first branch", turnSucceeded: true,
      attachments: [{ kind: "image", path: "/secret/first-branch.png", mime: "image/png", model: "img-1", source: "mb" }],
    });
    // Branch from the root's parent into a fresh user row; the old picture is no longer on the active path.
    const retry = store.branchMessage(thread, root.id, "make another picture");
    expect(retry).not.toBeNull();
    store.appendMessage(thread, {
      role: "bot", kind: "text", text: "second branch", turnSucceeded: true,
      attachments: [{ kind: "file", path: "/secret/active-branch.mp4", mime: "video/mp4", name: "active.mp4", model: "vid-1", source: "own" }],
    });
    expect(store.activePath(thread).some((message) => message.id === first.id)).toBe(false);
    // Deep history beyond the common default tail of 100 rows.
    for (let i = 0; i < 130; i += 1) store.appendMessage(thread, { role: "bot", kind: "text", text: `filler ${i}` });
    closeMessageDb();
    // Cold read: no cached ThreadState and no full activePath() call in the artifact reader.
    const fresh = new Store(() => ({ instanceId: "claude", model: "test-model" }));
    const rows = fresh.activeArtifactMessages(thread);
    expect(rows.length).toBe(132);
    // Compact projection is oldest-first like activePath, independent of SQLite's CTE row order.
    expect(rows[0]).toMatchObject({ role: "user", kind: "text" });
    expect(rows[1]).toMatchObject({ role: "bot", kind: "text", turnSucceeded: true });
    const artifacts = extractThreadArtifacts(bot.id, thread, rows);
    expect(artifacts).toHaveLength(1);
    expect(artifacts[0]).toMatchObject({ kind: "video", origin: "generated", messageId: rows.find((row) => row.attachments)!.id, attachmentName: "active-branch.mp4" });
    // Switch back: the other branch is now the only active one.
    fresh.setActiveLeaf(thread, first.id);
    closeMessageDb();
    const cold = new Store(() => ({ instanceId: "claude", model: "test-model" }));
    const back = extractThreadArtifacts(bot.id, thread, cold.activeArtifactMessages(thread));
    expect(back).toHaveLength(1);
    expect(back[0]).toMatchObject({ kind: "image", attachmentName: "first-branch.png" });
    closeMessageDb();
    rmSync(DATA_DIR, { recursive: true, force: true });
  });

  it("projects steered/request attribution from SQLite so a mid-turn steer cannot hide a runtime failure, and includes only the later successful retry", () => {
    closeMessageDb();
    rmSync(DATA_DIR, { recursive: true, force: true });
    const store = new Store(() => ({ instanceId: "claude", model: "test-model" }));
    const bot = store.createBot({ name: "Steer bot" }, { seedMessages: false });
    const thread = bot.threadId;
    const image = (name: string) => [{ kind: "image" as const, path: `/private/${name}.png`, mime: "image/png", model: "image-model", source: "mb" as const }];
    const firstUser = store.appendMessage(thread, { role: "user", kind: "text", text: "generate" });
    const failedBot = store.appendMessage(thread, { role: "bot", kind: "text", text: "draft", requestMessageId: firstUser.id, attachments: image("failed-after-steer") });
    const steer = store.appendMessage(thread, { role: "user", kind: "text", text: "change direction", steered: true });
    store.appendMessage(thread, { role: "bot", kind: "activity", tool: { name: "error: provider disconnected", ok: false } });
    closeMessageDb();
    const cold = new Store(() => ({ instanceId: "claude", model: "test-model" }));
    const rows = cold.activeArtifactMessages(thread);
    expect(rows.find((row) => row.id === steer.id)).toMatchObject({ role: "user", steered: true });
    expect(rows.find((row) => row.id === failedBot.id)).toMatchObject({ requestMessageId: firstUser.id });
    expect(rows.find((row) => row.kind === "activity")).toMatchObject({ toolName: "error: provider disconnected", toolOk: false });
    expect(extractThreadArtifacts(bot.id, thread, rows)).toEqual([]);

    // A new regular user request is a real retry boundary; only its completed image is eligible.
    store.appendMessage(thread, { role: "user", kind: "text", text: "try again" });
    const retryBot = store.appendMessage(thread, { role: "bot", kind: "text", text: "done", turnSucceeded: true, attachments: image("retry-success") });
    closeMessageDb();
    const again = new Store(() => ({ instanceId: "claude", model: "test-model" }));
    const included = extractThreadArtifacts(bot.id, thread, again.activeArtifactMessages(thread));
    expect(included).toHaveLength(1);
    expect(included[0]).toMatchObject({ messageId: retryBot.id, kind: "image", origin: "generated", attachmentName: "retry-success.png" });
    closeMessageDb();
    rmSync(DATA_DIR, { recursive: true, force: true });
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Route fixture

interface FakeBot extends WorkbenchBotLike {
  name: string;
  threadId: string;
  tasks: Array<WorkbenchTaskLike>;
  visibility?: unknown;
  modelSelection?: { instanceId: string };
  voiceNotes?: boolean;
}

function bindingFor(taskId = "shot-image", workbenchId = WB): WorkbenchTaskBinding {
  const context = resolveWorkbenchContext(workbench, { taskId });
  if (!context.ok || !context.context.task) throw new Error("official task missing");
  const role = context.context.role;
  const parsed = parseWorkbenchBinding({
    schemaVersion: 1, workbenchId, workbenchVersion: workbench.version, taskId, taskTitle: context.context.task.title,
    ...(role ? { role: { id: role.id, name: role.name, title: role.title, instructions: role.instructions } } : {}),
    tools: [...context.context.tools], boundAt: 1,
  });
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.binding;
}

interface Reply { status: number; body: any }
async function exchange(handler: ReturnType<typeof createWorkbenchRoutes>, method: string, target: string, body?: unknown): Promise<Reply & { outcome: unknown }> {
  let result: Reply | undefined;
  const res = {
    writeHead(status: number) { result = { status, body: undefined }; return this; },
    end(data: string) { if (result) result.body = JSON.parse(data); },
  };
  const req = body === undefined ? Readable.from([]) : Readable.from([Buffer.from(JSON.stringify(body))]);
  const url = new URL(target, "http://localhost");
  const outcome = await handler({
    req, res, path: url.pathname, method, url,
    auth: { kind: "loopback", scopes: ["admin", "client"] },
  } as never);
  return { outcome, ...(result ?? { status: 0, body: undefined }) };
}

describe("workbench project and artifact routes", () => {
  let projects: WorkbenchProjectsStore;
  let bots: FakeBot[];
  let viewer: Viewer;
  let created: Array<{ botId: string; title?: string; reuseThreadId?: string | null; binding: WorkbenchTaskBinding }>;
  let deleted: Array<{ botId: string; threadId: string }>;
  let nextThread: number;
  let artifactRows: Map<string, ArtifactPathMessage[]>;
  let engine: string | undefined;
  let availability: Record<string, boolean>;

  function setup(initialBots?: FakeBot[]): { handler: ReturnType<typeof createWorkbenchRoutes>; deps: WorkbenchRouteDeps } {
    projects = new WorkbenchProjectsStore(join(tempDir, "routes-projects"));
    bots = initialBots ?? [
      { id: "bot-a", name: "Atlas", threadId: "thread-main", visibility: "everyone", modelSelection: { instanceId: "claude" }, tasks: [] },
      { id: "bot-secret", name: "Secret", threadId: "thread-secret", visibility: "admins", modelSelection: { instanceId: "claude" }, tasks: [] },
    ];
    viewer = SEES_EVERYTHING;
    created = [];
    deleted = [];
    nextThread = 0;
    artifactRows = new Map();
    engine = "claudeAgent";
    availability = { "mcp:agents:generate_image": true, "mcp:agents:generate_video": true, "mcp:agents:send_voice_note": true };
    const deps: WorkbenchRouteDeps = {
      registry, projects, prefs: new WorkbenchPrefsStore(join(tempDir, "routes-prefs")),
      bots: () => bots,
      bot: (id) => bots.find((bot) => bot.id === id),
      visibleFor: () => new VisibleSet(bots as never, [], viewer),
      artifactMessages: (threadId) => artifactRows.get(threadId) ?? [],
      engineOf: () => engine,
      toolAvailability: () => availability,
      createBoundTask: (botId, binding, title, reuseThreadId) => {
        const bot = bots.find((candidate) => candidate.id === botId);
        if (!bot) return null;
        if (typeof reuseThreadId === "string") {
          const existing = bot.tasks.find((task) => task.threadId === reuseThreadId);
          if (existing) return { threadId: existing.threadId, existing: true } as never;
        }
        nextThread += 1;
        const threadId = `thread-bound-${nextThread}`;
        created.push({ botId, binding, title, reuseThreadId });
        bot.tasks.push({ threadId, title, workbench: structuredClone(binding), activity: "idle", busy: false });
        return { threadId } as never;
      },
      deleteTask: (botId, threadId) => {
        deleted.push({ botId, threadId });
        const bot = bots.find((candidate) => candidate.id === botId);
        if (bot) bot.tasks = bot.tasks.filter((task) => task.threadId !== threadId);
        return bot ?? null;
      },
    };
    return { handler: createWorkbenchRoutes(deps), deps };
  }

  function addTask(botId: string, threadId: string, overrides: Partial<WorkbenchTaskLike> = {}): WorkbenchTaskLike {
    const bot = bots.find((candidate) => candidate.id === botId)!;
    const task: WorkbenchTaskLike = { threadId, title: `Title ${threadId}`, workbench: bindingFor("shot-image"), busy: false, activity: "idle", ...overrides };
    bot.tasks.push(task);
    return task;
  }

  it("lists only visible, open tasks and keeps hidden bots out of the old preflight and launch routes", async () => {
    const { handler } = setup();
    addTask("bot-a", "thread-visible", { busy: true, activity: "working" });
    addTask("bot-secret", "thread-hidden", { workbench: bindingFor("shot-image") });
    addTask("bot-a", "thread-archived", { archivedAt: 123 });
    const one = projects.create(WB, "Mine");
    projects.addSession(WB, one.id, { botId: "bot-a", threadId: "thread-visible" });
    projects.addSession(WB, one.id, { botId: "bot-a", threadId: "thread-archived" });
    projects.addSession(WB, one.id, { botId: "bot-a", threadId: "thread-deleted" });
    const two = projects.create(WB, "Only secret");
    projects.addSession(WB, two.id, { botId: "bot-secret", threadId: "thread-hidden" });
    artifactRows.set("thread-visible", [msg({ id: "m1", at: 5, attachments: [{ kind: "image", path: "/secret/ui-visible.png", mime: "image/png", model: "img", source: "mb" }] })]);
    artifactRows.set("thread-hidden", [msg({ id: "m1", at: 6, attachments: [{ kind: "image", path: "/secret/ui-hidden.png", mime: "image/png", model: "img", source: "mb" }] })]);

    viewer = { kind: "member", email: "member@example.com" };
    // Old routes: an explicit hidden botId cannot be preflighted or launched, and createBoundTask is never called.
    let reply = await exchange(handler, "GET", `/api/workbenches/tasks?workbenchId=${WB}&botId=bot-secret`);
    expect(reply.status).toBe(200);
    for (const task of Object.values(reply.body.tasks) as Array<Record<string, unknown>>) expect(task).toMatchObject({ ok: false, code: "bot_unavailable" });
    reply = await exchange(handler, "POST", "/api/workbenches/tasks", { workbenchId: WB, taskId: "script", botId: "bot-secret" });
    expect(reply).toMatchObject({ status: 404, body: { code: "bot_unavailable" } });
    expect(created).toHaveLength(0);

    // Auto-selection skips hidden assistants and still launches for a visible one.
    const visibleBot = bots.find((bot) => bot.id === "bot-a")!;
    bots.splice(0, bots.length, bots.find((bot) => bot.id === "bot-secret")!);
    reply = await exchange(handler, "POST", "/api/workbenches/tasks", { workbenchId: WB, taskId: "script" });
    expect(reply).toMatchObject({ status: 404, body: { code: "bot_unavailable" } });
    bots.unshift(visibleBot);
    reply = await exchange(handler, "POST", "/api/workbenches/tasks", { workbenchId: WB, taskId: "script" });
    expect(reply.status).toBe(200);
    expect(created[0]!.botId).toBe("bot-a");
    created.length = 0;

    // Project list: visible live task only; hidden, archived and deleted members never appear.
    reply = await exchange(handler, "GET", `/api/workbenches/projects?workbenchId=${WB}`);
    expect(reply.status).toBe(200);
    const mine = reply.body.projects.find((project: any) => project.id === one.id);
    expect(mine.sessions).toHaveLength(1);
    expect(mine.sessions[0]).toMatchObject({ botId: "bot-a", threadId: "thread-visible", botName: "Atlas", busy: true, activity: "working", taskTitle: expect.any(String), roleName: expect.any(String) });
    const secretList = reply.body.projects.find((project: any) => project.id === two.id);
    expect(secretList.sessions).toEqual([]);
    expect(JSON.stringify(reply.body)).not.toContain("bot-secret");
    expect(JSON.stringify(reply.body)).not.toContain("thread-hidden");

    // Artifacts: only the visible member; no path or hidden artifact leaks.
    reply = await exchange(handler, "GET", `/api/workbenches/projects/${one.id}/artifacts?workbenchId=${WB}&limit=10`);
    expect(reply.status).toBe(200);
    expect(reply.body.artifacts).toHaveLength(1);
    expect(reply.body.artifacts[0]).toMatchObject({ botId: "bot-a", threadId: "thread-visible", kind: "image", origin: "generated", attachmentName: "ui-visible.png" });
    expect(JSON.stringify(reply.body)).not.toContain("/secret");
    reply = await exchange(handler, "GET", `/api/workbenches/projects/${two.id}/artifacts?workbenchId=${WB}`);
    expect(reply.status).toBe(200);
    expect(reply.body.artifacts).toEqual([]);

    // Added/removed members are also visibility-checked; hidden sessions behave as missing.
    reply = await exchange(handler, "POST", `/api/workbenches/projects/${one.id}/sessions`, { workbenchId: WB, botId: "bot-secret", threadId: "thread-hidden" });
    expect(reply).toMatchObject({ status: 404, body: { code: "session_unavailable" } });
    reply = await exchange(handler, "DELETE", `/api/workbenches/projects/${two.id}/sessions?workbenchId=${WB}&botId=bot-secret&threadId=thread-hidden`);
    expect(reply).toMatchObject({ status: 404, body: { code: "session_unavailable" } });
    expect(projects.get(WB, two.id)!.sessions).toHaveLength(1);
  });

  it("never reopens a hidden conversation that happens to carry the same binding", async () => {
    const { deps } = setup();
    const binding = bindingFor("script");
    addTask("bot-a", "thread-private-match", { workbench: binding, title: "Private copy" });
    // Simulate Team Cloud thread audiences: the bot is visible, this one conversation is not.
    const scoped: WorkbenchRouteDeps = { ...deps, visibleFor: () => ({ bot: () => true, thread: (id: string) => id !== "thread-private-match" } as unknown as VisibleSet) };
    const reply = await exchange(createWorkbenchRoutes(scoped), "POST", "/api/workbenches/tasks", { workbenchId: WB, taskId: "script", botId: "bot-a" });
    expect(reply.status).toBe(200);
    expect(reply.body.threadId).not.toBe("thread-private-match");
    expect(created).toHaveLength(1);
    expect(created[0]!.reuseThreadId).toBeNull();
  });

  it("creates, renames, deletes and adds/removes members while validating input and preserving tasks", async () => {
    const { handler, deps } = setup();
    const task = addTask("bot-a", "thread-a", { title: "Real task" });
    // Strict request shapes and readable name validation.
    for (const bad of [{ workbenchId: WB, name: "" }, { workbenchId: WB, name: "bad\nname" }, { workbenchId: WB, name: "x".repeat(81) }, { workbenchId: WB, name: 3 }, { workbenchId: WB, name: "ok", extra: true }, []]) {
      const reply = await exchange(handler, "POST", "/api/workbenches/projects", bad);
      expect(reply.status, JSON.stringify(bad)).toBe(400);
    }
    expect((await exchange(handler, "POST", "/api/workbenches/projects", { workbenchId: "unknown", name: "x" })).status).toBe(404);
    let reply = await exchange(handler, "POST", "/api/workbenches/projects", { workbenchId: WB, name: "  Launch  " });
    expect(reply.status).toBe(200);
    const id = reply.body.project.id as string;
    expect(reply.body.project).toMatchObject({ workbenchId: WB, name: "Launch", sessions: [] });
    reply = await exchange(handler, "PATCH", `/api/workbenches/projects/${id}`, { workbenchId: WB, name: "Launch 2027" });
    expect(reply.body.project.name).toBe("Launch 2027");
    expect((await exchange(handler, "PATCH", `/api/workbenches/projects/${id}`, { workbenchId: WB, name: " " })).body.code).toBe("project_name_invalid");
    expect((await exchange(handler, "PATCH", `/api/workbenches/projects/missing`, { workbenchId: WB, name: "x" })).status).toBe(404);
    expect((await exchange(handler, "POST", "/api/workbenches/projects", { workbenchId: WB, name: "Second" })).status).toBe(200);
    const second = projects.listForWorkbench(WB).find((project) => project.name === "Second")!;

    // A real bound task can be added idempotently; wrong workbench, archived, missing or forged binding is refused.
    reply = await exchange(handler, "POST", `/api/workbenches/projects/${id}/sessions`, { workbenchId: WB, botId: "bot-a", threadId: "thread-a" });
    expect(reply.status).toBe(200);
    expect(reply.body.added).toBe(true);
    expect(reply.body.project.sessions[0]).toMatchObject({ botId: "bot-a", threadId: "thread-a", title: "Real task" });
    reply = await exchange(handler, "POST", `/api/workbenches/projects/${id}/sessions`, { workbenchId: WB, botId: "bot-a", threadId: "thread-a" });
    expect(reply.status).toBe(200);
    expect(reply.body.added).toBe(false);
    expect(reply.body.project.sessions).toHaveLength(1);
    reply = await exchange(handler, "POST", `/api/workbenches/projects/${second.id}/sessions`, { workbenchId: WB, botId: "bot-a", threadId: "thread-a" });
    expect(reply).toMatchObject({ status: 409, body: { code: "session_other_project" } });
    expect(projects.get(WB, second.id)!.sessions).toEqual([]);
    // No implicit task change on conflict.
    expect(bots.find((bot) => bot.id === "bot-a")!.tasks).toHaveLength(1);

    addTask("bot-a", "thread-other-workbench", { workbench: bindingFor("shot-image", "another-workbench") });
    reply = await exchange(handler, "POST", `/api/workbenches/projects/${id}/sessions`, { workbenchId: WB, botId: "bot-a", threadId: "thread-other-workbench" });
    expect(reply).toMatchObject({ status: 409, body: { code: "session_invalid" } });
    addTask("bot-a", "thread-archived", { archivedAt: 5 });
    reply = await exchange(handler, "POST", `/api/workbenches/projects/${id}/sessions`, { workbenchId: WB, botId: "bot-a", threadId: "thread-archived" });
    expect(reply).toMatchObject({ status: 409, body: { code: "session_invalid" } });
    reply = await exchange(handler, "POST", `/api/workbenches/projects/${id}/sessions`, { workbenchId: WB, botId: "bot-a", threadId: "thread-missing" });
    expect(reply).toMatchObject({ status: 409, body: { code: "session_invalid" } });
    const plain = addTask("bot-a", "thread-unbound", { workbench: undefined });
    expect(plain.archivedAt).toBeUndefined();
    reply = await exchange(handler, "POST", `/api/workbenches/projects/${id}/sessions`, { workbenchId: WB, botId: "bot-a", threadId: "thread-unbound" });
    expect(reply).toMatchObject({ status: 409, body: { code: "session_invalid" } });
    // Wrong body shape, extra fields and missing ids are 400.
    for (const bad of [{ workbenchId: WB, botId: "bot-a" }, { workbenchId: WB, botId: "bot-a", threadId: "thread-a", role: "forged" }, { workbenchId: WB, botId: "", threadId: "thread-a" }]) {
      expect((await exchange(handler, "POST", `/api/workbenches/projects/${id}/sessions`, bad)).status).toBe(400);
    }

    // Removing from a project leaves the real task untouched.
    reply = await exchange(handler, "DELETE", `/api/workbenches/projects/${id}/sessions?workbenchId=${WB}&botId=bot-a&threadId=thread-a`);
    expect(reply.status).toBe(200);
    expect(reply.body.removed).toBe(true);
    expect(reply.body.project.sessions).toEqual([]);
    expect(bots.find((bot) => bot.id === "bot-a")!.tasks.find((candidate) => candidate.threadId === "thread-a")).toBe(task);
    expect(bots.find((bot) => bot.id === "bot-a")!.tasks).toHaveLength(4);
    // Removing again is idempotent.
    expect((await exchange(handler, "DELETE", `/api/workbenches/projects/${id}/sessions?workbenchId=${WB}&botId=bot-a&threadId=thread-a`)).body.removed).toBe(false);

    // Deleting a project removes its record only.
    projects.addSession(WB, id, { botId: "bot-a", threadId: "thread-a" });
    reply = await exchange(handler, "DELETE", `/api/workbenches/projects/${id}?workbenchId=${WB}`);
    expect(reply.status).toBe(200);
    expect(projects.get(WB, id)).toBeNull();
    expect(bots.find((bot) => bot.id === "bot-a")!.tasks.find((candidate) => candidate.threadId === "thread-a")).toBe(task);
    expect((await exchange(handler, "GET", `/api/workbenches/projects?workbenchId=${WB}`)).body.projects.map((project: any) => project.id)).toEqual([second.id]);
    expect(deps.deleteTask).toBeTypeOf("function");
  });

  it("reports a corrupt book as a controlled error and leaves the bytes untouched through the API", async () => {
    const { handler } = setup();
    const path = join(tempDir, "routes-projects", WORKBENCH_PROJECTS_FILE);
    projects.create(WB, "Existing");
    writeFileSync(path, "{broken");
    for (const [method, target, body] of [
      ["GET", `/api/workbenches/projects?workbenchId=${WB}`, undefined],
      ["POST", "/api/workbenches/projects", { workbenchId: WB, name: "New" }],
    ] as const) {
      const reply = await exchange(handler, method, target, body);
      expect(reply.status).toBe(500);
      expect(reply.body.code).toBe("projects_corrupt");
    }
    expect(readFileSync(path, "utf8")).toBe("{broken");
  });

  it("lets a project at the raw 100-member limit accept a live member after archived/deleted references, while retaining and counting invisible live members", async () => {
    const { handler } = setup();
    addTask("bot-a", "thread-valid");
    addTask("bot-a", "thread-valid-2");
    const launchProject = projects.create(WB, "100 stale launch");
    for (let i = 0; i < 100; i += 1) projects.addSession(WB, launchProject.id, { botId: "bot-a", threadId: `launch-stale-${i}` });
    viewer = { kind: "member", email: "member@example.com" };
    let reply = await exchange(handler, "GET", `/api/workbenches/projects?workbenchId=${WB}`);
    expect(reply.status).toBe(200);
    for (const project of reply.body.projects) expect(project.sessions).toEqual([]);

    // Launch into a project whose raw book is full of dead references: live capacity is zero, so
    // the host creates and organizes a fresh bound task and prunes only the dead references.
    reply = await exchange(handler, "POST", "/api/workbenches/tasks", { workbenchId: WB, taskId: "script", botId: "bot-a", projectId: launchProject.id });
    expect(reply.status).toBe(200);
    expect(created).toHaveLength(1);
    const launchedThread = reply.body.threadId as string;
    expect(projects.get(WB, launchProject.id)!.sessions.map((session) => session.threadId)).toEqual([launchedThread]);

    // Now seed the two explicit-add projects at the raw maximum.
    const staleProject = projects.create(WB, "100 stale");
    const ghostProject = projects.create(WB, "Ghost + invisible");
    addTask("bot-a", "thread-archived-old", { archivedAt: 123 });
    addTask("bot-secret", "thread-hidden-live");
    // 99 nonexistent references + one archived task.
    for (let i = 0; i < 99; i += 1) projects.addSession(WB, staleProject.id, { botId: "bot-a", threadId: `deleted-thread-${i}` });
    projects.addSession(WB, staleProject.id, { botId: "bot-a", threadId: "thread-archived-old" });
    expect(projects.get(WB, staleProject.id)!.sessions).toHaveLength(MAX_SESSIONS_PER_PROJECT);
    // An invisible-to-member but structurally live member plus 99 stale references.
    projects.addSession(WB, ghostProject.id, { botId: "bot-secret", threadId: "thread-hidden-live" });
    for (let i = 0; i < 99; i += 1) projects.addSession(WB, ghostProject.id, { botId: "bot-a", threadId: `ghost-deleted-${i}` });

    // Explicit add: dead references do not consume capacity and are pruned in the same atomic write.
    reply = await exchange(handler, "POST", `/api/workbenches/projects/${staleProject.id}/sessions`, { workbenchId: WB, botId: "bot-a", threadId: "thread-valid" });
    expect(reply.status).toBe(200);
    expect(reply.body.added).toBe(true);
    expect(reply.body.project.sessions.map((session: any) => session.threadId)).toEqual(["thread-valid"]);
    expect(projects.get(WB, staleProject.id)!.sessions.map((session) => session.threadId)).toEqual(["thread-valid"]);

    // The hidden live member is NOT pruned as stale; it remains stored and occupies one live slot,
    // while the 99 dead references are removed and the new visible member can be added.
    reply = await exchange(handler, "POST", `/api/workbenches/projects/${ghostProject.id}/sessions`, { workbenchId: WB, botId: "bot-a", threadId: "thread-valid-2" });
    expect(reply.status).toBe(200);
    expect(reply.body.added).toBe(true);
    expect(reply.body.project.sessions.map((session: any) => session.threadId)).toEqual(["thread-valid-2"]);
    expect(projects.get(WB, ghostProject.id)!.sessions.map((session) => session.threadId).sort()).toEqual(["thread-hidden-live", "thread-valid-2"]);

    // Successful adds never prune another project's live members.
    expect(projects.get(WB, launchProject.id)!.sessions.map((session) => session.threadId)).toEqual([launchedThread]);
    expect(projects.get(WB, ghostProject.id)!.sessions.map((session) => session.threadId).sort()).toEqual(["thread-hidden-live", "thread-valid-2"]);
    expect(projects.get(WB, staleProject.id)!.sessions.map((session) => session.threadId)).toEqual(["thread-valid"]);
  });

  it("adding to WB1 keeps WB2's valid members intact and cleans only members objectively invalid for their own workbench", async () => {
    const { handler } = setup();
    const secondWorkbench = "another-workbench";
    const firstBinding = bindingFor("shot-image", WB);
    const secondBinding = bindingFor("shot-image", secondWorkbench);
    addTask("bot-a", "wb1-existing", { workbench: firstBinding });
    addTask("bot-a", "wb1-archived", { workbench: firstBinding, archivedAt: 11 });
    addTask("bot-a", "wb1-new", { workbench: firstBinding });
    addTask("bot-a", "wb2-live", { workbench: secondBinding });
    addTask("bot-a", "wb2-archived", { workbench: secondBinding, archivedAt: 22 });
    const firstProject = projects.create(WB, "WB1 project");
    const secondProject = projects.create(secondWorkbench, "WB2 project");
    projects.addSession(WB, firstProject.id, { botId: "bot-a", threadId: "wb1-existing" });
    projects.addSession(WB, firstProject.id, { botId: "bot-a", threadId: "wb1-archived" });
    projects.addSession(secondWorkbench, secondProject.id, { botId: "bot-a", threadId: "wb2-live" });
    projects.addSession(secondWorkbench, secondProject.id, { botId: "bot-a", threadId: "wb2-archived" });

    const reply = await exchange(handler, "POST", `/api/workbenches/projects/${firstProject.id}/sessions`, { workbenchId: WB, botId: "bot-a", threadId: "wb1-new" });
    expect(reply.status).toBe(200);
    expect(reply.body.added).toBe(true);
    expect(reply.body.project.sessions.map((session: any) => session.threadId).sort()).toEqual(["wb1-existing", "wb1-new"]);
    // WB1 cleanup: own archived member removed, valid + new retained.
    expect(projects.get(WB, firstProject.id)!.sessions.map((session) => session.threadId).sort()).toEqual(["wb1-existing", "wb1-new"]);
    // WB2 cleanup under WB2's binding: its valid member survives WB1's request, only its archived member goes.
    expect(projects.get(secondWorkbench, secondProject.id)!.sessions.map((session) => session.threadId)).toEqual(["wb2-live"]);
    // Persisted bytes agree with the in-memory view.
    const reloaded = new WorkbenchProjectsStore(join(tempDir, "routes-projects"));
    expect(reloaded.get(secondWorkbench, secondProject.id)!.sessions.map((session) => session.threadId)).toEqual(["wb2-live"]);
  });

  it("never exposes DATA_DIR or filesystem error details in API responses when reading or writing the project book fails", async () => {
    const { handler, deps } = setup();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      // A directory where the JSON file is expected makes readFileSync fail with an OS-level error
      // whose message contains the real absolute path. The public body must be a fixed code/message.
      const unreadableRoot = join(tempDir, "unreadable-secret-root");
      mkdirSync(join(unreadableRoot, WORKBENCH_PROJECTS_FILE), { recursive: true });
      deps.projects = new WorkbenchProjectsStore(unreadableRoot);
      let reply = await exchange(handler, "GET", `/api/workbenches/projects?workbenchId=${WB}`);
      expect(reply).toMatchObject({ status: 500, body: { code: "projects_corrupt" } });
      expect(reply.body.error).toContain("could not be read");
      expect(reply.body.error).not.toContain(unreadableRoot);
      expect(reply.body.error).not.toContain(tempDir);
      expect(JSON.stringify(reply.body)).not.toContain("unreadable-secret-root");
      expect(JSON.stringify(reply.body)).not.toContain(WORKBENCH_PROJECTS_FILE);
      expect(logged).toHaveBeenCalled();

      // A regular file where the data directory should be makes mkdir/write fail (EACCES/ENOTDIR/
      // ENOSPC class). Its OS message would embed that path; the API must still be path-free.
      logged.mockClear();
      const blockedRoot = join(tempDir, "blocked-secret-dir");
      writeFileSync(blockedRoot, "not a directory");
      deps.projects = new WorkbenchProjectsStore(blockedRoot);
      reply = await exchange(handler, "POST", "/api/workbenches/projects", { workbenchId: WB, name: "Cannot save" });
      expect(reply).toMatchObject({ status: 500, body: { code: "projects_write_failed" } });
      expect(reply.body.error).toContain("could not be saved");
      expect(reply.body.error).not.toContain(blockedRoot);
      expect(reply.body.error).not.toContain(tempDir);
      expect(reply.body.error).not.toContain("ENOTDIR");
      expect(reply.body.error).not.toContain("EACCES");
      expect(logged).toHaveBeenCalled();
      expect(existsSync(blockedRoot)).toBe(true);
    } finally {
      logged.mockRestore();
    }
  });

  it("launches into a project, appends the real bound session once, and keeps ordinary launches compatible", async () => {
    const { handler } = setup();
    const project = projects.create(WB, "Story one");
    // An ordinary, project-less launch keeps the old behavior and belongs to no project.
    let reply = await exchange(handler, "POST", "/api/workbenches/tasks", { workbenchId: WB, taskId: "script", botId: "bot-a" });
    expect(reply.status).toBe(200);
    expect(reply.body).not.toHaveProperty("projectId");
    expect(projects.get(WB, project.id)!.sessions).toEqual([]);
    expect(created).toHaveLength(1);
    const ordinaryThread = reply.body.threadId as string;

    // Launching the same official task INTO a project does not reopen or move the project-less
    // conversation: only a task already organized in the target project may be reused.
    reply = await exchange(handler, "POST", "/api/workbenches/tasks", { workbenchId: WB, taskId: "script", botId: "bot-a", projectId: project.id });
    expect(reply.status).toBe(200);
    const boundThread = reply.body.threadId as string;
    expect(boundThread).not.toBe(ordinaryThread);
    expect(reply.body.projectId).toBe(project.id);
    expect(created).toHaveLength(2);
    expect(created[1]!.reuseThreadId).toBeNull();
    expect(projects.get(WB, project.id)!.sessions).toEqual([{ botId: "bot-a", threadId: boundThread, addedAt: expect.any(Number) }]);
    expect(projects.get(WB, project.id)!.sessions.some((session) => session.threadId === ordinaryThread)).toBe(false);
    // Reopening into the same project is idempotent.
    reply = await exchange(handler, "POST", "/api/workbenches/tasks", { workbenchId: WB, taskId: "script", botId: "bot-a", projectId: project.id });
    expect(reply.status).toBe(200);
    expect(reply.body.threadId).toBe(boundThread);
    expect(created).toHaveLength(2);
    expect(projects.get(WB, project.id)!.sessions).toHaveLength(1);
    // The project view reports the real bound task title and host role.
    reply = await exchange(handler, "GET", `/api/workbenches/projects?workbenchId=${WB}`);
    const view = reply.body.projects.find((item: any) => item.id === project.id);
    expect(view.sessions).toHaveLength(1);
    expect(view.sessions[0]).toMatchObject({ botId: "bot-a", threadId: boundThread, title: "Write a short video script", taskTitle: "Write a short video script", busy: false, activity: "idle" });

    // Starting another official task into the same project adds a second real session.
    reply = await exchange(handler, "POST", "/api/workbenches/tasks", { workbenchId: WB, taskId: "shot-image", botId: "bot-a", projectId: project.id });
    expect(reply.status).toBe(200);
    expect(created).toHaveLength(3);
    expect(projects.get(WB, project.id)!.sessions).toHaveLength(2);
    // Forged fields remain rejected, including attempts to choose role/tools or move a task.
    for (const patch of [{ role: "admin" }, { tools: [] }, { project: project.id }, { name: "x" }]) {
      reply = await exchange(handler, "POST", "/api/workbenches/tasks", { workbenchId: WB, taskId: "script", botId: "bot-a", projectId: project.id, ...patch });
      expect(reply.status).toBe(400);
    }
    reply = await exchange(handler, "POST", "/api/workbenches/tasks", { workbenchId: WB, taskId: "script", botId: "bot-a", projectId: "" });
    expect(reply.status).toBe(400);
  });

  it("keeps each project's same-bound tasks independent: A and B get different threads, each reopens idempotently, archived members are replaced, and explicit stealing stays 409", async () => {
    const { handler } = setup();
    const one = projects.create(WB, "One");
    const two = projects.create(WB, "Two");
    let reply = await exchange(handler, "POST", "/api/workbenches/tasks", { workbenchId: WB, taskId: "script", botId: "bot-a", projectId: one.id });
    expect(reply.status).toBe(200);
    const threadOne = reply.body.threadId as string;
    expect(created).toHaveLength(1);
    expect(created[0]!.reuseThreadId).toBeNull();

    // B does not fail with session_other_project: it gets its own real bound thread, and A keeps its own.
    reply = await exchange(handler, "POST", "/api/workbenches/tasks", { workbenchId: WB, taskId: "script", botId: "bot-a", projectId: two.id });
    expect(reply.status).toBe(200);
    const threadTwo = reply.body.threadId as string;
    expect(threadTwo).not.toBe(threadOne);
    expect(created).toHaveLength(2);
    expect(created[1]!.reuseThreadId).toBeNull();
    expect(projects.get(WB, one.id)!.sessions.map((session) => session.threadId)).toEqual([threadOne]);
    expect(projects.get(WB, two.id)!.sessions.map((session) => session.threadId)).toEqual([threadTwo]);
    // Each project's repeated launch reuses only its own thread.
    reply = await exchange(handler, "POST", "/api/workbenches/tasks", { workbenchId: WB, taskId: "script", botId: "bot-a", projectId: one.id });
    expect(reply.status).toBe(200);
    expect(reply.body.threadId).toBe(threadOne);
    reply = await exchange(handler, "POST", "/api/workbenches/tasks", { workbenchId: WB, taskId: "script", botId: "bot-a", projectId: two.id });
    expect(reply.status).toBe(200);
    expect(reply.body.threadId).toBe(threadTwo);
    expect(created).toHaveLength(2);

    // An explicit membership request still cannot steal A's conversation into B.
    reply = await exchange(handler, "POST", `/api/workbenches/projects/${two.id}/sessions`, { workbenchId: WB, botId: "bot-a", threadId: threadOne });
    expect(reply).toMatchObject({ status: 409, body: { code: "session_other_project" } });
    expect(projects.get(WB, one.id)!.sessions.map((session) => session.threadId)).toEqual([threadOne]);
    expect(projects.get(WB, two.id)!.sessions.map((session) => session.threadId)).toEqual([threadTwo]);
    expect(created).toHaveLength(2);

    // Archiving B's member makes it stale. Launching into B creates a fresh thread for B only;
    // A's live member is never pruned or reused, and B's stale membership is actually replaced.
    bots.find((bot) => bot.id === "bot-a")!.tasks.find((task) => task.threadId === threadTwo)!.archivedAt = 9_999;
    reply = await exchange(handler, "POST", "/api/workbenches/tasks", { workbenchId: WB, taskId: "script", botId: "bot-a", projectId: two.id });
    expect(reply.status).toBe(200);
    const threadTwoReplacement = reply.body.threadId as string;
    expect(threadTwoReplacement).not.toBe(threadOne);
    expect(threadTwoReplacement).not.toBe(threadTwo);
    expect(created).toHaveLength(3);
    expect(created[2]!.reuseThreadId).toBeNull();
    expect(projects.get(WB, two.id)!.sessions.map((session) => session.threadId)).toEqual([threadTwoReplacement]);
    expect(projects.get(WB, one.id)!.sessions.map((session) => session.threadId)).toEqual([threadOne]);
    // The replacement is idempotent too.
    reply = await exchange(handler, "POST", "/api/workbenches/tasks", { workbenchId: WB, taskId: "script", botId: "bot-a", projectId: two.id });
    expect(reply.status).toBe(200);
    expect(reply.body.threadId).toBe(threadTwoReplacement);
    expect(created).toHaveLength(3);

    // Bad project and invisible bot still create nothing.
    reply = await exchange(handler, "POST", "/api/workbenches/tasks", { workbenchId: WB, taskId: "shot-image", botId: "bot-a", projectId: "prj_missing" });
    expect(reply).toMatchObject({ status: 404, body: { code: "project_unknown" } });
    expect(created).toHaveLength(3);
    viewer = { kind: "member", email: "member@example.com" };
    reply = await exchange(handler, "POST", "/api/workbenches/tasks", { workbenchId: WB, taskId: "shot-image", botId: "bot-secret", projectId: one.id });
    expect(reply).toMatchObject({ status: 404, body: { code: "bot_unavailable" } });
    expect(created).toHaveLength(3);
  });

  it("preflight and launch project the engine of the member that would actually be reused in the target project", async () => {
    const { handler, deps } = setup();
    const one = projects.create(WB, "One");
    const two = projects.create(WB, "Two");
    let reply = await exchange(handler, "POST", "/api/workbenches/tasks", { workbenchId: WB, taskId: "script", botId: "bot-a", projectId: one.id });
    const threadOne = reply.body.threadId as string;
    reply = await exchange(handler, "POST", "/api/workbenches/tasks", { workbenchId: WB, taskId: "script", botId: "bot-a", projectId: two.id });
    const threadTwo = reply.body.threadId as string;
    expect(created).toHaveLength(2);
    deps.engineOf = (_bot, task) => task?.threadId === threadOne ? "dshGui" : "claudeAgent";

    reply = await exchange(handler, "GET", `/api/workbenches/tasks?workbenchId=${WB}&botId=bot-a&projectId=${one.id}`);
    expect(reply.status).toBe(200);
    expect(reply.body.tasks.script).toMatchObject({ ok: false, code: "engine_unsupported", engine: "dshGui" });
    reply = await exchange(handler, "GET", `/api/workbenches/tasks?workbenchId=${WB}&botId=bot-a&projectId=${two.id}`);
    expect(reply.status).toBe(200);
    expect(reply.body.tasks.script).toEqual({ ok: true });
    // Launching into A must refuse using the same projection; nothing new is created.
    reply = await exchange(handler, "POST", "/api/workbenches/tasks", { workbenchId: WB, taskId: "script", botId: "bot-a", projectId: one.id });
    expect(reply).toMatchObject({ status: 409, body: { code: "engine_unsupported", engine: "dshGui" } });
    expect(created).toHaveLength(2);
    expect(projects.get(WB, one.id)!.sessions.map((session) => session.threadId)).toEqual([threadOne]);
    expect(projects.get(WB, two.id)!.sessions.map((session) => session.threadId)).toEqual([threadTwo]);
    // Invalid projectId is refused by preflight with the same code as launch.
    reply = await exchange(handler, "GET", `/api/workbenches/tasks?workbenchId=${WB}&botId=bot-a&projectId=prj_missing`);
    expect(reply).toMatchObject({ status: 404, body: { code: "project_unknown" } });
    expect((await exchange(handler, "GET", `/api/workbenches/tasks?workbenchId=${WB}&projectId=`)).status).toBe(400);
  });

  it("rolls back a brand-new task when the membership write fails, but never deletes a reused task", async () => {
    const { handler } = setup();
    const project = projects.create(WB, "Book");
    const originalAdd = projects.addSession.bind(projects);
    projects.addSession = () => { throw new WorkbenchProjectError("projects_write_failed", "disk full"); };
    let reply = await exchange(handler, "POST", "/api/workbenches/tasks", { workbenchId: WB, taskId: "script", botId: "bot-a", projectId: project.id });
    expect(reply).toMatchObject({ status: 500, body: { code: "project_attach_failed", rollback: "complete" } });
    expect(deleted).toEqual([{ botId: "bot-a", threadId: "thread-bound-1" }]);
    expect(bots.find((bot) => bot.id === "bot-a")!.tasks).toEqual([]);
    expect(projects.get(WB, project.id)!.sessions).toEqual([]);

    // Create a real bound task already in the project, then let a repeated launch's membership
    // write fail: the reused task is not deleted or modified, and the response says not_needed.
    projects.addSession = originalAdd;
    reply = await exchange(handler, "POST", "/api/workbenches/tasks", { workbenchId: WB, taskId: "script", botId: "bot-a", projectId: project.id });
    expect(reply.status).toBe(200);
    const existingThread = reply.body.threadId as string;
    const tasksBefore = bots.find((bot) => bot.id === "bot-a")!.tasks.length;
    deleted.length = 0;
    projects.addSession = () => { throw new WorkbenchProjectError("projects_write_failed", "disk full"); };
    reply = await exchange(handler, "POST", "/api/workbenches/tasks", { workbenchId: WB, taskId: "script", botId: "bot-a", projectId: project.id });
    expect(reply).toMatchObject({ status: 500, body: { code: "project_attach_failed", rollback: "not_needed" } });
    expect(deleted).toEqual([]);
    expect(bots.find((bot) => bot.id === "bot-a")!.tasks).toHaveLength(tasksBefore);
    expect(bots.find((bot) => bot.id === "bot-a")!.tasks.some((task) => task.threadId === existingThread)).toBe(true);
    expect(projects.get(WB, project.id)!.sessions.map((session) => session.threadId)).toEqual([existingThread]);
  });

  it("reports rollback failed instead of claiming cleanup when the task store cannot remove the new task", async () => {
    const { handler, deps } = setup();
    const project = projects.create(WB, "Book");
    projects.addSession = () => { throw new WorkbenchProjectError("projects_write_failed", "disk full"); };
    deps.deleteTask = () => null;
    const reply = await exchange(handler, "POST", "/api/workbenches/tasks", { workbenchId: WB, taskId: "script", botId: "bot-a", projectId: project.id });
    expect(reply).toMatchObject({ status: 500, body: { code: "project_attach_failed", rollback: "failed" } });
    expect(bots.find((bot) => bot.id === "bot-a")!.tasks).toHaveLength(1);
    expect(projects.get(WB, project.id)!.sessions).toEqual([]);
  });

  it("serves artifact pages with a stable cursor, strict query validation and no hidden paths", async () => {
    const { handler } = setup();
    addTask("bot-a", "thread-one");
    addTask("bot-a", "thread-two");
    const project = projects.create(WB, "Gallery");
    projects.addSession(WB, project.id, { botId: "bot-a", threadId: "thread-one" });
    projects.addSession(WB, project.id, { botId: "bot-a", threadId: "thread-two" });
    artifactRows.set("thread-one", [
      msg({ id: "m1", at: 100, attachments: [{ kind: "image", path: "/private/one-a.png", mime: "image/png", model: "img" }, { kind: "file", path: "/private/one-b.mp4", mime: "video/mp4", name: "clip.mp4", source: "mb" }] }),
      msg({ id: "m2", at: 300, attachments: [{ kind: "audio", path: "/private/voice.mp3", mime: "audio/mpeg", text: "hello" }] }),
    ]);
    artifactRows.set("thread-two", [
      msg({ id: "m1", at: 300, attachments: [{ kind: "image", path: "/private/two-a.png", mime: "image/png", source: "own" }] }),
      msg({ id: "m2", at: 200, attachments: [{ kind: "file", path: "/private/notes.pdf", mime: "application/pdf", name: "notes.pdf" }] }),
    ]);
    const first = await exchange(handler, "GET", `/api/workbenches/projects/${project.id}/artifacts?workbenchId=${WB}&limit=2`);
    expect(first.status).toBe(200);
    expect(first.body.artifacts).toHaveLength(2);
    expect(first.body.hasMore).toBe(true);
    expect(typeof first.body.nextCursor).toBe("string");
    const second = await exchange(handler, "GET", `/api/workbenches/projects/${project.id}/artifacts?workbenchId=${WB}&limit=2&before=${encodeURIComponent(first.body.nextCursor)}`);
    expect(second.status).toBe(200);
    const ids = [...first.body.artifacts, ...second.body.artifacts].map((artifact: any) => artifact.id);
    expect(new Set(ids).size).toBe(ids.length);
    // The 300 ms tie is ordered by stable artifact id descending: thread-two:m1 sorts after thread-one:m2.
    expect(first.body.artifacts[0]).toMatchObject({ threadId: "thread-two", kind: "image" });
    expect(first.body.artifacts[1]).toMatchObject({ threadId: "thread-one", kind: "audio", origin: "voice" });
    expect(JSON.stringify(first.body) + JSON.stringify(second.body)).not.toContain("/private");
    for (const bad of [
      `workbenchId=${WB}&limit=0`, `workbenchId=${WB}&limit=101`, `workbenchId=${WB}&limit=abc`, `workbenchId=${WB}&limit=1.5`,
      `workbenchId=${WB}&before=nope`, `workbenchId=${WB}&before=`,
    ]) {
      const reply = await exchange(handler, "GET", `/api/workbenches/projects/${project.id}/artifacts?${bad}`);
      expect(reply.status, bad).toBe(400);
    }
    expect((await exchange(handler, "POST", `/api/workbenches/projects/${project.id}/artifacts?workbenchId=${WB}`)).status).toBe(405);
    expect((await exchange(handler, "GET", `/api/workbenches/projects/${project.id}/artifacts`)).status).toBe(400);
    expect((await exchange(handler, "GET", `/api/workbenches/projects/missing/artifacts?workbenchId=${WB}`)).status).toBe(404);
  });
});
