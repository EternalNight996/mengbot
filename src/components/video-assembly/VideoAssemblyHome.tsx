// The approved dark home of the video assembly workbench: hero title, task-category tabs that
// filter scene posters, the 2×3 everyday tools grid, the pro-app row and the task composer.
// Only the three MVP tools open a real local workflow; every other card explains phase 2.
import { useState, type FormEvent, type KeyboardEvent } from "react";
import {
  ArrowUp, Captions, Clapperboard, Eraser, ExternalLink, Eye, Image as ImageIcon, Loader2, Plus, RefreshCw, Sparkles, Type,
} from "lucide-react";

import { t } from "@/lib/i18n";
import { openExternalLink } from "@/lib/app-links";
import type { LocaleKey } from "@/locales";
import type { VideoJobView } from "../../../shared/video-assembly.ts";
import {
  VIDEO_APP_CARDS, VIDEO_CATEGORIES, VIDEO_TOOL_CARDS, scenesForCategory,
  type VideoCategoryId, type VideoToolCard, type VideoToolIcon, type VideoToolId,
} from "./catalog";

export interface VideoPhase2Notice {
  title: string;
  badge: string;
  body: string;
}

const TOOL_ICONS: Record<VideoToolIcon, typeof Captions> = {
  eraser: Eraser,
  captions: Captions,
  sparkles: Sparkles,
  type: Type,
  eye: Eye,
  image: ImageIcon,
};

function kindLabel(kind: VideoJobView["kind"]): string {
  return t(("videoAssembly.job.kind." + kind) as LocaleKey);
}

function statusTone(status: VideoJobView["status"]): string {
  if (status === "succeeded") return "bg-emerald-500/15 text-emerald-400";
  if (status === "failed") return "bg-rose-500/15 text-rose-300";
  if (status === "running") return "bg-sky-500/15 text-sky-300";
  return "bg-amber-500/15 text-amber-300";
}

