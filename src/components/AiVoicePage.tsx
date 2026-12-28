import { useEffect, useState } from "react";
import {
  AudioLines, Check, CircleAlert, Monitor, Phone, SlidersHorizontal, Sparkles, UserRound, Volume2,
} from "lucide-react";

import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { api, useStore, type Bot, type ConfigStatus } from "@/state/store";
import { normalizeAiCatalog, type AiCatalogModel, type AiCatalogResponse } from "@/lib/ai-capabilities";
import type { AiCapabilityChoice, AiCapabilityId, AiSettingsView } from "../../shared/ai-settings";
import type { LiveSettings, LiveVoiceTrack } from "../../shared/live-call-wire";
import { Select } from "./Select";
import { Switch } from "./SettingsPrimitives";
import { BasicSection } from "./live-settings/BasicSection";
import { ReadSection } from "./live-settings/ReadSection";
import { RoleSection } from "./live-settings/RoleSection";
import { VoiceSection } from "./live-settings/VoiceSection";
import { useLiveSettingsDraft } from "./live-settings/useLiveSettingsDraft";
import { activeVoiceTrack, EMPTY_LIVE_SETTINGS, voiceLabelFor } from "./live-settings/model";

type SectionId = "overview" | "line" | "role" | "desk" | "speech" | "adv";
const NAV: ReadonlyArray<{ id: SectionId; label: string; Icon: typeof Sparkles }> = [
  { id: "overview", label: "总览", Icon: Sparkles },
  { id: "line", label: "通话线路", Icon: Phone },
  { id: "role", label: "角色与音色", Icon: UserRound },
  { id: "desk", label: "桌面控制", Icon: Monitor },
  { id: "speech", label: "朗读与转写", Icon: AudioLines },
  { id: "adv", label: "高级", Icon: SlidersHorizontal },
];

const PANEL = "rounded-2xl border border-hairline/50 bg-card shadow-[0_12px_34px_rgba(0,0,0,.16)]";
const MODEL_BASE = "group relative flex w-full items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-all disabled:cursor-not-allowed disabled:opacity-50";
const MODEL_ON = "border-accent bg-gradient-to-br from-accent/[0.16] to-accent/[0.05] shadow-[inset_0_0_0_1px_rgba(121,154,255,.28)]";
const MODEL_OFF = "border-hairline/50 bg-gradient-to-br from-raised/80 to-card hover:border-hairline hover:from-raised";

function Tag({ children, tone = "plain" }: { children: React.ReactNode; tone?: "plain" | "ok" | "blue" | "warn" | "violet" }) {
  return <span className={cn(
    "inline-flex shrink-0 items-center rounded-full border px-1.5 py-0 text-[10px] font-medium leading-4 whitespace-nowrap",
    tone === "ok" ? "border-success/30 bg-success/10 text-success"
      : tone === "blue" ? "border-accent-border/50 bg-accent/10 text-accent-text"
        : tone === "warn" ? "border-warning/30 bg-warning/10 text-warning"
          : tone === "violet" ? "border-[#8a6cff]/30 bg-[#8a6cff]/10 text-[#c3b1ff]"
            : "border-hairline/60 bg-raised text-ink-tertiary",
  )}>{children}</span>;
}

function ModelCard({ selected, disabled, icon, tile = "", title, subtitle, detail, titleAttr, onClick, dataAttr, dataValue }: {
  selected: boolean;
  disabled?: boolean;
  icon: React.ReactNode;
  tile?: string;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  detail?: React.ReactNode;
  titleAttr?: string;
  onClick: () => void;
  dataAttr: string;
  dataValue: string;
}) {
  return (
    <button type="button" {...{ [dataAttr]: dataValue }} title={titleAttr} disabled={disabled} aria-pressed={selected}
      onClick={onClick} className={cn(MODEL_BASE, selected ? MODEL_ON : MODEL_OFF)}>
      <span className={cn("mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border", selected ? "border-accent" : "border-ink-tertiary/70")}>
        {selected && <span className="size-2 rounded-full bg-accent shadow-[0_0_8px_rgba(120,150,255,.55)]" />}
      </span>
      <span className={cn("grid size-8 shrink-0 place-items-center rounded-[10px] border border-hairline/50 bg-gradient-to-br from-raised to-card text-[11px] font-semibold text-ink-secondary", tile)}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-1.5 text-[13px] font-semibold leading-[1.45] text-ink">{title}</span>
        {subtitle && <span className="mt-0.5 block text-[11.5px] leading-[1.55] text-ink-secondary [overflow-wrap:anywhere]">{subtitle}</span>}
        {detail && <span className="mt-0.5 block text-[10.5px] leading-4 text-ink-tertiary [overflow-wrap:anywhere]">{detail}</span>}
      </span>
      {selected && <span className="grid size-5 shrink-0 place-items-center self-center rounded-full bg-gradient-to-br from-accent to-[#8a6cff] text-white shadow-[0_6px_14px_rgba(91,140,255,.3)]"><Check size={12} strokeWidth={3} /></span>}
    </button>
  );
}

