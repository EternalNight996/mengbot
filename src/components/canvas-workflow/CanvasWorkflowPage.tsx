import { useEffect, useRef, useState } from "react";

import { useStore, type Action } from "@/state/store";

export const CANVAS_RUNTIME_SOURCE = "mengbot-canvas-runtime";

const RUNTIME_SCRIPT_ATTRIBUTE = 'src="./runtime.js"';
const BRIDGE_SCRIPT_ATTRIBUTE = 'src="./host-bridge.js"';
const RUNTIME_HTML_TAG = '<html lang="zh-CN">';
const EMBEDDED_RUNTIME_HTML_TAG = '<html lang="zh-CN" data-mengbot-embedded="true">';

type RuntimeStatus = "loading" | "ready" | "error";

/** The real app action for a tool the user picked inside the embedded canvas runtime. */
export function canvasWorkflowNavigation(view: unknown): Action | null {
  switch (view) {
    case "team-map":
      return { type: "showTeamMap" };
    case "routines":
      return { type: "showRoutines", view: "list" };
    case "files":
      return { type: "showFiles" };
    case "cloud-console":
      return { type: "showCloudConsole" };
    default:
      return null;
  }
}

export function canvasRuntimeEntryUrl(baseUri: string): string {
  return new URL("./canvas-workflow/index.html", baseUri).href;
}

function escapeAttribute(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
}

/**
 * The runtime is injected as a sandboxed srcdoc document so the desktop server's HTML
 * response headers (frame-ancestors/X-Frame-Options, script-src 'self') cannot block it.
 * Its classic scripts stay external and resolve to this app's own deployment root. The marker
 * lets the runtime hide its own navigation and let layout follow the host's main slot width.
 */
export function canvasRuntimeDocument(template: string, baseUri: string): string {
  if (!template.includes(RUNTIME_SCRIPT_ATTRIBUTE) || !template.includes(BRIDGE_SCRIPT_ATTRIBUTE) || !template.includes(RUNTIME_HTML_TAG)) {
    throw new Error("The canvas workflow runtime template is missing its scripts or embed marker.");
  }
  const asset = (file: string) => escapeAttribute(new URL(`./canvas-workflow/${file}`, baseUri).href);
  return template
    .replace(RUNTIME_HTML_TAG, EMBEDDED_RUNTIME_HTML_TAG)
    .replace(RUNTIME_SCRIPT_ATTRIBUTE, `src="${asset("runtime.js")}"`)
    .replace(BRIDGE_SCRIPT_ATTRIBUTE, `src="${asset("host-bridge.js")}"`);
}

/**
 * The bundled canvas workflow runtime, isolated in a script-only sandbox inside the real
 * app's main-view slot. It is an interactive local demo: no bot, model, storage or publishing bridge.
 */
export function CanvasWorkflowPage() {
  const { dispatch } = useStore();
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [documentHtml, setDocumentHtml] = useState<string | null>(null);
  const [status, setStatus] = useState<RuntimeStatus>("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setStatus("loading");
    setDocumentHtml(null);
    const load = async () => {
      try {
        const response = await fetch(canvasRuntimeEntryUrl(document.baseURI));
        if (!response.ok) throw new Error(`Canvas runtime request failed with ${response.status}.`);
        const template = await response.text();
        const next = canvasRuntimeDocument(template, document.baseURI);
        if (live) setDocumentHtml(next);
      } catch {
        if (live) setStatus("error");
      }
    };
    void load();
    return () => {
      live = false;
    };
  }, [attempt]);

  useEffect(() => {
    const receive = (event: MessageEvent) => {
      const frame = frameRef.current;
      if (!frame || event.source !== frame.contentWindow) return;
      const data: unknown = event.data;
      if (!data || typeof data !== "object") return;
      const message = data as { source?: unknown; type?: unknown; view?: unknown };
      if (message.source !== CANVAS_RUNTIME_SOURCE) return;
      if (message.type === "ready") {
        setStatus("ready");
        return;
      }
      if (message.type === "error") {
        setStatus("error");
        return;
      }
      if (message.type !== "navigate") return;
      const action = canvasWorkflowNavigation(message.view);
      if (action) dispatch(action);
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [dispatch]);

  return (
    <section
      data-canvas-workflow=""
      aria-label="画布工作流"
      className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[#121212] text-[#f5f5f5]"
    >
      {status === "error" ? (
        <div role="alert" className="flex h-full w-full items-center justify-center p-6">
          <div className="max-w-sm rounded-2xl border border-white/10 bg-[#181e28] p-6 text-center">
            <p className="text-[15px] font-medium">画布工作流暂时无法加载</p>
            <p className="mt-2 text-sm text-white/60">请重试，当前工作区不会受影响。</p>
            <button
              type="button"
              onClick={() => setAttempt((value) => value + 1)}
              className="mt-4 rounded-lg bg-[#1084fe] px-4 py-2 text-sm font-medium text-white hover:bg-[#2b94ff] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#459ffe]"
            >
              重试
            </button>
          </div>
        </div>
      ) : documentHtml ? (
        <iframe
          ref={frameRef}
          data-canvas-workflow-frame=""
          title="画布工作流"
          srcDoc={documentHtml}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          className="block h-full w-full border-0 bg-[#121212]"
        />
      ) : (
        <div role="status" className="flex h-full w-full items-center justify-center text-sm text-white/60">
          正在加载画布工作流…
        </div>
      )}
    </section>
  );
}
