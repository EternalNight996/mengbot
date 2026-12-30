// The page side of the real-time voice assistant orb: the narrow bridge to Electron (window.ogb.jarvis) and the guarded way in. The orb
// window itself never touches audio; this page owns the call and only reports what it hears and says.
import { isLiveCallRunning, liveMedia } from "./live-call-media";
import type { OrbFrame, OrbSettings } from "./jarvis-orb-state";

export interface JarvisMode {
  active: boolean;
  reason?: string;
}

export type JarvisAction = { type: "mute"; muted: boolean } | { type: "hangup" } | { type: "video"; source: "camera" | "desktop"; enabled: boolean };

/** Which global accelerator actually summons the real-time voice assistant (Alt+Space, else the Ctrl+Alt+Space fallback). */
export interface JarvisHotkeyInfo {
  primary: string;
  fallback: string;
  /** The accelerator registered with Electron, or null when both were refused (or registration has not run yet). */
  registered: string | null;
  accelerator: string | null;
  label: string;
  usingFallback: boolean;
  failures: Array<{ accelerator: string; reason: string }>;
}


export interface JarvisStartResult {
  ok: boolean;
  reason?: string;
  already?: boolean;
}

/** Mirrors the `jarvis` key electron/preload.cjs exposes to this app's own page only. */
export interface JarvisBridge {
  start(): Promise<JarvisStartResult>;
  stop(): Promise<{ ok: boolean }>;
  publish(frame: OrbFrame): void;
  onMode(callback: (mode: JarvisMode) => void): () => void;
  onAction(callback: (action: JarvisAction | null) => void): () => void;
  /** Alt+Space pressed in the desktop app (buffered by the preload until subscribed). */
  onHotkey?(callback: () => void): () => void;
  hotkeyInfo?(): Promise<JarvisHotkeyInfo | null>;
  /** Floating preferences shared with the orb window (electron/jarvis-orb.mjs). */
  getSettings?(): Promise<OrbSettings | null>;
  updateSettings?(patch: Partial<OrbSettings>): Promise<OrbSettings | null>;
  onSettings?(callback: (settings: OrbSettings) => void): () => void;
}

/** Null in a browser preview, on a remote server's page, or on a desktop build that predates the orb. */
export function jarvisBridge(): JarvisBridge | null {
  if (typeof window === "undefined") return null;
  const bridge = window.ogb?.jarvis;
  return bridge && typeof bridge.start === "function" && typeof bridge.publish === "function" && typeof bridge.onMode === "function"
    ? bridge
    : null;
}

export function jarvisOrbSupported(): boolean {
  return jarvisBridge() !== null;
}

/** Asks main to collapse this window into the orb. Only a running Live call may float. */
export async function enterJarvisOrb(): Promise<JarvisStartResult> {
  const bridge = jarvisBridge();
  if (!bridge) return { ok: false, reason: "unsupported" };
  if (!isLiveCallRunning(liveMedia().phase)) return { ok: false, reason: "no-call" };
  try {
    const result = await bridge.start();
    return result && result.ok === true
      ? { ok: true, ...(result.already === true ? { already: true } : {}) }
      : { ok: false, reason: typeof result?.reason === "string" ? result.reason : "unavailable" };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "unavailable" };
  }
}
