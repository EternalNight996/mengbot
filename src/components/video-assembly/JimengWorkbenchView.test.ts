// @vitest-environment happy-dom
// The embedded 即梦AI工作台 view: Electron guest creation/reload/error/timeout, back to workbench, and browser fallback.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const links = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock("@/lib/app-links", () => ({ openExternalLink: (...args: unknown[]) => links.open(...args) }));

import { JIMENG_WORKBENCH_URL } from "./catalog";
import { JIMENG_WEBVIEW_LOAD_TIMEOUT_MS, JimengWorkbenchView } from "./JimengWorkbenchView";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

async function render(onBack = vi.fn()) {
  await act(async () => { root.render(createElement(JimengWorkbenchView, { onBack })); });
  return onBack;
}
const q = <T extends Element = HTMLElement>(selector: string): T | null => host.querySelector<T>(selector);
const fire = async (target: Element | null, event: Event) => {
  expect(target).toBeTruthy();
  await act(async () => { target!.dispatchEvent(event); });
};

beforeEach(() => {
  vi.clearAllMocks();
  links.open.mockResolvedValue(undefined);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => { root.unmount(); });
  host.remove();
  delete (window as unknown as { ogb?: unknown }).ogb;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("JimengWorkbenchView", () => {
  it("mounts a sandboxed desktop webview in its persistent login partition, reloads, handles errors and goes back", async () => {
    Object.defineProperty(window, "ogb", { configurable: true, value: { platform: "win32" } });
    const onBack = await render();
    const first = q("webview[data-jimeng-webview]");
    expect(first).not.toBeNull();
    expect(first?.getAttribute("src")).toBe(JIMENG_WORKBENCH_URL);
    expect(first?.getAttribute("partition")).toBe("persist:jimeng");
    expect(first?.hasAttribute("allowpopups")).toBe(true);
    expect(q("[data-jimeng-web-loading]")).not.toBeNull();

    await fire(first, new Event("did-finish-load"));
    expect(q("[data-jimeng-web-loading]")).toBeNull();
    expect(q("[data-jimeng-workbench-status]")?.getAttribute("data-jimeng-workbench-status")).toBe("loaded");

    await fire(q("[data-jimeng-workbench-reload]"), new MouseEvent("click", { bubbles: true }));
    const second = q("webview[data-jimeng-webview]");
    expect(second).not.toBe(first);
    expect(q("[data-jimeng-web-loading]")).not.toBeNull();

    // A sub-frame abort is not a page failure; a main-frame failure shows the retry overlay.
    await fire(second, Object.assign(new Event("did-fail-load"), { errorCode: -3, isMainFrame: true }));
    expect(q("[data-jimeng-web-error]")).toBeNull();
    await fire(second, Object.assign(new Event("did-fail-load"), { errorCode: -105, isMainFrame: true }));
    expect(q("[data-jimeng-web-error]")?.getAttribute("data-jimeng-web-error")).toBe("error");

    await fire(q("[data-jimeng-web-retry]"), new MouseEvent("click", { bubbles: true }));
    expect(q("[data-jimeng-web-error]")).toBeNull();
    expect(q("[data-jimeng-web-loading]")).not.toBeNull();

    await fire(q("[data-jimeng-workbench-open-external]"), new MouseEvent("click", { bubbles: true }));
    expect(links.open).toHaveBeenCalledWith(JIMENG_WORKBENCH_URL);
    await fire(q("[data-jimeng-workbench-back]"), new MouseEvent("click", { bubbles: true }));
    expect(onBack).toHaveBeenCalledOnce();
  });

  it("offers retry after the load timeout and falls back to the browser without the desktop bridge", async () => {
    Object.defineProperty(window, "ogb", { configurable: true, value: { platform: "win32" } });
    vi.useFakeTimers();
    await render();
    await act(async () => { vi.advanceTimersByTime(JIMENG_WEBVIEW_LOAD_TIMEOUT_MS); });
    expect(q("[data-jimeng-web-error]")?.getAttribute("data-jimeng-web-error")).toBe("timeout");
    await fire(q("[data-jimeng-web-retry]"), new MouseEvent("click", { bubbles: true }));
    expect(q("[data-jimeng-web-error]")).toBeNull();

    delete (window as unknown as { ogb?: unknown }).ogb;
    await act(async () => { root.unmount(); });
    root = createRoot(host);
    await render();
    expect(q("webview[data-jimeng-webview]")).toBeNull();
    expect(q("[data-jimeng-web-fallback]")).not.toBeNull();
    await fire(q("[data-jimeng-web-fallback-open]"), new MouseEvent("click", { bubbles: true }));
    expect(links.open).toHaveBeenCalledWith(JIMENG_WORKBENCH_URL);
  });
});
