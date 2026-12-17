// @vitest-environment happy-dom
import { act, createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CloudAccountState } from "../../../electron/cloud-account.mjs";
import { setLocale } from "@/lib/i18n";
import { CloudConsolePage } from "./CloudConsolePanel";

vi.mock("@/state/store", () => ({ useStore: () => ({ state: {}, dispatch: vi.fn() }) }));

const account: CloudAccountState = {
  status: "connected",
  account: { id: "fixture", email: "person@example.test" },
  entitlement: { plan: "pro", tier: "personal", status: "active", expiresAt: Date.UTC(2027, 0, 2), version: 1 },
  machine: { status: "ready", origin: "https://cloud.example.test" },
  usage: { tier: "personal", resetsAt: Date.UTC(2026, 11, 1), meters: [{ kind: "computerHours", used: 12, max: 100 }], upgrades: [] },
  clouds: [{ id: "cloud-1", name: "My Cloud", color: "blue", role: "owner", tier: "personal", runsOn: "cloud", status: "ready", origin: "https://cloud.example.test", teamId: null, primary: true, managed: true }],
};

let host: HTMLDivElement;
let root: Root;
const connectHome = vi.fn(async () => account);

beforeEach(() => {
  setLocale("en");
  connectHome.mockClear();
  window.ogb = {
    cloudAccount: {
      state: vi.fn(async () => account), onState: () => () => {}, begin: vi.fn(), signInAgain: vi.fn(), reopen: vi.fn(), cancel: vi.fn(),
      refresh: vi.fn(async () => account), signOut: vi.fn(async () => ({ status: "signed-out" })), openDashboard: vi.fn(async () => account), connectHome,
    },
  } as never;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  delete (window as { ogb?: unknown }).ogb;
});

const wait = async () => { for (let index = 0; index < 12; index++) await Promise.resolve(); };

describe("the Cloud console", () => {
  it("makes a signed-out visit a value proposition, not a dead end", async () => {
    window.ogb = {
      cloudAccount: {
        state: vi.fn(async () => ({ status: "signed-out" })), onState: () => () => {}, begin: vi.fn(async () => ({ status: "connecting" })),
        signInAgain: vi.fn(), reopen: vi.fn(), cancel: vi.fn(), refresh: vi.fn(), signOut: vi.fn(), openDashboard: vi.fn(), connectHome: vi.fn(),
      },
    } as never;
    await act(async () => { root.render(createElement(CloudConsolePage)); await wait(); });
    const text = document.body.textContent ?? "";
    expect(text).toContain("Your bots keep working after this computer sleeps");
    expect(text).toContain("Sign in to Cloud");
    expect(text).toContain("Add dreamcoin");
    expect(document.body.innerHTML).not.toContain("See plans");
    const linked = [...document.querySelectorAll("a")].map((anchor) => anchor.getAttribute("href"));
    expect(linked).toContain("https://apikey-admin.mengbot.com.cn/account");
    expect(document.body.innerHTML).not.toContain("pay.mengbot.com.cn");
    expect(document.body.innerHTML).not.toContain("/subscribe");
  });

  it("shows the plan, the machine, the month and every Cloud, and opens My Cloud", async () => {
    await act(async () => { root.render(createElement(CloudConsolePage)); await wait(); });
    expect(document.querySelector("[data-cloud-console]")).not.toBeNull();
    await vi.waitFor(() => expect(document.body.textContent).toContain("Plan and subscription"));
    const text = document.body.textContent ?? "";
    expect(text).toContain("This month's allowances");
    expect(text).toContain("My Cloud");
    expect(text).toContain("Add dreamcoin");
    const linked = [...document.querySelectorAll("a")].map((anchor) => anchor.getAttribute("href"));
    expect(linked).toContain("https://apikey-admin.mengbot.com.cn/account");
    expect(document.body.innerHTML).not.toContain("pay.mengbot.com.cn");
    expect(document.body.innerHTML).not.toContain("/subscribe");
    await act(async () => { [...document.querySelectorAll("button")].find((button) => button.textContent === "Open the Cloud")!.click(); await wait(); });
    expect(connectHome).toHaveBeenCalledTimes(1);

  });
});