// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadLocale, setLocale } from "@/lib/i18n";

const fx = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/state/api", () => ({ api: (...args: unknown[]) => fx.api(...args) }));

const { ResetAllDataCard } = await import("./ResetAllData");

let host: HTMLDivElement;
let root: Root;
let relaunch: ReturnType<typeof vi.fn>;

const render = () => flushSync(() => root.render(createElement(ResetAllDataCard)));
const open = async () => {
  flushSync(() => host.querySelector<HTMLButtonElement>("[data-reset-open]")!.click());
  await vi.waitFor(() => expect(document.querySelector("[data-reset-dialog]")).not.toBeNull());
};
const confirmButton = () => document.querySelector<HTMLButtonElement>("[data-reset-confirm]")!;

function setValue(input: HTMLInputElement, value: string) {
  flushSync(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function signIn(email: string) {
  (window as unknown as { ogb?: unknown }).ogb = {
    cloudAccount: { state: vi.fn(async () => ({ status: "connected", account: { id: "fixture", email } })) },
    relaunch,
  };
}

beforeEach(() => {
  setLocale("en");
  fx.api.mockReset();
  relaunch = vi.fn(async () => true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  delete (window as unknown as { ogb?: unknown }).ogb;
});

describe("Factory reset", () => {
  it("asks a signed-in person for their account email and a tick before it offers the button", async () => {
    signIn("person@example.test");
    render();
    expect(host.textContent).toContain("Factory reset");
    await open();
    expect(document.querySelector("[data-reset-dialog]")).not.toBeNull();
    expect(document.querySelector("[data-reset-dialog]")!.textContent).toContain("Factory reset this computer?");
    expect(confirmButton().disabled).toBe(true);

    setValue(document.querySelector<HTMLInputElement>("[data-reset-email]")!, "person@example.test");
    flushSync(() => document.querySelector<HTMLInputElement>("[data-reset-ack]")!.click());
    expect(confirmButton().disabled).toBe(false);

    setValue(document.querySelector<HTMLInputElement>("[data-reset-email]")!, "someone@else.test");
    expect(confirmButton().disabled).toBe(true);
  });

  it("signs a signed-out installation off with only the tick, then shows progress and restarts", async () => {
    (window as unknown as { ogb?: unknown }).ogb = { relaunch };
    fx.api.mockResolvedValue({ ok: true });
    render();
    await open();
    expect(document.querySelector("[data-reset-email]")).toBeNull();

    flushSync(() => document.querySelector<HTMLInputElement>("[data-reset-ack]")!.click());
    flushSync(() => confirmButton().click());
    await vi.waitFor(() => expect(fx.api).toHaveBeenCalledTimes(1));
    expect(fx.api.mock.calls[0]![0]).toBe("/api/data/reset");
    expect(JSON.parse(fx.api.mock.calls[0]![1].body)).toEqual({ confirmation: "initialize-all-data" });
    const progress = document.querySelector("[data-reset-progress]")!;
    expect(progress.textContent).toContain("Resetting to factory settings…");
    await vi.waitFor(() => expect(progress.textContent).toContain("Factory reset complete"));
    await vi.waitFor(() => expect(relaunch).toHaveBeenCalled(), { timeout: 4000 });
  });

  it("reads as 恢复出厂设置 in Chinese", async () => {
    (window as unknown as { ogb?: unknown }).ogb = { relaunch };
    await loadLocale("zh");
    render();
    expect(host.textContent).toContain("恢复出厂设置");
    expect(host.textContent).toContain("此操作不可恢复");
  });

  it("keeps the card with the refusal when the server says no", async () => {
    (window as unknown as { ogb?: unknown }).ogb = { relaunch };
    fx.api.mockRejectedValue(new Error("This server is shared, so it cannot be factory reset from the app."));
    render();
    await open();
    flushSync(() => document.querySelector<HTMLInputElement>("[data-reset-ack]")!.click());
    flushSync(() => confirmButton().click());
    await vi.waitFor(() => expect(host.textContent).toContain("This server is shared"));
    expect(document.querySelector("[data-reset-progress]")).toBeNull();
    expect(relaunch).not.toHaveBeenCalled();
  });

  it("uses the desktop main-process reset when the shell offers it, then shows progress and restarts", async () => {
    const factoryReset = vi.fn(async () => ({ ok: true, removed: 5 }));
    (window as unknown as { ogb?: unknown }).ogb = { factoryReset, relaunch };
    render();
    await open();
    flushSync(() => document.querySelector<HTMLInputElement>("[data-reset-ack]")!.click());
    flushSync(() => confirmButton().click());
    await vi.waitFor(() => expect(factoryReset).toHaveBeenCalledWith("initialize-all-data"));
    expect(fx.api).not.toHaveBeenCalled();
    const progress = document.querySelector("[data-reset-progress]")!;
    expect(progress.textContent).toContain("Resetting to factory settings…");
    await vi.waitFor(() => expect(progress.textContent).toContain("Factory reset complete"));
    await vi.waitFor(() => expect(relaunch).toHaveBeenCalled(), { timeout: 4000 });
  });

  it("shows the desktop cleanup failure without completion, and offers an explicit restart to finish the pending reset", async () => {
    const factoryReset = vi.fn(async () => ({ ok: false, pending: true, error: "Some MengBot data could not be removed: messages.db: EPERM" }));
    (window as unknown as { ogb?: unknown }).ogb = { factoryReset, relaunch };
    render();
    await open();
    flushSync(() => document.querySelector<HTMLInputElement>("[data-reset-ack]")!.click());
    flushSync(() => confirmButton().click());
    await vi.waitFor(() => expect(host.textContent).toContain("messages.db: EPERM"));
    expect(host.querySelector("[role=alert]")?.textContent).toContain("messages.db: EPERM");
    expect(document.querySelector("[data-reset-progress]")).toBeNull();
    expect(host.textContent).not.toContain("Factory reset complete");
    expect(fx.api).not.toHaveBeenCalled();
    expect(relaunch).not.toHaveBeenCalled();
    const recover = host.querySelector<HTMLButtonElement>("[data-reset-recover]");
    expect(recover).not.toBeNull();
    expect(recover!.textContent).toContain("Restart now");
    flushSync(() => recover!.click());
    await vi.waitFor(() => expect(relaunch).toHaveBeenCalledTimes(1));
  });
});
