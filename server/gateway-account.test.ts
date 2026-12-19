import { describe, expect, it } from "vitest";
import type { AppConfig } from "./config.ts";
import {
  createGatewayAccount,
  gatewayHostAllowlist,
  isOurGateway,
  usageFromEntitlements,
} from "./gateway-account.ts";

const ENTITLEMENTS = {
  plan: "pro",
  active_until: "2026-12-22T00:00:00Z",
  caps: { chat: true, decision: true, image: true, video: false, tts: true, asr: false, realtime: false },
  period: { used_cny: 12.4, limit_cny: 50, reset_at: "2026-12-22T00:00:00Z" },
  unavailable: ["video", "realtime"],
  balance: { dreamcoin: 1860, cny: 18.6 },
};

const configWith = (openaiCompat: AppConfig["openaiCompat"]): AppConfig => ({ openaiCompat });

function stub(answers: Array<() => Response>) {
  const calls: string[] = [];
  const fetchImpl = (async (url: string) => {
    calls.push(String(url));
    const next = answers.shift();
    if (!next) throw new Error("unexpected fetch " + url);
    return next();
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

const json = (body: unknown, status = 200) => () => new Response(JSON.stringify(body), { status });
const env = (extra: Record<string, string> = {}) => ({ MB_GATEWAY_HOSTS: "", ...extra }) as NodeJS.ProcessEnv;

describe("which gateway may be asked", () => {
  it("ships with our gateway and takes extra hosts from the environment", () => {
    expect(gatewayHostAllowlist(env())).toContain("apikey.mengbot.com.cn");
    expect(gatewayHostAllowlist(env({ MB_GATEWAY_HOSTS: "staging.example, mb.test" }))).toEqual([
      "apikey.mengbot.com.cn", "staging.example", "mb.test",
    ]);
  });

  it("refuses another provider, plain HTTP, and a loopback nobody declared", () => {
    expect(isOurGateway("https://apikey.mengbot.com.cn/api/v1", env())).toBe(true);
    expect(isOurGateway("https://api.deepseek.com/v1", env())).toBe(false);
    expect(isOurGateway("http://apikey.mengbot.com.cn/v1", env())).toBe(false);
    expect(isOurGateway("http://127.0.0.1:3001/v1", env())).toBe(false);
    expect(isOurGateway("http://127.0.0.1:3001/v1", env({ MB_GATEWAY_HOSTS: "127.0.0.1" }))).toBe(true);
    expect(isOurGateway("", env())).toBe(false);
  });
});

describe("reading the gateway's answer", () => {
  it("keeps what the screen draws and degrades the rest to null", () => {
    expect(usageFromEntitlements(ENTITLEMENTS)).toMatchObject({
      plan: "pro",
      activeUntil: "2026-12-22T00:00:00Z",
      dreamcoin: 1860,
      cny: 18.6,
      unavailable: ["video", "realtime"],
      period: { usedCny: 12.4, limitCny: 50, resetAt: "2026-12-22T00:00:00Z" },
    });
    expect(usageFromEntitlements({}).caps).toEqual({
      chat: false, decision: false, image: false, video: false, tts: false, asr: false, realtime: false,
    });
    expect(usageFromEntitlements(null).dreamcoin).toBeNull();
  });
});

describe("the gateway account", () => {
  it("says nothing is configured when the engine has no key", async () => {
    const account = createGatewayAccount({ config: () => configWith({ url: "https://apikey.mengbot.com.cn/api/v1" }), env: env() });
    await expect(account.usage()).resolves.toMatchObject({ configured: false, failure: "not_configured" });
  });

  it("never asks another provider, and never sends the key anywhere else", async () => {
    const { fetchImpl, calls } = stub([]);
    const account = createGatewayAccount({
      config: () => configWith({ url: "https://api.deepseek.com/v1", key: "sk-other", model: "deepseek-flash" }),
      fetchImpl, env: env(),
    });
    await expect(account.usage()).resolves.toMatchObject({ configured: true, failure: "not_our_gateway" });
    expect(calls).toEqual([]);
  });

  it("reads entitlements with the key as a bearer, and never returns the key", async () => {
    const { fetchImpl, calls } = stub([json(ENTITLEMENTS)]);
    const account = createGatewayAccount({
      config: () => configWith({ url: "https://apikey.mengbot.com.cn/api/v1", key: "sk-gl-secret", model: "mengbot-deepseek-flash" }),
      fetchImpl, env: env(),
    });
    const view = await account.usage();
    expect(calls).toEqual(["https://apikey.mengbot.com.cn/api/v1/entitlements", "https://apikey.mengbot.com.cn/api/v1/usage?by=capability&period=month"]);
    expect(JSON.stringify(view)).not.toContain("sk-gl-secret");
    expect(view).toMatchObject({ configured: true, gateway: "apikey.mengbot.com.cn", model: "mengbot-deepseek-flash", plan: "pro", failure: null });
  });

  it("turns a refused key into its own answer, not a generic failure", async () => {
    const { fetchImpl } = stub([json({ error: "invalid_key" }, 401)]);
    const account = createGatewayAccount({
      config: () => configWith({ url: "https://apikey.mengbot.com.cn/api/v1", key: "sk-gl-bad" }), fetchImpl, env: env(),
    });
    await expect(account.usage()).resolves.toMatchObject({ failure: "unauthorized" });
  });

  it("asks /balance only when the plan answer left the balance out", async () => {
    const { fetchImpl, calls } = stub([json({ ...ENTITLEMENTS, balance: undefined }), json({ dreamcoin: 500, equivalent_cny: 5 })]);
    const account = createGatewayAccount({
      config: () => configWith({ url: "https://apikey.mengbot.com.cn/api/v1", key: "sk-gl" }), fetchImpl, env: env(),
    });
    const view = await account.usage();
    expect(calls).toEqual(["https://apikey.mengbot.com.cn/api/v1/entitlements", "https://apikey.mengbot.com.cn/api/v1/balance", "https://apikey.mengbot.com.cn/api/v1/usage?by=capability&period=month"]);
    expect(view).toMatchObject({ dreamcoin: 500, cny: 5 });
  });

  it("reports an unreachable gateway instead of throwing", async () => {
    const fetchImpl = (async () => { throw new Error("offline"); }) as unknown as typeof fetch;
    const account = createGatewayAccount({
      config: () => configWith({ url: "https://apikey.mengbot.com.cn/api/v1", key: "sk-gl" }), fetchImpl, env: env(),
    });
    await expect(account.usage()).resolves.toMatchObject({ failure: "unreachable" });
  });

  it("splits this month's requests by capability and drops money it cannot attribute", async () => {
    const { fetchImpl, calls } = stub([
      json(ENTITLEMENTS),
      json({ items: [{ capability: "chat", requests: 128, cost_cny: null }, { capability: "image", requests: 42, cost_cny: null }], total_cost_cny: 12.4 }),
    ]);
    const account = createGatewayAccount({
      config: () => configWith({ url: "https://apikey.mengbot.com.cn/api/v1", key: "sk-gl" }), fetchImpl, env: env(),
    });
    const view = await account.usage();
    expect(calls).toEqual([
      "https://apikey.mengbot.com.cn/api/v1/entitlements",
      "https://apikey.mengbot.com.cn/api/v1/usage?by=capability&period=month",
    ]);
    expect(view.usageByCapability).toEqual([{ capability: "chat", requests: 128 }, { capability: "image", requests: 42 }]);
    // 成本没有能力维度：一个金额都不许出现在这一行里。
    expect(JSON.stringify(view.usageByCapability)).not.toContain("cost");
  });

  it("a usage endpoint that fails does not take the balance down with it", async () => {
    const { fetchImpl } = stub([json(ENTITLEMENTS), json({ error: "nope" }, 500)]);
    const account = createGatewayAccount({
      config: () => configWith({ url: "https://apikey.mengbot.com.cn/api/v1", key: "sk-gl" }), fetchImpl, env: env(),
    });
    const view = await account.usage();
    expect(view.usageByCapability).toBeNull();
    expect(view.dreamcoin).toBe(1860);
    expect(view.failure).toBeNull();
  });

  it("prefers the signed-in account token over a manual gateway key and says which one it read", async () => {
    const { fetchImpl, calls } = stub([json(ENTITLEMENTS), json({ items: [] })]);
    const account = createGatewayAccount({
      config: () => ({
        openaiCompat: { url: "https://apikey.mengbot.com.cn/api/v1", key: "sk-gl-manual" },
        mengbotAccount: { connected: true, email: "owner@example.test", baseUrl: "https://apikey.mengbot.com.cn/api/v1", token: "mb_acct_account" },
      }),
      fetchImpl, env: env(),
    });
    const view = await account.usage();
    expect(view).toMatchObject({ configured: true, source: "account", failure: null, dreamcoin: 1860 });
    expect(calls).toEqual([
      "https://apikey.mengbot.com.cn/api/v1/entitlements",
      "https://apikey.mengbot.com.cn/api/v1/usage?by=capability&period=month",
    ]);
    expect(JSON.stringify(view)).not.toContain("mb_acct_account");
    expect(JSON.stringify(view)).not.toContain("sk-gl-manual");
  });

  it("a refused account token is unauthorized, and never falls back to the manual key", async () => {
    const { fetchImpl, calls } = stub([json({ error: "invalid_key" }, 401)]);
    const account = createGatewayAccount({
      config: () => ({
        openaiCompat: { url: "https://apikey.mengbot.com.cn/api/v1", key: "sk-gl-manual" },
        mengbotAccount: { connected: true, token: "mb_acct_revoked" },
      }),
      fetchImpl, env: env(),
    });
    await expect(account.usage()).resolves.toMatchObject({ configured: true, source: "account", failure: "unauthorized" });
    expect(calls).toEqual(["https://apikey.mengbot.com.cn/api/v1/entitlements"]);
  });

  it("an account marked connected without a token is not_configured, not the manual key", async () => {
    const { fetchImpl, calls } = stub([]);
    const account = createGatewayAccount({
      config: () => ({
        openaiCompat: { url: "https://apikey.mengbot.com.cn/api/v1", key: "sk-gl-manual" },
        mengbotAccount: { connected: true },
      }),
      fetchImpl, env: env(),
    });
    await expect(account.usage()).resolves.toMatchObject({ configured: false, source: "account", failure: "not_configured" });
    expect(calls).toEqual([]);
  });
});
