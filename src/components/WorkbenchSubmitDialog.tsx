// Submit a saved, host-validated community workbench to the market review queue, and show the
// author's own submissions with their review status. The market admin stays the only reviewer;
// the desktop bridge keeps the Cloud token in Electron main and never exposes it here.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, Loader2, X } from "lucide-react";

import { cn } from "@/lib/cn";
import type { WorkbenchPackage } from "../../shared/workbench/index.ts";
import { buildWorkbenchSubmission, workbenchSubmissionState, type WorkbenchSubmissionListing } from "@/lib/workbench-submission";
import { validateWorkbenchDraft, type WorkbenchDraftIssue } from "@/lib/workbench-api";

const inputClass = "h-9 w-full rounded-lg border border-hairline/60 bg-card px-3 text-[13px] text-ink outline-none placeholder:text-ink-tertiary focus:border-accent disabled:opacity-60";
const areaClass = "w-full rounded-lg border border-hairline/60 bg-card px-3 py-2 text-[13px] leading-relaxed text-ink outline-none placeholder:text-ink-tertiary focus:border-accent";
const buttonClass = "inline-flex h-9 items-center gap-1.5 rounded-lg border border-hairline/60 px-3 text-[13px] font-medium text-ink-secondary hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50";
const primaryClass = "inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-[13px] font-medium text-accent-ink disabled:cursor-not-allowed disabled:opacity-50";

const FIELD_LABEL: Record<string, string> = { title: "标题", summary: "摘要", category: "分类", detail: "详细说明", tags: "标签" };

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }): ReactNode {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[12px] font-medium text-ink-secondary">{label}{hint ? <span className="ml-1.5 font-normal text-ink-tertiary">{hint}</span> : null}</span>
      {children}
    </label>
  );
}

function stateLabel(state: ReturnType<typeof workbenchSubmissionState>): string {
  switch (state.label) {
    case "draft": return "草稿";
    case "pending": return "待审核";
    case "approved": return state.version ? `已通过 · 已上架 v${state.version}` : "已通过 · 已上架";
    case "rejected": return "已驳回";
    default: return "状态未知";
  }
}

function itemField(item: Record<string, unknown>, key: string): unknown {
  if (item[key] !== undefined) return item[key];
  const nested = item.item && typeof item.item === "object" ? (item.item as Record<string, unknown>) : null;
  return nested ? nested[key] : undefined;
}

export interface WorkbenchSubmitDialogProps {
  /** The saved, host-validated manifest to submit; null opens 「我的投稿」 directly. */
  manifest: WorkbenchPackage | null;
  onClose: () => void;
  /** 「编辑重投」 on a rejected submission: reopen the editor with that manifest. */
  onEditManifest?: (manifest: WorkbenchPackage) => void;
}

