// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { aggregateQuotaLine, remainingCny, usableCapabilities, type AggregateUsage } from "@/lib/aggregate-quota";

const fx = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/state/store", async (original) => ({
  ...await original<typeof import("@/state/store")>(),
  useStore: () => ({ state: {}, dispatch: vi.fn() }),
  api: (...args: unknown[]) => fx.api(...args),
}));

const { AggregateQuotaCard } = await import("./AggregateQuotaCard");

const base: AggregateUsage = {
  configured: true,
  gateway: "apikey.mengbot.com.cn",
  model: "mengbot-deepseek-flash",
  plan: null,
  activeUntil: null,
  caps: { chat: true, decision: true, image: false, video: false, tts: false, asr: false, realtime: false },
  unavailable: ["video", "realtime"],
  dreamcoin: 1860,
  cny: 18.6,
  period: { usedCny: 3.6, limitCny: 30, resetAt: "2026-12-20T00:00:00Z" },
  failure: null,
};

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  setLocale("en");
  fx.api.mockReset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  delete (window as unknown as { ogb?: unknown }).ogb;
});

const mount = () => flushSync(() => root.render(createElement(AggregateQuotaCard)));
const flush = async () => { await Promise.resolve(); await Promise.resolve(); await new Promise((resolve) => setTimeout(resolve, 0)); flushSync(() => {}); };

type Snapshot = { status: string; [key: string]: unknown };
function installBridge(initial: Snapshot) {
  let current = initial;
  const listeners = new Set<(state: Snapshot) => void>();
  const emit = (next: Snapshot) => { current = next; for (const listener of [...listeners]) listener(next); };
  const bridge = {
    state: vi.fn(async () => current),
    onState: vi.fn((listener: (state: Snapshot) => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; }),
    refresh: vi.fn(async () => current),
  };
  (window as unknown as { ogb?: unknown }).ogb = { mengbotAccount: bridge };
  return { bridge, emit };
}

const signedOutUsage: AggregateUsage = {
  ...base, configured: false, source: null, gateway: null, model: null, plan: null,
  caps: {}, unavailable: [], dreamcoin: null, cny: null, period: null, failure: "not_configured",
};

describe("aggregate quota formatting", () => {
  it("names what the account may use, in a fixed order", () => {
    expect(usableCapabilities(base)).toEqual(["chat", "decision"]);
  });

  it("leaves money on the table only when the gateway gives a limit", () => {
    expect(remainingCny({ usedCny: 3.6, limitCny: 30 })).toBe(26.4);
    expect(remainingCny({ usedCny: 40, limitCny: 30 })).toBe(0);
    expect(remainingCny({ usedCny: 1, limitCny: null })).toBeNull();
  });

  it("draws one line from the balance and the period, without inventing a budget", () => {
    expect(aggregateQuotaLine(base)).toBe("1860 · ¥3.60 · ¥26.40");
    expect(aggregateQuotaLine({ ...base, dreamcoin: null, period: { usedCny: 1, limitCny: null, resetAt: null } })).toBe("¥1.00");
  });
});

describe("the aggregate balance card", () => {
  it("reads the server route rather than any Cloud bridge", async () => {
    fx.api.mockResolvedValue(base);
    mount();
    await vi.waitFor(() => expect(fx.api).toHaveBeenCalledWith("/api/aggregate/usage"));
    await vi.waitFor(() => expect(host.querySelector("[data-aggregate-balance]")!.textContent).toContain("1860"));
  });

  it("never renders a key, and offers top-up beside refresh", async () => {
    fx.api.mockResolvedValue(base);
    mount();
    await vi.waitFor(() => expect(host.querySelector("[data-aggregate-balance]")).not.toBeNull());
    expect(host.textContent).not.toContain("sk-");
    expect(host.innerHTML).toContain("https://apikey-admin.mengbot.com.cn/account");
    expect(host.innerHTML).not.toContain("pay.mengbot.com.cn");
    expect(host.innerHTML).not.toContain("/subscribe");
  });

  it("says to pick the aggregate when nothing is configured", async () => {

    fx.api.mockResolvedValue({ ...base, configured: false, gateway: null, model: null, dreamcoin: null, cny: null, period: null, caps: {}, unavailable: [], failure: "not_configured" });
    mount();
    await vi.waitFor(() => expect(host.textContent).toContain("Pick MengBot Aggregate"));
    // 没有余额就不画余额行，也不把 0 当成数字显示。
    expect(host.querySelector("[data-aggregate-balance]")).toBeNull();
  });

  it("says the engine is not our gateway instead of pretending the balance is zero", async () => {
    fx.api.mockResolvedValue({ ...base, gateway: "api.deepseek.com", model: "deepseek-flash", dreamcoin: null, cny: null, period: null, caps: {}, unavailable: [], failure: "not_our_gateway" });
    mount();
    await vi.waitFor(() => expect(host.textContent).toContain("another provider"));
    expect(host.querySelector("[data-aggregate-balance]")).toBeNull();
  });

  it("shows this month's requests per capability, and no money next to them", async () => {
    fx.api.mockResolvedValue({ ...base, usageByCapability: [{ capability: "chat", requests: 128 }] });
    mount();
    await vi.waitFor(() => expect(host.querySelector("[data-aggregate-by-capability]")).not.toBeNull());
    const line = host.querySelector("[data-aggregate-by-capability]")!.textContent ?? "";
    expect(line).toContain("128");
    expect(line).not.toContain("¥");
  });

});

