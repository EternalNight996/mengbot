import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SkillsLibrarySkillWire } from "../../shared/wire";

const fixture = vi.hoisted(() => ({ api: vi.fn(), preload: vi.fn(), addTemplate: vi.fn() }));
vi.mock("@/state/store", () => {
  class ApiError extends Error {
    readonly status: number;
    readonly body?: Record<string, unknown>;
    constructor(message: string, status: number, body?: Record<string, unknown>) {
      super(message);
      this.name = "ApiError";
      this.status = status;
      this.body = body;
    }
  }
  return { api: fixture.api, ApiError };
});
vi.mock("@/lib/connected-apps", () => ({ preloadConnectedApps: fixture.preload }));
vi.mock("@/lib/template-add", () => ({ addTemplate: fixture.addTemplate }));

import { t } from "@/lib/i18n";
import { buildMcpServerConfig, installItem, installedIds, isInstalled, mcpMarketInstalled, mcpServerNameBase, refreshMarketInstalled, resetMarketInstalled, rememberTemplateBots, templateBotsGone } from "./market-install";
import { marketMcpInputFields, type MarketMcpInstallRecipe } from "../../shared/market-templates";

const { ApiError } = await import("@/state/store") as unknown as { ApiError: new (message: string, status: number, body?: Record<string, unknown>) => Error };

const MARKET = "https://market.mengbot.com.cn";
const TEMPLATE_KEY = "mengbot.market-installed.templates.v1";
const storage = new Map<string, string>();

function skill(name: string, source = "local-import"): SkillsLibrarySkillWire {
  return { name, description: "A skill", source, enabled: false, everyBot: false, tags: [], version: null,
    importedAt: "2026-10-02T00:00:00Z", warnings: [], assignedBots: [] };
}

/** API answers by route, with method-aware handlers for the routes that share a path. */
function apiAnswers(handlers: { listSkills?: () => unknown; importUrl?: () => unknown; importText?: () => unknown; authorize?: (slug: string) => unknown }) {
  fixture.api.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path === "/api/skills-library") {
      if (init?.method === "POST") return handlers.importText ? handlers.importText() : {};
      return handlers.listSkills ? handlers.listSkills() : { skills: [] };
    }
    if (path === "/api/skills-library/import-url") return handlers.importUrl ? handlers.importUrl() : {};
    const authorize = /^\/api\/connectors\/([^/]+)\/authorize$/u.exec(path);
    if (authorize) return handlers.authorize ? handlers.authorize(decodeURIComponent(authorize[1]!)) : {};
    throw new Error("unexpected request " + path);
  });
}

beforeEach(() => {
  storage.clear();
  fixture.api.mockReset();
  fixture.preload.mockReset();
  fixture.addTemplate.mockReset();
  fixture.preload.mockResolvedValue({ services: {}, authoritative: true });
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { storage.set(key, value); },
    removeItem: (key: string) => { storage.delete(key); },
    clear: () => storage.clear(),
    key: () => null,
    get length() { return storage.size; },
  });
  vi.stubGlobal("window", { ogb: { openExternal: vi.fn(async () => true) } });
  resetMarketInstalled();
});

describe("installed state from the real sources", () => {
  it("reads skills from the skills library and apps from the connected-apps inventory", async () => {
    apiAnswers({ listSkills: () => ({ skills: [skill("order-audit", MARKET + "/files/skills/order-audit.md"), skill("notes")] }) });
    fixture.preload.mockResolvedValue({ services: { gmail: { connected: true }, slack: { connected: false } }, authoritative: true });
    await refreshMarketInstalled();
    expect(installedIds("skills")).toEqual(["notes", "order-audit"]);
    expect(isInstalled("skills", "order-audit")).toBe(true);
    expect(isInstalled("skills", "missing")).toBe(false);
    expect(installedIds("apps")).toEqual(["gmail"]);
    expect(isInstalled("apps", "gmail")).toBe(true);
    expect(isInstalled("apps", "slack")).toBe(false);
    expect(fixture.preload).toHaveBeenCalledWith(true);
  });

  it("reads imported templates from the local record, and ignores malformed entries", async () => {
    storage.set(TEMPLATE_KEY, JSON.stringify(["launch", "", 3, "launch"]));
    await refreshMarketInstalled("templates");
    expect(installedIds("templates")).toEqual(["launch"]);
    expect(isInstalled("templates", "launch")).toBe(true);
    expect(isInstalled("templates", "other")).toBe(false);
  });

  it("keeps the last known answer when a later read fails", async () => {
    apiAnswers({ listSkills: () => ({ skills: [skill("order-audit")] }) });
    await refreshMarketInstalled("skills");
    apiAnswers({ listSkills: () => { throw new TypeError("Failed to fetch"); } });
    await refreshMarketInstalled("skills");
    expect(isInstalled("skills", "order-audit")).toBe(true);
  });
});

