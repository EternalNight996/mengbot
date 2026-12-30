import { useEffect, useState } from "react";
import { CheckCircle2, MousePointerClick, Radio, ShieldCheck, Square, X } from "lucide-react";
import { useDesktopCapabilities } from "./DesktopCapabilities";
import { useStore, type Bot } from "@/state/store";
import { approvalModeFor, threadApproval } from "../../shared/approval-mode";

/** Header entry + global wake target for hands-on computer control (the accelerator comes from main; Alt+Space now belongs to the real-time voice assistant).
 * This first slice drives the built-in CUA engine only; it never silently grants
 * access: the person explicitly chooses guarded or automatic execution. */
export function ComputerControlCenter({ bot }: { bot: Bot }) {
  const { state, dispatch } = useStore();
  const { capabilities } = useDesktopCapabilities();
  const api = typeof window === "undefined" ? undefined : window.ogb?.computerControl;
  const [open, setOpen] = useState(false);
  const [shortcut, setShortcut] = useState<{ accelerator: string; registered: boolean } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedHint, setSelectedHint] = useState<"ask" | "auto" | null>(null);
  useEffect(() => {
    if (!api) return;
    let alive = true;
    void api.status().then((next) => { if (alive) setShortcut(next); }).catch(() => {});
    const off = api.onWake(() => { setNotice(null); setOpen(true); });
    return () => { alive = false; off(); };
  }, [api]);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  useEffect(() => {
    setSelectedHint(null);
  }, [bot.id, bot.computer, bot.approvalMode, bot.threadId]);
  useEffect(() => {
    if (!selectedHint) return;
    // A rejected persistence change must not leave a permanently optimistic colour.
    const timer = setTimeout(() => setSelectedHint(null), 8000);
    return () => clearTimeout(timer);
  }, [selectedHint]);
  if (!api || (capabilities.host.platform !== "win32" && capabilities.host.platform !== "darwin")) return null;
  const shortcutLabel = (shortcut?.accelerator ?? "Control+Alt+Space").split("+").map((part) => (part === "Control" ? "Ctrl" : part)).join(" + ");
  const local = capabilities.localComputer;
  const ready = local.available === true;
  const instance = state.instances.find((item) => item.instanceId === bot.modelSelection?.instanceId);
  const engineSupports = instance?.capabilities?.computerMcp === true || instance?.capabilities?.localComputerMcp === true;
  // A conversation can override the bot-level approval setting. Colour the option
  // that actually governs the current conversation, not merely the bot default.
  const activeTask = bot.tasks?.find((task) => task.threadId === bot.threadId);
  const mode = approvalModeFor(activeTask ? { ...bot, ...threadApproval(activeTask, bot) } : bot);
  const localAssigned = bot.computer === "local";
  // Click gives immediate feedback; saved/effective state is the source of truth.
  // The control-center automatic choice writes Full access: provider Auto may still leave native approvals to a human.
  const guardedSelected = selectedHint ? selectedHint === "ask" : mode === "ask";
  const autoSelected = selectedHint ? selectedHint === "auto" : mode === "auto" || mode === "full";
  const running = Boolean(bot.busy);
  const tone = running && localAssigned ? "bg-danger" : ready && localAssigned ? "bg-success" : ready ? "bg-accent" : "bg-warning";
  const grant = (auto: boolean) => {
    if (!ready || !engineSupports) return;
    setSelectedHint(auto ? "auto" : "ask");
    dispatch({ type: "updateBot", botId: bot.id, patch: auto
      ? { computer: "local", approvalMode: "full", acknowledgeLocalAuto: true, applyToAllThreads: true }
      : { computer: "local", approvalMode: "ask", applyToAllThreads: true } });
    setNotice(auto ? "已开启全权自动执行（Full access）：电脑操作不再逐次请求批准，只有你手动停止或机器人主动提问才会暂停。" : "已授权：每次电脑操作都会先问你。");
  };
  const stop = () => {
    if (running) dispatch({ type: "interrupt", botId: bot.id, threadId: bot.threadId });
    dispatch({ type: "updateBot", botId: bot.id, patch: { computer: "off" } });
    setNotice("已停止并收回这台电脑的访问权限。");
  };
  return (
    <>
      <button type="button" data-tour="computer-control" data-computer-control-trigger
        onClick={() => { setNotice(null); setOpen(true); }}
        title={`电脑控制中心（${shortcutLabel}）`} aria-label="电脑控制中心"
        className="relative flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-hairline/50 bg-raised/60 px-2.5 text-[12px] font-medium text-ink-secondary transition-colors hover:bg-raised hover:text-ink">
        <Radio size={15} aria-hidden="true" /><span className="@max-4xl/chathead:hidden">电脑控制</span>
        <span aria-hidden="true" data-computer-control-dot className={`size-1.5 rounded-full ${tone}`} />
      </button>
      {open && (
        <div className="fixed inset-0 z-[125] flex items-start justify-center bg-black/45 p-6 pt-[12vh]" onMouseDown={(event) => event.target === event.currentTarget && setOpen(false)}>
          <section role="dialog" aria-modal="true" aria-label="电脑控制中心" data-computer-control-center className="w-full max-w-[500px] rounded-2xl border border-hairline/60 bg-panel p-5 text-ink shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="rounded-xl bg-accent/15 p-2 text-accent"><MousePointerClick size={20} aria-hidden="true" /></div>
              <div className="min-w-0 flex-1"><h2 className="text-[16px] font-semibold">电脑控制中心</h2><p className="mt-1 text-[12px] text-ink-secondary">当前机器人：<strong className="text-ink">{bot.name}</strong> · 先靠你一句话，再让 AI 动手。</p></div>
              <button type="button" aria-label="关闭" onClick={() => setOpen(false)} className="rounded-lg p-1 text-ink-secondary hover:bg-raised"><X size={17} /></button>
            </div>
            <div className="mt-4 rounded-xl border border-hairline/50 bg-inset p-3 text-[13px]">
              <div className="flex items-center justify-between gap-2"><span className="font-medium">控制引擎</span><span className="rounded-full bg-ink/[0.06] px-2 py-0.5 text-[11px] text-ink-secondary">第一期内置引擎</span></div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <div data-engine="cua" data-selected="true" className="rounded-lg border border-accent/60 bg-accent/10 px-3 py-2 shadow-[0_0_0_1px_rgba(108,76,255,0.18)]"><div className="flex items-center gap-1.5 font-medium">内置 CUA <CheckCircle2 size={13} aria-hidden="true" className="ml-auto text-accent" /></div><div className="mt-0.5 text-[11px] text-ink-secondary">随 MengBot 安装 · 已就绪驱动可直用</div></div>
                <div data-engine="open-skydive" aria-disabled="true" className="cursor-not-allowed rounded-lg border border-hairline/40 px-3 py-2 opacity-60"><div className="font-medium">Open Skydive</div><div className="mt-0.5 text-[11px] text-ink-secondary">外部引擎适配器待接入，不可切换</div></div>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-ink-secondary">驱动：{ready ? "● 已运行" : "▲ 未就绪，请先在右侧电脑面板启动屏幕控制"} · 当前审批：{mode}{localAssigned ? " · 已分配这台 PC" : " · 尚未分配这台 PC"}</p>
            </div>
            <div className="mt-3 rounded-xl border border-hairline/50 p-3 text-[12px]">
              <div className="flex items-center gap-2 font-medium"><Radio size={14} aria-hidden="true" /> 快捷唤醒 <kbd data-computer-control-shortcut className="rounded border border-hairline/60 bg-inset px-1.5 py-0.5 font-mono text-[11px]">{shortcutLabel}</kbd><span className="ml-auto text-[11px] font-normal text-ink-secondary">{shortcut?.registered ? "已启用 · 只唤醒，不自动开火" : "被其他应用占用，热键未生效"}</span></div>
            </div>
            {!engineSupports && <p className="mt-3 rounded-lg bg-warning/10 px-3 py-2 text-[12px] text-warning">当前机器人使用的引擎/模型不支持电脑工具，请先换用受支持的引擎（如 Claude / Codex 等）。</p>}
            <div className="mt-4 grid gap-2">
              <button type="button" data-control-grant="ask" data-selected={guardedSelected ? "true" : "false"} aria-pressed={guardedSelected} disabled={!ready || !engineSupports} onClick={() => grant(false)} className={`flex items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${guardedSelected ? "border-success/70 bg-success/15 text-ink shadow-[0_0_0_1px_rgba(34,197,94,0.25)]" : "border-hairline/60 bg-raised/55 text-ink-secondary hover:bg-raised hover:text-ink"}`}>{guardedSelected ? <CheckCircle2 size={16} aria-hidden="true" className="text-success" /> : <ShieldCheck size={16} aria-hidden="true" />} 授权这台 PC · 每次操作先问我{guardedSelected && <span className="ml-1 rounded-full bg-success/20 px-1.5 py-0.5 text-[10px] font-semibold text-success">已选择</span>}</button>
              <button type="button" data-control-grant="auto" data-selected={autoSelected ? "true" : "false"} aria-pressed={autoSelected} disabled={!ready || !engineSupports} onClick={() => grant(true)} className={`flex items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${autoSelected ? "border-accent bg-accent text-white shadow-[0_0_18px_rgba(108,76,255,0.35)] hover:brightness-110" : "border-hairline/60 bg-raised/55 text-ink-secondary hover:bg-raised hover:text-ink"}`}>{autoSelected ? <CheckCircle2 size={16} aria-hidden="true" /> : <Radio size={16} aria-hidden="true" />} 自动执行 · 直接听我指挥这台电脑{autoSelected && <span className="ml-1 rounded-full bg-white/20 px-1.5 py-0.5 text-[10px] font-semibold text-white">已选择</span>}</button>
              <button type="button" data-control-stop disabled={!localAssigned && !running} onClick={stop} className="flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-[12px] font-medium text-danger hover:bg-danger/10 disabled:cursor-not-allowed disabled:opacity-40"><Square size={13} aria-hidden="true" /> 停止并收回这台电脑</button>
            </div>
            {localAssigned && mode === "auto" && !selectedHint && <p data-control-auto-upgrade className="mt-3 rounded-lg bg-warning/10 px-3 py-2 text-[12px] leading-5 text-warning">当前是提供方的「自动」审查，部分电脑工具仍可能要求你批准。再点一次「自动执行」可切换为全权自动（Full access），之后电脑操作不再逐次询问。</p>}
            {notice && <p role="status" className="mt-3 rounded-lg bg-success/10 px-3 py-2 text-[12px] text-ink">{notice}</p>}
            <p className="mt-3 text-[11px] leading-relaxed text-ink-secondary">安全：只有明确点击「自动执行」后才写入全权自动（Full access）；期间保持红灯，Esc 或停止键立即中止。全权模式下其它已授权工具也不再逐项确认，请仅在信任的任务中使用。移动鼠标可暂停/接管；驱动执行期间不会自动回落到其它引擎。</p>
          </section>
        </div>
      )}
    </>
  );
}
