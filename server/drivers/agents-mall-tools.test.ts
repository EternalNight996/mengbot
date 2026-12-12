import { describe, expect, it , beforeEach} from "vitest";

import { availableTools, catalogProfileFromEnv, fullInputSchema } from "./agents-catalog.ts";
import { setMarketTemplatesForTests } from "../market/market-templates.ts";
import {
  callMallTool,
  MALL_RESULT_LIMIT,
  MALL_TOOL_DEFINITIONS,
  MALL_TOOL_NAMES,
  MARKET_TOOL_DEFINITIONS,
  mallSearchUrl,
  parseMallPage,
  renderMallSearch,
  searchMall,
  resetMallRateLimitForTests,
  type MallFetcher,
} from "./agents-mall-tools.ts";

const MALL = "https://prompt.mengbot.com.cn";
const ENV = { MB_PROMPT_MALL_BASE: MALL };

const project = (index: number) => ({
  id: `p_${index}`,
  title: `作品 ${index}`,
  tagline: "一条提示词产出的演示",
  type: "game",
  tags: ["FPS", "three.js"],
  accent: "#ffb347",
  author: { id: "u_1", name: "YG" },
  model: { name: "DeepSeek", vendor: "深度求索", short: "DeepSeek" },
  demo: `/uploads/p_${index}/index.html`,
  demoUrl: `/uploads/p_${index}/index.html`,
  prompt: "Build it.",
  promptZh: "做出来。",
  createdAt: "2026-11-13T08:45:42.501Z",
});

function jsonResponse(body: unknown, init: { status?: number; contentLength?: number } = {}) {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { "content-type": "application/json", ...(init.contentLength === undefined ? {} : { "content-length": String(init.contentLength) }) },
  });
}

/** A fetcher that records the URL it was asked for and answers with one canned response. */
function stub(response: Response | (() => Promise<Response>)): { fetcher: MallFetcher; urls: string[] } {
  const urls: string[] = [];
  const fetcher: MallFetcher = async (url) => {
    urls.push(url);
    return typeof response === "function" ? response() : response;
  };
  return { fetcher, urls };
}

