// Local community workbench editor. The host drafts API and shared validator are the only truth:
// this component edits a plain v2 manifest, asks the host to validate it with real facts and saves it
// as an origin=local draft. No scripts, no remote code — only declarative fields.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowLeft, ArrowUp, Check, Copy, Download, Loader2, Plus, Save, Trash2 } from "lucide-react";

import {
  WORKBENCH_HOST_CAPABILITIES,
  WORKBENCH_HOST_ICONS,
  WORKBENCH_HOST_PERMISSIONS,
  WORKBENCH_HOST_TOOLS,
  type WorkbenchExpert,
  type WorkbenchPackage,
  type WorkbenchQuickGroup,
  type WorkbenchTask,
} from "../../shared/workbench/index.ts";
import { addWorkspaceMember } from "@/lib/workspace-preferences";
import { cn } from "@/lib/cn";
import { exportWorkbenchJson, newCommunityWorkbench, nextWorkbenchVersion, workbenchIssueField } from "@/lib/workbench-editor";
import { saveWorkbenchDraft, validateWorkbenchDraft, type WorkbenchDraftIssue } from "@/lib/workbench-api";
import { loadWorkbenchCatalog } from "@/lib/workbench-catalog";

const inputClass = "h-9 w-full rounded-lg border border-hairline/60 bg-card px-3 text-[13px] text-ink outline-none placeholder:text-ink-tertiary focus:border-accent disabled:opacity-60";
const areaClass = "w-full rounded-lg border border-hairline/60 bg-card px-3 py-2 text-[13px] leading-relaxed text-ink outline-none placeholder:text-ink-tertiary focus:border-accent";
const buttonClass = "inline-flex h-9 items-center gap-1.5 rounded-lg border border-hairline/60 px-3 text-[13px] font-medium text-ink-secondary hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50";
const primaryClass = "inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-[13px] font-medium text-accent-ink disabled:cursor-not-allowed disabled:opacity-50";
const sectionClass = "rounded-xl border border-hairline/40 bg-card p-4 outline-none focus-visible:ring-2 focus-visible:ring-accent/60";

function cloneManifest(manifest: WorkbenchPackage): WorkbenchPackage {
  return JSON.parse(JSON.stringify(manifest)) as WorkbenchPackage;
}

function textOf(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

function stringList(value: unknown, fallback: string[]): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : fallback;
}

/** Tolerates an older/invalid stored draft: fills missing nested fields so the form can render and fix them. */
export function hydrateWorkbenchDraft(value: unknown, authorName: string): WorkbenchPackage {
  const base = newCommunityWorkbench(authorName || "作者");
  if (!value || typeof value !== "object" || Array.isArray(value)) return base;
  const raw = value as Record<string, unknown>;
  const homeRaw = raw.home && typeof raw.home === "object" && !Array.isArray(raw.home) ? (raw.home as Record<string, unknown>) : {};
  const heroRaw = homeRaw.hero && typeof homeRaw.hero === "object" && !Array.isArray(homeRaw.hero) ? (homeRaw.hero as Record<string, unknown>) : {};
  const authorRaw = raw.author && typeof raw.author === "object" && !Array.isArray(raw.author) ? (raw.author as Record<string, unknown>) : {};
  const groups: WorkbenchQuickGroup[] = Array.isArray(homeRaw.quickGroups)
    ? homeRaw.quickGroups.flatMap((group): WorkbenchQuickGroup[] => {
        if (!group || typeof group !== "object" || Array.isArray(group)) return [];
        const g = group as Record<string, unknown>;
        const tasks: WorkbenchTask[] = Array.isArray(g.tasks)
          ? g.tasks.flatMap((task): WorkbenchTask[] => {
              if (!task || typeof task !== "object" || Array.isArray(task)) return [];
              const taskRaw = task as Record<string, unknown>;
              return [{
                id: textOf(taskRaw.id, "task"), title: textOf(taskRaw.title, ""), description: textOf(taskRaw.description, ""), prompt: textOf(taskRaw.prompt, ""),
                ...(typeof taskRaw.roleId === "string" ? { roleId: taskRaw.roleId } : {}),
                ...(Array.isArray(taskRaw.tools) ? { tools: stringList(taskRaw.tools, []) } : {}),
              }];
            })
          : [];
        return [{
          id: textOf(g.id, "group"), title: textOf(g.title, ""), description: textOf(g.description, ""),
          ...(typeof g.icon === "string" ? { icon: g.icon } : {}), tasks,
        }];
      })
    : base.home.quickGroups;
  const experts: WorkbenchExpert[] = Array.isArray(homeRaw.experts)
    ? homeRaw.experts.flatMap((expert): WorkbenchExpert[] => {
        if (!expert || typeof expert !== "object" || Array.isArray(expert)) return [];
        const e = expert as Record<string, unknown>;
        return [{ id: textOf(e.id, "expert"), name: textOf(e.name, ""), title: textOf(e.title, ""), description: textOf(e.description, ""), instructions: textOf(e.instructions, "") }];
      })
    : base.home.experts;
  const authorNameValue = textOf(authorRaw.name, base.author?.name ?? "");
  const authorUrl = typeof authorRaw.url === "string" && authorRaw.url ? authorRaw.url : undefined;
  const result: WorkbenchPackage = {
    ...base,
    id: textOf(raw.id, base.id), name: textOf(raw.name, base.name), tagline: textOf(raw.tagline, base.tagline),
    icon: textOf(raw.icon, base.icon), version: textOf(raw.version, base.version), host: textOf(raw.host, base.host),
    source: { kind: "community" },
    author: { name: authorNameValue, ...(authorUrl ? { url: authorUrl } : {}) },
    permissions: stringList(raw.permissions, base.permissions), capabilities: stringList(raw.capabilities, base.capabilities), tools: stringList(raw.tools, base.tools),
    home: { hero: { title: textOf(heroRaw.title, base.home.hero.title), subtitle: textOf(heroRaw.subtitle, base.home.hero.subtitle) }, quickGroups: groups, experts },
  };
  if (typeof raw.projectView === "string" && raw.projectView) result.projectView = raw.projectView;
  return result;
}

