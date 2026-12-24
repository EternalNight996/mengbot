// @vitest-environment happy-dom
// @vitest-environment-options {"settings":{"disableIframePageLoading":true}}
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ dispatch: vi.fn() }));
vi.mock("@/state/store", () => ({ useStore: () => ({ dispatch: fixture.dispatch }) }));

const { MXAI_WORKBENCH_ORIGIN, MXAI_WORKBENCH_URL: SHARED_URL } = await import("../../../shared/mxai-workbench.mjs");
const {
  CanvasWorkflowPage,
  MXAI_WORKBENCH_ALLOW,
  MXAI_WORKBENCH_LOAD_TIMEOUT_MS,
  MXAI_WORKBENCH_SANDBOX,
  MXAI_WORKBENCH_URL,
} = await import("./CanvasWorkflowPage");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FRAME_NAME = "mengbot-web-panel-test-frame";

describe("MXAI workbench embed contract", () => {
  it("points at the vendor's real hosted entry page, shared with Electron main", () => {
    expect(MXAI_WORKBENCH_URL).toBe("https://www.mxai.cn/home/");
    expect(SHARED_URL).toBe(MXAI_WORKBENCH_URL);
    expect(MXAI_WORKBENCH_ORIGIN).toBe("https://www.mxai.cn");
    expect(new URL(MXAI_WORKBENCH_URL).origin).toBe(MXAI_WORKBENCH_ORIGIN);
    expect(MXAI_WORKBENCH_LOAD_TIMEOUT_MS).toBeGreaterThan(0);
  });

  it("grants the workbench the sandbox capabilities it needs and no way to steer the app window", () => {
    expect(MXAI_WORKBENCH_SANDBOX.split(/\s+/)).toEqual([
      "allow-scripts",
      "allow-same-origin",
      "allow-forms",
      "allow-popups",
      "allow-popups-to-escape-sandbox",
      "allow-downloads",
    ]);
    for (const withheld of [
      "allow-top-navigation",
      "allow-top-navigation-by-user-activation",
      "allow-modals",
      "allow-pointer-lock",
      "allow-presentation",
      "allow-storage-access-by-user-activation",
    ]) {
      expect(MXAI_WORKBENCH_SANDBOX.split(/\s+/)).not.toContain(withheld);
    }
    expect(MXAI_WORKBENCH_ALLOW).toContain("fullscreen");
    expect(MXAI_WORKBENCH_ALLOW).toContain("clipboard-write");
    expect(MXAI_WORKBENCH_ALLOW).not.toContain("clipboard-read");
  });
});

