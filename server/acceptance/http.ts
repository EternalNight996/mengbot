import type { AcceptanceResult } from "./types.ts";

const DEFAULT_TIMEOUT_MS = 20_000;
const BODY_CHARS = 400;

export async function fetchPage(url: string, timeoutMs: number): Promise<{ status: number; body: string }> {
  const response = await fetch(url, { signal: AbortSignal.timeout(Math.max(1, timeoutMs)) });
  const body = await response.text();
  return { status: response.status, body };
}

/**
 * `https://host/path` passes on a 2xx; `https://host/path | some text` also needs the body to contain that text.
 * A redirect chain counts as answered when it lands on 2xx, because fetch follows it.
 */
export async function checkHttp(
  spec: string,
  timeoutMs: number,
  fetchPageImpl: (url: string, timeoutMs: number) => Promise<{ status: number; body: string }> = fetchPage,
): Promise<AcceptanceResult> {
  const [rawUrl, ...rest] = spec.split("|");
  const url = (rawUrl ?? "").trim();
  const wanted = rest.join("|").trim();
  if (!/^https?:\/\//i.test(url)) return { ok: false, detail: "the check needs an absolute http(s) URL" };
  try {
    const { status, body } = await fetchPageImpl(url, timeoutMs || DEFAULT_TIMEOUT_MS);
    if (status < 200 || status >= 300) return { ok: false, detail: `${url} answered ${status}` };
    if (!wanted) return { ok: true, detail: `${url} answered ${status}` };
    if (body.includes(wanted)) return { ok: true, detail: `${url} answered ${status} and contains "${wanted.slice(0, 80)}"` };
    return {
      ok: false,
      detail: `${url} answered ${status} but does not contain "${wanted.slice(0, 80)}" (first 200 chars: ${body.replace(/\s+/g, " ").trim().slice(0, BODY_CHARS)})`,
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { ok: false, detail: `${url} could not be reached: ${reason.slice(0, 200)}` };
  }
}