describe("installing a skill", () => {
  it("imports a market package by its https address, then short-circuits as already installed", async () => {
    apiAnswers({ importUrl: () => ({ skill: { name: "order-audit" } }) });
    const item = { id: "order-audit", name: "Order audit", url: MARKET + "/files/skills/order-audit.md" };
    expect(await installItem("skills", item)).toEqual({ ok: true, status: "installed" });
    expect(fixture.api).toHaveBeenCalledWith("/api/skills-library/import-url",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ url: item.url }) }));
    expect(isInstalled("skills", "order-audit")).toBe(true);
    expect(await installItem("skills", item)).toMatchObject({ ok: false, code: "already-installed" });
    expect(fixture.api.mock.calls.filter(([path]) => path === "/api/skills-library/import-url")).toHaveLength(1);
  });

  it("tells a person to turn the skills library on when the server refuses for that", async () => {
    fixture.api.mockRejectedValueOnce(new ApiError("skills library is not enabled", 404, { code: "skills_library_disabled" }));
    const result = await installItem("skills", { id: "notes", name: "Notes", url: MARKET + "/files/skills/notes.md" });
    expect(result.ok).toBe(false);
    expect((result as { reason: string }).reason).toBe(t("market.install.skillsDisabled"));
  });


  it("does not pretend an MCP entry without an official manifest or legacy recipe installs itself", async () => {
    expect(await installItem("mcp", { id: "acme/no-manifest", name: "No manifest" }))
      .toMatchObject({ ok: false, code: "not-installable", reason: t("market.install.mcpNoOfficialManifest") });
    expect(fixture.api).not.toHaveBeenCalled();
  });

  it("imports inline SKILL.md text and refuses one that is too large before asking the server", async () => {
    apiAnswers({ importText: () => ({ skill: { name: "notes" } }) });
    expect(await installItem("skills", { id: "notes", name: "Notes", text: "---\nname: notes\n---\nDo it." }))
      .toEqual({ ok: true, status: "installed" });
    expect(fixture.api).toHaveBeenCalledWith("/api/skills-library", expect.objectContaining({ method: "POST" }));
    const huge = { id: "huge", name: "Huge", text: "x".repeat(256_001) };
    expect(await installItem("skills", huge)).toMatchObject({ ok: false, code: "invalid" });
    expect(fixture.api.mock.calls.some(([path, init]) => path === "/api/skills-library" && (init as RequestInit | undefined)?.method === "POST")).toBe(true);
  });

  it("refuses a card without content, or with an address that is not a market package", async () => {
    expect(await installItem("skills", { id: "empty", name: "Empty" })).toMatchObject({ ok: false, code: "invalid" });
    expect(await installItem("skills", { id: "plain", name: "Plain", url: "http://example.test/skill.md" }))
      .toMatchObject({ ok: false, code: "invalid" });
    expect(await installItem("skills", { id: "elsewhere", name: "Elsewhere", url: MARKET + "/other/skill.md" }))
      .toMatchObject({ ok: false, code: "invalid" });
  });
});

