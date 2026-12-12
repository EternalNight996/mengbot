// The main-process owner of the person's MengBot account: one device grant at a time, the token in the OS credential
// store, and a renderer-facing state that never contains the token or the device_code.
//
// Everything network-facing is injected so the coordinator can be tested without Electron: `saveToken` / `clearToken`
// are the only writers of `mengbotAccountToken`, and `patchConfig` talks to the local server. A renderer sees only
// `status`, the person's own email/id, the user_code while waiting, models, plan and 梦币 balance.

import {
  DeviceFlowError,
  DEFAULT_API_BASE,
  fetchAccountSnapshot,
  maskToken,
  redactToken,
  revokeDeviceToken,
  runDeviceFlow,
} from "../shared/account-device.mjs";

const DEFAULT_REFRESH_MS = 60_000;
const MIN_REFRESH_MS = 15_000;

const publicError = (error) => {
  if (error instanceof DeviceFlowError) return { code: error.code, message: redactToken(error.message) };
  const message = error instanceof Error ? redactToken(error.message).slice(0, 300) : "账号服务暂时不可用";
  return { code: "server_error", message };
};

/** @typedef {{
 *   status: "signed-out" | "waiting" | "connected" | "reauth-required" | "error",
 *   userCode?: string, verificationUri?: string, verificationUriComplete?: string | null, expiresAt?: string, interval?: number,
 *   email?: string | null, userId?: string | null, plan?: string | null, dreamcoin?: number | null, cny?: number | null,
 *   models?: string[], defaultModel?: string | null, checking?: boolean, stale?: boolean,
 *   reason?: string, message?: string, warning?: string
 * }} AccountState */

/**
 * @param {{
 *   fetchImpl?: typeof fetch,
 *   sleep?: (ms: number) => Promise<unknown>,
 *   now?: () => number,
 *   apiBase?: string,
 *   allowLoopback?: boolean,
 *   deviceName?: string,
 *   token?: () => string | null,
 *   readMeta?: () => Record<string, unknown> | null | undefined,
 *   readConfig?: () => Record<string, unknown>,
 *   saveToken: (token: string) => Promise<unknown>,
 *   clearToken: () => Promise<unknown>,
 *   patchConfig: (patch: Record<string, unknown>) => Promise<unknown>,
 *   openExternal?: (url: string) => Promise<unknown> | unknown,
 *   emit?: (state: AccountState) => void,
 *   log?: (line: string) => void,
 *   refreshEveryMs?: number,
 * }} options
 */
