// @vitest-environment happy-dom
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { JarvisHotkeyInfo } from "@/lib/jarvis-orb-bridge";
import { HotkeyTooltip, type HotkeyTooltipProps } from "./HotkeyTooltip";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BASE = { primary: "Alt+Space", fallback: "Control+Alt+Space", failures: [] as Array<{ accelerator: string; reason: string }> };
const PRIMARY: JarvisHotkeyInfo = { ...BASE, registered: "Alt+Space", accelerator: "Alt+Space", label: "Alt + Space", usingFallback: false };
const FALLBACK: JarvisHotkeyInfo = { ...BASE, registered: "Control+Alt+Space", accelerator: "Control+Alt+Space", label: "", usingFallback: true, failures: [{ accelerator: "Alt+Space", reason: "refused" }] };
const UNAVAILABLE: JarvisHotkeyInfo = { ...BASE, registered: null, accelerator: null, label: "", usingFallback: false, failures: [{ accelerator: "Alt+Space", reason: "refused" }, { accelerator: "Control+Alt+Space", reason: "already-registered" }] };

let host: HTMLDivElement;
let root: Root;
const mount = (element: ReactElement) => { act(() => { root.render(element); }); };
const byTestId = <T extends Element = HTMLElement>(id: string) => host.querySelector<T>(`[data-testid="${id}"]`);
const classOf = (element: Element) => element.getAttribute("class") ?? "";
const show = (props: Partial<HotkeyTooltipProps> = {}) => mount(createElement(HotkeyTooltip, { id: "hotkey-tip", open: true, hotkey: PRIMARY, ...props }));
const kbds = () => [...host.querySelectorAll("kbd")].map((key) => key.textContent);

beforeEach(() => {
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => { root.unmount(); });
  host.remove();
  setLocale("en");
});

describe("hotkey tooltip content", () => {
  it("renders nothing while closed", () => {
    show({ open: false });
    expect(host.innerHTML).toBe("");
  });

  it("names the real-time voice assistant and shows the registered Alt + Space keycaps beside it", () => {
    show();
    const tooltip = byTestId("hotkey-tooltip")!;
    expect(tooltip.id).toBe("hotkey-tip");
    expect(tooltip.getAttribute("role")).toBe("tooltip");
    expect(tooltip.getAttribute("data-variant")).toBe("call");
    expect(tooltip.getAttribute("data-placement")).toBe("top");
    expect(tooltip.getAttribute("data-hotkey-state")).toBe("keys");
    expect(classOf(tooltip).split(" ")).toEqual(expect.arrayContaining(["pointer-events-none", "absolute", "z-50", "rounded-xl", "bg-card", "bottom-full", "mb-2", "right-0"]));
    const text = tooltip.textContent ?? "";
    expect(text).toContain("Real-time voice assistant");
    expect(text).toContain("Live call");
    expect(text).toContain("Folds into the floating bar once connected");
    const keys = byTestId("hotkey-keys")!;
    expect(keys.getAttribute("role")).toBe("img");
    expect(keys.getAttribute("aria-label")).toBe("Alt + Space");
    expect(keys.getAttribute("data-hotkey-fallback")).toBeNull();
    expect(keys.getAttribute("title")).toBeNull();
    expect(kbds()).toEqual(["Alt", "Space"]);
    expect(byTestId("hotkey-unavailable")).toBeNull();
    expect(byTestId("hotkey-hint")!.textContent).toBe("Folds into the floating bar once connected");
  });

  it("shows the actual fallback keys (Ctrl + Alt + Space) when Alt + Space was taken", () => {
    show({ hotkey: FALLBACK });
    expect(byTestId("hotkey-tooltip")!.getAttribute("data-hotkey-state")).toBe("keys");
    expect(kbds()).toEqual(["Ctrl", "Alt", "Space"]);
    const keys = byTestId("hotkey-keys")!;
    expect(keys.getAttribute("aria-label")).toBe("Ctrl + Alt + Space");
    expect(keys.getAttribute("data-hotkey-fallback")).toBe("true");
    expect(keys.getAttribute("title")).toContain("alternate shortcut");
    expect(byTestId("hotkey-hint")!.textContent).toBe("Folds into the floating bar once connected");
    expect(byTestId("hotkey-unavailable")).toBeNull();
  });

  it("uses the float copy, below the trigger and centred, when reused on the Float button", () => {
    show({ hotkey: FALLBACK, variant: "float", placement: "bottom", align: "center" });
    const tooltip = byTestId("hotkey-tooltip")!;
    expect(tooltip.getAttribute("data-variant")).toBe("float");
    expect(tooltip.getAttribute("data-placement")).toBe("bottom");
    expect(classOf(tooltip).split(" ")).toEqual(expect.arrayContaining(["top-full", "mt-2", "left-1/2", "-translate-x-1/2"]));
    expect(classOf(tooltip)).not.toContain("bottom-full");
    expect(tooltip.textContent).toContain("Real-time voice assistant");
    expect(tooltip.textContent).toContain("Float");
    expect(byTestId("hotkey-hint")!.textContent).toBe("Folds the call into a floating bar without hanging up");
    expect(kbds()).toEqual(["Ctrl", "Alt", "Space"]);
  });

  it("says the shortcut is unavailable, without keycaps, when registration failed, and explains why in the title", () => {
    show({ hotkey: UNAVAILABLE });
    const tooltip = byTestId("hotkey-tooltip")!;
    expect(tooltip.getAttribute("data-hotkey-state")).toBe("unavailable");
    expect(kbds()).toEqual([]);
    expect(byTestId("hotkey-keys")).toBeNull();
    const unavailable = byTestId("hotkey-unavailable")!;
    expect(unavailable.textContent).toBe("Shortcut unavailable");
    const explanation = "Alt + Space and Ctrl + Alt + Space are both taken on this computer.";
    expect(unavailable.getAttribute("title")).toBe(explanation);
    expect(byTestId("hotkey-hint")!.textContent).toBe(explanation);
    expect(tooltip.textContent).not.toContain("Folds into the floating bar");
  });

  it("keeps only the ordinary hint, with no keycaps and no unavailable warning, when there is no bridge answer", () => {
    for (const hotkey of [null, undefined] as const) {
      show({ hotkey });
      expect(byTestId("hotkey-tooltip")!.getAttribute("data-hotkey-state")).toBe("unknown");
      expect(kbds()).toEqual([]);
      expect(byTestId("hotkey-keys")).toBeNull();
      expect(byTestId("hotkey-unavailable")).toBeNull();
      expect(host.textContent).toContain("Real-time voice assistant");
      expect(host.textContent).toContain("Live call");
      expect(byTestId("hotkey-hint")!.textContent).toBe("Folds into the floating bar once connected");
    }
  });
});
