import { useEffect, useRef, useState } from "react";
import { ExternalLink, Mic, MicOff, Orbit, PhoneOff, RotateCcw, Settings, Square, Video, VideoOff, X } from "lucide-react";

import { t } from "@/lib/i18n";
import { isMacPlatform } from "@/lib/keyboard-shortcuts";
import {
  cancelLiveTask, continueWaitingLiveTask, dismissLiveNotice, hangUpLiveCall, interruptLiveCall, isLiveCallRunning, liveCallChord, setLiveCameraEnabled, setLiveMuted,
  takeLiveCallAction, useLiveMedia,
  type LiveCallAction, type LiveMediaState,
} from "@/lib/live-call-media";
import { isLiveTaskBusy, liveTaskCopy } from "../../shared/live-feedback";
import { api, liveCallFromFrame, nextLiveCallLookup, useStore, type Action, type Bot } from "@/state/store";
import { cn } from "@/lib/cn";
import { enterJarvisOrb, jarvisOrbSupported } from "@/lib/jarvis-orb-bridge";
import type { LiveCallState, LiveClient } from "../../shared/wire";
import { LiveRoleDialog } from "./LiveRoleDialog";
import { OpenSystemSettings } from "./OpenSystemSettings";
import { HotkeyTooltip, useHotkeyTip } from "./HotkeyTooltip";
import { jarvisHotkeyKeys } from "@/lib/jarvis-hotkey";
import type { LiveCameraState } from "@/lib/live-camera";

export type LiveCallBarView =
  | { kind: "local"; title: string; caption: string; heard: string; muted: boolean; ending: boolean; hint: string | null; camera?: LiveCameraState; cameraNotice?: string | null }
  | { kind: "remote"; title: string; callId: string }
  | { kind: "notice"; text: string; action: LiveCallAction | null; micSettings?: boolean };

const DEVICE_KEY = {
  ios: "call.live.device.ios",
  android: "call.live.device.android",
  desktop: "call.live.device.desktop",
  web: "call.live.device.web",
} as const satisfies Record<LiveClient, string>;

function clock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function liveCallBarView({ bot, media, server, now }: {
  bot: { id: string; threadId: string; name: string };
  media: LiveMediaState;
  server: LiveCallState | null;
  now: number;
}): LiveCallBarView | null {
  const here = media.botId === bot.id && media.threadId === bot.threadId;
  if (here && (media.phase === "failed" || media.phase === "ended") && media.notice) {
    return { kind: "notice", text: media.notice, action: media.phase === "failed" ? media.action : null, ...(media.micSettings ? { micSettings: true } : {}) };
  }
  if (here && isLiveCallRunning(media.phase)) {
    const when = media.startedAt !== null ? clock(now - media.startedAt) : t("call.live.connecting");
    return {
      kind: "local",
      title: media.hangingUp ? t("call.live.hangingUp") : `${t("call.live.with", { name: bot.name })} · ${when}`,
      caption: media.caption,
      heard: media.heard,
      muted: media.muted,
      ending: media.phase === "ending",
      hint: media.notice,
      ...(media.camera ? { camera: media.camera, cameraNotice: media.cameraNotice ?? null } : {}),
    };
  }
  if (
    server && server.status !== "ending" && server.status !== "ended"
    && server.botId === bot.id && server.threadId === bot.threadId && server.callId !== media.callId
  ) {
    return { kind: "remote", title: t("call.live.onPhone", { name: bot.name, device: t(DEVICE_KEY[server.client]) }), callId: server.callId };
  }
  return null;
}

export function liveLineHeldElsewhere(media: LiveMediaState, server: LiveCallState | null): boolean {
  return Boolean(server && server.status !== "ended") && !isLiveCallRunning(media.phase);
}

export async function hangUpRemoteCall(
  callId: string,
  since: number,
  dispatch: (action: Action) => void,
  request: typeof api = api,
): Promise<void> {
  try {
    await request("/api/live/call/end", { method: "POST", body: JSON.stringify({ callId }) });
  } catch {
    try {
      const seq = nextLiveCallLookup();
      const answer = liveCallFromFrame(await request<unknown>("/api/live/call"));
      if (answer) dispatch({ type: "liveCallLookup", call: answer.call, since, seq });
    } catch {
    }
  }
}

