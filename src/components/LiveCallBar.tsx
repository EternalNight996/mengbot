import { useEffect, useRef, useState } from "react";
import { ExternalLink, Mic, MicOff, Monitor, Orbit, PhoneOff, RotateCcw, Settings, Square, Video, VideoOff, X } from "lucide-react";

import { t } from "@/lib/i18n";
import { isMacPlatform } from "@/lib/keyboard-shortcuts";
import {
  cancelLiveTask, continueWaitingLiveTask, dismissLiveNotice, hangUpLiveCall, interruptLiveCall, isLiveCallRunning, liveCallChord, setLiveMuted, setLiveVideoSource,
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
import type { LiveCameraState, LiveVideoSource, LiveVideoSourceStatus, LiveVideoState } from "@/lib/live-camera";
import { showToast } from "@/lib/toast";

export type LiveCallBarView =
  | { kind: "local"; title: string; caption: string; heard: string; muted: boolean; ending: boolean; hint: string | null; camera?: LiveCameraState; cameraNotice?: string | null; video?: LiveVideoState; videoInteractive?: boolean }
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
      ...(media.video ? { video: media.video, videoInteractive: media.phase === "live" } : {}),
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
  // Unified manual video sources: real off/preparing/on/error states from the call; only "on" means frames are being sent.
  const video = view.video;
  const legacyCamera: LiveVideoSourceStatus = view.camera === "on" ? "on" : view.camera === "starting" ? "preparing" : view.camera && view.camera !== "off" ? "error" : "off";
  const cameraStatus: LiveVideoSourceStatus = video?.camera ?? legacyCamera;
  const desktopStatus: LiveVideoSourceStatus = video?.desktop ?? "off";
  const showVideoButtons = video !== undefined || view.camera !== undefined;
  const videoUsable = !view.ending && view.videoInteractive !== false && (video ? video.available : true);
  const videoLabel = (source: LiveVideoSource, status: LiveVideoSourceStatus): string => {
    if (source === "camera") return status === "on" ? "摄像头开" : status === "preparing" ? "摄像头准备中" : status === "error" ? "摄像头异常" : "摄像头关";
    return status === "on" ? "桌面开" : status === "preparing" ? "桌面准备中" : status === "error" ? "桌面异常" : "桌面关";
  };
  const toggleVideo = async (source: LiveVideoSource, status: LiveVideoSourceStatus): Promise<void> => {
    const accepted = await setLiveVideoSource(source, !(status === "on" || status === "preparing"));
    if (!accepted) showToast(video?.reason || "当前通话不支持切换摄像头/桌面视频", { tone: "info", ms: 3_800 });
  };
  const videoHint = (source: LiveVideoSource, status: LiveVideoSourceStatus): string => {
    const notice = source === "camera" ? (status === "error" ? view.cameraNotice ?? video?.notice : null) : (status === "error" ? video?.notice : null);
    if (notice) return notice;
    if (!videoUsable) return video?.reason || "当前通话不支持手动视频";
    if (source === "desktop" && video?.desktopAvailable === false) return "桌面画面共享仅支持 MengBot 桌面客户端";
    if (status === "preparing") return "正在切换到 SeedRealtime 视频通话并准备画面…再次点击可取消";
    if (source === "camera") return status === "on" ? "摄像头开：正在向视觉模型发送真实画面（SeedRealtime 视频计费），点击关闭" : "摄像头关：点击手动打开摄像头并切到 SeedRealtime 视频；按实际画面帧计费";
    return status === "on" ? "桌面开：正在共享当前屏幕给视觉模型（SeedRealtime 视频计费，≤2 FPS），点击停止" : "桌面关：点击把当前屏幕以 JPEG 帧共享给视觉模型（≤2 FPS，仅本机内存、不录屏保存）；会切到 SeedRealtime 视频计费";
  };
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
        {showVideoButtons && (
          <>
            <button
              type="button"
              data-call-camera={cameraStatus === "on" || cameraStatus === "preparing" ? "on" : "off"}
              data-call-camera-state={view.camera ?? cameraStatus}
              data-call-video-source="camera"
              data-call-video-state={cameraStatus}
              aria-pressed={cameraStatus === "on" || cameraStatus === "preparing"}
              aria-label={cameraStatus === "preparing" ? "取消准备摄像头" : cameraStatus === "on" ? "关闭摄像头" : "打开摄像头"}
              title={videoHint("camera", cameraStatus)}
              disabled={!videoUsable}
              className={cn(button, cameraStatus === "on" || cameraStatus === "preparing" ? "bg-raised text-ink" : cameraStatus === "error" ? "text-[#ffb4b4] hover:text-ink" : "text-ink-secondary hover:text-ink", "disabled:opacity-60")}
              onClick={() => void toggleVideo("camera", cameraStatus)}
            >
              {cameraStatus === "on" || cameraStatus === "preparing" ? <Video className="size-3.5" /> : <VideoOff className="size-3.5" />}
              <span className="hidden sm:inline" data-call-camera-label>{videoLabel("camera", cameraStatus)}</span>
            </button>
            <button
              type="button"
              data-call-desktop={desktopStatus === "on" || desktopStatus === "preparing" ? "on" : "off"}
              data-call-desktop-state={desktopStatus}
              data-call-video-source="desktop"
              data-call-video-state={desktopStatus}
              aria-pressed={desktopStatus === "on" || desktopStatus === "preparing"}
              aria-label={desktopStatus === "preparing" ? "取消准备桌面画面" : desktopStatus === "on" ? "关闭桌面画面" : "打开桌面画面"}
              title={videoHint("desktop", desktopStatus)}
              disabled={!videoUsable || video?.desktopAvailable === false}
              className={cn(button, desktopStatus === "on" || desktopStatus === "preparing" ? "bg-raised text-ink" : desktopStatus === "error" ? "text-[#ffb4b4] hover:text-ink" : "text-ink-secondary hover:text-ink", "disabled:opacity-60")}
              onClick={() => void toggleVideo("desktop", desktopStatus)}
            >
              <Monitor className="size-3.5" />
              <span className="hidden sm:inline" data-call-desktop-label>{videoLabel("desktop", desktopStatus)}</span>
            </button>
          </>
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
