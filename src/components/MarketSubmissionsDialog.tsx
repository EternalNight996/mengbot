import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Loader2, X } from "lucide-react";

import { MARKET_URL } from "../../shared/market-templates";

const STATUS: Record<string, { label: string; tone: string }> = {
  pending: { label: "待审核", tone: "bg-warning/10 text-warning" },
  approved: { label: "已通过", tone: "bg-success/10 text-success" },
  rejected: { label: "已驳回", tone: "bg-danger/10 text-danger" },
};

function time(value: unknown): string {
  if (typeof value !== "string") return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

/** The signed-in account's own market submissions, inside the app. */
export function MarketSubmissionsDialog({ open, onClose, onResubmit }: { open: boolean; onClose: () => void; onResubmit?: (item: Record<string, unknown>) => void }): ReactNode {
  const [items, setItems] = useState<Array<Record<string, unknown>>>([]);
  const [phase, setPhase] = useState<"loading" | "ready" | "signed-out" | "failed">("loading");

  useEffect(() => {
    if (!open) return;
    setPhase("loading");
    setItems([]);
    const bridge = window.ogb?.cloudAccount;
    if (!bridge?.marketSubmissions) { setPhase("failed"); return; }
    void bridge.marketSubmissions().then((result) => {
      if (result.outcome === "ok") { setItems(result.submissions); setPhase("ready"); }
      else setPhase(result.outcome);
    }).catch(() => setPhase("failed"));
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="market-mine-title" className="flex max-h-[min(760px,calc(100dvh-2rem))] w-full max-w-[680px] flex-col overflow-hidden rounded-2xl border border-hairline/50 bg-panel shadow-2xl">
        <header className="flex items-start justify-between gap-4 border-b border-hairline/40 px-6 py-4">
          <div><h2 id="market-mine-title" className="text-[17px] font-semibold text-ink">我的投稿</h2><p className="mt-1 text-[12px] text-ink-secondary">投稿状态、审核意见和已上传的文件。</p></div>
          <button type="button" aria-label="关闭" onClick={onClose} className="rounded-lg p-1.5 text-ink-secondary hover:bg-raised hover:text-ink"><X size={18} /></button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
          {phase === "loading" && <p className="flex items-center gap-2 text-[13px] text-ink-secondary"><Loader2 size={14} className="animate-spin" />加载中…</p>}
          {phase === "signed-out" && <p className="text-[13px] text-danger">登录已失效，请先在客户端重新登录。</p>}
          {phase === "failed" && <p className="text-[13px] text-danger">读取投稿失败，请稍后再试。</p>}
          {phase === "ready" && !items.length && <p className="text-[13px] text-ink-secondary">还没有投稿。点商城右上角“投稿”提交第一条。</p>}
          {phase === "ready" && items.length > 0 && <div className="space-y-3">{items.map((item) => {
            const status = STATUS[String(item.status)] ?? { label: String(item.status || ""), tone: "bg-raised text-ink-secondary" };
            const payload = item.payload && typeof item.payload === "object" ? item.payload as Record<string, unknown> : {};
            const files = Array.isArray(payload.files) ? payload.files as Array<Record<string, unknown>> : [];
            return <article key={String(item.id)} className="rounded-xl border border-hairline/50 bg-card px-4 py-3">
              <div className="flex flex-wrap items-center gap-2"><b className="text-[14px] text-ink">{String(item.title || "")}</b><span className={`rounded-full px-2 py-0.5 text-[10px] ${status.tone}`}>{status.label}</span></div>
              <p className="mt-1 line-clamp-2 text-[12px] text-ink-secondary">{String(item.summary || "")}</p>
              <p className="mt-1 text-[11px] text-ink-tertiary">{time(item.created_at)} · {String(item.type || "")}</p>
              {Boolean(item.review_note) && <p className="mt-2 rounded-lg bg-danger/5 px-2 py-1 text-[12px] text-danger">审核意见：{String(item.review_note)}</p>}
              {files.length > 0 && <div className="mt-2 flex flex-wrap gap-2">{files.map((file, index) => <a key={index} href={MARKET_URL + String(file.url || "")} target="_blank" rel="noreferrer" className="rounded-md bg-raised px-2 py-1 text-[11px] text-ink-secondary hover:text-ink">{String(file.name || "文件")}</a>)}</div>}
              {item.status === "rejected" && onResubmit && <button type="button" onClick={() => { onClose(); onResubmit(item); }} className="mt-2 rounded-lg bg-accent px-3 py-1.5 text-[12px] font-medium text-accent-ink">修改后重新投稿</button>}
            </article>;
          })}</div>}
        </div>
      </div>
    </div>,
    document.body,
  );
}
