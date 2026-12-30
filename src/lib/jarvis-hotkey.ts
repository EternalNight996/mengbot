// Pure decision for the global Alt+Space real-time voice assistant shortcut: which bot a fresh call should use, or whether an existing call
// should switch back into the orb. Kept free of React/DOM so the priorities are unit-tested.
import type { LiveMediaPhase } from "./live-call-media";
import type { JarvisHotkeyInfo } from "./jarvis-orb-bridge";
import { t } from "./i18n";

export interface JarvisHotkeyBot {
  id: string;
  threadId?: string | null;
}

export type JarvisHotkeyPlan =
  | { kind: "enter-orb" }
  | { kind: "ending" }
  | { kind: "no-bot" }
  | { kind: "not-configured" }
  | { kind: "start"; botId: string; threadId: string };

/**
 * The bot a shortcut-started call belongs to: the one selected now when it can hold a call (has a chat thread), else the
 * most recent usable bot in the store's own order. Bots without a thread cannot start a Live call and are skipped.
 */
export function pickJarvisCallBot<T extends JarvisHotkeyBot>(bots: readonly T[] | null | undefined, selectedId?: string | null): T | null {
  if (!Array.isArray(bots)) return null;
  const usable = bots.filter((bot): bot is T & { threadId: string } => Boolean(bot) && typeof bot.id === "string" && typeof bot.threadId === "string" && bot.threadId.length > 0);
  if (!usable.length) return null;
  return usable.find((bot) => bot.id === selectedId) ?? usable[0] ?? null;
}

/** Priority: an existing starting/live call goes back into the orb; a call that is ending is left alone. */
export function planJarvisHotkey(input: { phase: LiveMediaPhase; bots: readonly JarvisHotkeyBot[] | null | undefined; selectedId?: string | null; configured: boolean }): JarvisHotkeyPlan {
  if (input.phase === "starting" || input.phase === "live") return { kind: "enter-orb" };
  if (input.phase === "ending") return { kind: "ending" };
  const bot = pickJarvisCallBot(input.bots, input.selectedId);
  if (!bot) return { kind: "no-bot" };
  if (!input.configured) return { kind: "not-configured" };
  return { kind: "start", botId: bot.id, threadId: bot.threadId as string };
}

/**
 * Identifies one established call for the automatic fold: WebRTC has a call id, domestic calls are told apart by their
 * start time. Null until the call has really connected (so "starting" never counts as a call to fold into the orb).
 */
export function orbAutoEnterKey(media: { callId: string | null; botId: string | null; threadId: string | null; startedAt: number | null }): string | null {
  if (media.callId) return `call:${media.callId}`;
  if (media.startedAt === null) return null;
  return `live:${media.botId ?? ""}:${media.threadId ?? ""}:${media.startedAt}`;
}

/** "Control+Alt+Space" reads "Ctrl + Alt + Space" in the settings note. */
export function hotkeyLabel(accelerator: string): string {
  return accelerator.split("+").map((part) => (part === "Control" || part === "CommandOrControl" ? "Ctrl" : part)).join(" + ");
}

/** What a hover hint can show for the global shortcut: the keys that actually answer, a known refusal, or no answer yet. */
export type JarvisHotkeyCap =
  | { kind: "keys"; keys: string; accelerator: string; usingFallback: boolean }
  | { kind: "unavailable" }
  | { kind: "unknown" };

/** The keycaps for a hover hint, read from the accelerator that is really registered (the fallback included).
 * A null answer or a bridge without hotkeyInfo stays "unknown" so the hint shows no keys at all; when both
 * accelerators were refused it reports "unavailable". */
export function jarvisHotkeyKeys(info: JarvisHotkeyInfo | null | undefined): JarvisHotkeyCap {
  if (!info) return { kind: "unknown" };
  const active = typeof info.accelerator === "string" && info.accelerator.trim() ? info.accelerator : info.registered;
  if (typeof active === "string" && active.trim()) {
    const accelerator = active.trim();
    const keys = typeof info.label === "string" && info.label.trim() ? info.label.trim() : hotkeyLabel(accelerator);
    return { kind: "keys", keys, accelerator, usingFallback: info.usingFallback === true };
  }
  if (Array.isArray(info.failures) && info.failures.length > 0) return { kind: "unavailable" };
  return { kind: "unknown" };
}

/** The settings line explaining the real-time voice assistant shortcut; null while registration has not produced an answer yet. */
export function jarvisHotkeyText(info: JarvisHotkeyInfo | null | undefined): string | null {
  if (!info) return null;
  const active = info.accelerator ?? info.registered;
  if (active) {
    const keys = info.label?.trim() || hotkeyLabel(active);
    return t(info.usingFallback ? "call.settings.basic.jarvisHotkeyFallback" : "call.settings.basic.jarvisHotkey", { keys });
  }
  if (Array.isArray(info.failures) && info.failures.length >= 2) return t("call.settings.basic.jarvisHotkeyUnavailable");
  return null;
}