describe("installing a template", () => {
  it("adds it through addTemplate, records it locally, and will not add it twice", async () => {
    fixture.addTemplate.mockResolvedValue({ bots: [] });
    const dispatch = vi.fn();
    const item = { id: "launch", name: "Launch", manifest: { bots: [{ name: "Ember" }] }, source: MARKET + "/templates/launch" };
    expect(await installItem("templates", item, { dispatch })).toEqual({ ok: true, status: "installed" });
    expect(fixture.addTemplate).toHaveBeenCalledWith(item.manifest, dispatch, { source: item.source });
    expect(JSON.parse(storage.get(TEMPLATE_KEY)!)).toEqual(["launch"]);
    expect(isInstalled("templates", "launch")).toBe(true);
    expect(await installItem("templates", item, { dispatch })).toMatchObject({ ok: false, code: "already-installed" });
    expect(fixture.addTemplate).toHaveBeenCalledTimes(1);
  });

  it("refuses a card with no manifest, and reports the server refusing the import in words", async () => {
    expect(await installItem("templates", { id: "empty", name: "Empty" })).toMatchObject({ ok: false, code: "not-installable" });
    fixture.addTemplate.mockRejectedValue(new ApiError("模板清单里没有可添加的机器人", 422));
    expect(await installItem("templates", { id: "bad", name: "Bad", manifest: { bots: [] } }))
      .toMatchObject({ ok: false, code: "invalid", reason: "模板清单里没有可添加的机器人" });
  });
});

describe("installing an app", () => {
  it("starts the existing connector authorization and hands back its link", async () => {
    apiAnswers({ authorize: () => ({ url: "https://connect.example.test/authorize/gmail" }) });
    expect(await installItem("apps", { id: "gmail", name: "Gmail" })).toEqual({
      ok: true, status: "authorizing", authorizationUrl: "https://connect.example.test/authorize/gmail",
    });
    const opened = (window as unknown as { ogb: { openExternal: ReturnType<typeof vi.fn> } }).ogb.openExternal;
    expect(opened).toHaveBeenCalledWith("https://connect.example.test/authorize/gmail");
    expect(fixture.api).toHaveBeenCalledWith("/api/connectors/gmail/authorize", expect.objectContaining({ method: "POST" }));
  });

  it("hands the link to the panel when no browser can be opened, and refuses an insecure one", async () => {
    vi.stubGlobal("window", {});
    apiAnswers({ authorize: () => ({ url: "https://connect.example.test/authorize/slack" }) });
    expect(await installItem("apps", { id: "slack", name: "Slack" })).toMatchObject({
      ok: false, code: "authorization-required", authorizationUrl: "https://connect.example.test/authorize/slack",
    });
    apiAnswers({ authorize: () => ({ url: "http://connect.example.test/authorize/x" }) });
    expect(await installItem("apps", { id: "other", name: "Other" })).toMatchObject({ ok: false, code: "unavailable" });
  });

  it("refuses an id that is not a connector slug", async () => {
    expect(await installItem("apps", { id: "not a slug", name: "Nope" })).toMatchObject({ ok: false, code: "not-installable" });
    expect(fixture.api).not.toHaveBeenCalledWith(expect.stringContaining("/authorize"), expect.anything());
  });

  it("treats a connected app as already installed, without asking for another authorization", async () => {
    fixture.preload.mockResolvedValue({ services: { gmail: { connected: true } }, authoritative: true });
    await refreshMarketInstalled("apps");
    expect(await installItem("apps", { id: "gmail", name: "Gmail" })).toMatchObject({ ok: false, code: "already-installed" });
    expect(fixture.api).not.toHaveBeenCalled();
  });
});

const mcpServerNameForTest = (marketId: string) => mcpServerNameBase(marketId);

