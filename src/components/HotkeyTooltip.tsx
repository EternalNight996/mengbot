// Lightweight hover/focus shortcut hint for the real-time voice assistant entry: a pointer-events-none tooltip that
// names the shortcut that actually answers (window.ogb.jarvis.hotkeyInfo: Alt+Space, the Ctrl+Alt+Space fallback,
// or unavailable). A browser without the bridge still gets the ordinary hint, just no keycaps.
import { useCallback, useEffect, useId, useRef, useState, type FocusEventHandler } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { jarvisHotkeyKeys } from "@/lib/jarvis-hotkey";
import type { JarvisHotkeyInfo } from "@/lib/jarvis-orb-bridge";

/** Hover intent delay; keyboard focus-visible opens the hint at once. */
export const HOTKEY_TIP_DELAY_MS = 300;

export interface HotkeyTipHoverProps {
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onFocus: FocusEventHandler<HTMLButtonElement>;
  onBlur: FocusEventHandler<HTMLButtonElement>;
}

export interface HotkeyTip {
  /** True when this button is the real-time call entry the shortcut describes. */
  enabled: boolean;
  open: boolean;
  hotkey: JarvisHotkeyInfo | null | undefined;
  tooltipId: string;
  /** Put on the button: present only while the tooltip is showing. */
  describedBy: string | undefined;
  hoverProps: HotkeyTipHoverProps;
}

/** Asks the desktop bridge which accelerator is registered whenever the hint is enabled; absent bridge or older build stays undefined. */
function useJarvisHotkey(enabled: boolean): JarvisHotkeyInfo | null | undefined {
  const [info, setInfo] = useState<JarvisHotkeyInfo | null | undefined>(undefined);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const bridge = typeof window === "undefined" ? undefined : window.ogb?.jarvis;
    const ask = bridge?.hotkeyInfo;
    if (typeof ask !== "function") return;
    let pending: Promise<JarvisHotkeyInfo | null>;
    try {
      pending = Promise.resolve(ask.call(bridge));
    } catch {
      setInfo(null);
      return;
    }
    void pending.then((next) => { if (alive) setInfo(next ?? null); }).catch(() => { if (alive) setInfo(null); });
    return () => { alive = false; };
  }, [enabled]);
  return enabled ? info : undefined;
}

/**
 * Hover/focus tooltip state for one shortcut entry. Hover opens after {@link HOTKEY_TIP_DELAY_MS}; keyboard
 * focus-visible opens at once; mouse leave, blur, Escape, window blur and disabling all close it. The button keeps
 * the ARIA contract: aria-describedby points at the tooltip only while it is shown, so a hidden id is never named.
 */
export function useHotkeyTip(enabled: boolean): HotkeyTip {
  const tooltipId = useId();
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearTimer = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);
  const hide = useCallback(() => {
    clearTimer();
    setOpen(false);
  }, [clearTimer]);
  useEffect(() => clearTimer, [clearTimer]);
  useEffect(() => {
    if (!enabled) hide();
  }, [enabled, hide]);
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") hide(); };
    const onWindowBlur = () => hide();
    document.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("blur", onWindowBlur);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("blur", onWindowBlur);
    };
  }, [open, hide]);
  const onMouseEnter = useCallback(() => {
    if (!enabled) return;
    clearTimer();
    timer.current = setTimeout(() => { timer.current = null; setOpen(true); }, HOTKEY_TIP_DELAY_MS);
  }, [enabled, clearTimer]);
  const onMouseLeave = useCallback(() => { clearTimer(); setOpen(false); }, [clearTimer]);
  const onFocus = useCallback<FocusEventHandler<HTMLButtonElement>>((event) => {
    if (!enabled) return;
    let visible = true;
    try { visible = typeof event.target.matches === "function" ? event.target.matches(":focus-visible") : true; } catch { visible = true; }
    if (!visible) return;
    clearTimer();
    setOpen(true);
  }, [enabled, clearTimer]);
  const onBlur = useCallback<FocusEventHandler<HTMLButtonElement>>((event) => {
    const next = event.relatedTarget;
    if (next && event.currentTarget.contains(next as Node)) return;
    clearTimer();
    setOpen(false);
  }, [clearTimer]);
  const hotkey = useJarvisHotkey(enabled);
  const shown = enabled && open;
  return {
    enabled,
    open: shown,
    hotkey,
    tooltipId,
    describedBy: shown ? tooltipId : undefined,
    hoverProps: { onMouseEnter, onMouseLeave, onFocus, onBlur },
  };
}

