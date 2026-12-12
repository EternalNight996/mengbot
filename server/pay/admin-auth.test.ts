import { describe, expect, it } from "vitest";
import { adminSecretProblem, cookieValue, MIN_ADMIN_SECRET_LENGTH, signSession, verifySession } from "./admin-auth.ts";

describe("admin session", () => {
  it("accepts a fresh signature and rejects a tampered one", () => {
    const secret = "s";
    const token = signSession(Date.now() + 60_000, secret);
    // verifySession resolves the session itself (AdminSession | null), not a boolean.
    expect(verifySession(token, secret)).toMatchObject({ role: "super_admin", sub: "", version: 0 });
    expect(verifySession(token + "x", secret)).toBeNull();
  });

  it("expires", () => {
    const token = signSession(Date.now() - 1000, "s");
    expect(verifySession(token, "s")).toBeNull();
  });

  it("reads a cookie by name", () => {
    expect(cookieValue("a=1; pay_admin=abc%20123; b=2", "pay_admin")).toBe("abc 123");
  });
});

describe("PAY_ADMIN_SECRET policy", () => {
  it("refuses an unset, blank or short key — there is no derived fallback", () => {
    expect(adminSecretProblem(undefined)).toContain("not set");
    expect(adminSecretProblem("")).toContain("not set");
    expect(adminSecretProblem("   ")).toContain("not set");
    expect(adminSecretProblem("|")).not.toBeNull();
    expect(adminSecretProblem("a".repeat(MIN_ADMIN_SECRET_LENGTH - 1))).toContain("shorter");
  });

  it("accepts a key of exactly the minimum length, ignoring surrounding whitespace", () => {
    expect(adminSecretProblem("a".repeat(MIN_ADMIN_SECRET_LENGTH))).toBeNull();
    expect(adminSecretProblem("  " + "a".repeat(MIN_ADMIN_SECRET_LENGTH) + "\n")).toBeNull();
  });
});
