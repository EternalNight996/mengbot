/** The unified account / billing endpoints shown to a person. */
export interface AccountEndpoints {
  /** Sign-in, top-up, keys and devices: https://apikey-admin.mengbot.com.cn/account by default. */
  accountCenter: string;
  /** Top-up destination; defaults to the account centre unless MB_RECHARGE_URL overrides it. */
  recharge: string;
  /** OIDC issuer: https://apikey.mengbot.com.cn by default. */
  oidcIssuer: string;
  /** Unified account API origin used for device grants. */
  accountApiBase: string;
  /** Legacy recurring paywall; false unless MB_SUBSCRIBE_ENABLED opts back in. */
  subscriptionEnabled: boolean;
}
export type AccountEndpointEnv = Record<string, string | undefined>;
export const DEFAULT_ACCOUNT_CENTER_URL: string;
export const DEFAULT_OIDC_ISSUER: string;
export const DEFAULT_ACCOUNT_API_BASE: string;
export const ACCOUNT_ENDPOINTS_GLOBAL: string;
export const ACCOUNT_ENDPOINT_ENV: Readonly<Record<keyof Omit<AccountEndpoints, "subscriptionEnabled">, readonly string[]>>;
export function cleanAccountUrl(value: unknown): string | null;
export function accountEndpointsFromEnv(env?: AccountEndpointEnv): AccountEndpoints;
export function accountEndpoints(env?: AccountEndpointEnv): AccountEndpoints;
export function accountCenterUrl(env?: AccountEndpointEnv): string;
export function rechargeUrl(env?: AccountEndpointEnv): string;
export function oidcIssuerUrl(env?: AccountEndpointEnv): string;
export function accountApiBase(env?: AccountEndpointEnv): string;
export function subscriptionEnabled(env?: AccountEndpointEnv): boolean;
export function accountConfigScript(env?: AccountEndpointEnv): string;
