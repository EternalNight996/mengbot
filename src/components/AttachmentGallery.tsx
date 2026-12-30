// Security: local files load through the server's exact-message file authorization; video previews start when the card
// nears the viewport, still through that same authorized, MIME-checked, size-bounded loader.
import { useEffect, useMemo, useRef, useState } from "react";
import { fromMarkdown } from "mdast-util-from-markdown";
import { ChevronDown, ChevronUp, Download, Film, LoaderCircle, Music, Play, RotateCcw } from "lucide-react";
import { attachmentBasename, FILE_MAX_BYTES, type TranscriptFileAttachment, type TranscriptImageAttachment } from "@/lib/composer-attachments";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { windowsPathDestinations } from "../../shared/markdown-windows-paths";
import { localFilePath } from "./ChatMarkdown";
import {
  AttachedFileChip,
  AttachmentPreviewDialog,
  AttachmentThumbnail,
  previewImage,
  requestMessageFile,
  safeDownloadFilename,
  type MessageAttachmentContext,
  type PreviewImage,
} from "./AttachmentPreview";

export interface GalleryFile extends TranscriptFileAttachment {
  linked?: boolean;
  /** The server's MIME type for attachments that came with the message. */
  mime?: string;
  /** Generated videos only: the exact model id sent to the provider for this clip. */
  model?: string;
  /** Generated videos only: the friendly name that came with that model, when one is known. */
  modelLabel?: string;
  /** Generated videos only: whether the model came through the MengBot gateway or the workspace's own provider. */
  source?: "mb" | "own";
}

type MarkdownNode = {
  type: string;
  url?: string;
  identifier?: string;
  children?: MarkdownNode[];
  position?: { start?: { offset?: number }; end?: { offset?: number } };
};

