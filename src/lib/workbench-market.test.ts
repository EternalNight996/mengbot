// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiMock = vi.hoisted(() => vi.fn());

vi.mock("@/state/api", () => {
  class ApiError extends Error {
    status: number;
    body?: Record<string, unknown>;
    rawMessage?: string;
    constructor(message: string, status: number, body?: Record<string, unknown>, rawMessage?: string) {
      super(message);
      this.name = "ApiError";
      this.status = status;
      this.body = body;
      this.rawMessage = rawMessage;
    }
  }
  return { api: apiMock, ApiError };
});

import { ApiError } from "@/state/api";
import {
  fetchWorkbenchMarket,
  isWorkbenchMarketUnavailable,
  mutateWorkbenchRelease,
  parseWorkbenchMarket,
  workbenchMarketActionPlan,
  workbenchMarketErrorMessage,
  type WorkbenchMarketItem,
  type WorkbenchMarketVersion,
} from "./workbench-market";

const ID = "official-short-video";
const HASH = "a".repeat(64);

function version(name: string, overrides: Partial<WorkbenchMarketVersion> = {}): WorkbenchMarketVersion {
  return { version: name, rawSha256: HASH, bytes: 2048, installed: false, active: false, builtin: false, usable: false, ...overrides };
}

function item(overrides: Partial<WorkbenchMarketItem> = {}): WorkbenchMarketItem {
  return {
    id: ID,
    title: "Short video studio",
    summary: "Shape an idea into a shootable plan.",
    versions: [],
    installed: false,
    active: false,
    activeVersion: null,
    activeSource: null,
    builtinVersion: null,
    latestVersion: "1.2.0",
    updateAvailable: false,
    ...overrides,
  };
}

function marketAnswer(overrides: Partial<WorkbenchMarketItem> = {}): Record<string, unknown> {
  const value = item(overrides);
  return { available: true, workbenches: [value] };
}

beforeEach(() => {
  apiMock.mockReset();
});

describe("workbench market parsing", () => {
  it("parses the host's market view, including plain index title/summary text and version flags", () => {
    const parsed = parseWorkbenchMarket({
      available: true,
      workbenches: [{
        ...item({
          title: "播客工作室 <b>不是 HTML</b>",
          summary: "第一行\n第二行 & <script>alert(1)</script>",
          versions: [version("1.0.0", { builtin: true, usable: true, active: true }), version("1.2.0", { installed: true })],
          active: true,
          activeVersion: "1.0.0",
          activeSource: "builtin",
          builtinVersion: "1.0.0",
          updateAvailable: true,
        }),
      }],
    });
    expect(parsed.available).toBe(true);
    expect(parsed.workbenches[0]).toMatchObject({
      id: ID, title: "播客工作室 <b>不是 HTML</b>", activeVersion: "1.0.0", activeSource: "builtin", builtinVersion: "1.0.0", updateAvailable: true,
    });
    expect(parsed.workbenches[0]!.versions).toEqual([version("1.0.0", { builtin: true, usable: true, active: true }), version("1.2.0", { installed: true })]);
  });

  it("treats an explicit available:false answer as an unavailable market with no items", () => {
    expect(parseWorkbenchMarket({ available: false })).toEqual({ available: false, workbenches: [] });
    expect(parseWorkbenchMarket({ available: false, workbenches: [] })).toEqual({ available: false, workbenches: [] });
  });

  it("rejects malformed market answers instead of showing an empty or partial shelf", () => {
    expect(() => parseWorkbenchMarket(null)).toThrow(/invalid workbench market/);
    expect(() => parseWorkbenchMarket({})).toThrow(/available/);
    expect(() => parseWorkbenchMarket({ available: true })).toThrow(/workbenches/);
    expect(() => parseWorkbenchMarket(marketAnswer({ activeVersion: "latest" }))).toThrow(/activeVersion/);
    expect(() => parseWorkbenchMarket(marketAnswer({ activeSource: "community" as never }))).toThrow(/activeSource/);
    expect(() => parseWorkbenchMarket({ available: true, workbenches: [{ ...item(), latestVersion: "1.2" }] })).toThrow(/latestVersion/);
    expect(() => parseWorkbenchMarket({ available: true, workbenches: [{ ...item(), updateAvailable: "yes" }] })).toThrow(/updateAvailable/);
    expect(() => parseWorkbenchMarket({ available: true, workbenches: [{ ...item(), versions: [version("1.0.0", { usable: undefined as never })] }] })).toThrow(/usable/);
    expect(() => parseWorkbenchMarket({ available: true, workbenches: [{ ...item(), versions: [{ ...version("1.0.0"), bytes: 0 }] }] })).toThrow(/bytes/);
    expect(() => parseWorkbenchMarket({ available: true, workbenches: [item(), item()] })).toThrow(/duplicate/);
  });
});