const KEYCAP = "inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-md border border-hairline bg-raised px-1.5 font-sans text-[10.5px] font-semibold leading-none tracking-wide text-ink shadow-[0_1px_0_rgba(0,0,0,0.28),inset_0_1px_0_rgba(255,255,255,0.05)]";

export interface HotkeyTooltipProps {
  id: string;
  open: boolean;
  hotkey: JarvisHotkeyInfo | null | undefined;
  /** `call`: the real-time call entry in the composer. `float`: the floating-bar button on a running call. */
  variant?: "call" | "float";
  placement?: "top" | "bottom";
  align?: "end" | "center";
}

/** The tooltip itself: first line names the real-time voice assistant and the action with the actual keycaps at the right; second line says what happens. */
export function HotkeyTooltip({ id, open, hotkey, variant = "call", placement = "top", align = "end" }: HotkeyTooltipProps) {
  if (!open) return null;
  const cap = jarvisHotkeyKeys(hotkey);
  const title = t("call.hotkey.title");
  const action = t(variant === "float" ? "call.hotkey.floatAction" : "call.hotkey.liveCall");
  const hint = cap.kind === "unavailable"
    ? t("call.hotkey.unavailableHint")
    : t(variant === "float" ? "call.hotkey.floatHint" : "call.hotkey.callHint");
  const keycaps = cap.kind === "keys" ? cap.keys.split(/\s*\+\s*/).filter(Boolean) : [];
  return (
    <div
      id={id}
      role="tooltip"
      data-testid="hotkey-tooltip"
      data-variant={variant}
      data-placement={placement}
      data-hotkey-state={cap.kind}
      className={cn(
        "animate-pop-in pointer-events-none absolute z-50 w-max max-w-[min(19rem,calc(100vw-1.5rem))] rounded-xl border border-hairline/70 bg-card px-3 py-2.5 text-left text-ink shadow-2xl",
        placement === "top" ? "bottom-full mb-2" : "top-full mt-2",
        align === "center" ? "left-1/2 -translate-x-1/2" : "right-0",
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-[12.5px] font-semibold leading-4 text-ink">{title}</span>
          <span className="shrink-0 rounded-full border border-hairline/60 bg-raised/70 px-1.5 py-px text-[10px] font-medium leading-4 text-ink-secondary">{action}</span>
        </div>
        {cap.kind === "keys" && (
          <span
            role="img"
            aria-label={cap.keys}
            title={cap.usingFallback ? t("call.hotkey.fallbackHint") : undefined}
            data-testid="hotkey-keys"
            data-hotkey-fallback={cap.usingFallback ? "true" : undefined}
            className="flex shrink-0 items-center gap-1"
          >
            {keycaps.map((key, index) => (
              <span key={`${key}-${index}`} className="contents">
                {index > 0 && <span aria-hidden="true" className="text-[10.5px] font-medium leading-none text-ink-tertiary">+</span>}
                <kbd className={KEYCAP}>{key}</kbd>
              </span>
            ))}
          </span>
        )}
        {cap.kind === "unavailable" && (
          <span data-testid="hotkey-unavailable" title={t("call.hotkey.unavailableHint")} className="shrink-0 rounded-md border border-warning/30 bg-warning/10 px-1.5 py-0.5 text-[10.5px] font-medium leading-4 text-warning">
            {t("call.hotkey.unavailable")}
          </span>
        )}
      </div>
      <p data-testid="hotkey-hint" className="mt-1.5 text-[11.5px] leading-4 text-ink-secondary">{hint}</p>
    </div>
  );
}
