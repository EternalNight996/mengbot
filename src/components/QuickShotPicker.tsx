import { useEffect, useMemo, useRef, useState } from "react";
import { cropQuickShot, quickShotLayout, quickShotSelection, type QuickShotCapture, type QuickShotRect } from "@/lib/quick-shot";
import { t } from "@/lib/i18n";

/** Full-window screenshot shown inside MengBot so the person can drag the region to attach. Alt+A stays app-local. */
export function QuickShotPicker({ shot, onCancel, onPick }: { shot: QuickShotCapture; onCancel: () => void; onPick: (rect: QuickShotRect, blob: Blob) => void }) {
  const [drag, setDrag] = useState<{ ax: number; ay: number; bx: number; by: number } | null>(null);
  const [viewport, setViewport] = useState({ width: typeof window === "undefined" ? 1280 : window.innerWidth, height: typeof window === "undefined" ? 800 : window.innerHeight });
  const busy = useRef(false);
  useEffect(() => {
    const resize = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onCancel(); } };
    window.addEventListener("resize", resize); window.addEventListener("keydown", key, true);
    return () => { window.removeEventListener("resize", resize); window.removeEventListener("keydown", key, true); };
  }, [onCancel]);
  const view = useMemo(() => quickShotLayout(viewport.width, viewport.height, shot.width, shot.height), [viewport, shot]);
  const rect = drag ? quickShotSelection(drag.ax, drag.ay, drag.bx, drag.by, viewport.width, viewport.height, shot.width, shot.height) : null;
  const display = rect ? {
    left: view.left + rect.x * view.scale, top: view.top + rect.y * view.scale,
    width: rect.width * view.scale, height: rect.height * view.scale,
  } : null;
  return (
    <div className="fixed inset-0 z-[120] select-none overflow-hidden bg-black/70" role="dialog" aria-modal="true" aria-label={t("composer.quickShot.select")}
      onContextMenu={(event) => { event.preventDefault(); onCancel(); }}>
      <img src={shot.dataUrl} alt="" draggable={false} className="pointer-events-none absolute max-w-none opacity-70" style={{ left: view.left, top: view.top, width: view.width, height: view.height }} />
      {display && <div className="pointer-events-none absolute border-2 border-white bg-transparent shadow-[0_0_0_9999px_rgba(0,0,0,0.55)]" style={display} />}
      <div className="pointer-events-none absolute left-1/2 top-4 -translate-x-1/2 rounded-full bg-black/75 px-4 py-1.5 text-[13px] text-white">{t("composer.quickShot.hint")}</div>
      <div className="absolute inset-0 cursor-crosshair" data-quick-shot-surface
        onPointerDown={(event) => {
          if (event.button !== 0 || !event.currentTarget.hasPointerCapture(event.pointerId)) { event.currentTarget.setPointerCapture(event.pointerId); }
          if (event.button !== 0) return;
          setDrag({ ax: event.clientX, ay: event.clientY, bx: event.clientX, by: event.clientY });
        }}
        onPointerMove={(event) => setDrag((current) => current ? { ...current, bx: event.clientX, by: event.clientY } : null)}
        onPointerUp={(event) => {
          const picked = quickShotSelection(drag?.ax ?? event.clientX, drag?.ay ?? event.clientY, event.clientX, event.clientY, viewport.width, viewport.height, shot.width, shot.height);
          if (!picked || busy.current) { setDrag(null); return; }
          busy.current = true;
          void cropQuickShot(shot, picked).then((blob) => onPick(picked, blob)).catch(() => onCancel());
        }}
      />
    </div>
  );
}
