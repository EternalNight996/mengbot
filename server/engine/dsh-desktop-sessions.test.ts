import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zstdCompressSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";

import {
  decodeJournalFrames,
  isTemporaryCwd,
  listDesktopSessions,
  listJournalSessions,
  parseSessionJournal,
  parseSessionListResult,
} from "./dsh-desktop-sessions.ts";

const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempHome(): string {
  const dir = mkdtempSync(join(tmpdir(), "mengbot-dsh-home-"));
  created.push(dir);
  return dir;
}

/** One journal as the app writes it: a header frame, then a frame per write. */
function writeJournal(home: string, folder: string, sessionId: string, records: unknown[]): string {
  const dir = join(home, "sessions", folder, sessionId);
  mkdirSync(dir, { recursive: true });
  const frames = records.map((record) => zstdCompressSync(Buffer.from(`${JSON.stringify(record)}\n`, "utf8")));
  const file = join(dir, "session.v4.jsonl.zstd");
  writeFileSync(file, Buffer.concat(frames));
  return file;
}

const header = (id: string, cwd: string) => ({ type: "session", version: 4, id, createdAt: 1, cwd, isSeeded: false });
const userSaid = (text: string, at = 2) => ({ type: "user/message", seq: 1, time: at, data: { content: [{ type: "text", text }] } });

describe("ACP session/list", () => {
  it("reads the rows the CLI answers and drops anything without an id", () => {
    expect(parseSessionListResult({ sessions: [{ sessionId: "session-a", cwd: "C:\\work" }, { cwd: "C:\\x" }, { sessionId: "" }] }))
      .toEqual([{ sessionId: "session-a", cwd: "C:\\work" }]);
    expect(parseSessionListResult({ sessions: [{ sessionId: "b" }] })).toEqual([{ sessionId: "b", cwd: "" }]);
    expect(parseSessionListResult({})).toEqual([]);
    expect(parseSessionListResult(null)).toEqual([]);
  });
});

describe("a session journal", () => {
  it("decodes every appended frame, not just the first", () => {
    const buffer = Buffer.concat([
      zstdCompressSync(Buffer.from(`${JSON.stringify(header("s1", "/work"))}\n`, "utf8")),
      zstdCompressSync(Buffer.from(`${JSON.stringify(userSaid("hello there"))}\n`, "utf8")),
    ]);
    const text = decodeJournalFrames(buffer);
    expect(text.trim().split("\n")).toHaveLength(2);
  });

  it("reads the header and the first thing the person wrote", () => {
    const text = [
      JSON.stringify(header("s1", "/work")),
      JSON.stringify({ type: "system/message", seq: 1, time: 2, data: { message: { role: "system", content: [{ type: "text", text: "You are a bot." }] } } }),
      JSON.stringify(userSaid("Plan the launch")),
      JSON.stringify(userSaid("and the second thing")),
    ].join("\n");
    expect(parseSessionJournal(text)).toMatchObject({
      sessionId: "s1",
      cwd: "/work",
      firstMessage: "Plan the launch",
      lastTime: 2,
    });
  });

  it("skips the scaffolding a client injects, and keeps the scaffolding when there is nothing else", () => {
    const scaffolding = [JSON.stringify(header("s1", "/work")), JSON.stringify(userSaid("<system-reminder>Time zone unknown</system-reminder>"))].join("\n");
    expect(parseSessionJournal(scaffolding).firstMessage).toBe("<system-reminder>Time zone unknown</system-reminder>");
    const mixed = [
      JSON.stringify(header("s1", "/work")),
      JSON.stringify(userSaid("<system-reminder>be brief</system-reminder>")),
      JSON.stringify(userSaid("Ship it")),
    ].join("\n");
    expect(parseSessionJournal(mixed).firstMessage).toBe("Ship it");
  });

  it("shortens a long first message instead of returning a wall of text", () => {
    const long = "word ".repeat(200);
    const text = [JSON.stringify(header("s1", "/work")), JSON.stringify(userSaid(long))].join("\n");
    const message = parseSessionJournal(text).firstMessage!;
    expect(message.length).toBeLessThanOrEqual(160);
    expect(message.endsWith("…")).toBe(true);
  });

  it("is not a session without its header, and a folder like that is skipped", () => {
    expect(parseSessionJournal(JSON.stringify(userSaid("hi")))).toMatchObject({ sessionId: null });
    const home = tempHome();
    writeJournal(home, "--work--", "headerless", [userSaid("no header here")]);
    expect(listJournalSessions(home)).toEqual([]);
  });
});

