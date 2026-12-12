// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";

const { KeyReveal, REVEAL_VISIBLE_MS } = await import("./KeyReveal");

let host: HTMLDivElement;
let root: Root;

function bridge(patch: Record<string, unknown> = {}) {
  return { state: vi.fn(async () => ({ status: "connected", account: { id: "a", email: "person@example.test" } })), ...patch };
}
function ogb(patch: Record<string, unknown> = {}) {
  (window as unknown as { ogb?: unknown }).ogb = patch;
}

function mount(slot: string | undefined, onReveal = vi.fn((_value: string | null) => {})) {
  flushSync(() => root.render(createElement(KeyReveal, { slot, onReveal })));
  return onReveal;
}
const eye = () => host.querySelector<HTMLButtonElement>("[data-key-reveal]")!;
const dialog = () => host.querySelector<HTMLElement>("[data-key-reveal-dialog]");
/** Opens the panel and waits for the async gate check to settle on the expected reason. */
async function ask(reason: string) {
  flushSync(() => eye().click());
  await vi.waitFor(() => expect(dialog()?.dataset.keyRevealDialog).toBe(reason));
}

beforeEach(() => {
  setLocale("en");
  ogb({});
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe("the eye beside a saved key", () => {
  it("says a server-kept key cannot be shown, without pretending to ask for a password", async () => {
    mount(undefined);
    await ask("server-side");
    expect(dialog()!.dataset.keyRevealDialog).toBe("server-side");
    expect(host.querySelector("[data-key-reveal-password]")).toBeNull();
    expect(host.querySelector("[data-key-reveal-note]")!.textContent).toContain("write-only on the server");
  });

  it("says a browser build cannot show keys at all", async () => {
    mount("openaiLiveKey");
    await ask("unsupported");
    expect(host.querySelector("[data-key-reveal-note]")!.textContent).toContain("desktop app");
  });

  it("asks the person to sign in to MengBot Cloud first", async () => {
    ogb({ revealCredential: vi.fn(), cloudAccount: bridge({ state: vi.fn(async () => ({ status: "signed-out" })) }) });
    mount("openaiLiveKey");
    await ask("need-sign-in");
    expect(host.querySelector("[data-key-reveal-note]")!.textContent).toContain("Sign in to MengBot Cloud");
    expect(host.querySelector("[data-key-reveal-password]")).toBeNull();
  });

  it("shows the key only after the Cloud password is accepted", async () => {
    const revealCredential = vi.fn(async (_name: string, _password: string) => "sk-live-value");
    ogb({ revealCredential, cloudAccount: bridge() });
    const onReveal = mount("openaiLiveKey");
    await ask("ready");
    const input = host.querySelector<HTMLInputElement>("[data-key-reveal-password]")!;
    flushSync(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "right-password");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    flushSync(() => host.querySelector<HTMLButtonElement>("[data-key-reveal-show]")!.click());
    await vi.waitFor(() => expect(onReveal).toHaveBeenCalledWith("sk-live-value"));
    expect(revealCredential).toHaveBeenCalledWith("openaiLiveKey", "right-password");
    expect(dialog()).toBeNull();
    expect(eye().getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps the panel and names the reason when the password is wrong", async () => {
    const revealCredential = vi.fn(async () => { throw new Error("That password was not accepted."); });
    ogb({ revealCredential, cloudAccount: bridge() });
    const onReveal = mount("openaiLiveKey");
    await ask("ready");
    const input = host.querySelector<HTMLInputElement>("[data-key-reveal-password]")!;
    flushSync(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "wrong");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    flushSync(() => host.querySelector<HTMLButtonElement>("[data-key-reveal-show]")!.click());
    await vi.waitFor(() => expect(host.querySelector("[data-key-reveal-error]")).not.toBeNull());
    expect(host.querySelector("[data-key-reveal-error]")!.textContent).toContain("not accepted");
    expect(onReveal).not.toHaveBeenCalled();
    expect(dialog()).not.toBeNull();
  });

  it("hides the key again on its own, and closes the panel on Escape", async () => {
    vi.useFakeTimers();
    const revealCredential = vi.fn(async () => "sk-live-value");
    ogb({ revealCredential, cloudAccount: bridge() });
    const onReveal = mount("openaiLiveKey");
    flushSync(() => eye().click());
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(0);
    expect(dialog()?.dataset.keyRevealDialog).toBe("ready");

    flushSync(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect(dialog()).toBeNull();

    flushSync(() => eye().click());
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(0);
    const input = host.querySelector<HTMLInputElement>("[data-key-reveal-password]")!;
    flushSync(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "right-password");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    flushSync(() => host.querySelector<HTMLButtonElement>("[data-key-reveal-show]")!.click());
    await vi.advanceTimersByTimeAsync(0);
    expect(onReveal).toHaveBeenCalledWith("sk-live-value");
    await vi.advanceTimersByTimeAsync(REVEAL_VISIBLE_MS + 10);
    expect(onReveal).toHaveBeenLastCalledWith(null);
    await vi.advanceTimersByTimeAsync(0);
    flushSync(() => {});
    expect(eye().getAttribute("aria-pressed")).toBe("false");
  });
});
