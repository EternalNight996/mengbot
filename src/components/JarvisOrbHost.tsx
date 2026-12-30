// Headless host for the real-time voice assistant orb (mounted once at the app root, like LiveCallHost): while the orb is out it streams
// the running call's state and levels to main, and carries the orb's mute / hang up taps back to the existing call code.
// It also owns the renderer half of Alt+Space (start / switch a call) and the once-per-call automatic fold into the orb.
import { useEffect, useRef, useState } from "react";

import { callStarted } from "@/lib/product-events";
import { enterJarvisOrb, jarvisBridge } from "@/lib/jarvis-orb-bridge";
import { orbAutoEnterKey, planJarvisHotkey } from "@/lib/jarvis-hotkey";
import { createOrbTracker, shouldAutoEnterOrb, type OrbSettings } from "@/lib/jarvis-orb-state";
import { hangUpLiveCall, isLiveCallRunning, liveCallLevels, liveMedia, setLiveMuted, setLiveVideoSource, startLiveCall, useLiveMedia } from "@/lib/live-call-media";
import { t } from "@/lib/i18n";
import { showToast } from "@/lib/toast";
import { handleJarvisAction } from "@/lib/jarvis-host-actions";
import { useStore } from "@/state/store";
import { useTurnLive } from "@/state/turn-status";
import { domesticLiveProvider } from "../../shared/live-providers";
import { liveTaskCopy } from "../../shared/live-feedback";

/** turn.progress activities that mean a concrete tool step is running (as opposed to the model thinking or writing its reply). */
const TOOL_ACTIVITIES: ReadonlySet<string> = new Set(["write", "edit", "command", "web", "read", "fetch", "search", "tool"]);
/** About 25 frames a second: smooth to the eye, gentle on IPC. */
export const ORB_PUBLISH_INTERVAL_MS = 40;

