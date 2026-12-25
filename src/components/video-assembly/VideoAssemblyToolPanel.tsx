// One real local video tool: pick/import a source, set the parameters this tool really supports,
// submit a job, then watch its measured status and download the files it produced. Nothing is
// marked done before the server says so, and failures keep whatever partial artifacts exist.
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  AlertTriangle, ArrowLeft, Captions, Check, CheckCircle2, Copy, Download, Eye, FileText, Loader2, RefreshCw, Type, Upload,
} from "lucide-react";

import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import {
  parseSrt, planFrameTimestamps, VIDEO_MAX_UPLOAD_BYTES,
  type VideoJobView, type VideoMediaInfo, type VideoMediaView, type VideoSubtitleFontSize, type VideoSubtitlePosition,
} from "../../../shared/video-assembly.ts";
import {
  VideoAssemblyApiError, createVideoJob, fetchVideoArtifactText, getVideoJob, importLocalVideoPath, uploadVideoMedia,
  type VideoJobInput,
} from "@/lib/video-assembly-api";
import { VIDEO_TOOL_META, type VideoToolId } from "./catalog";

export interface VideoAssemblyToolPanelProps {
  tool: VideoToolId;
  jobs: VideoJobView[];
  refreshJobs: () => Promise<void>;
  focusJobId: string | null;
  media: VideoMediaView | null;
  onMediaChange: (media: VideoMediaView | null) => void;
  onBack: () => void;
}

const TOOL_ICON: Record<VideoToolId, typeof Captions> = { extract: Captions, burn: Type, understand: Eye };

const CONTROL = "rounded-lg border border-[#2b3038] bg-[#0f1114] px-2.5 py-1.5 text-[12.5px] text-[#eef0f3] outline-none transition-colors focus:border-[#4b8fe0] disabled:cursor-not-allowed disabled:opacity-55 [&>option]:bg-[#14161a] [&>option]:text-[#eef0f3]";
const PRIMARY = "inline-flex items-center justify-center gap-2 rounded-xl bg-[#3b82f6] px-4 py-2.5 text-[13px] font-semibold text-white transition-colors hover:bg-[#2f74e8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8ab8ff] disabled:cursor-not-allowed disabled:opacity-45";
const SECONDARY = "inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#30353d] bg-[#171a1f] px-3 py-1.5 text-[12.5px] font-medium text-[#e2e6eb] transition-colors hover:border-[#414956] hover:bg-[#1d2127] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#63a8ff]";

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof VideoAssemblyApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

function isTerminal(job: VideoJobView | null): boolean {
  return Boolean(job && (job.status === "succeeded" || job.status === "failed"));
}

function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return "—";
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / 1024 / 1024).toFixed(1) + " MB";
}

function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return "—";
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  return (hours > 0 ? hours + ":" : "") + pad(minutes) + ":" + pad(secs);
}

function kindLabel(kind: VideoJobView["kind"]): string {
  return t(("videoAssembly.job.kind." + kind) as LocaleKey);
}

function statusLabel(status: VideoJobView["status"]): string {
  return t(("videoAssembly.status." + status) as LocaleKey);
}

function phaseLabel(phase: VideoJobView["phase"]): string {
  if (phase === "queued") return t("videoAssembly.status.queued");
  return t(("videoAssembly.phase." + phase) as LocaleKey);
}

function statusTone(status: VideoJobView["status"]): string {
  if (status === "succeeded") return "bg-emerald-500/15 text-emerald-300";
  if (status === "failed") return "bg-rose-500/15 text-rose-200";
  if (status === "running") return "bg-sky-500/15 text-sky-200";
  return "bg-amber-500/15 text-amber-200";
}

function artifactOf(job: VideoJobView, key: string) {
  return job.artifacts.find((artifact) => artifact.key === key);
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* try the selection fallback below */ }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

