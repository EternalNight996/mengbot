import { describe, expect, it } from "vitest";

import { apiOrderVisible, webOrderVisible } from "./order-access.ts";

describe("order visibility", () => {
  const buyer = { id: "usr_a", email: "Buyer@Example.com" };

  it("lets the web buyer read by user id or by their (case-insensitive) email", () => {
    expect(webOrderVisible({ userId: "usr_a" }, buyer)).toBe(true);
    expect(webOrderVisible({ email: "buyer@example.com" }, buyer)).toBe(true);
    expect(webOrderVisible({ userId: "usr_b", email: "other@example.com" }, buyer)).toBe(false);
    expect(webOrderVisible({ userId: "usr_a" }, null)).toBe(false);
    expect(webOrderVisible({ email: "  " + buyer.email + "  " }, buyer)).toBe(true);
  });

  it("lets an API token read only the orders it created; admin sees all", () => {
    expect(apiOrderVisible({ apiTokenId: "tok_a" }, "client", "tok_a")).toBe(true);
    expect(apiOrderVisible({ apiTokenId: "tok_a" }, "client", "tok_b")).toBe(false);
    expect(apiOrderVisible({ apiTokenId: "env" }, "client", undefined)).toBe(true);
    // A web order has no apiTokenId: the environment token must not read it by accident.
    expect(apiOrderVisible({}, "client", undefined)).toBe(false);
    expect(apiOrderVisible({ apiTokenId: "tok_a" }, "admin", undefined)).toBe(true);
  });
});