export function WorkbenchSubmitDialog({ manifest, onClose, onEditManifest }: WorkbenchSubmitDialogProps): ReactNode {
  const [tab, setTab] = useState<"submit" | "mine">(manifest ? "submit" : "mine");
  const [step, setStep] = useState<1 | 2>(1);
  const [checkState, setCheckState] = useState<"checking" | "ok" | "invalid" | "error">("checking");
  const [issues, setIssues] = useState<WorkbenchDraftIssue[]>([]);
  const [listing, setListing] = useState<WorkbenchSubmissionListing>({ title: manifest?.name ?? "", summary: manifest?.tagline ?? "", category: "", tags: [], detail: "" });
  const [tagText, setTagText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const [minePhase, setMinePhase] = useState<"idle" | "loading" | "ready" | "signed-out" | "unconfigured" | "failed">("idle");
  const [mineMessage, setMineMessage] = useState<string | null>(null);
  const [mine, setMine] = useState<Array<Record<string, unknown>>>([]);

  useEffect(() => {
    if (!manifest || tab !== "submit") return;
    let alive = true;
    setCheckState("checking"); setIssues([]);
    void validateWorkbenchDraft(manifest).then((result) => {
      if (!alive) return;
      setIssues(result.issues); setCheckState(result.ok ? "ok" : "invalid");
    }).catch(() => { if (alive) setCheckState("error"); });
    return () => { alive = false; };
  }, [manifest, tab]);

  const loadMine = useCallback(async () => {
    setMinePhase("loading"); setMineMessage(null);
    const bridge = window.ogb?.cloudAccount;
    if (!bridge?.workbenchSubmissions) { setMinePhase("failed"); setMineMessage("当前客户端版本不支持工作台投稿记录查询，请更新 MengBot。"); return; }
    try {
      const result = await bridge.workbenchSubmissions();
      if (result.outcome === "ok") {
        setMine(result.submissions.filter((entry) => { const kind = itemField(entry, "kind"); return !kind || kind === "workbench"; }));
        setMinePhase("ready");
      } else if (result.outcome === "signed-out") setMinePhase("signed-out");
      else if (result.outcome === "unconfigured") { setMinePhase("unconfigured"); setMineMessage(result.message ?? "商城后台尚未配置工作台投稿通道。"); }
      else setMinePhase("failed");
    } catch { setMinePhase("failed"); }
  }, []);

  useEffect(() => { if (tab === "mine") void loadMine(); }, [tab, loadMine]);

  const send = async () => {
    if (!manifest || busy) return;
    setError(null);
    const built = buildWorkbenchSubmission(manifest, { ...listing, tags: tagText.split(/[,，]/u).map((tag) => tag.trim()).filter(Boolean) });
    if (!built.ok) { setError(`请完善商城资料：${built.fields.map((field) => FIELD_LABEL[field] ?? field).join("、")}。`); return; }
    const bridge = window.ogb?.cloudAccount;
    if (!bridge?.submitWorkbenchItem) { setError("当前客户端版本不支持工作台投稿，请更新 MengBot。"); return; }
    setBusy(true);
    try {
      const result = await bridge.submitWorkbenchItem(built.item as unknown as Record<string, unknown>);
      if (result.outcome === "submitted") {
        setDone(result.id); setTab("mine");
        return;
      }
      if (result.outcome === "signed-out") setError("登录已失效，请先在客户端重新登录。");
      else if (result.outcome === "duplicate") setError(result.message ?? "这个版本已经在审核中，请修改内容并提升版本号后再提交。");
      else if (result.outcome === "unconfigured") setError(result.message ?? "商城后台尚未配置工作台投稿通道，无法提交。");
      else setError(result.message ?? "投稿失败，请稍后再试。");
    } catch { setError("投稿失败，请稍后再试。"); }
    finally { setBusy(false); }
  };

  const editManifestOf = (entry: Record<string, unknown>): WorkbenchPackage | null => {
    const value = itemField(entry, "manifest");
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const candidate = value as Partial<WorkbenchPackage>;
    return typeof candidate.id === "string" && typeof candidate.version === "string" ? (candidate as WorkbenchPackage) : null;
  };

  return createPortal(
    <div className="fixed inset-0 z-[72] flex items-center justify-center bg-black/60 p-4" data-workbench-submit-dialog onMouseDown={(event) => event.target === event.currentTarget && !busy && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="workbench-submit-title" className="flex max-h-[min(820px,calc(100dvh-2rem))] w-full max-w-[680px] flex-col overflow-hidden rounded-2xl border border-hairline/50 bg-panel shadow-2xl">
        <header className="flex items-start justify-between gap-4 border-b border-hairline/40 px-6 py-4">
          <div>
            <h2 id="workbench-submit-title" className="text-[17px] font-semibold text-ink">投稿工作台</h2>
            <p className="mt-1 text-[12px] text-ink-secondary">投稿只进入待审核队列；market 后台审核通过后才会代签上架，并显示「社区 · 作者」。</p>
          </div>
          <button type="button" aria-label="关闭" disabled={busy} onClick={onClose} className="rounded-lg p-1.5 text-ink-secondary hover:bg-raised hover:text-ink disabled:opacity-40"><X size={18} /></button>
        </header>
        <div className="flex items-center gap-1 border-b border-hairline/40 px-4 py-2" role="tablist">
          <button type="button" role="tab" aria-selected={tab === "submit"} disabled={!manifest || busy} onClick={() => { setTab("submit"); setStep(1); }} data-workbench-submit-tab className={cn("rounded-lg px-3 py-1.5 text-[12px] font-medium disabled:opacity-40", tab === "submit" ? "bg-raised text-ink" : "text-ink-secondary")}>提交审核</button>
          <button type="button" role="tab" aria-selected={tab === "mine"} disabled={busy} onClick={() => { setDone(null); setTab("mine"); }} data-workbench-mine-tab className={cn("rounded-lg px-3 py-1.5 text-[12px] font-medium", tab === "mine" ? "bg-raised text-ink" : "text-ink-secondary")}>我的投稿</button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-6 py-4">
          {done && <p role="status" className="flex items-center gap-1.5 rounded-lg bg-success/10 px-3 py-2 text-[13px] text-success"><Check size={14} aria-hidden="true" />已提交投稿{done ? `（编号 ${done}）` : ""}，等待 market 后台审核。</p>}
          {tab === "submit" && manifest && (
            <>
              {step === 1 && (
                <div data-workbench-submit-step="1" className="space-y-3">
                  <p className="text-[13px] font-medium text-ink">步骤 1/2 · 校验清单</p>
                  <ul className="space-y-2 rounded-xl border border-hairline/50 bg-card px-4 py-3 text-[13px] text-ink">
                    <li className="flex items-center gap-2"><span className="w-28 shrink-0 text-[12px] text-ink-secondary">manifest 校验</span>{checkState === "checking" ? <span className="flex items-center gap-1.5 text-ink-secondary"><Loader2 size={13} className="animate-spin" aria-hidden="true" />正在由宿主校验…</span> : checkState === "ok" ? <span className="flex items-center gap-1 text-success"><Check size={14} aria-hidden="true" />通过</span> : checkState === "invalid" ? <span className="text-danger">未通过 · {issues.length} 个问题</span> : <span className="text-danger">无法连接宿主校验</span>}</li>
                    <li className="flex items-center gap-2"><span className="w-28 shrink-0 text-[12px] text-ink-secondary">版本</span><span className="font-mono">v{manifest.version}</span></li>
                    <li className="flex items-center gap-2"><span className="w-28 shrink-0 text-[12px] text-ink-secondary">兼容范围</span><span className="font-mono">{manifest.host}</span></li>
                    <li className="flex items-center gap-2"><span className="w-28 shrink-0 text-[12px] text-ink-secondary">作者</span><span>{manifest.author?.name || "未填写"}</span></li>
                  </ul>
                  {issues.length > 0 && (
                    <ul className="space-y-1 rounded-lg bg-danger/10 px-3 py-2 text-[12px] leading-snug text-danger">
                      {issues.map((issue, index) => <li key={`${issue.path}-${index}`}><span className="font-mono">{issue.path || "(manifest)"}</span> · {issue.message}</li>)}
                    </ul>
                  )}
                  <p className="text-[12px] leading-relaxed text-ink-tertiary">版本必须严格高于该工作台已上架的最高版本；提交前请确认清单内容与作者信息真实。</p>
                </div>
              )}
              {step === 2 && (
                <div data-workbench-submit-step="2" className="space-y-3">
                  <p className="text-[13px] font-medium text-ink">步骤 2/2 · 商城资料</p>
                  <Field label="标题" hint="默认取工作台名称，≤80 字"><input value={listing.title} maxLength={80} onChange={(event) => setListing((current) => ({ ...current, title: event.target.value }))} className={inputClass} data-workbench-listing="title" /></Field>
                  <Field label="摘要" hint="默认取标语，≤300 字"><textarea rows={2} value={listing.summary} maxLength={300} onChange={(event) => setListing((current) => ({ ...current, summary: event.target.value }))} className={areaClass} data-workbench-listing="summary" /></Field>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="分类" hint="必填"><input value={listing.category} maxLength={40} placeholder="内容创作 / 运营 / 开发工具" onChange={(event) => setListing((current) => ({ ...current, category: event.target.value }))} className={inputClass} data-workbench-listing="category" /></Field>
                    <Field label="标签" hint="逗号分隔，≤8 个，每个≤24 字"><input value={tagText} maxLength={200} placeholder="封面, 选题" onChange={(event) => setTagText(event.target.value)} className={inputClass} data-workbench-listing="tags" /></Field>
                  </div>
                  <Field label="详细说明" hint="必填：适用场景、每张任务卡的用法、注意事项"><textarea rows={6} value={listing.detail} maxLength={4000} onChange={(event) => setListing((current) => ({ ...current, detail: event.target.value }))} className={areaClass} data-workbench-listing="detail" /></Field>
                  <p className="rounded-lg bg-raised/60 px-3 py-2 text-[12px] leading-relaxed text-ink-secondary">提交的是未签名的声明式 manifest（纯数据，不含脚本和密钥）；签名私钥只在 market 后台，审核通过后由平台代签。</p>
                </div>
              )}
              {error && <p role="alert" data-workbench-submit-error className="text-[13px] text-danger">{error}</p>}
            </>
          )}
          {tab === "mine" && (
            <div data-workbench-mine className="space-y-3">
              {minePhase === "loading" && <p className="flex items-center gap-2 text-[13px] text-ink-secondary"><Loader2 size={14} className="animate-spin" aria-hidden="true" />正在读取投稿记录…</p>}
              {minePhase === "signed-out" && <p className="text-[13px] text-danger">登录已失效，请先在客户端重新登录。</p>}
              {minePhase === "unconfigured" && <p className="text-[13px] text-danger">{mineMessage ?? "商城后台尚未配置工作台投稿通道。"}</p>}
              {minePhase === "failed" && <p className="text-[13px] text-danger">{mineMessage ?? "读取投稿记录失败，请稍后再试。"}</p>}
              {minePhase === "ready" && mine.length === 0 && <p className="text-[13px] text-ink-secondary">还没有工作台投稿。保存并通过校验后，点「提交审核」提交第一份。</p>}
              {minePhase === "ready" && mine.length > 0 && mine.map((entry, index) => {
                const status = workbenchSubmissionState({ status: typeof entry.status === "string" ? entry.status : "", rejectReason: typeof entry.rejectReason === "string" ? entry.rejectReason : undefined, added: entry.added && typeof entry.added === "object" ? entry.added as { version?: string } : null });
                const manifestOf = editManifestOf(entry);
                const title = String(itemField(entry, "title") ?? manifestOf?.name ?? "工作台投稿");
                const summary = String(itemField(entry, "summary") ?? manifestOf?.tagline ?? "");
                const reason = typeof entry.rejectReason === "string" ? entry.rejectReason : "";
                const tone = status.label === "approved" ? "bg-success/10 text-success" : status.label === "rejected" ? "bg-danger/10 text-danger" : status.label === "pending" ? "bg-warning/10 text-warning" : "bg-raised text-ink-secondary";
                return (
                  <article key={String(entry.id ?? index)} data-workbench-my-item data-workbench-my-status={status.label} className="rounded-xl border border-hairline/50 bg-card px-4 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <b className="text-[14px] text-ink">{title}</b>
                      <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", tone)}>{stateLabel(status)}</span>
                      {manifestOf && <span className="font-mono text-[11px] text-ink-tertiary">v{manifestOf.version} · {manifestOf.id}</span>}
                    </div>
                    {summary && <p className="mt-1 line-clamp-2 text-[12px] text-ink-secondary">{summary}</p>}
                    {status.label === "rejected" && <p className="mt-2 rounded-lg bg-danger/10 px-2.5 py-1.5 text-[12px] leading-relaxed text-danger">驳回理由：{reason || "（审核员未填写原因）"}</p>}
                    {status.label === "rejected" && manifestOf && onEditManifest && (
                      <button type="button" onClick={() => { onEditManifest(manifestOf); }} data-workbench-my-resubmit className="mt-2 rounded-lg bg-accent px-3 py-1.5 text-[12px] font-medium text-accent-ink">编辑重投（建议先升版本）</button>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
        <footer className="flex items-center justify-end gap-2 border-t border-hairline/40 px-6 py-4">
          {tab === "submit" && manifest && step === 1 && (
            <>
              <button type="button" disabled={busy} onClick={onClose} className={buttonClass}>取消</button>
              <button type="button" disabled={checkState !== "ok"} onClick={() => { setStep(2); setError(null); }} data-workbench-submit-next className={primaryClass}>下一步：填写商城资料</button>
            </>
          )}
          {tab === "submit" && manifest && step === 2 && (
            <>
              <button type="button" disabled={busy} onClick={() => { setStep(1); setError(null); }} className={buttonClass}>上一步</button>
              <button type="button" disabled={busy} onClick={() => void send()} data-workbench-submit-send className={primaryClass}>{busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : null}提交审核</button>
            </>
          )}
          {tab === "mine" && <button type="button" disabled={busy} onClick={() => void loadMine()} data-workbench-mine-refresh className={buttonClass}>刷新</button>}
          {tab === "mine" && <button type="button" disabled={busy} onClick={onClose} className={buttonClass}>关闭</button>}
        </footer>
      </div>
    </div>,
    document.body,
  );
}
