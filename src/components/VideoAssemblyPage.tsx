// Main view of the built-in video assembly workspace. It owns the task list so the home's recent
// tasks and the tool panels stay in sync, keeps imported media across tool switches, and docks the
// selected sidebar bot's real composer under the workbench: talking here talks to that bot.
import { useCallback, useEffect, useState } from "react";
import { X } from "lucide-react";

import { t } from "@/lib/i18n";
import { Composer } from "@/components/Composer";
import { clearComposerDraftIfEquals, fillEmptyComposerDraft } from "@/lib/drafts";
import { useMcpServers } from "@/lib/mcp-servers";
import {
  connectJianying, JIANYING_SERVER_NAME, jianyingStateFromServers, probeJianying,
} from "@/lib/jianying-mcp";
import { listVideoJobs, VideoAssemblyApiError } from "@/lib/video-assembly-api";
import { currentTaskBot, useStore, type Bot } from "@/state/store";
import type { VideoJobView, VideoMediaView } from "../../shared/video-assembly.ts";
import { JIMENG_CANVAS_CLI_PROMPT, JIMENG_NOVEL_CLI_PROMPT, toolForJobKind, type VideoToolId } from "./video-assembly/catalog";
import { VideoAssemblyHome, type VideoPhase2Notice } from "./video-assembly/VideoAssemblyHome";
import { VideoAssemblyToolPanel } from "./video-assembly/VideoAssemblyToolPanel";
import { VideoReferenceChip, type VideoComposerReference } from "./video-assembly/VideoComposerReferences";
import { JimengWorkbenchView } from "./video-assembly/JimengWorkbenchView";

/** Capability references the video workbench can attach to its composer before a message is sent. */
const VIDEO_REFERENCES: Record<string, VideoComposerReference> = {
  jianying: { id: "jianying", kind: "plugin", labelKey: "videoAssembly.app.jianying.name", detailKey: "videoAssembly.ref.jianying.detail" },
  "canvas-cli": { id: "canvas-cli", kind: "skill", labelKey: "videoAssembly.app.canvas.name", detailKey: "videoAssembly.ref.canvas.detail" },
  "novel-cli": { id: "novel-cli", kind: "skill", labelKey: "videoAssembly.app.novel.name", detailKey: "videoAssembly.ref.novel.detail" },
};

function draftIdFor(target: Bot): string {
  return "bot:" + target.id + ":" + target.threadId;
}

function referencePrompt(id: string): string | null {
  if (id === "jianying") return t("videoAssembly.jianying.prompt.listDrafts");
  if (id === "canvas-cli") return JIMENG_CANVAS_CLI_PROMPT;
  if (id === "novel-cli") return JIMENG_NOVEL_CLI_PROMPT;
  return null;
}

