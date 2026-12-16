import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { serveStatic } from "./static-files.ts";

const dir = mkdtempSync(join(tmpdir(), "mengbot-static-config-"));
writeFileSync(join(dir, "index.html"), "<!doctype html><html><head><script type=\"module\" src=\"/assets/index-x.js\"></script></head><body><div id=\"root\"></div></body></html>");
const saved = { center: process.env.MB_ACCOUNT_CENTER_URL, recharge: process.env.MB_RECHARGE_URL, issuer: process.env.MB_OIDC_ISSUER };
afterEach(() => {
  for (const [name, value] of [["MB_ACCOUNT_CENTER_URL", saved.center], ["MB_RECHARGE_URL", saved.recharge], ["MB_OIDC_ISSUER", saved.issuer]] as const) {
    if (value === undefined) delete process.env[name]; else process.env[name] = value;
  }
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function get(path: string) {
  const answer: { status?: number; headers: Record<string, string>; body?: string } = { headers: {} };
  const res = {
    writeHead(status: number, headers: Record<string, string>) { answer.status = status; answer.headers = headers; return res; },
    end(data: Buffer) { answer.body = String(data); },
  } as unknown as ServerResponse;
  return { served: serveStatic(res, path, dir), ...answer };
}

describe("runtime account configuration for the renderer", () => {
  it("injects a same-origin config script into the document without loosening the CSP", () => {
    const page = get("/");
    expect(page.served).toBe(true);
    expect(page.body).toContain('<head><script src="/mb-account-config.js"></script><script type="module"');
    expect(page.body?.indexOf("/mb-account-config.js")).toBeLessThan(page.body?.indexOf("/assets/index-x.js") ?? 0);
    expect(page.headers["content-security-policy"]).toContain("script-src 'self'");
    expect(page.headers["content-security-policy"]).not.toContain("script-src 'self' 'unsafe-inline'");
  });

  it("serves the server environment as a no-store, uncached script", () => {
    process.env.MB_ACCOUNT_CENTER_URL = "https://account.example.test/account";
    process.env.MB_OIDC_ISSUER = "https://id.example.test";
    const config = get("/mb-account-config.js");
    expect(config.served).toBe(true);
    expect(config.headers["content-type"]).toContain("text/javascript");
    expect(config.headers["cache-control"]).toBe("no-store");
    expect(config.body).toContain('"accountCenter":"https://account.example.test/account"');
    expect(config.body).toContain('"recharge":"https://account.example.test/account"');
    expect(config.body).toContain('"oidcIssuer":"https://id.example.test"');
    expect(config.body).toContain('"subscriptionEnabled":false');
  });

  it("also injects into the SPA fallback used by /pair and deep links", () => {
    const page = get("/pair");
    expect(page.served).toBe(true);
    expect(page.body).toContain('<script src="/mb-account-config.js"></script>');
    expect(page.headers["cache-control"]).toBe("no-cache");
  });
});