function issuesOfError(error: unknown): WorkbenchDraftIssue[] {
  const body = error && typeof error === "object" && "body" in error ? (error as { body?: unknown }).body : undefined;
  if (!body || typeof body !== "object") return [];
  const raw = (body as { issues?: unknown }).issues;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const issue = entry as Record<string, unknown>;
    return typeof issue.path === "string" && typeof issue.code === "string" && typeof issue.message === "string"
      ? [{ path: issue.path, code: issue.code, message: issue.message }] : [];
  });
}

function codeOfError(error: unknown): string {
  const body = error && typeof error === "object" && "body" in error ? (error as { body?: unknown }).body : undefined;
  return body && typeof body === "object" && typeof (body as { code?: unknown }).code === "string" ? (body as { code: string }).code : "";
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function moveEntry<T>(list: T[], index: number, delta: number): void {
  const target = index + delta;
  if (target < 0 || target >= list.length) return;
  const [entry] = list.splice(index, 1);
  if (entry !== undefined) list.splice(target, 0, entry);
}

function uniqueId(existing: readonly { id: string }[], prefix: string): string {
  const used = new Set(existing.map((entry) => entry.id));
  let index = existing.length + 1;
  while (used.has(`${prefix}-${index}`)) index += 1;
  return `${prefix}-${index}`;
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }): ReactNode {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[12px] font-medium text-ink-secondary">{label}{hint ? <span className="ml-1.5 font-normal text-ink-tertiary">{hint}</span> : null}</span>
      {children}
    </label>
  );
}

const ICON_LABEL: Record<string, string> = {
  clapperboard: "场记板", "file-text": "文档", mic: "麦克风", image: "图片", video: "视频",
  sparkles: "星光", "users-round": "团队", "layout-grid": "网格",
};

export interface WorkbenchEditorProps {
  /** Existing draft manifest; absent means a brand-new local community workbench. */
  initial?: unknown;
  /** Editing an existing draft keeps its id fixed so save updates that draft. */
  lockId?: boolean;
  authorName?: string;
  onClose: () => void;
  /** Called after a successful save so list views can refresh. */
  onSaved?: () => void;
  /** "立即使用": the manifest is already saved and present in the host catalog. */
  onUse?: (manifest: WorkbenchPackage) => void;
  /** "提交审核": only offered when the saved manifest passes host validation. */
  onSubmit?: (manifest: WorkbenchPackage) => void;
}