describe("CanvasWorkflowPage", () => {
  let host: HTMLDivElement;
  let root: Root;
  let openExternal: ReturnType<typeof vi.fn>;
  let fetchSpy: ReturnType<typeof vi.fn>;
  const originalOgb = Object.getOwnPropertyDescriptor(window, "ogb");

  function setOgb(value: unknown) {
    Object.defineProperty(window, "ogb", { configurable: true, writable: true, value });
  }

  function render() {
    act(() => {
      root.render(createElement(CanvasWorkflowPage));
    });
  }

  function frame() {
    return host.querySelector<HTMLIFrameElement>("iframe[data-canvas-workflow-frame]");
  }

  function page() {
    return host.querySelector<HTMLElement>("[data-canvas-workflow]");
  }

  function alertLayer() {
    return host.querySelector<HTMLElement>('[role="alert"]');
  }

  function statusLayer() {
    return host.querySelector<HTMLElement>('[role="status"]');
  }

  function button(selector: string) {
    const found = host.querySelector<HTMLButtonElement>(selector);
    expect(found, selector).not.toBeNull();
    return found!;
  }

  async function fireLoad(target: HTMLIFrameElement | null = frame()) {
    expect(target).not.toBeNull();
    await act(async () => {
      target!.dispatchEvent(new Event("load"));
      await Promise.resolve();
    });
  }

  async function fireError(target: HTMLIFrameElement | null = frame()) {
    expect(target).not.toBeNull();
    await act(async () => {
      target!.dispatchEvent(new Event("error"));
      await Promise.resolve();
    });
  }

  beforeEach(() => {
    fixture.dispatch.mockReset();
    openExternal = vi.fn(async () => true);
    setOgb({ webPanelFrame: FRAME_NAME, openExternal });
    fetchSpy = vi.fn(() => {
      throw new Error("The workbench shell must not fetch anything itself.");
    });
    vi.stubGlobal("fetch", fetchSpy);
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    if (originalOgb) Object.defineProperty(window, "ogb", originalOgb);
    else Reflect.deleteProperty(window, "ogb");
  });

  it("frames the hosted product directly in the main-view slot, with no local document, script or message bridge", () => {
    const windowListener = vi.spyOn(window, "addEventListener");
    render();

    const section = page();
    expect(section).not.toBeNull();
    expect(section?.parentElement).toBe(host);
    expect(section?.getAttribute("aria-label")).toBe("画布工作流");
    for (const token of ["relative", "flex", "h-full", "min-h-0", "min-w-0", "flex-1", "flex-col", "overflow-hidden"]) {
      expect(section?.classList.contains(token), token).toBe(true);
    }
    for (const token of ["fixed", "inset-0", "z-[200]"]) {
      expect(section?.classList.contains(token), token).toBe(false);
    }
    expect(section?.querySelector("header h1")?.textContent).toBe("MXAI 工作台");
    expect(section?.querySelector("header")?.textContent).toContain("在线版");

    const frames = host.querySelectorAll("iframe");
    expect(frames).toHaveLength(1);
    const iframe = frame()!;
    expect(iframe.getAttribute("src")).toBe("https://www.mxai.cn/home/");
    expect(iframe.hasAttribute("srcdoc")).toBe(false);
    expect(iframe.getAttribute("title")).toBe("MXAI 工作台");
    expect(iframe.getAttribute("name")).toBe(FRAME_NAME);
    expect(iframe.getAttribute("sandbox")).toBe(MXAI_WORKBENCH_SANDBOX);
    expect(iframe.getAttribute("allow")).toBe(MXAI_WORKBENCH_ALLOW);
    expect(iframe.hasAttribute("referrerpolicy")).toBe(false);
    for (const token of ["block", "h-full", "w-full", "border-0"]) {
      expect(iframe.classList.contains(token), token).toBe(true);
    }
    expect(iframe.parentElement?.parentElement).toBe(section);

    expect(host.querySelectorAll("script")).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(windowListener.mock.calls.filter(([type]) => type === "message")).toHaveLength(0);
    windowListener.mockRestore();
  });

  it("still renders in a plain browser, where main supplied no frame name", () => {
    Reflect.deleteProperty(window, "ogb");
    render();
    const iframe = frame();
    expect(iframe).not.toBeNull();
    expect(iframe?.hasAttribute("name")).toBe(false);
    expect(iframe?.getAttribute("src")).toBe(MXAI_WORKBENCH_URL);
  });

  it("shows a loading status over the frame and removes it as soon as the frame fires load", async () => {
    render();
    const iframe = frame();
    expect(page()?.getAttribute("data-canvas-workflow-status")).toBe("loading");
    expect(page()?.getAttribute("aria-busy")).toBe("true");
    expect(statusLayer()?.textContent).toContain("正在加载 MXAI 工作台");
    expect(alertLayer()).toBeNull();

    await fireLoad(iframe);

    expect(statusLayer()).toBeNull();
    expect(alertLayer()).toBeNull();
    expect(page()?.getAttribute("data-canvas-workflow-status")).toBe("loaded");
    expect(page()?.getAttribute("aria-busy")).toBe("false");
    // The same document stays in place: load only lifts the cover.
    expect(frame()).toBe(iframe);
  });

  it("offers a retry and the browser after the load event goes missing, and recovers if it arrives late", async () => {
    vi.useFakeTimers();
    render();
    const iframe = frame();

    act(() => {
      vi.advanceTimersByTime(MXAI_WORKBENCH_LOAD_TIMEOUT_MS - 1);
    });
    expect(page()?.getAttribute("data-canvas-workflow-status")).toBe("loading");
    expect(statusLayer()).not.toBeNull();
    expect(alertLayer()).toBeNull();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(page()?.getAttribute("data-canvas-workflow-status")).toBe("timeout");
    expect(statusLayer()).toBeNull();
    const alert = alertLayer();
    expect(alert).not.toBeNull();
    expect(alert?.textContent).toContain("MXAI 工作台加载较慢或未能完成");
    expect(alert?.textContent).not.toMatch(/离线|登录失效|网络不可用/);
    expect(button("[data-canvas-workflow-retry]").textContent).toContain("重试");
    expect(alert?.querySelectorAll("[data-canvas-workflow-open-external]")).toHaveLength(1);
    // The frame was not torn down by the timeout; a slow load can still finish.
    expect(frame()).toBe(iframe);
    expect(alert?.parentElement?.contains(iframe)).toBe(true);

    await fireLoad(iframe);
    expect(alertLayer()).toBeNull();
    expect(statusLayer()).toBeNull();
    expect(page()?.getAttribute("data-canvas-workflow-status")).toBe("loaded");
    expect(frame()).toBe(iframe);

    // The cancelled timer can no longer put the page back into a stalled state.
    act(() => {
      vi.advanceTimersByTime(MXAI_WORKBENCH_LOAD_TIMEOUT_MS * 2);
    });
    expect(alertLayer()).toBeNull();
    expect(page()?.getAttribute("data-canvas-workflow-status")).toBe("loaded");
  });

  it("reports a frame error without blaming a cause, keeps the frame mounted and survives the timeout tick", async () => {
    vi.useFakeTimers();
    render();
    const iframe = frame();

    await fireError(iframe);
    expect(page()?.getAttribute("data-canvas-workflow-status")).toBe("error");
    expect(statusLayer()).toBeNull();
    const alert = alertLayer();
    expect(alert).not.toBeNull();
    expect(alert?.textContent).toContain("MXAI 工作台未能加载");
    expect(alert?.textContent).not.toMatch(/离线|登录失效|网络不可用/);
    expect(alert?.querySelector("[data-canvas-workflow-retry]")).not.toBeNull();
    expect(alert?.querySelector("[data-canvas-workflow-open-external]")).not.toBeNull();
    expect(frame()).toBe(iframe);
    expect(frame()?.isConnected).toBe(true);

    act(() => {
      vi.advanceTimersByTime(MXAI_WORKBENCH_LOAD_TIMEOUT_MS * 2);
    });
    expect(page()?.getAttribute("data-canvas-workflow-status")).toBe("error");
  });

  it("retry replaces the frame with a fresh one for the same URL and starts the loading state and timeout over", async () => {
    vi.useFakeTimers();
    render();
    const first = frame();
    act(() => {
      vi.advanceTimersByTime(MXAI_WORKBENCH_LOAD_TIMEOUT_MS);
    });
    expect(alertLayer()).not.toBeNull();

    act(() => {
      button("[data-canvas-workflow-retry]").click();
    });

    expect(page()?.getAttribute("data-canvas-workflow-status")).toBe("loading");
    expect(alertLayer()).toBeNull();
    expect(statusLayer()?.textContent).toContain("正在加载 MXAI 工作台");
    const second = frame();
    expect(second).not.toBeNull();
    expect(second).not.toBe(first);
    expect(first?.isConnected).toBe(false);
    expect(second?.getAttribute("src")).toBe("https://www.mxai.cn/home/");
    expect(second?.getAttribute("name")).toBe(FRAME_NAME);
    expect(second?.getAttribute("sandbox")).toBe(MXAI_WORKBENCH_SANDBOX);

    act(() => {
      vi.advanceTimersByTime(MXAI_WORKBENCH_LOAD_TIMEOUT_MS - 1);
    });
    expect(page()?.getAttribute("data-canvas-workflow-status")).toBe("loading");
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(page()?.getAttribute("data-canvas-workflow-status")).toBe("timeout");
    expect(alertLayer()).not.toBeNull();

    await fireLoad(second);
    expect(alertLayer()).toBeNull();
    expect(page()?.getAttribute("data-canvas-workflow-status")).toBe("loaded");
  });

  it("the toolbar reload button remounts the frame even after a successful load", async () => {
    render();
    const first = frame();
    await fireLoad(first);
    expect(page()?.getAttribute("data-canvas-workflow-status")).toBe("loaded");

    act(() => {
      button("[data-canvas-workflow-reload]").click();
    });

    expect(page()?.getAttribute("data-canvas-workflow-status")).toBe("loading");
    expect(statusLayer()).not.toBeNull();
    const second = frame();
    expect(second).not.toBe(first);
    expect(first?.isConnected).toBe(false);
    expect(second?.getAttribute("src")).toBe("https://www.mxai.cn/home/");

    await fireLoad(second);
    expect(statusLayer()).toBeNull();
    expect(page()?.getAttribute("data-canvas-workflow-status")).toBe("loaded");
  });

  it("opens the hosted workbench in the system browser, from the toolbar and from the stalled state", async () => {
    vi.useFakeTimers();
    render();

    await act(async () => {
      button("[data-canvas-workflow-open-external]").click();
      await Promise.resolve();
    });
    expect(openExternal).toHaveBeenCalledTimes(1);
    expect(openExternal).toHaveBeenCalledWith("https://www.mxai.cn/home/");

    act(() => {
      vi.advanceTimersByTime(MXAI_WORKBENCH_LOAD_TIMEOUT_MS);
    });
    openExternal.mockClear();
    const alertOpen = alertLayer()?.querySelector<HTMLButtonElement>("[data-canvas-workflow-open-external]");
    expect(alertOpen).not.toBeUndefined();
    await act(async () => {
      alertOpen!.click();
      await Promise.resolve();
    });
    expect(openExternal).toHaveBeenCalledExactlyOnceWith("https://www.mxai.cn/home/");
  });

  it("swallows a refused external open instead of leaving an unhandled rejection", async () => {
    openExternal.mockRejectedValueOnce(new Error("no browser"));
    render();
    await act(async () => {
      button("[data-canvas-workflow-open-external]").click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(openExternal).toHaveBeenCalledOnce();
    expect(page()?.getAttribute("data-canvas-workflow-status")).toBe("loading");
  });

  it("returns to the conversation through the app's own store action", async () => {
    render();
    await act(async () => {
      button("[data-canvas-workflow-back]").click();
    });
    expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith({ type: "showChat" });
  });
});
