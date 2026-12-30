// Embedded cua-driver host construction.
//
// By default cua-driver draws its own decorative "agent cursor" overlay (a small animated pointer with a session
// badge) on top of the desktop while a bot works. That overlay is NOT the system pointer, and people read it as a
// tiny fake mouse. Drivers shipped with a --no-overlay option should not draw it at all: the desktop then keeps the
// person's own native OS pointer at its native size and arrow shape. cua-driver 0.82.1 exposes that switch to hosts
// as EmbeddedCuaDriverHost.withOptions({ noOverlay: true }), which passes --no-overlay to the daemon the host owns.
// Older SDKs without withOptions keep their previous positional constructor.

/**
 * Builds the embedded CUA host for this process. Never throws for a missing option on an older SDK: only a module
 * without an embedded host constructor is refused.
 *
 * @param {any} sdk module namespace from @trycua/cua-driver/embedded or the packaged cua-sdk bundle
 * @param {string} binaryPath the cua-driver executable to embed
 * @param {string} hostBundleId advisory host bundle id passed to the daemon
 * @returns {any} an EmbeddedCuaDriverHostLike ready for .start({ signal })
 */
export function createEmbeddedHost(sdk, binaryPath, hostBundleId) {
  const Host = sdk?.EmbeddedCuaDriverHost;
  if (typeof Host !== "function") throw new TypeError("cua-driver embedded host is unavailable");
  const Options = sdk.EmbeddedDriverHostOptions;
  if (typeof Host.withOptions !== "function" || typeof Options?.new !== "function") return new Host(binaryPath, hostBundleId);
  return Host.withOptions(Options.new({
    binaryPath,
    hostBundleId,
    // Nothing but the overlay default changes: the same standard-mode host the constructor builds, without the drawn cursor.
    approveCapabilityManifest: false,
    dangerouslyBypassApprovals: false,
    // The SDK starts the daemon with a cleared environment and re-adds only allowlisted names. Pass the opt-out as an
    // explicit override (allowed by EmbeddedDriverHostOptions) so cua-driver 0.82.1 never enables its telemetry workers:
    // those spawn cmd /c ver without CREATE_NO_WINDOW, which is a visibly flashing cmd.exe window on Windows.
    environment: CUA_DAEMON_ENVIRONMENT.map(({ name, value }) => ({ name, value })),
    inheritStderr: false,
    noOverlay: true,
    captureStderr: false,
  }));
}

/** Environment overrides inherited by the daemon the embedded host owns. Only names on the SDK's embedded allowlist are valid. */
export const CUA_DAEMON_ENVIRONMENT = Object.freeze([
  Object.freeze({ name: "CUA_DRIVER_RS_TELEMETRY_ENABLED", value: "0" }),
]);
