// Completed media archive for workbench projects.
//
// This is a read model over durable bot transcript rows on each session's active path. It is not an
// artifact registry and it never infers progress: a file appears only after the turn landed it as a bot
// attachment. Unmarked pictures/files (attach_file, native assistant_image, ordinary uploads) are kept
// in the `other` bucket so callers can exclude them from generated media without guessing.

export const DEFAULT_ARTIFACT_PAGE_LIMIT = 24;
export const MAX_ARTIFACT_PAGE_LIMIT = 100;
export const MAX_ARTIFACT_TEXT = 500;

export type WorkbenchArtifactKind = "image" | "video" | "audio" | "other";
export type WorkbenchArtifactOrigin = "generated" | "voice" | "other";
export type WorkbenchArtifactSource = "mb" | "own";

/** The compact row shape the SQLite reader returns for one message on the active path. */
export interface ArtifactPathMessage {
  id: string;
  parentId?: string | null;
  at: number;
  role: string;
  kind: string;
  attachments?: unknown;
  turnId?: string | null;
  turnSucceeded?: boolean | null;
  toolName?: string | null;
  toolOk?: boolean | number | null;
}

export interface WorkbenchArtifact {
  /** Stable within its source message; opaque to clients. */
  id: string;
  messageId: string;
  threadId: string;
  botId: string;
  at: number;
  kind: WorkbenchArtifactKind;
  origin: WorkbenchArtifactOrigin;
  mime: string;
  displayName: string;
  /** Basename inside the host's attachment store, never an absolute path. */
  attachmentName: string;
  model?: string;
  modelLabel?: string;
  source?: WorkbenchArtifactSource;
  text?: string;
}

export interface ArtifactThreadInput {
  botId: string;
  threadId: string;
  /** The durable active path, oldest first (store.activeArtifactMessages). */
  messages: readonly ArtifactPathMessage[];
}

export interface ArtifactCursor {
  at: number;
  id: string;
}

// oxlint-disable-next-line no-control-regex -- attachment metadata and DTO text are stripped of C0/C1 controls
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const SAFE_ATTACHMENT_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/;

function bounded(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  // oxlint-disable-next-line no-control-regex -- display text is modelled without C0/C1 control characters
  const clean = value.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").trim();
  if (!clean) return undefined;
  const chars = Array.from(clean);
  return chars.length > max ? `${chars.slice(0, max).join("")}…` : clean;
}

function baseName(value: string): string {
  return value.split(/[\\/]/).at(-1) ?? "";
}

function safeAttachmentName(value: unknown): string | null {
  if (typeof value !== "string" || !value || CONTROL.test(value)) return null;
  const segments = value.split(/[\\/]/);
  if (segments.some((segment) => segment === "." || segment === "..")) return null;
  const name = segments.at(-1) ?? "";
  if (!SAFE_ATTACHMENT_NAME.test(name) || name.includes("..")) return null;
  return name;
}

function normalizedMime(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const mime = value.split(";", 1)[0]!.trim().toLowerCase();
  return mime.length > 0 && mime.length <= 120 && /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(mime) ? mime : null;
}

function generationMarker(attachment: Record<string, unknown>): {
  model?: string;
  modelLabel?: string;
  source?: WorkbenchArtifactSource;
  marked: boolean;
} {
  const model = bounded(attachment.model, 120);
  const modelLabel = bounded(attachment.modelLabel, 120);
  const source = attachment.source === "mb" || attachment.source === "own" ? attachment.source : undefined;
  return {
    ...(model ? { model } : {}),
    ...(modelLabel ? { modelLabel } : {}),
    ...(source ? { source } : {}),
    marked: Boolean(model || source),
  };
}

function isFailedTurnActivity(row: ArtifactPathMessage): boolean {
  return row.role === "bot" && row.kind === "activity" && row.toolOk === false
    && typeof row.toolName === "string" && row.toolName.startsWith("error:");
}

/**
 * Messages in a failed turn never contribute. A turn is a run of bot rows after one user row:
 * an explicit `turnSucceeded: false` or a failed-turn activity row (`error: ...`) marks the whole run
 * as failed, because attachments may have landed on an earlier assistant row before the failure row.
 * A later success signal in the same run clears it only when no failure follows; a new user row starts
 * a fresh turn (a retry after an earlier failure is therefore eligible).
 */
function failedMessageIds(messages: readonly ArtifactPathMessage[]): Set<string> {
  const failed = new Set<string>();
  let run: ArtifactPathMessage[] = [];
  let outcome: boolean | undefined;
  const flush = () => {
    if (outcome === false) for (const row of run) failed.add(row.id);
    run = [];
    outcome = undefined;
  };
  for (const row of messages) {
    if (row.role === "user") {
      flush();
      continue;
    }
    if (row.role !== "bot") continue;
    run.push(row);
    if (row.kind === "text" && row.turnSucceeded === true) outcome = true;
    else if (row.kind === "text" && row.turnSucceeded === false) outcome = false;
    if (isFailedTurnActivity(row)) outcome = false;
  }
  flush();
  return failed;
}

