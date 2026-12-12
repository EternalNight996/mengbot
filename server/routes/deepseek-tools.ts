// DeepSeek 应用 API 的本机入口：联网搜索、网页抓取、OCR。
// 与 /api/transcribe 同一套本地 HTTP；钥匙就是设置里的 DeepSeek API Key，没钥匙回 409，不借别家的。
// 计费按 DeepSeek 的请求/页数走，记账在调用方；这里只保证「问得到、答得回、错得清楚」。
import type { AppConfig } from "../config.ts";
import { deepSeekFetch, deepSeekOcr, deepSeekSearch, type DeepSeekAppOptions } from "../deepseek/app-api.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface DeepSeekToolRouteDeps {
  config(): AppConfig;
  /** 注入用：测试时替换网络层。 */
  fetch?: typeof fetch;
}

const MAX_OCR_BYTES = 100 * 1024 * 1024;
const MAX_BODY_BYTES = MAX_OCR_BYTES * 2;

function keyOf(cfg: AppConfig): string {
  return cfg.deepseek?.key?.trim() ?? "";
}

export function createDeepSeekToolRoutes(deps: DeepSeekToolRouteDeps): RouteHandler {
  return async ({ res, path, method, json, readBody, req }) => {
    if (method !== "POST") return PASS;
    if (path !== "/api/deepseek/search" && path !== "/api/deepseek/fetch" && path !== "/api/deepseek/ocr") return PASS;
    const key = keyOf(deps.config());
    if (!key) {
      return json(res, 409, { error: "还没有 DeepSeek API Key：设置 → 模型与提供方里填一把。" });
    }
    const options: DeepSeekAppOptions = { key, ...(deps.fetch ? { fetch: deps.fetch } : {}) };
    let body: Record<string, unknown>;
    try {
      body = await readBody(req, MAX_BODY_BYTES) as Record<string, unknown>;
    } catch {
      return json(res, 400, { error: "请求格式不对" });
    }
    try {
      if (path === "/api/deepseek/search") {
        const query = typeof body.query === "string" ? body.query : "";
        const results = await deepSeekSearch(options, {
          query,
          ...(typeof body.count === "number" ? { count: body.count } : {}),
          ...(body.needContent === true ? { needContent: true } : {}),
          ...(typeof body.oriQuestion === "string" ? { oriQuestion: body.oriQuestion } : {}),
        });
        return json(res, 200, { results });
      }
      if (path === "/api/deepseek/fetch") {
        const url = typeof body.url === "string" ? body.url : "";
        return json(res, 200, await deepSeekFetch(options, url));
      }
      // OCR：文件以 base64 交上来，和录音的路子一致；100 MiB 是 DeepSeek 自己的上限。
      const raw = typeof body.file === "string" ? body.file : "";
      if (!raw) return json(res, 400, { error: "缺少文件内容" });
      let bytes: Buffer;
      try {
        bytes = Buffer.from(raw, "base64");
      } catch {
        return json(res, 400, { error: "文件不是合法的 base64" });
      }
      if (!bytes.byteLength) return json(res, 400, { error: "文件是空的" });
      if (bytes.byteLength > MAX_OCR_BYTES) return json(res, 413, { error: "文件太大（上限 100 MiB）" });
      const purpose = body.purpose === "rich_layout_recognition" ? "rich_layout_recognition" : "text_recognition";
      const result = await deepSeekOcr(options, {
        bytes: new Uint8Array(bytes),
        filename: typeof body.filename === "string" && body.filename.trim() ? body.filename.trim() : "file",
        mime: typeof body.mime === "string" ? body.mime : "application/octet-stream",
        purpose,
      });
      res.setHeader("cache-control", "no-store");
      return json(res, 200, result);
    } catch (error) {
      const status = (error as { status?: number }).status;
      if (typeof status === "number" && status >= 400 && status < 500) {
        return json(res, status, { error: error instanceof Error ? error.message : "DeepSeek 请求失败" });
      }
      return json(res, 502, { error: error instanceof Error ? error.message : "DeepSeek 请求失败" });
    }
  };
}
