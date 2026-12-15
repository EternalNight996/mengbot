import { describe, expect, it, vi } from "vitest";

import { createDataResetRoutes, DATA_RESET_CONFIRMATION } from "./data-reset.ts";
import { PASS } from "./table.ts";

function call(options: { path?: string; method?: string; body?: unknown; allowed?: boolean; removed?: number } = {}) {
  const reset = vi.fn(async () => ({ ok: true as const, removed: options.removed ?? 3 }));
  const route = createDataResetRoutes({ reset: { reset }, allowed: () => options.allowed !== false });
  const res = { setHeader: vi.fn() };
  const context = {
    req: {},
    res,
    url: new URL("http://127.0.0.1:1/api/data/reset"),
    path: options.path ?? "/api/data/reset",
    method: options.method ?? "POST",
    auth: {},
    json: (_res: unknown, status: number, body: unknown) => ({ status, body }),
    readBody: async () => options.body ?? { confirmation: DATA_RESET_CONFIRMATION },
  };
  return { route, reset, context, res };
}

describe("POST /api/data/reset (factory reset)", () => {
  it("empties the data folder once the confirmation word is right", async () => {
    const { route, reset, context, res } = call({ removed: 7 });
    expect(await route(context as never)).toEqual({ status: 200, body: { ok: true, removed: 7 } });
    expect(reset).toHaveBeenCalledTimes(1);
    expect(res.setHeader).toHaveBeenCalledWith("cache-control", "no-store");
  });

  it("refuses a shared server before it looks at the body", async () => {
    const { route, reset, context } = call({ allowed: false });
    expect(await route(context as never)).toEqual({ status: 403, body: { error: expect.any(String) } });
    expect(reset).not.toHaveBeenCalled();
  });

  it("refuses a body without the confirmation word", async () => {
    const { route, reset, context } = call({ body: {} });
    expect(await route(context as never)).toEqual({ status: 400, body: { error: expect.any(String) } });
    expect(reset).not.toHaveBeenCalled();
  });

  it("passes a request for another path", async () => {
    const { route, reset, context } = call({ path: "/api/config" });
    expect(await route(context as never)).toBe(PASS);
    expect(reset).not.toHaveBeenCalled();
  });

  it("answers 409 with the files that stayed when the wipe was incomplete", async () => {
    const reset = vi.fn(async () => ({ ok: false as const, reason: "incomplete" as const, stayed: ["messages.db"] }));
    const route = createDataResetRoutes({ reset: { reset }, allowed: () => true });
    const res = { setHeader: vi.fn() };
    const answer = await route({
      req: {}, res, url: new URL("http://127.0.0.1:1/api/data/reset"), path: "/api/data/reset", method: "POST", auth: {},
      json: (_res: unknown, status: number, body: unknown) => ({ status, body }),
      readBody: async () => ({ confirmation: DATA_RESET_CONFIRMATION }),
    } as never);
    expect(answer).toEqual({ status: 409, body: { error: expect.stringContaining("still in use"), stayed: ["messages.db"] } });
    expect(res.setHeader).toHaveBeenCalledWith("cache-control", "no-store");
  });
});
