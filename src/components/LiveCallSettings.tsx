import { useCallback, useId, useState } from "react";

import { LIVE_VOICE_OPTIONS } from "../../shared/live-call";
import { domesticLiveProvider } from "../../shared/live-providers";
import { t } from "@/lib/i18n";
import { liveDisclosure } from "@/lib/call-mode";
import { useSpeechRouting } from "@/lib/speech-routing";
import { api, useStore, type ConfigStatus } from "@/state/store";
import type { LiveSettings } from "../../shared/wire";
import { LiveKeySetup } from "./LiveKeySetup";
import { LiveProviderSettings } from "./LiveProviderSettings";
import { KeysLink } from "./keys/KeysLink";
import { Select } from "./Select";

const IDLE_CHOICES = [1, 2, 3, 5, 10, 15, 30, 60];

export function LiveCallSettings({ onClose }: { onClose: () => void }) {
  const { state, dispatch } = useStore();
  const live: LiveSettings = state.config?.live ?? { configured: false, voice: "", readTypedReplies: true, idleMinutes: 5 };
  const [saving, setSaving] = useState(false);
  const [changingKey, setChangingKey] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const typedHintId = useId();
  const cameraHintId = useId();
  const actionBrainHintId = useId();
  // Stable, so this callback ref runs once when the popover mounts, not on every save.
  const focusOnOpen = useCallback((dialog: HTMLDivElement | null) => {
    dialog?.querySelector<HTMLElement>("select, input, button")?.focus();
  }, []);
  const routing = useSpeechRouting(state.config);
  const azure = live.provider === "azure";
  const domestic = domesticLiveProvider(live.provider);
  // The MengBot aggregate is catalogue-driven: the line it resolved (Seeduplex today, MOSS as fallback) names the
  // voices this call accepts. Static provider voices stay for vendor-direct providers.
  const catalogVoices = domestic?.id === "mengbot" && live.activeVoice ? live.activeVoice.voices : [];
  const voices = catalogVoices.length > 0 ? catalogVoices : domestic && domestic.voices.length > 0 ? domestic.voices : LIVE_VOICE_OPTIONS;
  const voice = live.voice || (voices[0]?.id ?? (domestic ? domestic.model : "marin"));
  const known = voices.some((option) => option.id === voice);
  // The directory's own price sentence for the resolved model (tokens for Seeduplex, per-minute tiers for MOSS).
  const directoryPrice = routing.call?.price?.trim();
  // Camera mode: off by default. Only an aggregate call on an available SeedRealtime line can turn it on.
  const camera = live.camera;
  const cameraOn = live.cameraMode === true;
  const cameraAggregate = live.provider === "mengbot";
  const cameraAvailable = camera?.available === true;
  const cameraUsable = cameraAggregate && cameraAvailable;
  const cameraPrice = camera?.price?.trim();
  // Action brain (default auto): Seed2.2 from the aggregate directory; its own status is unavailable when it cannot run.
  const actionBrain = live.actionBrain;
  const actionBrainOn = actionBrain?.mode !== "off";
  const actionBrainPrice = actionBrain?.price?.trim();
  const actionBrainModels = actionBrain?.models ?? [];
  const useCases = live.useCases ?? [];

  const save = async (patch: Partial<Pick<LiveSettings, "voice" | "readTypedReplies" | "idleMinutes" | "cameraMode">> & { actionBrain?: "auto" | "off"; actionBrainModel?: string }) => {
    setSaving(true);
    setError(null);
    try {
      const body = await api<{ live: LiveSettings }>("/api/live/settings", { method: "PATCH", body: JSON.stringify(patch) });
      if (state.config) dispatch({ type: "configStatus", config: { ...state.config, live: body.live } });
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : String(saveError));
    } finally {
      setSaving(false);
    }
  };

  const removeKey = async () => {
    setSaving(true);
    setError(null);
    try {
      const status: ConfigStatus = window.ogb?.setCredential
        ? await window.ogb.setCredential(live.provider === "volcengine" ? "volcengineLiveKey" : "openaiLiveKey", "")
        : await api("/api/config", { method: "PUT", body: JSON.stringify({ live: live.provider === "volcengine" ? { volcengineKey: "" } : { key: "" } }) });
      dispatch({ type: "configStatus", config: status });
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : String(removeError));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      ref={focusOnOpen}
      role="dialog"
      tabIndex={-1}
      aria-label={t("call.live.settings")}
      className="flex w-[300px] max-w-[90vw] flex-col gap-3 rounded-xl border border-hairline bg-panel p-3 text-[13px] text-ink shadow-lg"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        onClose();
      }}
    >
      <LiveProviderSettings />
      <label className="flex items-center justify-between gap-2">
        <span className="text-ink-secondary">{t("call.live.voice")}</span>
        <Select
          size="sm"
          value={voice}
          disabled={saving}
          onChange={(event) => void save({ voice: event.target.value })}
        >
          {!known && voice && <option value={voice}>{voice}</option>}
          {voices.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
        </Select>
      </label>
      <div className="-mt-2 text-[12px] text-ink-tertiary">{t("call.live.voiceNext")}</div>
      <label className="flex items-center justify-between gap-2">
        <span className="text-ink-secondary">{t("call.live.readTyped")}</span>
        <input
          type="checkbox"
          checked={live.readTypedReplies}
          disabled={saving}
          aria-describedby={typedHintId}
          onChange={(event) => void save({ readTypedReplies: event.target.checked })}
        />
      </label>
      <div id={typedHintId} className="-mt-2 text-[12px] text-ink-tertiary">{t("call.live.readTypedHint")}</div>
      {camera && (cameraAggregate || cameraOn) && (
        <div data-live-camera-mode data-camera-available={cameraUsable ? "true" : "false"} className="flex flex-col gap-1 border-t border-hairline/60 pt-2">
          <label className="flex items-center justify-between gap-2">
            <span className="text-ink-secondary">摄像头模式</span>
            <input
              type="checkbox"
              role="switch"
              data-live-camera-toggle
              checked={cameraOn}
              disabled={saving || (!cameraOn && !cameraUsable)}
              aria-describedby={cameraHintId}
              onChange={(event) => void save({ cameraMode: event.target.checked })}
            />
          </label>
          <div id={cameraHintId} data-live-camera-status={cameraOn ? "on" : "off"} className="break-words text-[11.5px] leading-4 text-ink-tertiary">
            {!cameraAggregate
              ? "摄像头模式仅支持 MengBot 聚合的 SeedRealtime 线路；当前线路继续纯语音。"
              : !cameraAvailable
                ? `不可用：${camera.reason ?? "SeedRealtime 摄像头线路当前不可用"}。已禁用，不会建连或采集画面。`
                : cameraOn
                  ? "已开启：通话使用 Doubao-Seed-Realtime-1.0（视频已声明），首次通话会请求摄像头权限；拒绝或设备异常时保持纯语音通话。"
                  : "默认关闭：纯语音使用 Seeduplex。开启后本次通话使用 SeedRealtime，仅在授权后采集并发送真实画面帧。"}
          </div>
          {cameraPrice && (
            <div data-live-camera-price className="break-words text-[11.5px] leading-4 text-ink-tertiary">
              {cameraPrice} · 按实际收到的画面帧计
            </div>
          )}
        </div>
      )}
      {useCases.length > 0 && (
        <div data-live-use-cases className="flex flex-col gap-1.5 border-t border-hairline/60 pt-2">
          <div className="text-[11.5px] font-medium text-ink-secondary">实时模型类型（网关目录）</div>
          {useCases.map((group) => (
            <div key={group.id} data-live-use-case={group.id} className="text-[11.5px] leading-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-secondary">{group.title}</span>
                <span className="shrink-0 tabular-nums text-ink-tertiary">{group.models.length}</span>
              </div>
              <div className="break-words text-ink-tertiary">
                {group.models.map((model) => `${model.label ?? model.model}${model.available ? "" : "（不可用）"}`).join("、")}
              </div>
            </div>
          ))}
        </div>
      )}
      {actionBrain && (
        <div data-live-action-brain data-action-brain-mode={actionBrain.mode} data-action-brain-model={actionBrain.model} data-action-brain-available={actionBrain.available ? "true" : "false"} className="flex flex-col gap-1 border-t border-hairline/60 pt-2">
          <div className="text-[11.5px] font-medium text-ink-secondary">实时语音助手切换桌面控制</div>
          <label className="flex items-center justify-between gap-2">
            <span className="text-ink-secondary">桌面控制模型</span>
            <input
              type="checkbox"
              role="switch"
              data-live-action-brain-toggle
              checked={actionBrainOn}
              disabled={saving}
              aria-describedby={actionBrainHintId}
              onChange={(event) => void save({ actionBrain: event.target.checked ? "auto" : "off" })}
            />
          </label>
          {actionBrainOn && actionBrainModels.length > 0 && (
            <label className="flex items-center justify-between gap-2">
              <span className="text-ink-secondary">选择模型</span>
              <Select
                size="sm"
                data-live-action-brain-model-select
                value={actionBrain.model}
                disabled={saving}
                aria-describedby={actionBrainHintId}
                onChange={(event) => void save({ actionBrainModel: event.target.value })}
              >
                {actionBrainModels.map((option) => (
                  <option key={option.model} value={option.model} disabled={!option.available}>
                    {option.label ?? option.model}{option.available ? "" : "（不可用）"}
                  </option>
                ))}
              </Select>
            </label>
          )}
          <div id={actionBrainHintId} data-live-action-brain-status={!actionBrainOn ? "off" : actionBrain.available ? "on" : "unavailable"} className="break-words text-[11.5px] leading-4 text-ink-tertiary">
            {!actionBrainOn
              ? "已关闭：语音通话的电脑操作沿用机器人当前选择的模型，不会自动切换到所选的 Seed 桌面控制模型。"
              : actionBrain.available
                ? `已开启：语音仍走当前通话模型；桌面/电脑任务由 ${actionBrain.label ?? actionBrain.model} 规划（目录协议 ${actionBrain.protocol ?? "未声明"}），再交现有本地工具执行并逐项审批。`
                : `不可用：${actionBrain.reason ?? "行动大脑当前不可用"}。不会改用其他模型执行；可切换其他桌面控制模型、关闭行动大脑或稍后重试。`}
          </div>
          {actionBrainPrice && (
            <div data-live-action-brain-price className="break-words text-[11.5px] leading-4 text-ink-tertiary">
              {actionBrainPrice}
            </div>
          )}
        </div>
      )}
      <label className="flex items-center justify-between gap-2">
        <span className="text-ink-secondary">{t("call.live.idle")}</span>
        <Select
          size="sm"
          value={live.idleMinutes}
          disabled={saving}
          onChange={(event) => void save({ idleMinutes: Number(event.target.value) })}
        >
          {[...new Set([...IDLE_CHOICES, live.idleMinutes])].sort((a, b) => a - b).map((minutes) => (
            <option key={minutes} value={minutes}>{minutes}</option>
          ))}
        </Select>
      </label>
      <div className="flex items-center justify-between gap-2 border-t border-hairline/60 pt-2">
        <span className="text-ink-secondary">{domestic ? domestic.name : t(azure ? "call.live.azureKey" : "call.live.key")}</span>
        <span className="flex gap-2">
          <button type="button" className="text-accent hover:underline" onClick={() => setChangingKey((open) => !open)}>
            {t("call.live.keyChange")}
          </button>
          {live.keySource === "live" && (
            <button type="button" className="text-danger hover:underline" disabled={saving} onClick={() => void removeKey()}>
              {t("call.live.keyRemove")}
            </button>
          )}
        </span>
      </div>
      {live.keySource !== "live" && azure && <div className="-mt-2 text-[12px] text-ink-tertiary">{t("call.live.azureNeedsKey")}</div>}
      {live.keySource !== "live" && domestic && (
        <div className="-mt-2 text-[12px] text-ink-tertiary">{t("call.live.domesticNeedsKey", { provider: domestic.name })} <KeysLink id="liveKey" purpose="liveCalls" /></div>
      )}
      {live.keySource !== "live" && !azure && !domestic && (
        <div className="-mt-2 text-[12px] text-ink-tertiary">{t(live.keySource === "openai" ? "call.live.keyFromApiKeys" : "call.live.needsKey")} <KeysLink id="openai" purpose="liveCalls" /></div>
      )}
      {changingKey && <LiveKeySetup compact onSaved={() => setChangingKey(false)} />}
      <div data-live-cost data-live-price-source={directoryPrice ? "directory" : "provider"} className="break-words text-[12px] leading-4 text-ink-tertiary">
        {directoryPrice ?? (domestic ? t("call.live.domesticCost") : `${liveDisclosure({ cloudHome: state.config?.cloudHome === true, azure })} ${t(azure ? "call.live.azureCost" : "call.live.cost")}`)}
      </div>
      {error && <div className="text-[12px] text-danger">{error}</div>}
    </div>
  );
}