function lineIcon(model: string): { icon: string; tile: string } {
  if (/seed-realtime/i.test(model)) return { icon: "AV", tile: "text-[#7ee7bb] from-[#45d39a]/20 to-[#45d39a]/5" };
  if (/duplex|realtime/i.test(model)) return { icon: "豆", tile: "text-[#9db9ff] from-accent/20 to-accent/5" };
  if (/moss/i.test(model)) return { icon: "M", tile: "text-[#c3b1ff] from-[#8a6cff]/20 to-[#8a6cff]/5" };
  if (/qwen/i.test(model)) return { icon: "Q", tile: "text-[#9db9ff]" };
  return { icon: "线", tile: "" };
}

function lineTag(row: AiCatalogModel): { text: string; tone: "ok" | "blue" | "plain" | "warn" } | null {
  if (/seed-realtime/i.test(row.model)) return { text: "摄像头/桌面画面", tone: "blue" };
  if (/duplex|moss-vl-realtime/i.test(row.model)) return { text: "纯语音", tone: "plain" };
  return null;
}

function priceOfRow(row: AiCatalogModel): string {
  const raw = row as unknown as { price?: unknown; priceLabel?: unknown };
  return typeof raw.priceLabel === "string" && raw.priceLabel ? raw.priceLabel : typeof raw.price === "string" ? raw.price : "";
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** One bot's live-voice editor: all changed Live fields go out in one PATCH, capability picks save immediately. */
function AiVoiceEditor({ bot, bots, onPickBot, onReset }: {
  bot: Bot;
  bots: Bot[];
  onPickBot: (id: string) => void;
  onReset: () => void;
}) {
  const { state, dispatch } = useStore();
  const live = state.config?.live ?? EMPTY_LIVE_SETTINGS;
  const { draft, patch, updateTrack, updateMemory, setAllowCallActions, setCallFollowUp, setReadTypedReplies, setIdleMinutes, markSaved } = useLiveSettingsDraft(live, bot.id);
  const [section, setSection] = useState<SectionId>("overview");
  const [catalog, setCatalog] = useState<AiCatalogResponse | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingCap, setSavingCap] = useState<string | null>(null);
  const [actionBrainPick, setActionBrainPick] = useState(live.actionBrain?.model ?? "");
  const [actionBrainEnabled, setActionBrainEnabled] = useState(live.actionBrain?.mode !== "off");

  useEffect(() => {
    let alive = true;
    Promise.resolve(api<unknown>("/api/ai-models")).then((raw) => {
      if (!alive || !raw || typeof raw !== "object" || !("capabilities" in raw)) return;
      const normalized = normalizeAiCatalog(raw as never);
      if (normalized) setCatalog(normalized);
    }).catch(() => undefined);
    return () => { alive = false; };
  }, []);

  const rawAi = state.config?.ai as unknown as AiSettingsView | undefined;
  const caps = rawAi?.caps ?? {};
  const callRows = catalog?.capabilities.call ?? [];
  const ttsRows = catalog?.capabilities.tts ?? [];
  const asrRows = catalog?.capabilities.asr ?? [];
  const configuredCall = caps.call?.mode === "fixed" ? caps.call.modelId : null;
  const configuredTts = caps.tts?.mode === "fixed" ? caps.tts.modelId : null;
  const configuredAsr = caps.asr?.mode === "fixed" ? caps.asr.modelId : null;
  const activeTrack: LiveVoiceTrack = activeVoiceTrack(live) ?? "seeduplex";
  const roleVoice = draft.tracks[activeTrack]?.voice?.trim() ?? "";
  const voiceLabel = (roleVoice ? voiceLabelFor(activeTrack, roleVoice, live) : undefined) ?? live.activeVoice?.voices[0]?.label ?? roleVoice ?? "—";
  const lineRow = configuredCall ? callRows.find((row) => row.id === configuredCall) : undefined;
  const lineLabel = configuredCall ? (lineRow?.label ?? lineRow?.model ?? configuredCall.replace(/^mb:/, "")) : "自动适配";
  const currentTts = configuredTts ? ttsRows.find((row) => row.id === configuredTts)?.label ?? configuredTts.replace(/^mb:/, "") : (state.config?.tts?.model ?? "自动适配");
  const transcribeModel = state.config?.transcribe?.model ?? (configuredAsr ? configuredAsr.replace(/^mb:/, "") : "自动适配");
  const actionModels = live.actionBrain?.models ?? [];
  const currentAction = actionBrainPick || live.actionBrain?.model || "—";
  const callBroken = Boolean(configuredCall && callRows.length > 0 && !callRows.some((row) => row.id === configuredCall && row.available !== false));
  const availableCallCount = callRows.filter((row) => row.available !== false).length;
  const unavailableCallCount = callRows.filter((row) => row.available === false).length;

  const saveCapability = async (capability: Extract<AiCapabilityId, "call" | "tts" | "asr">, modelId: string | null) => {
    if (!rawAi || savingCap) return;
    const choice: AiCapabilityChoice = modelId ? { mode: "fixed", modelId, updatedAt: Date.now() } : { mode: "auto" };
    setSavingCap(capability);
    setNotice(null);
    setError(null);
    try {
      const next = await api<ConfigStatus>("/api/config", {
        method: "PUT",
        body: JSON.stringify({ ai: { ...rawAi, caps: { ...rawAi.caps, [capability]: choice }, revision: rawAi.revision } }),
      });
      if (next && (next as ConfigStatus).live) dispatch({ type: "configStatus", config: next });
      setNotice(modelId ? `已切换：${modelId}` : "已改为自动适配");
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setSavingCap(null);
    }
  };

  const save = async () => {
    if (saving) return;
    const extra: Record<string, unknown> = {};
    if (actionBrainPick && actionBrainPick !== (live.actionBrain?.model ?? "")) extra.actionBrainModel = actionBrainPick;
    if (actionBrainEnabled !== (live.actionBrain?.mode !== "off")) extra.actionBrain = actionBrainEnabled ? "auto" : "off";
    const bodyPatch: Record<string, unknown> = { ...(patch ?? {}), ...extra };
    if (Object.keys(bodyPatch).length === 0) { markSaved(); setSaved(true); setNotice(t("common.saved")); return; }
    setSaving(true); setError(null); setSaved(false); setNotice(null);
    try {
      const body = await api<{ live: LiveSettings }>("/api/live/settings", { method: "PATCH", body: JSON.stringify(bodyPatch) });
      if (state.config && body?.live) dispatch({ type: "configStatus", config: { ...state.config, live: body.live } as ConfigStatus });
      markSaved();
      setSaved(true);
      setNotice(t("common.saved"));
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setSaving(false);
    }
  };

  const sectionCard = (id: SectionId, title: string, hint: string, body: React.ReactNode, aside?: React.ReactNode) => (
    <section data-ai-voice-section={id} className={cn(PANEL, "p-4 sm:p-5")}>
      <div className="mb-3.5 flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[16px] font-semibold tracking-[0.01em] text-ink">{title}</h2>
          <p className="mt-0.5 text-[12px] leading-[1.65] text-ink-secondary">{hint}</p>
        </div>
        {aside && <div className="flex shrink-0 items-center gap-1.5 text-[11px] text-ink-tertiary">{aside}</div>}
      </div>
      {body}
    </section>
  );

  const modelCards = (rows: AiCatalogModel[], kind: "tts" | "asr" | "action") => (
    <div className="grid gap-2.5 sm:grid-cols-2">
      {rows.map((row) => {
        const unavailable = row.available === false;
        const selected = kind === "action" ? actionBrainPick === row.model : (kind === "tts" ? configuredTts === row.id : configuredAsr === row.id);
        const reason = row.availabilityReason || row.reason || "";
        const price = priceOfRow(row);
        const isQwen = row.model === "qwen4-35b-a3b";
        return (
          <ModelCard key={row.id} selected={selected} disabled={unavailable || savingCap !== null}
            icon={kind === "action" ? (isQwen ? "Q" : "豆") : (kind === "tts" ? "♫" : "🎙")}
            tile={kind === "action" ? (isQwen ? "text-[#9db9ff]" : "text-[#9db9ff] from-accent/20 to-accent/5") : kind === "tts" ? "text-[#c3b1ff] from-[#8a6cff]/20 to-[#8a6cff]/5" : "text-[#7ee7bb] from-[#45d39a]/18 to-[#45d39a]/5"}
            title={<>{row.label || row.model}{unavailable && <Tag tone="warn">不可用</Tag>}{kind === "action" && row.model === "doubao-seed-2-2-turbo-261215" && <Tag tone="blue">默认推荐</Tag>}{kind === "action" && isQwen && <Tag tone="warn">兼容实验项</Tag>}{kind === "tts" && (selected ? <Tag tone="warn">当前</Tag> : <Tag tone="ok">可用</Tag>)}</>}
            subtitle={kind === "action"
              ? (isQwen ? "网关未标注桌面控制 · 多协议实验项，效果需实测" : "网关官方标注：桌面控制模型")
              : unavailable ? reason : (kind === "tts" ? (row.model === "doubao-seed-tts-3.0" ? "Seed TTS · 69 个音色" : "MiniMax · 6 个音色") : "语音输入与录音转写")}
            detail={kind === "action" ? `${row.model}${price ? ` · ${price}` : ""}` : price ? (kind === "tts" ? price : `${row.model} · ${price}`) : row.model}
            titleAttr={price || row.model}
            onClick={() => {
              if (kind === "action") setActionBrainPick(row.model);
              else void saveCapability(kind, row.id);
            }}
            dataAttr={kind === "action" ? "data-ai-voice-action" : kind === "tts" ? "data-ai-voice-tts" : "data-ai-voice-asr"}
            dataValue={kind === "action" ? row.model : row.id} />
        );
      })}
    </div>
  );

  const overview = (
    <section data-ai-voice-section="overview" className={cn(PANEL, "p-4 sm:p-5")}>
      <div className="mb-3.5 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-[16px] font-semibold tracking-[0.01em] text-ink">当前生效总览</h2>
          <p className="mt-0.5 text-[12px] leading-[1.65] text-ink-secondary">这通电话实际会用什么，一眼看完；点任意卡片直接跳到对应设置。</p>
        </div>
        <Tag tone={catalog ? "ok" : "plain"}>{catalog ? "目录已同步" : "模型目录加载中"}</Tag>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { id: "line" as SectionId, k: "通话线路", v: lineLabel, s: configuredCall ? "固定线路 · 豆包 Seeduplex（纯语音）" : "自动适配（按网关优先级）", tags: configuredCall ? [["可用", "ok"], ["固定一个模型", "plain"]] : [["自动适配", "blue"]], Icon: Phone, tile: "bg-accent/15 text-accent-text" },
          { id: "role" as SectionId, k: "当前音色", v: voiceLabel, s: activeTrack === "moss" ? "MOSS 音色 · 随当前线路使用" : "豆包官方音色 · 随当前线路使用", tags: [[activeTrack === "moss" ? "MOSS 音色" : "豆包官方", "violet"]], Icon: AudioLines, tile: "bg-[#8a6cff]/15 text-[#c3b1ff]" },
          { id: "desk" as SectionId, k: "桌面控制模型", v: currentAction, s: actionBrainEnabled ? (draft.allowCallActions ? "行动模型已启用 · 已允许代为操作" : "行动模型已启用 · 代为操作关闭") : "行动模型当前开关：关闭", tags: [[actionBrainEnabled ? "已启用" : "未启用", actionBrainEnabled ? "ok" : "warn"], ...(actionBrainPick === "qwen4-35b-a3b" ? [["兼容实验项", "plain"]] : [])], Icon: Monitor, tile: "bg-warning/10 text-warning" },
          { id: "speech" as SectionId, k: "朗读 / 转写", v: currentTts, s: `转写 ${transcribeModel}`, tags: [["可用", "ok"], ["按模型计费", "plain"]], Icon: Volume2, tile: "bg-success/10 text-success" },
        ].map(({ id, k, v, s, tags, Icon, tile }) => (
          <button key={k} type="button" data-ai-voice-overview-card={k} data-ai-voice-go={id} onClick={() => setSection(id)}
            className="group min-w-0 rounded-[14px] border border-hairline/50 bg-gradient-to-br from-raised/90 to-card px-3.5 py-3.5 text-left transition-all hover:-translate-y-px hover:border-accent/40">
            <div className="mb-2.5 flex items-center gap-2">
              <span className={cn("grid size-7 place-items-center rounded-[9px]", tile)}><Icon size={15} aria-hidden="true" /></span>
              <span className="text-[11.5px] font-medium tracking-[0.02em] text-ink-secondary">{k}</span>
            </div>
            <div className="text-[15px] font-semibold leading-[1.4] text-ink [overflow-wrap:anywhere]">{v}</div>
            <div className="mt-1.5 text-[11.5px] leading-[1.55] text-ink-tertiary [overflow-wrap:anywhere]">{s}</div>
            <div className="mt-2 flex flex-wrap gap-1.5">{tags.map(([text, tone]) => <Tag key={text} tone={tone as "plain" | "ok" | "blue" | "warn" | "violet"}>{text}</Tag>)}</div>
          </button>
        ))}
      </div>
      <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-hairline/40 pt-3 text-[11.5px] text-ink-tertiary">
        <span>模型目录来自网关当前目录，已同步</span><Tag>最近同步：刚刚</Tag>
        <span className="min-w-0 flex-1" />
        <span>修改能力卡片立即保存；角色/音色点底部「保存当前机器人设置」</span>
      </div>
    </section>
  );

  const line = sectionCard("line", "通话线路", "只选“接电话的实时线路”。卡片按网关当前可用模型动态生成，模型再多也排得下。", (
    <>
      {callBroken && (
        <div data-ai-voice-line-warning className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-warning/25 bg-warning/[0.07] px-3 py-2 text-[12px] leading-5 text-ink">
          <span className="min-w-0 flex-1">你保存的通话模型（{configuredCall}）目前不在可用列表或已不可用；选“自动适配”或下方可用线路即可修复，不会自动替你换线路。</span>
          <button type="button" className="ui-button shrink-0" disabled={savingCap !== null} onClick={() => void saveCapability("call", null)}>改回自动</button>
        </div>
      )}
      <div className="mb-1.5 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.05em] text-ink-tertiary">
        <span className="h-[11px] w-[3px] rounded-sm bg-gradient-to-b from-accent to-[#8a6cff]" />推荐
      </div>
      <ModelCard selected={!configuredCall} icon="★" tile="text-[#9db9ff] from-accent/20 to-accent/5" title={<>自动适配 <Tag tone="blue">推荐</Tag></>}
        subtitle="按网关优先级自动选择可用实时线路（当前会选 Seeduplex）" titleAttr="自动适配"
        onClick={() => void saveCapability("call", null)} dataAttr="data-ai-voice-line" dataValue="auto" />
      <div className="mb-1.5 mt-4 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.05em] text-ink-tertiary">
        <span className="h-[11px] w-[3px] rounded-sm bg-gradient-to-b from-accent to-[#8a6cff]" />全部可用线路 · {availableCallCount}
      </div>
      <div className="grid gap-2.5 sm:grid-cols-2">
        {callRows.filter((row) => row.available !== false).map((row) => {
          const tag = lineTag(row);
          const look = lineIcon(row.model);
          return <ModelCard key={row.id} selected={configuredCall === row.id} icon={look.icon} tile={look.tile}
            title={<>{row.label || row.model} <Tag tone="ok">可用</Tag>{configuredCall === row.id && <Tag tone="warn">当前</Tag>}{tag && <Tag tone={tag.tone}>{tag.text}</Tag>}</>}
            subtitle={row.model === "doubao-seed-duplex-1.2.6.1" ? "纯语音对话 · 豆包官方音色" : row.model === "moss-vl-realtime-1.0" ? "纯语音 · 机器人思考后由 MOSS 说出" : row.model === "doubao-seed-realtime-1.0" ? "实时看摄像头或桌面画面并语音对话 · 与 Seeduplex 共用角色档案" : row.model}
            detail={priceOfRow(row)} titleAttr={priceOfRow(row) || row.model}
            onClick={() => void saveCapability("call", row.id)} dataAttr="data-ai-voice-line" dataValue={row.id} />;
        })}
      </div>
      {unavailableCallCount > 0 && (
        <details className="mt-3.5 overflow-hidden rounded-xl border border-hairline/50 bg-app/30">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 px-3 py-2 text-[12px] text-ink-tertiary [&::-webkit-details-marker]:hidden">＋ 暂不可用（{unavailableCallCount}）· 协议未接入，仅展示原因</summary>
          <div className="flex flex-col gap-1.5 border-t border-hairline/40 px-3 py-2">
            {callRows.filter((row) => row.available === false).map((row) => (
              <div key={row.id} data-ai-voice-line-unavailable={row.id} className="text-[11.5px] leading-[1.65] text-ink-tertiary">
                <span className="font-medium text-ink-secondary">{row.label || row.model}</span> — {row.availabilityReason || row.reason || "当前客户端不可用"}
              </div>
            ))}
          </div>
        </details>
      )}
      {callRows.length === 0 && <p className="mt-3 text-[12px] text-ink-tertiary">{catalog ? "网关当前没有发布实时线路模型。" : "正在读取模型目录…"}</p>}
    </>
  ), <><span className="inline-flex items-center gap-1"><span className="size-1.5 rounded-full bg-success" />固定当前线路或自动适配</span></>);

  const role = sectionCard("role", "角色与音色", "角色和音色跟随当前选中的线路；不再把两条固定音轨并排当配置。", (
    <>
      <div data-ai-voice-role-context className="mb-3.5 flex gap-2 rounded-xl border border-accent-border/25 bg-accent/[0.07] px-3 py-2.5 text-[12px] leading-[1.65] text-ink-secondary">
        <span className="text-accent-text">ⓘ</span>
        <div>正在为 <b className="font-semibold text-ink">{lineLabel}</b> 配置 · 另一条线路（MOSS）的角色互不影响，切线路自动加载对应档案。SeedRealtime 与 Seeduplex 共用豆包官方音色与角色档案。</div>
      </div>
      <div className="grid items-start gap-3.5 lg:grid-cols-[minmax(0,1.35fr)_minmax(280px,0.85fr)]">
        <div className="rounded-[14px] border border-hairline/40 bg-gradient-to-br from-raised/70 to-card p-3.5">
          <RoleSection bot={bot} live={live} draft={draft} onTrackChange={updateTrack} currentOnly />
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          <VoiceSection live={live} draft={draft} onTrackChange={updateTrack} currentOnly />
        </div>
      </div>
    </>
  ), <><span className="inline-flex items-center gap-1.5"><span className="size-1.5 rounded-full bg-accent" />当前：{lineLabel}</span></>);

  const desk = sectionCard("desk", "桌面控制", "先决定能不能代操作，再选负责规划的行动模型。", (
    <>
      <div className="rounded-[14px] border border-hairline/40 bg-gradient-to-br from-raised/70 to-card px-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-hairline/40 py-3">
          <div className="min-w-0 flex-1 basis-56">
            <div className="text-[13px] font-medium text-ink">允许实时语音助手在通话中代为操作</div>
            <div className="mt-1 text-[11.5px] leading-[1.65] text-ink-tertiary">关闭后语音模型不会拿到任何操作工具；手动鼠标快通道也不可用。</div>
          </div>
          <Switch data-ai-voice-allow-actions checked={draft.allowCallActions} disabled={saving} aria-label="允许实时语音助手在通话中代为操作" onClick={() => setAllowCallActions(!draft.allowCallActions)} />
        </div>
        <div className="flex flex-wrap items-start justify-between gap-3 py-3">
          <div className="min-w-0 flex-1 basis-56">
            <div className="text-[13px] font-medium text-ink">启用独立行动模型</div>
            <div className="mt-1 text-[11.5px] leading-[1.65] text-ink-tertiary">开启后，通话里的电脑/复杂任务由下方选中的行动模型规划；关闭则沿用机器人自己的模型。</div>
          </div>
          <Switch data-ai-voice-action-enabled checked={actionBrainEnabled} disabled={saving} aria-label="启用独立行动模型" onClick={() => setActionBrainEnabled((on) => !on)} />
        </div>
      </div>
      <div className="mb-1.5 mt-4 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.05em] text-ink-tertiary">
        <span className="h-[11px] w-[3px] rounded-sm bg-gradient-to-b from-accent to-[#8a6cff]" />行动模型 · {actionModels.filter((m) => m.available).length} 个可用（负责在电脑上规划并调用工具）
      </div>
      {modelCards(actionModels.map((m) => ({
        id: `mb:${m.model}`, model: m.model, label: m.label || m.model, provider: "", operation: "chat" as const,
        available: m.available, ...(m.price ? { price: m.price } : {}), ...(m.reason ? { availabilityReason: m.reason } : {}),
      })), "action")}
      <p className="mt-2.5 text-[11.5px] leading-[1.65] text-ink-tertiary">这里只影响“语音助手把任务交给机器人”的那一轮规划；直接鼠标手势不经过行动模型。当前生效：{currentAction}{actionBrainEnabled ? "" : "（行动模型开关关闭）"}。</p>
    </>
  ), <>{actionBrainEnabled ? <Tag tone="ok">已启用</Tag> : <Tag tone="warn">当前未启用</Tag>}</>);

  const speech = sectionCard("speech", "朗读与转写", "AI 语音里集中管理 TTS/ASR，与 AI 设置里的模型能力保持同一份数据。", (
    <>
      <div className="mb-1.5 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.05em] text-ink-tertiary">
        <span className="h-[11px] w-[3px] rounded-sm bg-gradient-to-b from-accent to-[#8a6cff]" />朗读（TTS）· {ttsRows.filter((row) => row.available !== false).length} 个可用
      </div>
      <ModelCard selected={!configuredTts} icon="★" tile="text-[#9db9ff] from-accent/20 to-accent/5" title={<>自动适配 <Tag tone="blue">推荐</Tag></>} subtitle="按网关优先级自动选择可用朗读模型"
        onClick={() => void saveCapability("tts", null)} dataAttr="data-ai-voice-tts" dataValue="auto" />
      <div className="mt-2.5">{modelCards(ttsRows, "tts")}</div>
      <div className="mt-3.5 rounded-[14px] border border-hairline/40 bg-gradient-to-br from-raised/60 to-card p-3.5">
        <ReadSection bot={bot} live={live} draft={draft} onReadTypedReplies={setReadTypedReplies} onBotPatch={(next) => dispatch({ type: "updateBot", botId: bot.id, patch: next })} />
      </div>
      <div className="mb-1.5 mt-5 flex items-center gap-2 border-t border-hairline/40 pt-4 text-[11px] font-semibold uppercase tracking-[0.05em] text-ink-tertiary">
        <span className="h-[11px] w-[3px] rounded-sm bg-gradient-to-b from-accent to-[#8a6cff]" />语音输入 / 录音转写（ASR）· {asrRows.filter((row) => row.available !== false).length} 个可用
      </div>
      <ModelCard selected={!configuredAsr} icon="★" tile="text-[#9db9ff] from-accent/20 to-accent/5" title={<>自动适配 <Tag tone="blue">推荐</Tag></>} subtitle="按网关优先级自动选择可用转写模型"
        onClick={() => void saveCapability("asr", null)} dataAttr="data-ai-voice-asr" dataValue="auto" />
      <div className="mt-2.5">{modelCards(asrRows, "asr")}</div>
      <p className="mt-2.5 text-[11.5px] leading-[1.65] text-ink-tertiary">已下线的旧 volc.* 转写条目不再显示；TTS/ASR 模型列表与网关当前可执行目录保持一致。</p>
    </>
  ), <span>点击模型卡片立即保存</span>);

  const adv = sectionCard("adv", "高级", "近场降噪、音量、通话记忆、忙时插话与自动挂断；不常用但保留完整能力。", (
    <BasicSection live={live} draft={draft} onMemory={updateMemory} onAllowCallActions={setAllowCallActions} onCallFollowUp={setCallFollowUp} onIdleMinutes={setIdleMinutes} showPermissions={false} />
  ));

  const bodies: Record<SectionId, React.ReactNode> = { overview, line, role, desk, speech, adv };
  const navCounts: Partial<Record<SectionId, number>> = { line: availableCallCount || undefined, desk: actionModels.filter((m) => m.available).length || undefined, speech: (ttsRows.length + asrRows.length) || undefined };

  return (
    <div data-ai-voice-page data-ai-voice-bot-id={bot.id} className="mx-auto flex w-full max-w-[1240px] flex-col gap-3.5 text-ink">
      <header className={cn("relative overflow-hidden rounded-[20px] border border-hairline/60 bg-gradient-to-br from-accent/[0.12] via-[#8a6cff]/[0.05] to-transparent px-4 py-4 shadow-[0_18px_50px_rgba(0,0,0,.16)] sm:px-5")}>
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(420px_120px_at_10%_0,rgba(91,140,255,.22),transparent_70%)]" />
        <div className="relative flex flex-wrap items-center gap-x-3.5 gap-y-2">
          <div className="mr-1 flex items-center gap-2.5">
            <span className="grid size-[34px] place-items-center rounded-[11px] bg-gradient-to-br from-accent to-[#8a6cff] text-white shadow-[0_6px_18px_rgba(91,140,255,.35)]"><AudioLines size={18} aria-hidden="true" /></span>
            <h1 className="m-0 text-[19px] font-semibold tracking-[0.01em] text-ink">{t("settings.section.aiVoice")}</h1>
          </div>
          <label htmlFor="ai-voice-bot" className="text-[12px] text-ink-tertiary">{t("call.aiVoice.bot")}</label>
          <Select id="ai-voice-bot" data-ai-voice-bot value={bot.id} onChange={(event) => onPickBot(event.target.value)}
            aria-label={t("call.aiVoice.bot")} size="sm" className="max-w-[180px] min-w-[110px] font-medium">
            {bots.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}
          </Select>
          <span className="min-w-0 flex-1 truncate text-[11.5px] text-ink-tertiary" title={t("call.aiVoice.botHint")}>{t("call.aiVoice.botHint")}</span>
        </div>
        <div className="relative mt-3 flex flex-wrap items-center gap-2">
          {[
            { key: "line", dot: "bg-success shadow-[0_0_0_3px_rgba(69,211,154,.13)]", label: "通话", value: lineLabel },
            { key: "voice", dot: "bg-accent shadow-[0_0_0_3px_rgba(91,140,255,.16)]", label: "音色", value: voiceLabel },
            { key: "action", dot: actionBrainEnabled ? "bg-success" : "bg-ink-tertiary", label: "桌面控制", value: actionBrainEnabled ? currentAction : "已关闭" },
            { key: "speech", dot: "bg-accent shadow-[0_0_0_3px_rgba(91,140,255,.16)]", label: "朗读", value: currentTts },
            { key: "asr", dot: "bg-accent shadow-[0_0_0_3px_rgba(91,140,255,.16)]", label: "转写", value: transcribeModel },
          ].map((chip) => (
            <span key={chip.key} data-ai-voice-status={chip.key} className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-hairline/50 bg-app/50 px-2.5 py-1 text-[11.5px] text-ink-secondary backdrop-blur-sm">
              <span className={cn("size-[7px] shrink-0 rounded-full", chip.dot)} />
              {chip.label} <b className="truncate font-semibold text-ink">{chip.value}</b>
            </span>
          ))}
        </div>
      </header>

      <nav data-ai-voice-nav aria-label="AI语音栏目" className="flex gap-1 overflow-x-auto rounded-2xl border border-hairline/50 bg-card/80 p-1.5 backdrop-blur-sm">
        {NAV.map(({ id, label, Icon }) => (
          <button key={id} type="button" data-ai-voice-nav-item={id} aria-current={section === id ? "page" : undefined}
            onClick={() => setSection(id)}
            className={cn("flex min-w-max flex-1 items-center justify-center gap-1.5 rounded-[10px] px-3 py-2 text-[13px] font-medium transition-all",
              section === id ? "bg-gradient-to-br from-accent/30 to-[#8a6cff]/20 text-white shadow-[inset_0_0_0_1px_rgba(131,160,255,.38)]"
                : "text-ink-secondary hover:bg-raised hover:text-ink")}>
            <Icon size={15} aria-hidden="true" className={section === id ? "text-[#cdd9ff]" : "text-ink-tertiary"} />
            {label}
            {navCounts[id] !== undefined && <span className={cn("rounded-full px-1.5 text-[10.5px] font-medium", section === id ? "bg-white/15 text-white" : "bg-raised text-ink-tertiary")}>{navCounts[id]}</span>}
          </button>
        ))}
      </nav>

      <main className="flex min-w-0 flex-col gap-3">
        {bodies[section]}
        {(error || notice) && (
          <div role={error ? "alert" : "status"} data-ai-voice-notice className={cn("flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-[12px]", error ? "border-danger/30 bg-danger/10 text-danger" : "border-hairline/50 bg-raised text-ink-secondary")}>
            {error ? <CircleAlert size={14} aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}
            {error ?? notice}
          </div>
        )}
        <div className="sticky bottom-2 z-10 flex flex-wrap items-center gap-2.5 rounded-[14px] border border-hairline/60 bg-card/90 px-3 py-2.5 shadow-[0_12px_32px_rgba(0,0,0,.24)] backdrop-blur-md">
          <span className="min-w-[200px] flex-1 text-[11.5px] leading-[1.55] text-ink-tertiary"><b className="font-semibold text-ink-secondary">模型能力</b>点卡片立即保存；<b className="font-semibold text-ink-secondary">角色、音色、记忆、桌面控制开关/模型</b>点右侧保存后统一写入当前机器人。</span>
          {saved && <span data-call-role-saved className="text-[12px] font-medium text-success">{t("common.saved")}</span>}
          <button type="button" data-ai-voice-cancel disabled={saving} onClick={onReset} className="rounded-[10px] px-4 py-2 text-[13px] font-medium text-ink-secondary transition-colors hover:bg-raised hover:text-ink disabled:opacity-40">{t("common.cancel")}</button>
          <button type="button" data-call-role-save data-ai-voice-save disabled={saving} onClick={() => void save()}
            className="rounded-[10px] border-0 bg-gradient-to-br from-accent to-[#8a6cff] px-4.5 py-2 text-[13px] font-semibold text-white shadow-[0_8px_22px_rgba(91,140,255,.3)] transition hover:brightness-110 disabled:opacity-50">
            {saving ? t("call.role.saving") : "保存当前机器人设置"}
          </button>
        </div>
      </main>
    </div>
  );
}

