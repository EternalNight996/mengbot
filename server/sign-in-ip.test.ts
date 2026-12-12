import { describe, expect, it } from "vitest";

import { signInIpAllowed } from "./sign-in-ip.ts";

describe("the sign-in address list", () => {
  it("is off when empty and never locks out loopback", () => {
    expect(signInIpAllowed("203.0.113.9", [])).toBe(true);
    expect(signInIpAllowed("127.0.0.1", ["203.0.113.9"])).toBe(true);
    expect(signInIpAllowed("::1", ["203.0.113.9"])).toBe(true);
    expect(signInIpAllowed("::ffff:127.0.0.1", ["203.0.113.9"])).toBe(true);
  });

  it("matches exact addresses and CIDR blocks, v4 and v6", () => {
    const rules = ["203.0.113.9", "10.0.0.0/8", "2001:db8::/32"];
    expect(signInIpAllowed("203.0.113.9", rules)).toBe(true);
    expect(signInIpAllowed("10.1.2.3", rules)).toBe(true);
    expect(signInIpAllowed("2001:db8::1", rules)).toBe(true);
    expect(signInIpAllowed("203.0.113.10", rules)).toBe(false);
    expect(signInIpAllowed("11.0.0.1", rules)).toBe(false);
    expect(signInIpAllowed("2001:db9::1", rules)).toBe(false);
    expect(signInIpAllowed("::ffff:203.0.113.9", rules)).toBe(true);
  });

  it("refuses junk, bad prefixes and mismatched families instead of widening the list", () => {
    expect(signInIpAllowed("not-an-ip", ["10.0.0.0/8"])).toBe(false);
    expect(signInIpAllowed("10.0.0.1", ["10.0.0.0/99"])).toBe(false);
    expect(signInIpAllowed("10.0.0.1", ["2001:db8::/32"])).toBe(false);
    expect(signInIpAllowed("10.0.0.1", ["  "])).toBe(true);
  });
});
