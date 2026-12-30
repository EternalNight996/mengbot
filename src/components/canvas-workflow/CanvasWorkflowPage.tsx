// The canvas workflow tool is the hosted MXAI workbench, not a bundled demo.
//
// The vendor's real product is loaded straight from https://www.mxai.cn/home/ in its own
// cross-origin frame. MengBot does not fetch or rewrite its document, does not inject scripts
// into it, and has no postMessage bridge with it. Whatever session the person already has in
// that frame's own cookie jar is between them and MXAI; this shell only gives it a slot.
import { ExternalLink, Home, RotateCw, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { MXAI_WORKBENCH_URL } from "../../../shared/mxai-workbench.mjs";
import { openExternalLink } from "@/lib/app-links";
import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";

export { MXAI_WORKBENCH_URL };

/** How long a frame may go without a load event before the shell offers a way out. */
export const MXAI_WORKBENCH_LOAD_TIMEOUT_MS = 30_000;

/**
 * The least this remote, cross-origin product needs to be itself:
 * - scripts, same-origin: its SPA bundle and its own cookies/localStorage (login session);
 * - forms: sign-in and plain form submissions;
 * - popups, popups-to-escape-sandbox: OAuth / pay / help windows it opens are third-party pages
 *   that must not inherit this frame's sandbox;
 * - downloads: exports it hands to the browser.
 * Deliberately absent: top navigation (the workbench may never steer the MengBot window),
 * modals, pointer lock, presentation and storage access.
 */
export const MXAI_WORKBENCH_SANDBOX = "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads";

/** Permissions Policy delegated to the frame; the host's own permission handlers still decide each request. */
export const MXAI_WORKBENCH_ALLOW = "fullscreen; autoplay; clipboard-write; encrypted-media";

type FrameStatus = "loading" | "loaded" | "timeout" | "error";

/**
 * Dedicated embed shell for the MXAI online workbench.
 *
 * The frame is mounted immediately so it can actually load. A status layer covers it until the
 * frame's load event, then gets out of the way for good. Load only means the frame fired its
 * load event — it says nothing about whether MXAI is logged in or finished rendering.
 */
export function CanvasWorkflowPage() {
  const { dispatch } = useStore();
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<FrameStatus>("loading");
  const frameRef = useRef<HTMLIFrameElement | null>(null);

  // React does not wire `error` on an iframe element, so listen to the node itself. A failed
  // navigation does not always emit it either; the timeout above stays the dependable signal.
  useEffect(() => {
    const node = frameRef.current;
    if (!node) return;
    const onFrameError = () => setStatus("error");
    node.addEventListener("error", onFrameError);
    return () => node.removeEventListener("error", onFrameError);
  }, [attempt]);

  useEffect(() => {
    if (status !== "loading") return;
    const timer = window.setTimeout(() => {
      setStatus((current) => (current === "loading" ? "timeout" : current));
    }, MXAI_WORKBENCH_LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [attempt, status]);

  // A new key is the only way this shell asks for a fresh load: it drops the old document and
  // its state, so every retry/reload starts from the same honest "loading" state.
  const reload = () => {
    setStatus("loading");
    setAttempt((value) => value + 1);
  };
  const openInBrowser = () => {
    void openExternalLink(MXAI_WORKBENCH_URL).catch(() => undefined);
  };

  // Main hands each app window a private frame name; the app's frame guard only lets that frame
  // load a foreign page (electron/app-frame-guard.mjs). Absent in a plain browser.
  const frameName = window.ogb?.webPanelFrame;
  const stalled = status === "timeout" || status === "error";

  return (
    <section
      data-canvas-workflow=""
      data-canvas-workflow-status={status}
      aria-label="画布工作流"
      aria-busy={status === "loading"}
      className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-app text-ink"
    >
      <header className="flex shrink-0 items-center gap-2 border-b border-hairline/40 bg-app px-4 py-2.5">
        <Sparkles size={16} className="shrink-0 text-ink-secondary" aria-hidden="true" />
        <h1 className="min-w-0 truncate text-[14px] font-semibold text-ink">MXAI 工作台</h1>
        <span className="shrink-0 rounded-full border border-hairline/60 px-2 py-0.5 text-[11px] leading-4 text-ink-secondary">在线版</span>
        <div className="min-w-0 flex-1" />
        <button
          type="button"
          data-canvas-workflow-reload=""
          className="ui-icon-button shrink-0"
          aria-label={t("webPanels.page.reload")}
          title={t("webPanels.page.reload")}
          onClick={reload}
        >
          <RotateCw size={16} aria-hidden="true" />
        </button>
        <button type="button" data-canvas-workflow-open-external="" className="ui-button shrink-0" onClick={openInBrowser}>
          <ExternalLink size={14} aria-hidden="true" />
          {t("webPanels.page.openInBrowser")}
        </button>
        <button
          type="button"
          data-canvas-workflow-back=""
          className="ui-button shrink-0"
          onClick={() => dispatch({ type: "showChat" })}
        >
          <Home size={14} aria-hidden="true" />
          {t("webPanels.page.backHome")}
        </button>
      </header>

      <div className="relative min-h-0 min-w-0 flex-1">
        <iframe
          key={attempt}
          ref={frameRef}
          data-canvas-workflow-frame=""
          src={MXAI_WORKBENCH_URL}
          name={frameName}
          title="MXAI 工作台"
          sandbox={MXAI_WORKBENCH_SANDBOX}
          allow={MXAI_WORKBENCH_ALLOW}
          onLoad={() => setStatus("loaded")}
          className="block h-full w-full border-0 bg-app"
        />

        {status === "loading" ? (
          <div
            data-canvas-workflow-loading=""
            role="status"
            aria-live="polite"
            className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-app px-6 text-center"
          >
            <span className="size-5 animate-spin rounded-full border-2 border-hairline border-t-ink-secondary motion-reduce:animate-none" aria-hidden="true" />
            <p className="text-sm text-ink-secondary">正在加载 MXAI 工作台…</p>
          </div>
        ) : null}

        {stalled ? (
          <div
            data-canvas-workflow-error={status}
            role="alert"
            className="absolute inset-0 flex items-center justify-center bg-app/95 p-6 backdrop-blur-sm"
          >
            <div className="max-w-sm rounded-2xl border border-hairline/60 bg-app p-6 text-center shadow-lg">
              <p className="text-[15px] font-medium text-ink">
                {status === "timeout" ? "MXAI 工作台加载较慢或未能完成" : "MXAI 工作台未能加载"}
              </p>
              <p className="mt-2 text-sm text-ink-secondary">可以重试，或在浏览器中打开。</p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button type="button" data-canvas-workflow-retry="" className="ui-button ui-button-primary" onClick={reload}>
                  <RotateCw size={14} aria-hidden="true" />
                  重试
                </button>
                <button type="button" data-canvas-workflow-open-external="" className="ui-button" onClick={openInBrowser}>
                  <ExternalLink size={14} aria-hidden="true" />
                  {t("webPanels.page.openInBrowser")}
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
