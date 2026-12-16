// The sessions the DeepSeek Harness desktop app has on this computer, read without opening, resuming or writing one.
//
// Two sources, joined by session id:
//   - ACP `session/list` on the app's bundled CLI (the same list the CLI itself would resume from);
//   - the journal folders under $DSH_HOME/sessions/<slugged cwd>/<sessionId>/session.v4.jsonl.zstd, which are what
//     carry a last-activity time and the first message a person wrote.
// ACP reports only `{sessionId, cwd}`, so the disk side supplies the rest. Nothing here calls session/resume: a resumed
// session can be written by whoever holds it, which is exactly the conflict the UI warns about.
import { spawn } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { zstdDecompressSync } from "node:zlib";

import { resolveCli } from "../procs.ts";

/** After the app writes a session, this long after the last write, the list still reads it (mtime). */
export const SESSION_LIST_DEFAULT_LIMIT = 40;
const MAX_JOURNAL_BYTES = 1024 * 1024;
const MAX_FRAMES = 24;
const FIRST_MESSAGE_CHARS = 160;
export const DSH_SESSION_JOURNAL = "session.v4.jsonl.zstd";

export interface DesktopSessionSummary {
  sessionId: string;
  /** The folder the session works in; "" when only ACP knew it and it named none. */
  cwd: string;
  /** Epoch ms of the journal's last write; null when this session has no journal here. */
  lastActiveAt: number | null;
  /** What the person first asked, shortened; null when the journal is unreadable or has no such message. */
  firstMessage: string | null;
  /** Both sources agree this session exists; `acpOnly` rows are the ones only the CLI lists. */
  source: "both" | "acp" | "disk";
}

export interface DesktopSessionList {
  sessions: DesktopSessionSummary[];
  /** Why the CLI did not list anything, when it did not; the disk rows are still returned beside it. */
  acpError: string | null;
}

/** ACP `session/list` answers `{ sessions: [{ sessionId, cwd }] }`; anything else is not that answer. */
export function parseSessionListResult(result: unknown): Array<{ sessionId: string; cwd: string }> {
  const rows = (result as { sessions?: unknown } | undefined)?.sessions;
  if (!Array.isArray(rows)) return [];
  const out: Array<{ sessionId: string; cwd: string }> = [];
  for (const row of rows) {
    const sessionId = (row as { sessionId?: unknown })?.sessionId;
    if (typeof sessionId !== "string" || !sessionId) continue;
    const cwd = (row as { cwd?: unknown })?.cwd;
    out.push({ sessionId, cwd: typeof cwd === "string" ? cwd : "" });
  }
  return out;
}

const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);

/** Every zstd frame in a journal, decoded in order. The app appends one frame per write, so a plain stream read stops
 *  after the first: frames are found by their magic number and each decodes on its own. */
export function decodeJournalFrames(buffer: Buffer, maxFrames = MAX_FRAMES): string {
  let text = "";
  let offset = 0;
  let frames = 0;
  while (frames < maxFrames) {
    const start = buffer.indexOf(ZSTD_MAGIC, offset);
    if (start < 0) break;
    offset = start + ZSTD_MAGIC.length;
    let decoded: string;
    try {
      decoded = zstdDecompressSync(buffer.subarray(start)).toString("utf8");
    } catch {
      continue;
    }
    text += decoded;
    frames += 1;
  }
  return text;
}

/** One content list as plain text: the text blocks in order, nothing else. */
function textOf(content: unknown): string {
  if (!Array.isArray(content)) return "";
  return content
    .map((block) => (typeof (block as { text?: unknown })?.text === "string" ? (block as { text: string }).text : ""))
    .join(" ")
    .replace(/\s+/gu, " ")
    .trim();
}

/** What a journal says: the session header, and the first thing the person actually wrote. Injected client scaffolding
 *  (`<system-reminder>`, `[MODE: …]` cards) is skipped; when every message is scaffolding the first one is used. */