function formatWhen(at: number): string {
  try {
    return new Intl.DateTimeFormat(undefined, { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(at));
  } catch {
    return "";
  }
}

export interface VideoAssemblyHomeProps {
  jobs: VideoJobView[];
  jobsLoading: boolean;
  jobsError: string | null;
  refreshJobs: () => void;
  onOpenTool: (tool: VideoToolId) => void;
  onOpenJob: (job: VideoJobView) => void;
  onNotice: (notice: VideoPhase2Notice) => void;
  onSubmitTask: (task: string) => void;
}

export function VideoAssemblyHome({ jobs, jobsLoading, jobsError, refreshJobs, onOpenTool, onOpenJob, onNotice, onSubmitTask }: VideoAssemblyHomeProps) {
  const [category, setCategory] = useState<VideoCategoryId>("recommended");
  const [task, setTask] = useState("");
  const scenes = scenesForCategory(category);

  const openUnavailable = (name: string, titleKey?: LocaleKey) => {
    onNotice({ title: name, badge: t("videoAssembly.phase2.title"), body: t("videoAssembly.phase2.body", { name: titleKey ? t(titleKey) : name }) });
  };

  const clickTool = (card: VideoToolCard) => {
    if (card.available && card.tool) onOpenTool(card.tool);
    else openUnavailable(t(card.labelKey));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const value = task.trim();
    if (!value) return;
    onSubmitTask(value);
    setTask("");
  };

  const onTabsKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const index = VIDEO_CATEGORIES.findIndex((item) => item.id === category);
    const next = (index + (event.key === "ArrowRight" ? 1 : VIDEO_CATEGORIES.length - 1)) % VIDEO_CATEGORIES.length;
    const target = VIDEO_CATEGORIES[next]!;
    setCategory(target.id);
    event.currentTarget.querySelector<HTMLButtonElement>('[data-video-category="' + target.id + '"]')?.focus();
  };

  return (
    <div data-video-home="" className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[1240px] px-4 pb-[168px] pt-6 sm:px-8 sm:pt-8 lg:px-12">
        <header className="flex justify-center">
          <div className="flex items-center gap-3 text-center sm:gap-3.5">
            <span
              aria-hidden="true"
              className="flex size-11 shrink-0 items-center justify-center rounded-full text-[#3b2314] shadow-[0_6px_24px_rgba(255,150,80,0.28)] sm:size-12"
              style={{ background: "linear-gradient(135deg,#ffd08a,#ff8a4c)" }}
            >
              <Clapperboard size={23} strokeWidth={2.1} />
            </span>
            <h1 className="text-[22px] font-bold leading-tight tracking-[0.3px] text-[#f3f4f6] sm:text-[27px]">
              {t("videoAssembly.title")}
            </h1>
          </div>
        </header>

        <section className="mt-6 sm:mt-7" aria-labelledby="video-assembly-question">
          <p id="video-assembly-question" className="text-[14px] font-medium text-[#e7e9ed]">{t("videoAssembly.question")}</p>
          <div
            role="tablist"
            aria-label={t("videoAssembly.categories.label")}
            onKeyDown={onTabsKeyDown}
            className="mt-3 flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] sm:gap-2.5 [&::-webkit-scrollbar]:hidden"
          >
            {VIDEO_CATEGORIES.map((item) => {
              const selected = item.id === category;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  id={"video-cat-" + item.id}
                  aria-selected={selected}
                  aria-controls="video-scene-panel"
                  tabIndex={selected ? 0 : -1}
                  data-video-category={item.id}
                  onClick={() => setCategory(item.id)}
                  className={
                    "shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#63a8ff] " +
                    (selected ? "bg-[#202329] font-semibold text-white" : "text-[#9aa0a8] hover:bg-[#17191d] hover:text-[#d5d9df]")
                  }
                >
                  {t(item.labelKey)}
                </button>
              );
            })}
          </div>

          <div
            id="video-scene-panel"
            role="tabpanel"
            aria-labelledby={"video-cat-" + category}
            data-video-scenes={category}
            className="mt-2.5 flex gap-3 overflow-x-auto pb-2 [scrollbar-width:thin] [scrollbar-color:#2a2e36_transparent]"
          >
            {scenes.map((scene) => (
              <button
                key={scene.id}
                type="button"
                data-video-scene={scene.id}
                title={t("videoAssembly.phase2.title")}
                onClick={() => onNotice({ title: t(scene.titleKey), badge: t("videoAssembly.phase2.title"), body: t("videoAssembly.phase2.body", { name: t(scene.titleKey) }) })}
                className="group w-[176px] shrink-0 overflow-hidden rounded-[14px] border border-[#22252b] bg-[#15171b] text-left transition-transform duration-150 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#63a8ff] sm:w-[200px] xl:w-[205px]"
              >
                <span
                  className="flex h-[100px] items-center justify-center px-3 text-center text-[26px] font-bold leading-tight text-white sm:h-[112px] sm:text-[31px]"
                  style={{ background: scene.gradient, textShadow: "0 2px 12px rgba(0,0,0,0.4)" }}
                >
                  <span className="truncate">{t(scene.labelKey)}</span>
                </span>
                <span className="flex items-center gap-1.5 px-2.5 py-2.5 text-[12.5px] font-semibold text-[#e6e8ec]">
                  <span className="truncate">{t(scene.titleKey)}</span>
                </span>
              </button>
            ))}
          </div>
        </section>

        <section className="mt-3" aria-labelledby="video-tools-title">
          <h2 id="video-tools-title" className="text-[15px] font-semibold text-[#f0f2f5]">{t("videoAssembly.section.tools")}</h2>
          <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {VIDEO_TOOL_CARDS.map((card) => {
              const Icon = TOOL_ICONS[card.icon];
              return (
                <button
                  key={card.id}
                  type="button"
                  data-video-tool-card={card.id}
                  data-video-tool-available={card.available ? "true" : "false"}
                  onClick={() => clickTool(card)}
                  className="flex items-center gap-3 rounded-xl border border-[#22252b] bg-[#14161a] px-3.5 py-3 text-left transition-colors hover:border-[#30353d] hover:bg-[#181b20] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#63a8ff]"
                >
                  <span aria-hidden="true" className="flex size-[34px] shrink-0 items-center justify-center rounded-[9px] bg-[#1d2635] text-[#63a8ff]">
                    <Icon size={17} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-[13px] font-semibold text-[#eef0f3]">{t(card.labelKey)}</span>
                      {card.available && (
                        <span data-video-tool-badge={card.id} className="shrink-0 rounded-full bg-emerald-500/15 px-1.5 py-px text-[10px] font-medium text-emerald-300">
                          {t("videoAssembly.badge.available")}
                        </span>
                      )}
                    </span>
                    <span className="mt-0.5 block truncate text-[11px] text-[#7f8791]">{t(card.descKey)}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="mt-5" aria-labelledby="video-apps-title">
          <h2 id="video-apps-title" className="text-[15px] font-semibold text-[#f0f2f5]">{t("videoAssembly.section.apps")}</h2>
          <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            {VIDEO_APP_CARDS.map((app) => {
              const external = app.action.kind === "external";
              return (
                <button
                  key={app.id}
                  type="button"
                  data-video-app={app.id}
                  data-video-app-action={app.action.kind}
                  onClick={() => {
                    if (app.action.kind === "external") void openExternalLink(app.action.url);
                    else onNotice({ title: t(app.nameKey), badge: t("videoAssembly.phase2.title"), body: t(app.action.noticeKey) });
                  }}
                  className="flex items-center gap-3 rounded-xl border border-[#22252b] bg-[#14161a] px-3.5 py-3 text-left transition-colors hover:border-[#30353d] hover:bg-[#181b20] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#63a8ff]"
                >
                  <span aria-hidden="true" className="flex size-[34px] shrink-0 items-center justify-center rounded-[9px] text-[15px] font-extrabold" style={{ background: app.glyphBackground, color: app.glyphColor }}>
                    {app.glyph}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-1 gap-y-0.5">
                      <span className="truncate text-[13px] font-semibold text-[#eef0f3]">{t(app.nameKey)}</span>
                      {app.tagKey && (
                        <span className="shrink-0 rounded-[5px] bg-[#1e3a5f] px-1.5 py-px text-[10px] font-medium text-[#7db8ff]">{t(app.tagKey)}</span>
                      )}
                    </span>
                    <span className="mt-0.5 block text-[11px] leading-4 text-[#7f8791]">{t(app.descKey)}</span>
                    <span className="mt-1 flex items-center gap-1 text-[10.5px] font-medium text-[#9aa3ae]">
                      {external && <ExternalLink size={11} aria-hidden="true" />}
                      {t(app.stateKey)}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <section data-video-recent="" className="mt-7" aria-labelledby="video-recent-title">
          <div className="flex items-center justify-between gap-3">
            <h2 id="video-recent-title" className="text-[15px] font-semibold text-[#f0f2f5]">{t("videoAssembly.section.recent")}</h2>
            <button
              type="button"
              data-video-recent-refresh=""
              onClick={refreshJobs}
              disabled={jobsLoading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#262a31] px-2.5 py-1 text-[12px] text-[#a5abb4] transition-colors hover:border-[#343a44] hover:text-[#e6e8ec] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {jobsLoading ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={12} aria-hidden="true" />}
              {t("videoAssembly.recent.refresh")}
            </button>
          </div>
          {jobsError && (
            <div role="alert" data-video-recent-error="" className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-[12.5px] text-rose-200">
              <span>{t("videoAssembly.recent.error", { message: jobsError })}</span>
              <button type="button" onClick={refreshJobs} className="rounded-lg border border-rose-400/30 px-2.5 py-1 text-[12px] font-medium hover:bg-rose-500/15">
                {t("videoAssembly.recent.retry")}
              </button>
            </div>
          )}
          {jobsLoading && jobs.length === 0 && !jobsError && (
            <p role="status" data-video-recent-loading="" className="mt-2.5 flex items-center gap-2 text-[12.5px] text-[#8f96a0]">
              <Loader2 size={14} className="animate-spin" aria-hidden="true" />{t("videoAssembly.recent.loading")}
            </p>
          )}
          {!jobsLoading && !jobsError && jobs.length === 0 && (
            <p data-video-recent-empty="" className="mt-2.5 rounded-xl border border-dashed border-[#262a31] bg-[#101215]/60 px-4 py-3.5 text-[12.5px] leading-relaxed text-[#8b929c]">
              {t("videoAssembly.recent.empty")}
            </p>
          )}
          {jobs.length > 0 && (
            <ul className="mt-2.5 grid gap-2 sm:grid-cols-2">
              {jobs.slice(0, 8).map((job) => (
                <li key={job.id}>
                  <button
                    type="button"
                    data-video-recent-item={job.id}
                    data-video-recent-kind={job.kind}
                    data-video-recent-status={job.status}
                    onClick={() => onOpenJob(job)}
                    className="flex w-full items-center gap-3 rounded-xl border border-[#22252b] bg-[#14161a] px-3.5 py-2.5 text-left transition-colors hover:border-[#30353d] hover:bg-[#181b20] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#63a8ff]"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-[13px] font-semibold text-[#eef0f3]">{kindLabel(job.kind)}</span>
                        <span className={"shrink-0 rounded-full px-2 py-px text-[10.5px] font-medium " + statusTone(job.status)}>{t(("videoAssembly.status." + job.status) as LocaleKey)}</span>
                      </span>
                      <span className="mt-0.5 block truncate text-[11.5px] text-[#868d97]">{job.sourceName} · {formatWhen(job.createdAt)}</span>
                    </span>
                    {job.status === "failed" && job.error && (
                      <span className="hidden max-w-[45%] truncate text-[11px] text-rose-300/80 sm:block" title={job.error.message}>{job.error.message}</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 px-4 pb-4 pt-8 sm:px-8" style={{ background: "linear-gradient(to top,#0b0c0e 62%,rgba(11,12,14,0.85) 82%,rgba(11,12,14,0))" }}>
        <form
          data-video-composer=""
          onSubmit={submit}
          className="pointer-events-auto mx-auto flex min-h-[92px] w-full max-w-[1090px] flex-col rounded-[18px] border border-[#2b3038] bg-[#121417] px-4 pb-2.5 pt-3 shadow-[0_-12px_40px_rgba(0,0,0,0.35)] focus-within:border-[#3b4350]"
        >
          <input
            data-video-composer-input=""
            value={task}
            onChange={(event) => setTask(event.target.value)}
            placeholder={t("videoAssembly.composer.placeholder")}
            aria-label={t("videoAssembly.composer.aria")}
            autoComplete="off"
            maxLength={500}
            className="min-h-[36px] w-full flex-1 bg-transparent text-[14px] text-[#eef0f3] outline-none placeholder:text-[#6f7680]"
          />
          <div className="mt-2 flex items-center gap-3 text-[12px] text-[#a5abb4] sm:gap-4">
            <span data-video-composer-hint="" className="hidden min-w-0 flex-1 truncate text-[11.5px] text-[#6f7680] md:inline">{t("videoAssembly.composer.hint")}</span>
            <span className="ml-auto inline-flex shrink-0 items-center gap-1"><Plus size={13} aria-hidden="true" className="sm:hidden" /><span className="hidden sm:inline">＋</span>{t("videoAssembly.composer.local")}</span>
            <span className="hidden shrink-0 items-center gap-1 sm:inline-flex">▣ {t("videoAssembly.composer.project")}</span>
            <span className="hidden shrink-0 items-center gap-1 lg:inline-flex">◇ {t("videoAssembly.composer.skills")}</span>
            <span className="hidden shrink-0 items-center gap-1 xl:inline-flex">✓ {t("videoAssembly.composer.confirm")}</span>
            <button
              type="submit"
              data-video-composer-send=""
              aria-label={t("videoAssembly.composer.send")}
              disabled={!task.trim()}
              className="ml-auto flex size-[30px] shrink-0 items-center justify-center rounded-full bg-[#e9edf2] text-[#111] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45 sm:ml-0"
            >
              <ArrowUp size={16} strokeWidth={2.4} aria-hidden="true" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
