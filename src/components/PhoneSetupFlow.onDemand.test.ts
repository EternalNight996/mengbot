// @vitest-environment happy-dom
// The real controller and view run against a fake preload bridge.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import { PhoneSetupFlowView, usePhoneSetupController, type CompanionState } from "./PhoneSetupFlow";

/** Settings' pairing panel: the flow with its own controller, as CompanionSection mounts it. */
function PhoneSetupFlow() {
  return createElement(PhoneSetupFlowView, { controller: usePhoneSetupController() });
}

const PAIRING_TOKEN = `mb_pair_${"a".repeat(43)}`;
const TAILNET = "mac.tail1234.ts.net";

function desktop(initial: Partial<CompanionState> = {}) {
  let companion: CompanionState = {
    enabled: false,
    keepAwake: false,
    port: 8810,
    devices: [],
    pairing: null,
    ...initial,
  };
  const bridge = {
    companion: {
      state: vi.fn(async () => companion),
      start: vi.fn(async () => {
        companion = {
          ...companion,
          enabled: true,
          lan: "192.168.1.34",
          endpoints: [
            { kind: "lan" as const, url: "http://192.168.1.34:8810", priority: 200 },
          ],
        };
        return companion;
      }),
      stop: vi.fn(async () => companion),
      keepAwake: vi.fn(async () => companion),
      refreshTailscale: vi.fn(async () => {
        companion = {
          ...companion,
          tailscale: "100.99.1.2",
          tailnetName: TAILNET,
          endpoints: [
            { kind: "tailnet" as const, url: `http://${TAILNET}:8810`, priority: 100 },
            { kind: "lan" as const, url: "http://192.168.1.34:8810", priority: 200 },
          ],
        };
        return companion;
      }),
      pairing: vi.fn(async (open: boolean) => {
        companion = {
          ...companion,
          pairing: open
            ? { code: "123456", token: PAIRING_TOKEN, expiresAt: Date.now() + 120_000 }
            : null,
        };
        return companion;
      }),
      cloudDesktop: vi.fn(async () => companion),
      browserControl: vi.fn(async () => companion),
      revoke: vi.fn(async () => companion),
    },
  };
  return { bridge };
}

let host: HTMLDivElement;
let root: Root;
const text = () => host.textContent ?? "";
const button = (label: string) =>
  [...host.querySelectorAll("button")].find((candidate) => candidate.textContent?.trim() === label) ?? null;
const qr = () => host.querySelector('[aria-label="Device pairing QR code"]');

beforeEach(() => {
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  delete (globalThis as { ogb?: unknown }).ogb;
});

async function mount(fake: ReturnType<typeof desktop>) {
  (globalThis as { ogb?: unknown }).ogb = fake.bridge;
  flushSync(() => root.render(createElement(PhoneSetupFlow)));
  await vi.waitFor(() => expect(button("Pair a device")?.disabled).toBe(false));
}

describe("pairing over this Wi-Fi", () => {
  it("starts Remote access, opens the QR, and names the address and port the phone types", async () => {
    const fake = desktop();
    await mount(fake);

    button("Pair a device")!.click();
    await vi.waitFor(() => expect(qr()).not.toBeNull());

    expect(fake.bridge.companion.start).toHaveBeenCalledOnce();
    expect(fake.bridge.companion.pairing).toHaveBeenCalledWith(true);
    expect(fake.bridge.companion.refreshTailscale).not.toHaveBeenCalled();

    flushSync(() => button("Reveal")!.click());
    expect(text()).toContain("192.168.1.34:8810");
  });

  it("reads an already-enabled computer without starting it again", async () => {
    const fake = desktop({ enabled: true, lan: "192.168.1.34", endpoints: [
      { kind: "lan", url: "http://192.168.1.34:8810", priority: 200 },
    ] });
    await mount(fake);

    button("Pair a device")!.click();
    await vi.waitFor(() => expect(qr()).not.toBeNull());

    expect(fake.bridge.companion.start).not.toHaveBeenCalled();
    expect(fake.bridge.companion.pairing).toHaveBeenCalledWith(true);
  });

  it("says so and stays closed when this computer has no Wi-Fi address to hand out", async () => {
    const fake = desktop({ enabled: true, lan: null });
    await mount(fake);

    button("Pair a device")!.click();

    await vi.waitFor(() => expect(text()).toContain("Direct Wi-Fi pairing isn’t available on this computer right now"));
    expect(qr()).toBeNull();
    expect(fake.bridge.companion.pairing).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(button("Pair a device")).not.toBeNull());
  });
});

/** Settings mounts the view, and its Advanced panel holds the Tailscale button. */
function PhoneSetupFlowWithTailscale() {
  const controller = usePhoneSetupController();
  return createElement(
    "div",
    null,
    createElement("button", { onClick: controller.useTailscale }, "Pair over Tailscale"),
    createElement(PhoneSetupFlowView, { controller }),
  );
}

describe("pairing over Tailscale", () => {
  it("refreshes Tailscale first, then hands the phone the MagicDNS name", async () => {
    const fake = desktop({ enabled: true, lan: "192.168.1.34", endpoints: [
      { kind: "lan", url: "http://192.168.1.34:8810", priority: 200 },
    ] });
    (globalThis as { ogb?: unknown }).ogb = fake.bridge;
    flushSync(() => root.render(createElement(PhoneSetupFlowWithTailscale)));
    // The controller needs the first state read before it can build any route.
    await vi.waitFor(() => expect(button("Pair a device")?.disabled).toBe(false));

    button("Pair over Tailscale")!.click();
    await vi.waitFor(() => expect(qr()).not.toBeNull());

    expect(fake.bridge.companion.refreshTailscale).toHaveBeenCalledOnce();
    expect(fake.bridge.companion.pairing).toHaveBeenCalledWith(true);
    expect(fake.bridge.companion.start).not.toHaveBeenCalled();

    flushSync(() => button("Reveal")!.click());
    expect(text()).toContain(`${TAILNET}:8810`);
    expect(text()).not.toContain("192.168.1.34:8810");
  });
});
