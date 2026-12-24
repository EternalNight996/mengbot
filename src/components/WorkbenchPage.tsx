import {
  ArrowLeft,
  Clapperboard,
  FileText,
  Image as ImageIcon,
  LayoutGrid,
  Mic,
  Sparkles,
  UsersRound,
  Video,
  type LucideIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";

import type { LocaleKey } from "@/locales";
import { currentDraftText, replaceComposerDraftText } from "@/lib/drafts";
import { t } from "@/lib/i18n";
import {
  launchWorkbenchTask,
  officialWorkbenchRegistry,
  pickWorkbenchAssistant,
  setWorkbenchEnabled,
  useWorkbenchEnabled,
  workbenchDraftId,
  workbenchLaunchFailureKey,
  type WorkbenchLaunchFailure,
} from "@/lib/workbench-host";
import { cn } from "@/lib/cn";
import { useStore } from "@/state/store";
import { WORKBENCH_HOST_CAPABILITIES, workbenchToolShortName, type WorkbenchPackage } from "../../shared/workbench/index.ts";

const WORKBENCH_ICONS: Record<string, LucideIcon> = {
  clapperboard: Clapperboard,
  "file-text": FileText,
  mic: Mic,
  image: ImageIcon,
  video: Video,
  sparkles: Sparkles,
  "users-round": UsersRound,
  "layout-grid": LayoutGrid,
};

function WorkbenchGlyph({ name, size = 20 }: { name: string; size?: number }) {
  const Glyph = WORKBENCH_ICONS[name] ?? LayoutGrid;
  return <Glyph size={size} aria-hidden="true" />;
}

function EnabledSwitch({ workbench, className }: { workbench: WorkbenchPackage; className?: string }) {
  const enabled = useWorkbenchEnabled(workbench.id);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      aria-label={`${enabled ? t("workbench.gallery.disable") : t("workbench.gallery.enable")} ${workbench.name}`}
      data-workbench-toggle={workbench.id}
      onClick={() => setWorkbenchEnabled(workbench.id, !enabled)}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors",
        enabled ? "bg-success" : "bg-control",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform",
          enabled ? "translate-x-[18px]" : "translate-x-[3px]",
        )}
      />
    </button>
  );
}

function GalleryCard({ workbench }: { workbench: WorkbenchPackage }) {
  const { dispatch } = useStore();
  const enabled = useWorkbenchEnabled(workbench.id);
  return (
    <article
      data-workbench-card={workbench.id}
      className="flex flex-col gap-3 rounded-xl border border-hairline/40 bg-card p-4 transition-colors hover:bg-raised/40"
    >
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent/12 text-accent">
          <WorkbenchGlyph name={workbench.icon} size={22} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[16px] font-semibold text-ink">{workbench.name}</h2>
            <span className="rounded-full bg-accent/12 px-2 py-0.5 text-[11px] font-medium text-accent">{t("workbench.gallery.builtIn")}</span>
          </div>
          <p className="mt-0.5 text-[12px] text-ink-tertiary">{t("workbench.gallery.version", { version: workbench.version })}</p>
        </div>
      </div>
      <p className="flex-1 text-[13px] leading-relaxed text-ink-secondary">{workbench.tagline}</p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <EnabledSwitch workbench={workbench} />
          <span className={cn("text-[12px] font-medium", enabled ? "text-success" : "text-ink-tertiary")}>
            {enabled ? t("workbench.gallery.enabled") : t("workbench.gallery.disabled")}
          </span>
        </div>
        <button
          type="button"
          onClick={() => dispatch({ type: "showWorkbench", id: workbench.id })}
          className="rounded-lg bg-accent px-3 py-1.5 text-[13px] font-medium text-white transition-opacity hover:opacity-90"
        >
          {t("workbench.gallery.open")}
        </button>
      </div>
    </article>
  );
}

function WorkbenchGallery() {
  const workbenches = officialWorkbenchRegistry().list();
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-8 animate-pop-in">
        <header>
          <h1 className="text-[20px] font-semibold tracking-[-0.01em] text-ink">{t("workbench.gallery.title")}</h1>
          <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-ink-secondary">{t("workbench.gallery.subtitle")}</p>
        </header>
        {workbenches.length === 0 ? (
          <div className="mt-6 rounded-xl border border-hairline/40 bg-card px-4 py-6 text-center text-[13px] text-ink-secondary">
            {t("workbench.gallery.empty")}
          </div>
        ) : (
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            {workbenches.map((workbench) => <GalleryCard key={workbench.id} workbench={workbench} />)}
          </div>
        )}
        <p className="mt-5 text-[12px] leading-relaxed text-ink-tertiary">{t("workbench.gallery.officialOnly")}</p>
      </div>
    </div>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className="text-[14px] font-semibold text-ink">{children}</h2>;
}

