import { describe, expect, it } from "vitest";
import { createVendorBundleRoutes } from "./vendor-bundles.ts";
import { PASS } from "./table.ts";
import { VENDOR_BUNDLES } from "../model-catalog/capability-bundles.ts";

/** The route asks the gateway for its catalogue; these tests hold it to the static table instead of the network. */
const source = { bundles: async () => VENDOR_BUNDLES, invalidate: () => undefined };

function call(path: string, method = "GET", body?: unknown) {
  const handler = createVendorBundleRoutes({ source });
  const sent: { status?: number; body?: unknown } = {};
  const res = { setHeader: () => undefined } as never;
  return Promise.resolve(handler({
    req: {} as never, res, path, method, url: new URL("http://local" + path), auth: {} as never,
    json: (_response: never, status: number, payload: unknown) => { sent.status = status; sent.body = payload; return payload; },
    readBody: async () => body, readInternalBody: async () => ({}),
  } as never)).then((result) => ({ result, sent }));
}

describe("the vendor bundle route", () => {
  it("lists the vendors with their capabilities", async () => {
    const { sent } = await call("/api/vendor-bundles");
    const vendors = (sent.body as { vendors: Array<{ id: string; capabilities: unknown[] }> }).vendors;
    expect(vendors.length).toBeGreaterThan(3);
    expect(vendors[0]!.capabilities.length).toBeGreaterThan(0);
  });

  it("plans one vendor's patch, and refuses an unknown one", async () => {
    const ok = await call("/api/vendor-bundles/plan", "POST", { vendor: "moss" });
    expect((ok.sent.body as { slots: unknown[] }).slots.length).toBeGreaterThan(0);
    const bad = await call("/api/vendor-bundles/plan", "POST", { vendor: "nobody" });
    expect(bad.sent.status).toBe(400);
  });

  it("passes other routes through", async () => {
    const { result } = await call("/api/config");
    expect(String(result)).toBe(String(PASS));
  });
});
