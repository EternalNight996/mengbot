// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { UpdaterState } from "@/lib/updater";
import { UpdatesRow } from "./AppSettingsRows";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const bridge = vi.hoisted(() => ({
  push: null as null | ((state: UpdaterState) => void),
  check: vi.fn(() => Promise.resolve()),
  install: vi.fn(() => Promise.resolve()),
}));

let root: Root;
let host: HTMLElement;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  bridge.push = null;
  bridge.check.mockClear();
  bridge.install.mockClear();
  Object.assign(window, {
    ogb: {
      updater: {
        check: bridge.check,
        install: bridge.install,
        onState: (callback: (state: UpdaterState) => void) => {
          bridge.push = callback;
          return () => { bridge.push = null; };
        },
      },
    },
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  delete (window as { ogb?: unknown }).ogb;
});

const render = () => act(async () => { root.render(createElement(UpdatesRow)); });
const push = (state: UpdaterState) => act(async () => bridge.push!(state));
const button = () => host.querySelector("button")!;
const text = () => host.textContent ?? "";

describe("the Settings update row", () => {
  it("says nothing about releases until the app has answered a check", async () => {
    await render();
    expect(host.textContent).toBe("");
    await push({ status: "idle" });
    // Never "you're on the latest version" before anything was checked.
    expect(text()).toContain("Not checked yet.");
    expect(text()).toContain("Check for updates");
    expect(text()).not.toContain("latest version");
    expect(button().disabled).toBe(false);
  });

  it("shows the check starting at once, then that the app is up to date", async () => {
    await render();
    await push({ status: "idle" });
    await act(async () => button().click());
    expect(bridge.check).toHaveBeenCalledTimes(1);
    expect(text()).toContain("Checking…");
    expect(button().disabled).toBe(true);
    await push({ status: "checking" });
    expect(text()).toContain("Checking…");
    // A finished check that found nothing newer reports idle.
    await push({ status: "idle" });
    expect(text()).toContain("You're on the latest version we know of.");
    expect(button().disabled).toBe(false);
  });

  it("names the version a check found, and offers to restart into it", async () => {
    await render();
    await push({ status: "downloading", version: "0.2.0", percent: 40 });
    expect(text()).toContain("Version 0.2.0 found · downloading 40%");
    expect(button().disabled).toBe(true);
    await push({ status: "downloading", version: "0.2.0" });
    expect(text()).toContain("Version 0.2.0 found · starting the download");
    await push({ status: "downloaded", version: "0.2.0" });
    expect(text()).toContain("MengBot 0.2.0 is ready. Restart the app to apply it.");
    expect(text()).toContain("Restart and install");
    await act(async () => button().click());
    expect(bridge.install).toHaveBeenCalledTimes(1);
  });

  it("gives a failed check its reason and a retry that runs it again", async () => {
    await render();
    await push({ status: "error", message: "Network unreachable" });
    expect(text()).toContain("Update failed: Network unreachable");
    expect(button().disabled).toBe(false);
    await act(async () => button().click());
    expect(bridge.check).toHaveBeenCalledTimes(1);
    expect(text()).toContain("Checking…");
    await push({ status: "checking" });
    await push({ status: "idle" });
    expect(text()).toContain("You're on the latest version we know of.");
  });

  it("stops offering a retry when only quitting and reopening the app can recover", async () => {
    await render();
    await push({ status: "error", message: "Preparing the update took too long.", retryable: false });
    expect(text()).toContain("Quit and reopen the app");
    expect(button().disabled).toBe(true);
    await act(async () => button().click());
    expect(bridge.check).not.toHaveBeenCalled();
  });

  it("keeps working when the app has no updater at all, such as another server's page", async () => {
    (window as { ogb?: unknown }).ogb = {};
    await render();
    expect(host.textContent).toBe("");
  });
});