export function parseSessionJournal(text: string): { sessionId: string | null; cwd: string | null; firstMessage: string | null; lastTime: number | null } {
  let sessionId: string | null = null;
  let cwd: string | null = null;
  let firstMessage: string | null = null;
  let fallback: string | null = null;
  let lastTime: number | null = null;
  for (const line of text.split(/\r?\n/u)) {
    if (!line.trim()) continue;
    let record: any;
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    if (typeof record?.time === "number") lastTime = record.time;
    if (record?.type === "session") {
      if (typeof record.id === "string") sessionId = record.id;
      if (typeof record.cwd === "string") cwd = record.cwd;
      continue;
    }
    if (record?.type !== "user/message" || firstMessage) continue;
    const said = textOf(record?.data?.content ?? record?.data?.message?.content);
    if (!said) continue;
    if (!fallback) fallback = said;
    if (/^(?:<[a-z-]+>|\[MODE:)/iu.test(said)) continue;
    firstMessage = said;
  }
  const chosen = firstMessage ?? fallback;
  return {
    sessionId,
    cwd,
    firstMessage: chosen ? (chosen.length > FIRST_MESSAGE_CHARS ? `${chosen.slice(0, FIRST_MESSAGE_CHARS - 1).trimEnd()}…` : chosen) : null,
    lastTime,
  };
}

/** Everything read here is one journal of this shape; a folder without it is not a session MengBot can describe. */
export function readJournal(file: string): ReturnType<typeof parseSessionJournal> | null {
  let buffer: Buffer;
  try {
    buffer = readFileSync(file).subarray(0, MAX_JOURNAL_BYTES);
  } catch {
    return null;
  }
  const parsed = parseSessionJournal(decodeJournalFrames(buffer));
  return parsed.sessionId ? parsed : null;
}

function isInside(child: string, parent: string): boolean {
  const rel = relative(resolve(parent), resolve(child));
  return rel === "" ? false : !rel.startsWith("..") && !rel.includes(":") ;
}

/** MengBot's own one-shot sessions live in the OS temp folder and would bury the person's real ones. */
export function isTemporaryCwd(cwd: string, temp = tmpdir()): boolean {
  if (!cwd) return false;
  return isInside(cwd, temp) || resolve(cwd) === resolve(temp);
}

/** The journal rows under `$DSH_HOME/sessions`, newest first, decoded only as far as the ones shown. */
export function listJournalSessions(
  home: string,
  limit = SESSION_LIST_DEFAULT_LIMIT,
): DesktopSessionSummary[] {
  const root = join(home, "sessions");
  let folders: string[];
  try {
    folders = readdirSync(root);
  } catch {
    return [];
  }
  const candidates: Array<{ dir: string; sessionId: string; at: number }> = [];
  for (const folder of folders) {
    let ids: string[];
    try {
      ids = readdirSync(join(root, folder));
    } catch {
      continue;
    }
    for (const sessionId of ids) {
      const file = join(root, folder, sessionId, DSH_SESSION_JOURNAL);
      try {
        candidates.push({ dir: join(root, folder, sessionId), sessionId, at: statSync(file).mtimeMs });
      } catch {
        // No journal (a session created and never written): nothing to show, and nothing to guess.
      }
    }
  }
  candidates.sort((left, right) => right.at - left.at);
  const out: DesktopSessionSummary[] = [];
  for (const candidate of candidates) {
    const parsed = readJournal(join(candidate.dir, DSH_SESSION_JOURNAL));
    // A folder without a readable session header is not a session this list can describe.
    if (!parsed) continue;
    const cwd = parsed.cwd ?? "";
    if (isTemporaryCwd(cwd)) continue;
    out.push({
      sessionId: parsed.sessionId ?? candidate.sessionId,
      cwd,
      lastActiveAt: candidate.at,
      firstMessage: parsed.firstMessage ?? null,
      source: "disk",
    });
    if (out.length >= limit) break;
  }
  return out;
}

/** `session/list` on the app's CLI: initialize, list, leave. It creates nothing and resumes nothing. */
export function acpSessionList(
  cli: string,
  env: Record<string, string | undefined>,
  timeoutMs = 20_000,
): Promise<Array<{ sessionId: string; cwd: string }>> {
  return new Promise((settle, fail) => {
    let child: ReturnType<typeof spawn>;
    try {
      const resolved = resolveCli(cli, ["--profile", "acp"], env as NodeJS.ProcessEnv);
      child = spawn(resolved.command, resolved.args, { stdio: ["pipe", "pipe", "ignore"], windowsHide: true, env: env as NodeJS.ProcessEnv });
    } catch (error) {
      fail(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    let settled = false;
    let buffer = "";
    let nextId = 0;
    const timer = setTimeout(
      () => finish({ error: new Error(`\`${cli}\` did not answer session/list within ${Math.round(timeoutMs / 1000)} seconds`) }),
      timeoutMs,
    );
    const finish = (outcome: { sessions: Array<{ sessionId: string; cwd: string }> } | { error: Error }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { child.stdin?.end(); } catch {}
      try { child.kill(); } catch {}
      if ("sessions" in outcome) settle(outcome.sessions);
      else fail(outcome.error);
    };
    const send = (method: string, params: unknown): number => {
      nextId += 1;
      try {
        child.stdin!.write(`${JSON.stringify({ jsonrpc: "2.0", id: nextId, method, params })}\n`);
      } catch (error) {
        finish({ error: error instanceof Error ? error : new Error(String(error)) });
      }
      return nextId;
    };
    child.once("error", (error) => finish({ error }));
    child.stdin?.on("error", (error) => finish({ error }));
    child.once("close", () => finish({ error: new Error(`\`${cli}\` exited before answering session/list`) }));
    let initId = 0;
    let listId = 0;
    child.stdout?.on("data", (chunk) => {
      buffer += String(chunk);
      let newline: number;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        let message: any;
        try {
          message = JSON.parse(line);
        } catch {
          continue;
        }
        if (initId && message?.id === initId) {
          if (!message.result) return finish({ error: new Error(`DeepSeek Harness rejected initialize: ${JSON.stringify(message.error ?? message)}`) });
          listId = send("session/list", {});
        } else if (listId && message?.id === listId) {
          if (!message.result) return finish({ error: new Error(`DeepSeek Harness rejected session/list: ${JSON.stringify(message.error ?? message)}`) });
          finish({ sessions: parseSessionListResult(message.result) });
        }
      }
    });
    initId = send("initialize", {
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false } },
      clientInfo: { name: "mengbot", version: "session-list" },
    });
  });
}