describe("workbench market host calls", () => {
  it("reads the market through the host and only sends id and version for mutations", async () => {
    apiMock.mockResolvedValueOnce(marketAnswer({ latestVersion: "1.0.0", versions: [version("1.0.0", { builtin: true, usable: true, active: true })], active: true, activeVersion: "1.0.0", activeSource: "builtin", builtinVersion: "1.0.0" }));
    const market = await fetchWorkbenchMarket();
    expect(apiMock).toHaveBeenLastCalledWith("/api/workbenches/market");
    expect(market.available).toBe(true);
    expect(market.workbenches[0]!.id).toBe(ID);

    apiMock.mockResolvedValueOnce({ ok: true, id: ID, version: "1.2.0", idempotent: false });
    await expect(mutateWorkbenchRelease("install", { id: ID, version: "1.2.0" })).resolves.toEqual({ ok: true, id: ID, version: "1.2.0", idempotent: false });
    expect(apiMock).toHaveBeenLastCalledWith("/api/workbenches/install", { method: "POST", body: JSON.stringify({ id: ID, version: "1.2.0" }) });

    apiMock.mockResolvedValueOnce({ ok: true, id: ID, version: "1.0.0", idempotent: true });
    await mutateWorkbenchRelease("rollback", { id: ID, version: "1.0.0" });
    expect(apiMock).toHaveBeenLastCalledWith("/api/workbenches/rollback", { method: "POST", body: JSON.stringify({ id: ID, version: "1.0.0" }) });

    apiMock.mockResolvedValueOnce({ ok: true, id: ID, version: "1.2.0", idempotent: true });
    await mutateWorkbenchRelease("activate", { id: ID, version: "1.2.0" });
    expect(apiMock).toHaveBeenLastCalledWith("/api/workbenches/activate", { method: "POST", body: JSON.stringify({ id: ID, version: "1.2.0" }) });
  });

  it("rejects a failed or mismatched mutation answer so callers never show optimistic success", async () => {
    apiMock.mockRejectedValueOnce(new ApiError("refused", 422, { code: "release_invalid", error: "bad release" }));
    await expect(mutateWorkbenchRelease("install", { id: ID, version: "1.2.0" })).rejects.toMatchObject({ status: 422 });
    apiMock.mockResolvedValueOnce({ ok: true, id: ID, version: "9.9.9", idempotent: false });
    await expect(mutateWorkbenchRelease("install", { id: ID, version: "1.2.0" })).rejects.toThrow(/invalid workbench market answer/);
    apiMock.mockResolvedValueOnce({ ok: false, id: ID, version: "1.2.0", idempotent: false });
    await expect(mutateWorkbenchRelease("install", { id: ID, version: "1.2.0" })).rejects.toThrow(/invalid workbench market answer/);
    apiMock.mockResolvedValueOnce({ ok: true, id: ID, version: "1.2.0" });
    await expect(mutateWorkbenchRelease("activate", { id: ID, version: "1.2.0" })).rejects.toThrow(/invalid workbench market answer/);
  });
});

