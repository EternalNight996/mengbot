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
import { installItem, installedIds, isInstalled, refreshMarketInstalled, resetMarketInstalled, rememberTemplateBots, templateBotsGone } from "./market-install";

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

  it("does not pretend an MCP market entry installs itself", async () => {
    expect(await installItem("mcp", { id: "@modelcontextprotocol/fetch", name: "Fetch" }))
      .toMatchObject({ ok: false, code: "not-installable", reason: t("market.install.mcpNotInstallable") });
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