const timeout = () => Promise.reject(Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" }));

beforeEach(() => { resetMallRateLimitForTests(); });

describe("the mall search URL", () => {
  it("carries only the arguments that were given, always with a page this tool can read", () => {
    expect(mallSearchUrl({}, ENV)).toBe(`${MALL}/api/projects?limit=20`);
    expect(mallSearchUrl({ q: "提示词", tag: "FPS", model: "DeepSeek", limit: 3 }, ENV))
      .toBe(`${MALL}/api/projects?q=%E6%8F%90%E7%A4%BA%E8%AF%8D&tag=FPS&model=DeepSeek&limit=20`);
    expect(mallSearchUrl({ q: "   " }, ENV)).toBe(`${MALL}/api/projects?limit=20`);
  });

  it("follows MB_PROMPT_MALL_BASE, and the public shop by default", () => {
    expect(mallSearchUrl({}, { MB_PROMPT_MALL_BASE: "http://127.0.0.1:8790/" })).toBe("http://127.0.0.1:8790/api/projects?limit=20");
    expect(mallSearchUrl({}, {})).toBe("https://prompt.mengbot.com.cn/api/projects?limit=20");
  });
});

describe("reading the mall's page", () => {
  it("keeps the fields a turn reads and makes the demo link absolute", () => {
    const page = parseMallPage({ total: 1, items: [project(1)] }, ENV);
    expect(page.total).toBe(1);
    expect(page.items).toEqual([{
      id: "p_1", title: "作品 1", tagline: "一条提示词产出的演示", author: "YG", model: "DeepSeek",
      tags: ["FPS", "three.js"], demoUrl: `${MALL}/uploads/p_1/index.html`,
    }]);
  });

  it("drops rows that make no sense instead of hiding the rest of the shop", () => {
    const page = parseMallPage({ total: 4, items: [null, "x", { title: "no id" }, { id: "p_9" }, project(2)] }, ENV);
    // No id or no title is not a work a turn can use; the good row after them still arrives.
    expect(page.items.map((hit) => hit.id)).toEqual(["p_2"]);
    expect(page.total).toBe(4);
    expect(parseMallPage({}, ENV)).toEqual({ total: 0, items: [] });
    expect(parseMallPage(null, ENV)).toEqual({ total: 0, items: [] });
  });

  it("takes the old demo field and a bare author or model name too", () => {
    const page = parseMallPage({ items: [{ id: "p_1", title: "T", demo: "/uploads/p_1/index.html", author: "YG", model: "DeepSeek" }] }, ENV);
    expect(page.items[0]).toMatchObject({ author: "YG", model: "DeepSeek", tags: [], demoUrl: `${MALL}/uploads/p_1/index.html` });
  });
});

describe("one mall search", () => {
  it("answers with what matched, flattened for the turn", async () => {
    const { fetcher, urls } = stub(jsonResponse({ total: 7, items: [project(1), project(2)] }));
    const outcome = await searchMall({ q: "提示词" }, { fetcher, environment: ENV });
    expect(outcome).toEqual({
      ok: true,
      total: 7,
      items: [
        { id: "p_1", title: "作品 1", tagline: "一条提示词产出的演示", author: "YG", model: "DeepSeek", tags: ["FPS", "three.js"], demoUrl: `${MALL}/uploads/p_1/index.html` },
        { id: "p_2", title: "作品 2", tagline: "一条提示词产出的演示", author: "YG", model: "DeepSeek", tags: ["FPS", "three.js"], demoUrl: `${MALL}/uploads/p_2/index.html` },
      ],
    });
    expect(urls).toEqual([`${MALL}/api/projects?q=%E6%8F%90%E7%A4%BA%E8%AF%8D&limit=20`]);
  });

  it("shows at most five, and says how many more matched", async () => {
    const items = Array.from({ length: 9 }, (_, index) => project(index + 1));
    const { fetcher } = stub(jsonResponse({ total: 9, items }));
    const outcome = await searchMall({ q: "演示" }, { fetcher, environment: ENV });
    expect(outcome.ok && outcome.items).toHaveLength(MALL_RESULT_LIMIT);
    expect(outcome.ok && outcome.total).toBe(9);
    const text = renderMallSearch({ q: "演示" }, outcome);
    expect(text).toContain("The prompt mall has 9 published works");
    expect(text).toContain("showing 5");
    expect(text).toContain("4 more matched but are not shown");
    expect(text).not.toContain("作品 6");
  });

  it("honours a smaller limit and never a larger one", async () => {
    const items = Array.from({ length: 9 }, (_, index) => project(index + 1));
    const outcome = await searchMall({ limit: 2 }, { fetcher: stub(jsonResponse({ total: 9, items })).fetcher, environment: ENV });
    expect(outcome.ok && outcome.items).toHaveLength(2);
    const tooMany = await searchMall({ limit: 99 }, { fetcher: stub(jsonResponse({ total: 9, items })).fetcher, environment: ENV });
    expect(tooMany.ok && tooMany.items).toHaveLength(MALL_RESULT_LIMIT);
  });

  it("reports a non-200 as an answer, not a thrown turn", async () => {
    const { fetcher } = stub(new Response("oops", { status: 503 }));
    const outcome = await searchMall({ q: "x" }, { fetcher, environment: ENV });
    expect(outcome).toEqual({ ok: false, error: "The prompt mall answered HTTP 503." });
    const said = await callMallTool("mall_search", { q: "x" }, { fetcher, environment: ENV });
    expect(said.isError).toBe(true);
    expect(said.text).toContain("HTTP 503");
    expect(said.text).toContain("build it yourself");
  });

  it("reports the eight-second timeout in words", async () => {
    const outcome = await searchMall({ tag: "FPS" }, { fetcher: timeout, environment: ENV });
    expect(outcome).toEqual({ ok: false, error: "The prompt mall could not be reached: it did not answer within 8 seconds." });
    expect(renderMallSearch({ tag: "FPS" }, outcome)).toContain("tag=\"FPS\"");
  });

  it("refuses a body that is not JSON, or one too large to read", async () => {
    expect(await searchMall({}, { fetcher: stub(new Response("<html>", { status: 200 })).fetcher, environment: ENV }))
      .toEqual({ ok: false, error: "The prompt mall did not answer with JSON." });
    const huge = new Response("{}", { status: 200, headers: { "content-length": String(2 * 1024 * 1024) } });
    expect(await searchMall({}, { fetcher: stub(huge).fetcher, environment: ENV }))
      .toEqual({ ok: false, error: "The prompt mall's answer was too large to read." });
  });

  it("says the shop is empty rather than asking for another search", async () => {
    const outcome = await searchMall({ q: "不存在" }, { fetcher: stub(jsonResponse({ total: 0, items: [] })).fetcher, environment: ENV });
    const text = renderMallSearch({ q: "不存在" }, outcome);
    expect(text).toContain("has nothing published");
    expect(text).toContain("do not search again");
  });

  it("refuses a name that is not the mall tool", async () => {
    const said = await callMallTool("mall_delete", {}, { fetcher: stub(jsonResponse({})).fetcher, environment: ENV });
    expect(said).toMatchObject({ isError: true });
  });
});

describe("the mall tool on the wire", () => {
  it("is mounted only for the person's MengBot, last, and read-only", () => {
    const names = [...MARKET_TOOL_DEFINITIONS, ...MALL_TOOL_DEFINITIONS].map((tool) => tool.name);
    expect([...MALL_TOOL_NAMES]).toEqual(names);
    for (const env of [{}, { MB_MENGBOT: "0" }] as Array<Record<string, string>>) {
      expect(availableTools(catalogProfileFromEnv({ MB_BOT_ID: "meng", ...env })).map((tool) => tool.name)).not.toContain("mall_search");
    }
    const mengbot = availableTools(catalogProfileFromEnv({ MB_BOT_ID: "meng", MB_CHIEF_OF_STAFF: "1", MB_MENGBOT: "1" }));
    expect(mengbot.map((tool) => tool.name).slice(-names.length)).toEqual(names);
    const listed = mengbot.find((tool) => tool.name === "mall_search") as { annotations?: Record<string, unknown>; description: string };
    expect(listed.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false, openWorldHint: true });
    // The description carries the guidance: look in the shop before building it again.
    expect(listed.description).toContain("prompt mall");
    expect(listed.description).toContain("before building it yourself");
    const market = mengbot.find((tool) => tool.name === "market_search") as { description: string };
    expect(market.description).toContain("built-in marketplace");
    expect(market.description).toContain("hire");
  });

  it("finds employee templates and points at the page with the full job prompt", async () => {
    setMarketTemplatesForTests(async (kind) => kind === "staff" ? ({
      format: "mengbot.templates", version: 1, kind, total: 1,
      items: [{
        id: "human", title: "人类学家", summary: "文化体系与民族志方法专家。", category: "学术研究", tags: ["人类学"],
        author: "", detailUrl: "https://market.mengbot.com.cn/staff/human.html",
        installUrl: "https://market.mengbot.com.cn/files/packages/zh/human.md", featured: false, version: "", members: [],
      }],
    }) as never : null);
    const said = await callMallTool("market_search", { q: "人类", kind: "staff" }, {});
    expect(said.isError).toBeFalsy();
    expect(said.text).toContain("人类学家");
    expect(said.text).toContain("full job prompt: https://market.mengbot.com.cn/staff/human.html");
    expect(said.text).toContain("install: https://market.mengbot.com.cn/files/packages/zh/human.md");
    setMarketTemplatesForTests(null);
  });

  it("says so when no marketplace template matches", async () => {
    setMarketTemplatesForTests(async (kind) => ({ format: "mengbot.templates", version: 1, kind, total: 0, items: [] }) as never);
    const said = await callMallTool("market_search", { q: "不存在的岗位" }, {});
    expect(said.isError).toBe(true);
    expect(said.text).toContain("No marketplace templates matched");
    setMarketTemplatesForTests(null);
  });

  it("is held to its own schema, with no keyword a provider conversion drops", () => {
    const schema = fullInputSchema("mall_search") as { properties: Record<string, { type: string; minimum?: number; maximum?: number }>; required?: string[] };
    expect(Object.keys(schema.properties)).toEqual(["q", "tag", "model", "limit"]);
    expect(schema.required ?? []).toEqual([]);
    expect(schema.properties.limit).toMatchObject({ type: "integer", minimum: 1, maximum: MALL_RESULT_LIMIT });
    expect(JSON.stringify(MALL_TOOL_DEFINITIONS)).not.toMatch(/"(oneOf|anyOf|allOf|const|format)"/);
  });
});
