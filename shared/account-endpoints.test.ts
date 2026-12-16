import { afterEach, describe, expect, it } from "vitest";
import { ACCOUNT_ENDPOINTS_GLOBAL, accountCenterUrl, accountConfigScript, accountEndpoints, accountEndpointsFromEnv, cleanAccountUrl, oidcIssuerUrl, rechargeUrl, subscriptionEnabled } from "./account-endpoints.mjs";

afterEach(() => { delete (globalThis as Record<string, unknown>)[ACCOUNT_ENDPOINTS_GLOBAL]; });

describe("unified account endpoints", () => {
  it("defaults to the new unified account centre, issuer and API", () => {
    expect(accountEndpointsFromEnv({})).toEqual({
      accountCenter: "https://apikey-admin.mengbot.com.cn/account",
      recharge: "https://apikey-admin.mengbot.com.cn/account",
      oidcIssuer: "https://apikey.mengbot.com.cn",
      accountApiBase: "https://apikey.mengbot.com.cn",
      subscriptionEnabled: false,
    });
    expect(accountCenterUrl({})).toBe("https://apikey-admin.mengbot.com.cn/account");
    expect(rechargeUrl({})).toBe("https://apikey-admin.mengbot.com.cn/account");
    expect(oidcIssuerUrl({})).toBe("https://apikey.mengbot.com.cn");
    expect(subscriptionEnabled({})).toBe(false);
  });

  it("lets the deployment repoint each link by environment, with recharge following the account centre", () => {
    const env = {
      MB_ACCOUNT_CENTER_URL: " https://account.example.test/account/ ",
      MB_OIDC_ISSUER: "https://id.example.test/",
      MB_ACCOUNT_API_BASE: "https://api.example.test/",
      MB_SUBSCRIBE_ENABLED: "false",
    };
    expect(accountEndpointsFromEnv(env)).toMatchObject({
      accountCenter: "https://account.example.test/account",
      recharge: "https://account.example.test/account",
      oidcIssuer: "https://id.example.test",
      accountApiBase: "https://api.example.test",
      subscriptionEnabled: false,
    });
    expect(rechargeUrl({ ...env, MB_RECHARGE_URL: "https://pay.example.test/topup" })).toBe("https://pay.example.test/topup");
    // OIDC_ISSUER is the name the apiserver deployment already uses; MB_OIDC_ISSUER wins when both exist.
    expect(oidcIssuerUrl({ OIDC_ISSUER: "https://legacy-issuer.example.test" })).toBe("https://legacy-issuer.example.test");
    expect(oidcIssuerUrl({ MB_OIDC_ISSUER: "https://new.example.test", OIDC_ISSUER: "https://legacy.example.test" })).toBe("https://new.example.test");
    expect(subscriptionEnabled({ MB_SUBSCRIBE_ENABLED: "true" })).toBe(true);
  });

  it("refuses unsafe or malformed overrides instead of sending people to them", () => {
    for (const bad of ["javascript:alert(1)", "http://account.example.test", "https://user:pass@account.example.test", "https://account.example.test/#frag", "not a url", ""]) {
      expect(cleanAccountUrl(bad), bad).toBeNull();
    }
    expect(cleanAccountUrl("http://127.0.0.1:8788/account")).toBe("http://127.0.0.1:8788/account");
    expect(accountCenterUrl({ MB_ACCOUNT_CENTER_URL: "http://account.example.test" })).toBe("https://apikey-admin.mengbot.com.cn/account");
    expect(oidcIssuerUrl({ MB_OIDC_ISSUER: "ftp://id.example.test" })).toBe("https://apikey.mengbot.com.cn");
  });

  it("reads the renderer configuration the server injects before the app bundle runs", () => {
    (globalThis as Record<string, unknown>)[ACCOUNT_ENDPOINTS_GLOBAL] = { accountCenter: "https://injected.example.test/account", recharge: "https://injected.example.test/topup", oidcIssuer: "https://id.injected.example.test", accountApiBase: "https://api.injected.example.test", subscriptionEnabled: false };
    expect(accountEndpoints()).toMatchObject({ accountCenter: "https://injected.example.test/account", recharge: "https://injected.example.test/topup", oidcIssuer: "https://id.injected.example.test", accountApiBase: "https://api.injected.example.test", subscriptionEnabled: false });
    expect(accountCenterUrl()).toBe("https://injected.example.test/account");
  });

  it("emits only public endpoints in the config script", () => {
    const script = accountConfigScript({ MB_ACCOUNT_CENTER_URL: "https://account.example.test/account", MB_OIDC_ISSUER: "https://id.example.test", SECRET_TOKEN: "must-not-appear" });
    expect(script).toContain(`window.${ACCOUNT_ENDPOINTS_GLOBAL} = Object.freeze(`);
    expect(script).toContain('"accountCenter":"https://account.example.test/account"');
    expect(script).toContain('"oidcIssuer":"https://id.example.test"');
    expect(script).not.toContain("must-not-appear");
    expect(script).not.toContain("SECRET_TOKEN");
  });
});