export function WorkbenchEditor({ initial, lockId = false, authorName = "", onClose, onSaved, onUse, onSubmit }: WorkbenchEditorProps): ReactNode {
  const [manifest, setManifest] = useState<WorkbenchPackage>(() => initial === undefined ? hydrateWorkbenchDraft(undefined, authorName) : hydrateWorkbenchDraft(initial, authorName));
  const [revision, setRevision] = useState<number | null>(null);
  const [dirty, setDirty] = useState(initial === undefined);
  const [busy, setBusy] = useState<"save" | "use" | "submit" | null>(null);
  const [issues, setIssues] = useState<WorkbenchDraftIssue[]>([]);
  const [validated, setValidated] = useState(false);
  const [validating, setValidating] = useState(true);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const validationSeq = useRef(0);

  useEffect(() => {
    const seq = ++validationSeq.current;
    setValidating(true);
    const timer = setTimeout(() => {
      void validateWorkbenchDraft(manifest).then((result) => {
        if (validationSeq.current !== seq) return;
        setIssues(result.issues);
        setValidated(result.ok);
        setValidating(false);
      }).catch(() => {
        if (validationSeq.current !== seq) return;
        setValidated(false);
        setValidating(false);
        setNotice({ tone: "error", text: "暂时无法连接宿主校验，保存前请重试。" });
      });
    }, 200);
    return () => clearTimeout(timer);
  }, [manifest]);

  const edit = (mutate: (draft: WorkbenchPackage) => void) => {
    setManifest((previous) => {
      const next = cloneManifest(previous);
      mutate(next);
      return next;
    });
    setDirty(true);
    setNotice(null);
  };

  const focusField = (path: string) => {
    const field = workbenchIssueField(path);
    const element = document.getElementById(`workbench-editor-section-${field}`);
    if (!element) return;
    element.scrollIntoView?.({ block: "start", behavior: "smooth" });
    element.focus({ preventScroll: true });
    setActiveIssue(path);
  };
  const [activeIssue, setActiveIssue] = useState<string | null>(null);

  const applyFailure = (error: unknown, fallback: string): void => {
    const reported = issuesOfError(error);
    const code = codeOfError(error);
    if (reported.length) { setIssues(reported); setValidated(false); }
    const text = code === "version_in_use"
      ? "这个版本已被任务使用并锁定：请点「升补丁版本」后再保存。"
      : code === "id_reserved" ? "这个 ID 被官方或已安装的市场工作台占用，请换一个 ID。"
        : errorText(error) || fallback;
    setNotice({ tone: "error", text });
  };

  const save = async (): Promise<boolean> => {
    setBusy("save");
    setNotice(null);
    try {
      const result = await saveWorkbenchDraft(manifest);
      setRevision(result.revision);
      setDirty(false);
      setIssues([]);
      setValidated(true);
      await loadWorkbenchCatalog(true).catch(() => undefined);
      setNotice({ tone: "ok", text: `草稿已保存（修订 ${result.revision}），已加入本机工作台目录。` });
      onSaved?.();
      return true;
    } catch (error) {
      applyFailure(error, "保存失败，请稍后再试。");
      return false;
    } finally {
      setBusy(null);
    }
  };

  const applyNow = async () => {
    if (busy) return;
    const saved = await save();
    if (!saved) return;
    addWorkspaceMember(manifest.id);
    setBusy("use");
    try {
      await loadWorkbenchCatalog(true);
      onUse?.(manifest);
    } catch (error) {
      setNotice({ tone: "error", text: errorText(error) });
    } finally {
      setBusy(null);
    }
  };

  const submit = async () => {
    if (busy || !onSubmit) return;
    if (dirty || revision === null) {
      const saved = await save();
      if (!saved) return;
    }
    setBusy("submit");
    try {
      const checked = await validateWorkbenchDraft(manifest);
      setIssues(checked.issues);
      setValidated(checked.ok);
      if (!checked.ok) {
        setNotice({ tone: "error", text: `还有 ${checked.issues.length} 个问题，修正并保存后再提交审核。` });
        return;
      }
      onSubmit(manifest);
    } catch (error) {
      setNotice({ tone: "error", text: errorText(error) });
    } finally {
      setBusy(null);
    }
  };

  const bumpVersion = () => {
    const next = nextWorkbenchVersion(manifest.version);
    if (!next) { setNotice({ tone: "error", text: "当前版本号不是 x.y.z，无法自动升版，请手动填写。" }); return; }
    edit((draft) => { draft.version = next; });
    setNotice({ tone: "ok", text: `已把版本升到 ${next}，保存后写入为新版本。` });
  };

  const copyJson = async () => {
    try {
      await navigator.clipboard.writeText(exportWorkbenchJson(manifest));
      setNotice({ tone: "ok", text: "已复制工作台 JSON 到剪贴板（纯数据，不含密钥）。" });
    } catch {
      setNotice({ tone: "error", text: "无法访问剪贴板，请改用下载 JSON。" });
    }
  };

  const downloadJson = () => {
    const blob = new Blob([exportWorkbenchJson(manifest)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url; anchor.download = `${manifest.id}-${manifest.version}.json`; anchor.click();
    URL.revokeObjectURL(url);
    setNotice({ tone: "ok", text: "已导出工作台 JSON。" });
  };

  const toggleList = (key: "permissions" | "capabilities" | "tools", value: string) => {
    edit((draft) => {
      const current = draft[key];
      const index = current.indexOf(value);
      if (index >= 0) current.splice(index, 1); else current.push(value);
    });
  };

  const toggleCapability = (id: string) => {
    edit((draft) => {
      const capability = WORKBENCH_HOST_CAPABILITIES.find((entry) => entry.id === id);
      const index = draft.capabilities.indexOf(id);
      if (index >= 0) {
        draft.capabilities.splice(index, 1);
        for (const tool of capability?.tools ?? []) {
          const stillNeeded = WORKBENCH_HOST_CAPABILITIES.some((entry) => draft.capabilities.includes(entry.id) && entry.tools.includes(tool));
          if (!stillNeeded) draft.tools = draft.tools.filter((entry) => entry !== tool);
        }
      } else {
        draft.capabilities.push(id);
        for (const tool of capability?.tools ?? []) if (!draft.tools.includes(tool)) draft.tools.push(tool);
      }
    });
  };

  const addGroup = () => edit((draft) => {
    draft.home.quickGroups.push({ id: uniqueId(draft.home.quickGroups, "group"), title: "新分组", description: "", tasks: [] });
  });
  const addTask = (groupIndex: number) => edit((draft) => {
    const group = draft.home.quickGroups[groupIndex]; if (!group) return;
    group.tasks.push({ id: uniqueId(group.tasks, "task"), title: "新任务卡", description: "", prompt: "", tools: [] });
  });
  const addExpert = () => edit((draft) => {
    draft.home.experts.push({ id: uniqueId(draft.home.experts, "expert"), name: "新专家", title: "角色头衔", description: "", instructions: "" });
  });

  const showIssues = validated && issues.length === 0;
  const validationLabel = validating ? "校验中…" : showIssues ? "校验通过 · 0 个问题" : issues.length ? `${issues.length} 个问题` : "尚未校验";
  const canSubmit = Boolean(onSubmit) && !busy && (revision !== null || !dirty) && validated && issues.length === 0;

  return createPortal(
    <div className="fixed inset-0 z-[65] flex items-center justify-center bg-black/60 p-2 sm:p-4" data-workbench-editor>
      <div role="dialog" aria-modal="true" aria-labelledby="workbench-editor-title" className="flex h-[min(900px,calc(100dvh-1rem))] w-full max-w-[1240px] flex-col overflow-hidden rounded-2xl border border-hairline/50 bg-panel shadow-2xl">
        <header className="flex flex-wrap items-center gap-2 border-b border-hairline/40 px-4 py-3 sm:px-5">
          <button type="button" onClick={onClose} disabled={busy !== null} className={buttonClass} data-workbench-editor-back>
            <ArrowLeft size={15} aria-hidden="true" />返回</button>
          <div className="min-w-0 flex-1">
            <h2 id="workbench-editor-title" className="truncate text-[15px] font-semibold text-ink">{manifest.name || manifest.id} <span className="font-normal text-ink-tertiary">· 社区工作台</span></h2>
            <p className="mt-0.5 text-[12px] text-ink-tertiary" data-workbench-editor-save-state={dirty ? "dirty" : revision !== null ? "saved" : "new"}>
              {dirty ? "有未保存的改动" : revision !== null ? `草稿已保存 · 修订 ${revision}` : "新草稿 · 尚未保存"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => void applyNow()} disabled={busy !== null} className={primaryClass} data-workbench-editor-use>
              {busy === "use" ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}立即使用</button>
            <button type="button" onClick={() => void copyJson()} disabled={busy !== null} className={buttonClass} data-workbench-editor-copy>
              <Copy size={14} aria-hidden="true" />复制 JSON</button>
            <button type="button" onClick={downloadJson} disabled={busy !== null} className={buttonClass} data-workbench-editor-export>
              <Download size={14} aria-hidden="true" />导出 JSON</button>
            {onSubmit && (
              <button type="button" onClick={() => void submit()} disabled={busy !== null || !canSubmit} className={primaryClass} data-workbench-editor-submit title={canSubmit ? "" : "先保存并通过宿主校验"}>
                {busy === "submit" ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : null}提交审核</button>
            )}
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto lg:overflow-hidden">
          <div className="grid h-full min-h-0 gap-0 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
            <div className="min-h-0 space-y-4 overflow-y-auto px-4 py-4 sm:px-5" data-workbench-editor-form>
              {notice && (
                <div role={notice.tone === "error" ? "alert" : "status"} data-workbench-editor-notice={notice.tone} className={cn("rounded-lg px-3 py-2 text-[12px] leading-relaxed", notice.tone === "error" ? "bg-danger/10 text-danger" : "bg-success/12 text-success")}>{notice.text}</div>
              )}

              <section id="workbench-editor-section-basic" data-workbench-editor-section="basic" tabIndex={-1} className={sectionClass}>
                <h3 className="text-[13px] font-semibold text-ink">① 基本信息</h3>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <Field label="工作台名称"><input value={manifest.name} onChange={(event) => edit((draft) => { draft.name = event.target.value; })} className={inputClass} data-workbench-field="name" /></Field>
                  <Field label="工作台 ID" hint={lockId ? "本机草稿 ID 保存后不可更改" : "小写字母/数字/短横线"}><input value={manifest.id} disabled={lockId} onChange={(event) => edit((draft) => { draft.id = event.target.value.trim(); })} className={inputClass} data-workbench-field="id" /></Field>
                  <Field label="版本号" hint="x.y.z 严格语义版本"><input value={manifest.version} onChange={(event) => edit((draft) => { draft.version = event.target.value.trim(); })} className={inputClass} data-workbench-field="version" /></Field>
                  <Field label="兼容宿主范围" hint="包含首个支持社区包的宿主版本"><input value={manifest.host} onChange={(event) => edit((draft) => { draft.host = event.target.value; })} className={inputClass} data-workbench-field="host" /></Field>
                  <Field label="图标"><select value={manifest.icon} onChange={(event) => edit((draft) => { draft.icon = event.target.value; })} className={inputClass} data-workbench-field="icon">
                    {WORKBENCH_HOST_ICONS.map((icon) => <option key={icon} value={icon}>{ICON_LABEL[icon] ?? icon}（{icon}）</option>)}
                  </select></Field>
                  <Field label="作者名" hint="≤ 40 字，将显示在商城"><input value={manifest.author?.name ?? ""} maxLength={40} onChange={(event) => edit((draft) => { draft.author = { name: event.target.value, ...(draft.author?.url ? { url: draft.author.url } : {}) }; })} className={inputClass} data-workbench-field="author.name" /></Field>
                  <Field label="作者主页" hint="可选，仅 https 外链"><input value={manifest.author?.url ?? ""} placeholder="https://…" onChange={(event) => edit((draft) => { const url = event.target.value; draft.author = { name: draft.author?.name ?? "", ...(url ? { url } : {}) }; })} className={inputClass} data-workbench-field="author.url" /></Field>
                </div>
                <div className="mt-3"><Field label="一句话标语"><input value={manifest.tagline} onChange={(event) => edit((draft) => { draft.tagline = event.target.value; })} className={inputClass} data-workbench-field="tagline" /></Field></div>
              </section>

              <section id="workbench-editor-section-hero" data-workbench-editor-section="hero" tabIndex={-1} className={sectionClass}>
                <h3 className="text-[13px] font-semibold text-ink">② 首页 Hero 标题</h3>
                <div className="mt-3 grid gap-3">
                  <Field label="Hero 标题"><input value={manifest.home.hero.title} onChange={(event) => edit((draft) => { draft.home.hero.title = event.target.value; })} className={inputClass} data-workbench-field="home.hero.title" /></Field>
                  <Field label="Hero 副标题"><input value={manifest.home.hero.subtitle} onChange={(event) => edit((draft) => { draft.home.hero.subtitle = event.target.value; })} className={inputClass} data-workbench-field="home.hero.subtitle" /></Field>
                </div>
              </section>

              <section id="workbench-editor-section-groups" data-workbench-editor-section="groups" tabIndex={-1} className={sectionClass}>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[13px] font-semibold text-ink">③ 快捷分组与任务卡</h3>
                  <button type="button" onClick={addGroup} className={buttonClass} data-workbench-add-group><Plus size={14} aria-hidden="true" />添加分组</button>
                </div>
                <div className="mt-3 space-y-4">
                  {manifest.home.quickGroups.length === 0 && <p className="rounded-lg border border-dashed border-hairline/60 px-3 py-3 text-[12px] text-ink-tertiary">还没有分组：至少添加一个快捷分组和一张任务卡。</p>}
                  {manifest.home.quickGroups.map((group, groupIndex) => (
                    <div key={groupIndex} data-workbench-group={groupIndex} className="rounded-lg border border-hairline/50 bg-raised/30 p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[12px] font-medium text-ink-secondary">分组 {groupIndex + 1}</span>
                        <div className="ml-auto flex items-center gap-1">
                          <button type="button" aria-label="分组上移" disabled={groupIndex === 0} onClick={() => edit((draft) => moveEntry(draft.home.quickGroups, groupIndex, -1))} className="rounded-md p-1.5 text-ink-secondary hover:bg-raised disabled:opacity-30"><ArrowUp size={14} aria-hidden="true" /></button>
                          <button type="button" aria-label="分组下移" disabled={groupIndex === manifest.home.quickGroups.length - 1} onClick={() => edit((draft) => moveEntry(draft.home.quickGroups, groupIndex, 1))} className="rounded-md p-1.5 text-ink-secondary hover:bg-raised disabled:opacity-30"><ArrowDown size={14} aria-hidden="true" /></button>
                          <button type="button" aria-label="删除分组" onClick={() => edit((draft) => { draft.home.quickGroups.splice(groupIndex, 1); })} className="rounded-md p-1.5 text-danger hover:bg-danger/10"><Trash2 size={14} aria-hidden="true" /></button>
                        </div>
                      </div>
                      <div className="mt-2 grid gap-2 sm:grid-cols-2">
                        <Field label="分组标题"><input value={group.title} onChange={(event) => edit((draft) => { const target = draft.home.quickGroups[groupIndex]; if (target) target.title = event.target.value; })} className={inputClass} data-workbench-field={`home.quickGroups[${groupIndex}].title`} /></Field>
                        <Field label="分组 ID"><input value={group.id} onChange={(event) => edit((draft) => { const target = draft.home.quickGroups[groupIndex]; if (target) target.id = event.target.value.trim(); })} className={inputClass} data-workbench-field={`home.quickGroups[${groupIndex}].id`} /></Field>
                      </div>
                      <div className="mt-3 space-y-3">
                        {group.tasks.map((task, taskIndex) => (
                          <div key={taskIndex} data-workbench-task={taskIndex} className="rounded-lg border border-hairline/40 bg-card p-3">
                            <div className="flex items-center gap-2">
                              <span className="text-[12px] font-medium text-ink-secondary">任务卡 {taskIndex + 1}</span>
                              <div className="ml-auto flex items-center gap-1">
                                <button type="button" aria-label="任务卡上移" disabled={taskIndex === 0} onClick={() => edit((draft) => { const target = draft.home.quickGroups[groupIndex]; if (target) moveEntry(target.tasks, taskIndex, -1); })} className="rounded-md p-1.5 text-ink-secondary hover:bg-raised disabled:opacity-30"><ArrowUp size={14} aria-hidden="true" /></button>
                                <button type="button" aria-label="任务卡下移" disabled={taskIndex === group.tasks.length - 1} onClick={() => edit((draft) => { const target = draft.home.quickGroups[groupIndex]; if (target) moveEntry(target.tasks, taskIndex, 1); })} className="rounded-md p-1.5 text-ink-secondary hover:bg-raised disabled:opacity-30"><ArrowDown size={14} aria-hidden="true" /></button>
                                <button type="button" aria-label="删除任务卡" onClick={() => edit((draft) => { const target = draft.home.quickGroups[groupIndex]; if (target) target.tasks.splice(taskIndex, 1); })} className="rounded-md p-1.5 text-danger hover:bg-danger/10"><Trash2 size={14} aria-hidden="true" /></button>
                              </div>
                            </div>
                            <div className="mt-2 grid gap-2 sm:grid-cols-2">
                              <Field label="任务标题"><input value={task.title} onChange={(event) => edit((draft) => { const target = draft.home.quickGroups[groupIndex]?.tasks[taskIndex]; if (target) target.title = event.target.value; })} className={inputClass} data-workbench-field={`home.quickGroups[${groupIndex}].tasks[${taskIndex}].title`} /></Field>
                              <Field label="任务 ID"><input value={task.id} onChange={(event) => edit((draft) => { const target = draft.home.quickGroups[groupIndex]?.tasks[taskIndex]; if (target) target.id = event.target.value.trim(); })} className={inputClass} data-workbench-field={`home.quickGroups[${groupIndex}].tasks[${taskIndex}].id`} /></Field>
                            </div>
                            <div className="mt-2"><Field label="任务描述"><input value={task.description} onChange={(event) => edit((draft) => { const target = draft.home.quickGroups[groupIndex]?.tasks[taskIndex]; if (target) target.description = event.target.value; })} className={inputClass} data-workbench-field={`home.quickGroups[${groupIndex}].tasks[${taskIndex}].description`} /></Field></div>
                            <div className="mt-2"><Field label="任务提示词" hint="会预填进对话框，用户可修改"><textarea rows={3} value={task.prompt} onChange={(event) => edit((draft) => { const target = draft.home.quickGroups[groupIndex]?.tasks[taskIndex]; if (target) target.prompt = event.target.value; })} className={areaClass} data-workbench-field={`home.quickGroups[${groupIndex}].tasks[${taskIndex}].prompt`} /></Field></div>
                            <div className="mt-2 grid gap-2 sm:grid-cols-2">
                              <Field label="指导专家"><select value={task.roleId ?? ""} onChange={(event) => edit((draft) => { const target = draft.home.quickGroups[groupIndex]?.tasks[taskIndex]; if (target) { if (event.target.value) target.roleId = event.target.value; else delete target.roleId; } })} className={inputClass} data-workbench-field={`home.quickGroups[${groupIndex}].tasks[${taskIndex}].roleId`}>
                                <option value="">不指定角色</option>
                                {manifest.home.experts.map((expert) => <option key={expert.id} value={expert.id}>{expert.name || expert.id}</option>)}
                              </select></Field>
                              <Field label="工具策略"><select value={task.tools === undefined ? "inherit" : task.tools.length === 0 ? "none" : "explicit"} onChange={(event) => edit((draft) => { const target = draft.home.quickGroups[groupIndex]?.tasks[taskIndex]; if (!target) return; if (event.target.value === "inherit") delete target.tools; else target.tools = []; })} className={inputClass} data-workbench-field={`home.quickGroups[${groupIndex}].tasks[${taskIndex}].tools`}>
                                <option value="inherit">继承工作台工具</option>
                                <option value="none">本任务不使用工具</option>
                              </select></Field>
                            </div>
                          </div>
                        ))}
                        <button type="button" onClick={() => addTask(groupIndex)} className={buttonClass} data-workbench-add-task><Plus size={14} aria-hidden="true" />添加任务卡</button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              <section id="workbench-editor-section-experts" data-workbench-editor-section="experts" tabIndex={-1} className={sectionClass}>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[13px] font-semibold text-ink">④ 专家角色</h3>
                  <button type="button" onClick={addExpert} className={buttonClass} data-workbench-add-expert><Plus size={14} aria-hidden="true" />添加专家</button>
                </div>
                <div className="mt-3 space-y-3">
                  {manifest.home.experts.length === 0 && <p className="rounded-lg border border-dashed border-hairline/60 px-3 py-3 text-[12px] text-ink-tertiary">至少添加一个专家角色，任务卡可指定由它指导。</p>}
                  {manifest.home.experts.map((expert, expertIndex) => (
                    <div key={expertIndex} data-workbench-expert={expertIndex} className="rounded-lg border border-hairline/50 bg-raised/30 p-3">
                      <div className="flex items-center gap-2">
                        <span className="text-[12px] font-medium text-ink-secondary">专家 {expertIndex + 1}</span>
                        <div className="ml-auto flex items-center gap-1">
                          <button type="button" aria-label="专家上移" disabled={expertIndex === 0} onClick={() => edit((draft) => moveEntry(draft.home.experts, expertIndex, -1))} className="rounded-md p-1.5 text-ink-secondary hover:bg-raised disabled:opacity-30"><ArrowUp size={14} aria-hidden="true" /></button>
                          <button type="button" aria-label="专家下移" disabled={expertIndex === manifest.home.experts.length - 1} onClick={() => edit((draft) => moveEntry(draft.home.experts, expertIndex, 1))} className="rounded-md p-1.5 text-ink-secondary hover:bg-raised disabled:opacity-30"><ArrowDown size={14} aria-hidden="true" /></button>
                          <button type="button" aria-label="删除专家" onClick={() => edit((draft) => { draft.home.experts.splice(expertIndex, 1); })} className="rounded-md p-1.5 text-danger hover:bg-danger/10"><Trash2 size={14} aria-hidden="true" /></button>
                        </div>
                      </div>
                      <div className="mt-2 grid gap-2 sm:grid-cols-2">
                        <Field label="专家 ID"><input value={expert.id} onChange={(event) => edit((draft) => { const target = draft.home.experts[expertIndex]; if (target) target.id = event.target.value.trim(); })} className={inputClass} data-workbench-field={`home.experts[${expertIndex}].id`} /></Field>
                        <Field label="名称"><input value={expert.name} onChange={(event) => edit((draft) => { const target = draft.home.experts[expertIndex]; if (target) target.name = event.target.value; })} className={inputClass} data-workbench-field={`home.experts[${expertIndex}].name`} /></Field>
                        <Field label="头衔"><input value={expert.title} onChange={(event) => edit((draft) => { const target = draft.home.experts[expertIndex]; if (target) target.title = event.target.value; })} className={inputClass} data-workbench-field={`home.experts[${expertIndex}].title`} /></Field>
                        <Field label="描述"><input value={expert.description} onChange={(event) => edit((draft) => { const target = draft.home.experts[expertIndex]; if (target) target.description = event.target.value; })} className={inputClass} data-workbench-field={`home.experts[${expertIndex}].description`} /></Field>
                      </div>
                      <div className="mt-2"><Field label="角色指令" hint="进入对话上下文，请写清职责与边界"><textarea rows={3} value={expert.instructions} onChange={(event) => edit((draft) => { const target = draft.home.experts[expertIndex]; if (target) target.instructions = event.target.value; })} className={areaClass} data-workbench-field={`home.experts[${expertIndex}].instructions`} /></Field></div>
                    </div>
                  ))}
                </div>
              </section>

              <section id="workbench-editor-section-permissions" data-workbench-editor-section="permissions" tabIndex={-1} className={sectionClass}>
                <h3 className="text-[13px] font-semibold text-ink">⑤ 权限 · 能力 · 工具</h3>
                <p className="mt-1 text-[12px] leading-relaxed text-ink-tertiary">只列出宿主当前声明支持的白名单。默认最小权限；工具是否可用仍由宿主每轮门控决定。</p>
                <div className="mt-3 grid gap-4">
                  <fieldset>
                    <legend className="text-[12px] font-medium text-ink-secondary">权限</legend>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {WORKBENCH_HOST_PERMISSIONS.map((permission) => (
                        <label key={permission} className="inline-flex items-center gap-2 rounded-lg border border-hairline/50 bg-raised/30 px-2.5 py-1.5 text-[12px] text-ink">
                          <input type="checkbox" checked={manifest.permissions.includes(permission)} onChange={() => toggleList("permissions", permission)} data-workbench-permission={permission} />{permission}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <fieldset>
                    <legend className="text-[12px] font-medium text-ink-secondary">能力</legend>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {WORKBENCH_HOST_CAPABILITIES.map((capability) => (
                        <label key={capability.id} className="inline-flex items-center gap-2 rounded-lg border border-hairline/50 bg-raised/30 px-2.5 py-1.5 text-[12px] text-ink">
                          <input type="checkbox" checked={manifest.capabilities.includes(capability.id)} onChange={() => toggleCapability(capability.id)} data-workbench-capability={capability.id} />{capability.id}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <fieldset>
                    <legend className="text-[12px] font-medium text-ink-secondary">工具</legend>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {WORKBENCH_HOST_TOOLS.map((tool) => (
                        <label key={tool.selector} className="inline-flex items-center gap-2 rounded-lg border border-hairline/50 bg-raised/30 px-2.5 py-1.5 text-[12px] text-ink">
                          <input type="checkbox" checked={manifest.tools.includes(tool.selector)} onChange={() => toggleList("tools", tool.selector)} data-workbench-tool={tool.selector} />{tool.selector}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                </div>
              </section>
            </div>

            <aside className="flex min-h-0 flex-col border-t border-hairline/40 bg-raised/20 lg:border-l lg:border-t-0" data-workbench-preview>
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-tertiary">实时预览</p>
                  <div className="mt-2 rounded-xl border border-hairline/40 bg-card p-4">
                    <p className="text-[11px] text-accent">社区工作台 · {manifest.author?.name || "未填写作者"} · v{manifest.version || "—"}</p>
                    <h3 className="mt-1 text-[18px] font-semibold text-ink" data-workbench-preview-name>{manifest.home.hero.title || manifest.name || "（未命名）"}</h3>
                    <p className="mt-1 text-[13px] leading-relaxed text-ink-secondary" data-workbench-preview-subtitle>{manifest.home.hero.subtitle || manifest.tagline}</p>
                  </div>
                </div>
                <div className="space-y-3">
                  {manifest.home.quickGroups.map((group, groupIndex) => (
                    <div key={groupIndex} className="rounded-xl border border-hairline/40 bg-card p-3">
                      <p className="text-[13px] font-semibold text-ink">{group.title || "未命名分组"}</p>
                      <div className="mt-2 grid gap-2">
                        {group.tasks.map((task, taskIndex) => (
                          <div key={taskIndex} className="rounded-lg border border-hairline/40 bg-raised/30 px-3 py-2">
                            <p className="text-[12px] font-medium text-ink">{task.title || "未命名任务卡"}</p>
                            <p className="mt-0.5 line-clamp-2 text-[12px] leading-relaxed text-ink-secondary">{task.description || task.prompt || "（尚无描述）"}</p>
                            {task.roleId && manifest.home.experts.some((expert) => expert.id === task.roleId) && (
                              <p className="mt-1 text-[11px] text-ink-tertiary">专家：{manifest.home.experts.find((expert) => expert.id === task.roleId)?.name}</p>
                            )}
                          </div>
                        ))}
                        {group.tasks.length === 0 && <p className="text-[12px] text-ink-tertiary">这个分组还没有任务卡</p>}
                      </div>
                    </div>
                  ))}
                </div>
                <div>
                  <p className="text-[12px] font-medium text-ink-secondary">专家角色</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {manifest.home.experts.map((expert, index) => (
                      <span key={index} className="rounded-full border border-hairline/50 bg-card px-2.5 py-1 text-[12px] text-ink">{expert.name || expert.id || "未命名专家"}{expert.title ? ` · ${expert.title}` : ""}</span>
                    ))}
                    {manifest.home.experts.length === 0 && <span className="text-[12px] text-ink-tertiary">还没有专家角色</span>}
                  </div>
                </div>
              </div>
              <div className="border-t border-hairline/40 px-4 py-3 sm:px-5" data-workbench-editor-issues>
                <div className="flex items-center justify-between gap-2">
                  <span className={cn("text-[12px] font-medium", showIssues ? "text-success" : issues.length ? "text-danger" : "text-ink-tertiary")} data-workbench-validation-state={validating ? "validating" : showIssues ? "valid" : issues.length ? "invalid" : "unknown"}>{validationLabel}</span>
                  <button type="button" onClick={bumpVersion} disabled={busy !== null} className={buttonClass} data-workbench-editor-bump title="把补丁位 +1，用于已绑定版本的内容变更">升补丁版本</button>
                </div>
                {(issues.length > 0 || activeIssue) && (
                  <ul className="mt-2 max-h-36 space-y-1 overflow-y-auto" aria-live="polite">
                    {issues.map((issue, index) => (
                      <li key={`${issue.path}-${issue.code}-${index}`}>
                        <button type="button" onClick={() => focusField(issue.path)} data-workbench-issue={issue.path} className={cn("w-full rounded-md px-2 py-1 text-left text-[12px] leading-snug hover:bg-raised", activeIssue === issue.path ? "bg-raised text-ink" : "text-danger")}>
                          <span className="font-mono">{issue.path || "(manifest)"}</span> · {issue.code} — {issue.message}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </aside>
          </div>
        </div>

        <footer className="flex flex-wrap items-center gap-2 border-t border-hairline/40 px-4 py-3 sm:px-5">
          <span className="mr-auto text-[12px] text-ink-tertiary">保存后仅本机可用；提交审核通过后才会进入商城并显示「社区 · 作者」标识。</span>
          <button type="button" onClick={() => void save()} disabled={busy !== null} className={buttonClass} data-workbench-editor-save>
            {busy === "save" ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Save size={14} aria-hidden="true" />}保存草稿</button>
          <button type="button" onClick={() => void applyNow()} disabled={busy !== null} className={primaryClass} data-workbench-editor-use-footer>
            <Check size={14} aria-hidden="true" />保存并立即使用</button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