describe("the aggregate balance card follows the MengBot API account", () => {
  const accountBase: AggregateUsage = { ...base, source: "account" };
  const text = () => host.textContent ?? "";
  const balance = () => host.querySelector("[data-aggregate-balance]")?.textContent ?? "";
  const refresh = () => [...host.querySelectorAll("button")].find((element) => element.textContent?.trim() === "Refresh")!;

  it("clears at once on sign-out, ignores the late old response, and reloads itself on reconnect", async () => {
    const pending: Array<(value: AggregateUsage) => void> = [];
    let hold = false;
    fx.api.mockImplementation(() => {
      if (!hold) return Promise.resolve(accountBase);
      return new Promise<AggregateUsage>((resolve) => { pending.push(resolve); });
    });
    const { emit } = installBridge({ status: "connected", email: "owner@example.test" });
    mount();
    await vi.waitFor(() => expect(balance()).toContain("1860"));
    expect(text()).toContain("MengBot account balance");

    // A refresh issued while connected is still in flight when the account signs out.
    hold = true;
    flushSync(() => refresh().click());
    await vi.waitFor(() => expect(pending).toHaveLength(1));

    flushSync(() => emit({ status: "signed-out", email: "owner@example.test" }));
    // Cleared immediately, before the new request answers; the old balance is already gone.
    await vi.waitFor(() => expect(host.querySelector("[data-aggregate-balance]")).toBeNull());
    expect(text()).not.toContain("1860");
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    expect(host.querySelector("[data-aggregate-balance]")).toBeNull();

    pending[1]!(signedOutUsage);
    await vi.waitFor(() => expect(text()).toContain("Pick MengBot Aggregate"));
    expect(host.querySelector("[data-aggregate-balance]")).toBeNull();

    // The old connected-session answer lands late: its generation is stale and must not paint 1860 back.
    pending[0]!(accountBase);
    await flush();
    await flush();
    expect(text()).not.toContain("1860");
    expect(host.querySelector("[data-aggregate-usage]")).toBeNull();
    expect(text()).toContain("Pick MengBot Aggregate");

    // Reconnecting reloads without anyone pressing Refresh.
    flushSync(() => emit({ status: "connected", email: "owner@example.test" }));
    await vi.waitFor(() => expect(pending).toHaveLength(3));
    pending[2]!({ ...accountBase, dreamcoin: 777, cny: 7.77 });
    await vi.waitFor(() => expect(balance()).toContain("777"));
    expect(balance()).not.toContain("1860");
    expect(text()).toContain("MengBot account balance");
  });

  it.each(["reauth-required", "signed-out"])("hides an already displayed balance immediately on %s", async (status) => {
    fx.api.mockResolvedValueOnce(accountBase);
    const never = new Promise<AggregateUsage>(() => {});
    fx.api.mockImplementationOnce(() => never);
    const { emit } = installBridge({ status: "connected", email: "owner@example.test" });
    mount();
    await vi.waitFor(() => expect(balance()).toContain("1860"));
    flushSync(() => emit({ status }));
    // No wait for the refetch: the render after the status push already hides the account's old numbers.
    expect(host.querySelector("[data-aggregate-balance]")).toBeNull();
    expect(text()).not.toContain("1860");
    expect(text()).not.toContain("MengBot account balance");
  });

  it("does not let a refused account response keep the old balance on screen", async () => {
    fx.api.mockResolvedValueOnce(accountBase);
    fx.api.mockResolvedValue({
      ...accountBase, caps: {}, unavailable: [], dreamcoin: null, cny: null, period: null, failure: "unauthorized",
    });
    installBridge({ status: "connected", email: "owner@example.test" });
    mount();
    await vi.waitFor(() => expect(balance()).toContain("1860"));
    flushSync(() => refresh().click());
    await vi.waitFor(() => expect(text()).toContain("That key was refused by the gateway."));
    expect(host.querySelector("[data-aggregate-balance]")).toBeNull();
    expect(text()).not.toContain("1860");
  });

  it("keeps a manually saved gateway key's balance when the MengBot account signs out", async () => {
    const manual: AggregateUsage = { ...base, source: "manual" };
    fx.api.mockResolvedValue(manual);
    const { emit } = installBridge({ status: "signed-out", email: "owner@example.test" });
    mount();
    await vi.waitFor(() => expect(balance()).toContain("1860"));
    // The signed-out snapshot triggers a reload, not a clear: the manual credential still backs these numbers.
    await flush();
    flushSync(() => emit({ status: "signed-out" }));
    await flush();
    expect(balance()).toContain("1860");
    expect(text()).toContain("Aggregate balance");
    expect(text()).not.toContain("MengBot account balance");
    expect(fx.api.mock.calls.length).toBeGreaterThanOrEqual(2);
  });
});
