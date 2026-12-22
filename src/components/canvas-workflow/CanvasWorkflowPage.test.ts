// @vitest-environment happy-dom
// @vitest-environment-options {"settings":{"disableIframePageLoading":true}}
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BotEditorStore, initialState, type useStore } from "@/state/store";
import {
  CANVAS_RUNTIME_SOURCE,
  CanvasWorkflowPage,
  canvasRuntimeDocument,
  canvasRuntimeEntryUrl,
  canvasWorkflowNavigation,
} from "./CanvasWorkflowPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const template = [
  '<!doctype html><html lang="zh-CN"><head><title>Canvas</title></head><body>',
  '<div id="app"></div>',
  '<script src="./runtime.js"></script>',
  '<script src="./host-bridge.js"></script>',
  "</body></html>",
].join("\n");

describe("canvas workflow runtime helpers", () => {
  it("resolves both runtime scripts against the app's deployment root and marks the document embedded", () => {
    expect(template).not.toContain("data-mengbot-embedded");
    const documentHtml = canvasRuntimeDocument(template, "http://127.0.0.1:5199/");
    expect(documentHtml).toContain('<html lang="zh-CN" data-mengbot-embedded="true">');
    expect(documentHtml).toContain('src="http://127.0.0.1:5199/canvas-workflow/runtime.js"');
    expect(documentHtml).toContain('src="http://127.0.0.1:5199/canvas-workflow/host-bridge.js"');
    expect(documentHtml).not.toContain('src="./runtime.js"');
    expect(documentHtml).not.toContain('src="./host-bridge.js"');
    expect(canvasRuntimeEntryUrl("http://127.0.0.1:5199/")).toBe("http://127.0.0.1:5199/canvas-workflow/index.html");
  });

  it("rejects a response that is not the canvas runtime template", () => {
    expect(() => canvasRuntimeDocument("<html><body>not the runtime</body></html>", "http://127.0.0.1:5199/")).toThrow(/missing its scripts/);
    expect(() => canvasRuntimeDocument(template.replace('<html lang="zh-CN">', "<html>"), "http://127.0.0.1:5199/")).toThrow(/embed marker/);
  });

  it("maps only supported runtime destinations to real store actions", () => {
    expect(canvasWorkflowNavigation("team-map")).toEqual({ type: "showTeamMap" });
    expect(canvasWorkflowNavigation("routines")).toEqual({ type: "showRoutines", view: "list" });
    expect(canvasWorkflowNavigation("files")).toEqual({ type: "showFiles" });
    expect(canvasWorkflowNavigation("cloud-console")).toEqual({ type: "showCloudConsole" });
    for (const view of ["canvas-workflow", "mall", "market", "", null, undefined, { view: "files" }]) {
      expect(canvasWorkflowNavigation(view)).toBeNull();
    }
  });
});

describe("CanvasWorkflowPage", () => {
  let host: HTMLDivElement;
  let root: Root;
  let dispatch: ReturnType<typeof vi.fn>;
  let fetchMock: ReturnType<typeof vi.fn>;

  function render() {
    const store = { state: initialState, dispatch } as unknown as ReturnType<typeof useStore>;
    return act(async () => {
      root.render(createElement(BotEditorStore, { value: store, children: createElement(CanvasWorkflowPage) }));
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  function frame() {
    return document.querySelector<HTMLIFrameElement>('iframe[data-canvas-workflow-frame]');
  }

  function post(data: unknown, source: MessageEventSource | null = frame()?.contentWindow ?? null) {
    const event = new MessageEvent("message", { data, source });
    window.dispatchEvent(event);
  }

  beforeEach(() => {
    dispatch = vi.fn();
    fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, text: async () => template });
    vi.stubGlobal("fetch", fetchMock);
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it("loads the runtime as a script-only sandboxed srcdoc iframe inside the host main-view flow", async () => {
    await render();
    expect(fetchMock).toHaveBeenCalledWith(canvasRuntimeEntryUrl(document.baseURI));
    const page = document.querySelector<HTMLElement>("[data-canvas-workflow]");
    const iframe = frame();
    expect(page).not.toBeNull();
    expect(page?.parentElement).toBe(host);
    expect(host.contains(page)).toBe(true);
    for (const token of ["flex", "h-full", "min-h-0", "min-w-0", "flex-1", "flex-col", "overflow-hidden"]) {
      expect(page?.classList.contains(token)).toBe(true);
    }
    for (const token of ["fixed", "inset-0", "z-[200]"]) {
      expect(page?.classList.contains(token)).toBe(false);
    }
    expect(iframe?.parentElement).toBe(page);
    expect(iframe?.getAttribute("title")).toBe("画布工作流");
    expect(iframe?.getAttribute("sandbox")).toBe("allow-scripts");
    expect(iframe?.getAttribute("srcDoc")).toContain('<html lang="zh-CN" data-mengbot-embedded="true">');
    expect(iframe?.getAttribute("srcDoc")).toContain(`src="${new URL("./canvas-workflow/runtime.js", document.baseURI).href}"`);
    expect(iframe?.getAttribute("srcDoc")).toContain(`src="${new URL("./canvas-workflow/host-bridge.js", document.baseURI).href}"`);
    expect(iframe?.classList.contains("h-full")).toBe(true);
    expect(iframe?.classList.contains("w-full")).toBe(true);
  });

  it("accepts navigation only from its own runtime frame", async () => {
    await render();
    await act(async () => {
      post({ source: CANVAS_RUNTIME_SOURCE, type: "navigate", view: "team-map" });
    });
    expect(dispatch).toHaveBeenCalledExactlyOnceWith({ type: "showTeamMap" });

    dispatch.mockClear();
    await act(async () => {
      post({ source: CANVAS_RUNTIME_SOURCE, type: "navigate", view: "files" }, window);
      post({ source: "another-frame", type: "navigate", view: "team-map" });
      post({ source: CANVAS_RUNTIME_SOURCE, type: "navigate", view: "market" });
      post(null);
    });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("shows a readable fallback when the runtime cannot load, and retries", async () => {
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await render();
    expect(frame()).toBeNull();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("画布工作流暂时无法加载");

    const retry = [...document.querySelectorAll("button")].find((button) => button.textContent === "重试");
    await act(async () => {
      retry!.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(frame()).not.toBeNull();
  });

  it("shows the fallback when the runtime reports that it failed to boot", async () => {
    await render();
    expect(frame()).not.toBeNull();
    await act(async () => {
      post({ source: CANVAS_RUNTIME_SOURCE, type: "error" });
    });
    expect(frame()).toBeNull();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("画布工作流暂时无法加载");
  });
});