function ArtifactLink({ job, artifactKey, label, primary = false }: { job: VideoJobView; artifactKey: string; label: string; primary?: boolean }) {
  const artifact = artifactOf(job, artifactKey);
  if (!artifact) return null;
  return (
    <a
      href={artifact.url + "?download=1"}
      download={artifact.name}
      data-video-artifact={artifactKey}
      className={primary
        ? "inline-flex items-center gap-2 rounded-xl bg-[#e9edf2] px-3.5 py-2 text-[12.5px] font-semibold text-[#111] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8ab8ff]"
        : SECONDARY}
    >
      <Download size={14} aria-hidden="true" />{label}
      {primary && <span className="text-[11px] font-normal text-[#4b5563]">{formatBytes(artifact.bytes)}</span>}
    </a>
  );
}

function PartialArtifacts({ job }: { job: VideoJobView }) {
  const downloadable = job.artifacts.filter((artifact) => !artifact.key.startsWith("frame-") && artifact.key !== "brief");
  if (downloadable.length === 0) return null;
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {downloadable.map((artifact) => (
        <ArtifactLink key={artifact.key} job={job} artifactKey={artifact.key} label={t("videoAssembly.result.download", { name: artifact.name })} />
      ))}
    </div>
  );
}

function MediaFacts({ info }: { info: VideoMediaInfo }) {
  const unknown = t("videoAssembly.value.unknown");
  const none = t("videoAssembly.value.none");
  const rows: Array<{ key: string; label: string; value: string }> = [
    { key: "duration", label: t("videoAssembly.field.duration"), value: info.durationSec !== null ? formatDuration(info.durationSec) + " (" + info.durationSec + " s)" : unknown },
    { key: "resolution", label: t("videoAssembly.field.resolution"), value: info.width !== null && info.height !== null ? info.width + " × " + info.height : unknown },
    { key: "fps", label: t("videoAssembly.field.fps"), value: info.frameRate !== null ? info.frameRate + " fps" : unknown },
    { key: "videoCodec", label: t("videoAssembly.field.videoCodec"), value: info.videoCodec ?? none },
    { key: "audioCodec", label: t("videoAssembly.field.audioCodec"), value: info.audioCodec ?? none },
    { key: "bitrate", label: t("videoAssembly.field.bitrate"), value: info.bitrate !== null ? Math.round(info.bitrate / 1000) + " kbps" : unknown },
    { key: "size", label: t("videoAssembly.field.size"), value: info.sizeBytes !== null ? formatBytes(info.sizeBytes) : unknown },
    { key: "container", label: t("videoAssembly.field.container"), value: info.formatName ?? unknown },
  ];
  return (
    <dl data-video-info="" className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
      {rows.map((row) => (
        <div key={row.key} data-video-info-item={row.key} className="rounded-lg border border-[#22252b] bg-[#0f1114] px-3 py-2">
          <dt className="text-[11px] text-[#7f8791]">{row.label}</dt>
          <dd className="mt-0.5 break-words text-[12.5px] font-medium text-[#e8ebef]">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function JobFailure({ job }: { job: VideoJobView }) {
  const error = job.error;
  if (!error) return null;
  const titleKey = ("videoAssembly.job.failedTitle." + job.kind) as LocaleKey;
  return (
    <div role="alert" data-video-job-error={error.code} className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5">
      <div className="flex items-start gap-2.5">
        <AlertTriangle size={17} aria-hidden="true" className="mt-0.5 shrink-0 text-rose-300" />
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-rose-100">{t(titleKey)}</p>
          <p data-video-job-message="" className="mt-1 break-words text-[12.5px] leading-relaxed text-rose-100/90">{error.message}</p>
          <p className="mt-1.5 font-mono text-[11px] text-rose-200/60">{t("videoAssembly.job.errorCode", { code: error.code })}</p>
        </div>
      </div>
      {error.code === "asr_not_configured" && (
        <div data-video-asr-hint="" className="mt-3 rounded-lg border border-amber-400/25 bg-amber-400/10 px-3 py-2.5">
          <p className="text-[12.5px] font-semibold text-amber-100">{t("videoAssembly.job.asrNotConfiguredTitle")}</p>
          <p className="mt-1 text-[12px] leading-relaxed text-amber-100/85">{t("videoAssembly.job.asrNotConfiguredHint")}</p>
        </div>
      )}
      <PartialArtifacts job={job} />
    </div>
  );
}

function ExtractResult({ job }: { job: VideoJobView }) {
  return (
    <div data-video-result="extract" className="mt-3">
      <p className="flex items-center gap-2 text-[13.5px] font-semibold text-emerald-200">
        <CheckCircle2 size={16} aria-hidden="true" />{t("videoAssembly.result.extract.title")}
      </p>
      <p className="mt-1 text-[12.5px] text-[#9aa3ae]">{t("videoAssembly.result.extract.cues", { count: job.subtitleCueCount ?? 0 })}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <ArtifactLink job={job} artifactKey="srt" label={t("videoAssembly.result.extract.downloadSrt")} primary />
        <ArtifactLink job={job} artifactKey="audio" label={t("videoAssembly.result.extract.downloadAudio")} />
      </div>
      {job.transcript && (
        <div className="mt-4">
          <h4 className="text-[12px] font-semibold text-[#aeb6c0]">{t("videoAssembly.result.extract.transcript")}</h4>
          <pre data-video-transcript="" className="mt-1.5 max-h-[260px] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-[#22252b] bg-[#0f1114] px-3.5 py-3 font-sans text-[12.5px] leading-relaxed text-[#dfe4ea]">{job.transcript}</pre>
        </div>
      )}
      {artifactOf(job, "srt") && <p className="mt-3 text-[12px] leading-relaxed text-[#7f8791]">{t("videoAssembly.result.extract.nextBurn")}</p>}
    </div>
  );
}

function BurnResult({ job }: { job: VideoJobView }) {
  const mp4 = artifactOf(job, "mp4");
  return (
    <div data-video-result="burn" className="mt-3">
      <p className="flex items-center gap-2 text-[13.5px] font-semibold text-emerald-200">
        <CheckCircle2 size={16} aria-hidden="true" />{t("videoAssembly.result.burn.title")}
      </p>
      {mp4 && (
        <video
          data-video-preview="mp4"
          controls
          playsInline
          preload="metadata"
          src={mp4.url}
          aria-label={t("videoAssembly.result.burn.previewAria")}
          className="mt-3 max-h-[360px] w-full rounded-xl border border-[#22252b] bg-black"
        />
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <ArtifactLink job={job} artifactKey="mp4" label={t("videoAssembly.result.burn.download")} primary />
      </div>
    </div>
  );
}

function UnderstandResult({ job }: { job: VideoJobView }) {
  const frames = job.artifacts.filter((artifact) => artifact.key.startsWith("frame-"));
  const stamps = planFrameTimestamps(job.info?.durationSec ?? null, job.options?.frames ?? Math.max(1, frames.length));
  return (
    <div data-video-result="understand" className="mt-3 space-y-4">
      <p className="flex items-center gap-2 text-[13.5px] font-semibold text-emerald-200">
        <CheckCircle2 size={16} aria-hidden="true" />{t("videoAssembly.result.understand.title")}
      </p>
      {job.info && (
        <section>
          <h4 className="text-[12px] font-semibold text-[#aeb6c0]">{t("videoAssembly.result.understand.info")}</h4>
          <MediaFacts info={job.info} />
        </section>
      )}
      {frames.length > 0 && (
        <section data-video-frames="">
          <h4 className="text-[12px] font-semibold text-[#aeb6c0]">{t("videoAssembly.result.understand.frames", { count: frames.length })}</h4>
          <div className="mt-2 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {frames.map((frame, index) => (
              <figure key={frame.key} className="overflow-hidden rounded-xl border border-[#22252b] bg-[#0f1114]">
                <img src={frame.url} alt={t("videoAssembly.result.understand.frameAlt", { index: index + 1, time: stamps[Math.min(index, stamps.length - 1)]?.toFixed(2) ?? "0.00" })} loading="lazy" data-video-frame={index + 1} className="aspect-video w-full object-cover" />
                <figcaption className="px-2 py-1.5 text-[11px] text-[#8b939d]">#{index + 1} · {stamps[Math.min(index, stamps.length - 1)]?.toFixed(2) ?? "0.00"} s</figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}
      <section data-video-asr-status={job.asr?.status ?? "none"}>
        <h4 className="text-[12px] font-semibold text-[#aeb6c0]">{t("videoAssembly.result.understand.asr")}</h4>
        {job.asr?.status === "ok" && job.transcript && (
          <pre data-video-transcript="" className="mt-1.5 max-h-[240px] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-[#22252b] bg-[#0f1114] px-3.5 py-3 font-sans text-[12.5px] leading-relaxed text-[#dfe4ea]">{job.transcript}</pre>
        )}
        {job.asr?.status === "not_configured" && (
          <p data-video-asr-note="not_configured" className="mt-1.5 rounded-xl border border-amber-400/25 bg-amber-400/10 px-3.5 py-2.5 text-[12px] leading-relaxed text-amber-100/90">{t("videoAssembly.result.understand.asrNotConfigured")}</p>
        )}
        {job.asr?.status === "failed" && (
          <p data-video-asr-note="failed" className="mt-1.5 rounded-xl border border-amber-400/25 bg-amber-400/10 px-3.5 py-2.5 text-[12px] leading-relaxed text-amber-100/90">{t("videoAssembly.result.understand.asrFailed", { message: job.asr.message ?? "" })}</p>
        )}
      </section>
      <div className="flex flex-wrap gap-2">
        <ArtifactLink job={job} artifactKey="brief" label={t("videoAssembly.result.understand.downloadBrief")} />
        <ArtifactLink job={job} artifactKey="srt" label={t("videoAssembly.result.extract.downloadSrt")} />
        <ArtifactLink job={job} artifactKey="audio" label={t("videoAssembly.result.extract.downloadAudio")} />
      </div>
    </div>
  );
}

export function VideoAssemblyToolPanel({ tool, jobs, refreshJobs, focusJobId, media, onMediaChange, onBack }: VideoAssemblyToolPanelProps) {
  const meta = VIDEO_TOOL_META[tool];
  const ToolIcon = TOOL_ICON[tool];
  const [activeJob, setActiveJob] = useState<VideoJobView | null>(() => jobs.find((job) => job.id === focusJobId) ?? null);
  const [activeJobId, setActiveJobId] = useState<string | null>(focusJobId);
  const [pollError, setPollError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [localPath, setLocalPath] = useState("");
  const [srtText, setSrtText] = useState("");
  const [srtSource, setSrtSource] = useState("");
  const [srtLoading, setSrtLoading] = useState(false);
  const [fontSize, setFontSize] = useState<VideoSubtitleFontSize>("medium");
  const [position, setPosition] = useState<VideoSubtitlePosition>("bottom");
  const [frames, setFrames] = useState(6);
  const [copied, setCopied] = useState<"idle" | "ok" | "fail">("idle");
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Opening a recent task (or arriving from another tool) asks the server for its current state.
  useEffect(() => {
    if (!focusJobId) return;
    let cancelled = false;
    setActiveJobId(focusJobId);
    const known = jobs.find((job) => job.id === focusJobId);
    if (known) setActiveJob(known);
    getVideoJob(focusJobId).then((fresh) => { if (!cancelled) { setActiveJob(fresh); setActiveJobId(fresh.id); } }, () => { /* keep the list copy; polling will retry while it is active */ });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- jobs is read as the initial copy only
  }, [focusJobId]);

  // Poll only while the server reports a non-terminal status. Each answer replaces the whole job.
  const activeStatus = activeJob?.id === activeJobId ? activeJob.status : null;
  useEffect(() => {
    if (!activeJobId || !activeStatus || activeStatus === "succeeded" || activeStatus === "failed") return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      try {
        const fresh = await getVideoJob(activeJobId);
        if (cancelled) return;
        setActiveJob(fresh);
        setPollError(null);
        if (isTerminal(fresh)) { void refreshJobs(); return; }
      } catch (error) {
        if (cancelled) return;
        setPollError(errorMessage(error, t("videoAssembly.error.loadJobs")));
      }
      if (!cancelled) timer = setTimeout(() => { void tick(); }, 650);
    };
    timer = setTimeout(() => { void tick(); }, 200);
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [activeJobId, activeStatus, refreshJobs]);

  const srtJobs = useMemo(
    () => jobs.filter((job) => job.status === "succeeded" && job.artifacts.some((artifact) => artifact.key === "srt")),
    [jobs],
  );

  const effectiveMediaId = media?.id ?? activeJob?.mediaId ?? null;
  const running = activeJob?.status === "queued" || activeJob?.status === "running";
  const busy = submitting || running;

  const chooseFile = async (file: File | undefined) => {
    if (!file || importing) return;
    setMediaError(null);
    setImporting(true);
    try {
      const imported = await uploadVideoMedia(file);
      onMediaChange(imported);
    } catch (error) {
      setMediaError(errorMessage(error, t("videoAssembly.error.action")));
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const importPath = async (event: FormEvent) => {
    event.preventDefault();
    const value = localPath.trim();
    if (!value || importing) return;
    setMediaError(null);
    setImporting(true);
    try {
      const imported = await importLocalVideoPath(value);
      onMediaChange(imported);
      setLocalPath("");
    } catch (error) {
      setMediaError(errorMessage(error, t("videoAssembly.error.action")));
    } finally {
      setImporting(false);
    }
  };

  const loadGeneratedSrt = async (jobId: string) => {
    setSrtSource(jobId);
    setActionError(null);
    if (!jobId) return;
    setSrtLoading(true);
    try {
      const text = await fetchVideoArtifactText(jobId, "srt");
      setSrtText(text);
    } catch (error) {
      setActionError(errorMessage(error, t("videoAssembly.error.action")));
    } finally {
      setSrtLoading(false);
    }
  };

  const start = async (input: Omit<VideoJobInput, "mediaId">) => {
    if (!effectiveMediaId) { setActionError(t("videoAssembly.source.notSelected")); return; }
    if (busy) return;
    setSubmitting(true);
    setActionError(null);
    setPollError(null);
    setCopied("idle");
    try {
      const job = await createVideoJob({ ...input, mediaId: effectiveMediaId });
      setActiveJob(job);
      setActiveJobId(job.id);
      void refreshJobs();
    } catch (error) {
      setActionError(errorMessage(error, t("videoAssembly.error.action")));
    } finally {
      setSubmitting(false);
    }
  };

  const run = () => {
    if (tool === "burn") {
      if (!effectiveMediaId) { setActionError(t("videoAssembly.source.notSelected")); return; }
      try {
        parseSrt(srtText);
      } catch (error) {
        setActionError(error instanceof Error ? error.message : t("videoAssembly.error.action"));
        return;
      }
      void start({ kind: "burn-subtitles", srt: srtText, fontSize, position });
      return;
    }
    if (tool === "understand") { void start({ kind: "understand", frames }); return; }
    void start({ kind: "extract-subtitles" });
  };

  const copyPrompt = async () => {
    if (!activeJob?.prompt) return;
    setCopied((await copyToClipboard(activeJob.prompt)) ? "ok" : "fail");
  };

  const showActive = activeJob && activeJob.id === activeJobId;
  const runDisabled = busy || !effectiveMediaId || (tool === "burn" && (!srtText.trim() || srtLoading));

  return (
    <div data-video-tool-panel={tool} className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[1120px] px-4 pb-16 pt-5 sm:px-8 lg:px-10">
        <button
          type="button"
          data-video-back=""
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[12.5px] font-medium text-[#9aa3ae] transition-colors hover:bg-[#171a1f] hover:text-[#e6e8ec] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#63a8ff]"
        >
          <ArrowLeft size={15} aria-hidden="true" />{t("videoAssembly.panel.back")}
        </button>

        <header className="mt-3 flex items-start gap-3">
          <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#1d2635] text-[#63a8ff]"><ToolIcon size={20} /></span>
          <div className="min-w-0">
            <h1 className="text-[21px] font-semibold leading-tight text-[#f3f4f6]">{t(meta.nameKey)}</h1>
            <p className="mt-1 text-[13px] text-[#9aa3ae]">{t(meta.descKey)}</p>
          </div>
        </header>
        <p className="mt-3 max-w-3xl text-[12.5px] leading-relaxed text-[#8f98a3]">{t(meta.hintKey)}</p>

        <div className="mt-5 grid items-start gap-4 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
          <div className="space-y-4">
            <section data-video-source="" className="rounded-2xl border border-[#22252b] bg-[#121417] p-4 sm:p-5">
              <h2 className="text-[13.5px] font-semibold text-[#eef0f3]">{t("videoAssembly.source.label")}</h2>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <label className={"inline-flex items-center gap-1.5 rounded-xl border border-[#30353d] bg-[#1a1e24] px-3.5 py-2 text-[12.5px] font-semibold text-[#eef0f3] transition-colors hover:border-[#414956] focus-within:ring-2 focus-within:ring-[#63a8ff] " + (importing ? "pointer-events-none opacity-55" : "cursor-pointer")}>
                  {importing ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Upload size={14} aria-hidden="true" />}
                  {importing ? t("videoAssembly.source.importing") : t("videoAssembly.source.choose")}
                  <input
                    ref={fileInputRef}
                    data-video-file-input=""
                    type="file"
                    accept=".mp4,.mov,.mkv,.webm,.m4v,.avi,video/mp4,video/quicktime,video/webm,video/x-matroska,video/x-m4v,video/x-msvideo"
                    className="sr-only"
                    disabled={importing}
                    onChange={(event) => { void chooseFile(event.target.files?.[0]); }}
                  />
                </label>
                {media && (
                  <button type="button" data-video-media-clear="" onClick={() => onMediaChange(null)} className={SECONDARY} disabled={importing}>
                    {t("videoAssembly.source.clear")}
                  </button>
                )}
              </div>
              <form onSubmit={(event) => { void importPath(event); }} className="mt-3 flex flex-col gap-2 sm:flex-row">
                <input
                  data-video-path-input=""
                  value={localPath}
                  onChange={(event) => setLocalPath(event.target.value)}
                  placeholder={t("videoAssembly.source.pathPlaceholder")}
                  aria-label={t("videoAssembly.source.pathPlaceholder")}
                  disabled={importing}
                  spellCheck={false}
                  autoComplete="off"
                  className={"min-w-0 flex-1 " + CONTROL}
                />
                <button type="submit" data-video-import-path="" disabled={importing || !localPath.trim()} className={SECONDARY + " shrink-0 disabled:cursor-not-allowed disabled:opacity-45"}>
                  {t("videoAssembly.source.importPath")}
                </button>
              </form>
              {mediaError && <p role="alert" data-video-media-error="" className="mt-2.5 flex items-start gap-1.5 text-[12px] leading-relaxed text-rose-300"><AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden="true" />{mediaError}</p>}
              {media ? (
                <p data-video-media-selected={media.id} className="mt-3 break-all rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3 py-2 text-[12px] text-emerald-100">
                  <Check size={12} className="mr-1.5 inline" aria-hidden="true" />{t("videoAssembly.source.selected", { name: media.name, size: formatBytes(media.sizeBytes) })}
                </p>
              ) : activeJob ? (
                <p data-video-media-from-job={activeJob.mediaId} className="mt-3 break-all text-[12px] text-[#9aa3ae]">{t("videoAssembly.source.currentJob", { name: activeJob.sourceName })}</p>
              ) : (
                <p data-video-media-none="" className="mt-3 text-[12px] text-[#7f8791]">{t("videoAssembly.source.notSelected")}</p>
              )}
              <p className="mt-2.5 text-[11.5px] leading-relaxed text-[#6f7680]">{t("videoAssembly.source.hint", { limit: Math.round(VIDEO_MAX_UPLOAD_BYTES / 1024 / 1024) })}</p>
            </section>

            <section data-video-params="" className="rounded-2xl border border-[#22252b] bg-[#121417] p-4 sm:p-5">
              {tool === "burn" && (
                <div className="space-y-3.5">
                  <div>
                    <label htmlFor="video-srt-source" className="block text-[12px] font-medium text-[#aeb6c0]">{t("videoAssembly.burn.fromJobs")}</label>
                    {srtJobs.length > 0 ? (
                      <select id="video-srt-source" data-video-srt-source="" value={srtSource} onChange={(event) => { void loadGeneratedSrt(event.target.value); }} disabled={srtLoading} className={"mt-1.5 w-full " + CONTROL}>
                        <option value="">{t("videoAssembly.burn.fromJobsPlaceholder")}</option>
                        {srtJobs.map((job) => (
                          <option key={job.id} value={job.id}>{kindLabel(job.kind)} · {job.sourceName} · {job.subtitleCueCount ?? "?"}</option>
                        ))}
                      </select>
                    ) : (
                      <p data-video-srt-source-empty="" className="mt-1.5 rounded-lg border border-dashed border-[#2b3038] px-3 py-2 text-[11.5px] leading-relaxed text-[#7f8791]">{t("videoAssembly.burn.fromJobsNone")}</p>
                    )}
                    {srtLoading && <p role="status" className="mt-1.5 flex items-center gap-1.5 text-[11.5px] text-[#9aa3ae]"><Loader2 size={12} className="animate-spin" aria-hidden="true" />{t("videoAssembly.burn.loadingSrt")}</p>}
                  </div>
                  <div>
                    <label htmlFor="video-srt-text" className="block text-[12px] font-medium text-[#aeb6c0]">{t("videoAssembly.burn.srtLabel")}</label>
                    <textarea
                      id="video-srt-text"
                      data-video-srt-text=""
                      value={srtText}
                      onChange={(event) => { setSrtText(event.target.value); if (srtSource) setSrtSource(""); setActionError(null); }}
                      rows={7}
                      placeholder={t("videoAssembly.burn.srtPlaceholder")}
                      spellCheck={false}
                      className={"mt-1.5 w-full resize-y font-mono text-[12px] leading-relaxed " + CONTROL}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="video-font-size" className="block text-[12px] font-medium text-[#aeb6c0]">{t("videoAssembly.burn.fontSize")}</label>
                      <select id="video-font-size" data-video-font-size="" value={fontSize} onChange={(event) => setFontSize(event.target.value as VideoSubtitleFontSize)} className={"mt-1.5 w-full " + CONTROL}>
                        <option value="small">{t("videoAssembly.burn.size.small")}</option>
                        <option value="medium">{t("videoAssembly.burn.size.medium")}</option>
                        <option value="large">{t("videoAssembly.burn.size.large")}</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="video-position" className="block text-[12px] font-medium text-[#aeb6c0]">{t("videoAssembly.burn.position")}</label>
                      <select id="video-position" data-video-position="" value={position} onChange={(event) => setPosition(event.target.value as VideoSubtitlePosition)} className={"mt-1.5 w-full " + CONTROL}>
                        <option value="bottom">{t("videoAssembly.burn.position.bottom")}</option>
                        <option value="top">{t("videoAssembly.burn.position.top")}</option>
                      </select>
                    </div>
                  </div>
                </div>
              )}
              {tool === "understand" && (
                <div>
                  <label htmlFor="video-frame-count" className="block text-[12px] font-medium text-[#aeb6c0]">{t("videoAssembly.understand.frames")}</label>
                  <select id="video-frame-count" data-video-frames-count="" value={frames} onChange={(event) => setFrames(Number(event.target.value))} className={"mt-1.5 w-full sm:w-48 " + CONTROL}>
                    {[4, 6, 8].map((count) => <option key={count} value={count}>{t("videoAssembly.understand.framesCount", { count })}</option>)}
                  </select>
                </div>
              )}
              {actionError && (
                <div role="alert" data-video-action-error="" className="mb-3 flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-[12.5px] leading-relaxed text-rose-200">
                  <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" /><span className="min-w-0 break-words">{actionError}</span>
                </div>
              )}
              <button type="button" data-video-run={tool} onClick={run} disabled={runDisabled} className={PRIMARY + (tool === "burn" || tool === "understand" ? " mt-4" : "")}>
                {submitting ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : null}
                {t(meta.runKey)}
              </button>
              {!effectiveMediaId && <p className="mt-2 text-[11.5px] text-[#7f8791]">{t("videoAssembly.source.notSelected")}</p>}
            </section>
          </div>

          <section data-video-job-card="" aria-live="polite" className="min-w-0 rounded-2xl border border-[#22252b] bg-[#121417] p-4 sm:p-5">
            {!showActive && (
              <div data-video-job-empty="" className="flex min-h-[220px] flex-col items-center justify-center gap-2.5 text-center">
                <FileText size={26} aria-hidden="true" className="text-[#3f4956]" />
                <p className="text-[13px] font-medium text-[#aeb6c0]">{t("videoAssembly.job.emptyTitle")}</p>
                <p className="max-w-xs text-[12px] leading-relaxed text-[#7f8791]">{t("videoAssembly.job.emptyHint")}</p>
              </div>
            )}
            {showActive && activeJob && (
              <div data-video-active-job={activeJob.id}>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-[13.5px] font-semibold text-[#eef0f3]">{kindLabel(activeJob.kind)}</h2>
                  <span data-video-job-status={activeJob.status} className={"rounded-full px-2 py-0.5 text-[11px] font-medium " + statusTone(activeJob.status)}>{statusLabel(activeJob.status)}</span>
                  <button type="button" onClick={() => { void refreshJobs(); }} className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] text-[#8b939d] hover:bg-[#171a1f] hover:text-[#dfe4ea]" aria-label={t("videoAssembly.recent.refresh")}>
                    <RefreshCw size={12} aria-hidden="true" />{t("videoAssembly.recent.refresh")}
                  </button>
                </div>
                <p className="mt-1 break-all text-[11.5px] text-[#7f8791]">{activeJob.sourceName}</p>

                {activeJob.status === "queued" && (
                  <div role="status" data-video-job-progress="queued" className="mt-4 rounded-xl border border-amber-400/20 bg-amber-400/5 px-3.5 py-3">
                    <p className="flex items-center gap-2 text-[12.5px] font-medium text-amber-100"><Loader2 size={14} className="animate-spin" aria-hidden="true" />{phaseLabel(activeJob.phase)}</p>
                    <p className="mt-1.5 text-[12px] leading-relaxed text-amber-100/75">{t("videoAssembly.job.queuedNote")}</p>
                  </div>
                )}
                {activeJob.status === "running" && (
                  <div role="status" data-video-job-progress={activeJob.phase} className="mt-4 rounded-xl border border-sky-400/20 bg-sky-400/5 px-3.5 py-3">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] font-medium text-sky-100">
                      <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                      <span>{phaseLabel(activeJob.phase)}</span>
                      {activeJob.progress !== null && <span data-video-job-percent={Math.round(activeJob.progress)} className="ml-auto font-mono text-[11.5px] text-sky-200/80">{t("videoAssembly.job.progress", { percent: Math.round(activeJob.progress) })}</span>}
                    </p>
                    {activeJob.progress !== null && (
                      <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(activeJob.progress)} aria-label={phaseLabel(activeJob.phase)} className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-[#1d2632]">
                        <div className="h-full rounded-full bg-[#63a8ff] transition-[width] duration-300 ease-out" style={{ width: Math.max(0, Math.min(100, activeJob.progress)) + "%" }} />
                      </div>
                    )}
                    {pollError && <p role="alert" data-video-poll-error="" className="mt-2 text-[11.5px] leading-relaxed text-amber-200">{pollError}</p>}
                  </div>
                )}
                {activeJob.status === "failed" && <JobFailure job={activeJob} />}
                {activeJob.status === "succeeded" && activeJob.kind === "extract-subtitles" && <ExtractResult job={activeJob} />}
                {activeJob.status === "succeeded" && activeJob.kind === "burn-subtitles" && <BurnResult job={activeJob} />}
                {activeJob.status === "succeeded" && activeJob.kind === "understand" && <UnderstandResult job={activeJob} />}

                {showActive && activeJob.status === "succeeded" && activeJob.kind === "understand" && activeJob.prompt && (
                  <div data-video-prompt="" className="mt-4 border-t border-[#22252b] pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-[12px] font-semibold text-[#aeb6c0]">{t("videoAssembly.result.understand.prompt")}</h4>
                      <button type="button" data-video-copy-prompt="" onClick={() => { void copyPrompt(); }} className={SECONDARY}>
                        {copied === "ok" ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                        {copied === "ok" ? t("videoAssembly.result.understand.copied") : t("videoAssembly.result.understand.copy")}
                      </button>
                    </div>
                    {copied === "fail" && <p role="alert" className="mt-2 text-[11.5px] text-rose-300">{t("videoAssembly.result.understand.copyFailed")}</p>}
                    <pre data-video-prompt-text="" className="mt-2 max-h-[260px] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-[#22252b] bg-[#0f1114] px-3.5 py-3 font-mono text-[11.5px] leading-relaxed text-[#cfd6de]">{activeJob.prompt}</pre>
                    <p className="mt-2 text-[11.5px] leading-relaxed text-[#7f8791]">{t("videoAssembly.result.understand.promptNote")}</p>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
