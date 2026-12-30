// MengBot ships exactly one built-in update channel: the public GitHub Releases of
// EternalNight996/mengbot. Nothing here reads credentials, mirrors, generic feeds or
// environment overrides. GitHub Releases API is the source of truth for what is
// actually published; the tag list in releases.atom also contains tag-only builds.
export const OFFICIAL_UPDATE_FEED = Object.freeze({
  provider: "github",
  owner: "EternalNight996",
  repo: "mengbot",
});

const RELEASES_API = "https://api.github.com/repos/EternalNight996/mengbot/releases?per_page=100";
const releaseApi = Symbol("mengbot.publishedRelease");
// The only tag characters allowed into a synthetic Atom link. The optional leading v,
// numeric identifiers, prerelease and build metadata match parseVersion below.
const RELEASE_TAG = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

function feedError(message, code, cause) {
  const error = new Error(message);
  error.code = code;
  if (cause !== undefined) error.cause = cause;
  return error;
}

// SemVer 2.0.0 precedence, limited to the forms GitHub release tags can carry.
function parseVersion(value) {
  const match = RELEASE_TAG.exec(String(value ?? "").trim());
  if (!match) return null;
  const prerelease = match[4] ? match[4].split(".") : [];
  if (prerelease.some((part) => /^\d+$/.test(part) && part.length > 1 && part.startsWith("0"))) return null;
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]), prerelease };
}

function compareVersions(left, right) {
  for (const key of ["major", "minor", "patch"]) {
    if (left[key] !== right[key]) return left[key] < right[key] ? -1 : 1;
  }
  const a = left.prerelease;
  const b = right.prerelease;
  if (a.length === 0 || b.length === 0) return a.length === b.length ? 0 : a.length === 0 ? 1 : -1;
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    if (a[index] === undefined) return -1;
    if (b[index] === undefined) return 1;
    if (a[index] === b[index]) continue;
    const aNumeric = /^\d+$/.test(a[index]);
    const bNumeric = /^\d+$/.test(b[index]);
    if (aNumeric && bNumeric) return Number(a[index]) < Number(b[index]) ? -1 : 1;
    if (aNumeric !== bNumeric) return aNumeric ? -1 : 1;
    return a[index] < b[index] ? -1 : 1;
  }
  return 0;
}

function currentVersionText(updater) {
  return String(updater?.currentVersion?.version ?? updater?.currentVersion ?? "");
}

// Mirrors GitHubProvider.getLatestVersion channel selection, applied only to real
// published releases. A beta client may move to a newer beta or to the final release,
// never to an alpha or to a custom prerelease channel.
function channelAccepts(updater, parsed) {
  if (!updater.allowPrerelease) return parsed.prerelease.length === 0;
  const configured = updater.channel || null;
  const current = configured || parseVersion(currentVersionText(updater))?.prerelease?.[0] || null;
  if (current === null) return true;
  const published = parsed.prerelease[0] ?? null;
  if (["alpha", "beta"].includes(current)) {
    if (published !== null && !["alpha", "beta"].includes(published)) return false;
    return !(current === "beta" && published === "alpha");
  }
  return published === current;
}

function usableAsset(asset) {
  return typeof asset?.name === "string" && asset.name.length > 0
    && Number.isFinite(asset.size) && asset.size > 0
    && (asset.state === undefined || asset.state === "uploaded");
}

function manifestNames(provider, tag, updater) {
  let channel = provider.channel;
  if (updater.allowPrerelease) {
    const prerelease = parseVersion(tag).prerelease[0];
    if (prerelease) channel = provider.getCustomChannelName(prerelease);
  }
  const names = [`${channel}.yml`];
  if (updater.allowPrerelease) {
    const fallback = `${provider.getDefaultChannelName()}.yml`;
    if (!names.includes(fallback)) names.push(fallback);
  }
  return names;
}

function escapeXml(text) {
  // oxlint-disable-next-line no-control-regex -- XML 1.0 forbids these control characters even when escaped.
  return String(text ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;",
  })[character]);
}