export function fileIdentity(path: string): string {
  // Presentation deduplication only, never an authorization check.
  if (/^file:\/\//i.test(path)) return localFilePath(path) ?? path;
  try { return decodeURIComponent(path.split(/[?#]/, 1)[0]!); }
  catch { return path; }
}

export function collectMessageFiles(text: string, existingPaths: readonly string[] = []): GalleryFile[] {
  const tree: MarkdownNode = fromMarkdown(text, { mdastExtensions: [windowsPathDestinations] });
  const definitions = new Map<string, string>();
  const links: MarkdownNode[] = [];
  const pending = [tree];
  while (pending.length) {
    const node = pending.pop()!;
    if (node.type === "definition" && node.identifier && node.url && !definitions.has(node.identifier)) {
      definitions.set(node.identifier, node.url);
    } else if (node.type === "link" || node.type === "linkReference") {
      if (!node.children?.some((child) => child.type === "image" || child.type === "imageReference")) links.push(node);
    }
    if (node.children) pending.push(...[...node.children].reverse());
  }
  const seen = new Set(existingPaths.map(fileIdentity));
  return links.flatMap((node) => {
    const href = node.url ?? (node.identifier ? definitions.get(node.identifier) : undefined);
    const path = localFilePath(href);
    if (!path || !href) return [];
    const identity = fileIdentity(href);
    if (seen.has(identity)) return [];
    seen.add(identity);
    // Security: send the authored spelling; the server owns the one decode at its authorization boundary.
    return [{ path: href, name: safeDownloadFilename(attachmentBasename(identity)), linked: true }];
  });
}

export function isVideoAttachment(path: string): boolean {
  return /\.(?:mp4|m4v|webm|mov)$/i.test(fileIdentity(path));
}

export function isAudioAttachment(path: string): boolean {
  return /\.(?:mp3|m4a|aac|wav|ogg|oga|opus|flac)$/i.test(fileIdentity(path));
}

type MessageAttachmentEntry = {
  path: string;
  kind?: string;
  name?: string;
  mime?: string;
  model?: string;
  modelLabel?: string;
  source?: "mb" | "own";
};
const NO_GENERATED_ATTACHMENTS: readonly MessageAttachmentEntry[] = [];

export function splitMessageAttachments(attachments: readonly MessageAttachmentEntry[] = NO_GENERATED_ATTACHMENTS): { images: string[]; files: GalleryFile[] } {
  const images: string[] = [];
  const files: GalleryFile[] = [];
  for (const attachment of attachments) {
    if (attachment.kind === "file") files.push({
      path: attachment.path,
      name: attachment.name || attachmentBasename(attachment.path),
      private: true,
      ...(attachment.mime !== undefined ? { mime: attachment.mime } : {}),
      ...(attachment.model !== undefined ? { model: attachment.model } : {}),
      ...(attachment.modelLabel !== undefined ? { modelLabel: attachment.modelLabel } : {}),
      ...(attachment.source !== undefined ? { source: attachment.source } : {}),
    });
    else if (attachment.kind === "image" || attachment.kind === undefined) images.push(attachment.path);
  }
  return { images, files };
}

function decodedName(value: string): string {
  try { return decodeURIComponent(value); }
  catch { return value; }
}

function attachmentNameSet(names: readonly string[]): Set<string> {
  return new Set(names.flatMap((name) => [name, decodedName(name)]));
}

/** The attachment name an /api/attachments/<name> link points at, ignoring its query or fragment; null for other URLs. */
function deliveredApiAttachmentName(url: string | undefined): string | null {
  if (!url) return null;
  const pathname = url.trim().split(/[?#]/, 1)[0] ?? "";
  if (!pathname.startsWith("/api/attachments/")) return null;
  const name = pathname.slice("/api/attachments/".length);
  return name && !name.includes("/") ? decodedName(name) : null;
}

/**
 * Removes the Markdown nodes that merely duplicate an attachment the gallery already renders. Parsing the whole document
 * (instead of pattern matching raw text) keeps code spans, fenced blocks, titles, angle-bracket destinations, references
 * and brackets inside labels intact. Only the matched nodes' own source ranges are cut; every other character,
 * including hard-break trailing spaces and blank lines, stays byte-for-byte as authored.
 */
function stripDeliveredMarkdown(text: string, delivered: ReadonlySet<string>, targets: { links: boolean; images: boolean }): string {
  if (!text || delivered.size === 0 || !text.includes("/api/attachments/")) return text;
  const tree: MarkdownNode = fromMarkdown(text, { mdastExtensions: [windowsPathDestinations] });
  const definitions = new Map<string, MarkdownNode>();
  const nodes: MarkdownNode[] = [];
  const pending = [tree];
  while (pending.length) {
    const node = pending.pop()!;
    if (node.type === "definition" && node.identifier && node.url) {
      if (!definitions.has(node.identifier)) definitions.set(node.identifier, node);
    } else if (node.type === "link" || node.type === "linkReference" || node.type === "image" || node.type === "imageReference") {
      nodes.push(node);
    }
    if (node.children) pending.push(...[...node.children].reverse());
  }
  const rangeOf = (node: MarkdownNode) => {
    const start = node.position?.start?.offset;
    const end = node.position?.end?.offset;
    return typeof start === "number" && typeof end === "number" && end > start ? { start, end } : null;
  };
  const removals: Array<{ start: number; end: number }> = [];
  const keptReferences = new Set<string>();
  for (const node of nodes) {
    const isLink = node.type === "link" || node.type === "linkReference";
    const isImage = node.type === "image" || node.type === "imageReference";
    const reference = node.type === "linkReference" || node.type === "imageReference";
    const target = node.type === "link" || node.type === "image"
      ? node.url
      : (node.identifier ? definitions.get(node.identifier)?.url : undefined);
    const name = deliveredApiAttachmentName(target);
    const remove = name !== null && delivered.has(name) && ((isLink && targets.links) || (isImage && targets.images));
    const range = remove ? rangeOf(node) : null;
    if (range) {
      removals.push(range);
      continue;
    }
    if (reference && node.identifier) keptReferences.add(node.identifier);
  }
  // A reference definition renders nothing by itself, so a delivered one can go too unless a kept reference still uses it.
  for (const definition of definitions.values()) {
    const name = deliveredApiAttachmentName(definition.url);
    if (name === null || !delivered.has(name)) continue;
    if (definition.identifier && keptReferences.has(definition.identifier)) continue;
    const range = rangeOf(definition);
    if (range) removals.push(range);
  }
  if (!removals.length) return text;
  removals.sort((left, right) => left.start - right.start || left.end - right.end);
  let visible = "";
  let cursor = 0;
  for (const range of removals) {
    if (range.start < cursor) {
      cursor = Math.max(cursor, range.end);
      continue;
    }
    visible += text.slice(cursor, range.start);
    cursor = range.end;
  }
  visible += text.slice(cursor);
  return visible.trim() === "" ? "" : visible;
}

/** Generated pictures are delivered both as attachments and as an /api/attachments/<name> Markdown image. The gallery
 * renders the real attachment; remove only those already-delivered image nodes so the reply does not show a second,
 * unauthorized inline image box. Unrelated Markdown images are left untouched. */
export function stripInlineDeliveredImages(text: string, attachments: readonly MessageAttachmentEntry[] = NO_GENERATED_ATTACHMENTS): string {
  const delivered = attachments.filter((entry) => entry.kind === "image" || entry.kind === undefined).map((entry) => attachmentBasename(entry.path));
  return stripDeliveredMarkdown(text, attachmentNameSet(delivered), { links: false, images: true });
}

/** Generated clips are delivered both as file attachments and as an /api/attachments/<name> Markdown link. The gallery
 * renders the real attachment in the built-in player; remove only links to those delivered videos so the reply does not
 * show a second, plain file link. Unrelated links, code and the rest of the Markdown are left untouched. */
export function stripInlineDeliveredVideos(text: string, attachments: readonly MessageAttachmentEntry[] = NO_GENERATED_ATTACHMENTS): string {
  const delivered = attachments.filter((entry) => entry.kind === "file" && isVideoAttachment(entry.path))
    .map((entry) => entry.name || attachmentBasename(entry.path));
  return stripDeliveredMarkdown(text, attachmentNameSet(delivered), { links: true, images: false });
}

/** Removes the inline copies of everything the gallery renders itself: generated pictures and delivered clips. */
export function stripInlineDeliveredMedia(text: string, attachments: readonly MessageAttachmentEntry[] = NO_GENERATED_ATTACHMENTS): string {
  return stripInlineDeliveredVideos(stripInlineDeliveredImages(text, attachments), attachments);
}

export function replyAttachmentGroup(text: string, attachments: readonly MessageAttachmentEntry[] = NO_GENERATED_ATTACHMENTS): {
  images: string[];
  files: GalleryFile[];
  delivered: Record<string, string>;
} {
  const attached = splitMessageAttachments(attachments);
  const links = collectMessageFiles(text);
  const linkedNames = new Set(links.map((link) => link.name));
  const delivered: Record<string, string> = {};
  const files: GalleryFile[] = [];
  // Videos stay in the gallery as built-in players. Their inline Markdown link is stripped from the reply text; if a
  // caller passes unstripped text, the link must not add a second linked copy of the same clip.
  const renderedVideoNames = new Set<string>();
  const deliveredNames = new Map<string, number>();
  for (const file of attached.files) deliveredNames.set(file.name, (deliveredNames.get(file.name) ?? 0) + 1);
  for (const file of attached.files) {
    const linkedOnce = linkedNames.has(file.name) && deliveredNames.get(file.name) === 1;
    if (linkedOnce && !isVideoAttachment(file.path)) delivered[file.name] = file.path;
    else {
      files.push(file);
      if (isVideoAttachment(file.path) && linkedNames.has(file.name)) renderedVideoNames.add(file.name);
    }
  }
  const taken = new Set([...attached.images, ...attached.files.map((file) => file.path)].map(fileIdentity));
  for (const link of links) {
    if (Object.hasOwn(delivered, link.name) || renderedVideoNames.has(link.name) || taken.has(fileIdentity(link.path))) continue;
    if (isVideoAttachment(link.path) || isAudioAttachment(link.path)) files.push(link);
  }
  return { images: attached.images, files, delivered };
}

export function MessageAttachmentGallery({ text, attachments = NO_GENERATED_ATTACHMENTS, message, eager, className }: {
  text: string;
  attachments?: readonly MessageAttachmentEntry[];
  message: MessageAttachmentContext;
  eager?: boolean;
  className?: string;
}) {
  const attached = useMemo(() => splitMessageAttachments(attachments), [attachments]);
  const files = useMemo(
    () => [...attached.files, ...collectMessageFiles(text, [...attached.images, ...attached.files.map((file) => file.path)])],
    [text, attached],
  );
  return <AttachmentGallery images={attached.images} files={files} message={message} eager={eager} className={className} />;
}

const MEDIA_STALL_MS = 15_000;
const MEDIA_STALL_RETRIES = 2;

/**
 * A proxy or tailnet hiccup can leave a response open with no bytes moving, which would spin "Loading" forever.
 * Abort an attempt after a quiet stretch and start a fresh request; the caller's signal still cancels everything.
 */
async function withStallRetry<T>(
  signal: AbortSignal,
  unavailable: string,
  load: (signal: AbortSignal, progress: () => void) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    const controller = new AbortController();
    let stalled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const progress = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { stalled = true; controller.abort(); }, MEDIA_STALL_MS);
    };
    const forward = () => controller.abort();
    signal.addEventListener("abort", forward, { once: true });
    progress();
    try {
      return await load(controller.signal, progress);
    } catch (reason) {
      if (!stalled || signal.aborted) throw reason;
      if (attempt >= MEDIA_STALL_RETRIES) throw new Error(unavailable);
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", forward);
    }
  }
}

/** Security: the server's MIME is required as well as the filename, so arbitrary bytes never become UI. */
export function loadMessageVideo(
  file: GalleryFile,
  message: MessageAttachmentContext,
  signal: AbortSignal,
): Promise<Blob> {
  return withStallRetry(signal, t("attach.videoUnavailable"), (attempt, progress) => readMessageVideo(file, message, attempt, progress));
}

async function readMessageVideo(
  file: GalleryFile,
  message: MessageAttachmentContext,
  signal: AbortSignal,
  progress: () => void,
): Promise<Blob> {
  const response = await requestMessageFile(file.path, message, signal);
  progress();
  const mime = response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (!mime || !["video/mp4", "video/webm", "video/quicktime", "video/x-m4v"].includes(mime)) {
    await response.body?.cancel();
    throw new Error(t("attach.videoUnavailable"));
  }
  const declared = Number(response.headers.get("content-length"));
  if (declared > FILE_MAX_BYTES) {
    await response.body?.cancel();
    throw new Error(t("attach.fileTooLarge"));
  }
  // Keep this bounded even if a reverse proxy omits Content-Length.
  const reader = response.body?.getReader();
  if (!reader) throw new Error(t("attach.videoUnavailable"));
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    for (;;) {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > FILE_MAX_BYTES) throw new Error(t("attach.fileTooLarge"));
      chunks.push(new Uint8Array(value));
      progress();
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  return new Blob(chunks, { type: mime });
}

/**
 * Where the silent cover frame settles: a short, representative moment (10% in, never more than one second). Invalid or
 * zero-length durations stay at the start; the player only seeks when this is a positive time.
 */
export function videoPreviewSeekTime(durationSeconds: number): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return 0;
  const target = Math.min(1, durationSeconds * 0.1);
  return target > 0 && target < durationSeconds ? target : 0;
}

/**
 * A clip in a message: one native video element, no custom chrome. Once the card approaches the viewport the blob is
 * fetched through the message-scoped, MIME-checked, size-bounded loader, mounted as a muted cover, and seeked to a
 * representative frame. The browser's own controls handle play, sound, full screen and download from then on.
 */
function VideoAttachment({ file, message }: { file: GalleryFile; message: MessageAttachmentContext }) {
  const [preview, setPreview] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [frameReady, setFrameReady] = useState(false);
  const [started, setStarted] = useState(false);
  const request = useRef<AbortController | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const startedRef = useRef(false);
  const previewSeeked = useRef(false);

  useEffect(() => () => {
    // Detach the controller before aborting so a StrictMode effect replay can start a fresh authorized request.
    const current = request.current;
    request.current = null;
    current?.abort();
  }, []);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  useEffect(() => {
    previewSeeked.current = false;
    startedRef.current = false;
    setStarted(false);
    setFrameReady(false);
  }, [preview]);

  // Loading starts when the card comes near the viewport (or at once where IntersectionObserver is unavailable).
  // Leaving or unmounting disconnects the observer, and the unmount cleanup above aborts a request still in flight.
  useEffect(() => {
    const node = cardRef.current;
    if (!node) return;
    if (typeof IntersectionObserver === "undefined") {
      void load();
      return;
    }
    let active = true;
    const observer = new IntersectionObserver((entries) => {
      if (!active || !entries.some((entry) => entry.isIntersecting)) return;
      active = false;
      observer.disconnect();
      void load();
    }, { rootMargin: "320px 0px" });
    observer.observe(node);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [file.path, message.threadId, message.messageId]);

  async function load() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError("");
    setPreview(null);
    try {
      const blob = await loadMessageVideo(file, message, controller.signal);
      if (!controller.signal.aborted) setPreview(URL.createObjectURL(blob));
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : t("attach.videoUnavailable"));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
      if (request.current === controller) request.current = null;
    }
  }
  const playbackFailed = () => {
    previewSeeked.current = false;
    setPreview(null);
    setFrameReady(false);
    setError(t("attach.videoUnavailable"));
  };
  const handlePlay = () => {
    const video = videoRef.current;
    if (!video) return;
    if (!startedRef.current) {
      startedRef.current = true;
      setStarted(true);
      // The cover is muted so nothing sounds before the person presses the native play control.
      video.muted = false;
    }
  };
  const seekPreview = (video: HTMLVideoElement): boolean => {
    if (previewSeeked.current) return true;
    if (startedRef.current) return true;
    const target = videoPreviewSeekTime(video.duration);
    if (!(target > 0)) return false;
    try {
      if (Math.abs(video.currentTime - target) <= 0.01) return false;
      previewSeeked.current = true;
      video.currentTime = target;
    } catch {
      previewSeeked.current = false;
      return false;
    }
    return true;
  };
  const handleMetadata = () => {
    const video = videoRef.current;
    if (video && !startedRef.current) seekPreview(video);
  };
  const handleData = () => {
    const video = videoRef.current;
    if (!video) return;
    if (startedRef.current) {
      setFrameReady(true);
      return;
    }
    if (!seekPreview(video)) setFrameReady(true);
  };

  const showPreview = Boolean(preview && !error);
  const state = showPreview ? (started ? "playing" : "preview") : error ? "error" : loading ? "loading" : "waiting";

  return (
    <div ref={cardRef} data-video-player="" data-video-state={state} className="min-w-0 overflow-hidden rounded-xl border border-hairline/40 bg-inset/40">
      <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden bg-inset">
        {showPreview ? (
          <>
            <video
              ref={videoRef}
              src={preview ?? undefined}
              controls
              playsInline
              muted={!started}
              preload="auto"
              aria-label={t("attach.previewVideo", { name: file.name })}
              className={cn("max-h-full max-w-full", !frameReady && !started && "opacity-0")}
              onLoadedMetadata={handleMetadata}
              onLoadedData={handleData}
              onSeeked={() => setFrameReady(true)}
              onPlay={handlePlay}
              onError={playbackFailed}
            />
            {!frameReady && !started && (
              <div role="status" className="pointer-events-none absolute inset-0 flex animate-pulse items-center justify-center bg-raised/30" aria-label={t("attach.videoLoading")}>
                <LoaderCircle size={22} className="animate-spin text-ink-secondary" aria-hidden="true" />
              </div>
            )}
          </>
        ) : error ? (
          <div className="flex size-full flex-col items-center justify-center gap-2 p-3 text-center">
            <RotateCcw size={22} className="text-danger" aria-hidden="true" />
            <span role="alert" className="text-[12px] text-danger">{error}</span>
            <button
              type="button"
              onClick={() => void load()}
              aria-label={t("attach.retryAria", { name: file.name })}
              title={t("attach.retryAria", { name: file.name })}
              className="rounded-lg border border-hairline/40 bg-panel/60 px-3 py-1 text-[12px] text-ink transition-colors hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              {t("chat.retry")}
            </button>
          </div>
        ) : loading ? (
          <div role="status" className="flex size-full animate-pulse items-center justify-center bg-raised/30" aria-label={t("attach.videoLoading")}>
            <LoaderCircle size={24} className="animate-spin text-ink-secondary" aria-hidden="true" />
          </div>
        ) : (
          <div role="status" className="flex size-full animate-pulse items-center justify-center bg-raised/30" aria-label={t("attach.video")}>
            <Film size={22} className="text-ink-secondary/60" aria-hidden="true" />
          </div>
        )}
      </div>
    </div>
  );
}
const AUDIO_MIMES = ["audio/mpeg", "audio/mp4", "audio/x-m4a", "audio/aac", "audio/wav", "audio/x-wav", "audio/wave", "audio/ogg", "audio/opus", "audio/flac", "audio/x-flac"];

export function loadMessageAudio(
  file: GalleryFile,
  message: MessageAttachmentContext,
  signal: AbortSignal,
): Promise<Blob> {
  return withStallRetry(signal, t("attach.audioUnavailable"), (attempt, progress) => readMessageAudio(file, message, attempt, progress));
}

async function readMessageAudio(
  file: GalleryFile,
  message: MessageAttachmentContext,
  signal: AbortSignal,
  progress: () => void,
): Promise<Blob> {
  const response = await requestMessageFile(file.path, message, signal);
  progress();
  const mime = response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (!mime || !AUDIO_MIMES.includes(mime)) {
    await response.body?.cancel();
    throw new Error(t("attach.audioUnavailable"));
  }
  const declared = Number(response.headers.get("content-length"));
  if (declared > FILE_MAX_BYTES) {
    await response.body?.cancel();
    throw new Error(t("attach.fileTooLarge"));
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error(t("attach.audioUnavailable"));
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    for (;;) {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > FILE_MAX_BYTES) throw new Error(t("attach.fileTooLarge"));
      chunks.push(new Uint8Array(value));
      progress();
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  return new Blob(chunks, { type: mime });
}

function AudioAttachment({ file, message }: { file: GalleryFile; message: MessageAttachmentContext }) {
  const [src, setSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => () => { if (src) URL.revokeObjectURL(src); }, [src]);

  const load = async () => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError("");
    try {
      const blob = await loadMessageAudio(file, message, controller.signal);
      if (!controller.signal.aborted) setSrc(URL.createObjectURL(blob));
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : t("attach.audioUnavailable"));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
      if (request.current === controller) request.current = null;
    }
  };

  return (
    <div className="inline-flex w-72 max-w-full flex-col gap-1.5 rounded-2xl border border-hairline/30 bg-inset/60 px-3 py-2.5 text-left">
      <div className="flex items-center gap-2">
        {src ? <Music size={14} className="shrink-0 text-accent" aria-hidden="true" />
          : (
            <button type="button" disabled={loading} onClick={() => void load()} aria-label={t("attach.previewAudio", { name: file.name })}
              className="flex size-7 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent transition-colors hover:bg-accent/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:cursor-wait">
              {loading ? <LoaderCircle size={14} className="animate-spin" /> : <Play size={13} fill="currentColor" />}
            </button>
          )}
        <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-ink" title={file.name}>{file.name}</span>
        {src && <a href={src} download={file.name} aria-label={t("attach.saveAria", { name: file.name })} title={t("attach.saveAria", { name: file.name })}
          className="shrink-0 rounded-lg p-1 text-ink-secondary hover:bg-raised hover:text-ink"><Download size={14} /></a>}
      </div>
      {src && !error && <audio src={src} controls autoPlay preload="metadata" aria-label={t("attach.previewAudio", { name: file.name })} onError={() => { setSrc(null); setError(t("attach.audioUnavailable")); }} className="h-9 w-full" />}
      {error && <p role="alert" className="text-[11px] text-danger">{error}</p>}
    </div>
  );
}

type GalleryItem = { key: string } & (
  | { kind: "image"; image: PreviewImage }
  | { kind: "video" | "audio" | "file"; file: GalleryFile }
);

const BENEATH_LIMIT = 6;

export function AttachmentGallery({ images = [], files = [], message, eager = false, beneath = false, className }: {
  images?: Array<string | TranscriptImageAttachment>;
  files?: GalleryFile[];
  message?: MessageAttachmentContext;
  eager?: boolean;
  beneath?: boolean;
  className?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [selected, setSelected] = useState<PreviewImage | null>(null);
  const items = useMemo(() => {
    const seen = new Set<string>();
    const result: GalleryItem[] = [];
    for (const reference of images) {
      const path = typeof reference === "string" ? reference : reference.path;
      const key = fileIdentity(path);
      if (seen.has(key)) continue;
      seen.add(key);
      const image = typeof reference === "string" || reference.private
        ? previewImage(path, typeof reference === "string" ? undefined : reference.name)
        : null;
      if (image) result.push({ key, kind: "image", image });
      else result.push({ key, kind: "file", file: typeof reference === "string" ? { path, name: attachmentBasename(path) } : reference });
    }
    for (const file of files) {
      const key = fileIdentity(file.path);
      if (seen.has(key)) continue;
      seen.add(key);
      const trusted = Boolean(message && (file.private || file.linked));
      result.push({ key, kind: trusted && isVideoAttachment(file.path) ? "video" : trusted && isAudioAttachment(file.path) ? "audio" : "file", file });
    }
    return result;
  }, [images, files, message]);
  if (!items.length) return null;
  const limit = beneath ? BENEATH_LIMIT : 4;
  const shown = expanded ? items : items.slice(0, limit);
  const media = shown.filter((item) => item.kind === "image" || item.kind === "video");
  const documents = shown.filter((item) => item.kind === "file" || item.kind === "audio");
  const previews = items.flatMap((item) => item.kind === "image" ? [item.image] : []);
  const label = items.length === 1 ? t("attach.gallerySingle") : t("attach.galleryCount", { count: items.length });
  const dialog = selected && previews.some((image) => image.src === selected.src) && (
    <AttachmentPreviewDialog image={selected} images={previews} initialIndex={previews.findIndex((image) => image.src === selected.src)} onClose={() => setSelected(null)} />
  );

  if (beneath) {
    const thumbs = shown.filter((item) => item.kind === "image");
    const videos = shown.filter((item) => item.kind === "video");
    const rest = shown.filter((item) => item.kind === "file" || item.kind === "audio");
    return (
      <section aria-label={label} className={cn("mt-2.5 flex max-w-full flex-col items-start gap-2 text-start whitespace-normal", className)}>
        {thumbs.length > 0 && (
          <div className="flex max-w-full flex-wrap gap-2">
            {thumbs.map((item) => item.kind === "image" && (
              <div key={item.key} className="min-w-0" title={item.image.name}>
                <AttachmentThumbnail key={item.image.src} image={item.image} eager={eager} onPreview={() => setSelected(item.image)} className="h-24 w-auto max-w-48 rounded-2xl border-0" />
              </div>
            ))}
          </div>
        )}
        {videos.length > 0 && message && (
          <div className={cn("grid w-[min(34rem,70vw)] max-w-full gap-2", videos.length === 1 ? "grid-cols-1" : "grid-cols-2")}>
            {videos.map((item) => item.kind === "video" && (
              <VideoAttachment key={`${message.threadId}:${message.messageId}:${item.key}`} file={item.file} message={message} />
            ))}
          </div>
        )}
        {(rest.length > 0 || items.length > limit) && (
          <div className="flex max-w-full flex-wrap items-start gap-1.5">
            {rest.map((item) => item.kind === "audio" && message
              ? <AudioAttachment key={`${message.threadId}:${message.messageId}:${item.key}`} file={item.file} message={message} />
              : item.kind === "file" && <AttachedFileChip key={item.key} file={item.file} linked={item.file.linked} message={message} compact />)}
            {items.length > limit && (
              <button type="button" onClick={() => setExpanded(!expanded)} aria-expanded={expanded} className="inline-flex h-7 items-center rounded-full px-2.5 text-[13px] leading-none text-ink-secondary transition-colors hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
                {expanded ? t("attach.showLess") : t("attach.moreCount", { count: items.length - limit })}
              </button>
            )}
          </div>
        )}
        {dialog}
      </section>
    );
  }

  return (
    <section aria-label={label} className={cn("mb-1.5 w-[min(34rem,70vw)] max-w-full space-y-1.5 text-left whitespace-normal", className)}>
      {media.length > 0 && (
        <div className={cn("grid gap-2", media.length === 1 ? "grid-cols-1" : "grid-cols-2")}>
          {media.map((item) => item.kind === "image" ? (
            <div key={item.key} className="min-w-0" title={item.image.name}>
              <AttachmentThumbnail key={item.image.src} image={item.image} eager={eager} onPreview={() => setSelected(item.image)} className="max-h-72 rounded-2xl border-0 bg-transparent" />
            </div>
          ) : item.kind === "video" && message ? (
            <VideoAttachment key={`${message.threadId}:${message.messageId}:${item.key}`} file={item.file} message={message} />
          ) : null)}
        </div>
      )}
      {documents.length > 0 && (
        <div className="flex flex-col items-start gap-1.5">
          {documents.map((item) => item.kind === "audio" && message
            ? <AudioAttachment key={`${message.threadId}:${message.messageId}:${item.key}`} file={item.file} message={message} />
            : item.kind === "file" && <AttachedFileChip key={item.key} file={item.file} linked={item.file.linked} message={message} className="max-w-none rounded-xl border-hairline/25 bg-transparent" />)}
        </div>
      )}
      {items.length > limit && (
        <button type="button" onClick={() => setExpanded(!expanded)} aria-expanded={expanded} className="flex min-h-8 items-center gap-1 rounded-lg px-1 py-1 text-[11px] text-ink-secondary transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60">
          {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          {expanded ? t("attach.showLess") : t("attach.showMore", { count: items.length - limit })}
        </button>
      )}
      {dialog}
    </section>
  );
}
