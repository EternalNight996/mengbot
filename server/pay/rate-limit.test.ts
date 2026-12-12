import { describe, expect, it } from "vitest";

import { forwardedClientIp, ipOf } from "./rate-limit.ts";

describe("forwardedClientIp", () => {
  it("takes the last X-Forwarded-For hop (the one the trusted edge appended)", () => {
    expect(forwardedClientIp({ "x-forwarded-for": "1.1.1.1, 2.2.2.2" }, "127.0.0.1")).toBe("2.2.2.2");
    // A caller-supplied first hop cannot win the rate-limit bucket.
    expect(forwardedClientIp({ "x-forwarded-for": "198.51.100.9, 203.0.113.7" }, "127.0.0.1")).toBe("203.0.113.7");
  });

  it("falls back to X-Real-IP, then the socket address", () => {
    expect(forwardedClientIp({ "x-real-ip": "203.0.113.8" }, "127.0.0.1")).toBe("203.0.113.8");
    expect(forwardedClientIp({}, "::ffff:192.0.2.5")).toBe("192.0.2.5");
    expect(forwardedClientIp({}, "")).toBe("unknown");
  });

  it("strips control characters and bounds the value used in logs and buckets", () => {
    const dirty = "203.0.113.9" + String.fromCharCode(0) + String.fromCharCode(13) + "x".repeat(100);
    const cleaned = forwardedClientIp({ "x-forwarded-for": dirty }, "");
    expect(cleaned).toBe("203.0.113.9" + "x".repeat(53));
    expect(cleaned.length).toBe(64);
  });

  it("keeps ipOf as the same policy", () => {
    expect(ipOf({ "x-forwarded-for": "1.1.1.1, 2.2.2.2" }, "127.0.0.1")).toBe("2.2.2.2");
  });
});
