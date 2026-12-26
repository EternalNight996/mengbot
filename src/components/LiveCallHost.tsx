import { useEffect } from "react";
import { useReportCallPresence } from "@/lib/call-presence";
import { isMacPlatform } from "@/lib/keyboard-shortcuts";
import { handleLiveCallKey, interruptLiveCall, isLiveCallRunning, liveCallLevels, liveMedia, onLiveStreamConnected, onServerCall } from "@/lib/live-call-media";
import { useStore } from "@/state/store";

export function LiveCallHost() {
  const { state } = useStore();
  useReportCallPresence();
  useEffect(() => onServerCall(state.liveCall), [state.liveCall]);
  useEffect(() => onLiveStreamConnected(state.connected), [state.connected]);
  useEffect(() => {
    const isMac = isMacPlatform();
    const onKey = (event: KeyboardEvent) => {
      if (handleLiveCallKey(event, isMac)) event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // User takeover: while the bot is speaking or a task is waiting, the first key press or pointer press outside the call
  // bar stops local playback, tells the provider to stop, and cancels the waiting tool task (see interruptLiveCall).
  useEffect(() => {
    const onTakeover = (event: Event) => {
      const media = liveMedia();
      if (!isLiveCallRunning(media.phase)) return;
      if (event.type === "keydown") {
        const key = (event as KeyboardEvent).key;
        if (key === "Shift" || key === "Control" || key === "Alt" || key === "Meta") return;
      }
      const target = event.target as { closest?: (selector: string) => unknown } | null;
      try { if (target?.closest?.("[data-call-bar]")) return; } catch { /* non-element target */ }
      const task = media.task;
      const waiting = task !== null && task !== undefined && (task.phase === "running" || task.phase === "slow" || task.phase === "timed_out");
      const speaking = media.phase === "live" && liveCallLevels().play > 0.05;
      if (!waiting && !speaking) return;
      interruptLiveCall();
    };
    window.addEventListener("keydown", onTakeover, true);
    window.addEventListener("pointerdown", onTakeover, true);
    return () => {
      window.removeEventListener("keydown", onTakeover, true);
      window.removeEventListener("pointerdown", onTakeover, true);
    };
  }, []);
  return null;
}