function atomFor(provider, release) {
  const tag = release.tag_name;
  // GitHubProvider 6.8.9 captures the href with /\/tag\/(v?[^/]+)$/ and never URL-decodes
  // that capture. Encoding "+" as "%2B" makes semver.valid reject the tag, so the provider
  // skips the entry or cannot match its manifest. Keep the validated SemVer tag literal:
  // URL and XML attribute escaping below handle the link without changing its path segment.
  if (typeof tag !== "string" || !RELEASE_TAG.test(tag)) {
    throw feedError(`Cannot link to release tag ${JSON.stringify(tag)}`, "ERR_UPDATER_INVALID_UPDATE_INFO");
  }
  const href = new URL(`${provider.basePath}/tag/${tag}`, provider.baseUrl).href;
  const updated = release.published_at;
  const title = release.name || tag;
  return [
    "<?xml version=\"1.0\" encoding=\"UTF-8\"?>",
    "<feed xmlns=\"http://www.w3.org/2005/Atom\">",
    "<title>MengBot published releases</title>",
    `<id>tag:github.com,2008:/${provider.options.owner}/${provider.options.repo}/releases</id>`,
    `<updated>${escapeXml(updated)}</updated>`,
    "<entry>",
    `<id>tag:github.com,2008:Repository/${provider.options.owner}/${provider.options.repo}/${escapeXml(tag)}</id>`,
    `<updated>${escapeXml(updated)}</updated>`,
    `<link rel="alternate" type="text/html" href="${escapeXml(href)}"/>`,
    `<title>${escapeXml(title)}</title>`,
    `<content type="html">${escapeXml(release.body ?? "")}</content>`,
    "</entry>",
    "</feed>",
  ].join("");
}

async function publishedReleases(fetchImpl) {
  if (typeof fetchImpl !== "function") {
    throw feedError("Unable to list published updates: no HTTP client is available", "ERR_UPDATER_RELEASE_DISCOVERY_FAILED");
  }
  let response;
  try {
    const init = { headers: { Accept: "application/vnd.github+json", "User-Agent": "MengBot-updater" } };
    if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") init.signal = AbortSignal.timeout(20_000);
    response = await fetchImpl(RELEASES_API, init);
  } catch (cause) {
    throw feedError(`Unable to list published updates: ${cause?.message ?? cause}`, "ERR_UPDATER_RELEASE_DISCOVERY_FAILED", cause);
  }
  if (!response?.ok) {
    throw feedError(`Unable to list published updates: GitHub API returned HTTP ${response?.status ?? "unknown"}`, "ERR_UPDATER_RELEASE_DISCOVERY_FAILED");
  }
  let releases;
  try {
    releases = await response.json();
  } catch (cause) {
    throw feedError("Unable to list published updates: GitHub API returned invalid JSON", "ERR_UPDATER_RELEASE_DISCOVERY_FAILED", cause);
  }
  if (!Array.isArray(releases)) {
    throw feedError("Unable to list published updates: GitHub API returned an unexpected response", "ERR_UPDATER_RELEASE_DISCOVERY_FAILED");
  }
  return releases;
}

