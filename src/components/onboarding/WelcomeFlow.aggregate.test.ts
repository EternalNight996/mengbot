// @vitest-environment happy-dom
// The first run on this computer's own desktop: MengBot aggregate comes first, and the AI account subscription route
// stays the clear second choice. Bridges are mocks only; nothing here touches the real account service.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { EMPTY_ONBOARDING } from "@/lib/onboarding";
import type { InstanceInfo } from "@/state/store";

const f = vi.hoisted(() => ({ state: {} as Record<string, unknown>, dispatch: vi.fn(), api: vi.fn(), onDone: vi.fn(),
  checks: [] as string[], refreshInstances: vi.fn(async () => {}), refreshModels: vi.fn(async () => {}), openExternal: vi.fn(async (_url: string) => {}) }));
vi.mock("@/state/store", () => ({ useStore: () => ({ state: f.state, dispatch: f.dispatch, refreshInstances: f.refreshInstances, refreshModels: f.refreshModels }), api: f.api }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn(), setEmailGateDone: vi.fn() }));
vi.mock("@/lib/app-links", async (original) => ({ ...(await original<typeof import("@/lib/app-links")>()), openExternalLink: f.openExternal }));
vi.mock("@/components/Avatar", async () => {
  const { createElement: h } = await import("react");
  return { BotAvatar: () => h("span", { "data-old-mascot": "bot" }), MengAvatar: () => h("span", { "data-old-mascot": "meng" }) };
});
vi.mock("@/components/mascot-clock", () => ({ usePrefersReducedMotion: () => true }));
vi.mock("@/components/EngineSetup", async (original) => {
  const { createElement: h } = await import("react");
  return { ...(await original<typeof import("@/components/EngineSetup")>()),
    EngineSetup: ({ instance }: { instance: InstanceInfo }) => h("div", { "data-engine-setup": instance.instanceId }) };
});
vi.mock("@/lib/default-bot", async (original) => ({ ...(await original<typeof import("@/lib/default-bot")>()), useViewerEmail: () => null }));
vi.mock("@/lib/mengbot-landing", () => ({ FLIGHT_MS: 700, landInSidebar: (input: { botId: string; commit: () => void }) => input.commit() }));
const { WelcomeFlow } = await import("./WelcomeFlow");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const claude = (ready: boolean, aiTest?: InstanceInfo["aiTest"]): InstanceInfo => ({
  instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", install: { docsUrl: "https://example.test" },
  snapshot: { state: ready ? "available" : "unavailable", authenticated: ready }, models: { default: "m", options: [] }, ...(aiTest ? { aiTest } : {}),
});
const meng = { id: "meng", threadId: "t", name: "MengBot", title: "", description: "", notifications: true, color: "chrome", unread: false,
  modelSelection: { instanceId: "claude", model: "m" }, messages: [], defaultBot: {}, chiefOfStaff: true, welcomed: true };

type Bridge = NonNullable<NonNullable<Window["ogb"]>["mengbotAccount"]>;
type AccountState = Awaited<ReturnType<Bridge["state"]>>;
const signedOut: AccountState = { status: "signed-out" };
const waiting = (overrides: Partial<AccountState> = {}): AccountState => ({
  status: "waiting", userCode: "ABCD-1234", verificationUri: "https://apikey.mengbot.com.cn/device",
  verificationUriComplete: "https://apikey.mengbot.com.cn/device?code=ABCD-1234",
  expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(), ...overrides,
});
const connected = (overrides: Partial<AccountState> = {}): AccountState => ({
  status: "connected", email: "owner@example.test", plan: null, dreamcoin: 1200, cny: 12,
  models: ["mengbot-deepseek-flash", "mengbot-deepseek-pro"], defaultModel: "mengbot-deepseek-flash", requests: 49, ...overrides,
});
const CHOOSE_AI = "Use an AI account subscription (recommended, free)";

/** A fake window.ogb.mengbotAccount: state() is the latest published snapshot, onState stores one listener, and the
 * tests decide when connect resolves. No network, no real bridge. */
