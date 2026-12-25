// Headless host for the Jarvis orb (mounted once at the app root, like LiveCallHost): while the orb is out it streams
// the running call's state and levels to main, and carries the orb's mute / hang up taps back to the existing call code.
import { useEffect, useRef, useState } from "react";

import { jarvisBridge } from "@/lib/jarvis-orb-bridge";
import { createOrbTracker } from "@/lib/jarvis-orb-state";
import { hangUpLiveCall, isLiveCallRunning, liveCallLevels, liveMedia, setLiveMuted, useLiveMedia } from "@/lib/live-call-media";
import { useTurnLive } from "@/state/turn-status";

/** turn.progress activities that mean a concrete tool step is running (as opposed to the model thinking or writing its reply). */
const TOOL_ACTIVITIES: ReadonlySet<string> = new Set(["write", "edit", "command", "web", "read", "fetch", "search", "tool"]);
/** About 25 frames a second: smooth to the eye, gentle on IPC. */
export const ORB_PUBLISH_INTERVAL_MS = 40;

export function JarvisOrbHost() {
  const media = useLiveMedia();
  const live = useTurnLive(media.threadId);
  const [active, setActive] = useState(false);
  const latest = useRef({ media, live });
  latest.current = { media, live };

  useEffect(() => {
    const bridge = jarvisBridge();
    if (!bridge) return;
    const offMode = bridge.onMode((mode) => setActive(mode?.active === true));
    const offAction = bridge.onAction((action) => {
      if (!action || typeof action !== "object") return;
      if (action.type === "mute" && typeof action.muted === "boolean") {
        if (isLiveCallRunning(liveMedia().phase)) setLiveMuted(action.muted);
      } else if (action.type === "hangup") {
        void hangUpLiveCall();
      }
    });
    return () => { offMode(); offAction(); };
  }, []);

  useEffect(() => {
    const bridge = jarvisBridge();
    if (!active || !bridge) return;
    const tracker = createOrbTracker();
    const publish = () => {
      const { media: call, live: turn } = latest.current;
      const acting = !turn.ended && Boolean(turn.status) && TOOL_ACTIVITIES.has(String(turn.status?.activity ?? ""));
      const frame = tracker.update({
        phase: call.phase, muted: call.muted, caption: call.caption, heard: call.heard, connection: call.connection, acting,
      }, liveCallLevels(), Date.now());
      try { bridge.publish(frame); } catch { /* main is going away; it restores the window on its own */ }
    };
    publish();
    const timer = setInterval(publish, ORB_PUBLISH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [active]);

  return null;
}
