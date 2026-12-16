// @vitest-environment happy-dom
// One visible MengBot account: API authorization (mengbotAccount) is unified with Cloud device accounts in the entry,
// the menu and the native rail sheet, while main still owns two separate grants/tokens. These tests render the real
// components with push-capable bridge fakes and never touch a real account or network.
import { createElement, type ComponentProps, type ComponentType } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";

const fx = vi.hoisted(() => ({
  config: {} as Record<string, unknown>,
  dispatch: vi.fn(),
  api: vi.fn(async () => ({ providers: [] })),
  toast: vi.fn(),
}));

vi.mock("@/state/store", async (original) => {
  const actual = await original<typeof import("@/state/store")>();
  return {
    ...actual,
    api: () => fx.api(),
    useStore: () => ({ state: { ...actual.initialState, config: fx.config }, dispatch: fx.dispatch }),
  };
});
vi.mock("@/lib/toast", () => ({ showToast: (...args: unknown[]) => fx.toast(...args) }));
// Keep the account entry and account sheet real; stub only unrelated, network-heavy siblings of the footer menu.
vi.mock("./AccountMove", () => ({ AccountMoveStatus: () => null, useAccountMove: () => ({ kind: null, items: [] }) }));
vi.mock("./SidebarFooterNav", () => ({ useAutomationsNeedYou: () => false }));
vi.mock("./SidebarPhoneButton", () => ({ useSidebarPhoneStatus: () => ({ kind: "unavailable", label: "", pairedCount: 0, connectedCount: 0 }) }));
vi.mock("./CloudUsageMeter", () => ({ usageBridge: () => undefined }));
vi.mock("./CloudTrialNotice", () => ({ useCloudPlanSnapshot: () => null }));
vi.mock("@/lib/cloud-files", () => ({ useCloudFilesReady: () => false }));
// The local owner's own profile is what the original entry shows when no API account outranks it.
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
  warning?: string;
  code?: string;
  message?: string;
};
type CloudRow = { id: string; email: string; signIn?: true };
type CloudView = { active: CloudRow | null };
type CloudSignOutResult = { outcome: "signed-out" | "switched" | "moving" | "gone" | "failed"; email?: string; view: CloudView };
type ApiOptions = { signOut?: () => Promise<ApiSnapshot> | ApiSnapshot; connect?: () => Promise<ApiSnapshot> | ApiSnapshot };
type AccountsOptions = { signOut?: (id: string) => Promise<CloudSignOutResult> | CloudSignOutResult };

const connected = (email = "mengbot996@163.com"): ApiSnapshot => ({
  status: "connected",
  email,
  plan: null,
  dreamcoin: 463.4233,
  models: ["mengbot-deepseek-flash", "mengbot-deepseek-pro"],
});

/** Push-capable stand-in for the non-secret mengbotAccount bridge. Default signOut/connect mirror main's state push. */
function apiBridge(initial: ApiSnapshot, options: ApiOptions = {}) {
  let current = initial;
  const listeners = new Set<(next: ApiSnapshot) => void>();
  const publish = (next: ApiSnapshot) => { current = next; for (const listener of [...listeners]) listener(next); };
  const state = vi.fn(async () => current);
  const onState = vi.fn((callback: (next: ApiSnapshot) => void) => {
    listeners.add(callback);
    return () => { listeners.delete(callback); };
  });
  const connect = vi.fn(async () => {
    const next = options.connect ? await options.connect() : { status: "waiting" as const };
    if (next?.status) publish(next);
    return next;
  });
  const signOut = vi.fn(async () => {
    const next = options.signOut ? await options.signOut() : { status: "signed-out" as const, email: current.email };
    if (next?.status) publish(next);
    return next;
  });
  return {
    bridge: { state, onState, connect, signOut, cancel: vi.fn(async () => current), refresh: vi.fn(async () => current) },
    state, onState, connect, signOut,
    push: publish,
  };
}

