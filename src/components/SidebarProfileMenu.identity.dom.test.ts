// @vitest-environment happy-dom
// The bottom account entry and the rail's account sheet must tell the truth about two separate grants:
// the MengBot API account (mengbotAccount) and MengBot Cloud device accounts (accounts.list). These tests render the
// real components with bridge-shaped fakes and no network.
import { createElement, type ComponentProps, type ComponentType } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";

const fx = vi.hoisted(() => ({
  config: {} as Record<string, unknown>,
  dispatch: vi.fn(),
  api: vi.fn(async () => ({ providers: [] })),
}));

vi.mock("@/state/store", async (original) => {
  const actual = await original<typeof import("@/state/store")>();
  return {
    ...actual,
    api: () => fx.api(),
    useStore: () => ({ state: { ...actual.initialState, config: fx.config }, dispatch: fx.dispatch }),
  };
});
// Keep the account entry real; stub only unrelated, network-heavy siblings of its footer menu.
vi.mock("./AccountMove", () => ({ AccountMoveStatus: () => null, useAccountMove: () => ({ kind: null, items: [] }) }));
vi.mock("./SidebarFooterNav", () => ({ useAutomationsNeedYou: () => false }));
vi.mock("./SidebarPhoneButton", () => ({ useSidebarPhoneStatus: () => ({ kind: "unavailable", label: "", pairedCount: 0, connectedCount: 0 }) }));
vi.mock("./CloudUsageMeter", () => ({ usageBridge: () => undefined }));
vi.mock("./CloudTrialNotice", () => ({ useCloudPlanSnapshot: () => null }));
vi.mock("@/lib/cloud-files", () => ({ useCloudFilesReady: () => false }));
// The local owner's own profile (not a Cloud sign-in) is what the original entry shows when no API account outranks it.
vi.mock("@/lib/session", async (original) => ({
  ...await original<typeof import("@/lib/session")>(),
  readSessionState: async () => ({ kind: "loopback" as const }),
}));
// Phone pairing is unrelated to identity here; its loader would otherwise ask the happy-dom origin for /api/config.
vi.mock("@/lib/phone-pairing", async (original) => ({
  ...await original<typeof import("@/lib/phone-pairing")>(),
  loadPhonePairingAccess: async () => ({ session: { kind: "unauthenticated", error: "test" }, pairingCodes: false }),
}));
vi.mock("./AboutDialog", () => ({ AboutDialog: () => null }));
vi.mock("./FeedbackDialog", () => ({ FeedbackDialog: () => null }));
vi.mock("./lazy-screens", () => ({ PhoneAppDialog: () => null }));

const { SidebarProfileMenu } = await import("./SidebarProfileMenu");
const { AccountsSheet } = await import("./AccountMenu");

type ApiSnapshot = {
  status: "connected" | "signed-out" | "waiting" | "reauth-required" | "error";
  email?: string | null;
  dreamcoin?: number | null;
  models?: string[];
  plan?: string | null;
};
type CloudRow = { id: string; email: string; signIn?: true };
type CloudView = { active: CloudRow | null };

const connected = (email = "mengbot996@163.com"): ApiSnapshot => ({
  status: "connected",
  email,
  plan: null,
  dreamcoin: 463.4233,
  models: ["mengbot-deepseek-flash", "mengbot-deepseek-pro"],
});

/** A push-capable stand-in for the non-secret mengbotAccount bridge. No refresh/connect/signOut is offered on purpose. */
function apiBridge(initial: ApiSnapshot) {
  let current = initial;
  let listener: ((next: ApiSnapshot) => void) | undefined;
  const state = vi.fn(async () => current);
  const onState = vi.fn((callback: (next: ApiSnapshot) => void) => {
    listener = callback;
    return () => { if (listener === callback) listener = undefined; };
  });
  return {
    bridge: { state, onState },
    state,
    onState,
    push(next: ApiSnapshot) {
      current = next;
      listener?.(next);
    },
  };
}

/** A push-capable stand-in for the Cloud device-account list. Only accounts.list can say Cloud is signed in or out. */
function accountsBridge(initial: CloudView) {
  let current = initial;
  const listeners = new Set<() => void>();
  const list = vi.fn(async () => current);
  const onChanged = vi.fn((callback: () => void) => {
    listeners.add(callback);
    return () => { listeners.delete(callback); };
  });
  return {
    bridge: { list, onChanged, signOut: vi.fn(async () => ({ outcome: "signed-out", view: current })) },
    list,
    onChanged,
    push(next: CloudView) {
      current = next;
      for (const callback of [...listeners]) callback();
    },
  };
}

