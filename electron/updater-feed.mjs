// Two release feeds, in the order this product wants them: the official server first (it is the one we control and can
// point at a mirror), GitHub second (it always has the artifact, even when the server's latest/ directory is empty or
// mid-upload). electron-updater keeps one feed at a time, so a failed check is retried once against the other.
//
// The retry is per search, not a permanent switch: the next hourly check tries the official feed again, so a server
// that comes back is used again without a restart.

/** GitHub is the second feed, and the only one that needs nothing but a public release. */
export const GITHUB_FALLBACK_FEED = Object.freeze({
  provider: "github",
  owner: "EternalNight996",
  repo: "mengbot",
  releaseType: "release",
});

/**
 * Wrap an updater so `checkForUpdates()` falls back once. Returns the same object it was given.
 * `feed` is what the primary provider is configured as in app-update.yml, used only to restore it.
 */
export function withFeedFallback(updater, { fallback = GITHUB_FALLBACK_FEED, primary = null, log = () => {} } = {}) {
  // A test double may carry only the events: leave it alone rather than fail the whole updater.
  if (typeof updater?.checkForUpdates !== "function") return updater;
  const check = updater.checkForUpdates.bind(updater);
  let onFallback = false;
  updater.checkForUpdates = async () => {
    // Every search starts on the official feed again.
    if (onFallback && primary) {
      updater.setFeedURL(primary);
      onFallback = false;
    }
    try {
      return await check();
    } catch (error) {
      if (onFallback) throw error;
      onFallback = true;
      try {
        updater.setFeedURL(fallback);
      } catch (failedToSwitch) {
        // setFeedURL refuses a bad options object; the original failure is the one worth reporting.
        log("update feed fallback refused: " + (failedToSwitch instanceof Error ? failedToSwitch.message : String(failedToSwitch)));
        onFallback = false;
        throw error;
      }
      log("official update feed failed (" + (error instanceof Error ? error.message : String(error)) + "); trying GitHub");
      return check();
    }
  };
  return updater;
}