function validateManifest(info, release) {
  const tag = release.tag_name;
  const expectedVersion = String(tag).replace(/^v/, "");
  const invalid = (reason) => feedError(`Invalid update manifest for published release ${tag}: ${reason}`, "ERR_UPDATER_INVALID_UPDATE_INFO");
  if (!info || typeof info !== "object") throw invalid("manifest is empty");
  if (typeof info.version !== "string" || info.version !== expectedVersion || !parseVersion(info.version)) {
    throw invalid(`manifest version ${JSON.stringify(info.version)} does not match its release tag`);
  }
  const files = Array.isArray(info.files) && info.files.length > 0 ? info.files : info.path ? [{ url: info.path, sha512: info.sha512, sha2: info.sha2 }] : [];
  if (files.length === 0) throw invalid("no update files are listed");
  for (const file of files) {
    if (typeof file?.url !== "string" || file.url.length === 0 || /[\\/?#]|\.\./.test(file.url)) throw invalid("a listed update file is not an asset name");
    if (typeof file.sha512 !== "string" || file.sha512.length === 0) {
      if (typeof file.sha2 !== "string" || file.sha2.length === 0) throw invalid(`no checksum for ${file.url}`);
    }
    let name;
    try { name = decodeURIComponent(file.url); } catch { throw invalid("a listed update file name is not valid URL encoding"); }
    if (!release.assets.some((asset) => usableAsset(asset) && asset.name === name)) {
      throw invalid(`listed update file ${name} is not an uploaded release asset`);
    }
  }
}

// AppUpdater keeps using the vendored GitHubProvider to fetch the manifest and to
// resolve download URLs. Only release selection is replaced: it reads the REST
// releases list (where drafts and tag-only builds do not exist), then gives the
// original provider a private, single-entry feed for that exact published tag.
function restrictToPublishedRelease(provider, options) {
  const originalGetLatestVersion = provider.getLatestVersion;
  const wrapper = Object.create(provider);
  wrapper.getLatestVersion = async () => {
    // Never fall back to Node's ambient fetch: its CA bundle may not trust the OS
    // certificate store. The desktop entry point injects Electron's net.fetch.
    const fetchImpl = options.fetch;
    const releases = await publishedReleases(fetchImpl);
    const updater = provider.updater;
    const eligible = [];
    for (const release of releases) {
      if (!release || release.draft !== false || typeof release.published_at !== "string" || Number.isNaN(Date.parse(release.published_at))) continue;
      if (typeof release.tag_name !== "string" || !RELEASE_TAG.test(release.tag_name) || !Array.isArray(release.assets)) continue;
      const parsed = parseVersion(release.tag_name);
      if (!parsed || !channelAccepts(updater, parsed)) continue;
      if (!updater.allowPrerelease && release.prerelease !== false) continue;
      eligible.push({ release, parsed });
    }
    eligible.sort((left, right) => compareVersions(right.parsed, left.parsed));
    let selected = null;
    let expectedManifests = [];
    for (const candidate of eligible) {
      const names = manifestNames(provider, candidate.release.tag_name, updater);
      if (names.some((name) => candidate.release.assets.some((asset) => usableAsset(asset) && asset.name === name))) {
        selected = candidate.release;
        expectedManifests = names;
        break;
      }
    }
    if (!selected) {
      throw feedError(`No published update with a manifest is available for ${provider.options.owner}/${provider.options.repo}`, "ERR_UPDATER_NO_PUBLISHED_VERSIONS");
    }
    const tag = selected.tag_name;
    const atomUrl = new URL(`${provider.basePath}.atom`, provider.baseUrl).href;
    const facade = Object.create(wrapper);
    facade.getLatestTagName = async () => tag;
    facade.httpRequest = (url, headers, cancellationToken) => {
      if (String(url) === atomUrl) return Promise.resolve(atomFor(provider, selected));
      return provider.httpRequest.call(provider, url, headers, cancellationToken);
    };
    let info;
    try {
      info = await originalGetLatestVersion.call(facade);
    } catch (cause) {
      // A listed manifest can still be temporarily missing or malformed. Never walk
      // backwards to an older release on failure: report the error and retry later.
      if (expectedManifests.length > 0 && cause?.code === "ERR_UPDATER_CHANNEL_FILE_NOT_FOUND") {
        throw feedError(`Cannot find ${expectedManifests.join(" or ")} in published release ${tag}`, "ERR_UPDATER_CHANNEL_FILE_NOT_FOUND", cause);
      }
      throw cause;
    }
    validateManifest(info, selected);
    return info;
  };
  return wrapper;
}

/**
 * @param updater An electron-updater AppUpdater (or a small test double).
 * @param options.fetch The HTTP client used to list published GitHub releases.
 *   Required to check for updates: there is deliberately no globalThis.fetch fallback.
 *   The desktop entry point injects a wrapper around Electron's net.fetch.
 * @returns the same updater, ready for the official public GitHub feed.
 * @throws when the provider built from that feed is not the official repository.
 */
export function configureUpdaterFeed(updater, options = {}) {
  updater.setFeedURL(OFFICIAL_UPDATE_FEED);
  // The real electron-updater exposes the provider it built from that feed as a
  // promise. Small test doubles without a provider keep their original behaviour.
  if (updater.clientPromise && typeof updater.clientPromise.then === "function" && typeof updater.setFeedURL === "function") {
    const pending = updater.clientPromise;
    updater.clientPromise = Promise.resolve(pending).then((provider) => {
      if (provider?.[releaseApi]) return provider;
      if (typeof provider?.getLatestVersion !== "function" || typeof provider?.httpRequest !== "function" || typeof provider?.getBaseDownloadPath !== "function") return provider;
      if (provider.options?.provider !== "github" || provider.options?.owner !== OFFICIAL_UPDATE_FEED.owner || provider.options?.repo !== OFFICIAL_UPDATE_FEED.repo) {
        throw feedError("The update provider is not the official GitHub repository", "ERR_UPDATER_INVALID_RELEASE_FEED");
      }
      const wrapped = restrictToPublishedRelease(provider, options);
      wrapped[releaseApi] = true;
      return wrapped;
    });
  }
  return updater;
}