export function JarvisOrbHost() {
  const { state } = useStore();
  const media = useLiveMedia();
  const live = useTurnLive(media.threadId);
  const [active, setActive] = useState(false);
  const [hotkeyRequest, setHotkeyRequest] = useState(0);
  const handledHotkey = useRef(0);
  const autoEntered = useRef<string | null>(null);
  /** Last floating preferences heard from main; null until the bridge answers (missing switch = on for older desktops). */
  const orbSettings = useRef<OrbSettings | null>(null);
  const latest = useRef({ media, live, state });
  latest.current = { media, live, state };

  useEffect(() => {
    const bridge = jarvisBridge();
    if (!bridge) return;
    const offMode = bridge.onMode((mode) => setActive(mode?.active === true));
    const offAction = bridge.onAction((action) => {
      handleJarvisAction(action, {
        snapshot: () => {
          const current = liveMedia();
          return {
            running: isLiveCallRunning(current.phase), ending: current.phase === "ending",
            videoAvailable: current.video?.available === true, videoReason: current.video?.reason,
          };
        },
        setMuted: setLiveMuted, hangUp: hangUpLiveCall, setVideo: setLiveVideoSource,
        notify: (text) => showToast(text, { tone: "info", ms: 3_600 }),
      });
    });
    const offHotkey = bridge.onHotkey?.(() => setHotkeyRequest((count) => count + 1));
    const offSettings = bridge.onSettings?.((next) => { orbSettings.current = next; });
    void bridge.getSettings?.().then((next) => { if (next) orbSettings.current = next; }).catch(() => undefined);
    return () => { offMode(); offAction(); offHotkey?.(); offSettings?.(); };
  }, []);

  // A call that has really gone live folds into the floating bar by itself — once per call, and only while the persisted
  // floating switches allow it (enabled / autoOrb both on by default). The key is spent even when automatic entry is off,
  // so turning the switch back on mid-call never yanks the window away; a later call honours the new setting. Exiting
  // the bar keeps the call in the main window and never re-enters.
  useEffect(() => {
    if (media.phase !== "live") return;
    const key = orbAutoEnterKey(media);
    const bridge = jarvisBridge();
    if (!key || !bridge || autoEntered.current === key) return;
    autoEntered.current = key;
    let cancelled = false;
    void (async () => {
      let settings = orbSettings.current;
      if (!settings) {
        try { settings = (await bridge.getSettings?.()) ?? null; } catch { settings = null; }
        if (settings) orbSettings.current = settings;
      }
      if (cancelled || !shouldAutoEnterOrb(settings)) return;
      try { await bridge.start(); } catch { /* automatic entry is best-effort; the call bar button stays available */ }
    })();
    return () => { cancelled = true; };
  }, [media.phase, media.callId, media.botId, media.threadId, media.startedAt]);

  // Alt+Space from main. Wait for the store to deliver config/hydration so a still-loading page never claims the line is
  // unconfigured. The request counter is consumed before any await, so one press runs exactly one action.
  useEffect(() => {
    if (!hotkeyRequest || handledHotkey.current === hotkeyRequest) return;
    const current = latest.current.state;
    if (!current.hydrated && !current.config) return;
    handledHotkey.current = hotkeyRequest;
    const run = async () => {
      const now = latest.current.state;
      const phase = liveMedia().phase;
      const plan = planJarvisHotkey({ phase, bots: now.bots, selectedId: now.selectedId, configured: now.config?.live?.configured === true });
      if (plan.kind === "enter-orb") {
        const result = await enterJarvisOrb();
        if (!result.ok && result.reason !== "no-call") showToast(t("call.live.jarvisUnavailable"), { tone: "info", ms: 3_500 });
      } else if (plan.kind === "no-bot") {
        showToast(t("call.live.jarvisHotkeyNoBot"), { tone: "info", ms: 5_000 });
      } else if (plan.kind === "not-configured") {
        showToast(t("call.live.jarvisHotkeyNotConfigured"), { tone: "info", ms: 6_000 });
      } else if (plan.kind === "start") {
        const bot = now.bots.find((candidate) => candidate.id === plan.botId);
        callStarted(now.instances, bot?.modelSelection?.instanceId, "live");
        void startLiveCall({ botId: plan.botId, threadId: plan.threadId }, { domestic: domesticLiveProvider(now.config?.live?.provider)?.id });
      }
    };
    void run().catch(() => undefined);
  }, [hotkeyRequest, state.hydrated, state.config, state.bots, state.selectedId]);

  useEffect(() => {
    const bridge = jarvisBridge();
    if (!active || !bridge) return;
    const tracker = createOrbTracker();
    const publish = () => {
      const { media: call, live: turn } = latest.current;
      // Task feedback from the call bridge (covers domestic voice calls where the chat turn status is not mirrored here):
      // working stages drive the orb activity and its one-line caption until real speech captions arrive.
      const task = call.task;
      const taskActive = task !== null && task !== undefined && (task.phase === "running" || task.phase === "slow" || task.phase === "timed_out");
      const progressText = task && task.phase !== "completed"
        ? (task.phase === "late_completed" && task.answer ? `刚才那件事已经处理好了：${task.answer}` : liveTaskCopy(task))
        : "";
      const progressActivity = taskActive ? (task.stage === "acting" ? "acting" as const : "thinking" as const) : undefined;
      const acting = progressActivity === "acting" || (!turn.ended && Boolean(turn.status) && TOOL_ACTIVITIES.has(String(turn.status?.activity ?? "")));
      const frame = tracker.update({
        phase: call.phase, muted: call.muted, caption: call.caption || progressText, heard: call.heard, connection: call.connection, acting, dialog: call.dialog, video: call.video,
        ...(progressActivity ? { progressActivity } : {}),
      }, liveCallLevels(), Date.now());
      try { bridge.publish(frame); } catch { /* main is going away; it restores the window on its own */ }
    };
    publish();
    const timer = setInterval(publish, ORB_PUBLISH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [active]);

  return null;
}
