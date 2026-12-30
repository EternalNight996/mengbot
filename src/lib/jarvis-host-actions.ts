// Action routing for taps that arrive from the floating orb window (via Electron main). Kept pure/testable so the call
// owner — not the orb renderer — decides whether a video switch is possible and reports preparing/on/error by frames.
import type { JarvisAction } from "./jarvis-orb-bridge";
import type { LiveVideoSource } from "./live-camera";

export interface JarvisActionRuntime {
  snapshot(): { running: boolean; ending: boolean; videoAvailable: boolean; videoReason?: string | null };
  setMuted(muted: boolean): void;
  hangUp(): Promise<void> | void;
  setVideo(source: LiveVideoSource, enabled: boolean): Promise<boolean>;
  notify(text: string): void;
}

export const JARVIS_VIDEO_UNAVAILABLE = "当前通话不支持摄像头或桌面视频";
export const JARVIS_VIDEO_BUSY = "当前通话暂时无法切换视频源";

/** Applies one orb action. Returns true when it was a recognized, accepted action (video may still settle asynchronously). */
export function handleJarvisAction(action: JarvisAction | null | undefined, runtime: JarvisActionRuntime): boolean {
  if (!action || typeof action !== "object") return false;
  if (action.type === "mute") {
    if (typeof action.muted !== "boolean") return false;
    if (runtime.snapshot().running) runtime.setMuted(action.muted);
    return true;
  }
  if (action.type === "hangup") {
    void Promise.resolve(runtime.hangUp()).catch(() => undefined);
    return true;
  }
  if (action.type === "video") {
    if ((action.source !== "camera" && action.source !== "desktop") || typeof action.enabled !== "boolean") return false;
    const current = runtime.snapshot();
    if (!current.running || current.ending || !current.videoAvailable) {
      runtime.notify(current.videoReason?.trim() || JARVIS_VIDEO_UNAVAILABLE);
      return false;
    }
    void runtime.setVideo(action.source, action.enabled).then((accepted) => {
      if (!accepted) runtime.notify(JARVIS_VIDEO_BUSY);
    }).catch(() => runtime.notify(JARVIS_VIDEO_BUSY));
    return true;
  }
  return false;
}