function installBridge(initial: AccountState, options: { copyText?: (text: string) => Promise<boolean> } = {}) {
  let current = initial;
  let listener: ((state: AccountState) => void) | null = null;
  const unsubscribe = vi.fn(() => { listener = null; });
  const bridge = {
    state: vi.fn(async () => current),
    onState: vi.fn((callback: (state: AccountState) => void) => { listener = callback; return unsubscribe; }),
    connect: vi.fn(async () => current),
    cancel: vi.fn(async () => { current = signedOut; return current; }),
    signOut: vi.fn(async () => { current = signedOut; return current; }),
    refresh: vi.fn(async () => current),
  };
  (window as unknown as { ogb?: unknown }).ogb = { remoteClient: { active: false }, mengbotAccount: bridge, ...(options.copyText ? { copyText: options.copyText } : {}) };
  const emit = (next: AccountState) => { current = next; listener?.(next); };
  return { bridge, emit, unsubscribe, listener: () => listener };
}
type Fake = ReturnType<typeof installBridge>;
/** connect() that publishes the waiting code and stays pending until the test completes the approval. */
function pendingConnect(fake: Fake, first: AccountState = waiting()) {
  let settle: { resolve: (state: AccountState) => void; reject: (reason: Error) => void } | null = null;
  fake.bridge.connect.mockImplementationOnce(() => {
    fake.emit(first);
    return new Promise<AccountState>((resolve, reject) => { settle = { resolve, reject }; });
  });
  return { done: () => settle };
}

let host: HTMLDivElement, root: Root, unmounted: boolean;
const text = () => host.textContent ?? "";
const button = (label: string) => [...host.querySelectorAll("button")].find((node) => node.textContent === label);
const press = async (label: string) => { await act(async () => { button(label)?.click(); await Promise.resolve(); }); };
const pressNode = async (node: HTMLButtonElement | null) => { await act(async () => { node?.click(); await Promise.resolve(); }); };
const flush = async () => { await act(async () => { for (let index = 0; index < 6; index += 1) await Promise.resolve(); }); };
const show = async (extra: Record<string, unknown> = {}) => {
  await act(async () => { root.render(createElement(WelcomeFlow, { onDone: f.onDone, ...extra })); });
  await flush();
};
const memoryStorage = () => {
  const values = new Map<string, string>();
  return { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => void values.set(k, String(v)), removeItem: (k: string) => void values.delete(k), clear: () => values.clear() };
};
const accountText = () => host.querySelector("[data-aggregate]")?.textContent ?? "";

