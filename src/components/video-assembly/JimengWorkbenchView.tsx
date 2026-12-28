// Embedded 即梦AI工作台: jimeng.jianying.com refuses to be framed (X-Frame-Options: SAMEORIGIN),
// so the desktop app mounts it as a sandboxed Electron <webview> guest in its own persistent
// browser partition. Plain browsers and servers cannot mount that tag and get a browser fallback.
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ExternalLink, RotateCw } from "lucide-react";

import { openExternalLink } from "@/lib/app-links";
import { t } from "@/lib/i18n";
import { JIMENG_WORKBENCH_URL } from "./catalog";

export const JIMENG_WEBVIEW_LOAD_TIMEOUT_MS = 25_000;
const JIMENG_PARTITION = "persist:jimeng";

type FrameStatus = "loading" | "loaded" | "timeout" | "error";

export function JimengWorkbenchView({ onBack }: { onBack: () => void }) {
  // The Electron preload exposes window.ogb; plain browser tabs have no <webview> guest support.
  const desktop = typeof window !== "undefined" && typeof window.ogb?.platform === "string";
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<FrameStatus>("loading");

  useEffect(() => {
    if (!desktop) return;
    const host = hostRef.current;
    if (!host) return;
    setStatus("loading");
    let cancelled = false;
    // Created imperatively: React's JSX typings do not know Electron's <webview> tag.
    const view = document.createElement("webview");
    view.setAttribute("data-jimeng-webview", "");
    view.setAttribute("src", JIMENG_WORKBENCH_URL);
    view.setAttribute("partition", JIMENG_PARTITION);
    view.setAttribute("allowpopups", "");
    view.setAttribute("title", t("videoAssembly.app.jimengWorkbench.name"));
    view.setAttribute("allow", "fullscreen; autoplay; clipboard-write; encrypted-media");
    view.className = "flex h-full w-full flex-1 border-0 bg-[#0b0c0e]";
    const onLoad = () => { if (!cancelled) setStatus("loaded"); };
    const onFail = (event: Event) => {
      const detail = event as Event & { errorCode?: number; isMainFrame?: boolean };
      if (detail.isMainFrame === false || detail.errorCode === -3) return;
      if (!cancelled) setStatus("error");
    };
    view.addEventListener("did-finish-load", onLoad);
    view.addEventListener("did-fail-load", onFail);
    host.replaceChildren(view);
    return () => {
      cancelled = true;
      view.removeEventListener("did-finish-load", onLoad);
      view.removeEventListener("did-fail-load", onFail);
      view.remove();
    };
  }, [attempt, desktop]);

  useEffect(() => {
    if (status !== "loading") return;
    const timer = window.setTimeout(() => {
      setStatus((current) => (current === "loading" ? "timeout" : current));
    }, JIMENG_WEBVIEW_LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [attempt, status]);

  const reload = () => setAttempt((value) => value + 1);
  const openInBrowser = () => { void openExternalLink(JIMENG_WORKBENCH_URL).catch(() => undefined); };
  const stalled = status === "timeout" || status === "error";
  const name = t("videoAssembly.app.jimengWorkbench.name");

  return (
    <section data-jimeng-workbench-view="" data-jimeng-workbench-status={status} aria-label={name} className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[#0b0c0e] text-[#eef0f3]">
      <header className="flex shrink-0 items-center gap-2 border-b border-[#22252b] bg-[#0e1013] px-4 py-2.5">
        <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-[7px] text-[12px] font-extrabold" style={{ background: "#123a4a", color: "#5eead4" }}>梦</span>
        <h1 className="min-w-0 truncate text-[14px] font-semibold text-ink">{name}</h1>
        <span className="shrink-0 rounded-[5px] bg-[#1e3a5f] px-1.5 py-px text-[10px] font-medium text-[#7db8ff]">{t("videoAssembly.app.jimengWorkbench.tag")}</span>
        <div className="min-w-0 flex-1" />
        <button type="button" data-jimeng-workbench-reload="" className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#2c3139] px-2.5 py-1.5 text-[12px] text-[#c9d1dc] transition-colors hover:bg-[#1d2127] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#63a8ff]" disabled={desktop && status === "loading"} aria-label={t("videoAssembly.jimengWeb.reload")} title={t("videoAssembly.jimengWeb.reload")} onClick={reload}>
          <RotateCw size={13} aria-hidden="true" />
          <span className="hidden sm:inline">{t("videoAssembly.jimengWeb.reload")}</span>
        </button>
        <button type="button" data-jimeng-workbench-open-external="" className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#2c3139] px-2.5 py-1.5 text-[12px] text-[#c9d1dc] transition-colors hover:bg-[#1d2127] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#63a8ff]" onClick={openInBrowser}>
          <ExternalLink size={13} aria-hidden="true" />
          <span className="hidden sm:inline">{t("videoAssembly.jimengWeb.openInBrowser")}</span>
        </button>
        <button type="button" data-jimeng-workbench-back="" className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#e9edf2] px-3 py-1.5 text-[12px] font-semibold text-[#111] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#63a8ff]" onClick={onBack}>
          <ArrowLeft size={13} aria-hidden="true" />
          {t("videoAssembly.jimengWeb.back")}
        </button>
      </header>

      <div className="relative min-h-0 min-w-0 flex-1">
        {desktop ? (
          <div ref={hostRef} data-jimeng-webview-host="" className="h-full w-full" />
        ) : (
          <div data-jimeng-web-fallback="" role="note" className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-[13px] leading-relaxed text-[#9aa3ae]">
            <p className="max-w-sm">{t("videoAssembly.jimengWeb.desktopOnly")}</p>
            <button type="button" data-jimeng-web-fallback-open="" className="rounded-xl bg-[#e9edf2] px-4 py-2 text-[12.5px] font-semibold text-[#111] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#63a8ff]" onClick={openInBrowser}>{t("videoAssembly.jimengWeb.openInBrowser")}</button>
          </div>
        )}

        {desktop && status === "loading" && (
          <div data-jimeng-web-loading="" role="status" aria-live="polite" className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#0b0c0e] px-6 text-center text-[13px] text-[#9aa3ae]">
            <span className="size-5 animate-spin rounded-full border-2 border-[#2a2f37] border-t-[#c4b5fd] motion-reduce:animate-none" aria-hidden="true" />
            <p>{t("videoAssembly.jimengWeb.loading")}</p>
          </div>
        )}

        {desktop && stalled && (
          <div data-jimeng-web-error={status} role="alert" className="absolute inset-0 flex items-center justify-center bg-[#0b0c0e]/95 p-6 backdrop-blur-sm">
            <div className="max-w-sm rounded-2xl border border-[#2c3139] bg-[#14161a] p-6 text-center">
              <p className="text-[14px] font-medium text-[#eef0f3]">{t(status === "timeout" ? "videoAssembly.jimengWeb.timeoutTitle" : "videoAssembly.jimengWeb.errorTitle")}</p>
              <p className="mt-2 text-[12.5px] leading-relaxed text-[#9aa3ae]">{t("videoAssembly.jimengWeb.stalledBody")}</p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button type="button" data-jimeng-web-retry="" className="rounded-xl bg-[#e9edf2] px-4 py-2 text-[12.5px] font-semibold text-[#111] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#63a8ff]" onClick={reload}>{t("videoAssembly.jimengWeb.retry")}</button>
                <button type="button" data-jimeng-web-open-external="" className="rounded-xl border border-[#2c3139] px-4 py-2 text-[12.5px] font-semibold text-[#c9d1dc] transition-colors hover:bg-[#1d2127] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#63a8ff]" onClick={openInBrowser}>{t("videoAssembly.jimengWeb.openInBrowser")}</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
