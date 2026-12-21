// Wire shape of the apikey account usage calibration snapshot (server → renderer). No credential, email or gateway key id
// ever appears here: only sanitized, already-normalized usage rows and sync metadata.

export type ApikeyCalibrationStatus = "idle" | "connecting" | "ok" | "auth_failed" | "error" | "disabled";

export type ApikeyCalibrationErrorCode =
  | "not_connected"
  | "unsupported_credential"
  | "not_our_gateway"
  | "network"
  | "timeout"
  | "aborted"
  | "unauthorized"
  | "forbidden"
  | "rate_limited"
  | "server_error"
  | "http_error"
  | "bad_response";

/** One authoritative row from apikey's unified usage feed, narrowed to display-safe fields. */
export interface ApikeyCalibrationItem {
  /** Stable synthetic id for React keys and de-duplication across pages. */
  id: string;
  recordType: "chat" | "media";
  capability: string;
  model: string | null;
  status: string;
  statusCode: number | null;
  estimated: boolean;
  at: string;
  completedAtMs: number | null;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  durationMs: number;
  /** Media measure (pictures, requested seconds, characters…) or chat tokens; null when not reported. */
  quantity: number | null;
  unit: string | null;
  tier: string | null;
  unitPrice: number | null;
  /** Dreamcoin amounts: points are apikey's dreamcoins (1 point = ¥0.01), micro are 1e-4 point units. */
  pointsMicro: number;
  points: number;
  cny: number;
  chargedPointsMicro: number;
  chargedPoints: number;
  refundedPoints: number;
  duePoints: number | null;
  uncollectedPoints: number;
  estimatedPoints: number | null;
  taskId: string | null;
  eventKey: string | null;
  requestId: string | null;
}

/** Last-known-good state of the calibration. Memory is authoritative; disk only keeps sanitized rows of the last success. */
export interface ApikeyUsageSnapshot {
  status: ApikeyCalibrationStatus;
  source: "apikey";
  scope: "account";
  basis: string;
  /** Origin only, e.g. https://apikey.mengbot.com.cn — never a path, query, key or token. */
  accountOrigin: string | null;
  intervalMs: number;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  nextSyncAt: string | null;
  errorCode: ApikeyCalibrationErrorCode | null;
  errorMessage: string | null;
  items: ApikeyCalibrationItem[];
  total: number | null;
  counts: { chat: number; media: number } | null;
  hasMore: boolean;
  /** True only when every page of the account's recent feed was fetched (within the page cap) and nothing is missing. */
  complete: boolean;
  fetchedPages: number;
  /** True when the rows shown are an older success kept through a later failure (or loaded from the on-disk cache). */
  stale: boolean;
}