function readableError(error: unknown, fallback: string): string {
  if (error instanceof VideoAssemblyApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

export function VideoAssemblyPage({ bot }: { bot?: Bot }) {
  const { dispatch } = useStore();
  const { servers: mcpServers, refresh: refreshMcpServers } = useMcpServers();
  const [tool, setTool] = useState<VideoToolId | null>(null);
  const [focusJobId, setFocusJobId] = useState<string | null>(null);
  const [media, setMedia] = useState<VideoMediaView | null>(null);
  const [jobs, setJobs] = useState<VideoJobView[]>([]);
  const [jobsLoading, setJobsLoading] = useState(true);
  const [jobsError, setJobsError] = useState<string | null>(null);
  const [notice, setNotice] = useState<VideoPhase2Notice | null>(null);
  const [jianyingDialog, setJianyingDialog] = useState(false);
  const [jianyingBusy, setJianyingBusy] = useState(false);
  const [jianyingError, setJianyingError] = useState<string | null>(null);
  const [jianyingStatus, setJianyingStatus] = useState<string | null>(null);
  /** The in-app 即梦AI工作台 page is showing instead of the home/tool views. */
  const [embeddedWebOpen, setEmbeddedWebOpen] = useState(false);
  /** Reference chips each bot has staged in the composer; they belong to that bot's draft until sent. */
  const [referencesByBot, setReferencesByBot] = useState<Record<string, VideoComposerReference[]>>({});
  const jianyingState = jianyingStateFromServers(mcpServers);
  const activeTarget = bot ? currentTaskBot(bot) : undefined;
  const activeReferences = activeTarget ? referencesByBot[activeTarget.id] ?? [] : [];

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

  useEffect(() => {
    if (!jianyingDialog) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !jianyingBusy) setJianyingDialog(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [jianyingDialog, jianyingBusy]);

  const openTool = (next: VideoToolId) => { setFocusJobId(null); setTool(next); };
  const openJob = (job: VideoJobView) => { setTool(toolForJobKind(job.kind)); setFocusJobId(job.id); };
  const back = () => { setTool(null); setFocusJobId(null); void loadJobs(); };

  /** A bot with an explicit MCP allow-list must name jianying; null already includes every enabled server. */
  const ensureJianyingOnBot = (candidate: Bot | undefined) => {
    if (!candidate) return;
    const target = currentTaskBot(candidate);
    if (Array.isArray(target.mcpServers) && !target.mcpServers.includes(JIANYING_SERVER_NAME)) {
      dispatch({ type: "updateBot", botId: target.id, patch: { mcpServers: [...target.mcpServers, JIANYING_SERVER_NAME] } });
    }
  };

  const addReferenceFor = (target: Bot, refId: string) => {
    const reference = VIDEO_REFERENCES[refId];
    if (!reference) return;
    setReferencesByBot((previous) => {
      const current = previous[target.id] ?? [];
      if (current.some((item) => item.id === reference.id)) return previous;
      return { ...previous, [target.id]: [...current, reference] };
    });
  };

  const removeReference = (botId: string, refId: string) => {
    setReferencesByBot((previous) => ({ ...previous, [botId]: (previous[botId] ?? []).filter((item) => item.id !== refId) }));
    const prompt = referencePrompt(refId);
    if (activeTarget && activeTarget.id === botId && prompt) clearComposerDraftIfEquals(draftIdFor(activeTarget), prompt);
  };

  const openJianying = async () => {
    if (jianyingBusy) return;
    if (jianyingState !== "enabled") {
      setJianyingError(null);
      setJianyingStatus(null);
      setJianyingDialog(true);
      return;
    }
    if (!bot) {
      setNotice({ title: t("videoAssembly.app.jianying.name"), badge: t("videoAssembly.app.jianying.tag"), body: t("videoAssembly.jianying.noBot") });
      return;
    }
    setJianyingBusy(true);
    const probe = await probeJianying();
    setJianyingBusy(false);
    if (!probe.ok) {
      setJianyingError(t("videoAssembly.jianying.error", { reason: probe.error ?? "" }));
      setJianyingStatus(null);
      setJianyingDialog(true);
      return;
    }
    const target = currentTaskBot(bot);
    // Stage the reference in the workbench composer instead of jumping to chat; sending does that later.
    addReferenceFor(target, "jianying");
    fillEmptyComposerDraft(draftIdFor(target), t("videoAssembly.jianying.prompt.listDrafts"));
  };

  /** Skill/CLI cards only attach a violet reference and prefill their prompt — nothing runs before Send. */
  const useSkill = (appId: string, prompt: string) => {
    const reference = VIDEO_REFERENCES[appId];
    if (!reference) return;
    if (!bot) {
      setNotice({ title: t(reference.labelKey), badge: t("videoAssembly.app.cli.tag"), body: t("videoAssembly.jianying.noBot") });
      return;
    }
    const target = currentTaskBot(bot);
    addReferenceFor(target, appId);
    fillEmptyComposerDraft(draftIdFor(target), prompt);
  };

  /** Runs after the composer dispatched the message: only now switch to the bot's chat, and grant Jianying if referenced. */
  const handleSent = () => {
    if (!bot) return;
    const target = currentTaskBot(bot);
    const sentReferences = referencesByBot[target.id] ?? [];
    if (sentReferences.some((reference) => reference.id === "jianying")) ensureJianyingOnBot(bot);
    if (sentReferences.length > 0) setReferencesByBot((previous) => ({ ...previous, [target.id]: [] }));
    dispatch({ type: "select", id: bot.id });
  };

  const recheckJianying = async () => {
    if (jianyingBusy) return;
    setJianyingBusy(true);
    setJianyingError(null);
    setJianyingStatus(null);
    const refreshed = await refreshMcpServers().catch(() => null);
    const freshState = jianyingStateFromServers(refreshed ?? mcpServers);
    if (freshState === "missing") {
      setJianyingBusy(false);
      setJianyingStatus(t("videoAssembly.jianying.offline"));
      return;
    }
    if (freshState === "disabled") {
      setJianyingBusy(false);
      setJianyingStatus(t("videoAssembly.jianying.savedOffline"));
      return;
    }
    const probe = await probeJianying();
    setJianyingBusy(false);
    if (probe.ok) setJianyingStatus(t("videoAssembly.jianying.ready"));
    else setJianyingError(t("videoAssembly.jianying.error", { reason: probe.error ?? "" }));
  };

  const connectJianyingNow = async () => {
    if (jianyingBusy) return;
    setJianyingBusy(true);
    setJianyingError(null);
    setJianyingStatus(null);
    const result = await connectJianying();
    if (!result.ok) {
      setJianyingBusy(false);
      setJianyingError(t("videoAssembly.jianying.error", { reason: result.error ?? "" }));
      return;
    }
    await refreshMcpServers().catch(() => {});
    const target = bot ? currentTaskBot(bot) : undefined;
    ensureJianyingOnBot(bot);
    setJianyingBusy(false);
    setJianyingDialog(false);
    setNotice({
      title: t("videoAssembly.app.jianying.name"),
      badge: t("videoAssembly.app.jianying.tag"),
      body: t("videoAssembly.jianying.ok", { name: target?.name ?? "" }),
    });
  };

  return (
    <div data-video-assembly="" data-video-view={embeddedWebOpen ? "jimeng-web" : tool ?? "home"} className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[#0b0c0e] text-[#eef0f3]">
      {embeddedWebOpen ? (
        <JimengWorkbenchView onBack={() => setEmbeddedWebOpen(false)} />
      ) : tool === null ? (
        <VideoAssemblyHome
          jobs={jobs}
          jobsLoading={jobsLoading}
          jobsError={jobsError}
          refreshJobs={() => { void loadJobs(); }}
          onOpenTool={openTool}
          onOpenJob={openJob}
          onNotice={setNotice}
          jianyingState={jianyingState}
          jianyingBusy={jianyingBusy}
          onOpenJianying={() => { void openJianying(); }}
          onUseSkill={useSkill}
          onOpenEmbeddedWeb={() => setEmbeddedWebOpen(true)}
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

      {!embeddedWebOpen && tool === null && (
        bot ? (
          <div data-video-composer-dock="" className="pointer-events-none absolute inset-x-0 bottom-0 z-20 chat-column-dock">
            <Composer
              key={bot.threadId}
              bot={bot}
              referenceChips={activeReferences.length > 0 ? activeReferences.map((reference) => (
                <VideoReferenceChip
                  key={reference.id}
                  reference={reference}
                  onRemove={() => { if (activeTarget) removeReference(activeTarget.id, reference.id); }}
                />
              )) : undefined}
              referenceTokens={activeReferences.some((reference) => reference.kind === "plugin") ? activeReferences.filter((reference) => reference.kind === "plugin").map((reference) => `#${reference.id}`) : undefined}
              topSlot={(
                <div data-video-composer-bot={bot.id} className="flex items-center gap-2 px-1 pb-1 text-[11.5px] text-[#8f96a0]">
                  <span className="inline-block size-1.5 rounded-full bg-emerald-400/80" aria-hidden="true" />
                  <span>{t("videoAssembly.composer.botContext", { name: bot.name })}</span>
                </div>
              )}
              onSent={handleSent}
            />
          </div>
        ) : (
          <p data-video-composer-no-bot="" className="pointer-events-none absolute inset-x-4 bottom-6 z-20 mx-auto w-fit rounded-full border border-[#2b3038] bg-[#121417]/90 px-3 py-1.5 text-[12px] text-[#8f96a0]">
            {t("videoAssembly.composer.noBot")}
          </p>
        )
      )}

      {jianyingDialog && (
        <div
          data-video-jianying-backdrop=""
          className="absolute inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
          onMouseDown={(event) => { if (event.target === event.currentTarget && !jianyingBusy) setJianyingDialog(false); }}
        >
          <div role="dialog" aria-modal="true" aria-labelledby="video-jianying-title" data-video-jianying-dialog="" className="w-full max-w-md rounded-2xl border border-[#2c3139] bg-[#14161a] p-5 text-[#eef0f3] shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="inline-block rounded-full bg-[#1e3a5f] px-2 py-0.5 text-[10.5px] font-medium text-[#8fc1ff]">{t("videoAssembly.app.jianying.tag")}</span>
                <h2 id="video-jianying-title" className="mt-2 break-words text-[16px] font-semibold leading-snug text-white">{t("videoAssembly.jianying.title")}</h2>
              </div>
              <button type="button" data-video-jianying-close="" disabled={jianyingBusy} aria-label={t("videoAssembly.jianying.cancel")} onClick={() => setJianyingDialog(false)} className="flex size-8 shrink-0 items-center justify-center rounded-lg text-[#8b939d] transition-colors hover:bg-[#1d2127] hover:text-white disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#63a8ff]">
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <p className="mt-3 text-[13px] leading-relaxed text-[#b3bac4]">{t("videoAssembly.jianying.intro")}</p>
            <p data-video-jianying-target="" className="mt-2 text-[12px] text-[#8f96a0]">{t("videoAssembly.jianying.targetBot", { name: bot ? currentTaskBot(bot).name : "—" })}</p>
            <p className="mt-1 text-[12px] leading-relaxed text-[#8f96a0]">{t("videoAssembly.jianying.sideEffects")}</p>
            {jianyingStatus && <p data-video-jianying-status="" className="mt-3 text-[12px] text-[#7db8ff]">{jianyingStatus}</p>}
            {jianyingError && <p data-video-jianying-error="" role="alert" className="mt-3 break-words text-[12px] leading-relaxed text-rose-300">{jianyingError}</p>}
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button type="button" data-video-jianying-cancel="" disabled={jianyingBusy} onClick={() => setJianyingDialog(false)} className="rounded-xl border border-[#2c3139] px-3.5 py-2 text-[12.5px] text-[#c9d1dc] transition-colors hover:bg-[#1d2127] disabled:opacity-40">{t("videoAssembly.jianying.cancel")}</button>
              <button type="button" data-video-jianying-recheck="" disabled={jianyingBusy} onClick={() => { void recheckJianying(); }} className="rounded-xl border border-[#2c3139] px-3.5 py-2 text-[12.5px] text-[#c9d1dc] transition-colors hover:bg-[#1d2127] disabled:opacity-40">{t("videoAssembly.jianying.recheck")}</button>
              <button type="button" data-video-jianying-connect="" disabled={jianyingBusy} onClick={() => { void connectJianyingNow(); }} className="rounded-xl bg-[#e9edf2] px-4 py-2 text-[12.5px] font-semibold text-[#111] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50">{jianyingBusy ? t("videoAssembly.jianying.connecting") : t("videoAssembly.jianying.connect")}</button>
            </div>
          </div>
        </div>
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
