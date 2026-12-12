// The live model list: the vendor's own /models, answered with the key this machine saved; never the key in a reply.
import { describe, expect, it } from "vitest";
import { createModelListRoutes, readModelList } from "./image-models.ts";
import type { AppConfig } from "../config.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function call(cfg: AppConfig, fetchImpl: typeof fetch, body: unknown = {}) {
  const route = createModelListRoutes({ config: () => cfg, fetch: fetchImpl });
  const sent: { status: number; body: unknown } = { status: 0, body: null };
  const res = { setHeader() {} } as unknown as Parameters<typeof route>[0]["res"];
  return route({
    req: {} as never,
    res,
    path: "/api/image/models",
    method: "POST",
    json: (_res: unknown, status: number, payload: unknown) => { sent.status = status; sent.body = payload; },
    readBody: async () => body,
  } as unknown as Parameters<typeof route>[0]).then(() => sent);
}

const KEYED: AppConfig = { imageGen: { provider: "custom", customUrl: "https://ark.cn-beijing.volces.com/api/plan/v3", customModel: "m", customApiKey: "ark-secret" } };

describe("the picture model list", () => {
  it("reads an OpenAI-compatible list and never echoes the key", async () => {
    let seen: { url?: string; auth?: string } = {};
    const fetchImpl = (async (url: string, init: RequestInit) => {
      seen = { url: String(url), auth: String((init.headers as Record<string, string>).authorization ?? "") };
      return json({ data: [{ id: "doubao-seedream-5.0-flash" }, { id: "bad id with spaces" }] });
    }) as unknown as typeof fetch;
    const out = await call(KEYED, fetchImpl);
    expect(seen.url).toBe("https://ark.cn-beijing.volces.com/api/plan/v3/models");
    expect(seen.auth).toBe("Bearer ark-secret");
    expect(out).toEqual({ status: 200, body: { models: ["doubao-seedream-5.0-flash"] } });
  });

  it("says why a vendor has no list instead of failing", async () => {
    const missing = (async () => new Response("", { status: 404 })) as unknown as typeof fetch;
    const out = await call(KEYED, missing);
    expect(out.status).toBe(200);
    expect(out.body).toMatchObject({ models: [], error: expect.stringContaining("HTTP 404") });
    const odd = (async () => json({ object: "list" })) as unknown as typeof fetch;
    expect((await call(KEYED, odd)).body).toMatchObject({ models: [], error: expect.stringContaining("did not answer with a model list") });
  });

  it("refuses a plain-http address that is not this machine", async () => {
    const out = await call({ imageGen: { provider: "custom", customUrl: "http://gateway.example.com/v1", customModel: "m" } }, (async () => json({})) as unknown as typeof fetch);
    expect(out).toEqual({ status: 400, body: { models: [], error: "Use an HTTPS address, or HTTP for a local server." } });
  });

  it("keeps only well-formed ids", () => {
    expect(readModelList({ data: [{ id: "a/b-c.d:e" }, { id: "" }, { nope: 1 }] })).toEqual(["a/b-c.d:e"]);
    expect(readModelList({ data: [] })).toBeNull();
  });
});
