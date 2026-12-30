import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Image as ImageIcon, Loader2, MessageSquare, Mic, Phone, ScanSearch, Video, Volume2 } from "lucide-react";
import { api, useStore, type ConfigStatus } from "@/state/store";
import { cn } from "@/lib/cn";
import { useSelfModelRegistry, type SelfModelType } from "@/lib/self-models";
import type { AiCatalogResponse } from "@/lib/ai-capabilities";

type Row = { id: string; type: SelfModelType; name: string; upstream: string; provider: string; origin: "mengbot" | "self"; ready: boolean };
const ORDER: SelfModelType[] = ["chat", "image", "video", "tts", "asr", "realtime", "decision"];
const ICON = { chat: MessageSquare, image: ImageIcon, video: Video, tts: Volume2, asr: Mic, realtime: Phone, decision: ScanSearch };
const LABEL: Record<SelfModelType, string> = { chat: "对话", image: "图片", video: "视频", tts: "朗读", asr: "语音输入", realtime: "实时通话", decision: "判断与提取" };
const CATALOG_KEY: Record<SelfModelType, string> = { chat: "chat", image: "image", video: "video", tts: "tts", asr: "asr", realtime: "call", decision: "judge" };

/** One live registry for every model the workspace can choose: MengBot aggregate offers and the person's own models.
 * Every row has its own persisted switch. Turning a row off removes it from global pickers/auto candidates; it never deletes credentials. */