/** Artifacts of one thread on its active path, without trusting message text or raw filesystem paths. */
export function extractThreadArtifacts(botId: string, threadId: string, messages: readonly ArtifactPathMessage[]): WorkbenchArtifact[] {
  const failed = failedMessageIds(messages);
  const artifacts: WorkbenchArtifact[] = [];
  for (const message of messages) {
    if (message.role !== "bot" || message.kind !== "text" || failed.has(message.id)) continue;
    if (typeof message.at !== "number" || !Number.isFinite(message.at) || message.at < 0) continue;
    if (!Array.isArray(message.attachments)) continue;
    for (let index = 0; index < message.attachments.length; index += 1) {
      const raw = message.attachments[index];
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
      const attachment = raw as Record<string, unknown>;
      const attachmentName = safeAttachmentName(attachment.path);
      const mime = normalizedMime(attachment.mime);
      if (!attachmentName || !mime) continue;
      const id = `${threadId}:${message.id}:${index}`;
      const name = bounded(attachment.name, 120);
      const displayName = baseName(name ?? attachmentName) || attachmentName;
      if (attachment.kind === "audio" && mime.startsWith("audio/")) {
        const text = bounded(attachment.text, MAX_ARTIFACT_TEXT);
        artifacts.push({
          id, messageId: message.id, threadId, botId, at: message.at,
          kind: "audio", origin: "voice", mime, displayName, attachmentName,
          ...(text ? { text } : {}),
        });
        continue;
      }
      const marker = generationMarker(attachment);
      if (attachment.kind === "image" && mime.startsWith("image/") && marker.marked) {
        artifacts.push({
          id, messageId: message.id, threadId, botId, at: message.at,
          kind: "image", origin: "generated", mime, displayName, attachmentName,
          ...(marker.model ? { model: marker.model } : {}),
          ...(marker.modelLabel ? { modelLabel: marker.modelLabel } : {}),
          ...(marker.source ? { source: marker.source } : {}),
        });
        continue;
      }
      if (attachment.kind === "file" && mime.startsWith("video/") && marker.marked) {
        artifacts.push({
          id, messageId: message.id, threadId, botId, at: message.at,
          kind: "video", origin: "generated", mime, displayName, attachmentName,
          ...(marker.model ? { model: marker.model } : {}),
          ...(marker.modelLabel ? { modelLabel: marker.modelLabel } : {}),
          ...(marker.source ? { source: marker.source } : {}),
        });
        continue;
      }
      // Bot attachments without generation provenance stay out of generated media: attach_file,
      // native assistant_image and other ordinary files are listed only as `other`.
      artifacts.push({
        id, messageId: message.id, threadId, botId, at: message.at,
        kind: "other", origin: "other", mime, displayName, attachmentName,
      });
    }
  }
  return artifacts.sort(compareArtifacts);
}

/** Newest first by time, then by stable artifact id (code-unit order, independent of locale). */
export function compareArtifacts(a: Pick<WorkbenchArtifact, "at" | "id">, b: Pick<WorkbenchArtifact, "at" | "id">): number {
  if (a.at !== b.at) return b.at - a.at;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

export function encodeArtifactCursor(cursor: ArtifactCursor): string {
  return Buffer.from(JSON.stringify({ at: cursor.at, id: cursor.id }), "utf8").toString("base64url");
}

export function decodeArtifactCursor(value: string): ArtifactCursor | null {
  if (!value || value.length > 1024 || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const raw: unknown = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const record = raw as Record<string, unknown>;
    if (!Number.isSafeInteger(record.at) || (record.at as number) < 0 || typeof record.id !== "string" || !record.id || record.id.length > 500) return null;
    return { at: record.at as number, id: record.id };
  } catch {
    return null;
  }
}

function afterCursor(artifact: Pick<WorkbenchArtifact, "at" | "id">, cursor: ArtifactCursor): boolean {
  return artifact.at < cursor.at || (artifact.at === cursor.at && artifact.id < cursor.id);
}

export interface ArtifactPage {
  artifacts: WorkbenchArtifact[];
  hasMore: boolean;
  nextCursor: string | null;
}

/**
 * Deterministically merges members' active paths and returns one page. Readings are performed by the caller
 * one session at a time; only the newest `limit + 1` artifacts per session can reach the global page, so
 * retained artifact objects are bounded by sessions * (limit + 1). Path rows themselves are compact SQL
 * projections, not whole-message copies.
 */
export function collectProjectArtifacts(
  inputs: readonly ArtifactThreadInput[],
  options: { before?: ArtifactCursor; limit?: number } = {},
): ArtifactPage {
  const limit = options.limit ?? DEFAULT_ARTIFACT_PAGE_LIMIT;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_ARTIFACT_PAGE_LIMIT) throw new RangeError("invalid artifact page limit");
  const keepPerThread = limit + 1;
  const candidates: WorkbenchArtifact[] = [];
  for (const input of inputs) {
    const newest = extractThreadArtifacts(input.botId, input.threadId, input.messages)
      .filter((artifact) => !options.before || afterCursor(artifact, options.before))
      .slice(0, keepPerThread);
    candidates.push(...newest);
  }
  candidates.sort(compareArtifacts);
  const page = candidates.slice(0, limit);
  const hasMore = candidates.length > limit;
  const last = page.at(-1);
  return {
    artifacts: page,
    hasMore,
    nextCursor: hasMore && last ? encodeArtifactCursor({ at: last.at, id: last.id }) : null,
  };
}
