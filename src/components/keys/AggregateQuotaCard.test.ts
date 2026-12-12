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
});

const mount = () => flushSync(() => root.render(createElement(AggregateQuotaCard)));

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
    expect(host.innerHTML).toContain("https://pay.mengbot.com.cn/subscribe");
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