/** Settings → AI → AI voice (and the Simple-mode page): bot picker + the redesigned sectioned editor. */
export function AiVoicePage({ embedded = false }: { embedded?: boolean } = {}) {
  const { state } = useStore();
  const bots = state.bots ?? [];
  const fallback = bots.find((candidate) => candidate.id === state.selectedId) ?? bots[0];
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const bot = (pickedId ? bots.find((candidate) => candidate.id === pickedId) : undefined) ?? fallback;
  const rootClass = embedded ? "flex min-w-0 flex-col gap-3 text-ink" : "mx-auto flex w-full max-w-[1240px] flex-col gap-4 px-4 py-6 text-ink sm:px-8";

  if (!bot) {
    return (
      <div data-ai-voice-page className={rootClass}>
        <div data-ai-voice-empty className="rounded-2xl border border-hairline/50 bg-card/60 px-5 py-6">
          <div className="text-[14px] font-semibold text-ink">{t("call.aiVoice.emptyTitle")}</div>
          <p className="mt-1.5 max-w-xl text-[12.5px] leading-6 text-ink-secondary">{t("call.aiVoice.emptyBody")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className={rootClass}>
      <AiVoiceEditor key={`${bot.id}:${revision}`} bot={bot} bots={bots}
        onPickBot={(id) => setPickedId(id)} onReset={() => setRevision((current) => current + 1)} />
    </div>
  );
}
