// Filesystem guards for the video workbench: every job/media path is built from server-minted
// ids and fixed file names, and must stay inside its own directory under the workbench root.
import { isAbsolute, relative, resolve } from "node:path";

import { isSafeVideoId, isVideoArtifactKey } from "../../shared/video-assembly.ts";

/** Resolves root + validated single path segments, refusing anything that could leave root. */
export function resolveInside(root: string, ...segments: string[]): string {
  if (typeof root !== "string" || root.length === 0 || root.includes("\0")) throw new Error("invalid root");
  const base = resolve(root);
  for (const segment of segments) {
    if (typeof segment !== "string" || segment.length === 0 || segment.length > 200) throw new Error("unsafe path segment");
    if (segment.includes("\0") || segment.includes("/") || segment.includes("\\") || segment.includes(":")) throw new Error("unsafe path segment");
    if (segment === "." || segment === "..") throw new Error("unsafe path segment");
  }
  const target = resolve(base, ...segments);
  const rel = relative(base, target);
  if (!rel || rel.startsWith("..") || isAbsolute(rel) || rel.split(/[\\/]/).includes("..")) throw new Error("path escapes its root");
  return target;
}

/** Validates a job/media id and returns it; throws for anything that is not a server-minted id. */
export function requireVideoId(id: unknown): string {
  if (typeof id !== "string" || !isSafeVideoId(id)) throw new Error("invalid id");
  return id;
}

/** Fixed on-disk filename for an artifact key; null for unknown or unsafe keys. */
export function artifactFilename(key: string): string | null {
  if (!isVideoArtifactKey(key)) return null;
  if (key === "audio") return "audio.wav";
  if (key === "srt") return "subtitles.srt";
  if (key === "mp4") return "output.mp4";
  if (key === "brief") return "brief.md";
  return `${key}.jpg`;
}

const MIME_BY_KEY: Record<string, string> = {
  audio: "audio/wav",
  srt: "application/x-subrip; charset=utf-8",
  mp4: "video/mp4",
  brief: "text/markdown; charset=utf-8",
};

export function artifactMime(key: string): string {
  return MIME_BY_KEY[key] ?? "image/jpeg";
}
