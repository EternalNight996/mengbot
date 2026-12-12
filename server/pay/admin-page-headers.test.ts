import { describe, expect, it } from "vitest";

import { ADMIN_PAGE_HEADERS } from "./admin-page-headers.ts";

describe("admin page headers", () => {
  it("keeps inline handlers working but blocks cross-origin scripts, exfiltration and framing", () => {
    const csp = ADMIN_PAGE_HEADERS["content-security-policy"];
    expect(csp).toContain("script-src 'self' 'unsafe-inline'");
    expect(csp).not.toContain("script-src *");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(ADMIN_PAGE_HEADERS["x-frame-options"]).toBe("DENY");
    expect(ADMIN_PAGE_HEADERS["x-content-type-options"]).toBe("nosniff");
  });
});
