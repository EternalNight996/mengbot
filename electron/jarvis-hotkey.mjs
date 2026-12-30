// Global keyboard summon for the real-time voice assistant orb: one press starts a Live call (or returns to the running one) and folds the
// main window into the orb. Windows reserves Alt+Space for the window menu, and other apps (PowerToys Run, input methods)
// may hold it too, so registration is best-effort with one documented fallback and never throws into app startup.

export const JARVIS_HOTKEYS = Object.freeze({ primary: "Alt+Space", fallback: "Control+Alt+Space" });

/** Friendly label for logs, settings and the shortcut note: "Control+Alt+Space" reads "Ctrl + Alt + Space". */
export function acceleratorLabel(accelerator) {
  if (typeof accelerator !== "string" || !accelerator.trim()) return "";
  return accelerator.split("+").map((part) => (part === "Control" ? "Ctrl" : part === "CommandOrControl" ? "Ctrl" : part)).join(" + ");
}

/**
 * Tries Alt+Space, then Control+Alt+Space when the first is refused or throws. Returns the outcome and a dispose() that
 * unregisters whichever accelerator was actually taken (safe to call more than once, and on app quit).
 */
export function registerJarvisHotkey({ globalShortcut, onPress, log = () => {} }) {
  const failures = [];
  const safe = (what, run) => { try { return run(); } catch (error) { log("[voice-assistant] hotkey " + what + " failed: " + (error?.message ?? error)); return false; } };
  for (const [accelerator, role] of [[JARVIS_HOTKEYS.primary, "primary"], [JARVIS_HOTKEYS.fallback, "fallback"]]) {
    const available = safe("probe " + accelerator, () => (typeof globalShortcut.isRegistered === "function" ? !globalShortcut.isRegistered(accelerator) : true));
    if (!available) {
      failures.push({ accelerator, reason: "already-registered" });
      continue;
    }
    let registered = false;
    try {
      registered = globalShortcut.register(accelerator, () => {
        try { onPress(); } catch (error) { log("[voice-assistant] hotkey action failed: " + (error?.message ?? error)); }
      }) === true;
    } catch (error) {
      failures.push({ accelerator, reason: error?.message ?? String(error) });
      registered = false;
    }
    if (!registered) {
      if (!failures.some((item) => item.accelerator === accelerator)) failures.push({ accelerator, reason: "refused" });
      log("[voice-assistant] hotkey " + accelerator + " is unavailable (another app or the system owns it)");
      continue;
    }
    const usingFallback = role === "fallback";
    if (usingFallback) log("[voice-assistant] " + JARVIS_HOTKEYS.primary + " is unavailable; using fallback " + JARVIS_HOTKEYS.fallback);
    else log("[voice-assistant] hotkey registered: " + accelerator);
    let disposed = false;
    const info = () => ({
      primary: JARVIS_HOTKEYS.primary,
      fallback: JARVIS_HOTKEYS.fallback,
      registered: accelerator,
      accelerator,
      label: acceleratorLabel(accelerator),
      usingFallback,
      failures: failures.map((item) => ({ ...item })),
    });
    return {
      ok: true,
      usingFallback,
      accelerator,
      failures,
      info,
      dispose() {
        if (disposed) return;
        disposed = true;
        try { globalShortcut.unregister(accelerator); } catch { /* app is already tearing shortcuts down */ }
      },
    };
  }
  log("[voice-assistant] no global hotkey could be registered (" + JARVIS_HOTKEYS.primary + " and " + JARVIS_HOTKEYS.fallback + " are unavailable); use the Float button in the Live call bar");
  const info = () => ({ primary: JARVIS_HOTKEYS.primary, fallback: JARVIS_HOTKEYS.fallback, registered: null, accelerator: null, label: "", usingFallback: false, failures: failures.map((item) => ({ ...item })) });
  return { ok: false, usingFallback: false, accelerator: null, failures, info, dispose() {} };
}