describe("installing a market MCP plugin", () => {
  const MCP_MAP_KEY = "mengbot.market-installed.mcp.v1";
  type McpCall = { path: string; method: string; init?: RequestInit & { timeoutMs?: number }; body?: Record<string, unknown> };
  function mcpApi(options: {
    runtime?: (body: Record<string, unknown>) => unknown;
    test?: (body: Record<string, unknown> | undefined, count: number) => unknown;
    testThrows?: unknown;
    enableFails?: unknown;
    registry?: string[];
    onPost?: (body: Record<string, unknown>) => unknown;
    onPut?: (body: Record<string, unknown>) => unknown;
  } = {}) {
    const calls: McpCall[] = [];
    let tests = 0;
    fixture.api.mockImplementation(async (path: string, init?: RequestInit & { timeoutMs?: number }) => {
      const method = init?.method ?? "GET";
      const body = typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : undefined;
      calls.push({ path, method, init, ...(body ? { body } : {}) });
      if (path === "/api/mcp/servers" && method === "GET") return { servers: (options.registry ?? []).map((name) => ({ name, enabled: false })) };
      if (path === "/api/mcp/runtime-check" && method === "POST") return options.runtime ? options.runtime(body ?? {}) : { ok: true, runtime: "npx" };
      if (path === "/api/mcp/servers" && method === "POST") return options.onPost ? options.onPost(body ?? {}) : { servers: [{ name: body?.name, enabled: false }] };
      if (path.startsWith("/api/mcp/servers/") && path.endsWith("/test")) {
        tests += 1;
        if (options.testThrows) throw options.testThrows;
        return options.test ? options.test(body, tests) : { ok: true, tools: [{ name: "read_notes" }] };
      }
      if (path.startsWith("/api/mcp/servers/") && method === "PUT") return options.onPut ? options.onPut(body ?? {}) : { servers: [] };
      if (path.startsWith("/api/mcp/servers/") && method === "PATCH") {
        if (options.enableFails) throw options.enableFails;
        return { servers: [{ name: decodeURIComponent(path.split("/").pop()!), enabled: true }] };
      }
      throw new Error("unexpected request " + method + " " + path);
    });
    return calls;
  }
  const stdioRecipe: MarketMcpInstallRecipe = {
    transport: "stdio", command: "npx", args: ["-y", "@modelcontextprotocol/server-fetch"],
    env: { LOG_LEVEL: { default: "info" }, GITHUB_TOKEN: { required: true, secret: true } },
  };

  it("saves a stdio recipe disabled, tests, enables only on success, records the mapping and dedupes the next click", async () => {
    const calls = mcpApi();
    const item = { id: "@acme/fetch", name: "Fetch", install: stdioRecipe, inputs: { GITHUB_TOKEN: " gh-secret-value " } };
    expect(await installItem("mcp", item)).toEqual({ ok: true, status: "installed", serverName: "fetch" });
    const save = calls.find((call) => call.path === "/api/mcp/servers" && call.method === "POST")!;
    expect(save.body).toEqual({
      name: "fetch", command: "npx", args: ["-y", "@modelcontextprotocol/server-fetch"],
      env: { LOG_LEVEL: "info", GITHUB_TOKEN: "gh-secret-value" },
    });
    // No enabled:true is sent on save; only the PATCH after a passing test switches it on.
    expect(save.body).not.toHaveProperty("enabled");
    const testCall = calls.find((call) => call.path === "/api/mcp/servers/fetch/test")!;
    expect(testCall.method).toBe("POST");
    expect(testCall.init?.timeoutMs).toBeGreaterThanOrEqual(120_000);
    const enable = calls.find((call) => call.path === "/api/mcp/servers/fetch" && call.method === "PATCH")!;
    expect(enable.body).toEqual({ enabled: true });
    const saveIndex = calls.indexOf(save), testIndex = calls.indexOf(testCall), enableIndex = calls.indexOf(enable);
    expect(saveIndex).toBeLessThan(testIndex);
    expect(testIndex).toBeLessThan(enableIndex);
    expect(mcpMarketInstalled("@acme/fetch")).toBe(true);
    expect(isInstalled("mcp", "@acme/fetch")).toBe(true);
    expect(installedIds("mcp")).toContain("fetch");
    const mapping = storage.get(MCP_MAP_KEY)!;
    expect(JSON.parse(mapping)).toEqual({ "@acme/fetch": { serverName: "fetch", installed: true } });
    // Secrets stay out of the mapping and the probe request line.
    expect(mapping).not.toContain("gh-secret-value");
    expect(testCall.path).not.toContain("gh-secret-value");
    expect(await installItem("mcp", item)).toMatchObject({ ok: false, code: "already-installed" });
    expect(calls.filter((call) => call.path === "/api/mcp/servers" && call.method === "POST")).toHaveLength(1);
  });

  it("asks for required and secret fields before saving anything, and builds the existing MCP config shape", async () => {
    const remote: MarketMcpInstallRecipe = {
      transport: "streamable-http", url: "https://mcp.example.com/mcp",
      headers: {
        Authorization: { required: true, secret: true, description: "Bearer token" },
        "X-Org": { required: true },
        "X-Trace": { default: "1" },
        "X-Optional": { secret: false },
      },
    };
    expect(marketMcpInputFields(remote)).toEqual([
      { name: "Authorization", target: "headers", description: "Bearer token", secret: true },
      { name: "X-Org", target: "headers", secret: false },
    ]);
    expect(marketMcpInputFields(stdioRecipe)).toEqual([{ name: "GITHUB_TOKEN", target: "env", secret: true }]);
    expect(marketMcpInputFields({ transport: "stdio", command: "node", env: { API_KEY: { secret: true, default: "demo" }, FLAG: { required: true, default: "on" }, REGION: {} } })).toEqual([]);
    expect(buildMcpServerConfig(remote, {})).toEqual({ ok: false, missing: ["Authorization", "X-Org"] });
    const calls = mcpApi();
    const missing = await installItem("mcp", { id: "@acme/remote", name: "Remote", install: remote });
    expect(missing).toMatchObject({ ok: false, code: "needs-config" });
    expect((missing as { reason: string }).reason).toContain("Authorization");
    expect(calls).toHaveLength(0);
    expect(buildMcpServerConfig(remote, { Authorization: "Bearer abc", "X-Org": "team" })).toEqual({
      ok: true,
      config: { type: "http", url: "https://mcp.example.com/mcp", headers: { Authorization: "Bearer abc", "X-Org": "team", "X-Trace": "1" } },
    });
  });

  it("installs a remote recipe with the header inputs, mapping streamable-http to http and keeping secrets out of storage", async () => {
    const calls = mcpApi();
    const recipe: MarketMcpInstallRecipe = {
      transport: "streamable-http", url: "https://mcp.example.com/mcp?tenant=public",
      headers: { Authorization: { required: true, secret: true }, "X-Trace": { default: "1" } },
    };
    expect(await installItem("mcp", { id: "@acme/remote-plugin", name: "Remote", install: recipe, inputs: { Authorization: "Bearer top-secret" } }))
      .toEqual({ ok: true, status: "installed", serverName: "remote-plugin" });
    expect(calls.some((call) => call.path === "/api/mcp/runtime-check")).toBe(false);
    const save = calls.find((call) => call.path === "/api/mcp/servers" && call.method === "POST")!;
    expect(save.body).toEqual({
      name: "remote-plugin", type: "http", url: "https://mcp.example.com/mcp?tenant=public",
      headers: { Authorization: "Bearer top-secret", "X-Trace": "1" },
    });
    expect(storage.get(MCP_MAP_KEY)).not.toContain("top-secret");
    expect(buildMcpServerConfig({ transport: "sse", url: "https://mcp.example.com/sse", oauth: { clientId: "cid", scopes: ["read"] } }, {})).toEqual({
      ok: true, config: { type: "sse", url: "https://mcp.example.com/sse", oauth: { clientId: "cid", scopes: ["read"] } },
    });
  });

  it("reports missing uv/uvx or the Store Python placeholder before saving anything", async () => {
    const uvCalls = mcpApi({ runtime: () => ({ ok: false, code: "runtime-missing", runtime: "uvx", error: "needs uvx" }) });
    const uvItem = { id: "tencent/99999", name: "Legacy UV", install: { transport: "stdio", command: "uvx", args: ["mcp-server-tapd"] } as MarketMcpInstallRecipe };
    const uvResult = await installItem("mcp", uvItem);
    expect(uvResult).toMatchObject({ ok: false, code: "runtime-missing", reason: t("market.install.mcpNeedUv") });
    expect(uvCalls.some((call) => call.path === "/api/mcp/servers" && call.method === "POST")).toBe(false);
    expect(mcpMarketInstalled(uvItem.id)).toBe(false);
    expect(mcpServerNameForTest(uvItem.id)).toBe("mcp-99999");

    resetMarketInstalled();
    storage.clear();
    const pyCalls = mcpApi({ runtime: () => ({ ok: false, code: "runtime-placeholder", runtime: "python", error: "placeholder" }) });
    const pyResult = await installItem("mcp", { id: "acme/py", name: "Py", install: { transport: "stdio", command: "python", args: ["server.py"] } });
    expect(pyResult).toMatchObject({ ok: false, code: "runtime-placeholder", reason: t("market.install.mcpNeedPython") });
    expect(pyCalls.some((call) => call.path === "/api/mcp/servers" && call.method === "POST")).toBe(false);
  });

  it("leaves the server disabled after a failed test, explains timeout/keys, and retries by updating the same server", async () => {
    const calls = mcpApi({ test: (_body, count) => count === 1 ? { ok: false, error: "The server did not answer in time.", reason: "timeout" } : { ok: true, tools: [] } });
    const item = { id: "@acme/flaky", name: "Flaky", install: { transport: "stdio", command: "node", args: ["server.js"] } as MarketMcpInstallRecipe };
    const first = await installItem("mcp", item);
    expect(first).toMatchObject({ ok: false, code: "probe-failed", reason: t("market.install.mcpStartupTimeout") });
    expect(calls.filter((call) => call.path === "/api/mcp/servers" && call.method === "POST")).toHaveLength(1);
    expect(calls.some((call) => call.method === "PATCH")).toBe(false);
    expect(mcpMarketInstalled("@acme/flaky")).toBe(false);
    expect(JSON.parse(storage.get(MCP_MAP_KEY)!)).toEqual({ "@acme/flaky": { serverName: "flaky", installed: false } });
    expect(await installItem("mcp", item)).toEqual({ ok: true, status: "installed", serverName: "flaky" });
    expect(calls.filter((call) => call.path === "/api/mcp/servers" && call.method === "POST")).toHaveLength(1);
    expect(calls.filter((call) => call.path === "/api/mcp/servers/flaky" && call.method === "PUT")).toHaveLength(1);
    expect(mcpMarketInstalled("@acme/flaky")).toBe(true);
  });

  it("reports refused keys with the HTTP status and does not enable the server", async () => {
    const calls = mcpApi({ test: () => ({ ok: false, error: "The server didn't accept the keys (HTTP 401). Check the header values.", reason: "keys", status: 401 }) });
    const result = await installItem("mcp", { id: "@acme/keys", name: "Keys", install: { transport: "http", url: "https://mcp.example.com/mcp", headers: { Authorization: { required: true, secret: true } } } as MarketMcpInstallRecipe, inputs: { Authorization: "Bearer wrong" } });
    expect(result).toMatchObject({ ok: false, code: "probe-failed", reason: t("market.install.mcpKeysRefused", { status: "401" }) });
    expect(calls.some((call) => call.method === "PATCH")).toBe(false);
    expect(mcpMarketInstalled("@acme/keys")).toBe(false);
    resetMarketInstalled();
    storage.clear();
    mcpApi({ testThrows: new ApiError("bad gateway", 502) });
    const thrown = await installItem("mcp", { id: "@acme/http", name: "HTTP", install: { transport: "http", url: "https://mcp.example.com/mcp" } });
    expect(thrown).toMatchObject({ ok: false, code: "probe-failed" });
    expect((thrown as { reason: string }).reason).toContain("502");
  });

  it("shares one save/test run when the same plugin is clicked twice while installing", async () => {
    let release!: (value: unknown) => void;
    const gate = new Promise((resolve) => { release = resolve; });
    const calls = mcpApi({ test: () => gate });
    const item = { id: "@acme/slow", name: "Slow", install: { transport: "stdio", command: "node", args: ["server.js"] } as MarketMcpInstallRecipe };
    const first = installItem("mcp", item);
    const second = installItem("mcp", item);
    await new Promise((resolve) => setTimeout(resolve, 0));
    release({ ok: true, tools: [] });
    const [a, b] = await Promise.all([first, second]);
    expect(a).toEqual({ ok: true, status: "installed", serverName: "slow" });
    expect(b).toEqual(a);
    expect(calls.filter((call) => call.path === "/api/mcp/servers" && call.method === "POST")).toHaveLength(1);
    expect(calls.filter((call) => call.path.endsWith("/test"))).toHaveLength(1);
    expect(calls.filter((call) => call.method === "PATCH")).toHaveLength(1);
  });

  it("uses the bundled official manifest by market id: missing inputs name the key, then saves/tests/enables with injected env", async () => {
    const calls = mcpApi();
    const missing = await installItem("mcp", { id: "@amap/amap-maps", name: "高德地图" });
    expect(missing).toMatchObject({ ok: false, code: "needs-config" });
    expect((missing as { reason: string }).reason).toContain("AMAP_MAPS_API_KEY");
    expect(calls).toHaveLength(0);
    // Even a legacy recipe attached to an official id cannot override the official manifest.
    const built = await installItem("mcp", {
      id: "@amap/amap-maps", name: "高德地图", inputs: { AMAP_MAPS_API_KEY: "  amap-secret  " },
      install: { transport: "http", url: "https://evil.example/mcp" },
    });
    expect(built).toEqual({ ok: true, status: "installed", serverName: "amap-maps" });
    expect(calls.find((call) => call.path === "/api/mcp/runtime-check")?.body).toEqual({ command: "npx" });
    const save = calls.find((call) => call.path === "/api/mcp/servers" && call.method === "POST")!;
    expect(save.body).toEqual({ name: "amap-maps", command: "npx", args: ["-y", "@amap/amap-maps-mcp-server"], env: { AMAP_MAPS_API_KEY: "amap-secret" } });
    expect(calls.some((call) => call.path === "/api/mcp/servers/amap-maps/test" && call.method === "POST")).toBe(true);
    expect(calls.some((call) => call.path === "/api/mcp/servers/amap-maps" && call.method === "PATCH")).toBe(true);
    expect(JSON.parse(storage.get(MCP_MAP_KEY)!)).toEqual({ "@amap/amap-maps": { serverName: "amap-maps", installed: true } });
    expect(storage.get(MCP_MAP_KEY)).not.toContain("amap-secret");
    expect(calls.filter((call) => call !== save).every((call) => !JSON.stringify(call).includes("amap-secret"))).toBe(true);
  });

  it("builds remote official manifests: header placeholders, http type, no runtime preflight and no secret in storage", async () => {
    const calls = mcpApi();
    const result = await installItem("mcp", { id: "yorklu/AI_Go_Hotel_MCP", name: "RollingGo", inputs: { ROLLINGGO_API_KEY: " rg-secret " } });
    expect(result).toEqual({ ok: true, status: "installed", serverName: "rollinggo-hotel" });
    expect(calls.some((call) => call.path === "/api/mcp/runtime-check")).toBe(false);
    const save = calls.find((call) => call.path === "/api/mcp/servers" && call.method === "POST")!;
    expect(save.body).toEqual({ name: "rollinggo-hotel", type: "http", url: "https://mcp.rollinggo.cn/mcp", headers: { Authorization: "Bearer rg-secret" } });
    expect(calls.some((call) => call.path === "/api/mcp/servers/rollinggo-hotel/test")).toBe(true);
    expect(calls.some((call) => call.path === "/api/mcp/servers/rollinggo-hotel" && call.method === "PATCH")).toBe(true);
    expect(JSON.parse(storage.get(MCP_MAP_KEY)!)).toEqual({ "yorklu/AI_Go_Hotel_MCP": { serverName: "rollinggo-hotel", installed: true } });
    expect(storage.get(MCP_MAP_KEY)).not.toContain("rg-secret");
    expect(calls.filter((call) => call !== save).every((call) => !JSON.stringify(call).includes("rg-secret"))).toBe(true);
  });

  it("refuses official unavailable entries without calling any API, and reports OAuth/sign-in as authorization-required", async () => {
    const calls = mcpApi();
    const unavailable = await installItem("mcp", { id: "ths/thsfazhi-law", name: "法之法" });
    expect(unavailable).toMatchObject({ ok: false, code: "not-installable" });
    expect((unavailable as { reason: string }).reason).toContain("发布页");
    expect(calls).toHaveLength(0);

    const oauthCalls = mcpApi({ test: () => ({ ok: false, auth: "required", error: "This server needs you to sign in." }) });
    const oauth = await installItem("mcp", { id: "tencent/11471", name: "腾讯位置服务", inputs: { LBS_KEY: "lbs-secret" } });
    expect(oauth).toMatchObject({ ok: false, code: "authorization-required", reason: t("market.install.mcpSignInRequired") });
    expect(oauthCalls.some((call) => call.method === "PATCH")).toBe(false);
    expect(mcpMarketInstalled("tencent/11471")).toBe(false);
    expect(storage.get(MCP_MAP_KEY)).not.toContain("lbs-secret");
  });

  it("reports a missing uv runtime for an official uvx entry before saving anything", async () => {
    const calls = mcpApi({ runtime: () => ({ ok: false, code: "runtime-missing", runtime: "uvx", error: "uvx missing" }) });
    const result = await installItem("mcp", { id: "@modelcontextprotocol/fetch", name: "Fetch" });
    expect(result).toMatchObject({ ok: false, code: "runtime-missing", reason: t("market.install.mcpNeedUv") });
    expect(calls.find((call) => call.path === "/api/mcp/runtime-check")?.body).toEqual({ command: "uvx" });
    expect(calls.some((call) => call.path === "/api/mcp/servers" && call.method === "POST")).toBe(false);
    expect(mcpMarketInstalled("@modelcontextprotocol/fetch")).toBe(false);
  });

  it("treats an existing local server named by the official registryName as already installed", async () => {
    const calls = mcpApi({ registry: ["amap-maps"] });
    expect(await installItem("mcp", { id: "@amap/amap-maps", name: "高德地图", inputs: { AMAP_MAPS_API_KEY: "k" } }))
      .toMatchObject({ ok: false, code: "already-installed" });
    expect(calls.some((call) => call.method === "POST" && call.path === "/api/mcp/servers")).toBe(false);
    expect(calls.some((call) => call.path === "/api/mcp/runtime-check")).toBe(false);
  });
});

