// MengBot's only built-in update channel: the public GitHub Releases of EternalNight996/mengbot.
//
// The GitHub provider reads the repository's releases.atom feed anonymously, so this config must not include a token
// or `private`: either would switch the vendored electron-updater to its authenticated PrivateGitHubProvider. Stable
// builds follow the latest release; a prerelease build uses electron-updater's allowPrerelease selection to pick
// the matching alpha/beta release from that same feed. There is no generic/market feed and no runtime override.

/** Runtime feed for the vendored electron-updater; keep in sync with the `publish` block in electron-builder.yml. */
export const OFFICIAL_UPDATE_FEED = Object.freeze({
  provider: "github",
  owner: "EternalNight996",
  repo: "mengbot",
});

/**
 * Point an updater at the official feed before its first check.
 * @param {object} updater An electron-updater instance exposing `setFeedURL`.
 * @returns {object} The same updater, with its update methods and listeners left untouched.
 */
export function configureUpdaterFeed(updater) {
  updater.setFeedURL(OFFICIAL_UPDATE_FEED);
  return updater;
}