function cloudBridge() {
  const state = vi.fn(async () => ({ status: "signed-out" }));
  const begin = vi.fn(async () => ({ status: "connecting" }));
  const onState = vi.fn(() => () => {});
  return { state, begin, onState };
}

function installOgb({ api, accounts, cloud = true }: { api?: ReturnType<typeof apiBridge>; accounts?: ReturnType<typeof accountsBridge>; cloud?: boolean } = {}) {
  const cloudAccount = cloud ? cloudBridge() : undefined;
  const workspaces = undefined;
  const ogb = {
    platform: "win32",
    app: { version: "0.1.35-beta.20", ownPage: true },
    ...(api ? { mengbotAccount: api.bridge } : {}),
    ...(accounts ? { accounts: accounts.bridge } : {}),
    ...(cloudAccount ? { cloudAccount } : {}),
    workspaces,
  };
  (window as unknown as { ogb?: unknown }).ogb = ogb;
  return { cloudAccount };
}

let host: HTMLDivElement;
let root: Root;

type ProfileMenuProps = NonNullable<ComponentProps<typeof SidebarProfileMenu>>;
// React's createElement overloads do not accept an optional-props component directly; the runtime component is unchanged.
const Menu = SidebarProfileMenu as unknown as ComponentType<Partial<ProfileMenuProps>>;

function mount(props: Partial<ProfileMenuProps> = {}) {
  flushSync(() => root.render(createElement(Menu, props)));
}

const trigger = () => host.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!;
const status = () => trigger().querySelector<HTMLElement>('[data-account-status="mengbot-api"]');
const menu = () => document.body.querySelector<HTMLElement>('[data-sidebar-popover-menu]');
const row = (key: string) => document.body.querySelector<HTMLButtonElement>(`[data-sidebar-popover-menu] [data-menu-key="${key}"]`);
function openMenu() {
  flushSync(() => trigger().click());
  return vi.waitFor(() => { expect(menu()).not.toBeNull(); expect(row("settings")).not.toBeNull(); });
}

beforeEach(() => {
  setLocale("en");
  fx.config = {};
  fx.dispatch.mockReset();
  fx.api.mockClear();
  // Popover closing is instant with reduced motion; opening still renders synchronously through the portal.
  document.documentElement.dataset.reducedMotion = "true";
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  delete (window as unknown as { ogb?: unknown }).ogb;
  delete document.documentElement.dataset.reducedMotion;
  document.body.innerHTML = "";
  setLocale("en");
});

