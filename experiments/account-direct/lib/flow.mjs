// The client half of the P1 device flow. It is transport-agnostic: fetch, sleep and now are injected so the
// same code runs in Electron's main process and in this repository's mock test without opening a browser.
import {
  ACCOUNT_TOKEN_PREFIX,
  DEFAULT_API_BASE,
  DEVICE_START_PATH,
  DEVICE_TOKEN_PATH,
  DeviceFlowError,
  classifyTokenResponse,
  normalizeStartResponse,
  normalizeTokenResponse,
  redactToken,
} from "./contract.mjs";

const DEFAULT_SLEEP = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function aborted(signal) {
  return Boolean(signal?.aborted);
}

function cancelled() {
  return new DeviceFlowError("cancelled", "已取消登录");
}

async function readBody(response) {
  const text = await response.text().catch(() => "");
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function requestJson({ fetchImpl, url, body, signal }) {
  let response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(body ?? {}),
      signal,
    });
  } catch (cause) {
    if (aborted(signal)) throw cancelled();
    throw new DeviceFlowError("network", "连不上账号服务，请检查网络后重试", { cause });
  }
  return { response, body: await readBody(response) };
}

/** Step 1: ask the gateway for a code the person approves in their browser. The device_code never leaves memory. */
export async function startDeviceGrant({
  apiBase = DEFAULT_API_BASE,
  fetchImpl = globalThis.fetch,
  signal,
  allowLoopback = false,
  deviceName,
} = {}) {
  if (aborted(signal)) throw cancelled();
  const name = typeof deviceName === "string" ? deviceName.trim().slice(0, 80) : "";
  const { response, body } = await requestJson({
    fetchImpl,
    url: new URL(DEVICE_START_PATH, apiBase).href,
    body: name ? { name } : {},
    signal,
  });
  if (!response.ok) {
    if (response.status === 429) {
      throw new DeviceFlowError("rate_limited", "请求太频繁，请稍后再试", { status: 429 });
    }
    if (response.status >= 500) {
      throw new DeviceFlowError("server_error", "账号服务暂时不可用", { status: response.status });
    }
    throw new DeviceFlowError("invalid_response", "账号服务没有返回设备授权", { status: response.status });
  }
  return normalizeStartResponse(body, { apiBase, allowLoopback });
}

/** Step 2: one poll. Pending is a normal answer, not an error. */
export async function pollDeviceGrant({
  apiBase = DEFAULT_API_BASE,
  deviceCode,
  fetchImpl = globalThis.fetch,
  signal,
  now = Date.now,
} = {}) {
  if (aborted(signal)) throw cancelled();
  if (typeof deviceCode !== "string" || !deviceCode) {
    throw new DeviceFlowError("invalid_request", "缺少设备码");
  }
  const { response, body } = await requestJson({
    fetchImpl,
    url: new URL(DEVICE_TOKEN_PATH, apiBase).href,
    body: { device_code: deviceCode },
    signal,
  });
  const classified = classifyTokenResponse({
    status: response.status,
    body,
    retryAfter: response.headers.get("retry-after"),
    now: now(),
  });
  if (classified.kind === "pending") return { status: "pending", interval: classified.interval ?? null };
  if (classified.kind === "rate_limited") {
    return { status: "rate_limited", retryAfterMs: classified.retryAfterMs };
  }
  return { status: "approved", ...normalizeTokenResponse(classified.payload) };
}

/**
 * The whole flow: start → announce the code to the UI/browser → poll at the gateway's interval until the
 * person approves, the grant expires, or the app cancels. Steps that cannot be retried (expired, denied,
 * consumed, revoked) end the flow immediately; only transient gateway/network failures back off.
 *
 * @param {{
 *   apiBase?: string,
 *   fetchImpl?: typeof fetch,
 *   sleep?: (ms: number) => Promise<unknown>,
 *   now?: () => number,
 *   signal?: AbortSignal,
 *   allowLoopback?: boolean,
 *   onCode?: (grant: { userCode: string, verificationUri: string, verificationUriComplete: string | null, expiresAt: string, interval: number }) => void,
 *   onPending?: (state: { attempts: number, expiresAt: string }) => void,
 *   onSlowDown?: (state: { waitMs: number }) => void,
 *   onPhase?: (phase: "waiting" | "approved") => void,
 *   maxConsecutiveTransientErrors?: number,
 * }} options
 */
