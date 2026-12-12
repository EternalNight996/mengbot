// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { dismissToast, resetToastsForTests, showToast } from "@/lib/toast";
import { ToastHost } from "./ToastHost";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  setLocale("en");
  resetToastsForTests();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  resetToastsForTests();
  vi.useRealTimers();
});

describe("the corner message", () => {
  it("shows a message in the middle at once and takes it away after two seconds", () => {
    vi.useFakeTimers();
    flushSync(() => root.render(createElement(ToastHost)));
    expect(document.querySelector("[data-toast-host]")).toBeNull();
    flushSync(() => { showToast("Signed out."); });
    const toast = document.querySelector("[data-toast=ok]");
    expect(toast?.textContent).toContain("Signed out.");
    expect(document.querySelector("[data-toast-countdown]")).not.toBeNull();
    flushSync(() => vi.advanceTimersByTime(2_000));
    expect(document.querySelector("[data-toast-host]")).toBeNull();
  });

  it("shows the newest message only, and dismisses one by hand", () => {
    flushSync(() => root.render(createElement(ToastHost)));
    flushSync(() => { showToast("one"); showToast("two"); showToast("three"); showToast("four"); });
    const texts = [...document.querySelectorAll("[data-toast]")].map((node) => node.textContent);
    expect(texts).toHaveLength(1);
    expect(texts[0]).toContain("four");
    expect(document.body.textContent).not.toContain("one");
    const id = showToast("five");
    flushSync(() => dismissToast(id));
    expect(document.body.textContent).not.toContain("five");
  });
});