describe("bottom account entry: MengBot API identity", () => {
  it("shows the connected API email and status instead of generic You, and names the Cloud sign-in separately (zh)", async () => {
    setLocale("zh");
    const api = apiBridge(connected());
    const accounts = accountsBridge({ active: null });
    const { cloudAccount } = installOgb({ api, accounts });
    mount();
    await vi.waitFor(() => expect(trigger().textContent).toContain("mengbot996@163.com"));
    expect(trigger().textContent).toContain("已连接 · API 已开通");
    expect(trigger().textContent).not.toContain("你");
    expect(trigger().querySelector("[data-account-identity]")?.getAttribute("data-account-identity")).toBe("mengbot-api");
    expect(status()?.textContent).toBe("已连接 · API 已开通");
    expect(trigger().getAttribute("aria-label")).toContain("mengbot996@163.com");
    expect(accounts.list).toHaveBeenCalled();
    expect(api.state).toHaveBeenCalled();

    await openMenu();
    const apiRow = row("mengbot-account")!;
    const cloudRow = row("account")!;
    expect(apiRow.textContent).toContain("mengbot996@163.com");
    expect(apiRow.textContent).toContain("已开通");
    expect(apiRow.parentElement?.textContent).toContain("MengBot 账号");
    expect(cloudRow.textContent).toBe("登录 MengBot Cloud（云电脑 / 云服务）");
    expect(apiRow.compareDocumentPosition(cloudRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const labels = [...document.body.querySelectorAll<HTMLButtonElement>("[data-sidebar-popover-menu] [data-menu-key]")].map((item) => item.textContent?.trim());
    expect(labels).not.toContain("登录");
    expect(JSON.stringify(labels)).not.toContain("mb_acct_");

    fx.dispatch.mockClear();
    flushSync(() => apiRow.click());
    expect(fx.dispatch).toHaveBeenCalledWith({ type: "toggleAppSettings", open: true, section: "cloudAccount" });

    // The Cloud row is still the real Cloud device sign-in, not a second MengBot API action.
    await openMenu();
    flushSync(() => row("account")!.click());
    await vi.waitFor(() => expect(cloudAccount!.begin).toHaveBeenCalledOnce());
  });

  it("returns to generic You and Cloud's bare Sign in after the API account disconnects", async () => {
    const api = apiBridge(connected("api-owner@example.test"));
    const accounts = accountsBridge({ active: null });
    installOgb({ api, accounts });
    mount();
    await vi.waitFor(() => expect(trigger().textContent).toContain("api-owner@example.test"));
    expect(trigger().textContent).toContain("Connected · API enabled");

    flushSync(() => api.push({ status: "signed-out", email: "api-owner@example.test" }));
    expect(trigger().textContent).toContain("You");
    expect(trigger().textContent).not.toContain("api-owner@example.test");
    expect(status()).toBeNull();
    expect(trigger().querySelector("[data-account-identity]")?.getAttribute("data-account-identity")).toBe("default");
    await openMenu();
    expect(row("mengbot-account")).toBeNull();
    expect(row("account")?.textContent).toBe("Sign in");
  });

  it("keeps Cloud active as the main identity and lists the connected API account separately", async () => {
    fx.config = { profile: { name: "Local Owner", email: "local-owner@example.test" } };
    const api = apiBridge(connected("api-owner@example.test"));
    const accounts = accountsBridge({ active: { id: "cloud-a", email: "cloud-owner@example.test" } });
    installOgb({ api, accounts });
    mount();
    await vi.waitFor(() => expect(api.state).toHaveBeenCalled());
    await vi.waitFor(() => expect(accounts.list).toHaveBeenCalled());
    await vi.waitFor(() => expect(trigger().textContent).toContain("Local Owner"));
    expect(trigger().textContent).not.toContain("api-owner@example.test");
    expect(trigger().querySelector("[data-account-identity]")?.getAttribute("data-account-identity")).toBe("default");
    expect(status()).toBeNull();

    await openMenu();
    expect(row("account")?.textContent).toBe("Cloud");
    const cloudActive = row("accounts-active")!;
    const apiRow = row("mengbot-account")!;
    expect(cloudActive.textContent).toContain("cloud-owner@example.test");
    expect(cloudActive.parentElement?.textContent).toContain("MengBot Cloud account");
    expect(apiRow.textContent).toContain("api-owner@example.test");
    expect(apiRow.textContent).toContain("API enabled");
    expect(apiRow.parentElement?.textContent).toContain("MengBot account");
    expect(row("accounts-sign-out")).not.toBeUndefined();
    expect(cloudActive.compareDocumentPosition(apiRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(apiRow.compareDocumentPosition(row("accounts-sign-out")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("keeps the email/status in the simple row and the collapsed rail's accessible name", async () => {
    const api = apiBridge(connected());
    const accounts = accountsBridge({ active: null });
    installOgb({ api, accounts });
    const place = {
      bridge: { state: async () => ({ local: true, name: "This computer" }), menu: async () => {} },
      current: { local: true, name: "This computer" },
      cloudHome: false,
      onLine: "",
      openMenu: vi.fn(),
      switchable: true,
    };
    mount({ simple: { place, owner: null, automationsNeedYou: false } as unknown as ProfileMenuProps["simple"] });
    await vi.waitFor(() => expect(trigger().textContent).toContain("mengbot996@163.com"));
    expect(trigger().textContent).toContain("Connected · API enabled");
    expect(trigger().querySelector("[data-account-identity]")?.getAttribute("data-account-identity")).toBe("mengbot-api");
    expect(trigger().getAttribute("title")).toContain("mengbot996@163.com");
    expect(trigger().getAttribute("title")).toContain("Connected · API enabled");
    await openMenu();
    expect(row("mengbot-account")?.textContent).toContain("mengbot996@163.com");
    expect(row("account")?.textContent).toBe("Sign in to MengBot Cloud (cloud computers and services)");

    flushSync(() => mount({ iconOnly: true, rail: true }));
    await vi.waitFor(() => expect(trigger().getAttribute("aria-label")).toContain("mengbot996@163.com"));
    expect(trigger().getAttribute("aria-label")).toContain("Connected · API enabled");
    expect(trigger().querySelector("[data-account-identity]")?.getAttribute("data-account-identity")).toBe("mengbot-api");
    expect(status()).not.toBeNull();
  });

  it("is safe without a renderer bridge and keeps the original You / bare Sign in when the API bridge is absent", async () => {
    // Browser: no window.ogb at all.
    mount();
    await vi.waitFor(() => expect(trigger().textContent).toContain("You"));
    expect(status()).toBeNull();
    expect(trigger().querySelector("[data-account-identity]")?.getAttribute("data-account-identity")).toBe("default");
    await openMenu();
    expect(row("mengbot-account")).toBeNull();
    expect(row("account")).toBeNull();
    flushSync(() => root.unmount());
    root = createRoot(host);

    // Older desktop preload with Cloud accounts but no mengbotAccount bridge: fall back to the original Cloud-only UI.
    const accounts = accountsBridge({ active: null });
    installOgb({ accounts });
    mount();
    await vi.waitFor(() => expect(accounts.list).toHaveBeenCalled());
    await openMenu();
    expect(trigger().textContent).toContain("You");
    expect(status()).toBeNull();
    expect(row("mengbot-account")).toBeNull();
    expect(row("account")?.textContent).toBe("Sign in");
  });

  it("stays on the original Cloud-only entry when reading the API bridge fails", async () => {
    const accounts = accountsBridge({ active: null });
    const state = vi.fn(async () => { throw new Error("not the local page"); });
    const onState = vi.fn(() => () => {});
    (window as unknown as { ogb?: unknown }).ogb = {
      platform: "win32", app: { version: "0.1.35-beta.20", ownPage: true }, accounts: accounts.bridge, cloudAccount: cloudBridge(),
      mengbotAccount: { state, onState },
    };
    mount();
    await vi.waitFor(() => expect(accounts.list).toHaveBeenCalled());
    await vi.waitFor(() => expect(state).toHaveBeenCalled());
    await Promise.resolve();
    expect(trigger().textContent).toContain("You");
    expect(status()).toBeNull();
    await openMenu();
    expect(row("mengbot-account")).toBeNull();
    expect(row("account")?.textContent).toBe("Sign in");
  });

  it("still reads state() when an older subscription throws synchronously", async () => {
    const accounts = accountsBridge({ active: null });
    const state = vi.fn(async () => connected("api-owner@example.test"));
    const onState = vi.fn(() => { throw new Error("no subscription"); });
    (window as unknown as { ogb?: unknown }).ogb = {
      platform: "win32", app: { version: "0.1.35-beta.20", ownPage: true }, accounts: accounts.bridge, cloudAccount: cloudBridge(),
      mengbotAccount: { state, onState },
    };
    mount();
    await vi.waitFor(() => expect(trigger().textContent).toContain("api-owner@example.test"));
    expect(status()?.textContent).toBe("Connected · API enabled");
    expect(onState).toHaveBeenCalledOnce();
    expect(state).toHaveBeenCalled();
  });
});

describe("account sheet on the native rail or main page", () => {
  function mountSheet() {
    flushSync(() => root.render(createElement(AccountsSheet, { onClose: vi.fn() })));
  }

  it("shows a connected API account even while Cloud's accounts.list has no active account", async () => {
    const api = apiBridge(connected());
    const accounts = accountsBridge({ active: null });
    installOgb({ api, accounts });
    mountSheet();
    await vi.waitFor(() => expect(host.querySelector("[data-accounts-mengbot]")?.textContent).toContain("mengbot996@163.com"));
    const block = host.querySelector("[data-accounts-mengbot]")!;
    expect(block.textContent).toContain("MengBot account");
    expect(block.textContent).toContain("API enabled");
    expect(host.querySelector("[data-accounts-active]")).toBeNull();
    expect(host.querySelector("[data-accounts-sign-out]")).toBeNull();

    // Disconnecting the API account removes only this block; no Cloud account was invented.
    flushSync(() => api.push({ status: "signed-out" }));
    expect(host.querySelector("[data-accounts-mengbot]")).toBeNull();
    expect(host.querySelector("[data-accounts-active]")).toBeNull();
  });

  it("lists both grants when Cloud is active as well, without a token or fake Cloud session", async () => {
    const api = apiBridge(connected("api-owner@example.test"));
    const accounts = accountsBridge({ active: { id: "cloud-a", email: "cloud-owner@example.test" } });
    installOgb({ api, accounts });
    mountSheet();
    await vi.waitFor(() => expect(host.querySelector("[data-accounts-mengbot]")?.textContent).toContain("api-owner@example.test"));
    await vi.waitFor(() => expect(host.querySelector("[data-accounts-active]")?.textContent).toContain("cloud-owner@example.test"));
    expect(host.querySelector("[data-accounts-sign-out]")).not.toBeNull();
    expect(host.textContent).not.toContain("mb_acct_");
  });
});
