import { useEffect, useRef } from "react";
import { edgeSwipeIntent, edgeSwipeStart } from "./edge-swipe";

/**
 * 在会话页挂一次：左边缘右滑 = 返回列表（history.back）。
 * 只在手机宽度 + 会话页启用，桌面端完全不注册监听。
 */
export function useEdgeSwipeBack(enabled: boolean, onBack: () => void) {
  const backRef = useRef(onBack);
  backRef.current = onBack;

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;
    let active = false;
    let startX = 0;
    let startY = 0;
    let pointerId = -1;

    const down = (event: PointerEvent) => {
      if (!edgeSwipeStart({ startX: event.clientX, pointerType: event.pointerType })) return;
      active = true;
      startX = event.clientX;
      startY = event.clientY;
      pointerId = event.pointerId;
    };
    const move = (event: PointerEvent) => {
      if (!active || event.pointerId !== pointerId) return;
      const intent = edgeSwipeIntent({
        startX,
        dx: event.clientX - startX,
        dy: event.clientY - startY,
        pointerType: event.pointerType,
      });
      if (intent === "ignore") {
        active = false;
        return;
      }
      if (intent === "back") {
        active = false;
        backRef.current();
      }
    };
    const end = () => {
      active = false;
      pointerId = -1;
    };

    // Capture phase: a message list that stops pointer events must not swallow the gesture before it starts.
    window.addEventListener("pointerdown", down, { passive: true, capture: true });
    window.addEventListener("pointermove", move, { passive: true, capture: true });
    window.addEventListener("pointerup", end, { passive: true, capture: true });
    window.addEventListener("pointercancel", end, { passive: true, capture: true });
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", end, true);
      window.removeEventListener("pointercancel", end, true);
    };
  }, [enabled]);
}