export function createMengbotAccount(options) {
  const now = options.now ?? Date.now;
  const apiBase = (options.apiBase ?? DEFAULT_API_BASE).replace(/\/+$/, "");
  const gatewayBase = /\/v1$/.test(apiBase) ? apiBase : `${apiBase}/v1`;
  const log = options.log ?? (() => {});
  const emit = options.emit ?? (() => {});
  const refreshEveryMs = options.refreshEveryMs ?? DEFAULT_REFRESH_MS;
  const tokenOf = () => {
    const value = options.token?.();
    return typeof value === "string" && value.startsWith("mb_acct_") ? value : null;
  };

  /** @type {AccountState | null} */
  let waiting = null;
  /** @type {AccountState | null} */
  let cached = null;
  /** The last state this coordinator chose (error, reauth, connected, signed-out); `state()` prefers it over metadata. */
  /** @type {AccountState | null} */
  let override = null;
  let lastRefreshAt = 0;
  let inflightRefresh = null;
  let controller = null;
  /** Where cancel returns to when the flow was started from a connected/reauth state. */
  /** @type {AccountState | null} */
  let stableBeforeWaiting = null;
  let signingOut = false;

  function metaState() {
    const meta = options.readMeta?.() ?? null;
    const token = tokenOf();
    const email = typeof meta?.email === "string" ? meta.email : null;
    const userId = typeof meta?.userId === "string" ? meta.userId : null;
    if (token) {
      return { ...(cached ?? {}), status: /** @type {const} */ ("connected"), email, userId, checking: false };
    }
    if (meta && meta.connected === true) {
      return { status: /** @type {const} */ ("reauth-required"), email, userId, reason: "missing_token", message: "登录已过期，请重新授权" };
    }
    return { status: /** @type {const} */ ("signed-out"), email, userId };
  }

  function state() {
    if (waiting) return { ...waiting };
    if (signingOut) return { status: "signed-out" };
    return override ? { ...override } : { ...metaState() };
  }

  function publish(stateValue = state()) {
    if (stateValue.status !== "waiting") override = { ...stateValue };
    emit(stateValue);
    return stateValue;
  }

  function connectedFrom(snapshot, base = {}) {
    return {
      ...base,
      status: /** @type {const} */ ("connected"),
      plan: snapshot.plan ?? null,
      dreamcoin: snapshot.dreamcoin ?? null,
      cny: snapshot.cny ?? null,
      requests: Number.isFinite(snapshot.requests) ? snapshot.requests : null,
      models: Array.isArray(snapshot.models) ? snapshot.models : [],
      defaultModel: snapshot.defaultModel ?? null,
      checking: false,
      ...(snapshot.status === "unavailable" ? { stale: true } : {}),
    };
  }

  async function syncConfig({ token, user, defaultModel }) {
    const cfg = options.readConfig?.() ?? {};
    const selection = cfg.defaultModelSelection && typeof cfg.defaultModelSelection === "object"
      ? cfg.defaultModelSelection
      : null;
    const patch = {
      mengbotAccount: {
        connected: true,
        ...(user?.id ? { userId: user.id } : {}),
        ...(user?.email ? { email: user.email } : {}),
        baseUrl: gatewayBase,
        connectedAt: now(),
        ...(defaultModel ? { defaultModel } : {}),
        // Transient: the local server moves it into MB_ACCOUNT_TOKEN and never writes it to config.json.
        ...(token ? { token } : {}),
      },
      instances: {
        mengbotAccount: {
          driver: "openai-compat",
          displayName: "MengBot \u8d26\u53f7",
          access: "api",
          enabled: true,
          config: { url: gatewayBase, apiKeyEnv: "MB_ACCOUNT_TOKEN", exclusiveKeyEnv: true },
        },
      },
      ...(defaultModel && !selection
        ? { defaultModelSelection: { instanceId: "mengbotAccount", model: defaultModel } }
        : {}),
    };
    return options.patchConfig(patch);
  }

  async function disableConfig(token = "" /** clears MB_ACCOUNT_TOKEN */) {
    const cfg = options.readConfig?.() ?? {};
    const instances = cfg.instances && typeof cfg.instances === "object" ? { ...cfg.instances } : {};
    if (instances.mengbotAccount && typeof instances.mengbotAccount === "object") {
      instances.mengbotAccount = { ...instances.mengbotAccount, enabled: false };
    }
    return options.patchConfig({
      mengbotAccount: { connected: false, baseUrl: gatewayBase, token },
      ...(instances.mengbotAccount ? { instances: { mengbotAccount: instances.mengbotAccount } } : {}),
    });
  }

  async function fetchSnapshot(token) {
    return fetchAccountSnapshot({ apiBase, token, fetchImpl: options.fetchImpl });
  }

  async function refresh({ force = false } = {}) {
    const token = tokenOf();
    if (!token) {
      cached = null;
      return publish(metaState());
    }
    if (!force && now() - lastRefreshAt < MIN_REFRESH_MS) return publish(state());
    if (inflightRefresh) return inflightRefresh;
    const base = metaState();
    publish({ ...base, status: "connected", checking: true });
    inflightRefresh = (async () => {
      try {
        const snapshot = await fetchSnapshot(token);
        if (snapshot.status === "reauth-required") {
          await options.clearToken().catch(() => {});
          cached = null;
          return publish({ status: "reauth-required", email: base.email ?? null, userId: base.userId ?? null,
            reason: snapshot.reason ?? "unauthorized", message: "登录已过期，请重新授权" });
        }
        lastRefreshAt = now();
        cached = connectedFrom(snapshot, { email: base.email ?? null, userId: base.userId ?? null });
        return publish(cached);
      } catch (error) {
        const body = publicError(error);
        return publish({ ...base, status: "connected", checking: false, stale: true, message: body.message });
      } finally {
        inflightRefresh = null;
      }
    })();
    return inflightRefresh;
  }

  async function connect() {
    if (waiting) return state();
    if (signingOut) throw new DeviceFlowError("invalid_request", "正在退出登录，请稍后再试");
    if (options.canStoreToken && !options.canStoreToken()) {
      return publish({
        status: "error",
        code: "keyring_unavailable",
        message: "系统凭据库不可用（Linux 需要安装 keyring），所以没有保存账号令牌。",
      });
    }
    stableBeforeWaiting = state();
    override = null;
    controller = new AbortController();
    const startedAt = now();
    waiting = { status: "waiting", checking: true };
    publish(waiting);
    try {
      const approved = await runDeviceFlow({
        apiBase,
        fetchImpl: options.fetchImpl,
        sleep: options.sleep,
        now,
        signal: controller.signal,
        allowLoopback: options.allowLoopback === true,
        verificationHosts: options.verificationHosts ?? [],
        deviceName: options.deviceName,
        onCode: (grant) => {
          waiting = {
            status: "waiting",
            userCode: grant.userCode,
            verificationUri: grant.verificationUri,
            verificationUriComplete: grant.verificationUriComplete,
            expiresAt: grant.expiresAt,
            interval: grant.interval,
            checking: false,
          };
          publish(waiting);
          const target = grant.verificationUriComplete ?? grant.verificationUri;
          try { void options.openExternal?.(target); } catch { /* the code stays on screen to type by hand */ }
        },
      });
      // The flow is over; the token is the only thing that matters from here.
      waiting = null;
      await options.saveToken(approved.token);
      let snapshot;
      try {
        snapshot = await fetchSnapshot(approved.token);
        if (snapshot.status === "reauth-required") {
          throw new DeviceFlowError("revoked", "授权刚完成就被拒绝了，请重新登录");
        }
        await syncConfig({ token: approved.token, user: approved.user, defaultModel: snapshot.defaultModel });
      } catch (error) {
        // Do not leave a token behind for a connection the local server never learned about.
        await options.clearToken().catch(() => {});
        throw error;
      }
      lastRefreshAt = now();
      cached = connectedFrom(snapshot, { email: approved.user?.email ?? null, userId: approved.user?.id ?? null });
      log(`account connected as ${maskToken(approved.token)} (${Math.round((now() - startedAt) / 1000)}s)`);
      return publish(cached);
    } catch (error) {
      waiting = null;
      const body = publicError(error);
      log(`account connect ended ${body.code}: ${body.message}`);
      if (body.code === "cancelled") return publish(stableBeforeWaiting ?? metaState());
      return publish({ status: "error", code: body.code, message: body.message, email: stableBeforeWaiting?.email ?? null });
    } finally {
      controller = null;
      waiting = null;
    }
  }

  function cancel() {
    const resume = stableBeforeWaiting;
    controller?.abort();
    controller = null;
    waiting = null;
    return publish(resume ?? metaState());
  }

  async function signOut() {
    if (signingOut) return state();
    signingOut = true;
    const token = tokenOf();
    cached = null;
    waiting = null;
    controller?.abort();
    controller = null;
    try {
      await options.clearToken();
    } finally {
      await disableConfig("").catch((error) => log(`account config could not be cleared: ${error?.message ?? error}`));
    }
    publish({ status: "signed-out" });
    let warning;
    if (token) {
      // Local sign-out already happened; revocation is best effort and must never block it.
      try {
        const revoked = await revokeDeviceToken({ apiBase, token, fetchImpl: options.fetchImpl });
        if (!revoked.ok) warning = "revoke_failed";
      } catch {
        warning = "revoke_failed";
      }
    }
    signingOut = false;
    return publish({ status: "signed-out", ...(warning ? { warning } : {}) });
  }

  function close() {
    controller?.abort();
    controller = null;
  }

  return {
    state,
    connect,
    cancel,
    signOut,
    refresh,
    close,
    /** Tests/diagnostics only: never includes the token. */
    debug: () => ({ status: state().status, token: maskToken(tokenOf() ?? ""), refreshEveryMs }),
  };
}
