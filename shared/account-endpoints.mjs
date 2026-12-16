// Unified MengBot account endpoints (2026-12-17 cutover).
//
// One place for every account / top-up / identity link the app shows a person.
// Defaults are the unified apikey services: the account centre lives in the
// console (apikey-admin), the OIDC issuer and account API live on apikey.
//
// Deployment overrides come from the environment (Node / server / Electron main).
// The web renderer gets the same values from /mb-account-config.js, which the
// server injects into index.html from its own environment, so a container can
// be repointed without rebuilding the bundle.

export const DEFAULT_ACCOUNT_CENTER_URL = "https://apikey-admin.mengbot.com.cn/account";
export const DEFAULT_OIDC_ISSUER = "https://apikey.mengbot.com.cn";
export const DEFAULT_ACCOUNT_API_BASE = "https://apikey.mengbot.com.cn";

/** The key the server uses to hand the public, non-secret endpoints to the renderer. */
export const ACCOUNT_ENDPOINTS_GLOBAL = "__MB_ACCOUNT_ENDPOINTS__";

/** Env names, in priority order. MB_* is the current name; OIDC_ISSUER is accepted for deployments that already set it. */
export const ACCOUNT_ENDPOINT_ENV = Object.freeze({
  accountCenter: ["MB_ACCOUNT_CENTER_URL"],
  recharge: ["MB_RECHARGE_URL", "MB_ACCOUNT_CENTER_URL"],
  oidcIssuer: ["MB_OIDC_ISSUER", "OIDC_ISSUER"],
  accountApiBase: ["MB_ACCOUNT_API_BASE", "MB_API_BASE"],
});

function firstEnv(env, names) {
  if (!env || typeof env !== "object") return "";
  for (const name of names) {
    const value = env[name];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

/** An https URL without credentials or a fragment; loopback http is allowed only for local development. */
export function cleanAccountUrl(value) {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!raw || raw.length > 2048) return null;
  let url;
  try { url = new URL(raw); } catch { return null; }
  if (url.username || url.password || url.hash) return null;
  const loopback = ["127.0.0.1", "localhost", "[::1]", "::1"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) return null;
  return (url.origin + url.pathname + url.search).replace(/\/+$/, "");
}

function truthy(value) {
  return typeof value === "string" && /^(1|true|yes|on)$/i.test(value.trim());
}

/** Resolve every public account endpoint from an environment object. Invalid overrides fall back to the unified defaults. */
export function accountEndpointsFromEnv(env = {}) {
  const accountCenter = cleanAccountUrl(firstEnv(env, ACCOUNT_ENDPOINT_ENV.accountCenter)) ?? DEFAULT_ACCOUNT_CENTER_URL;
  const recharge = cleanAccountUrl(firstEnv(env, ACCOUNT_ENDPOINT_ENV.recharge)) ?? accountCenter;
  const oidcIssuer = cleanAccountUrl(firstEnv(env, ACCOUNT_ENDPOINT_ENV.oidcIssuer)) ?? DEFAULT_OIDC_ISSUER;
  const accountApiBase = cleanAccountUrl(firstEnv(env, ACCOUNT_ENDPOINT_ENV.accountApiBase)) ?? DEFAULT_ACCOUNT_API_BASE;
  return Object.freeze({
    accountCenter,
    recharge,
    oidcIssuer,
    accountApiBase,
    // Legacy recurring paywalls are closed after the cutover: balance is topped up in the account centre.
    subscriptionEnabled: truthy(typeof env.MB_SUBSCRIBE_ENABLED === "string" ? env.MB_SUBSCRIBE_ENABLED : ""),
  });
}

function injectedConfig() {
  const injected = typeof globalThis !== "undefined" ? globalThis[ACCOUNT_ENDPOINTS_GLOBAL] : undefined;
  if (!injected || typeof injected !== "object") return null;
  const defaults = accountEndpointsFromEnv({});
  return Object.freeze({
    accountCenter: cleanAccountUrl(injected.accountCenter) ?? defaults.accountCenter,
    recharge: cleanAccountUrl(injected.recharge) ?? cleanAccountUrl(injected.accountCenter) ?? defaults.recharge,
    oidcIssuer: cleanAccountUrl(injected.oidcIssuer) ?? defaults.oidcIssuer,
    accountApiBase: cleanAccountUrl(injected.accountApiBase) ?? defaults.accountApiBase,
    subscriptionEnabled: injected.subscriptionEnabled === true,
  });
}

function processEnv() {
  return typeof process !== "undefined" && process && process.env ? process.env : {};
}

/** The endpoints in force: an explicit env object, else the server-injected renderer config, else this process's environment. */
export function accountEndpoints(env) {
  if (env !== undefined) return accountEndpointsFromEnv(env);
  return injectedConfig() ?? accountEndpointsFromEnv(processEnv());
}

/** Where a person signs in, tops up and manages keys and devices. */
export function accountCenterUrl(env) {
  return accountEndpoints(env).accountCenter;
}

/** Where a person tops up dreamcoin / adds balance (the account centre wallet). */
export function rechargeUrl(env) {
  return accountEndpoints(env).recharge;
}

/** The OIDC issuer the unified account service publishes. */
export function oidcIssuerUrl(env) {
  return accountEndpoints(env).oidcIssuer;
}

/** The unified account API origin (device grants, account snapshots). */
export function accountApiBase(env) {
  return accountEndpoints(env).accountApiBase;
}

/** Legacy recurring subscription paywall. Closed by default after the cutover. */
export function subscriptionEnabled(env) {
  return accountEndpoints(env).subscriptionEnabled;
}

/** The body of /mb-account-config.js: public endpoints only, never a secret. */
export function accountConfigScript(env = {}) {
  return `window.${ACCOUNT_ENDPOINTS_GLOBAL} = Object.freeze(${JSON.stringify(accountEndpointsFromEnv(env))});\n`;
}
