/**
 * Some WebView shells deliver touch but never deliver the click that follows it: the page renders,
 * a field can take focus, and every button looks dead. This bridge runs the control under the finger
 * itself, but only when the browser's own click did not arrive — if a real click lands, it does nothing.
 *
 * It listens in the capture phase on the document, so it works for the sign-in page (which renders
 * before the app chunk loads) and for the app itself.
 */
const CLICK_GRACE_MS = 350;

let lastNativeClickAt = 0;

function controlUnderPoint(x: number, y: number): HTMLElement | null {
  const hit = document.elementFromPoint(x, y) as HTMLElement | null;
  if (!hit) return null;
  // Fields focus natively; a synthetic click on them would only complicate the keyboard.
  const control = hit.closest<HTMLElement>(
    "button, a[href], [role='button'], [role='menuitem'], summary, label[for]",
  );
  if (!control) return null;
  if (control.matches("input, textarea, select")) return null;
  if (control.matches("[disabled], [aria-disabled='true']")) return null;
  return control;
}

export function installTouchClickBridge(): () => void {
  if (typeof document === "undefined") return () => {};

  const onClick = () => {
    lastNativeClickAt = Date.now();
  };

  const onTouchEnd = (event: TouchEvent) => {
    if (event.defaultPrevented) return;
    const touch = event.changedTouches[0];
    if (!touch) return;
    const control = controlUnderPoint(touch.clientX, touch.clientY);
    if (!control) return;
    const pressedAt = Date.now();
    // A real click arrives shortly after touchend. Give it first refusal, then act for the shell that
    // never sends one.
    window.setTimeout(() => {
      if (lastNativeClickAt >= pressedAt) return;
      control.click();
    }, CLICK_GRACE_MS);
  };

  document.addEventListener("click", onClick, true);
  document.addEventListener("touchend", onTouchEnd, { capture: true, passive: true });
  return () => {
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("touchend", onTouchEnd, { capture: true });
  };
}
