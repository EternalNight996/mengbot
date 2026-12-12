import { describe, expect, it, vi } from "vitest";
import { PASS } from "./table.ts";
import { createCloudInboxRoutes } from "./cloud-inbox.ts";

function call(path: string, method = "GET", body?: unknown, deps: Partial<Parameters<typeof createCloudInboxRoutes>[0]> = {}) {
  const handler = createCloudInboxRoutes({
    baseUrl: () => "https://pay.test",
    grant: () => "tok_1",
    fetch: vi.fn(async () => new Response(JSON.stringify({ items: [{ id: "1", title: "hi" }], updated: 2 }), {
      status: 200, headers: { "content-type": "application/json" },
    })),
    ...deps,
  });
  const sent: { status?: number; body?: unknown } = {};
  return Promise.resolve(handler({
    req: { headers: {} } as never,
    res: { setHeader: () => undefined } as never,
    path, method, url: new URL("http://local" + path), auth: {} as never,
    json: (_response: never, status: number, payload: unknown) => { sent.status = status; sent.body = payload; return payload; },
    readBody: async () => body,
    readInternalBody: async () => ({}),
  } as never)).then((result) => ({ result, sent }));
}

describe("本机中转的站内弹窗", () => {
  it("有令牌时把 pay 的未读列表转回来", async () => {
    const { sent } = await call("/api/inbox");
    expect((sent.body as { items: unknown[] }).items).toHaveLength(1);
    expect((sent.body as { configured: boolean }).configured).toBe(true);
  });

  it("标记已读走同一枚令牌", async () => {
    const { sent } = await call("/api/inbox/read", "POST", { ids: ["1", "2"] });
    expect(sent.body).toMatchObject({ ok: true, updated: 2 });
  });

  it("没有令牌时说没配置，而不是报错", async () => {
    const { sent } = await call("/api/inbox", "GET", undefined, { grant: () => "" });
    expect(sent.body).toMatchObject({ items: [], configured: false });
  });

  it("别的路径原样放行", async () => {
    const { result } = await call("/api/config");
    expect(result).toBe(PASS);
  });
});