function WorkbenchHomeView({ workbench }: { workbench: WorkbenchPackage }) {
  const { state, dispatch } = useStore();
  const enabled = useWorkbenchEnabled(workbench.id);
  const [failure, setFailure] = useState<WorkbenchLaunchFailure | "noAssistant" | null>(null);
  const assistant = pickWorkbenchAssistant(state.bots, state.deletingBots, state.selectedId);
  const capabilities = WORKBENCH_HOST_CAPABILITIES.filter((capability) => workbench.capabilities.includes(capability.id));

  const startTask = (taskId: string) => {
    if (!assistant) {
      setFailure("noAssistant");
      return;
    }
    const draftId = workbenchDraftId(assistant.id, assistant.threadId);
    const result = launchWorkbenchTask({
      existingDraft: currentDraftText(draftId),
      workbenchId: workbench.id,
      taskId,
      enabled,
    });
    if (!result.ok) {
      setFailure(result.reason);
      return;
    }
    if (!replaceComposerDraftText(draftId, result.text)) {
      setFailure("draftTooLong");
      return;
    }
    setFailure(null);
    dispatch({ type: "openWorkbenchTask", botId: assistant.id, threadId: assistant.threadId, context: result.session });
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-8 animate-pop-in">
        <button
          type="button"
          onClick={() => dispatch({ type: "showWorkbenches" })}
          className="flex items-center gap-1.5 text-[12px] text-ink-secondary transition-colors hover:text-ink"
        >
          <ArrowLeft size={14} aria-hidden="true" />
          {t("workbench.home.back")}
        </button>

        <header className="mt-4 flex items-start gap-3.5">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-accent/12 text-accent">
            <WorkbenchGlyph name={workbench.icon} size={24} />
          </span>
          <div className="min-w-0">
            <h1 className="text-[20px] font-semibold tracking-[-0.01em] text-ink">{workbench.home.hero.title}</h1>
            <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-ink-secondary">{workbench.home.hero.subtitle}</p>
            <p className="mt-1.5 text-[12px] text-ink-tertiary">
              {workbench.name} · {t("workbench.home.version", { version: workbench.version })}
            </p>
          </div>
        </header>

        {!enabled && (
          <div role="status" className="mt-4 rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-2.5 text-[13px] text-warning">
            {t("workbench.home.disabledNotice")}
          </div>
        )}
        {failure && (
          <div role="alert" className="mt-4 rounded-xl border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-[13px] text-danger">
            {t(workbenchLaunchFailureKey(failure))}
          </div>
        )}
        {!assistant && (
          <div role="status" className="mt-4 rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-2.5 text-[13px] text-warning">
            {t("workbench.launch.noAssistant")}
          </div>
        )}

        <div className="mt-6 flex flex-col gap-6">
          {workbench.home.quickGroups.map((group) => (
            <section key={group.id} data-workbench-group={group.id}>
              <div className="flex items-center gap-2">
                <span className="text-ink-tertiary"><WorkbenchGlyph name={group.icon ?? "layout-grid"} size={15} /></span>
                <SectionTitle>{group.title}</SectionTitle>
              </div>
              {group.description && <p className="mt-1 text-[12px] leading-relaxed text-ink-secondary">{group.description}</p>}
              <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
                {group.tasks.map((task) => {
                  const role = task.roleId ? workbench.home.experts.find((expert) => expert.id === task.roleId) : undefined;
                  const tools = (task.tools ?? workbench.tools).map(workbenchToolShortName);
                  return (
                    <button
                      key={task.id}
                      type="button"
                      data-workbench-task={task.id}
                      disabled={!enabled || !assistant}
                      onClick={() => startTask(task.id)}
                      className="flex flex-col gap-1.5 rounded-xl border border-hairline/40 bg-card px-3.5 py-3 text-left transition-colors hover:border-accent/40 hover:bg-raised/50 disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:border-hairline/40 disabled:hover:bg-card"
                    >
                      <span className="text-[14px] font-medium text-ink">{task.title}</span>
                      <span className="text-[13px] leading-relaxed text-ink-secondary">{task.description}</span>
                      <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px] text-ink-tertiary">
                        {role && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-control px-2 py-0.5 text-ink-secondary">
                            <UsersRound size={11} aria-hidden="true" />{role.name}
                          </span>
                        )}
                        {tools.length === 0 ? (
                          <span className="rounded-md bg-control px-2 py-0.5">{t("workbench.home.chatOnly")}</span>
                        ) : (
                          tools.map((tool) => (
                            <span key={tool} className="rounded-md bg-accent/10 px-2 py-0.5 font-medium text-accent">{tool}</span>
                          ))
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}

          <section data-workbench-capabilities>
            <SectionTitle>{t("workbench.home.capabilities")}</SectionTitle>
            <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
              {capabilities.map((capability) => (
                <div key={capability.id} className="flex items-start justify-between gap-3 rounded-xl border border-hairline/40 bg-card px-3.5 py-2.5">
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-ink">{t(capability.labelKey as LocaleKey)}</div>
                    {capability.tools.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {capability.tools.map((tool) => (
                          <span key={tool} className="rounded-md bg-control px-1.5 py-0.5 font-mono text-[11px] text-ink-secondary">{workbenchToolShortName(tool)}</span>
                        ))}
                      </div>
                    )}
                  </div>
                  <span className={cn(
                    "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium",
                    capability.mode === "chat" ? "bg-success/15 text-success" : "bg-accent/12 text-accent",
                  )}>
                    {t(capability.mode === "chat" ? "workbench.home.mode.chat" : "workbench.home.mode.tool")}
                  </span>
                </div>
              ))}
            </div>
            <p className="mt-2 text-[12px] leading-relaxed text-ink-tertiary">{t("workbench.home.toolHint")}</p>
          </section>

          <section data-workbench-experts>
            <SectionTitle>{t("workbench.home.experts")}</SectionTitle>
            <div className="mt-2.5 grid gap-2.5 sm:grid-cols-3">
              {workbench.home.experts.map((expert) => (
                <div key={expert.id} className="rounded-xl border border-hairline/40 bg-card px-3.5 py-3">
                  <div className="flex items-center gap-2">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-violet-500/12 text-violet-500"><UsersRound size={14} aria-hidden="true" /></span>
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-medium text-ink">{expert.name}</div>
                      <div className="truncate text-[11px] text-ink-tertiary">{expert.title}</div>
                    </div>
                  </div>
                  <p className="mt-2 text-[12px] leading-relaxed text-ink-secondary">{expert.description}</p>
                </div>
              ))}
            </div>
          </section>

          <section data-workbench-projects>
            <SectionTitle>{t("workbench.home.projects.title")}</SectionTitle>
            <div className="mt-2.5 rounded-xl border border-dashed border-hairline/60 bg-card/60 px-4 py-4 text-[12px] leading-relaxed text-ink-secondary">
              {t("workbench.home.projects.empty")}
            </div>
          </section>

          <section data-workbench-boundary className="rounded-xl border border-hairline/40 bg-card px-4 py-3.5">
            <SectionTitle>{t("workbench.home.boundary.title")}</SectionTitle>
            <p className="mt-1.5 text-[12px] leading-relaxed text-ink-secondary">{t("workbench.home.boundary.body")}</p>
          </section>
        </div>
      </div>
    </div>
  );
}

/**
 * The built-in workbench workspace: gallery of installed official workbenches,
 * and each workbench's declarative home with task cards that seed the chat draft.
 */
export function WorkbenchPage() {
  const { state, dispatch } = useStore();
  const registry = officialWorkbenchRegistry();
  const focus = state.workbenchFocus;
  if (focus.view === "gallery") {
    return (
      <main className="flex h-full min-w-0 flex-1 flex-col overflow-hidden bg-app text-ink animate-workspace-in">
        <WorkbenchGallery />
      </main>
    );
  }
  const resolved = registry.resolve(focus.workbenchId);
  return (
    <main className="flex h-full min-w-0 flex-1 flex-col overflow-hidden bg-app text-ink animate-workspace-in">
      {resolved.ok ? (
        <WorkbenchHomeView key={resolved.workbench.id} workbench={resolved.workbench} />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-8 animate-pop-in">
            <div role="alert" className="rounded-xl border border-hairline/40 bg-card px-4 py-5 text-[13px] text-ink-secondary">
              {t("workbench.home.notFound")}
            </div>
            <button
              type="button"
              onClick={() => dispatch({ type: "showWorkbenches" })}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-[13px] font-medium text-white"
            >
              <ArrowLeft size={14} aria-hidden="true" />{t("workbench.home.back")}
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