describe("the disk side", () => {
  it("lists journal sessions newest first, with the folder and the first message", () => {
    const home = tempHome();
    writeJournal(home, "--work--", "older", [header("older", "/work"), userSaid("older question")]);
    const newer = writeJournal(home, "--work--", "newer", [header("newer", "/work/project"), userSaid("newer question")]);
    const rows = listJournalSessions(home);
    expect(rows.map((row) => row.sessionId)).toEqual(["newer", "older"]);
    expect(rows[0]).toMatchObject({ cwd: "/work/project", firstMessage: "newer question", source: "disk" });
    expect(rows[0]!.lastActiveAt).toBeGreaterThan(0);
    expect(newer).toContain("session.v4.jsonl.zstd");
  });

  it("leaves out MengBot's own temporary one-shot sessions", () => {
    const home = tempHome();
    const scratch = join(tmpdir(), "mengbot-acp-memory-AAA");
    writeJournal(home, "--tmp--", "one-shot", [header("one-shot", scratch), userSaid("background upkeep")]);
    writeJournal(home, "--work--", "real", [header("real", "/work"), userSaid("the person's own session")]);
    expect(listJournalSessions(home).map((row) => row.sessionId)).toEqual(["real"]);
    expect(isTemporaryCwd(scratch)).toBe(true);
    expect(isTemporaryCwd("/work")).toBe(false);
    expect(isTemporaryCwd("")).toBe(false);
  });

  it("finds nothing, and says nothing, for a home with no journals", () => {
    expect(listJournalSessions(join(tempHome(), "missing"))).toEqual([]);
  });
});

describe("the list the UI shows", () => {
  it("joins the CLI's rows with the journals, and keeps what only one source knows", async () => {
    const home = tempHome();
    writeJournal(home, "--work--", "both", [header("both", "/work"), userSaid("first")]);
    writeJournal(home, "--other--", "disk-only", [header("disk-only", "/other"), userSaid("second")]);
    const listed = await listDesktopSessions({
      cli: "/fake/dsh",
      env: {},
      home,
      acp: async () => [{ sessionId: "both", cwd: "/work" }, { sessionId: "cli-only", cwd: "/elsewhere" }],
    });
    expect(listed.acpError).toBeNull();
    const byId = new Map(listed.sessions.map((row) => [row.sessionId, row]));
    expect(byId.get("both")?.source).toBe("both");
    expect(byId.get("both")?.firstMessage).toBe("first");
    expect(byId.get("disk-only")?.source).toBe("disk");
    expect(byId.get("cli-only")).toMatchObject({ cwd: "/elsewhere", source: "acp", firstMessage: null, lastActiveAt: null });
  });

  it("still answers from the journals when the app's CLI cannot be asked", async () => {
    const home = tempHome();
    writeJournal(home, "--work--", "s1", [header("s1", "/work"), userSaid("something")]);
    const listed = await listDesktopSessions({ cli: "/fake/dsh", env: {}, home, acp: async () => { throw new Error("no answer"); } });
    expect(listed.acpError).toBe("no answer");
    expect(listed.sessions.map((row) => row.sessionId)).toEqual(["s1"]);
    const noApp = await listDesktopSessions({ cli: null, env: {}, home });
    expect(noApp.sessions).toHaveLength(1);
    expect(noApp.acpError).not.toBeNull();
  });

  it("drops a temporary row the CLI alone knew about", async () => {
    const home = tempHome();
    const listed = await listDesktopSessions({
      cli: "/fake/dsh",
      env: {},
      home,
      acp: async () => [{ sessionId: "temp", cwd: join(tmpdir(), "mengbot-acp-memory-ZZZ") }],
    });
    expect(listed.sessions).toEqual([]);
  });
});
