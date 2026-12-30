import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { parse, stringify } from "yaml";
import * as updaterFeed from "./updater-feed.mjs";
import { OFFICIAL_UPDATE_FEED, configureUpdaterFeed } from "./updater-feed.mjs";

const { NsisUpdater } = createRequire(import.meta.url)("./vendor/electron-updater.cjs");

const source = (relativePath) => readFileSync(new URL(relativePath, import.meta.url), "utf8");

describe("official update feed", () => {
  it("is the public GitHub repository only, with no credentials or overrides", () => {
    expect(Object.keys(updaterFeed).sort()).toEqual(["OFFICIAL_UPDATE_FEED", "configureUpdaterFeed"]);
    expect(OFFICIAL_UPDATE_FEED).toEqual({ provider: "github", owner: "EternalNight996", repo: "mengbot" });
    expect(Object.keys(OFFICIAL_UPDATE_FEED)).toEqual(["provider", "owner", "repo"]);
    expect(Object.isFrozen(OFFICIAL_UPDATE_FEED)).toBe(true);
    for (const key of ["token", "private", "url", "channel", "releaseType"]) {
      expect(Object.hasOwn(OFFICIAL_UPDATE_FEED, key), key).toBe(false);
    }
  });

  it("sets the feed once and leaves checking and error reporting to the original updater", async () => {
    const failure = Object.assign(new Error("HTTP 410 Gone"), { name: "HttpError" });
    const feeds = [];
    const emitted = [];
    const updater = {
      setFeedURL(feed) { feeds.push(feed); },
      checkForUpdates() {
        this.emit("error", failure);
        return Promise.reject(failure);
      },
      emit(event, ...args) { emitted.push([event, ...args]); },
    };
    const { setFeedURL, checkForUpdates, emit } = updater;

    expect(configureUpdaterFeed(updater)).toBe(updater);
    expect(feeds).toHaveLength(1);
    expect(feeds[0]).toBe(OFFICIAL_UPDATE_FEED);
    expect(updater.setFeedURL).toBe(setFeedURL);
    expect(updater.checkForUpdates).toBe(checkForUpdates);
    expect(updater.emit).toBe(emit);

    // A failing check still reports its own error and rejects; nothing here retries or hides it.
    await expect(updater.checkForUpdates()).rejects.toBe(failure);
    expect(emitted).toEqual([["error", failure]]);
    expect(feeds).toHaveLength(1);
  });

  it("is configured before the coordinator is created, with no mirror, fallback or environment override left", () => {
    const runtime = source("./updater.mjs");
    expect(runtime).toMatch(/^import { configureUpdaterFeed } from "\.\/updater-feed\.mjs";$/m);
    expect(runtime).toMatch(/^import \{ app, clipboard, ipcMain, net \} from "electron";$/m);
    expect(runtime.match(/configureElectronUpdaterFeed\(autoUpdater\);/g)).toHaveLength(1);
    const configuredAt = runtime.indexOf("configureElectronUpdaterFeed(autoUpdater);");
    const coordinatedAt = runtime.indexOf("updaterCoordinator = createUpdaterCoordinator(autoUpdater");
    expect(configuredAt).toBeGreaterThan(runtime.indexOf("autoUpdater.logger = updaterLogger();"));
    expect(coordinatedAt).toBeGreaterThan(configuredAt);
    // The only production transport is Electron's Chromium stack, never Node's ambient fetch.
    expect(runtime).toContain("configureUpdaterFeed(updater, { fetch: (url, init) => net.fetch(url, init) })");
    expect(runtime.match(/configureUpdaterFeed\(/g)).toHaveLength(1);
    expect(runtime).not.toMatch(/globalThis\.fetch|options\.fetch/);
    expect(runtime).not.toMatch(/withFeedFallback|GITHUB_FALLBACK_FEED|updateFeedUrl|UPDATE_FEED_DOMAIN|MB_UPDATE_URL/);
    expect(runtime).not.toMatch(/provider:\s*["']generic["']|market\.|files\/releases/i);
  });

  it("is independent of the site-domain setting", () => {
    const siteDomain = source("./site-domain-main.mjs");
    expect(siteDomain).not.toMatch(/\b(?:updateFeedUrl|UPDATE_FEED_DOMAIN|withFeedFallback|GITHUB_FALLBACK_FEED|MB_UPDATE_URL)\b/);
    expect(siteDomain).not.toMatch(/market\.|files\/releases/i);
    expect(siteDomain).toMatch(/^export function siteUrl\(/m);
    expect(siteDomain).toMatch(/^export function registerSiteDomainIpc\(/m);
  });

  it("matches the single GitHub provider emitted into app-update.yml at package time", () => {
    const builder = parse(source("../electron-builder.yml"));
    expect(builder.publish).toEqual({ provider: "github", owner: "EternalNight996", repo: "mengbot", channel: "latest" });
    expect({ provider: builder.publish.provider, owner: builder.publish.owner, repo: builder.publish.repo }).toEqual(OFFICIAL_UPDATE_FEED);
    expect(builder.publish).not.toHaveProperty("url");
    expect(builder.publish).not.toHaveProperty("token");
  });

  it("rejects a Linux package built for any feed other than the official GitHub provider", () => {
    const verifier = source("../scripts/verify-linux-package.mjs");
    const start = verifier.indexOf("function requireUpdaterTarget(");
    const end = verifier.indexOf("\nfunction sha256(", start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const updaterTarget = verifier.slice(start, end);
    expect(updaterTarget).toContain("/^provider: github$/m.test(update)");
    expect(updaterTarget).toContain("/^owner: EternalNight996$/m.test(update)");
    expect(updaterTarget).toContain("/^repo: mengbot$/m.test(update)");
    expect(updaterTarget).not.toMatch(/provider:\s*generic|market\.|MB_UPDATE_URL|https?:\/\//i);
  });

  describe("published release selection", () => {
    const repository = "EternalNight996/mengbot";
    const installer = (version) => `MengBot-${version}-setup.exe`;
    const release = (tag, version, options = {}) => ({
      tag_name: tag,
      name: options.name ?? `MengBot ${tag}`,
      body: options.body ?? `Notes for ${tag} <stable> & ready`,
      draft: options.draft ?? false,
      prerelease: options.prerelease ?? tag.includes("-"),
      published_at: options.published_at === undefined ? "2026-12-21T08:39:10Z" : options.published_at,
      assets: (options.assets ?? ["latest.yml", installer(version)]).map((name) => ({ name, size: name.endsWith(".yml") ? 640 : 1024, state: "uploaded" })),
    });
    const manifest = (tag, options = {}) => {
      const version = options.version ?? tag.replace(/^v/, "");
      const file = options.file ?? installer(version);
      return stringify({ version, files: [{ url: file, sha512: "verified-sha512", size: 1024 }], path: file, sha512: "verified-sha512", releaseDate: "2026-12-21T08:39:10.000Z" });
    };
    const harness = ({ releases, manifests, currentVersion = "0.1.36-beta.15", allowPrerelease = true, channel = null, fetch }) => {
      const calls = { api: [], atoms: [], manifests: [] };
      const updater = {
        allowPrerelease, channel, currentVersion: { version: currentVersion },
        setFeedURL(feed) { this.feedWas = feed; this.clientPromise = Promise.resolve(provider); },
      };
      const provider = {
        options: { provider: "github", owner: "EternalNight996", repo: "mengbot" },
        updater,
        baseUrl: new URL("https://github.com"),
        requestHeaders: null,
        get basePath() { return `/${repository}/releases`; },
        get channel() { return this.updater.channel || this.getDefaultChannelName(); },
        getDefaultChannelName() { return "latest"; },
        getCustomChannelName(name) { return name; },
        setRequestHeaders(headers) { this.requestHeaders = headers; },
        getBaseDownloadPath(tag, file) { return `${this.basePath}/download/${tag}/${file}`; },
        httpRequest(url) { calls.atoms.push(String(url)); return Promise.reject(new Error("atom network path must not be used")); },
        async getLatestVersion() {
          // Mirrors the vendored provider: prereleases read Atom links; stable reads getLatestTagName.
          let tag;
          let atomTitle;
          let atomNotes;
          if (this.updater.allowPrerelease) {
            const xml = await this.httpRequest(`https://github.com${this.basePath}.atom`, {}, null);
            const hrefs = [...xml.matchAll(/href="([^"]+)"/g)].map((match) => match[1]);
            expect(hrefs).toHaveLength(1);
            // GitHubProvider captures Atom links without URL-decoding them; do not be more forgiving here.
            tag = /\/tag\/(v?[^/]+)$/.exec(hrefs[0])?.[1];
            expect(tag).toBeTruthy();
            const unescape = (text) => text.replace(/&(lt|gt|quot|apos|amp);/g, (_, name) => ({ lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" })[name]);
            atomTitle = unescape([...xml.matchAll(/<title>(.*?)<\/title>/g)].at(-1)?.[1] ?? "");
            atomNotes = unescape(xml.match(/<content[^>]*>(.*?)<\/content>/)?.[1] ?? "");
          } else {
            tag = await this.getLatestTagName();
          }
          let channelName = this.channel;
          const prerelease = /^v?\d+\.\d+\.\d+-(\w+)/.exec(tag)?.[1];
          if (this.updater.allowPrerelease && prerelease) channelName = this.getCustomChannelName(prerelease);
          const fetchManifest = async (name) => {
            const file = `${name}.yml`;
            calls.manifests.push({ tag, file });
            const raw = manifests[tag]?.[file];
            if (raw === undefined) throw Object.assign(new Error(`Cannot find ${file} in release ${tag}`), { code: "ERR_UPDATER_CHANNEL_FILE_NOT_FOUND" });
            return parse(raw);
          };
          let info;
          try { info = await fetchManifest(channelName); } catch (error) {
            if (!this.updater.allowPrerelease) throw error;
            info = await fetchManifest(this.getDefaultChannelName());
          }
          return { tag, ...info, releaseName: info.releaseName ?? atomTitle ?? null, releaseNotes: info.releaseNotes ?? atomNotes };
        },
        async getLatestTagName() { calls.atoms.push("getLatestTagName"); throw new Error("REST selection must supply the stable tag"); },
      };
      const mockFetch = fetch ?? (async (url, init) => { calls.api.push({ url: String(url), init }); return { ok: true, status: 200, json: async () => releases }; });
      const configured = configureUpdaterFeed(updater, fetch === null ? {} : { fetch: mockFetch });
      return { calls, configured, provider, updater };
    };
    const latest = async (fixture) => (await fixture.updater.clientPromise).getLatestVersion();

    it("refuses to check for updates instead of falling back to Node's ambient fetch", async () => {
      const ambientFetch = vi.spyOn(globalThis, "fetch");
      try {
        const fixture = harness({ releases: [], manifests: {}, fetch: null });
        await expect(latest(fixture)).rejects.toMatchObject({
          code: "ERR_UPDATER_RELEASE_DISCOVERY_FAILED",
          message: expect.stringContaining("no HTTP client is available"),
        });
        expect(ambientFetch).not.toHaveBeenCalled();
        expect(fixture.calls).toEqual({ api: [], atoms: [], manifests: [] });
      } finally {
        ambientFetch.mockRestore();
      }
    });

    it("ignores a tag-only newer build and uses the newest published release with a real manifest", async () => {
      const fixture = harness({
        releases: [release("v0.1.36-beta.15", "0.1.36-beta.15")],
        manifests: { "v0.1.36-beta.15": { "latest.yml": manifest("v0.1.36-beta.15") } },
      });
      expect(fixture.configured).toBe(fixture.updater);
      expect(fixture.updater.feedWas).toBe(OFFICIAL_UPDATE_FEED);
      const info = await latest(fixture);
      expect(info.tag).toBe("v0.1.36-beta.15");
      expect(info.version).toBe("0.1.36-beta.15");
      expect(info.releaseName).toBe("MengBot v0.1.36-beta.15");
      expect(fixture.calls.api).toHaveLength(1);
      expect(fixture.calls.api[0].url).toBe("https://api.github.com/repos/EternalNight996/mengbot/releases?per_page=100");
      expect(fixture.calls.api[0].init.headers.Accept).toBe("application/vnd.github+json");
      // Atom network access is never reached: the original provider receives one private, synthetic entry.
      expect(fixture.calls.atoms).toEqual([]);
      expect(fixture.calls.manifests).toEqual([
        { tag: "v0.1.36-beta.15", file: "beta.yml" },
        { tag: "v0.1.36-beta.15", file: "latest.yml" },
      ]);
    });

    it("selects a newer published beta over the installed one", async () => {
      const fixture = harness({
        releases: [release("v0.1.36-beta.17", "0.1.36-beta.17"), release("v0.1.36-beta.15", "0.1.36-beta.15")],
        manifests: { "v0.1.36-beta.17": { "beta.yml": manifest("v0.1.36-beta.17") }, "v0.1.36-beta.15": { "latest.yml": manifest("v0.1.36-beta.15") } },
      });
      const info = await latest(fixture);
      expect(info.tag).toBe("v0.1.36-beta.17");
      expect(info.releaseNotes).toContain("Notes for v0.1.36-beta.17 <stable> & ready");
      expect(fixture.calls.manifests).toEqual([{ tag: "v0.1.36-beta.17", file: "beta.yml" }]);
    });

    it("never picks drafts, unpublished records, alphas, custom channels or unparseable tags", async () => {
      const fixture = harness({
        releases: [
          release("v0.1.36-beta.24", "0.1.36-beta.24", { draft: true, assets: ["beta.yml", installer("0.1.36-beta.24")] }),
          release("v0.1.36-beta.23", "0.1.36-beta.23", { published_at: null, assets: ["beta.yml", installer("0.1.36-beta.23")] }),
          release("v0.1.36-alpha.22", "0.1.36-alpha.22"),
          release("v0.1.36-rc.21", "0.1.36-rc.21"),
          release("nightly-20", "0.1.36-nightly.20"),
          release("v0.1.36-beta.17", "0.1.36-beta.17"),
          release("v0.1.36-beta.15", "0.1.36-beta.15"),
        ],
        manifests: Object.fromEntries(["24", "23", "22", "21", "20", "17", "15"].map((number) => { const version = `0.1.36-beta.${number}`; return [`v${version}`, { "beta.yml": manifest(`v${version}`) }]; })),
      });
      expect((await latest(fixture)).tag).toBe("v0.1.36-beta.17");
      expect(fixture.calls.manifests.map((call) => call.tag)).toEqual(["v0.1.36-beta.17"]);
    });

    it("allows a beta client to move to the newer final release", async () => {
      const fixture = harness({
        releases: [release("v0.1.36-beta.17", "0.1.36-beta.17", { published_at: "2026-12-21T08:00:00Z" }), release("v0.1.36", "0.1.36", { published_at: "2026-12-21T09:00:00Z" })],
        manifests: { "v0.1.36": { "latest.yml": manifest("v0.1.36") }, "v0.1.36-beta.17": { "beta.yml": manifest("v0.1.36-beta.17") } },
      });
      const info = await latest(fixture);
      expect(info.tag).toBe("v0.1.36");
      expect(fixture.calls.manifests).toEqual([{ tag: "v0.1.36", file: "latest.yml" }]);
    });

    it("keeps stable clients on published stable releases only", async () => {
      const fixture = harness({
        allowPrerelease: false, currentVersion: "0.1.35",
        releases: [
          release("v0.1.36-beta.17", "0.1.36-beta.17", { prerelease: true }),
          release("v0.1.36-beta.18", "0.1.36-beta.18", { prerelease: false }),
          release("v0.1.36", "0.1.36", { prerelease: false }),
          release("v0.1.35", "0.1.35", { prerelease: false }),
        ],
        manifests: { "v0.1.36": { "latest.yml": manifest("v0.1.36") }, "v0.1.35": { "latest.yml": manifest("v0.1.35") }, "v0.1.36-beta.17": { "beta.yml": manifest("v0.1.36-beta.17") }, "v0.1.36-beta.18": { "beta.yml": manifest("v0.1.36-beta.18") } },
      });
      const info = await latest(fixture);
      expect(info.tag).toBe("v0.1.36");
      expect(fixture.calls.manifests).toEqual([{ tag: "v0.1.36", file: "latest.yml" }]);
    });

    it("skips a release whose manifest asset is absent and rejects API failures without consulting Atom", async () => {
      const listed = harness({
        releases: [release("v0.1.36-beta.17", "0.1.36-beta.17", { assets: [installer("0.1.36-beta.17")] }), release("v0.1.36-beta.15", "0.1.36-beta.15")],
        manifests: { "v0.1.36-beta.15": { "latest.yml": manifest("v0.1.36-beta.15") } },
      });
      expect((await latest(listed)).tag).toBe("v0.1.36-beta.15");
      expect(listed.calls.manifests).toEqual([{ tag: "v0.1.36-beta.15", file: "beta.yml" }, { tag: "v0.1.36-beta.15", file: "latest.yml" }]);
      for (const fetch of [async () => ({ ok: false, status: 503, json: async () => [] }), async () => { throw new Error("offline"); }, async () => ({ ok: true, status: 200, json: async () => ({ message: "rate limited" }) })]) {
        const failed = harness({ releases: [release("v0.1.36-beta.17", "0.1.36-beta.17")], manifests: { "v0.1.36-beta.17": { "beta.yml": manifest("v0.1.36-beta.17") } }, fetch });
        await expect(latest(failed)).rejects.toMatchObject({ code: "ERR_UPDATER_RELEASE_DISCOVERY_FAILED" });
        expect(failed.calls.atoms).toEqual([]);
        expect(failed.calls.manifests).toEqual([]);
      }
    });

    it("fails closed when the selected manifest is missing, mismatched or points outside uploaded assets", async () => {
      const missing = harness({ releases: [release("v0.1.36-beta.17", "0.1.36-beta.17"), release("v0.1.36-beta.15", "0.1.36-beta.15")], manifests: { "v0.1.36-beta.17": {}, "v0.1.36-beta.15": { "latest.yml": manifest("v0.1.36-beta.15") } } });
      await expect(latest(missing)).rejects.toMatchObject({ code: "ERR_UPDATER_CHANNEL_FILE_NOT_FOUND", message: expect.stringContaining("beta.yml or latest.yml") });
      expect(missing.calls.manifests.every((call) => call.tag === "v0.1.36-beta.17")).toBe(true);
      const mismatched = harness({ releases: [release("v0.1.36-beta.17", "0.1.36-beta.17")], manifests: { "v0.1.36-beta.17": { "beta.yml": manifest("v0.1.36-beta.17", { version: "0.1.36-beta.15" }) } } });
      await expect(latest(mismatched)).rejects.toMatchObject({ code: "ERR_UPDATER_INVALID_UPDATE_INFO" });
      const unuploaded = harness({ releases: [release("v0.1.36-beta.17", "0.1.36-beta.17", { assets: ["beta.yml", installer("0.1.36-beta.17")] })], manifests: { "v0.1.36-beta.17": { "beta.yml": manifest("v0.1.36-beta.17", { file: "MengBot-not-uploaded.exe" }) } } });
      await expect(latest(unuploaded)).rejects.toMatchObject({ code: "ERR_UPDATER_INVALID_UPDATE_INFO" });
      const noPublished = harness({ releases: [release("v0.1.36-beta.16", "0.1.36-beta.16", { draft: true, assets: ["beta.yml", installer("0.1.36-beta.16")] })], manifests: {} });
      await expect(latest(noPublished)).rejects.toMatchObject({ code: "ERR_UPDATER_NO_PUBLISHED_VERSIONS" });
      expect(noPublished.calls.manifests).toEqual([]);
    });

    // Unlike the test double above, these cases instantiate the vendored NsisUpdater and its
    // real, unexported GitHubProvider. Only I/O is replaced: fetch serves the Releases API and
    // the updater's HTTP executor serves channel YAML from memory. Any other request fails.
    const checkVendored = async ({ releases, manifests, currentVersion = "0.1.36-beta.15", allowPrerelease, channel }, calls = { api: [], manifests: [] }) => {
      const directory = mkdtempSync(join(tmpdir(), "mengbot-updater-feed-"));
      try {
        const updater = new NsisUpdater(undefined, {
          version: currentVersion, isPackaged: true, userDataPath: directory, whenReady: async () => {},
        });
        // Pin the vendor's channel-file naming to Windows so these tests do not depend on the host OS.
        updater._testOnlyOptions = { platform: "win32" };
        if (allowPrerelease !== undefined) updater.allowPrerelease = allowPrerelease;
        if (channel != null) updater.channel = channel;
        updater.autoDownload = false;
        updater.logger = { info() {}, warn() {}, error() {}, debug() {} };
        updater.httpExecutor = {
          async request(options) {
            const port = options.port ? ":" + options.port : "";
            const url = new URL(options.protocol + "//" + options.hostname + port + options.path);
            calls.manifests.push(url.href);
            const match = /\/releases\/download\/(v?[^/]+)\/([^/]+)$/.exec(url.pathname);
            const raw = match ? manifests[match[1]]?.[match[2]] : undefined;
            if (raw === undefined) throw new Error("Unexpected updater request: " + url.href);
            return raw;
          },
        };
        configureUpdaterFeed(updater, {
          fetch: async (url, init) => {
            calls.api.push({ url: String(url), init });
            return { ok: true, status: 200, json: async () => releases };
          },
        });
        const provider = await updater.clientPromise;
        expect(provider.constructor.name).toBe("GitHubProvider");
        const result = await updater.checkForUpdates();
        return { updater, provider, calls, result };
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    };

    describe("vendored GitHubProvider integration", () => {
      const apiUrl = "https://api.github.com/repos/EternalNight996/mengbot/releases?per_page=100";
      const download = (tag, file) => "https://github.com/" + repository + "/releases/download/" + tag + "/" + file;

      it("selects a normal published beta through the real provider", async () => {
        const tag = "v0.1.36-beta.17";
        const version = "0.1.36-beta.17";
        const betaAssets = ["beta.yml", installer(version)];
        const fixture = await checkVendored({
          releases: [release(tag, version, { assets: betaAssets }), release("v0.1.36-beta.15", "0.1.36-beta.15", { assets: ["beta.yml", installer("0.1.36-beta.15")] })],
          manifests: { [tag]: { "beta.yml": manifest(tag) } },
        });
        expect(fixture.updater.allowPrerelease).toBe(true);
        expect(fixture.result.isUpdateAvailable).toBe(true);
        expect(fixture.result.updateInfo.version).toBe(version);
        expect(fixture.result.updateInfo.tag).toBe(tag);
        expect(fixture.result.updateInfo.releaseName).toBe("MengBot " + tag);
        expect(fixture.calls.api.map((call) => call.url)).toEqual([apiUrl]);
        expect(fixture.calls.manifests).toEqual([download(tag, "beta.yml")]);
      });

      it("uses the published final release when a newer tag-only beta exists outside the Releases API", async () => {
        const tag = "v0.1.36";
        const version = "0.1.36";
        const fixture = await checkVendored({
          // v0.1.38-beta.1 may exist in the Git tag list, but it is deliberately absent from the API result.
          releases: [release(tag, version, { prerelease: false, assets: ["latest.yml", installer(version)] })],
          manifests: { [tag]: { "latest.yml": manifest(tag) } },
        });
        expect(fixture.updater.allowPrerelease).toBe(true);
        expect(fixture.result.isUpdateAvailable).toBe(true);
        expect(fixture.result.updateInfo.version).toBe(version);
        expect(fixture.result.updateInfo.tag).toBe(tag);
        expect(fixture.calls.api.map((call) => call.url)).toEqual([apiUrl]);
        expect(fixture.calls.manifests).toEqual([download(tag, "latest.yml")]);
      });

      it("keeps literal build metadata in the Atom tag and fetches its prerelease manifest", async () => {
        const tag = "v0.1.36-beta.17+build.7";
        const version = "0.1.36-beta.17+build.7";
        const fixture = await checkVendored({
          releases: [release(tag, version, { prerelease: true, assets: ["beta.yml", installer(version)] })],
          manifests: { [tag]: { "beta.yml": manifest(tag) } },
        });
        expect(fixture.updater.allowPrerelease).toBe(true);
        expect(fixture.result.isUpdateAvailable).toBe(true);
        expect(fixture.result.updateInfo.version).toBe(version);
        expect(fixture.result.updateInfo.tag).toBe(tag);
        expect(fixture.calls.manifests).toEqual([download(tag, "beta.yml")]);
        expect(fixture.calls.manifests.join(" ")).not.toContain("%2B");
      });

      it("rejects a metadata release whose manifest omits the build metadata", async () => {
        const tag = "v0.1.36-beta.17+build.7";
        const version = "0.1.36-beta.17+build.7";
        const calls = { api: [], manifests: [] };
        await expect(checkVendored({
          releases: [release(tag, version, { prerelease: true, assets: ["beta.yml", installer(version)] })],
          manifests: { [tag]: { "beta.yml": manifest(tag, { version: "0.1.36-beta.17" }) } },
        }, calls)).rejects.toMatchObject({ code: "ERR_UPDATER_INVALID_UPDATE_INFO", message: expect.stringContaining("does not match its release tag") });
        expect(calls.manifests).toEqual([download(tag, "beta.yml")]);
      });

      it("keeps a stable client on final releases and ignores newer prereleases", async () => {
        const tag = "v0.1.36+build.7";
        const version = "0.1.36+build.7";
        const betaTag = "v0.1.37-beta.2+build.9";
        const betaVersion = "0.1.37-beta.2+build.9";
        const fixture = await checkVendored({
          currentVersion: "0.1.35",
          releases: [
            release(betaTag, betaVersion, { prerelease: true, assets: ["beta.yml", installer(betaVersion)] }),
            release(tag, version, { prerelease: false, assets: ["latest.yml", installer(version)] }),
          ],
          manifests: { [betaTag]: { "beta.yml": manifest(betaTag) }, [tag]: { "latest.yml": manifest(tag) } },
        });
        expect(fixture.updater.allowPrerelease).toBe(false);
        expect(fixture.result.isUpdateAvailable).toBe(true);
        expect(fixture.result.updateInfo.version).toBe(version);
        expect(fixture.result.updateInfo.tag).toBe(tag);
        expect(fixture.calls.api.map((call) => call.url)).toEqual([apiUrl]);
        expect(fixture.calls.manifests).toEqual([download(tag, "latest.yml")]);
      });

      it("uses a literal final tag with build metadata when prereleases are explicitly enabled", async () => {
        const tag = "v0.1.36+build.7";
        const version = "0.1.36+build.7";
        const fixture = await checkVendored({
          currentVersion: "0.1.35", allowPrerelease: true,
          releases: [release(tag, version, { prerelease: false, assets: ["latest.yml", installer(version)] })],
          manifests: { [tag]: { "latest.yml": manifest(tag) } },
        });
        expect(fixture.updater.allowPrerelease).toBe(true);
        expect(fixture.result.isUpdateAvailable).toBe(true);
        expect(fixture.result.updateInfo.version).toBe(version);
        expect(fixture.result.updateInfo.tag).toBe(tag);
        expect(fixture.calls.manifests).toEqual([download(tag, "latest.yml")]);
        expect(fixture.calls.manifests.join(" ")).not.toContain("%2B");
      });

      it("ignores releases whose tags are not exact SemVer path segments", async () => {
        const validTag = "v0.1.36-beta.18";
        const validVersion = "0.1.36-beta.18";
        const decoyAssets = ["beta.yml", installer("0.1.36-beta.19")];
        const decoyTags = [
          " v0.1.36-beta.19 ",
          "v0.1.36-beta.19+build%2Bmeta",
          "v0.1.36-beta.19+build/escape",
          "v0.1.36-beta.19+build?x",
          "v0.1.36-beta.19+build#x",
          "v0.1.36-beta.19+build&x",
          "v0.1.36-beta.19+build<x>",
        ];
        const decoys = decoyTags.map((tag) => release(tag, "0.1.36-beta.19", { prerelease: true, assets: decoyAssets, published_at: "2026-12-22T08:39:10Z" }));
        const fixture = await checkVendored({
          releases: [...decoys, release(validTag, validVersion, { assets: ["beta.yml", installer(validVersion)] })],
          manifests: { [validTag]: { "beta.yml": manifest(validTag) } },
        });
        expect(fixture.result.isUpdateAvailable).toBe(true);
        expect(fixture.result.updateInfo.version).toBe(validVersion);
        expect(fixture.result.updateInfo.tag).toBe(validTag);
        expect(fixture.calls.manifests).toEqual([download(validTag, "beta.yml")]);
      });
    });
  });
});
