// Live model lists: ask the vendor the connection is already pointed at which models it serves, with the key this
// machine saved. The key never leaves the server, and a vendor without a list endpoint answers with words, not a crash.
import type { AppConfig } from "../config.ts";
import { normalizeImageGenerationUrl } from "../../shared/image-generation.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface ModelListRouteDeps {
  config(): AppConfig;
  /** Injected in tests. */
  fetch?: typeof fetch;
}

export interface ModelListResult {
  models: string[];
  /** Why the list is empty, when it is. */
  error?: string;
}

const TIMEOUT_MS = 10_000;
const MAX_MODELS = 500;
const MODEL_ID = /^[\w.:/@+-]{1,200}$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** OpenAI-compatible `GET {base}/models`: { data: [{ id }] }. Anything else is the vendor's own business. */
export function readModelList(body: unknown): string[] | null {
  if (!isRecord(body) || !Array.isArray(body.data)) return null;
  const ids: string[] = [];
  for (const entry of body.data.slice(0, MAX_MODELS)) {
    const id = isRecord(entry) && typeof entry.id === "string" ? entry.id.trim() : "";
    if (id && MODEL_ID.test(id)) ids.push(id);
  }
  return ids.length ? ids : null;
}

export function createModelListRoutes(deps: ModelListRouteDeps): RouteHandler {
  const fetchImpl = deps.fetch ?? fetch;
  return async ({ req, res, path, method, json, readBody }) => {
    if (path !== "/api/image/models" || method !== "POST") return PASS;
    const body = await readBody(req, 4096);
    const asked = typeof body?.baseUrl === "string" ? body.baseUrl.trim() : "";
    const cfg = deps.config();
    const saved = cfg.imageGen?.customUrl?.trim() ?? "";
    let base: string;
    try {
      base = normalizeImageGenerationUrl(asked || saved);
    } catch {
      return json(res, 400, { models: [], error: "Use an HTTPS address, or HTTP for a local server." } satisfies ModelListResult);
    }
    const key = cfg.imageGen?.customApiKey?.trim() ?? "";
    let response: Response;
    try {
      response = await fetchImpl(`${base}/models`, {
        headers: { accept: "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        redirect: "error",
      });
    } catch {
      return json(res, 200, { models: [], error: "Could not reach that address. Check the network." } satisfies ModelListResult);
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return json(res, 200, {
        models: [],
        error: `This vendor answered HTTP ${response.status}: it may have no model list, so type the model id from its console.`,
      } satisfies ModelListResult);
    }
    let parsed: unknown;
    try {
      parsed = await response.json();
    } catch {
      return json(res, 200, { models: [], error: "This vendor did not answer with a model list." } satisfies ModelListResult);
    }
    const models = readModelList(parsed);
    if (!models) {
      return json(res, 200, { models: [], error: "This vendor did not answer with a model list." } satisfies ModelListResult);
    }
    res.setHeader("cache-control", "no-store");
    return json(res, 200, { models } satisfies ModelListResult);
  };
}