export async function runDeviceFlow({
  apiBase = DEFAULT_API_BASE,
  fetchImpl = globalThis.fetch,
  sleep = DEFAULT_SLEEP,
  now = Date.now,
  signal,
  allowLoopback = false,
  deviceName,
  onCode = () => {},
  onPending = () => {},
  onSlowDown = () => {},
  onPhase = () => {},
  maxConsecutiveTransientErrors = 3,
} = {}) {
  const grant = await startDeviceGrant({ apiBase, fetchImpl, signal, allowLoopback, deviceName });
  const expiresAtMs = now() + grant.expiresIn * 1000;
  const expiresAt = new Date(expiresAtMs).toISOString();
  onCode({
    userCode: grant.userCode,
    verificationUri: grant.verificationUri,
    verificationUriComplete: grant.verificationUriComplete,
    expiresAt,
    interval: grant.interval,
  });
  onPhase("waiting");

  let waitMs = Math.max(50, Math.round(grant.interval * 1000));
  let attempts = 0;
  let transient = 0;

  for (;;) {
    const remaining = expiresAtMs - now();
    if (remaining <= 0) throw new DeviceFlowError("expired", "设备授权已过期，请重新登录");
    await sleep(Math.min(waitMs, remaining));
    if (aborted(signal)) throw cancelled();
    if (now() >= expiresAtMs) throw new DeviceFlowError("expired", "设备授权已过期，请重新登录");

    attempts += 1;
    let result;
    try {
      result = await pollDeviceGrant({ apiBase, deviceCode: grant.deviceCode, fetchImpl, signal, now });
    } catch (error) {
      if (error instanceof DeviceFlowError && (error.code === "server_error" || error.code === "network")) {
        transient += 1;
        if (transient > maxConsecutiveTransientErrors) {
          throw new DeviceFlowError(error.code, redactToken(error.message), { status: error.status, cause: error });
        }
        waitMs = Math.min(30_000, waitMs * 2);
        continue;
      }
      throw error;
    }

    transient = 0;
    if (result.status === "pending") {
      // P0 may change the interval for a later poll (its 202 carries `interval`); follow it.
      if (result.interval) waitMs = Math.max(50, Math.round(result.interval * 1000));
      onPending({ attempts, expiresAt });
      continue;
    }
    if (result.status === "rate_limited") {
      waitMs = Math.max(waitMs, result.retryAfterMs ?? 5_000);
      onSlowDown({ waitMs });
      continue;
    }
    if (result.status === "approved") {
      if (!result.token?.startsWith(ACCOUNT_TOKEN_PREFIX)) {
        throw new DeviceFlowError("invalid_response", "网关没有返回账号令牌");
      }
      onPhase("approved");
      return result;
    }
    throw new DeviceFlowError("invalid_response", "未知的设备授权状态");
  }
}

/**
 * Uses the token once to prove it works and to fill the settings card: model catalog + 梦币 balance.
 * A 401/403 is the one signal that matters for re-authorisation; everything else is "try again later".
 */
export async function fetchAccountSnapshot({
  apiBase = DEFAULT_API_BASE,
  token,
  fetchImpl = globalThis.fetch,
  signal,
} = {}) {
  if (typeof token !== "string" || !token.startsWith(ACCOUNT_TOKEN_PREFIX)) {
    return { status: "reauth-required", reason: "missing_token" };
  }
  const get = async (path) => {
    try {
      const response = await fetchImpl(new URL(path, apiBase).href, {
        method: "GET",
        headers: { accept: "application/json", authorization: `Bearer ${token}` },
        signal,
      });
      return { response, body: await readBody(response) };
    } catch (cause) {
      if (aborted(signal)) throw cancelled();
      return { response: null, body: null, cause };
    }
  };

  const modelsAnswer = await get("/v1/models");
  if (modelsAnswer.response?.status === 401 || modelsAnswer.response?.status === 403) {
    const body = modelsAnswer.body && typeof modelsAnswer.body === "object" ? modelsAnswer.body : {};
    const reason = typeof body.code === "string" ? body.code
      : typeof body.error === "string" && !/\s/.test(body.error) ? body.error : "unauthorized";
    return { status: "reauth-required", reason };
  }
  if (!modelsAnswer.response?.ok) {
    return { status: "unavailable", error: modelsAnswer.response ? `models:${modelsAnswer.response.status}` : "models:network" };
  }

  const usageAnswer = await get("/v1/entitlements");
  if (usageAnswer.response?.status === 401 || usageAnswer.response?.status === 403) {
    return { status: "reauth-required", reason: "unauthorized" };
  }
  const models = Array.isArray(modelsAnswer.body?.data)
    ? modelsAnswer.body.data.map((entry) => entry && typeof entry.id === "string" ? entry.id : null).filter(Boolean)
    : [];
  const usage = usageAnswer.response?.ok && usageAnswer.body && typeof usageAnswer.body === "object" ? usageAnswer.body : {};
  const balance = usage.balance && typeof usage.balance === "object" ? usage.balance : {};
  const dreamcoin = Number(balance.dreamcoin);
  const cny = Number(balance.cny);
  return {
    status: "ok",
    models,
    plan: typeof usage.plan === "string" ? usage.plan : null,
    caps: usage.caps && typeof usage.caps === "object" ? usage.caps : {},
    dreamcoin: Number.isFinite(dreamcoin) ? dreamcoin : null,
    cny: Number.isFinite(cny) ? cny : null,
  };
}