/** The list the UI shows: journal rows joined with what the CLI knows, newest first, without any temporary folder. */
export async function listDesktopSessions(options: {
  cli: string | null;
  env: Record<string, string | undefined>;
  home: string;
  limit?: number;
  timeoutMs?: number;
  /** Only the journal folders on disk: no CLI is spawned, so a status heartbeat may ask as often as it likes. */
  diskOnly?: boolean;
  /** Test seam: the ACP list, instead of spawning the app's CLI. */
  acp?: (cli: string) => Promise<Array<{ sessionId: string; cwd: string }>>;
}): Promise<DesktopSessionList> {
  const limit = options.limit ?? SESSION_LIST_DEFAULT_LIMIT;
  const disk = listJournalSessions(options.home, limit);
  let agents: Array<{ sessionId: string; cwd: string }> = [];
  let acpError: string | null = null;
  if (options.diskOnly) {
    // The heartbeat's own reading: the app's journal folders, and nothing that would start a process.
    return { sessions: disk.slice(0, limit), acpError };
  }
  if (options.cli) {
    try {
      const ask = options.acp ?? ((cli: string) => acpSessionList(cli, options.env, options.timeoutMs));
      agents = await ask(options.cli);
    } catch (error) {
      acpError = error instanceof Error ? error.message : String(error);
    }
  } else {
    acpError = "DeepSeek Harness Desktop is not installed on this computer, so only the journals on disk are listed.";
  }
  const byId = new Map<string, DesktopSessionSummary>();
  for (const row of disk) byId.set(row.sessionId, row);
  for (const row of agents) {
    const known = byId.get(row.sessionId);
    if (known) {
      byId.set(row.sessionId, { ...known, cwd: known.cwd || row.cwd, source: "both" });
      continue;
    }
    if (isTemporaryCwd(row.cwd)) continue;
    byId.set(row.sessionId, { sessionId: row.sessionId, cwd: row.cwd, lastActiveAt: null, firstMessage: null, source: "acp" });
  }
  const sessions = [...byId.values()].sort((left, right) => (right.lastActiveAt ?? 0) - (left.lastActiveAt ?? 0));
  return { sessions: sessions.slice(0, limit), acpError };
}
