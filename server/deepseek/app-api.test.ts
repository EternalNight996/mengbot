import { describe, expect, it } from "vitest";
import { deepSeekAsr, deepSeekFetch, deepSeekOcr, deepSeekSearch, deepSeekTts, DeepSeekAppError } from "./app-api.ts";

const KEY = "sk-deepseek-test";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function recorder(answer: (url: string, init: RequestInit) => Response) {
  const calls: Array<{ url: string; init: RequestInit; body: unknown }> = [];
  const fetchImpl: typeof fetch = async (input, init = {}) => {
    const url = String(input);
    const body = typeof init.body === "string" ? JSON.parse(init.body) : init.body;
    calls.push({ url, init, body });
    return answer(url, init);
  };
  return { calls, fetch: fetchImpl };
}

describe("DeepSeek 应用 API 客户端", () => {
  it("搜索带着 Bearer 与条数上限，结果换成驼峰字段", async () => {
    const f = recorder(() => json({ results: [{
      title: "DeepSeek V4", url: "https://example.com/a", snippet: "摘要", summary: "长摘要", content: "# 正文",
      site_name: "Example", date: "2026-11-01T00:00:00+00:00", authority: 3, rerank_score: 2.4,
    }] }));
    const results = await deepSeekSearch({ key: KEY, fetch: f.fetch }, { query: " DeepSeek V4 ", count: 999, needContent: true });
    expect(f.calls[0]!.url).toBe("https://api.deepseek.com/v1/tools/search");
    expect((f.calls[0]!.init.headers as Record<string, string>).authorization).toBe(`Bearer ${KEY}`);
    expect(f.calls[0]!.body).toEqual({ query: "DeepSeek V4", count: 50, need_content: true });
    expect(results).toEqual([{
      title: "DeepSeek V4", url: "https://example.com/a", snippet: "摘要", summary: "长摘要", content: "# 正文",
      siteName: "Example", date: "2026-11-01T00:00:00+00:00", authority: 3, rerankScore: 2.4,
    }]);
  });

  it("搜索词为空或过长时在本地就拒绝，不发请求", async () => {
    let called = false;
    const fetchImpl: typeof fetch = async () => { called = true; return json({ results: [] }); };
    await expect(deepSeekSearch({ key: KEY, fetch: fetchImpl }, { query: "   " })).rejects.toMatchObject({ status: 400 });
    await expect(deepSeekSearch({ key: KEY, fetch: fetchImpl }, { query: "x".repeat(129) })).rejects.toMatchObject({ status: 400 });
    expect(called).toBe(false);
  });

  it("抓取只放行带 host 的 http(s) 链接", async () => {
    const f = recorder(() => json({ title: "Example", content: "# hi" }));
    await expect(deepSeekFetch({ key: KEY, fetch: f.fetch }, "file:///etc/passwd")).rejects.toBeInstanceOf(DeepSeekAppError);
    await expect(deepSeekFetch({ key: KEY, fetch: f.fetch }, "https://user:pass@example.com/")).rejects.toMatchObject({ status: 400 });
    await expect(deepSeekFetch({ key: KEY, fetch: f.fetch }, "https://example.com/a")).resolves.toEqual({ title: "Example", content: "# hi" });
    expect(f.calls).toHaveLength(1);
  });

  it("OCR 用 multipart 传 file 与 purpose，并按页返回", async () => {
    const f = recorder(() => json({ id: "ocr-1", page_count: 2, pages: [
      { index: 0, text: "第一页", finish_reason: "stop" },
      { index: 1, text: "第二页", finish_reason: "length" },
    ] }));
    const text = new TextEncoder().encode("pdf");
    const result = await deepSeekOcr({ key: KEY, fetch: f.fetch }, { bytes: text, filename: "a.pdf", purpose: "rich_layout_recognition" });
    expect(f.calls[0]!.url).toBe("https://api.deepseek.com/v1/tools/ocr");
    const form = f.calls[0]!.init.body as FormData;
    expect(form.get("purpose")).toBe("rich_layout_recognition");
    expect((form.get("file") as File).name).toBe("a.pdf");
    expect(result).toEqual({ id: "ocr-1", pageCount: 2, pages: [
      { index: 0, text: "第一页", finishReason: "stop" },
      { index: 1, text: "第二页", finishReason: "length" },
    ] });
  });

  it("OCR 识别失败以 200 返回时也按失败处理", async () => {
    const f = recorder(() => json({ error: { message: "OCR did not finish in time", code: "gateway_timeout_error" } }));
    await expect(deepSeekOcr({ key: KEY, fetch: f.fetch }, { bytes: new Uint8Array([1]), filename: "a.pdf" }))
      .rejects.toMatchObject({ status: 502, code: "gateway_timeout_error" });
  });

  it("语音合成返回 WAV 字节，空文本在本地拒绝", async () => {
    const f = recorder(() => new Response(new Uint8Array([82, 73, 70, 70]), { headers: { "content-type": "audio/wav" } }));
    await expect(deepSeekTts({ key: KEY, fetch: f.fetch }, { text: "你好", voiceId: "tide" })).resolves.toMatchObject({ mime: "audio/wav" });
    expect(f.calls[0]!.body).toEqual({ text: "你好", format: "wav", voice_id: "tide" });
    await expect(deepSeekTts({ key: KEY, fetch: f.fetch }, { text: " " })).rejects.toMatchObject({ status: 400 });
  });

  it("语音识别把 duration_ms 换成秒，拿不到就不编", async () => {
    const f = recorder(() => json({ request_id: "asr-1", text: " 上海今天天气怎么样？ ", duration_ms: 3200 }));
    await expect(deepSeekAsr({ key: KEY, fetch: f.fetch }, { bytes: new Uint8Array([1, 2]) }))
      .resolves.toEqual({ text: "上海今天天气怎么样？", seconds: 3.2 });
    const g = recorder(() => json({ text: "ok" }));
    await expect(deepSeekAsr({ key: KEY, fetch: g.fetch }, { bytes: new Uint8Array([1]) })).resolves.toEqual({ text: "ok" });
  });

  it("按状态码说人话，不转发上游正文", async () => {
    const f = recorder((url) => url.endsWith("/search")
      ? json({ error: { code: "invalid_request_error", message: "secret sk-should-not-leak" } }, 401)
      : json({}, 429));
    await expect(deepSeekSearch({ key: KEY, fetch: f.fetch }, { query: "x" })).rejects.toMatchObject({ status: 401 });
    await expect(deepSeekSearch({ key: KEY, fetch: f.fetch }, { query: "x" })).rejects.toThrow(/DeepSeek 不认这把钥匙/);
    const g = recorder(() => json({}, 429));
    await expect(deepSeekFetch({ key: KEY, fetch: g.fetch }, "https://example.com")).rejects.toThrow(/限速/);
  });

  it("网络超时按超时说话", async () => {
    const fetchImpl: typeof fetch = () => Promise.reject(Object.assign(new Error("timed out"), { name: "TimeoutError" }));
    await expect(deepSeekSearch({ key: KEY, fetch: fetchImpl }, { query: "x" })).rejects.toMatchObject({ status: 504 });
  });
});
