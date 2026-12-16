// mengbot://auth/complete is only a signal that the browser finished device authorization. It never carries a token,
// code or any other value: the desktop's own device polling receives the grant. Accept the one canonical spelling and
// nothing else, so query strings, fragments, credentials, ports, case variants and extra text are all ignored.
export const AUTH_COMPLETE_LINK = "mengbot://auth/complete";

/** True only for the exact canonical action link. */
export function isAuthCompleteLink(value) {
  return value === AUTH_COMPLETE_LINK;
}

/**
 * Removes every exact action link from an argument list, leaving all platform flags and other links untouched.
 * @param {string[]} argv launch arguments, mutated in place so a later relaunch does not replay the action
 * @returns {boolean} whether at least one action link was found
 */
export function takeAuthCompleteLink(argv) {
  if (!Array.isArray(argv)) return false;
  let found = false;
  // Relaunch reuses process.argv: consume only this one-shot action, leaving flags and other links untouched.
  for (let index = argv.length - 1; index >= 0; index--) {
    if (!isAuthCompleteLink(argv[index])) continue;
    argv.splice(index, 1);
    found = true;
  }
  return found;
}

/**
 * Coalesces auth-return signals into one bring-to-front each. Signals that arrive before the app is ready, or while
 * bringToFront reports that no window exists yet, stay pending and run later through ready() or pump().
 * @param {{ bringToFront: () => boolean }} deps returns true after restoring/showing/focusing a window, false if none exists yet
 */
export function createAuthReturn({ bringToFront } = {}) {
  if (typeof bringToFront !== "function") throw new TypeError("bringToFront is required");
  let ready = false;
  let pending = false;
  let delivering = false;
  function deliver() {
    if (!ready || !pending || delivering) return false;
    pending = false;
    delivering = true;
    let brought = false;
    try {
      brought = bringToFront() === true;
    } catch {
      // A broken window helper must not crash the second-instance/open-url handler or replay the signal forever.
      brought = false;
      delivering = false;
      return false;
    }
    delivering = false;
    if (!brought) {
      pending = true;
      return false;
    }
    return true;
  }
  function signal() {
    pending = true;
    deliver();
    return true;
  }
  return {
    /** macOS open-url: true only for the exact action link, which is handled even while pending. */
    fromUrl: url => (isAuthCompleteLink(url) ? signal() : false),
    /** Windows/Linux launch arguments and second-instance: consumes the action links and reports whether any existed. */
    fromCommandLine(argv) {
      return takeAuthCompleteLink(argv) ? signal() : false;
    },
    /** The app's link plumbing is ready; delivers a held signal once. */
    ready() {
      ready = true;
      return deliver();
    },
    /** Retry a signal held because no window existed yet. */
    pump: deliver,
    /** Whether a recognized signal is still waiting to bring a window forward. */
    pending: () => pending,
  };
}
