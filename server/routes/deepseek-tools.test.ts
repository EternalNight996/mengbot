import { describe, expect, it, vi } from "vitest";
import { PASS } from "./table.ts";
import { createDeepSeekToolRoutes } from "./deepseek-tools.ts";

const cfgWith = (key?: string) => ({ deepseek: key ? { key } : {} }) as never;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function call(path: string, body: unknown, options: { key?: string; fetch?: typeof fetch } = {}) {
  const handler = createDeepSeekToolRoutes({ config: () => cfgWith(options.key ?? "sk-ds"), ...(options.fetch ? { fetch: options.fetch } : {}) });
  const sent: { status?: number; body?: unknown } = {};
  return Promise.resolve(handler({
    req: { headers: {} } as never, res: { setHeader: () => undefined } as never,
    path, method: "POST", url: new URL(`http://local${path}`), auth: {} as never,
    json: (_r: never, status: number, payload: unknown) => { sent.status = status; sent.body = payload; return payload; },
    readBody: async () => body, readInternalBody: async () => ({}),
  } as never)).then(() => sent);
}

describe("DeepSeek 应用 API 的本机入口", () => {
  it("没有钥匙时 409，不借别家", async () => {
    const sent = await call("/api/deepseek/search", { query: "x" }, { key: "" });
    expect(sent.status).toBe(409);
    expect(String((sent.body as { error: string }).error)).toContain("DeepSeek API Key");
  });

  it("搜索把 query / count / needContent 交给 DeepSeek，回 results", async () => {
    const fetchImpl = vi.fn(async () => json({ results: [{ title: "T", url: "https://e.com", snippet: "s", summary: "l", content: "c" }] }));
    const sent = await call("/api/deepseek/search", { query: " DeepSeek ", count: 3, needContent: true }, { fetch: fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.deepseek.com/v1/tools/search");
    expect(JSON.parse(String(init.body))).toEqual({ query: "DeepSeek", count: 3, need_content: true });
    expect(sent.status).toBe(200);
    expect((sent.body as { results: unknown[] }).results).toHaveLength(1);
  });

  it("抓取拒绝非 http(s) 链接并说清楚", async () => {
    const sent = await call("/api/deepseek/fetch", { url: "file:///etc/passwd" }, { fetch: vi.fn() });
    expect(sent.status).toBe(400);
    expect(String((sent.body as { error: string }).error)).toContain("http(s)");
  });

  it("OCR 收 base64 文件、按页返回，识别失败按 502", async () => {
    const fetchImpl = vi.fn(async () => json({ page_count: 1, pages: [{ index: 0, text: "第一页" }] }));
    const sent = await call("/api/deepseek/ocr", { file: Buffer.from("pdf").toString("base64"), filename: "a.pdf", mime: "application/pdf" }, { fetch: fetchImpl });
    expect(sent.status).toBe(200);
    expect(sent.body).toMatchObject({ pageCount: 1, pages: [{ index: 0, text: "第一页" }] });
    const form = (fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body as FormData;
    expect((form.get("file") as File).name).toBe("a.pdf");

    const failing = vi.fn(async () => json({ error: { code: "gateway_timeout_error", message: "OCR did not finish in time" } }));
    const failed = await call("/api/deepseek/ocr", { file: Buffer.from("pdf").toString("base64"), filename: "a.pdf" }, { fetch: failing });
    expect(failed.status).toBe(502);
  });

  it("别的路径原样放行", async () => {
    const handler = createDeepSeekToolRoutes({ config: () => cfgWith("k") });
    const result = await handler({
      req: { headers: {} } as never, res: { setHeader: () => undefined } as never,
      path: "/api/config", method: "GET", url: new URL("http://local/api/config"), auth: {} as never,
      json: (_r: never, _s: number, p: unknown) => p, readBody: async () => ({}), readInternalBody: async () => ({}),
    } as never);
    expect(result).toBe(PASS);
  });
});