beforeEach(() => {
  vi.useFakeTimers();
  HTMLElement.prototype.animate = vi.fn(() => ({ onfinish: null, oncancel: null, cancel() {} }) as unknown as Animation);
  setLocale("en");
  vi.stubGlobal("localStorage", memoryStorage());
  vi.stubGlobal("sessionStorage", memoryStorage());
  f.dispatch.mockReset();
  f.onDone.mockReset();
  f.api.mockReset();
  f.refreshInstances.mockReset();
  f.refreshModels.mockReset();
  f.openExternal.mockReset();
  f.openExternal.mockImplementation(async () => {});
  f.checks = [];
  f.api.mockImplementation(async (path: string, init?: { body?: string }) => {
    if (path.endsWith("/check")) { f.checks.push(path); return { ok: true }; }
    return path === "/api/instances" ? { instances: f.state.instances } : JSON.parse(init?.body ?? "{}");
  });
  f.state = { instances: [claude(true, "passed")], config: { onboarding: EMPTY_ONBOARDING, profile: { name: "" } }, bots: [meng], cloudAdd: null };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  unmounted = false;
});
afterEach(async () => {
  if (!unmounted) await act(async () => root.unmount());
  host.remove();
  delete (window as unknown as { ogb?: unknown }).ogb;
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("MengBot aggregate first on this computer", () => {
  it("shows the aggregate priority, signs in only on click, and carries the waiting code, copy, approval page and cancel", async () => {
    const copyText = vi.fn(async () => true);
    const fake = installBridge(signedOut, { copyText });
    const pending = pendingConnect(fake);
    await show();
    const area = host.querySelector("[data-aggregate]")!;
    expect(area.getAttribute("data-aggregate-status")).toBe("signed-out");
    expect(accountText()).toContain("Use MengBot aggregate first");
    expect(accountText()).toContain("Sign in with your MengBot account to get MengBot aggregate. No key to copy or paste.");
    const login = host.querySelector<HTMLButtonElement>("[data-aggregate-sign-in]")!;
    expect(login.textContent).toBe("Sign in with MengBot account");
    expect(login.disabled).toBe(false);
    expect(button("Next")).toBeUndefined();
    expect(fake.bridge.connect, "never starts a sign-in by itself").not.toHaveBeenCalled();
    expect(host.querySelector("[data-aggregate-ai]")?.textContent).toBe(CHOOSE_AI);

    // A double click in one tick still starts one device flow only.
    await act(async () => { login.click(); login.click(); await Promise.resolve(); });
    expect(fake.bridge.connect).toHaveBeenCalledTimes(1);
    expect(host.querySelector("[data-aggregate-status]")?.getAttribute("data-aggregate-status")).toBe("waiting");
    expect(host.querySelector("[data-mengbot-code]")?.textContent).toBe("ABCD-1234");
    expect(host.querySelector("[data-aggregate-waiting]")?.textContent).toBe("Waiting for approval");
    expect(accountText()).toContain("Enter this code on the page that opened, or open it again.");
    expect(accountText()).toContain("Code expires in 5 min");
    expect(accountText()).not.toMatch(/token|device_code|mb_acct_/i);

    const copy = host.querySelector<HTMLButtonElement>("[data-aggregate-copy]")!;
    expect(copy).not.toBeNull();
    await pressNode(copy);
    await flush();
    // Happy DOM may satisfy the web clipboard itself; either way the code reaches a clipboard and the label confirms it.
    expect(copy.textContent).toBe("Copied");
    if (copyText.mock.calls.length > 0) expect(copyText).toHaveBeenCalledWith("ABCD-1234");

    const open = host.querySelector<HTMLButtonElement>("[data-aggregate-open]")!;
    await pressNode(open);
    expect(f.openExternal).toHaveBeenCalledExactlyOnceWith("https://apikey.mengbot.com.cn/device?code=ABCD-1234");

    const cancel = host.querySelector<HTMLButtonElement>("[data-aggregate-cancel]")!;
    expect(cancel.disabled, "cancel stays usable while connect() is still waiting for approval").toBe(false);
    fake.bridge.cancel.mockImplementationOnce(async () => { fake.emit(signedOut); pending.done()?.resolve(signedOut); return signedOut; });
    await pressNode(cancel);
    await flush();
    expect(fake.bridge.cancel).toHaveBeenCalledTimes(1);
    expect(host.querySelector("[data-aggregate-status]")?.getAttribute("data-aggregate-status")).toBe("signed-out");
    expect(host.querySelector("[data-mengbot-code]")).toBeNull();
    expect(host.querySelector<HTMLButtonElement>("[data-aggregate-sign-in]")?.disabled).toBe(false);
  });

  it("turns into connected with the account, dreamcoin and model count, then Next works even with no AI connected", async () => {
    f.state = { ...f.state, instances: [claude(false)] };
    const fake = installBridge(signedOut);
    const pending = pendingConnect(fake);
    await show();
    await pressNode(host.querySelector("[data-aggregate-sign-in]"));
    expect(host.querySelector("[data-aggregate-status]")?.getAttribute("data-aggregate-status")).toBe("waiting");
    const next = connected();
    await act(async () => { fake.emit(next); pending.done()?.resolve(next); await Promise.resolve(); });
    await flush();
    expect(host.querySelector("[data-aggregate-status]")?.getAttribute("data-aggregate-status")).toBe("connected");
    expect(accountText()).toContain("MengBot aggregate is connected");
    expect(host.querySelector("[data-mengbot-email]")?.textContent).toBe("owner@example.test");
    expect(host.querySelector("[data-mengbot-balance]")?.textContent).toBe("1200 dreamcoin");
    expect(host.querySelector("[data-mengbot-models]")?.textContent).toBe("2 models");
    expect(host.querySelector("[data-aggregate-ai]")).toBeNull();
    expect(button("Next")?.disabled).toBe(false);
    expect(f.checks, "no AI test is needed once aggregate is connected").toEqual([]);
    await press("Next");
    expect(f.onDone).toHaveBeenCalledExactlyOnceWith(null);
  });

  it("shows an already connected account without starting a sign-in and keeps optional details optional", async () => {
    f.state = { ...f.state, instances: [claude(false)] };
    const fake = installBridge(connected({ email: null, dreamcoin: null, models: [] }));
    await show();
    expect(host.querySelector("[data-aggregate-status]")?.getAttribute("data-aggregate-status")).toBe("connected");
    expect(accountText()).toContain("MengBot aggregate is connected");
    expect(host.querySelector("[data-mengbot-email]")).toBeNull();
    expect(host.querySelector("[data-mengbot-balance]")).toBeNull();
    expect(host.querySelector("[data-mengbot-models]")).toBeNull();
    expect(fake.bridge.connect).not.toHaveBeenCalled();
    expect(button("Next")?.disabled).toBe(false);
  });

  it("treats a saved connection as ready when the bridge cannot be read", async () => {
    f.state = { ...f.state, instances: [claude(false)], config: { ...(f.state.config as object), mengbotAccount: { connected: true, email: "saved@example.test" } } };
    const fake = installBridge(signedOut);
    fake.bridge.state.mockRejectedValue(new Error("bridge unavailable"));
    await show();
    expect(host.querySelector("[data-aggregate-status]")?.getAttribute("data-aggregate-status")).toBe("connected");
    expect(host.querySelector("[data-mengbot-email]")?.textContent).toBe("saved@example.test");
    expect(button("Next")?.disabled).toBe(false);
    expect(fake.bridge.connect).not.toHaveBeenCalled();
  });
});

describe("the AI account subscription route", () => {
  it("is chosen explicitly: the existing free AI pill shows first, then the passed check leads to Next", async () => {
    f.state = { ...f.state, instances: [claude(false)] };
    const fake = installBridge(signedOut);
    await show();
    expect(f.checks, "the AI check waits until its route is chosen").toEqual([]);
    expect(button("Connecting Claude")).toBeUndefined();
    expect(host.querySelector("[data-sign-in]")).toBeNull();
    await press(CHOOSE_AI);
    expect(host.querySelector("[data-aggregate]")).toBeNull();
    expect(button("Connect Claude")).toBeDefined();
    expect(button("Other ways to connect")).toBeDefined();
    expect(button("Set up later")).toBeDefined();
    expect(fake.bridge.connect).not.toHaveBeenCalled();

    f.state = { ...f.state, instances: [claude(true)] };
    await show();
    expect(f.checks).toEqual(["/api/instances/claude/check"]);
    expect(text()).toContain("Connected to Claude");
    expect(button("Next")?.disabled).toBe(false);
    await press("Next");
    expect(f.onDone).toHaveBeenCalledExactlyOnceWith(null);
  });

  it("keeps the existing failure explanation and pill when the chosen AI failed its check", async () => {
    f.state = { ...f.state, instances: [claude(true, "failed")] };
    installBridge(signedOut);
    await show();
    expect(host.querySelector("[role=alert]")).toBeNull();
    await press(CHOOSE_AI);
    expect(host.querySelector("[data-aggregate]")).toBeNull();
    expect(host.querySelector("[role=alert]")?.textContent).toContain("Claude");
    expect(host.querySelector("[data-sign-in]")).not.toBeNull();
    expect(button("Set up later")).toBeDefined();
    expect(button("Next")).toBeUndefined();
  });

  it("lets an already-passed AI go straight to Next after choosing it, never before", async () => {
    f.state = { ...f.state, instances: [claude(true, "passed")] };
    installBridge(signedOut);
    await show();
    expect(accountText()).toContain("Use MengBot aggregate first");
    expect(host.querySelector("[data-aggregate-status]")?.getAttribute("data-aggregate-status")).toBe("signed-out");
    expect(button("Next")).toBeUndefined();
    expect(host.querySelector("[data-sign-in]")).toBeNull();
    expect(f.checks).toEqual([]);
    await press(CHOOSE_AI);
    expect(host.querySelector("[data-aggregate]")).toBeNull();
    expect(f.checks).toEqual([]);
    expect(button("Next")?.disabled).toBe(false);
  });

  it("can still move on with Set up later while aggregate is not connected", async () => {
    installBridge(signedOut);
    await show();
    await press("Set up later");
    expect(f.onDone).toHaveBeenCalledExactlyOnceWith(null);
  });
});

describe("without a usable account bridge", () => {
  it("keeps the existing free AI welcome in a browser, even when config mentions a connected account", async () => {
    f.state = { ...f.state, config: { ...(f.state.config as object), mengbotAccount: { connected: true } } };
    await show();
    expect(host.querySelector("[data-aggregate]")).toBeNull();
    expect(text()).not.toContain("Use MengBot aggregate first");
    expect(host.querySelector("[data-aggregate-sign-in]")).toBeNull();
    expect(button("Next")?.disabled).toBe(false);
  });

  it("keeps the existing AI pill with a desktop bridge that has no account bridge", async () => {
    f.state = { ...f.state, instances: [claude(false)] };
    (window as unknown as { ogb?: unknown }).ogb = { remoteClient: { active: false } };
    await show();
    expect(host.querySelector("[data-aggregate]")).toBeNull();
    expect(button("Connect Claude")).toBeDefined();
    expect(button("Set up later")).toBeDefined();
  });

  it("keeps a hosted place on the AI welcome even if a bridge object is present", async () => {
    installBridge(signedOut);
    await show({ hosted: true });
    expect(host.querySelector("[data-aggregate]")).toBeNull();
    expect(text()).toContain("This is your team's shared MengBot");
    expect(button("Next")?.disabled).toBe(false);
  });
});

describe("failures, re-authorization and leaving the screen", () => {
  it("explains a service error in Chinese, offers Try again, and recovers when the retry connects", async () => {
    setLocale("zh");
    const fake = installBridge(signedOut);
    const serviceError: AccountState = { status: "error", code: "server_error", message: "账号服务暂时不可用，请稍后再试。" };
    fake.bridge.connect.mockImplementationOnce(async () => { fake.emit(serviceError); return serviceError; });
    await show();
    expect(accountText()).toContain("优先使用 MengBot 聚合");
    expect(accountText()).toContain("用 MengBot 账号登录即可获取 MengBot 聚合，无需复制密钥。");
    expect(host.querySelector("[data-aggregate-sign-in]")?.textContent).toBe("使用 MengBot 账号登录");
    expect(host.querySelector("[data-aggregate-ai]")?.textContent).toBe("使用 AI 账号订阅线路（推荐，免费）");
    await pressNode(host.querySelector("[data-aggregate-sign-in]"));
    await flush();
    expect(host.querySelector("[data-aggregate-status]")?.getAttribute("data-aggregate-status")).toBe("error");
    expect(host.querySelector("[data-aggregate-error]")?.textContent).toBe("账号服务暂时不可用，请稍后再试。");
    const retry = host.querySelector<HTMLButtonElement>("[data-aggregate-retry]")!;
    expect(retry.textContent).toBe("重试");
    fake.bridge.connect.mockImplementationOnce(async () => { const next = connected(); fake.emit(next); return next; });
    await pressNode(retry);
    await flush();
    expect(fake.bridge.connect).toHaveBeenCalledTimes(2);
    expect(host.querySelector("[data-aggregate-status]")?.getAttribute("data-aggregate-status")).toBe("connected");
    expect(button("下一步")?.disabled).toBe(false);
  });

  it("shows a readable reason when the bridge call itself rejects and lets the person try once more", async () => {
    const fake = installBridge(signedOut);
    fake.bridge.connect.mockRejectedValueOnce(new Error("The account service did not answer. Try again."));
    fake.bridge.connect.mockImplementationOnce(async () => { const next = connected(); fake.emit(next); return next; });
    await show();
    await pressNode(host.querySelector("[data-aggregate-sign-in]"));
    await flush();
    expect(host.querySelector("[data-aggregate-status]")?.getAttribute("data-aggregate-status")).toBe("signed-out");
    expect(host.querySelector("[data-aggregate-error]")?.textContent).toBe("The account service did not answer. Try again.");
    const again = host.querySelector<HTMLButtonElement>("[data-aggregate-sign-in]")!;
    expect(again.disabled).toBe(false);
    await pressNode(again);
    await flush();
    expect(fake.bridge.connect).toHaveBeenCalledTimes(2);
    expect(host.querySelector("[data-aggregate-status]")?.getAttribute("data-aggregate-status")).toBe("connected");
  });

  it("asks to sign in again when the account needs re-authorization, and sends the click to connect()", async () => {
    setLocale("zh");
    const fake = installBridge({ status: "reauth-required", reason: "device_revoked", email: "owner@example.test" });
    fake.bridge.connect.mockImplementationOnce(async () => { const next = connected(); fake.emit(next); return next; });
    await show();
    expect(host.querySelector("[data-aggregate-status]")?.getAttribute("data-aggregate-status")).toBe("reauth-required");
    expect(host.querySelector("[data-aggregate-reauth]")?.textContent).toBe("这台设备已被吊销，重新批准后继续使用。");
    expect(host.querySelector("[data-mengbot-email]")?.textContent).toBe("owner@example.test");
    const again = host.querySelector<HTMLButtonElement>("[data-aggregate-sign-in]")!;
    expect(again.textContent).toBe("重新登录");
    await pressNode(again);
    await flush();
    expect(fake.bridge.connect).toHaveBeenCalledTimes(1);
    expect(host.querySelector("[data-aggregate-status]")?.getAttribute("data-aggregate-status")).toBe("connected");
  });

  it("only opens an approval address the bridge supplied that is https (or local http); unsafe ones are never shown", async () => {
    const unsafe = installBridge(waiting({ verificationUriComplete: "javascript:alert(1)", verificationUri: "javascript:alert(2)" }));
    await show();
    expect(unsafe.bridge.connect).not.toHaveBeenCalled();
    expect(host.querySelector("[data-mengbot-code]")?.textContent).toBe("ABCD-1234");
    expect(host.querySelector("[data-aggregate-open]")).toBeNull();
    expect(f.openExternal).not.toHaveBeenCalled();
  });

  it("falls back to the safe approval address when only the complete one is unsafe", async () => {
    const fake = installBridge(waiting({ verificationUriComplete: "data:text/html,<script>alert(1)</script>" }));
    await show();
    const open = host.querySelector<HTMLButtonElement>("[data-aggregate-open]")!;
    expect(open).not.toBeNull();
    await pressNode(open);
    expect(f.openExternal).toHaveBeenCalledExactlyOnceWith("https://apikey.mengbot.com.cn/device");
    expect(fake.bridge.connect).not.toHaveBeenCalled();
  });

  it("cancels an unfinished approval when the person leaves for the AI route, with no late state update", async () => {
    f.state = { ...f.state, instances: [claude(true)] };
    const fake = installBridge(signedOut);
    const pending = pendingConnect(fake);
    await show();
    await pressNode(host.querySelector("[data-aggregate-sign-in]"));
    expect(host.querySelector("[data-aggregate-status]")?.getAttribute("data-aggregate-status")).toBe("waiting");
    await press(CHOOSE_AI);
    expect(fake.bridge.cancel).toHaveBeenCalledTimes(1);
    await act(async () => { pending.done()?.resolve(signedOut); await Promise.resolve(); });
    await flush();
    expect(host.querySelector("[data-aggregate]")).toBeNull();
    expect(f.checks, "the AI route still runs its own check").toEqual(["/api/instances/claude/check"]);
  });

  it("unsubscribes, clears its timer and never updates state after unmount", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const fake = installBridge(signedOut);
    const pending = pendingConnect(fake);
    await show();
    await pressNode(host.querySelector("[data-aggregate-sign-in]"));
    expect(host.querySelector("[data-aggregate-status]")?.getAttribute("data-aggregate-status")).toBe("waiting");
    await act(async () => { root.unmount(); });
    unmounted = true;
    expect(fake.unsubscribe).toHaveBeenCalledTimes(1);
    expect(fake.listener()).toBeNull();
    await act(async () => { fake.emit(connected()); pending.done()?.resolve(connected()); await Promise.resolve(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(consoleError).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not throw or warn when a pending sign-in rejects after unmount", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const fake = installBridge(signedOut);
    const pending = pendingConnect(fake);
    await show();
    await pressNode(host.querySelector("[data-aggregate-sign-in]"));
    await act(async () => { root.unmount(); });
    unmounted = true;
    await act(async () => { pending.done()?.reject(new Error("late failure")); await Promise.resolve(); });
    await flush();
    expect(consoleError).not.toHaveBeenCalled();
    expect(fake.unsubscribe).toHaveBeenCalledTimes(1);
  });
});
