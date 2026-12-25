// Main view of the built-in "视频组装工作台" workspace. It owns the task list so the home's recent
// tasks and the tool panels stay in sync, and keeps the imported media across tool switches.
import { useCallback, useEffect, useState } from "react";
import { X } from "lucide-react";

import { t } from "@/lib/i18n";
import { listVideoJobs, VideoAssemblyApiError } from "@/lib/video-assembly-api";
import type { VideoJobView, VideoMediaView } from "../../shared/video-assembly.ts";
import { toolForJobKind, type VideoToolId } from "./video-assembly/catalog";
import { VideoAssemblyHome, type VideoPhase2Notice } from "./video-assembly/VideoAssemblyHome";
import { VideoAssemblyToolPanel } from "./video-assembly/VideoAssemblyToolPanel";

function readableError(error: unknown, fallback: string): string {
  if (error instanceof VideoAssemblyApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

/** Maps what the person typed in the composer to a local tool this phase can really run. */
export function videoToolForTask(task: string): VideoToolId | null {
  const text = task.trim();
  if (!text) return null;
  if (/(字幕提取|提取字幕|识别字幕|生成\s*srt|转写|语音转文字|speech\s*to\s*text|transcri|\bextract\b)/i.test(text)) return "extract";
  if (/(加字幕|添加字幕|压制|硬字幕|烧录|burn|add\s+subtitle)/i.test(text)) return "burn";
  if (/(视频理解|理解|拆解|分析|摘要|章节|高光|分镜|看懂|summar|analyz|understand)/i.test(text)) return "understand";
  return null;
}

export function VideoAssemblyPage() {
  const [tool, setTool] = useState<VideoToolId | null>(null);
  const [focusJobId, setFocusJobId] = useState<string | null>(null);
  const [media, setMedia] = useState<VideoMediaView | null>(null);
  const [jobs, setJobs] = useState<VideoJobView[]>([]);
  const [jobsLoading, setJobsLoading] = useState(true);
  const [jobsError, setJobsError] = useState<string | null>(null);
  const [notice, setNotice] = useState<VideoPhase2Notice | null>(null);

  const loadJobs = useCallback(async (): Promise<void> => {
    setJobsLoading(true);
    setJobsError(null);
    try {
      setJobs(await listVideoJobs());
    } catch (error) {
      setJobsError(readableError(error, t("videoAssembly.error.loadJobs")));
    } finally {
      setJobsLoading(false);
    }
  }, []);

  useEffect(() => { void loadJobs(); }, [loadJobs]);

  useEffect(() => {
    if (!notice) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setNotice(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [notice]);

  const openTool = (next: VideoToolId) => { setFocusJobId(null); setTool(next); };
  const openJob = (job: VideoJobView) => { setTool(toolForJobKind(job.kind)); setFocusJobId(job.id); };
  const back = () => { setTool(null); setFocusJobId(null); void loadJobs(); };

  const submitTask = (task: string) => {
    const matched = videoToolForTask(task);
    if (matched) { openTool(matched); return; }
    setNotice({
      title: t("videoAssembly.phase2.taskTitle"),
      badge: t("videoAssembly.phase2.title"),
      body: t("videoAssembly.phase2.taskBody", { task: task.length > 80 ? task.slice(0, 77) + "…" : task }),
    });
  };

  return (
    <div data-video-assembly="" data-video-view={tool ?? "home"} className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[#0b0c0e] text-[#eef0f3]">
      {tool === null ? (
        <VideoAssemblyHome
          jobs={jobs}
          jobsLoading={jobsLoading}
          jobsError={jobsError}
          refreshJobs={() => { void loadJobs(); }}
          onOpenTool={openTool}
          onOpenJob={openJob}
          onNotice={setNotice}
          onSubmitTask={submitTask}
        />
      ) : (
        <VideoAssemblyToolPanel
          key={tool + ":" + (focusJobId ?? "new")}
          tool={tool}
          jobs={jobs}
          refreshJobs={loadJobs}
          focusJobId={focusJobId}
          media={media}
          onMediaChange={setMedia}
          onBack={back}
        />
      )}

      {notice && (
        <div
          data-video-notice-backdrop=""
          className="absolute inset-0 z-40 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
          onMouseDown={(event) => { if (event.target === event.currentTarget) setNotice(null); }}
        >
          <div role="dialog" aria-modal="true" aria-labelledby="video-phase2-title" data-video-notice="" className="w-full max-w-md rounded-2xl border border-[#2c3139] bg-[#14161a] p-5 text-[#eef0f3] shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="inline-block rounded-full bg-[#1e3a5f] px-2 py-0.5 text-[10.5px] font-medium text-[#8fc1ff]">{notice.badge}</span>
                <h2 id="video-phase2-title" className="mt-2 break-words text-[16px] font-semibold leading-snug text-white">{notice.title}</h2>
              </div>
              <button type="button" data-video-notice-close="" autoFocus aria-label={t("videoAssembly.phase2.close")} onClick={() => setNotice(null)} className="flex size-8 shrink-0 items-center justify-center rounded-lg text-[#8b939d] transition-colors hover:bg-[#1d2127] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#63a8ff]">
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <p className="mt-3 text-[13px] leading-relaxed text-[#b3bac4]">{notice.body}</p>
            <div className="mt-5 flex justify-end">
              <button type="button" data-video-notice-ok="" onClick={() => setNotice(null)} className="rounded-xl bg-[#e9edf2] px-4 py-2 text-[12.5px] font-semibold text-[#111] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#63a8ff]">
                {t("videoAssembly.phase2.close")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
