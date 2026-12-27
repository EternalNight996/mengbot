import { useEffect, useState } from "react";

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
const NAV: ReadonlyArray<{ id: SectionId; label: string; icon: string }> = [
  { id: "overview", label: "总览", icon: "◉" },
  { id: "line", label: "通话线路", icon: "☎" },
  { id: "role", label: "角色与音色", icon: "◐" },
  { id: "desk", label: "桌面控制", icon: "▣" },
  { id: "speech", label: "朗读与转写", icon: "♫" },
  { id: "adv", label: "高级", icon: "⚙" },
];

const CARD = "rounded-2xl border border-hairline/50 bg-card";
const MODEL_BASE = "flex w-full items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50";
const MODEL_ON = "border-accent bg-accent/10";
const MODEL_OFF = "border-hairline/50 bg-card/60 hover:bg-raised";

function Tag({ children, tone = "plain" }: { children: React.ReactNode; tone?: "plain" | "ok" | "blue" | "warn" }) {
  return <span className={cn(
    "inline-flex shrink-0 items-center rounded-full border px-1.5 py-0 text-[10px] font-medium leading-4",
    tone === "ok" ? "border-success/30 bg-success/10 text-success"
      : tone === "blue" ? "border-accent-border/50 bg-accent/10 text-accent-text"
        : tone === "warn" ? "border-warning/30 bg-warning/10 text-warning"
          : "border-hairline/60 bg-raised text-ink-tertiary",
  )}>{children}</span>;
}

function ModelCard({ selected, disabled, icon, title, subtitle, detail, titleAttr, onClick, dataAttr, dataValue }: {
  selected: boolean;
  disabled?: boolean;
  icon: string;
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
      <span className={cn("mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border", selected ? "border-accent" : "border-ink-tertiary")}>
        {selected && <span className="size-2 rounded-full bg-accent" />}
      </span>
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-raised text-[11px] font-semibold text-ink-secondary">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-1.5 text-[13px] font-semibold text-ink">{title}</span>
        {subtitle && <span className="mt-0.5 block text-[11.5px] leading-4 text-ink-secondary">{subtitle}</span>}
        {detail && <span className="mt-0.5 block text-[10.5px] leading-4 text-ink-tertiary">{detail}</span>}
      </span>
    </button>
  );
}

