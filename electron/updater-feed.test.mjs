import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";

import { GITHUB_FALLBACK_FEED, withFeedFallback } from "./updater-feed.mjs";

function fakeUpdater(failures) {
  const updater = new EventEmitter();
  updater.feeds = [];
  let calls = 0;
  updater.setFeedURL = vi.fn((feed) => { updater.feeds.push(feed); });
  updater.checkForUpdates = vi.fn(async () => {
    calls += 1;
    if (failures.includes(calls)) throw new Error("HTTP 404 " + calls);
    return { updateInfo: { version: "9.9.9" } };
  });
  return updater;
}

describe("two release feeds", () => {
  it("keeps the official answer when it works", async () => {
    const updater = fakeUpdater([]);
    withFeedFallback(updater);
    const result = await updater.checkForUpdates();
    expect(result.updateInfo.version).toBe("9.9.9");
    expect(updater.setFeedURL).not.toHaveBeenCalled();
  });

  it("retries the same search on GitHub once the official feed fails", async () => {
    const updater = fakeUpdater([1]);
    const log = vi.fn();
    withFeedFallback(updater, { log });
    const result = await updater.checkForUpdates();
    expect(result.updateInfo.version).toBe("9.9.9");
    expect(updater.setFeedURL).toHaveBeenCalledTimes(1);
    expect(updater.setFeedURL).toHaveBeenCalledWith(GITHUB_FALLBACK_FEED);
    expect(log.mock.calls[0][0]).toContain("official update feed failed");
  });

  it("reports the GitHub failure when both feeds are down", async () => {
    const updater = fakeUpdater([1, 2]);
    withFeedFallback(updater);
    await expect(updater.checkForUpdates()).rejects.toThrow("HTTP 404 2");
  });

  it("tries the official feed again on the next search", async () => {
    const updater = fakeUpdater([1]);
    const primary = { provider: "generic", url: "https://market.mengbot.com.cn/files/releases/latest/" };
    withFeedFallback(updater, { primary });
    await updater.checkForUpdates();
    expect(updater.feeds.at(-1)).toEqual(GITHUB_FALLBACK_FEED);
    await updater.checkForUpdates();
    expect(updater.feeds.at(-1)).toEqual(primary);
  });
});
