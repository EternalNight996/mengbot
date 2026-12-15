// The words a failed AI connection check shows a reader. The server writes one plain English sentence per cause
// (server/engine/engine-check.ts), which English pages keep as it is; Chinese pages get the same cause in their own
// language, without the provider's raw internals, environment variable names or secrets. The raw error stays on
// `tested.error` / `check.error` for diagnostics.
import { activeLocale, t } from "./i18n";

/** Chinese packs carry the localized check reasons; every other language keeps the server's English sentence. */
function localizesCheckErrors(locale: string): boolean {
  return /^zh(?:-|$)/i.test(locale);
}

function clean(value: string | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

function shownName(captured: string | undefined, hint: string | undefined): string {
  const capturedName = clean(captured);
  if (capturedName && capturedName.length <= 80) return capturedName;
  return clean(hint) || "AI";
}

const INVALID_KEY = /\binvalid[ _-]?api[ _-]?key\b|\bapi[ _-]?key\b.{0,40}\b(?:invalid|expired|incorrect|revoked)\b/i;
const MISSING_KEY = /\bno api key\b|\bmissing api key\b|\bapi[ _-]?key\b.{0,40}\b(?:missing|required|not (?:set|configured|found|provided))\b|\b(?:DEEPSEEK|[A-Z][A-Z0-9]*)_API_KEY\b/i;
const SIGNED_OUT = /\bnot logged in\b|please run \/login|\blogin required\b|\bnot signed in\b|\bsign in again\b|\bunauthori[sz]ed\b|\bauthentication (?:failed|required|error)\b|\binvalid (?:token|credentials)\b|\bexpired (?:token|session|credentials)\b|\b401\b/i;
const OUT_OF_CREDITS = /\b402\b|\bpayment required\b|\bout of credits?\b|\binsufficient (?:account )?(?:funds|balance|credits?|quota)\b|\b(?:credit|account) balance is too low\b|\bno credits? (?:left|remaining)\b|\bused all (?:available |of (?:your|its) )?credits\b|\binsufficient_quota\b/i;
const RATE_LIMIT = /\b429\b|\brate[ _-]?limit(?:ed|ing)?\b|\btoo many requests\b/i;
const USAGE_LIMIT = /\busage[ _-]?limit\b|\busage_limit\b|\blimit (?:has been )?reached\b|\breached (?:your|the|its) .{0,30}\blimit\b|\b(?:daily|monthly|weekly|hourly) limit\b|\bquota (?:exceeded|exhausted|used up)\b|\bexceeded (?:your|the) (?:quota|limit)\b/i;
const OVERLOADED = /\b529\b|\boverloaded\b|\bover capacity\b/i;
const TIMED_OUT = /\btimed? ?out\b|\btimeout\b|\bdeadline exceeded\b|\b(?:took|taking) too long\b/i;
const NETWORK = /\bECONNREFUSED\b|\bENOTFOUND\b|\bECONNRESET\b|\bEHOSTUNREACH\b|fetch failed|network error|network is unreachable|socket hang up|connection refused|failed to fetch|getaddrinfo/i;
const SERVER_PROBLEM = /\b50[0234]\b|\binternal server error\b|\bbad gateway\b|\bservice unavailable\b|\bgateway timeout\b|\btemporarily unavailable\b|\bserver error\b/i;
const REQUEST_REFUSED = /\b40[03]\b|\bbad request\b|\binvalid request\b|\bforbidden\b/i;
const EMPTY_REPLY = /\bempty (?:response|reply|answer|body)\b|\breturned nothing\b/i;
const NO_REPLY = /\b(?:did not|didn't|does not|doesn't) (?:answer|respond|reply)\b|\bno response\b/i;

/** The localized cause for an error's own words, or null when they are none of the known kinds. */
function causeText(text: string, nameHint?: string): string | null {
  const name = clean(nameHint) || (/deepseek harness/i.test(text) ? "DeepSeek Harness" : "AI");
  if (INVALID_KEY.test(text)) return t("engineError.invalidApiKey", { name });
  if (MISSING_KEY.test(text)) return t("engineError.missingApiKey", { name });
  if (SIGNED_OUT.test(text)) return t("engineError.signedOut", { name });
  if (OUT_OF_CREDITS.test(text)) return t("engineError.credits", { name });
  if (RATE_LIMIT.test(text)) return t("engineError.rateLimit", { name });
  if (USAGE_LIMIT.test(text)) return t("engineError.usageLimit", { name });
  if (OVERLOADED.test(text)) return t("engineError.overloaded", { name });
  if (TIMED_OUT.test(text)) return t("engineError.timeoutUnknown", { name });
  if (NETWORK.test(text)) return t("engineError.network", { name });
  if (SERVER_PROBLEM.test(text)) return t("engineError.server", { name });
  if (REQUEST_REFUSED.test(text)) return t("engineError.requestRefused", { name });
  if (EMPTY_REPLY.test(text)) return t("engineError.empty", { name });
  if (NO_REPLY.test(text)) return t("engineError.noReply", { name });
  return null;
}

function chineseCheckError(raw: string, nameHint?: string): string {
  const said = clean(raw);
  const nameOf = (captured: string | undefined) => shownName(captured, nameHint);
  let match = /^(.+?) isn['’]t signed in on this computer anymore\. Sign in again, then check again\.?$/.exec(said);
  if (match) return t("engineError.signedOut", { name: nameOf(match[1]) });
  match = /^(.+?) didn['’]t answer within (\d+) seconds?\.?$/.exec(said);
  if (match) return t("engineError.timeout", { name: nameOf(match[1]), seconds: match[2]! });
  match = /^(.+?) answered with nothing\. Check again in a minute\.?$/.exec(said);
  if (match) return t("engineError.empty", { name: nameOf(match[1]) });
  match = /^(.+?) didn['’]t answer\. Check again in a minute\.?$/.exec(said);
  if (match) return t("engineError.noReply", { name: nameOf(match[1]) });
  // engineFailureMessage (server/drivers/engine-errors.ts) keeps its provider reason in parentheses; the Chinese
  // sentence names the cause without repeating that raw English detail.
  match = /^Your (.+?) account is out of credits\b/.exec(said);
  if (match) return t("engineError.credits", { name: nameOf(match[1]) });
  match = /^This (.+?) account has reached its usage limit\b/.exec(said);
  if (match) return t("engineError.usageLimit", { name: nameOf(match[1]) });
  match = /^(.+?) hit a rate limit\b/.exec(said);
  if (match) return t("engineError.rateLimit", { name: nameOf(match[1]) });
  match = /^(.+?) is overloaded right now\b/.exec(said);
  if (match) return t("engineError.overloaded", { name: nameOf(match[1]) });
  match = /^(.+?) had a temporary server problem\b/.exec(said);
  if (match) return t("engineError.server", { name: nameOf(match[1]) });
  match = /^(.+?) refused this turn as an invalid request because the input schema of\b/.exec(said);
  if (match) return t("engineError.toolSchema", { name: nameOf(match[1]) });
  match = /^(.+?) refused this turn because this model takes at most\b/.exec(said);
  if (match) return t("engineError.toolCount", { name: nameOf(match[1]) });
  match = /^(.+?) stopped with an error\b/.exec(said);
  if (match) return t("engineError.refused", { name: nameOf(match[1]) });
  // The raw reason behind "X couldn't answer: …": a known cause in plain Chinese, never the raw English itself.
  match = /^(.+?) couldn['’]t answer:\s*([\s\S]*)$/.exec(said);
  if (match) {
    const name = nameOf(match[1]);
    return causeText(match[2]!, name) ?? t("engineError.unknown", { name });
  }
  const cause = causeText(said, nameHint);
  if (cause) return cause;
  // A reason that is already Chinese is the reader's own language; leave it as it is.
  if (/[\u3400-\u9fff]/.test(said)) return raw;
  return t("engineError.unknown", { name: shownName(undefined, nameHint) });
}

/**
 * A connection-check error as the current language should show it.
 *
 * @param raw - the error text a check returned (`tested.error`, `pill.error`, `check.error`). It is never modified.
 * @param name - the AI's display name, used when the raw error does not carry one itself.
 * @returns the original `raw` in English and other non-Chinese locales; in Chinese locales, a plain Chinese
 *   explanation for known causes (missing or invalid key, signed out, credits, limits, overload, timeout, empty
 *   reply, network, tool schema/count, refusal) and a generic Chinese fallback for anything else. Raw diagnostics,
 *   environment variable names and secrets are never repeated in that fallback.
 *
 * @example
 * engineErrorText("Claude didn't answer within 90 seconds.", "Claude")
 * // zh: "Claude 在 90 秒内没有回应。请过一分钟再检查一次。"
 */
export function engineErrorText(raw: string | null | undefined, name?: string): string {
  if (!raw) return raw ?? "";
  if (!localizesCheckErrors(activeLocale())) return raw;
  return chineseCheckError(raw, name);
}