describe("workbench market error mapping", () => {
  const cases: Array<[string, number, RegExp]> = [
    ["market_unavailable", 503, /isn't configured or can't be reached/],
    ["market_invalid", 502, /invalid catalog/],
    ["store_invalid", 503, /install store is damaged/],
    ["store_unavailable", 503, /couldn't write its local workbench store/],
    ["admin_required", 403, /Administrator access is required/],
    ["bad_request", 400, /not a valid workbench release target/],
    ["release_not_found", 404, /not offered by the workbench market anymore/],
    ["release_invalid", 422, /failed verification/],
    ["installed_version_invalid", 422, /can't be verified or is incompatible/],
    ["version_not_installed", 404, /neither installed nor a bundled baseline/],
    ["version_conflict", 409, /conflicts with an existing record/],
    ["downgrade_not_allowed", 409, /Installing can't move to an older version/],
    ["rollback_not_allowed", 409, /not an older usable version/],
  ];
  it.each(cases)("maps %s to a readable, specific message", (code, status, expected) => {
    const error = new ApiError(code, status, { code, error: "raw server detail" });
    expect(workbenchMarketErrorMessage(error)).toMatch(expected);
    expect(workbenchMarketErrorMessage(error)).not.toContain("raw server detail");
  });

  it("treats only market_unavailable as an unavailable market; other codes are errors", () => {
    expect(isWorkbenchMarketUnavailable(new ApiError("x", 503, { code: "market_unavailable" }))).toBe(true);
    expect(isWorkbenchMarketUnavailable(new ApiError("x", 503, { code: "store_invalid" }))).toBe(false);
    expect(isWorkbenchMarketUnavailable(new ApiError("x", 502, { code: "market_invalid" }))).toBe(false);
    expect(isWorkbenchMarketUnavailable(new Error("offline"))).toBe(false);
  });

  it("maps a bare 403 to the administrator message and unknown failures to an unconfirmed-outcome message, never a no-change promise", () => {
    expect(workbenchMarketErrorMessage(new ApiError("forbidden", 403, { error: "nope" }))).toMatch(/Administrator access is required/);
    // A lost response or a network failure can happen after the host committed: the generic copy
    // must stay honest that the outcome is unconfirmed and that an idempotent retry is safe.
    for (const error of [new ApiError("boom", 500, { code: "something_else" }), new Error("socket closed")]) {
      const message = workbenchMarketErrorMessage(error);
      expect(message).toMatch(/may or may not have applied it/);
      expect(message).toMatch(/Refresh to see the current state/);
      expect(message).toMatch(/idempotent/);
      expect(message).not.toMatch(/Nothing was changed/i);
      expect(message).not.toContain("boom");
      expect(message).not.toContain("socket closed");
    }
  });
});

describe("workbench market action plan", () => {
  it("offers install of the latest release when a bundled baseline is active", () => {
    const plan = workbenchMarketActionPlan(item({
      active: true, activeVersion: "1.0.0", activeSource: "builtin", builtinVersion: "1.0.0", updateAvailable: true,
      versions: [version("1.0.0", { builtin: true, usable: true, active: true }), version("1.2.0")],
    }));
    expect(plan).toEqual({ install: { version: "1.2.0" }, activate: null, rollbacks: [] });
  });

  it("offers rollback to every usable installed version and the bundled baseline, but never to a broken or newer one", () => {
    const plan = workbenchMarketActionPlan(item({
      installed: true, active: true, activeVersion: "1.2.0", activeSource: "market", builtinVersion: "1.0.0", updateAvailable: false,
      versions: [
        version("1.0.0", { builtin: true, usable: true }),
        version("1.1.0", { installed: true, usable: true }),
        version("1.1.5", { installed: true, usable: false }),
        version("1.2.0", { installed: true, usable: true, active: true }),
        version("1.3.0", { builtin: false, installed: false }),
      ],
    }));
    expect(plan.install).toBeNull();
    expect(plan.activate).toBeNull();
    expect(plan.rollbacks).toEqual([{ version: "1.1.0", builtin: false }, { version: "1.0.0", builtin: true }]);
  });

  it("keeps a delisted but verified active install as active and still offers rollback to the bundled baseline", () => {
    const plan = workbenchMarketActionPlan(item({
      installed: true, active: true, activeVersion: "2.0.0", activeSource: "market", builtinVersion: "1.0.0", latestVersion: "1.5.0", updateAvailable: false,
      // The index no longer lists the active 2.0.0 at all: only the bundled baseline remains listed.
      versions: [version("1.0.0", { builtin: true, usable: true })],
    }));
    expect(plan.install).toBeNull();
    expect(plan.activate).toBeNull();
    expect(plan.rollbacks).toEqual([{ version: "1.0.0", builtin: true }]);

    // A delisted active release with a still-listed, verified older install offers both lower targets.
    const withLower = workbenchMarketActionPlan(item({
      installed: true, active: true, activeVersion: "2.0.0", activeSource: "market", builtinVersion: "1.0.0", latestVersion: "1.5.0", updateAvailable: false,
      versions: [version("1.0.0", { builtin: true, usable: true }), version("1.5.0", { installed: true, usable: true })],
    }));
    expect(withLower).toEqual({ install: null, activate: null, rollbacks: [{ version: "1.5.0", builtin: false }, { version: "1.0.0", builtin: true }] });
  });

  it("offers rollback to the bundled baseline even when the index does not list that version", () => {
    const plan = workbenchMarketActionPlan(item({
      installed: true, active: true, activeVersion: "1.2.0", activeSource: "market", builtinVersion: "1.0.0", latestVersion: "1.2.0",
      versions: [version("1.1.0", { installed: true, usable: true }), version("1.2.0", { installed: true, usable: true, active: true })],
    }));
    expect(plan.install).toBeNull();
    expect(plan.activate).toBeNull();
    expect(plan.rollbacks).toEqual([{ version: "1.1.0", builtin: false }, { version: "1.0.0", builtin: true }]);
  });

  it("offers offline activate after a rollback when a verified higher version is still installed", () => {
    const plan = workbenchMarketActionPlan(item({
      installed: true, active: true, activeVersion: "1.0.0", activeSource: "builtin", builtinVersion: "1.0.0", latestVersion: "1.2.0", updateAvailable: true,
      versions: [version("1.0.0", { builtin: true, usable: true, active: true }), version("1.2.0", { installed: true, usable: true })],
    }));
    expect(plan).toEqual({ install: null, activate: { version: "1.2.0" }, rollbacks: [] });
  });

  it("offers both activate of an installed usable higher version and install of a newer uninstalled latest", () => {
    const plan = workbenchMarketActionPlan(item({
      installed: true, active: true, activeVersion: "1.0.0", activeSource: "builtin", builtinVersion: "1.0.0", latestVersion: "1.2.0", updateAvailable: true,
      versions: [version("1.0.0", { builtin: true, usable: true, active: true }), version("1.1.0", { installed: true, usable: true }), version("1.1.5", { installed: true, usable: true }), version("1.2.0")],
    }));
    expect(plan).toEqual({ install: { version: "1.2.0" }, activate: { version: "1.1.5" }, rollbacks: [] });
  });

  it("offers no normal button for a record that exists but cannot be verified", () => {
    const plan = workbenchMarketActionPlan(item({
      installed: true, active: true, activeVersion: "1.0.0", activeSource: "builtin", builtinVersion: "1.0.0", latestVersion: "1.2.0", updateAvailable: true,
      versions: [version("1.0.0", { builtin: true, usable: true, active: true }), version("1.2.0", { installed: true, usable: false })],
    }));
    expect(plan).toEqual({ install: null, activate: null, rollbacks: [] });
  });

  it("never offers an installed version at or below the bundled baseline", () => {
    const plan = workbenchMarketActionPlan(item({
      installed: true, active: true, activeVersion: "2.0.0", activeSource: "builtin", builtinVersion: "2.0.0", latestVersion: "2.0.0", updateAvailable: false,
      versions: [version("1.5.0", { installed: true, usable: true }), version("2.0.0", { builtin: true, usable: true, active: true })],
    }));
    expect(plan).toEqual({ install: null, activate: null, rollbacks: [] });
  });

  it("lets a market-only workbench with no active version be installed or recovered offline", () => {
    const installPlan = workbenchMarketActionPlan(item({
      latestVersion: "1.1.0",
      versions: [version("1.0.0", { installed: true, usable: true }), version("1.1.0")],
    }));
    expect(installPlan).toEqual({ install: { version: "1.1.0" }, activate: { version: "1.0.0" }, rollbacks: [] });
    const activatePlan = workbenchMarketActionPlan(item({
      latestVersion: "1.0.0",
      versions: [version("1.0.0", { installed: true, usable: true })],
    }));
    expect(activatePlan).toEqual({ install: null, activate: { version: "1.0.0" }, rollbacks: [] });
    const brokenOnly = workbenchMarketActionPlan(item({
      installed: true,
      versions: [version("1.0.0", { installed: true, usable: false })],
    }));
    expect(brokenOnly).toEqual({ install: null, activate: null, rollbacks: [] });
  });
});
