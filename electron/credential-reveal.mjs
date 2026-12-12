// Reads a saved API key back to the person at this computer, and only after they prove they own the Cloud account.
// Security: the value comes from the OS-encrypted store main already holds and is returned once — never logged, cached,
// written or sent anywhere; the password is checked against the Cloud's own sign-in endpoint (no second account system),
// and the throwaway session that check opens is revoked at once so it is never left usable.

export const REVEAL_ATTEMPTS = 5;
export const REVEAL_ATTEMPT_WINDOW_MS = 10 * 60 * 1000;
export const REVEAL_TIMEOUT_MS = 15 * 1000;

const WORDS = {
  "cloud-sign-in": "Sign in to MengBot Cloud before viewing a saved key.",
  "not-stored": "This key is not saved on this computer. Save it again, then view it.",
  "cloud-unreachable": "MengBot Cloud could not be reached. Try again in a moment.",
  "too-many": "Too many attempts. Try again in a few minutes.",
  "wrong-password": "That password was not accepted. If this Cloud account has no password yet, set one on the Cloud website first.",
};

/** A readable reason the page shows; the code says which part of the check failed. */
export function revealFailure(code) {
  return Object.assign(new Error(WORDS[code] ?? "A saved key could not be shown."), { code });
}

/**
 * @param {{ names: () => string[], credentials: () => Record<string, string>, cloudOrigin: () => string,
 *   signedInEmail: () => Promise<string | null>, fetchImpl?: typeof fetch, now?: () => number }} deps
 *   Every getter is read per request, so a sign-out, a moved Cloud or a deleted key withdraws access at once.
 */
export function createCredentialReveal({ names, credentials, cloudOrigin, signedInEmail, fetchImpl = globalThis.fetch, now = () => Date.now() }) {
  const failures = [];
  const blocked = () => {
    const at = now();
    while (failures.length && at - failures[0] >= REVEAL_ATTEMPT_WINDOW_MS) failures.shift();
    return failures.length >= REVEAL_ATTEMPTS;
  };
  const refuse = (code) => {
    failures.push(now());
    return revealFailure(code);
  };

  /** The Cloud's own sign-in check: one account, one password, and the session it hands out is revoked here. */
  const passwordAccepted = async (email, password) => {
    let response;
    try {
      response = await fetchImpl(cloudOrigin() + "/api/auth/login", {
        method: "POST",
        redirect: "error",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
        signal: AbortSignal.timeout(REVEAL_TIMEOUT_MS),
      });
    } catch {
      throw refuse("cloud-unreachable");
    }
    const body = await response.json().catch(() => null);
    if (response.status === 429) throw refuse("too-many");
    if (!response.ok) throw refuse(response.status === 401 || response.status === 403 ? "wrong-password" : "cloud-unreachable");
    const token = typeof body?.token === "string" ? body.token : null;
    if (token) {
      void fetchImpl(cloudOrigin() + "/api/auth/logout", {
        method: "POST", redirect: "error", headers: { authorization: "Bearer " + token }, signal: AbortSignal.timeout(REVEAL_TIMEOUT_MS),
      }).catch(() => {});
    }
  };

  return async function reveal(name, password) {
    if (!names().includes(name)) throw new Error("That credential cannot be shown.");
    if (blocked()) throw revealFailure("too-many");
    const email = await signedInEmail();
    if (!email) throw revealFailure("cloud-sign-in");
    if (typeof password !== "string" || !password) throw revealFailure("wrong-password");
    await passwordAccepted(email, password);
    const value = credentials()?.[name];
    if (typeof value !== "string" || !value) throw revealFailure("not-stored");
    return value;
  };
}
