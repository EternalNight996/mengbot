// Unified sign-out for the one MengBot account shown in the app. The API grant (mengbotAccount) and Cloud device grants
// (accounts) still have separate main-process tokens and cleanup; this only makes one click request both, independently,
// and reports exactly what was confirmed. It never touches credentials, exchanges tokens, or invents a Cloud session.
import type { AccountSwitchResult } from "../../electron/cloud-account.mjs";

export interface MengBotSignOutBridge {
  signOut?(): Promise<{ status?: string; warning?: string } | null | undefined>;
}

export interface ApiSignOutAttempt {
  attempted: boolean;
  /** True only when main confirmed the API account reached signed-out. */
  ok: boolean;
  /** e.g. revoke_failed: local sign-out succeeded, server-side revocation could not be confirmed. */
  warning?: string;
  error?: unknown;
}

export interface CloudSignOutAttempt {
  attempted: boolean;
  ok: boolean;
  result?: AccountSwitchResult;
  error?: unknown;
}

export interface UnifiedSignOutOutcome {
  api: ApiSignOutAttempt;
  cloud: CloudSignOutAttempt;
}

/**
 * Starts every requested sign-out before awaiting any of them, so a Cloud refusal or rejection can never prevent
 * `mengbotAccount.signOut()` from running (and vice versa). A rejected or unconfirmed attempt is reported as failed;
 * only a signed-out status from the API bridge counts as success.
 */
export async function signOutMengBotAccount({
  api,
  cloud,
}: {
  api?: MengBotSignOutBridge | null;
  /** Calls the existing Cloud accounts bridge for the active device account; omitted when no Cloud account is active. */
  cloud?: () => Promise<AccountSwitchResult>;
}): Promise<UnifiedSignOutOutcome> {
  const attemptApi = async (): Promise<ApiSignOutAttempt> => {
    if (api == null) return { attempted: false, ok: true };
    if (typeof api.signOut !== "function") return { attempted: true, ok: false, error: new Error("MengBot sign-out is unavailable") };
    try {
      const result = await api.signOut();
      if (result?.status !== "signed-out") return { attempted: true, ok: false, error: new Error("MengBot sign-out was not confirmed") };
      return { attempted: true, ok: true, ...(typeof result.warning === "string" && result.warning ? { warning: result.warning } : {}) };
    } catch (error) {
      return { attempted: true, ok: false, error };
    }
  };
  const attemptCloud = async (): Promise<CloudSignOutAttempt> => {
    if (!cloud) return { attempted: false, ok: true };
    try {
      const result = await cloud();
      if (!result || typeof result.outcome !== "string") return { attempted: true, ok: false, error: new Error("Cloud sign-out was not confirmed") };
      return { attempted: true, ok: result.outcome === "signed-out" || result.outcome === "switched", result };
    } catch (error) {
      return { attempted: true, ok: false, error };
    }
  };
  const [apiResult, cloudResult] = await Promise.all([attemptApi(), attemptCloud()]);
  return { api: apiResult, cloud: cloudResult };
}
