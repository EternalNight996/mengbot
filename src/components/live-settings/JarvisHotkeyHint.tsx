import { useEffect, useState } from "react";

import { jarvisHotkeyText } from "@/lib/jarvis-hotkey";
import type { JarvisHotkeyInfo } from "@/lib/jarvis-orb-bridge";

/** Call settings note: tells the person which global accelerator actually summons the real-time voice assistant (and when a fallback is in use). */
export function JarvisHotkeyHint() {
  const [info, setInfo] = useState<JarvisHotkeyInfo | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    const bridge = typeof window === "undefined" ? undefined : window.ogb?.jarvis;
    if (!bridge?.hotkeyInfo) return;
    void bridge.hotkeyInfo().then((next) => { if (alive) setInfo(next ?? null); }).catch(() => { if (alive) setInfo(null); });
    return () => { alive = false; };
  }, []);
  const text = jarvisHotkeyText(info);
  if (!text) return null;
  return <p data-live-jarvis-hotkey className="mt-2 border-t border-hairline/35 pt-2 text-[11px] leading-4 text-ink-tertiary">{text}</p>;
}