function lineIcon(model: string): string {
  if (/seed-realtime/i.test(model)) return "AV";
  if (/duplex|realtime/i.test(model)) return "豆";
  if (/moss/i.test(model)) return "M";
  if (/qwen/i.test(model)) return "Q";
  return "线";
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
  const actionModels = live.actionBrain?.models ?? [];
  const currentAction = actionBrainPick || live.actionBrain?.model || "—";
  const callBroken = Boolean(configuredCall && callRows.length > 0 && !callRows.some((row) => row.id === configuredCall && row.available !== false));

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

  const sectionCard = (id: SectionId, title: string, hint: string, body: React.ReactNode) => (
    <section data-ai-voice-section={id} className={cn(CARD, "p-4 sm:p-5")}>
      <h2 className="text-[16px] font-semibold text-ink">{title}</h2>
      <p className="mt-0.5 mb-3 text-[12px] leading-5 text-ink-secondary">{hint}</p>
      {body}
    </section>
  );

  const modelCards = (rows: AiCatalogModel[], kind: "tts" | "asr" | "action") => (
    <div className="grid gap-2 sm:grid-cols-2">
      {rows.map((row) => {
        const unavailable = row.available === false;
        const selected = kind === "action" ? actionBrainPick === row.model : (kind === "tts" ? configuredTts === row.id : configuredAsr === row.id);
        const reason = row.availabilityReason || row.reason || "";
        const price = priceOfRow(row);
        return (
          <ModelCard key={row.id} selected={selected} disabled={unavailable || savingCap !== null}
            icon={kind === "action" ? (/qwen/i.test(row.model) ? "Q" : "豆") : (kind === "tts" ? "♫" : "🎙")}
            title={<>{row.label || row.model}{unavailable && <Tag tone="warn">不可用</Tag>}</>}
            subtitle={kind === "action"
              ? (row.model === "qwen4-35b-a3b" ? "兼容实验项 · 网关未标注桌面控制" : "网关官方标注：桌面控制模型")
              : unavailable ? reason : (kind === "tts" ? price || "语音合成" : "语音输入 / 录音转写")}
            detail={kind === "action" ? row.model : price && !unavailable && kind === "tts" ? row.model : undefined}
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
    <section data-ai-voice-section="overview" className={cn(CARD, "p-4 sm:p-5")}>
      <h2 className="text-[16px] font-semibold text-ink">总览</h2>
      <p className="mt-0.5 mb-3 text-[12px] leading-5 text-ink-secondary">这通电话实际会用什么，一眼看完；点左侧栏目进入设置。</p>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { k: "通话线路", v: lineLabel, s: configuredCall ? "固定线路" : "自动适配（按网关优先级）" },
          { k: "当前音色", v: voiceLabel, s: activeTrack === "moss" ? "MOSS 音色" : "豆包官方音色" },
          { k: "桌面控制", v: currentAction, s: actionBrainEnabled ? (draft.allowCallActions ? "已允许代为操作" : "已关闭代为操作") : "行动模型已关闭" },
          { k: "朗读 / 转写", v: currentTts, s: `转写：${state.config?.transcribe?.model ?? "自动适配"}` },
        ].map((item) => (
          <div key={item.k} data-ai-voice-overview-card={item.k} className="rounded-xl border border-hairline/40 bg-raised/60 px-3 py-2.5">
            <div className="text-[11px] text-ink-tertiary">{item.k}</div>
            <div className="mt-0.5 truncate text-[13px] font-semibold text-ink" title={item.v}>{item.v}</div>
            <div className="mt-0.5 truncate text-[11px] text-ink-secondary" title={item.s}>{item.s}</div>
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-ink-tertiary">
        <Tag tone={catalog ? "ok" : "plain"}>{catalog ? "模型目录已同步" : "模型目录加载中"}</Tag>
        <span>模型列表来自网关当前目录；能力选择立即保存，角色/音色点底部「保存当前机器人设置」。</span>
      </div>
    </section>
  );

  const line = sectionCard("line", "通话线路", "只选“接电话的实时线路”。卡片按网关当前可用模型动态生成，不再写死两条。", (
    <>
      {callBroken && (
        <div data-ai-voice-line-warning className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-[12px] leading-5 text-ink">
          <span className="min-w-0 flex-1">你保存的通话模型（{configuredCall}）目前不在可用列表或已不可用；选“自动适配”或下方可用线路即可修复，不会自动替你换线路。</span>
          <button type="button" className="ui-button shrink-0" disabled={savingCap !== null} onClick={() => void saveCapability("call", null)}>改回自动</button>
        </div>
      )}
      <div className="mb-1 text-[11px] font-medium text-ink-tertiary">推荐</div>
      <ModelCard selected={!configuredCall} icon="★" title={<>自动适配 <Tag tone="blue">推荐</Tag></>}
        subtitle="按网关优先级自动选择可用实时线路" titleAttr="自动适配"
        onClick={() => void saveCapability("call", null)} dataAttr="data-ai-voice-line" dataValue="auto" />
      <div className="mb-1 mt-3 text-[11px] font-medium text-ink-tertiary">当前可用 · {callRows.filter((row) => row.available !== false).length}</div>
      <div className="grid gap-2 sm:grid-cols-2">
        {callRows.filter((row) => row.available !== false).map((row) => {
          const tag = lineTag(row);
          return <ModelCard key={row.id} selected={configuredCall === row.id} icon={lineIcon(row.model)}
            title={<>{row.label || row.model} <Tag tone="ok">可用</Tag>{configuredCall === row.id && <Tag tone="warn">当前</Tag>}{tag && <Tag tone={tag.tone}>{tag.text}</Tag>}</>}
            subtitle={row.model} detail={priceOfRow(row)} titleAttr={priceOfRow(row) || row.model}
            onClick={() => void saveCapability("call", row.id)} dataAttr="data-ai-voice-line" dataValue={row.id} />;
        })}
      </div>
      {callRows.some((row) => row.available === false) && (
        <details className="mt-3 rounded-xl border border-hairline/40 bg-raised/40 px-3 py-2">
          <summary className="cursor-pointer text-[12px] text-ink-tertiary">暂不可用（{callRows.filter((row) => row.available === false).length}）· 协议未接入，仅展示原因</summary>
          <div className="mt-2 flex flex-col gap-1.5">
            {callRows.filter((row) => row.available === false).map((row) => (
              <div key={row.id} data-ai-voice-line-unavailable={row.id} className="text-[11.5px] leading-4 text-ink-tertiary">
                <span className="text-ink-secondary">{row.label || row.model}</span> — {row.availabilityReason || row.reason || "当前客户端不可用"}
              </div>
            ))}
          </div>
        </details>
      )}
      {callRows.length === 0 && <p className="mt-2 text-[12px] text-ink-tertiary">{catalog ? "网关当前没有发布实时线路模型。" : "正在读取模型目录…"}</p>}
    </>
  ));

  const role = sectionCard("role", "角色与音色", "角色和音色跟随当前选中的线路；不再把两条固定音轨并排当配置。", (
    <>
      <div data-ai-voice-role-context className="mb-3 rounded-xl border border-accent-border/40 bg-accent/[0.06] px-3 py-2 text-[12px] leading-5 text-ink-secondary">
        正在为 <b className="text-ink">{lineLabel}</b> 配置 · 另一条线路的角色互不影响；切换线路自动加载对应配置。SeedRealtime 与 Seeduplex 共用豆包官方音色与角色档案。
      </div>
      <div className="flex flex-col gap-4">
        <RoleSection bot={bot} live={live} draft={draft} onTrackChange={updateTrack} currentOnly />
        <VoiceSection live={live} draft={draft} onTrackChange={updateTrack} currentOnly />
      </div>
    </>
  ));

  const desk = sectionCard("desk", "桌面控制", "先决定能不能代操作，再选负责规划的行动模型。", (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-hairline/40 pb-3">
        <div className="min-w-0 flex-1 basis-56">
          <div className="text-[13px] font-medium text-ink">允许实时语音助手在通话中代为操作</div>
          <div className="mt-1 text-[11.5px] leading-5 text-ink-tertiary">关闭后语音模型不会拿到任何操作工具；手动鼠标快通道也不可用。</div>
        </div>
        <Switch data-ai-voice-allow-actions checked={draft.allowCallActions} disabled={saving} aria-label="允许实时语音助手在通话中代为操作" onClick={() => setAllowCallActions(!draft.allowCallActions)} />
      </div>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-hairline/40 py-3">
        <div className="min-w-0 flex-1 basis-56">
          <div className="text-[13px] font-medium text-ink">启用独立行动模型</div>
          <div className="mt-1 text-[11.5px] leading-5 text-ink-tertiary">开启后，通话里的电脑/复杂任务由下方选中的行动模型规划；关闭则沿用机器人自己的模型。</div>
        </div>
        <Switch data-ai-voice-action-enabled checked={actionBrainEnabled} disabled={saving} aria-label="启用独立行动模型" onClick={() => setActionBrainEnabled((on) => !on)} />
      </div>
      <div className="mb-1 mt-3 text-[11px] font-medium text-ink-tertiary">行动模型 · {actionModels.filter((m) => m.available).length} 个可用（负责在电脑上规划并调用工具）</div>
      {modelCards(actionModels.map((m) => ({
        id: `mb:${m.model}`, model: m.model, label: m.label || m.model, provider: "", operation: "chat" as const,
        available: m.available, ...(m.price ? { price: m.price } : {}), ...(m.reason ? { availabilityReason: m.reason } : {}),
      })), "action")}
      <p className="mt-2 text-[11px] leading-4 text-ink-tertiary">这里只影响“语音助手把任务交给机器人”的那一轮规划；直接鼠标手势不经过行动模型。当前生效：{currentAction}。</p>
    </>
  ));

  const speech = sectionCard("speech", "朗读与转写", "AI 语音里集中管理 TTS/ASR，和 AI 设置里的模型能力保持同一份数据。", (
    <>
      <h3 className="text-[13px] font-semibold text-ink">朗读（TTS）</h3>
      <div className="mb-1 mt-2 text-[11px] font-medium text-ink-tertiary">模型 · {ttsRows.filter((row) => row.available !== false).length} 个可用</div>
      <ModelCard selected={!configuredTts} icon="★" title={<>自动适配 <Tag tone="blue">推荐</Tag></>} subtitle="按网关优先级自动选择可用朗读模型"
        onClick={() => void saveCapability("tts", null)} dataAttr="data-ai-voice-tts" dataValue="auto" />
      <div className="mt-2">{modelCards(ttsRows, "tts")}</div>
      <div className="mt-4">
        <ReadSection bot={bot} live={live} draft={draft} onReadTypedReplies={setReadTypedReplies} onBotPatch={(next) => dispatch({ type: "updateBot", botId: bot.id, patch: next })} />
      </div>
      <div className="mt-5 border-t border-hairline/40 pt-4">
        <h3 className="text-[13px] font-semibold text-ink">语音输入 / 录音转写（ASR）</h3>
        <div className="mb-1 mt-2 text-[11px] font-medium text-ink-tertiary">模型 · {asrRows.filter((row) => row.available !== false).length} 个可用</div>
        <ModelCard selected={!configuredAsr} icon="★" title={<>自动适配 <Tag tone="blue">推荐</Tag></>} subtitle="按网关优先级自动选择可用转写模型"
          onClick={() => void saveCapability("asr", null)} dataAttr="data-ai-voice-asr" dataValue="auto" />
        <div className="mt-2">{modelCards(asrRows, "asr")}</div>
        <p className="mt-2 text-[11px] leading-4 text-ink-tertiary">旧 volc.* 转写条目属于网关已不在可执行目录中的下线项，不再展示。</p>
      </div>
    </>
  ));

  const adv = sectionCard("adv", "高级", "保留现有能力：近场降噪、音量、记忆、忙时插话与自动挂断设置。", (
    <BasicSection live={live} draft={draft} onMemory={updateMemory} onAllowCallActions={setAllowCallActions} onCallFollowUp={setCallFollowUp} onIdleMinutes={setIdleMinutes} showPermissions={false} />
  ));

  const bodies: Record<SectionId, React.ReactNode> = { overview, line, role, desk, speech, adv };

  return (
    <div data-ai-voice-page data-ai-voice-bot-id={bot.id} className="mx-auto flex w-full max-w-[1240px] flex-col gap-4 text-ink">
      <header className={cn(CARD, "flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3")}>
        <h1 className="text-[18px] font-semibold text-ink">{t("settings.section.aiVoice")} <span className="ml-1 rounded-full border border-warning/30 bg-warning/10 px-2 py-0.5 text-[10px] font-medium text-warning">改版</span></h1>
        <label htmlFor="ai-voice-bot" className="text-[12px] font-medium text-ink-secondary">{t("call.aiVoice.bot")}</label>
        <Select id="ai-voice-bot" data-ai-voice-bot value={bot.id} onChange={(event) => onPickBot(event.target.value)}
          aria-label={t("call.aiVoice.bot")} size="sm" className="max-w-[180px] min-w-[110px]">
          {bots.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}
        </Select>
        <span className="min-w-0 flex-1 truncate text-[11px] text-ink-tertiary" title={t("call.aiVoice.botHint")}>{t("call.aiVoice.botHint")}</span>
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span data-ai-voice-status="line" className="rounded-full border border-hairline/50 bg-raised px-2 py-0.5 text-[11px] text-ink-secondary">通话 <b className="font-semibold text-ink">{lineLabel}</b></span>
          <span data-ai-voice-status="voice" className="rounded-full border border-hairline/50 bg-raised px-2 py-0.5 text-[11px] text-ink-secondary">音色 <b className="font-semibold text-ink">{voiceLabel}</b></span>
          <span data-ai-voice-status="action" className="rounded-full border border-hairline/50 bg-raised px-2 py-0.5 text-[11px] text-ink-secondary">桌面控制 <b className="font-semibold text-ink">{actionBrainEnabled ? currentAction : "已关闭"}</b></span>
          <span data-ai-voice-status="speech" className="rounded-full border border-hairline/50 bg-raised px-2 py-0.5 text-[11px] text-ink-secondary">朗读 <b className="font-semibold text-ink">{currentTts}</b></span>
        </div>
      </header>

      <div className="grid gap-4 lg:grid-cols-[190px_minmax(0,1fr)]">
        <nav data-ai-voice-nav className="flex h-max flex-row gap-1 overflow-x-auto rounded-2xl border border-hairline/50 bg-card p-2 lg:sticky lg:top-2 lg:flex-col">
          {NAV.map((item) => (
            <button key={item.id} type="button" data-ai-voice-nav-item={item.id} aria-current={section === item.id ? "page" : undefined}
              onClick={() => setSection(item.id)}
              className={cn("flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-left text-[13px] transition-colors",
                section === item.id ? "bg-accent/10 text-ink shadow-[inset_2px_0_0_var(--accent)]" : "text-ink-secondary hover:bg-raised")}>
              <span aria-hidden="true" className="text-ink-tertiary">{item.icon}</span>{item.label}
            </button>
          ))}
        </nav>
        <main className="flex min-w-0 flex-col gap-3">
          {bodies[section]}
          {(error || notice) && (
            <div role={error ? "alert" : "status"} data-ai-voice-notice className={cn("rounded-lg border px-3 py-2 text-[12px]", error ? "border-danger/30 bg-danger/10 text-danger" : "border-hairline/50 bg-raised text-ink-secondary")}>
              {error ?? notice}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {saved && <span data-call-role-saved className="mr-auto text-[12px] font-medium text-success">{t("common.saved")}</span>}
            <button type="button" data-ai-voice-cancel disabled={saving} onClick={onReset} className="ui-button">{t("common.cancel")}</button>
            <button type="button" data-call-role-save data-ai-voice-save disabled={saving} onClick={() => void save()} className="ui-button-primary">{saving ? t("call.role.saving") : "保存当前机器人设置"}</button>
          </div>
        </main>
      </div>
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
