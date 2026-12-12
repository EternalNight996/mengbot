/**
 * Standalone-only probe. A home-screen icon cannot be pointed at a debug URL, so the app reports for itself:
 * one beacon at boot, and one per tap saying which element was under the finger and whether the browser
 * followed it with a click. The reports land in the edge access log as /_diag?…, which is enough to tell a
 * dead click from a dead touch without asking anyone to read a screen.
 */
const REPORT_PATH = "/_diag";

function standaloneMode(): boolean {
  if (typeof window === "undefined") return false;
  const byMedia = window.matchMedia?.("(display-mode: standalone)").matches === true;
  const byLegacy = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return byMedia || byLegacy;
}

export function installStandaloneProbe(): void {
  if (!standaloneMode()) return;

  const send = (kind: string, extra = "") => {
    try {
      const query = "ev=" + encodeURIComponent(kind)
        + "&ua=" + encodeURIComponent(navigator.userAgent.slice(0, 100))
        + "&sa=1"
        + "&vw=" + window.innerWidth + "x" + window.innerHeight
        + "&vh=" + (window.visualViewport ? Math.round(window.visualViewport.height) : 0)
        + extra
        + "&ts=" + Date.now();
      (new Image()).src = REPORT_PATH + "?" + query;
    } catch {
      /* a failed report must never affect the app */
    }
  };

  send("sa-load");

  let lastClickAt = 0;
  document.addEventListener("click", () => { lastClickAt = Date.now(); }, true);

  document.addEventListener("touchend", (event) => {
    const touch = event.changedTouches[0];
    if (!touch) return;
    const hit = document.elementFromPoint(touch.clientX, touch.clientY) as HTMLElement | null;
    const described = hit
      ? hit.tagName + (hit.id ? "#" + hit.id : "") + (typeof hit.className === "string" && hit.className ? "." + hit.className.split(" ")[0] : "")
      : "none";
    const clicksBefore = lastClickAt;
    window.setTimeout(() => {
      send("sa-touch", "&el=" + encodeURIComponent(described) + "&click=" + (lastClickAt > clicksBefore ? "1" : "0")
        + "&x=" + Math.round(touch.clientX) + "&y=" + Math.round(touch.clientY));
    }, 400);
  }, { capture: true, passive: true });
}
