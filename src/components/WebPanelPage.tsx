// A pinned web page shown in place of the chat, like Team map. The page is
// framed under the name main gave this page — the app's own frame guard lets
// that one frame load anything, and no other — with a sandbox and no referrer;
// a page that refuses framing (or never loads) falls back to a button that
// opens it in the browser.
import { ExternalLink, Globe, Home, LogOut, RotateCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { openExternalLink } from "@/lib/app-links";
import { t } from "@/lib/i18n";
import { grantPanelConsent, hasPanelConsent, panelOrigin } from "@/lib/web-panel-consent";
import { useWebPanelEntries } from "@/lib/web-panel-preferences";
import { isAppOrigin, isLocalPageUrl } from "@/lib/web-panels";
import { api } from "@/state/api";
import { useStore } from "@/state/store";

const LOAD_TIMEOUT_MS = 10_000;
/** Endpoints a framed page may expose for signing out. Tried in order; the first that answers wins. */
const SIGN_OUT_PATHS = ["/api/auth/logout", "/logout", "/api/logout"];

/**
 * Sign out of a framed page, best effort.
 *
 * A cross-origin frame's cookies cannot be cleared from here, so this asks the page itself to end its session.
 * The call carries credentials, so a page that allows this origin from its CORS policy signs out; one that does not
 * keeps its session, which is the same behaviour as before this existed.
 */
function signOutOfPanel(url: string): void {
  let origin: string;
  try {
    origin = new URL(url).origin;
  } catch {
    return;
  }
  if (origin === window.location.origin) return;
  for (const path of SIGN_OUT_PATHS) {
    void fetch(origin + path, { method: "POST", credentials: "include", mode: "cors", keepalive: true })
      .then((response) => {
        if (response.ok) return;
      })
      .catch(() => undefined);
  }
}

export function WebPanelPage() {
  const { state, dispatch } = useStore();
  const panels = useWebPanelEntries();
  const panel = panels.find((entry) => entry.id === state.webPanelId);
  const [reloads, setReloads] = useState(0);
  const [status, setStatus] = useState<"loading" | "loaded" | "failed">("loading");
  // A page's own scripts run with this window's storage, so the first visit to an origin asks first. The answer is
  // per origin, kept in the renderer (lib/web-panel-consent.ts).
  const [allowed, setAllowed] = useState(() => (panel ? hasPanelConsent(panel.url) : false));
  const [refusedUrl, setRefusedUrl] = useState<string>();
  const [unreachableUrl, setUnreachableUrl] = useState<string>();

  // A removed panel leaves nothing to show: go back to the conversation.
  useEffect(() => {
    if (!panel) dispatch({ type: "showChat" });
  }, [panel, dispatch]);

  // Signing out on switch: a page that keeps a session (the mall) signs out when the person leaves it, so
  // switching panels never leaves the previous account one click away. Best effort — a page without the
  // endpoint, or one whose CORS policy refuses this origin, keeps its own session as before.
  const previousPanelId = useRef<string | undefined>(state.webPanelId);
  useEffect(() => {
    const leavingId = previousPanelId.current;
    previousPanelId.current = state.webPanelId;
    if (!leavingId || leavingId === state.webPanelId) return;
    const leaving = panels.find((entry) => entry.id === leavingId);
    if (leaving) signOutOfPanel(leaving.url);
  }, [state.webPanelId, panels]);

  // A different page (or the same one after a re-point) starts the question again.
  useEffect(() => {
    setAllowed(panel ? hasPanelConsent(panel.url) : false);
  }, [panel?.url]);

  useEffect(() => {
    setStatus("loading");
    const timer = setTimeout(() => setStatus((current) => (current === "loading" ? "failed" : current)), LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [panel?.url, reloads]);

  // The browser fires load on a frame it refused or never reached, so only the page's own answer, read by the
  // server, tells: its headers refuse framing, or a local page did not answer at all because nothing is there.
  useEffect(() => {
    const url = panel?.url;
    if (!url || !allowed) return;
    const check = new AbortController();
    api<{ framing?: string; reachable?: boolean | null }>(`/api/web-panels/framing?url=${encodeURIComponent(url)}&origin=${encodeURIComponent(window.location.origin)}`, { background: true, signal: check.signal })
      .then(({ framing, reachable }) => {
        setRefusedUrl(framing === "blocked" ? url : undefined);
        setUnreachableUrl(framing !== "blocked" && reachable === false && isLocalPageUrl(url) ? url : undefined);
      }, () => undefined);
    return () => check.abort();
  }, [panel?.url, reloads, allowed]);

  if (!panel) return null;
  const refused = refusedUrl === panel.url;
  const unreachable = unreachableUrl === panel.url;
  const openInBrowser = () => void openExternalLink(panel.url).catch(() => undefined);
  const site = panelOrigin(panel.url) ? new URL(panel.url).host : panel.url;
  // Allowing keeps the answer for this origin, so the same site is never asked twice; a different one still is.
  const allow = () => {
    grantPanelConsent(panel.url);
    setAllowed(true);
  };
  // The name main handed this page: without it the frame guard reads the frame as an app frame and cancels the load
  // (electron/app-frame-guard.mjs). Absent in a browser, where no guard runs.
  const frameName = window.ogb?.webPanelFrame;

  return (
    <main className="flex min-w-0 flex-1 flex-col bg-app" aria-label={panel.name}>
      <header className="flex items-center gap-2 border-b border-hairline/40 px-4 py-2.5">
        <Globe size={16} className="shrink-0 text-ink-secondary" />
        <h1 className="min-w-0 flex-1 truncate text-[14px] font-semibold text-ink" title={panel.url}>{panel.name}</h1>
        <button
          type="button"
          className="ui-icon-button shrink-0"
          aria-label={t("webPanels.page.reload")}
          title={t("webPanels.page.reload")}
          onClick={() => setReloads((n) => n + 1)}
        >
          <RotateCw size={16} />
        </button>
        <button type="button" className="ui-button" onClick={openInBrowser}>
          <ExternalLink size={14} />
          {t("webPanels.page.openInBrowser")}
        </button>
        <button
          type="button"
          className="ui-button"
          title={t("webPanels.page.signOut")}
          onClick={() => {
            signOutOfPanel(panel.url);
            setReloads((n) => n + 1);
          }}
        >
          <LogOut size={14} />
          {t("webPanels.page.signOut")}
        </button>
        <button type="button" className="ui-button" onClick={() => dispatch({ type: "showChat" })}>
          <Home size={14} />
          {t("webPanels.page.backHome")}
        </button>
      </header>
      {!allowed && !isAppOrigin(panel.url, window.location.origin) ? (
        <div data-web-panel-consent className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <Globe size={20} className="text-ink-secondary" />
          <p className="text-[14px] font-medium text-ink">{t("webPanels.consent.title", { site })}</p>
          <p className="max-w-sm text-[13px] text-ink-secondary">{t("webPanels.consent.body", { site })}</p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button type="button" data-web-panel-allow className="ui-button ui-button-primary" onClick={allow}>
              {t("webPanels.consent.allow")}
            </button>
            <button type="button" className="ui-button" onClick={() => dispatch({ type: "showChat" })}>
              {t("webPanels.consent.cancel")}
            </button>
          </div>
        </div>
      ) : refused || unreachable || status === "failed" || isAppOrigin(panel.url, window.location.origin) ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-[14px] font-medium text-ink">{t(unreachable ? "webPanels.page.unreachable" : "webPanels.page.cantEmbed")}</p>
          <p className="max-w-sm text-[13px] text-ink-secondary">{unreachable ? t("webPanels.page.unreachableBody") : refused ? t("webPanels.page.refusedBody", { site: new URL(panel.url).host }) : t("webPanels.page.cantEmbedBody")}</p>
          <button type="button" className="ui-button ui-button-primary" onClick={openInBrowser}>
            {t("webPanels.page.openInBrowser")}
          </button>
        </div>
      ) : (
        <iframe
          key={`${panel.id}:${reloads}`}
          src={panel.url}
          name={frameName}
          title={panel.name}
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-pointer-lock"
          allow="fullscreen; autoplay; gamepad"
          referrerPolicy="no-referrer"
          onLoad={() => setStatus("loaded")}
          onError={() => setStatus("failed")}
          className="min-h-0 w-full flex-1 border-0 bg-app"
        />
      )}
    </main>
  );
}
