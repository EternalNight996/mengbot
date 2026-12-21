// WebSocket handshake failures, before a session exists.
//
// A non-101 HTTP response arrives as ws's "unexpected-response" event. With a listener attached ws does not
// also emit "error", so the listener must finish the wait itself: read only a bounded slice of the body,
// keep only diagnostic response headers, classify it, and destroy the request immediately. Waiting for the
// generic connect timeout here is what once turned a fast 429 into a silent twelve-second hang.
import type { ClientRequest, IncomingMessage } from "node:http";
import { diagnoseLiveRefusal, type LiveRefusalDiagnosis } from "./live-contract.ts";
import type { DomesticSocket } from "./live-domestic.ts";

/** Never read more than this much of a refused handshake body. */
export const LIVE_REFUSAL_MAX_BODY_BYTES = 16 * 1024;
/** A refusal that sends headers and then stalls its body still resolves quickly. */
export const LIVE_REFUSAL_BODY_WAIT_MS = 350;

const DIAGNOSTIC_HEADERS = ["retry-after", "content-type", "x-tt-logid", "x-request-id", "request-id", "server", "via", "date"] as const;

export interface HandshakeRefusalCapture {
  status: number;
  /** Allowlisted, lower-case diagnostic headers only (never cookies or credentials). */
  headers: Record<string, string>;
  /** UTF-8 body text, at most LIVE_REFUSAL_MAX_BODY_BYTES bytes. */
  body: string;
  bodyTruncated: boolean;
}

export type HandshakeWaitResult =
  | { ok: true }
  | { ok: false; reason: string; timedOut?: boolean; refusal?: HandshakeRefusalCapture; diagnosis?: LiveRefusalDiagnosis };

export class LiveHandshakeError extends Error {
  readonly diagnosis: LiveRefusalDiagnosis;
  readonly refusal: HandshakeRefusalCapture;
  constructor(diagnosis: LiveRefusalDiagnosis, refusal: HandshakeRefusalCapture) {
    super(diagnosis.text);
    this.name = "LiveHandshakeError";
    this.diagnosis = diagnosis;
    this.refusal = refusal;
  }
}

function safeHeaders(response: IncomingMessage): Record<string, string> {
  const out: Record<string, string> = {};
  const headers = response.headers ?? {};
  for (const wanted of DIAGNOSTIC_HEADERS) {
    const raw = headers[wanted] ?? headers[wanted.toLowerCase()];
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (typeof value === "string" && value.trim()) out[wanted] = value.replace(/[\r\n]/g, " ").trim().slice(0, 300);
  }
  return out;
}

/** Read at most maxBytes of the refusal body, for at most timeoutMs, then abort the handshake. */
export function collectHandshakeRefusal(
  request: Pick<ClientRequest, "destroy"> | null | undefined,
  response: IncomingMessage,
  options: { maxBytes?: number; timeoutMs?: number } = {},
): Promise<HandshakeRefusalCapture> {
  const maxBytes = Math.max(1, options.maxBytes ?? LIVE_REFUSAL_MAX_BODY_BYTES);
  const timeoutMs = Math.max(1, options.timeoutMs ?? LIVE_REFUSAL_BODY_WAIT_MS);
  const status = Number(response.statusCode) || 0;
  const headers = safeHeaders(response);
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let truncated = false;
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      response.off("data", onData);
      response.off("end", finish);
      response.off("close", finish);
      response.off("aborted", finish);
      response.off("error", finish);
      try { response.destroy(); } catch { /* already gone */ }
      try { request?.destroy(); } catch { /* already gone */ }
      resolve({ status, headers, body: Buffer.concat(chunks).toString("utf8"), bodyTruncated: truncated });
    };
    const onData = (chunk: Buffer | string) => {
      if (settled) return;
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      const room = maxBytes - total;
      if (room <= 0) { truncated = true; finish(); return; }
      if (bytes.length > room) { chunks.push(bytes.subarray(0, room)); total += room; truncated = true; finish(); return; }
      chunks.push(bytes);
      total += bytes.length;
    };
    response.on("data", onData);
    response.once("end", finish);
    response.once("close", finish);
    response.once("aborted", finish);
    response.once("error", finish);
    timer = setTimeout(finish, timeoutMs);
    timer.unref?.();
    // The stream may already have ended between the response event and this listener.
    if (response.readableEnded) finish();
  });
}

/**
 * Resolve as soon as the socket opens, errors, or answers with a non-101 refusal. The refusal path reads the
 * bounded body, diagnoses it, and resolves with the structured result; the caller never waits for the timeout.
 */
export function waitForHandshake(socket: DomesticSocket, timeoutMs: number): Promise<HandshakeWaitResult> {
  if (socket.readyState === 1) return Promise.resolve({ ok: true });
  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const settle = (result: HandshakeWaitResult) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(result);
    };
    timer = setTimeout(() => settle({ ok: false, timedOut: true, reason: "The provider did not answer in time. Check the address and the network." }), Math.max(1, timeoutMs));
    timer.unref?.();
    socket.on("open", () => settle({ ok: true }));
    socket.on("error", (error) => settle({ ok: false, reason: `Could not reach the provider: ${error.message}` }));
    (socket as unknown as { on: (event: string, listener: (...args: unknown[]) => void) => void }).on("unexpected-response", (request, response) => {
      void collectHandshakeRefusal(request as Pick<ClientRequest, "destroy">, response as IncomingMessage).then((refusal) => {
        const diagnosis = diagnoseLiveRefusal({ status: refusal.status, headers: refusal.headers, body: refusal.body });
        settle({ ok: false, reason: diagnosis.text, refusal, diagnosis });
      }).catch((error: unknown) => {
        const reason = `The provider refused the connection: ${error instanceof Error ? error.message : String(error)}`;
        settle({ ok: false, reason });
      });
    });
  });
}