export function LiveCallBar({ bot, attached = false }: { bot: Bot; attached?: boolean }) {
  const { state, dispatch } = useStore();
  const media = useLiveMedia();
  const [now, setNow] = useState(() => Date.now());
  const [roleOpen, setRoleOpen] = useState(false);
  const [orbError, setOrbError] = useState<string | null>(null);
  const gearRef = useRef<HTMLButtonElement>(null);
  const view = liveCallBarView({ bot, media, server: state.liveCall, now });
  const kind = view?.kind;
  // Only the desktop app's own page has the orb bridge; a browser preview, a remote server page or an older desktop keeps the button hidden.
  const orbAvailable = jarvisOrbSupported();
  // On a running call the Float button is the same real-time voice assistant shortcut's other action: show the keys that really answer.
  const hotkeyTip = useHotkeyTip(orbAvailable && view?.kind === "local" && !view.ending && typeof window !== "undefined" && typeof window.ogb?.jarvis?.hotkeyInfo === "function");
  const hotkeyCap = jarvisHotkeyKeys(hotkeyTip.enabled ? hotkeyTip.hotkey : null);

  useEffect(() => {
    if (kind !== "local") return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [kind]);

  useEffect(() => {
    if (kind !== "local") { setRoleOpen(false); setOrbError(null); }
  }, [kind]);

  if (!view) return null;
  const button = "flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium transition-colors";
  const frame = attached
    ? "pointer-events-auto relative z-20 -mb-1.5 flex w-full items-center rounded-2xl border bg-panel px-3 py-1 text-[13px] text-ink shadow-lg"
    : "pointer-events-auto mx-5 mb-2 flex items-center rounded-xl border bg-panel px-3 py-2 text-[13px] text-ink";

  if (view.kind === "notice") {
    const action = view.action === "open-in-browser"
      ? { label: t("call.live.openInBrowser"), Icon: ExternalLink }
      : view.action === "retry" ? { label: t("call.live.tryAgain"), Icon: RotateCcw } : null;
    return (
      <div role="status" className={cn(frame, "gap-2 border-hairline/60")}>
        <span className="min-w-0 flex-1 truncate" title={view.text}>{view.text}</span>
        {view.micSettings && <OpenSystemSettings pane="mic" />}
        {action && (
          <button type="button" aria-label={action.label} className={cn(button, "bg-raised hover:bg-raised-hover")} onClick={takeLiveCallAction}>
            <action.Icon className="size-3.5" /> <span className="hidden sm:inline">{action.label}</span>
          </button>
        )}
        <button type="button" aria-label={t("call.live.close")} className={cn(button, "text-ink-secondary hover:text-ink")} onClick={dismissLiveNotice}>
          <X className="size-3.5" />
        </button>
      </div>
    );
  }

  if (view.kind === "remote") {
    const callId = view.callId;
    return (
      <div role="status" className={cn(frame, "gap-2 border-success/40")}>
        <span className="size-2 shrink-0 rounded-full bg-success" aria-hidden />
        <span className="min-w-0 flex-1 truncate">{view.title}</span>
        <button
          type="button"
          aria-label={t("call.live.hangUp")}
          className={cn(button, "bg-danger text-white hover:brightness-110")}
          onClick={() => void hangUpRemoteCall(callId, state.liveCallVersion, dispatch)}
        >
          <PhoneOff className="size-3.5" /> <span className="hidden sm:inline">{t("call.live.hangUp")}</span>
        </button>
      </div>
    );
  }

  const spoken = view.heard || view.caption;
  const task = media.task ?? null;
  // Progress replaces the caption line while a task works (or while a brief terminal notice shows); the provider's own captions take over again as soon as a task completes.
  const progressLine = task ? (task.phase === "late_completed" && task.answer ? `刚才那件事已经处理好了：${task.answer}` : liveTaskCopy(task)) : "";
  const primary = progressLine || spoken;
  const taskBusy = task !== null && isLiveTaskBusy(task.phase);
  const taskWaitingChoice = task !== null && (task.phase === "slow" || task.phase === "timed_out");
  const taskCanCancel = task !== null && (taskBusy || task.phase === "timed_out");
  const isMac = isMacPlatform();
  const floatOrb = async () => {
    setOrbError(null);
    const result = await enterJarvisOrb();
    if (!result.ok) setOrbError(t("call.live.jarvisUnavailable"));
  };
  const muteLabel = view.muted ? t("call.live.unmute") : t("call.live.mute");
  const muteChord = liveCallChord("mute", isMac);
  // Local privacy indicator for camera-mode calls: only "on" means frames are being captured and sent.
  const cameraState = view.camera;
  const cameraOn = cameraState === "on";
  const cameraBusy = cameraState === "starting";
  const cameraLabel = cameraOn ? "摄像头开" : cameraBusy ? "摄像头准备中" : "摄像头关";
  const hangUpChord = liveCallChord("hangUp", isMac);
  return (
    <div
      role="region"
      aria-label={t("call.live.with", { name: bot.name })}
      data-call-bar
      className={cn(frame, "relative flex-wrap gap-x-2 gap-y-1 border-success/40")}
    >
      <span className="size-2 shrink-0 animate-pulse rounded-full bg-success" aria-hidden />
      <span className="shrink-0 font-medium tabular-nums">{view.title}</span>
      {/* direction: rtl clips the oldest words (and puts the ellipsis) on the left; the text itself stays left-to-right. */}
      <span
        className={cn(
          "order-last w-full min-w-0 truncate text-left [direction:rtl] sm:order-none sm:w-auto sm:flex-1",
          view.heard && !progressLine ? "text-ink-tertiary" : "text-ink-secondary",
        )}
        title={primary || undefined}
        data-call-progress={task ? task.phase : undefined}
      >
        <bdi dir="ltr">{primary}</bdi>
      </span>
      {view.hint && <span role="status" className="order-last w-full min-w-0 truncate text-[12px] text-warning" title={view.hint}>{view.hint}</span>}
      {orbError && <span role="status" className="order-last w-full min-w-0 truncate text-[12px] text-warning" title={orbError}>{orbError}</span>}
      <span className="ml-auto flex shrink-0 items-center gap-1">
        {taskWaitingChoice && (
          <button
            type="button"
            data-call-wait
            className={cn(button, "bg-raised text-ink hover:bg-raised-hover")}
            onClick={() => { if (task) continueWaitingLiveTask(task.id); }}
          >
            <span>继续等</span>
          </button>
        )}
        {taskCanCancel && (
          <button
            type="button"
            data-call-cancel-task
            aria-label="取消这件事"
            title="取消这件事（不再等它的结果）"
            className={cn(button, "text-ink-secondary hover:text-ink")}
            onClick={() => { if (task) cancelLiveTask(task.id); }}
          >
            <X className="size-3.5" />
            <span className="hidden sm:inline">取消</span>
          </button>
        )}
        {cameraState && (
          <button
            type="button"
            data-call-camera={cameraOn ? "on" : "off"}
            data-call-camera-state={cameraState}
            aria-pressed={cameraOn}
            aria-label={cameraBusy ? cameraLabel : cameraOn ? "关闭摄像头" : "打开摄像头"}
            title={view.cameraNotice ?? (cameraOn ? "摄像头开着：画面仅用于本次通话" : cameraBusy ? "正在请求摄像头权限" : "摄像头关：继续纯语音通话")}
            disabled={view.ending || cameraBusy}
            className={cn(button, cameraOn ? "bg-raised text-ink" : "text-ink-secondary hover:text-ink", "disabled:opacity-60")}
            onClick={() => setLiveCameraEnabled(!cameraOn && !cameraBusy)}
          >
            {cameraOn ? <Video className="size-3.5" /> : <VideoOff className="size-3.5" />}
            <span className="hidden sm:inline" data-call-camera-label>{cameraLabel}</span>
          </button>
        )}
        <button
          type="button"
          data-call-interrupt
          aria-label="打断"
          title="打断：停止播报并取消正在等待的操作"
          disabled={view.ending}
          className={cn(button, "text-ink-secondary hover:text-ink disabled:opacity-60")}
          onClick={interruptLiveCall}
        >
          <Square className="size-3.5" />
          <span className="hidden sm:inline">打断</span>
        </button>
        {orbAvailable && (
          <button
            type="button"
            data-call-jarvis
            {...hotkeyTip.hoverProps}
            aria-label={t("call.live.jarvis")}
            aria-describedby={hotkeyTip.describedBy}
            aria-keyshortcuts={hotkeyCap.kind === "keys" ? hotkeyCap.accelerator : undefined}
            title={hotkeyTip.enabled ? undefined : t("call.live.jarvisHint")}
            disabled={view.ending}
            className={cn(button, "text-ink-secondary hover:text-ink disabled:opacity-60")}
            onClick={() => void floatOrb()}
          >
            <Orbit className="size-3.5" />
            <span className="hidden sm:inline">{t("call.live.jarvis")}</span>
          </button>
        )}
        <HotkeyTooltip id={hotkeyTip.tooltipId} open={hotkeyTip.open} hotkey={hotkeyTip.hotkey} variant="float" placement="top" align="end" />
        <button
          ref={gearRef}
          type="button"
          data-call-role-gear
          aria-label={t("call.role.title")}
          title={t("call.role.title")}
          aria-expanded={roleOpen}
          aria-haspopup="dialog"
          className={cn(button, roleOpen ? "text-ink" : "text-ink-secondary hover:text-ink")}
          onClick={() => setRoleOpen(true)}
        >
          <Settings className="size-3.5" />
        </button>
        <button
          type="button"
          aria-pressed={view.muted}
          aria-label={muteLabel}
          aria-keyshortcuts={muteChord.aria}
          title={`${muteLabel} (${muteChord.text})`}
          className={cn(button, view.muted ? "bg-raised text-ink" : "text-ink-secondary hover:text-ink")}
          onClick={() => setLiveMuted(!view.muted)}
        >
          {view.muted ? <MicOff className="size-3.5" /> : <Mic className="size-3.5" />}
          <span className="hidden sm:inline">{muteLabel}</span>
        </button>
        <button
          type="button"
          disabled={view.ending}
          aria-label={t("call.live.hangUp")}
          aria-keyshortcuts={hangUpChord.aria}
          title={`${t("call.live.hangUp")} (${hangUpChord.text})`}
          className={cn(button, "bg-danger text-white hover:brightness-110 disabled:opacity-60")}
          onClick={() => void hangUpLiveCall()}
        >
          <PhoneOff className="size-3.5" /> <span className="hidden sm:inline">{t("call.live.hangUp")}</span>
        </button>
      </span>
      {roleOpen && (
        <LiveRoleDialog
          botId={bot.id}
          applyTiming="nextCall"
          onClose={() => {
            setRoleOpen(false);
            gearRef.current?.focus();
          }}
        />
      )}
    </div>
  );
}
