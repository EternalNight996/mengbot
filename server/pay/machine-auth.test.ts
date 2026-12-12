import { describe, expect, it } from "vitest";

import { alertRequestAllowed, secretMatches } from "./machine-auth.ts";

const TOKEN = "f".repeat(48);
const local = { method: "POST", path: "/api/admin/alert", token: TOKEN, proxied: false };

describe("alert machine credential", () => {
  it("accepts exactly what the on-host ops script sends", () => {
    expect(alertRequestAllowed(local, TOKEN)).toBe(true);
  });

  it("rejects any request that came through Caddy or nginx", () => {
    expect(alertRequestAllowed({ ...local, proxied: true }, TOKEN)).toBe(false);
  });

  it("rejects a wrong token, an unconfigured token, a GET and another route", () => {
    expect(alertRequestAllowed({ ...local, token: "e".repeat(48) }, TOKEN)).toBe(false);
    expect(alertRequestAllowed(local, "")).toBe(false);
    expect(alertRequestAllowed({ ...local, method: "GET" }, TOKEN)).toBe(false);
    expect(alertRequestAllowed({ ...local, path: "/api/admin/orders" }, TOKEN)).toBe(false);
  });

  it("treats a missing or empty token as never matching", () => {
    expect(secretMatches(undefined, TOKEN)).toBe(false);
    expect(secretMatches("", TOKEN)).toBe(false);
    expect(secretMatches(TOKEN, "")).toBe(false);
    expect(secretMatches(TOKEN.slice(0, -1), TOKEN)).toBe(false);
    expect(secretMatches(TOKEN, TOKEN)).toBe(true);
  });
});
