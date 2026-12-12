import { describe, expect, it } from "vitest";

import { isEmailAddress } from "./email.ts";

describe("isEmailAddress", () => {
  it("accepts ordinary addresses", () => {
    for (const value of ["a@b.co", "first.last+tag@sub.example.com", " user@example.cn "]) {
      expect(isEmailAddress(value), value).toBe(true);
    }
  });

  it("refuses the markup an XSS payload needs", () => {
    for (const value of ["<img src=x onerror=alert(1)>@a.co", 'a"b@x.co', "a'b@x.co", "a b@x.co", "a@b", "a@@b.co", "a@.co", "a@b..co", ""]) {
      expect(isEmailAddress(value), value).toBe(false);
    }
  });

  it("bounds the length", () => {
    expect(isEmailAddress("a".repeat(250) + "@b.co")).toBe(false);
  });
});