/** Push-capable stand-in for Cloud's separate device-account list; only accounts.list can say Cloud is active. */
function accountsBridge(initial: CloudView, options: AccountsOptions = {}) {
  let current = initial;
  const listeners = new Set<() => void>();
  const notify = () => { for (const callback of [...listeners]) callback(); };
  const list = vi.fn(async () => current);
  const onChanged = vi.fn((callback: () => void) => {
    listeners.add(callback);
    return () => { listeners.delete(callback); };
  });
  const signOut = vi.fn(async (id: string): Promise<CloudSignOutResult> => {
    if (options.signOut) return options.signOut(id);
    current = { active: null };
    notify();
    return { outcome: "signed-out", view: current };
  });
  return {
    bridge: { list, onChanged, signOut },
    list, onChanged, signOut,
    push(next: CloudView) { current = next; notify(); },
  };
}

function cloudBridge() {
  const state = vi.fn(async () => ({ status: "signed-out" }));
  const begin = vi.fn(async () => ({ status: "connecting" }));
  const onState = vi.fn(() => () => {});
  return { state, begin, onState };
}

function installOgb({ api, accounts, cloud = true, ownPage = true }: { api?: ReturnType<typeof apiBridge>; accounts?: ReturnType<typeof accountsBridge>; cloud?: boolean; ownPage?: boolean } = {}) {
  const cloudAccount = cloud ? cloudBridge() : undefined;
  const ogb = {
    platform: "win32",
    app: { version: "0.1.35-beta.21", ownPage },
    ...(api ? { mengbotAccount: api.bridge } : {}),
    ...(accounts ? { accounts: accounts.bridge } : {}),
    ...(cloudAccount ? { cloudAccount } : {}),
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
const dialog = () => document.body.querySelector<HTMLElement>('[role="alertdialog"]');
const dialogButton = (label: string) => [...(dialog()?.querySelectorAll<HTMLButtonElement>("button") ?? [])].find((button) => button.textContent?.trim() === label);
async function openMenu() {
  flushSync(() => trigger().click());
  return vi.waitFor(() => { expect(menu()).not.toBeNull(); expect(row("settings")).not.toBeNull(); });
}
async function clickLogoutAndConfirm({ confirm = "Sign out" } = {}, cancel = false) {
  await openMenu();
  flushSync(() => row("accounts-sign-out")!.click());
  expect(dialog()).not.toBeNull();
  if (cancel) { flushSync(() => dialogButton("Cancel")!.click()); return; }
  flushSync(() => dialogButton(confirm)!.click());
}

beforeEach(() => {
  setLocale("en");
  fx.config = {};
  fx.dispatch.mockReset();
  fx.api.mockClear();
  fx.toast.mockReset();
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

describe("bottom account entry: one unified MengBot account", () => {
  it("API-only shows one MengBot identity and Log out, with no second Cloud login row (zh)", async () => {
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

    await openMenu();
    const apiRow = row("mengbot-account")!;
    const logout = row("accounts-sign-out")!;
    expect(apiRow.textContent).toContain("mengbot996@163.com");
    expect(apiRow.textContent).toContain("已开通");
    // The identity row wears the mascot at 18px: 16px loses the head lamp's bead, and the row has no room for more.
    expect(apiRow.querySelector("[data-mengbot-mascot]")).not.toBeNull();
    expect(apiRow.querySelector("[data-mengbot-mascot]")?.getAttribute("data-mengbot-mascot")).toBe("simple");
    expect(apiRow.querySelector("[data-mengbot-avatar]")?.getAttribute("data-mengbot-avatar")).toBe("18");
    expect(apiRow.parentElement?.textContent).toContain("MengBot 账号");
    expect(logout.textContent).toBe("退出登录");
    expect(logout.querySelector("svg")?.classList.contains("lucide-log-out")).toBe(true);
    // The account section is exactly the identity row followed by Log out; no Cloud sign-in entry exists.
    const accountRows = [...document.body.querySelectorAll<HTMLElement>("[data-sidebar-popover-menu] [data-menu-key]")]
      .map((item) => item.getAttribute("data-menu-key"))
      .filter((key) => ["account", "mengbot-account", "accounts-active", "accounts-sign-out"].includes(key ?? ""));
    expect(accountRows).toEqual(["mengbot-account", "accounts-sign-out"]);
    expect(apiRow.compareDocumentPosition(logout) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(menu()?.textContent).not.toContain("登录 MengBot Cloud");
    expect(menu()?.textContent).not.toContain("云电脑 / 云服务");
    expect(cloudAccount!.begin).not.toHaveBeenCalled();
    expect(api.signOut).not.toHaveBeenCalled();

    fx.dispatch.mockClear();
    flushSync(() => apiRow.click());
    expect(fx.dispatch).toHaveBeenCalledWith({ type: "toggleAppSettings", open: true, section: "cloudAccount" });
  });

  it("API-only Log out asks first: Cancel does nothing; confirm signs out main's API account and returns to signed-out (zh)", async () => {
    setLocale("zh");
    const api = apiBridge(connected());
    const accounts = accountsBridge({ active: null });
    const { cloudAccount } = installOgb({ api, accounts });
    mount();
    await vi.waitFor(() => expect(trigger().textContent).toContain("mengbot996@163.com"));

    await openMenu();
    flushSync(() => row("accounts-sign-out")!.click());
    expect(dialog()).not.toBeNull();
    expect(dialog()?.textContent).toContain("退出 MengBot 账号？");
    expect(dialog()?.textContent).toContain("撤销本机授权");
    expect(dialog()?.textContent).toContain("正在运行的任务不会被取消");
    expect(dialog()?.textContent).not.toContain("Cloud 登录");
    expect(api.signOut).not.toHaveBeenCalled();
    flushSync(() => dialogButton("取消")!.click());
    expect(dialog()).toBeNull();
    expect(api.signOut).not.toHaveBeenCalled();
    expect(trigger().textContent).toContain("mengbot996@163.com");
    expect(status()).not.toBeNull();
    expect(fx.toast).not.toHaveBeenCalled();

    await clickLogoutAndConfirm({ confirm: "退出登录" });
    await vi.waitFor(() => expect(api.signOut).toHaveBeenCalledExactlyOnceWith());
    await vi.waitFor(() => expect(trigger().textContent).toContain("你"));
    expect(trigger().textContent).not.toContain("mengbot996@163.com");
    expect(status()).toBeNull();
    expect(trigger().querySelector("[data-account-identity]")?.getAttribute("data-account-identity")).toBe("default");
    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(accounts.bridge.signOut).not.toHaveBeenCalled();
    expect(cloudAccount!.begin).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(fx.toast).toHaveBeenCalledExactlyOnceWith("已退出登录。"));
    // Signed out still on this local page: the main login is now the MengBot account authorization.
    await openMenu();
    expect(row("account")?.textContent).toBe("登录 MengBot 账号");
    expect(row("mengbot-account")).toBeNull();
    expect(row("accounts-sign-out")).toBeNull();
  });

  it("API-only sign-out rejection is shown in the dialog and keeps the connected identity", async () => {
    const api = apiBridge(connected("api-owner@example.test"), { signOut: async () => { throw new Error("keychain locked"); } });
    const accounts = accountsBridge({ active: null });
    const { cloudAccount } = installOgb({ api, accounts });
    mount();
    await vi.waitFor(() => expect(trigger().textContent).toContain("api-owner@example.test"));
    await clickLogoutAndConfirm();
    await vi.waitFor(() => expect(api.signOut).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(document.body.querySelector("[data-account-signout-error]")?.textContent).toBe("Couldn't sign out of your MengBot account. Try again in a moment."));
    expect(dialog()).not.toBeNull();
    expect(trigger().textContent).toContain("api-owner@example.test");
    expect(trigger().textContent).toContain("Connected · API enabled");
    expect(status()).not.toBeNull();
    expect(accounts.bridge.signOut).not.toHaveBeenCalled();
    expect(cloudAccount!.begin).not.toHaveBeenCalled();
    expect(fx.toast).not.toHaveBeenCalled();
  });

  it("Cloud active stays the main identity, API is only a secondary status, and one confirm signs out both", async () => {
    fx.config = { profile: { name: "Local Owner", email: "local-owner@example.test" } };
    const api = apiBridge(connected("api-owner@example.test"));
    const accounts = accountsBridge({ active: { id: "cloud-a", email: "cloud-owner@example.test" } });
    const { cloudAccount } = installOgb({ api, accounts });
    mount();
    await vi.waitFor(() => expect(trigger().textContent).toContain("Local Owner"));
    expect(trigger().textContent).not.toContain("api-owner@example.test");
    expect(trigger().querySelector("[data-account-identity]")?.getAttribute("data-account-identity")).toBe("default");
    expect(status()).toBeNull();

    await openMenu();
    expect(row("account")?.textContent).toBe("Cloud");
    const cloudActive = row("accounts-active")!;
    expect(row("mengbot-account")).toBeNull();
    expect(cloudActive.textContent).toContain("cloud-owner@example.test");
    expect(cloudActive.textContent).toContain("Connected · API enabled");
    expect(cloudActive.parentElement?.textContent).toContain("MengBot account");
    expect(cloudActive.getAttribute("role")).toBe("menuitemradio");
    expect(menu()?.textContent).not.toContain("api-owner@example.test");
    expect(row("accounts-sign-out")).not.toBeNull();

    flushSync(() => row("accounts-sign-out")!.click());
    expect(dialog()?.textContent).toContain("Sign out of your MengBot account?");
    expect(dialog()?.textContent).toContain("revokes its authorization");
    flushSync(() => dialogButton("Sign out")!.click());
    await vi.waitFor(() => expect(api.signOut).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(accounts.bridge.signOut).toHaveBeenCalledExactlyOnceWith("cloud-a"));
    await vi.waitFor(() => expect(dialog()).toBeNull());
    // The local profile the original signed-out entry names is still this computer's owner, not the API email.
    expect(trigger().textContent).toContain("Local Owner");
    expect(trigger().textContent).not.toContain("api-owner@example.test");
    expect(status()).toBeNull();
    expect(fx.toast).toHaveBeenCalledExactlyOnceWith("Signed out.");
    expect(cloudAccount!.begin).not.toHaveBeenCalled();
    await openMenu();
    expect(row("accounts-active")).toBeNull();
    expect(row("mengbot-account")).toBeNull();
    expect(row("accounts-sign-out")).toBeNull();
    expect(row("account")?.textContent).toBe("Sign in to MengBot");
  });

  it("both active: a Cloud refusal still runs the API sign-out and reports the partial failure honestly", async () => {
    fx.config = { profile: { name: "Local Owner" } };
    const api = apiBridge(connected("api-owner@example.test"));
    const accounts = accountsBridge({ active: { id: "cloud-a", email: "cloud-owner@example.test" } }, { signOut: async () => { throw new Error("Cloud offline"); } });
    installOgb({ api, accounts });
    mount();
    await vi.waitFor(() => expect(trigger().textContent).toContain("Local Owner"));
    await clickLogoutAndConfirm();
    await vi.waitFor(() => expect(api.signOut).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(accounts.bridge.signOut).toHaveBeenCalledExactlyOnceWith("cloud-a"));
    await vi.waitFor(() => expect(document.body.querySelector("[data-account-signout-error]")?.textContent).toBe("That didn't work. Try again in a moment."));
    expect(dialog()).not.toBeNull();
    expect(fx.toast).not.toHaveBeenCalled();
    // The API grant is really gone, while Cloud stays the active identity because its cleanup did not confirm.
    expect(trigger().textContent).toContain("Local Owner");
    expect(status()).toBeNull();
  });

  it("signed out on this local page: the one login starts MengBot authorization, not the Cloud browser flow", async () => {
    const api = apiBridge({ status: "signed-out" });
    const accounts = accountsBridge({ active: null });
    const { cloudAccount } = installOgb({ api, accounts });
    mount();
    await vi.waitFor(() => expect(api.state).toHaveBeenCalled());
    await vi.waitFor(() => expect(accounts.list).toHaveBeenCalled());
    expect(trigger().textContent).toContain("You");
    expect(status()).toBeNull();
    await openMenu();
    expect(row("mengbot-account")).toBeNull();
    expect(row("accounts-sign-out")).toBeNull();
    const login = row("account")!;
    expect(login.textContent).toBe("Sign in to MengBot");
    flushSync(() => login.click());
    await vi.waitFor(() => expect(api.connect).toHaveBeenCalledExactlyOnceWith());
    expect(cloudAccount!.begin).not.toHaveBeenCalled();
    expect(accounts.bridge.signOut).not.toHaveBeenCalled();
    expect(fx.toast).not.toHaveBeenCalled();
    expect(trigger().textContent).toContain("You");
  });

  it("MengBot sign-in rejection gives feedback and leaves the entry ready to retry", async () => {
    const api = apiBridge({ status: "signed-out" }, { connect: async () => { throw new Error("offline"); } });
    const accounts = accountsBridge({ active: null });
    const { cloudAccount } = installOgb({ api, accounts });
    mount();
    await vi.waitFor(() => expect(api.state).toHaveBeenCalled());
    await vi.waitFor(() => expect(accounts.list).toHaveBeenCalled());
    await openMenu();
    flushSync(() => row("account")!.click());
    await vi.waitFor(() => expect(api.connect).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(fx.toast).toHaveBeenCalledExactlyOnceWith("That didn't work. Try again in a moment.", { tone: "info" }));
    expect(cloudAccount!.begin).not.toHaveBeenCalled();
    expect(trigger().textContent).toContain("You");
    expect(status()).toBeNull();
  });

  it("keeps the email/status and unified account rows in the simple footer and collapsed rail", async () => {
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
    expect(row("accounts-sign-out")?.textContent).toBe("Sign out");
    expect(row("account")).toBeNull();
    expect(menu()?.textContent).not.toContain("MengBot Cloud");

    flushSync(() => mount({ iconOnly: true, rail: true }));
    await vi.waitFor(() => expect(trigger().getAttribute("aria-label")).toContain("mengbot996@163.com"));
    expect(trigger().getAttribute("aria-label")).toContain("Connected · API enabled");
    expect(trigger().querySelector("[data-account-identity]")?.getAttribute("data-account-identity")).toBe("mengbot-api");
    expect(status()).not.toBeNull();
  });

  it("wears the MengBot mark in the account entry, and a real Cloud photo still wins over it", async () => {
    const api = apiBridge(connected());
    const accounts = accountsBridge({ active: null });
    installOgb({ api, accounts });
    mount();
    await vi.waitFor(() => expect(trigger().textContent).toContain("mengbot996@163.com"));
    // The API identity has no picture of its own, so the mascot stands in — an initial never did.
    const mascot = trigger().querySelector("[data-mengbot-mascot]");
    expect(mascot).not.toBeNull();
    // At the entry's 30px slot it is the simplified crop: the plate and the lamp bead, no blush under the eyes.
    expect(mascot?.getAttribute("data-mengbot-mascot")).toBe("simple");
    expect(mascot?.getAttribute("aria-hidden")).toBe("true");
    expect(mascot?.querySelector('path[fill="#2B1B56"]')).not.toBeNull();
    expect(mascot?.querySelector('circle[fill="#E0C8A2"]')).not.toBeNull();
    expect(mascot?.querySelector("[data-mengbot-mascot-group=\"cheek\"]")).toBeNull();

    // The collapsed rail draws the same mark at its own size.
    flushSync(() => mount({ iconOnly: true, rail: true }));
    await vi.waitFor(() => expect(trigger().getAttribute("aria-label")).toContain("mengbot996@163.com"));
    expect(trigger().querySelector("[data-mengbot-mascot]")).not.toBeNull();

    // Someone with a real Cloud photo keeps it: the mark only stands in for a missing picture.
    flushSync(() => root.unmount());
    root = createRoot(host);
    delete (window as unknown as { ogb?: unknown }).ogb;
    fx.config = { profile: { name: "Local Owner", email: "local-owner@example.test", avatarUrl: "/owner.png" } };
    mount();
    await vi.waitFor(() => expect(trigger().textContent).toContain("Local Owner"));
    expect(trigger().querySelector("[data-mengbot-mascot]")).toBeNull();
    expect(trigger().querySelector('img[src="/owner.png"]')).not.toBeNull();
  });

  it("is safe in a browser and keeps the old Cloud sign-in when the environment has no MengBot bridge", async () => {
    mount();
    await vi.waitFor(() => expect(trigger().textContent).toContain("You"));
    expect(status()).toBeNull();
    await openMenu();
    expect(row("mengbot-account")).toBeNull();
    expect(row("accounts-sign-out")).toBeNull();
    expect(row("account")).toBeNull();
    flushSync(() => root.unmount());
    root = createRoot(host);

    const accounts = accountsBridge({ active: null });
    const { cloudAccount } = installOgb({ accounts });
    mount();
    await vi.waitFor(() => expect(accounts.list).toHaveBeenCalled());
    await openMenu();
    expect(trigger().textContent).toContain("You");
    expect(status()).toBeNull();
    expect(row("mengbot-account")).toBeNull();
    expect(row("accounts-sign-out")).toBeNull();
    const login = row("account")!;
    expect(login.textContent).toBe("Sign in");
    flushSync(() => login.click());
    await vi.waitFor(() => expect(cloudAccount!.begin).toHaveBeenCalledExactlyOnceWith());
    expect(fx.toast).not.toHaveBeenCalled();
  });

  it("keeps the original Cloud fallback on another place's page even if a bridge object exists", async () => {
    const api = apiBridge(connected("api-owner@example.test"));
    const accounts = accountsBridge({ active: null });
    installOgb({ api, accounts, ownPage: false });
    mount();
    await vi.waitFor(() => expect(trigger().textContent).toContain("You"));
    expect(status()).toBeNull();
    expect(trigger().textContent).not.toContain("api-owner@example.test");
    await openMenu();
    expect(row("mengbot-account")).toBeNull();
    expect(row("accounts-sign-out")).toBeNull();
    expect(row("account")?.textContent).toBe("Cloud");
  });

  it("when reading the API bridge fails, keeps the original Cloud-only row instead of claiming signed-out or connected", async () => {
    const accounts = accountsBridge({ active: null });
    const state = vi.fn(async () => { throw new Error("not the local page"); });
    const onState = vi.fn(() => () => {});
    const cloudAccount = cloudBridge();
    (window as unknown as { ogb?: unknown }).ogb = {
      platform: "win32", app: { version: "0.1.35-beta.21", ownPage: true }, accounts: accounts.bridge, cloudAccount,
      mengbotAccount: { state, onState },
    };
    mount();
    await vi.waitFor(() => expect(accounts.list).toHaveBeenCalled());
    await vi.waitFor(() => expect(state).toHaveBeenCalled());
    expect(trigger().textContent).toContain("You");
    expect(status()).toBeNull();
    await openMenu();
    expect(row("mengbot-account")).toBeNull();
    expect(row("accounts-sign-out")).toBeNull();
    expect(row("account")?.textContent).toBe("Sign in");
    flushSync(() => row("account")!.click());
    await vi.waitFor(() => expect(cloudAccount.begin).toHaveBeenCalledOnce());
  });

  it("still reads state() when an older subscription throws synchronously", async () => {
    const accounts = accountsBridge({ active: null });
    const state = vi.fn(async () => connected("api-owner@example.test"));
    const onState = vi.fn(() => { throw new Error("no subscription"); });
    (window as unknown as { ogb?: unknown }).ogb = {
      platform: "win32", app: { version: "0.1.35-beta.21", ownPage: true }, accounts: accounts.bridge, cloudAccount: cloudBridge(),
      mengbotAccount: { state, onState, signOut: vi.fn(async () => ({ status: "signed-out" })) },
    };
    mount();
    await vi.waitFor(() => expect(trigger().textContent).toContain("api-owner@example.test"));
    expect(status()?.textContent).toBe("Connected · API enabled");
    expect(onState).toHaveBeenCalledOnce();
    expect(state).toHaveBeenCalled();
  });
});

describe("AccountsSheet on the native rail or main page", () => {
  function mountSheet(onClose = vi.fn()) {
    flushSync(() => root.render(createElement(AccountsSheet, { onClose })));
    return onClose;
  }
  const sheetButton = () => host.querySelector<HTMLButtonElement>("[data-accounts-sign-out]");

  it("API-only shows the connected account and an actionable Log out with confirm, cancel, failure and signed-out push", async () => {
    const api = apiBridge(connected());
    // First reject: keep the real API identity and report the failure in the sheet.
    api.signOut.mockRejectedValueOnce(new Error("main refused"));
    const accounts = accountsBridge({ active: null });
    const { cloudAccount } = installOgb({ api, accounts });
    const onClose = mountSheet();
    await vi.waitFor(() => expect(host.querySelector("[data-accounts-mengbot]")?.textContent).toContain("mengbot996@163.com"));
    expect(host.querySelector("[data-accounts-mengbot]")?.textContent).toContain("MengBot account");
    // The sheet's MengBot card wears the mascot, next to the same words.
    expect(host.querySelector("[data-accounts-mengbot] [data-mengbot-mascot]")).not.toBeNull();
    expect(host.querySelector("[data-accounts-mengbot]")?.textContent).toContain("API enabled");
    expect(host.querySelector("[data-accounts-active]")).toBeNull();
    expect(sheetButton()?.textContent).toBe("Sign out");

    flushSync(() => sheetButton()!.click());
    expect(dialog()?.textContent).toContain("Sign out of your MengBot account?");
    expect(api.signOut).not.toHaveBeenCalled();
    flushSync(() => dialogButton("Cancel")!.click());
    expect(dialog()).toBeNull();
    expect(api.signOut).not.toHaveBeenCalled();
    expect(host.querySelector("[data-accounts-mengbot]")).not.toBeNull();

    flushSync(() => sheetButton()!.click());
    flushSync(() => dialogButton("Sign out")!.click());
    await vi.waitFor(() => expect(api.signOut).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(host.querySelector("[data-accounts-signout-error]")?.textContent).toBe("Couldn't sign out of your MengBot account. Try again in a moment."));
    expect(onClose).not.toHaveBeenCalled();
    expect(fx.toast).not.toHaveBeenCalled();
    expect(host.querySelector("[data-accounts-mengbot]")?.textContent).toContain("mengbot996@163.com");
    expect(sheetButton()).not.toBeNull();

    // The next confirm is confirmed by main (the fake pushes signed-out like electron/mengbot-account.mjs).
    flushSync(() => sheetButton()!.click());
    flushSync(() => dialogButton("Sign out")!.click());
    await vi.waitFor(() => expect(api.signOut).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(host.querySelector("[data-accounts-mengbot]")).toBeNull());
    expect(host.querySelector("[data-accounts-signout-error]")).toBeNull();
    expect(sheetButton()).toBeNull();
    expect(accounts.bridge.signOut).not.toHaveBeenCalled();
    expect(cloudAccount!.begin).not.toHaveBeenCalled();
    expect(fx.toast).toHaveBeenCalledExactlyOnceWith("Signed out.");
    expect(host.textContent).not.toContain("mb_acct_");
  });

  it("Cloud and API both active: one Cloud-primary summary with API as secondary status; confirm signs out both", async () => {
    const api = apiBridge(connected("api-owner@example.test"));
    const accounts = accountsBridge({ active: { id: "cloud-a", email: "cloud-owner@example.test" } });
    installOgb({ api, accounts });
    const onClose = mountSheet();
    await vi.waitFor(() => expect(host.querySelector("[data-accounts-active]")?.textContent).toContain("cloud-owner@example.test"));
    await vi.waitFor(() => expect(host.querySelector("[data-accounts-mengbot-status]")?.textContent).toBe("Connected · API enabled"));
    // Only the Cloud identity is primary; the connected API grant is secondary status, never a second account card or email.
    expect(host.querySelector("[data-accounts-mengbot]")).toBeNull();
    expect(host.textContent).not.toContain("api-owner@example.test");
    expect(host.querySelector("[data-accounts-sign-out]")).not.toBeNull();

    flushSync(() => sheetButton()!.click());
    expect(dialog()?.textContent).toContain("Sign out of your MengBot account?");
    flushSync(() => dialogButton("Sign out")!.click());
    await vi.waitFor(() => expect(api.signOut).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(accounts.bridge.signOut).toHaveBeenCalledExactlyOnceWith("cloud-a"));
    await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(host.querySelector("[data-accounts-mengbot-status]")).toBeNull());
    expect(host.querySelector("[data-accounts-active]")).toBeNull();
    expect(host.querySelector("[data-accounts-sign-out]")).toBeNull();
    expect(fx.toast).toHaveBeenCalledExactlyOnceWith("Signed out.");
    expect(host.textContent).not.toContain("mb_acct_");
  });

  it("keeps the legacy Cloud-only sheet path when there is no MengBot bridge", async () => {
    const accounts = accountsBridge({ active: { id: "cloud-a", email: "cloud-owner@example.test" } });
    installOgb({ accounts });
    const onClose = mountSheet();
    await vi.waitFor(() => expect(host.querySelector("[data-accounts-active]")?.textContent).toContain("cloud-owner@example.test"));
    expect(host.querySelector("[data-accounts-mengbot-status]")).toBeNull();
    expect(sheetButton()).not.toBeNull();
    flushSync(() => sheetButton()!.click());
    expect(dialog()?.textContent).toContain("Sign out of cloud-owner@example.test?");
    flushSync(() => dialogButton("Sign out")!.click());
    await vi.waitFor(() => expect(accounts.bridge.signOut).toHaveBeenCalledExactlyOnceWith("cloud-a"));
    await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(fx.toast).toHaveBeenCalledExactlyOnceWith("Signed out.");
  });
});