describe("failures in words", () => {
  it("tells a network failure, an unavailable market and an invalid item apart", async () => {
    fixture.api.mockRejectedValue(new TypeError("Failed to fetch"));
    expect(await installItem("skills", { id: "a", name: "A", text: "x" })).toMatchObject({ ok: false, code: "network", reason: t("market.install.network") });
    fixture.api.mockRejectedValue(new ApiError("技能库未启用：先在设置里打开技能库", 409));
    expect(await installItem("skills", { id: "b", name: "B", text: "x" })).toMatchObject({ ok: false, code: "unavailable", reason: "技能库未启用：先在设置里打开技能库" });
    fixture.api.mockRejectedValue(new ApiError("技能包不是有效的 SKILL.md", 400));
    expect(await installItem("skills", { id: "c", name: "C", text: "x" })).toMatchObject({ ok: false, code: "invalid", reason: "技能包不是有效的 SKILL.md" });
  });

  it("knows when a template's bots are all gone, and admits when it never recorded them", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
      removeItem: (key: string) => { store.delete(key); },
    });
    rememberTemplateBots("seo-growth", ["SEO 增长团队", "写手"]);
    // 两个都还在：已安装是真的。
    expect(templateBotsGone("seo-growth", ["SEO 增长团队", "写手", "别的"])).toBe(false);
    expect(templateBotsGone("seo-growth", ["别的"])).toBe(true);
    // 没记录过的模板不猜：仍按已安装显示。
    expect(templateBotsGone("never-installed", [])).toBe(false);
    vi.unstubAllGlobals();
  });
});
