// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { GATEWAY_TOPUP_URL } from "../../../shared/gateway-failure";

const fx = vi.hoisted(() => ({
  config: {} as Record<string, unknown>,
}));

const links = vi.hoisted(() => ({
  open: vi.fn(async (_url: string) => {}),
}));

vi.mock("@/lib/app-links", () => ({
  openExternalLink: links.open,
}));

vi.mock("@/state/store", async (original) => {
  const actual = await original<typeof import("@/state/store")>();
  return {
    ...actual,
    useStore: () => ({ state: { ...actual.initialState, config: fx.config }, dispatch: vi.fn() }),
  };
});

const { MengBotAccountCard } = await import("./MengBotAccountCard");

type Bridge = NonNullable<NonNullable<Window["ogb"]>["mengbotAccount"]>;
type State = Awaited<ReturnType<Bridge["state"]>>;

const connected = (overrides: Partial<State> = {}): State => ({
  status: "connected",
  email: "owner@example.test",
  plan: null,
  dreamcoin: 1200,
  cny: 12,
  models: ["mengbot-deepseek-flash", "mengbot-deepseek-pro"],
  defaultModel: "mengbot-deepseek-flash",
  requests: 49,
  ...overrides,
});

function bridge(state: State) {
  const calls = { connect: vi.fn(), cancel: vi.fn(), signOut: vi.fn(), refresh: vi.fn() };
  calls.connect.mockResolvedValue(state);
  calls.cancel.mockResolvedValue({ status: "signed-out" } as State);
  calls.signOut.mockResolvedValue({ status: "signed-out" } as State);
  calls.refresh.mockResolvedValue(state);
  const unsubscribe = vi.fn();
  const b = {
    state: vi.fn().mockResolvedValue(state),
    onState: vi.fn().mockReturnValue(unsubscribe),
    ...calls,
  };
  (window as unknown as { ogb?: unknown }).ogb = { mengbotAccount: b };
  return { b, calls, unsubscribe };
}

let host: HTMLDivElement;
let root: Root;

const render = () => flushSync(() => root.render(createElement(MengBotAccountCard)));
const text = () => host.textContent ?? "";

beforeEach(() => {
  setLocale("en");
  fx.config = {};
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  delete (window as unknown as { ogb?: unknown }).ogb;
});

describe("the MengBot account card", () => {
  it("signs out quietly, without asking for or showing a key", async () => {
    const { calls } = bridge({ status: "signed-out" });
    render();
    await vi.waitFor(() => expect(text()).toContain("Enable API"));
    expect(text()).toContain("No key to copy or paste");
    expect(text()).not.toMatch(/mb_acct_/);
    const button = [...host.querySelectorAll("button")].find((element) => element.textContent?.includes("Enable API"))!;
    flushSync(() => button.click());
    await vi.waitFor(() => expect(calls.connect).toHaveBeenCalledTimes(1));
  });

  it("shows the user code while a browser approval waits, and cancels it", async () => {
    const { calls } = bridge({
      status: "waiting", userCode: "ABCD-1234", verificationUri: "https://apikey.mengbot.com.cn/device",
      verificationUriComplete: "https://apikey.mengbot.com.cn/device?code=ABCD-1234",
      expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
    });
    render();
    await vi.waitFor(() => expect(text()).toContain("ABCD-1234"));
    const link = host.querySelector<HTMLAnchorElement>('a[href*="/device?code="]')!;
    expect(link.target).toBe("_blank");
    const cancel = [...host.querySelectorAll("button")].find((element) => element.textContent === "Cancel")!;
    flushSync(() => cancel.click());
    await vi.waitFor(() => expect(calls.cancel).toHaveBeenCalledTimes(1));
  });

  it("shows the connected account, its dreamcoin and its models", async () => {
    bridge(connected());
    render();
    await vi.waitFor(() => expect(text()).toContain("1200 dreamcoin"));
    // The card wears the account's own mascot instead of an "MB" placeholder: the 28px slot draws the simplified crop.
    const mascot = host.querySelector("[data-mengbot-mascot]");
    expect(mascot).not.toBeNull();
    expect(mascot?.getAttribute("data-mengbot-mascot")).toBe("simple");
    expect(mascot?.getAttribute("viewBox")).toBe("64 46 192 160");
    expect(mascot?.getAttribute("aria-hidden")).toBe("true");
    expect(mascot?.querySelector('path[fill="#2B1B56"]')).not.toBeNull();
    expect(mascot?.querySelector('path[fill="#E0C8A2"]')).not.toBeNull();
    expect(text()).toContain("owner@example.test");
    expect(text()).toContain("2 models");
    expect(host.querySelector("[data-mengbot-account]")?.getAttribute("data-mengbot-account")).toBe("connected");
    expect(text()).not.toMatch(/mb_acct_/);
  });

  it("never turns a missing balance into zero", async () => {
    bridge(connected({ dreamcoin: null, cny: null }));
    render();
    await vi.waitFor(() => expect(text()).toContain("Balance —"));
    expect(text()).not.toContain("0 dreamcoin");
  });

  it("opens the top-up page when the dreamcoin balance is zero", async () => {
    bridge(connected({ dreamcoin: 0, requests: 0 }));
    render();
    await vi.waitFor(() => expect(text()).toContain("No dreamcoin left"));
    const topUp = host.querySelector<HTMLButtonElement>("[data-mengbot-topup]")!;
    expect(topUp.tagName).toBe("BUTTON");
    flushSync(() => topUp.click());
    await vi.waitFor(() => expect(links.open).toHaveBeenCalledWith(GATEWAY_TOPUP_URL));
    expect(GATEWAY_TOPUP_URL).toBe("https://apikey-admin.mengbot.com.cn/account");
    expect(topUp.textContent).toContain("Add dreamcoin");
    expect(text()).toContain("0 requests this month");
  });

  it("offers a fresh sign-in when the device was revoked", async () => {
    bridge({ status: "reauth-required", reason: "device_revoked", email: "owner@example.test" });
    render();
    await vi.waitFor(() => expect(text()).toContain("This device was revoked"));
    expect(text()).toContain("Sign in again");
    expect(text()).toContain("owner@example.test");
  });

  it("shows a retry for a service error, not a blank card", async () => {
    bridge({ status: "error", code: "server_error", message: "The account service is unavailable." });
    render();
    await vi.waitFor(() => expect(text()).toContain("The account service is unavailable."));
    expect([...host.querySelectorAll("button")].some((element) => element.textContent?.includes("Try again"))).toBe(true);
  });

  it("refuses to pretend a token was stored when the system keyring is missing", async () => {
    bridge({ status: "error", code: "keyring_unavailable", message: "raw fallback" });
    render();
    await vi.waitFor(() => expect(text()).toContain("no secure keyring"));
    expect(text()).not.toContain("raw fallback");
  });
});