export function UnifiedModelRegistryPanel() {
  const { state, dispatch } = useStore();
  const self = useSelfModelRegistry(state.config, state.instances);
  const [catalog, setCatalog] = useState<AiCatalogResponse | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [type, setType] = useState<"all" | SelfModelType>("all");
  const revision = state.config?.ai?.revision ?? 0;
  useEffect(() => {
    let alive = true;
    void Promise.resolve(api<AiCatalogResponse>("/api/ai-models")).then((next) => { if (alive) { setCatalog(next); setLoadError(false); } }).catch(() => { if (alive) setLoadError(true); });
    return () => { alive = false; };
  }, [revision, state.config?.mengbotAccount?.connected]);
  const disabled = useMemo(() => new Set(state.config?.ai?.disabledModels ?? []), [state.config?.ai?.disabledModels]);
  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    if (catalog) {
      type Offer = { id?: string; model?: string; label?: string; displayName?: string; provider?: string; connected?: boolean; offline?: boolean };
      const rawCaps = catalog.capabilities as unknown as Record<string, unknown>;
      const caps = rawCaps as Record<string, Offer[] | undefined>;
      const voice = rawCaps.voice as Record<string, Offer[] | undefined> | undefined;
      for (const kind of ORDER) {
        const list: Offer[] = caps[CATALOG_KEY[kind]] ?? (kind === "tts" || kind === "asr" ? voice?.[kind] : undefined) ?? [];
        for (const item of (list ?? [])) {
          if (!item?.id || !item.id.startsWith("mb:") || item.connected === false || item.offline === true) continue;
          out.push({ id: item.id, type: kind, name: item.label || item.displayName || item.model || item.id.replace(/^mb:/, ""), upstream: item.model || item.id.replace(/^mb:/, ""), provider: item.provider || "MengBot 聚合", origin: "mengbot", ready: true });
        }
      }
    }
    for (const model of self.registry?.models ?? []) out.push({ id: model.routeId, type: model.type, name: model.displayName, upstream: model.upstreamModel, provider: model.providerLabel, origin: "self", ready: model.enabled && model.ready && model.routable });
    const seen = new Set<string>();
    return out.filter((row) => { const key = `${row.origin}:${row.id}`; if (seen.has(key)) return false; seen.add(key); return true; }).sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type) || (a.origin === b.origin ? 0 : a.origin === "mengbot" ? -1 : 1));
  }, [catalog, self.registry]);
  const enabledCount = rows.filter((row) => !disabled.has(row.id)).length;
  const shown = type === "all" ? rows : rows.filter((row) => row.type === type);
  const toggle = async (row: Row, on: boolean) => {
    if (busyId) return;
    setBusyId(row.id); setSaveError(null);
    try {
      const next = new Set(disabled); if (on) next.delete(row.id); else next.add(row.id);
      const updated = await Promise.resolve(api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ ai: { disabledModels: [...next], revision } }) }));
      if (updated) dispatch({ type: "configStatus", config: updated }); else setSaveError("保存失败，请稍后重试。");
    } catch { setSaveError("保存失败，请检查设置连接后重试。"); } finally { setBusyId(null); }
  };
  if (self.status === "unsupported") return null;
  return <details open data-unified-model-registry className="group rounded-xl border border-hairline/40 bg-card">
    <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
      <span className="grid size-8 place-items-center rounded-lg border border-hairline/50 bg-raised text-ink-secondary"><ScanSearch size={15} /></span>
      <span className="min-w-0 flex-1"><span className="block text-[14px] font-semibold text-ink">全部模型 · 统一注册表</span><span className="mt-0.5 block text-[12px] leading-[18px] text-ink-secondary">MengBot 聚合与自配模型统一管理。每个模型可单独启动或关闭；关闭后从全局选择与自动推荐中隐藏，不删除凭据，也不打断已开始的对话。</span></span>
      <span data-unified-total className="rounded-full border border-hairline/50 bg-raised px-2 py-0.5 text-[11px] text-ink-secondary">{enabledCount} / {rows.length} 已启用</span><CheckCircle2 size={15} className="text-ink-tertiary transition-transform group-open:rotate-0" />
    </summary>
    <div className="border-t border-hairline/40 p-3">
      <div className="flex flex-wrap gap-1.5 px-1" role="group" aria-label="按模型用途筛选">
        <button type="button" onClick={() => setType("all")} className={cn("rounded-full border px-2.5 py-1 text-[12px]", type === "all" ? "border-accent/50 bg-accent/10 text-accent-text" : "border-hairline/50 bg-raised/60 text-ink-secondary")}>全部 {rows.length}</button>
        {ORDER.filter((kind) => rows.some((row) => row.type === kind)).map((kind) => <button key={kind} type="button" onClick={() => setType(kind)} className={cn("rounded-full border px-2.5 py-1 text-[12px]", type === kind ? "border-accent/50 bg-accent/10 text-accent-text" : "border-hairline/50 bg-raised/60 text-ink-secondary")}>{LABEL[kind]} {rows.filter((row) => row.type === kind).length}</button>)}
      </div>
      {(loadError || saveError) && <p role="alert" className="mt-2 px-1 text-[12px] text-danger">{saveError ?? "聚合模型目录暂时无法读取，仍可管理自配模型。"}</p>}
      {!catalog && !self.registry && <div className="flex items-center gap-2 px-1 py-4 text-[12px] text-ink-secondary"><Loader2 size={13} className="animate-spin" />正在读取模型…</div>}
      <ul data-unified-model-list className="mt-2.5 flex max-h-[30rem] flex-col gap-1.5 overflow-y-auto pe-0.5">
        {shown.map((row) => { const Icon = ICON[row.type]; const on = !disabled.has(row.id); return <li key={`${row.origin}:${row.id}`} data-unified-model-id={row.id} data-unified-model-origin={row.origin} data-unified-model-enabled={on ? "true" : "false"} className={cn("flex min-w-0 items-start gap-3 rounded-xl border bg-card px-3 py-2.5 transition-opacity", on ? "border-hairline/40" : "border-hairline/30 opacity-55")}>
          <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11.5px]", row.origin === "mengbot" ? "border-warning/30 bg-warning/10 text-warning" : "border-accent/30 bg-accent/10 text-accent-text")}><Icon size={12} />{LABEL[row.type]}</span><span className="break-words text-[13px] font-medium text-ink">{row.name}</span><span className="rounded border border-hairline/40 bg-raised/60 px-1.5 text-[10.5px] text-ink-tertiary">{row.origin === "mengbot" ? "MengBot 聚合" : "自配模型"}</span></div><code className="mt-1 block break-all font-mono text-[11.5px] text-ink-secondary">{row.upstream}</code><div className="mt-0.5 break-words text-[11.5px] text-ink-tertiary">{row.provider} · <span className={row.ready ? "text-success" : "text-warning"}>{row.ready ? "已就绪" : "未就绪"}</span></div></div>
          <button type="button" role="switch" aria-checked={on} aria-label={`${on ? "关闭" : "启动"}模型 ${row.name}`} disabled={busyId !== null} onClick={() => void toggle(row, !on)} className="mt-0.5 inline-flex shrink-0 items-center gap-2 rounded-lg px-1 py-0.5 text-[11px] text-ink-secondary hover:text-ink disabled:cursor-wait disabled:opacity-60"><span>{busyId === row.id ? "保存中…" : on ? "已启用" : "已关闭"}</span><span aria-hidden="true" className={cn("relative h-5 w-9 rounded-full transition-colors", on ? "bg-accent" : "bg-control ring-1 ring-inset ring-hairline/50")}><span className={cn("absolute top-0.5 size-4 rounded-full bg-white shadow-sm transition-[left]", on ? "left-[18px]" : "left-0.5")} /></span></button>
        </li>; })}
      </ul>
    </div>
  </details>;
}
