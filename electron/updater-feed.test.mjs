import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import * as updaterFeed from "./updater-feed.mjs";
import { OFFICIAL_UPDATE_FEED, configureUpdaterFeed } from "./updater-feed.mjs";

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
    expect(runtime.match(/configureUpdaterFeed\(autoUpdater\);/g)).toHaveLength(1);
    const configuredAt = runtime.indexOf("configureUpdaterFeed(autoUpdater);");
    const coordinatedAt = runtime.indexOf("updaterCoordinator = createUpdaterCoordinator(autoUpdater");
    expect(configuredAt).toBeGreaterThan(runtime.indexOf("autoUpdater.logger = updaterLogger();"));
    expect(coordinatedAt).toBeGreaterThan(configuredAt);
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
});
