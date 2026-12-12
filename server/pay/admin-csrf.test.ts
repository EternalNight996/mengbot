import { describe, expect, it } from "vitest";

import { adminCsrfAllowed, requestOriginOf } from "./admin-csrf.ts";

const host = { host: "admin.mengbot.com.cn", forwardedProto: "https" };

describe("admin CSRF origin check", () => {
  it("accepts the console's own origin", () => {
    expect(requestOriginOf(host)).toBe("https://admin.mengbot.com.cn");
    expect(adminCsrfAllowed({ ...host, origin: "https://admin.mengbot.com.cn" })).toBe(true);
    expect(adminCsrfAllowed({ ...host, origin: "HTTPS://ADMIN.MENGBOT.VIP" })).toBe(true);
  });

  it("rejects a sibling subdomain and a foreign origin", () => {
    expect(adminCsrfAllowed({ ...host, origin: "https://market.mengbot.com.cn" })).toBe(false);
    expect(adminCsrfAllowed({ ...host, origin: "https://evil.example" })).toBe(false);
    expect(adminCsrfAllowed({ ...host, origin: "null" })).toBe(false);
  });

  it("rejects browser requests that only leak a cross-site marker", () => {
    expect(adminCsrfAllowed({ ...host, secFetchSite: "cross-site" })).toBe(false);
    expect(adminCsrfAllowed({ ...host, referer: "https://market.mengbot.com.cn/x" })).toBe(false);
    expect(adminCsrfAllowed({ ...host, referer: "https://admin.mengbot.com.cn/orders" })).toBe(true);
    expect(adminCsrfAllowed({ ...host, secFetchSite: "same-origin" })).toBe(true);
  });

  it("allows non-browser callers that send no browser metadata", () => {
    expect(adminCsrfAllowed(host)).toBe(true);
    expect(adminCsrfAllowed({ host: "127.0.0.1:18788" })).toBe(true);
  });

  it("refuses when the host cannot be established", () => {
    expect(adminCsrfAllowed({ origin: "https://admin.mengbot.com.cn" })).toBe(false);
  });
});
