import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { diagnoseLiveRefusal } from "./live/live-contract.ts";
import { LIVE_REFUSAL_MAX_BODY_BYTES, LiveHandshakeError } from "./live/live-handshake.ts";
import { openDomesticSession, probeDomesticSession, type DomesticSessionConfig } from "./live/live-domestic.ts";

interface Reply { status: number; headers?: Record<string, string>; body: string; }

let server: Server;
let port = 0;
let requests: IncomingMessage[] = [];
let reply: Reply = { status: 429, body: "{}" };

const REASONS: Record<number, string> = { 401: "Unauthorized", 402: "Payment Required", 403: "Forbidden", 429: "Too Many Requests", 500: "Internal Server Error", 502: "Bad Gateway", 503: "Service Unavailable" };

beforeEach(async () => {
  requests = [];
  server = createServer();
  server.on("upgrade", (request, socket) => {
    requests.push(request);
    socket.on("error", () => {});
    const lines = [
      `HTTP/1.1 ${reply.status} ${REASONS[reply.status] ?? "Error"}`,
      "Content-Type: application/json",
      "Connection: close",
      ...Object.entries(reply.headers ?? {}).map(([name, value]) => `${name}: ${value}`),
      `Content-Length: ${Buffer.byteLength(reply.body)}`,
    ];
    socket.write(lines.join("\r\n") + "\r\n\r\n");
    socket.write(reply.body);
    socket.end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

function config(provider: "doubao-duplex" | "doubao-realtime" = "doubao-duplex"): DomesticSessionConfig {
  return {
    provider,
    endpoint: `ws://127.0.0.1:${port}/api/v1/realtime/${provider === "doubao-duplex" ? "volc-duplex" : "volc-realtime"}`,
    model: provider === "doubao-duplex" ? "doubao-seed-duplex-1.2.6.1" : "Doubao-Seed-Realtime-1.0",
    key: "mb-gateway-key", voice: "", instructions: "You are Pepper.",
  };
}

async function refusal(provider: "doubao-duplex" | "doubao-realtime" = "doubao-duplex"): Promise<{ error: unknown; elapsedMs: number }> {
  const started = Date.now();
  const error = await openDomesticSession(config(provider), () => {}).then(() => null, (reason: unknown) => reason);
  return { error, elapsedMs: Date.now() - started };
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

describe("real local WebSocket refusals reach the driver at once and are classified", () => {
  it("reads a MengBot gateway too_many_sessions 429 (status, Retry-After, body, safe headers) in well under a second", async () => {
    reply = {
      status: 429,
      headers: { "Retry-After": "7", "X-Request-Id": "req-local-1", "Set-Cookie": "session=must-not-be-kept" },
      body: JSON.stringify({ error: "同时进行的通话已达上限", code: "too_many_sessions" }),
    };
    const { error, elapsedMs } = await refusal();
    expect(error).toBeInstanceOf(LiveHandshakeError);
    const failure = error as LiveHandshakeError;
    expect(elapsedMs).toBeLessThan(1000);
    expect(failure.message).toBe(failure.diagnosis.text);
    expect(failure.diagnosis).toMatchObject({ category: "gateway_session_limit", source: "gateway", status: 429, code: "too_many_sessions", retryAfter: 7 });
    expect(failure.diagnosis.text).toContain("该账号已有一路实时通话在进行");
    expect(failure.diagnosis.text).toContain("7 秒");
    expect(failure.refusal).toMatchObject({ status: 429, bodyTruncated: false });
    expect(failure.refusal.headers["retry-after"]).toBe("7");
    expect(failure.refusal.headers["x-request-id"]).toBe("req-local-1");
    expect(failure.refusal.headers["content-type"]).toBe("application/json");
    expect(Object.keys(failure.refusal.headers)).not.toContain("set-cookie");
    expect(failure.refusal.body).toContain("too_many_sessions");
    expect(requests).toHaveLength(1);
    expect(requests[0]?.headers.authorization).toBe("Bearer mb-gateway-key");
    await pause(60);
    expect(requests).toHaveLength(1);
  });

  it("tells the gateway's own gateway_busy apart from the account already having a call", async () => {
    reply = { status: 429, headers: { "Retry-After": "2" }, body: JSON.stringify({ error: "网关连接数已满", code: "gateway_busy" }) };
    const { error, elapsedMs } = await refusal();
    expect(elapsedMs).toBeLessThan(1000);
    const failure = error as LiveHandshakeError;
    expect(failure.diagnosis).toMatchObject({ category: "gateway_busy", source: "gateway", status: 429, code: "gateway_busy", retryAfter: 2 });
    expect(failure.diagnosis.text).toContain("繁忙");
    expect(failure.diagnosis.text).toContain("2 秒");
    expect(failure.diagnosis.text).not.toContain("已有一路");
    expect(failure.diagnosis.text).not.toContain("该账号");
    expect(requests).toHaveLength(1);
    await pause(40);
    expect(requests).toHaveLength(1);
  });

  it("never reports an upstream 429 as the account already having a call; keeps upstream code/log id/Retry-After for diagnosis", async () => {
    reply = {
      status: 429,
      headers: { "Retry-After": "3", "X-Tt-Logid": "volc-log-123" },
      body: JSON.stringify({ error: { code: "rate_limit_exceeded", type: "rate_limit_error", message: "Too many requests from upstream" } }),
    };
    const { error, elapsedMs } = await refusal("doubao-realtime");
    expect(elapsedMs).toBeLessThan(1000);
    const failure = error as LiveHandshakeError;
    expect(failure.diagnosis).toMatchObject({ category: "upstream_rate_limited", source: "upstream", status: 429, code: "rate_limit_exceeded", retryAfter: 3, detail: "Too many requests from upstream" });
    expect(failure.diagnosis.text).toContain("上游实时语音服务限流或繁忙");
    expect(failure.diagnosis.text).toContain("HTTP 429");
    expect(failure.diagnosis.text).toContain("rate_limit_exceeded");
    expect(failure.diagnosis.text).toContain("3 秒");
    expect(failure.diagnosis.text).not.toContain("已有一路");
    expect(failure.diagnosis.text).not.toContain("该账号");
    expect(failure.refusal.headers["x-tt-logid"]).toBe("volc-log-123");
    expect(requests[0]?.headers.authorization).toBe("Bearer mb-gateway-key");
    expect(requests[0]?.headers["x-api-key"]).toBeUndefined();
    await pause(50);
    expect(requests).toHaveLength(1);
  });

  it("treats a bare upstream 429 with no gateway code as upstream rate limiting, not a session limit", async () => {
    reply = { status: 429, body: "Too Many Requests" };
    const { error } = await refusal();
    const failure = error as LiveHandshakeError;
    expect(failure.diagnosis).toMatchObject({ category: "upstream_rate_limited", source: "upstream", status: 429, detail: "Too Many Requests" });
    expect(failure.diagnosis.code).toBeUndefined();
    expect(failure.diagnosis.text).toContain("上游");
    expect(failure.diagnosis.text).not.toContain("已有一路");
    // A JSON error with only a type still keeps that type for diagnosis.
    expect(diagnoseLiveRefusal({ status: 429, body: JSON.stringify({ error: { type: "rate_limit_error", message: "slow down" } }) })).toMatchObject({ category: "upstream_rate_limited", code: "rate_limit_error" });
  });

  it.each([
    [401, { error: "钥匙无效或不属于本服务", code: "invalid_key" }, "auth", "gateway", "invalid_key", "登录状态"],
    [403, { error: "套餐不含", code: "capability_not_in_plan" }, "permission", "gateway", "capability_not_in_plan", "权限"],
    [401, { error: { code: "invalid_api_key", message: "bad upstream key" } }, "auth", "upstream", "invalid_api_key", "不会自动重试"],
  ] as const)("HTTP %i %j is a configuration/auth error that is not retried", async (status, body, category, source, code, words) => {
    reply = { status, body: typeof body === "string" ? body : JSON.stringify(body) };
    const { error, elapsedMs } = await refusal();
    expect(elapsedMs).toBeLessThan(1000);
    const failure = error as LiveHandshakeError;
    expect(failure.diagnosis).toMatchObject({ category, source, status, code });
    expect(failure.diagnosis.text).toContain(words);
    expect(failure.diagnosis.text).not.toContain("已有一路");
    expect(failure.diagnosis.text).toMatch(/不会自动重试|请重新登录或检查密钥/);
    await pause(40);
    expect(requests).toHaveLength(1);
  });

  it.each([
    [502, JSON.stringify({ error: "上游实时语音不可达", code: "upstream_down" })],
    [503, JSON.stringify({ error: "gateway overloaded" })],
    [500, ""],
  ] as const)("HTTP %i is clearly a temporary unavailability and is not retried automatically", async (status, body) => {
    reply = { status, body };
    const { error, elapsedMs } = await refusal();
    expect(elapsedMs).toBeLessThan(1000);
    const failure = error as LiveHandshakeError;
    expect(failure.diagnosis.category).toBe("unavailable");
    expect(failure.diagnosis.status).toBe(status);
    expect(failure.diagnosis.text).toContain("暂时不可用");
    expect(failure.diagnosis.text).toContain("不会自动重试");
    expect(failure.diagnosis.text).not.toContain("已有一路");
    await pause(60);
    expect(requests).toHaveLength(1);
  });

  it("caps a huge refusal body, flags truncation, and still returns quickly", async () => {
    reply = { status: 503, headers: { "Retry-After": "1" }, body: "x".repeat(256 * 1024) };
    const { error, elapsedMs } = await refusal();
    expect(elapsedMs).toBeLessThan(1000);
    const failure = error as LiveHandshakeError;
    expect(failure.refusal.bodyTruncated).toBe(true);
    expect(Buffer.byteLength(failure.refusal.body)).toBe(LIVE_REFUSAL_MAX_BODY_BYTES);
    expect(failure.diagnosis).toMatchObject({ category: "unavailable", status: 503, retryAfter: 1 });
    expect(requests).toHaveLength(1);
  });
});

describe("the settings Test button (probeDomesticSession) uses the same immediate classified refusal", () => {
  it("returns a gateway_busy 429 in under a second with structured fields instead of blaming the account's existing call", async () => {
    reply = { status: 429, headers: { "Retry-After": "4" }, body: JSON.stringify({ error: "网关连接数已满", code: "gateway_busy" }) };
    const started = Date.now();
    const result = await probeDomesticSession(config(), { timeoutMs: 8_000 });
    const elapsedMs = Date.now() - started;
    expect(elapsedMs).toBeLessThan(1000);
    expect(result).toMatchObject({ ok: false, category: "gateway_busy", status: 429, code: "gateway_busy", source: "gateway", retryAfter: 4 });
    if (result.ok) throw new Error("probe should fail");
    expect(result.reason).toContain("繁忙");
    expect(result.reason).toContain("4 秒");
    expect(result.reason).not.toContain("已有一路");
    expect(requests).toHaveLength(1);
    await pause(40);
    expect(requests).toHaveLength(1);
  });

  it("returns an upstream 429 as upstream rate limiting, with code/status and without the account wording", async () => {
    reply = { status: 429, body: JSON.stringify({ error: { code: "rate_limit_exceeded", message: "Too many requests from upstream" } }) };
    const started = Date.now();
    const result = await probeDomesticSession(config("doubao-realtime"), { timeoutMs: 8_000 });
    const elapsedMs = Date.now() - started;
    expect(elapsedMs).toBeLessThan(1000);
    expect(result).toMatchObject({ ok: false, category: "upstream_rate_limited", status: 429, code: "rate_limit_exceeded", source: "upstream" });
    if (result.ok) throw new Error("probe should fail");
    expect(result.reason).toContain("上游");
    expect(result.reason).not.toContain("已有一路");
    expect(result.reason).not.toContain("该账号");
    expect(requests).toHaveLength(1);
  });

  it("returns the gateway's own too_many_sessions as the one-call limit, quickly, for a legacy MOSS probe too", async () => {
    reply = { status: 429, body: JSON.stringify({ error: "同时进行的通话已达上限", code: "too_many_sessions" }) };
    const started = Date.now();
    const result = await probeDomesticSession({ provider: "mengbot", endpoint: `ws://127.0.0.1:${port}/api/v1/realtime`, model: "moss-vl-realtime-1.0", key: "mb-gateway-key" }, { timeoutMs: 8_000 });
    expect(Date.now() - started).toBeLessThan(1000);
    expect(result).toMatchObject({ ok: false, category: "gateway_session_limit", status: 429, code: "too_many_sessions", source: "gateway" });
    if (result.ok) throw new Error("probe should fail");
    expect(result.reason).toContain("已有一路实时通话");
    expect(requests).toHaveLength(1);
  });
});
