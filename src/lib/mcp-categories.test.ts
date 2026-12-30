import { describe, expect, it } from "vitest";
import {
  MCP_CATEGORIES,
  filterMcpsByCategory,
  groupMcpsByCategory,
  isVideoMcp,
  mcpCategoryCounts,
  mcpCategoryLabel,
  mcpCategoryLabelOf,
  mcpVersionDay,
  normalizeMcpCategory,
  partitionMcpsByAvailability,
  sortMcpsNewestFirst,
  splitMcpShelf,
} from "./mcp-categories";

type Row = { id: string; title: string; summary: string; category: string; tags: string[]; version: string; featured: boolean };
const row = (id: string, title: string, category: string, extra: Partial<Row> = {}): Row => ({
  id, title, summary: extra.summary ?? "", category, tags: extra.tags ?? [category], version: extra.version ?? "2026-11-08", featured: extra.featured ?? false,
});

describe("unified MCP categories", () => {
  it("lists the eleven Chinese shelves in display order with video creation first", () => {
    expect(MCP_CATEGORIES.map((category) => category.label)).toEqual([
      "视频创作", "搜索与资讯", "开发工具", "浏览器自动化", "文档办公", "金融数据", "社交通讯", "生活出行", "知识与记忆", "设计与创意", "其他",
    ]);
    expect(MCP_CATEGORIES[0]?.id).toBe("video");
    for (const category of MCP_CATEGORIES) expect(mcpCategoryLabel(category.id)).toBe(category.label);
  });

  it("recognises video creation from the raw category, titles, tags or summaries, and never from a social-media label", () => {
    const douyin = row("zephyr/douyin-mcp-server", "抖音小助手（by 云中江树）", "entertainment-and-media", { summary: "提取抖音无水印视频链接、视频文案", tags: ["entertainment-and-media"] });
    expect(isVideoMcp(douyin)).toBe(true);
    expect(normalizeMcpCategory(douyin)).toBe("video");
    for (const title of ["剪映助手", "即梦 Seedance 视频生成", "短剧脚本工坊", "智能字幕与配音", "Short video studio", "AI 影视剪辑"]) {
      expect(isVideoMcp(row("future/" + title, title, "other")), title).toBe(true);
      expect(normalizeMcpCategory(row("future/" + title, title, "other")), title).toBe("video");
    }
    expect(isVideoMcp(row("future/tag", "Neutral name", "other", { tags: ["video-generation"] }))).toBe(true);
    expect(isVideoMcp(row("future/summary", "Neutral name", "other", { summary: "为创作者生成配音和字幕" }))).toBe(true);
    // 社交媒体 is a social label, not a media-production signal; the live market has three such chat bots.
    for (const social of [
      row("tencent/11555", "ChatGPT微信机器人", "社交媒体", { summary: "支持文本、语音和图片", tags: ["社交媒体"] }),
      row("tencent/10854", "企业微信机器人消息服务器", "社交媒体", { tags: ["社交媒体"] }),
      row("@open-dingtalk/dingtalk-mcp", "钉钉MCP", "communication"),
    ]) {
      expect(isVideoMcp(social), social.title).toBe(false);
      expect(normalizeMcpCategory(social), social.title).toBe("social");
    }
    expect(isVideoMcp({})).toBe(false);
  });

  it("maps the market's mixed English and Chinese labels onto the unified shelves", () => {
    const cases: Array<[string, string, string?]> = [
      ["browser-automation", "Fetch网页内容抓取", "browser"],
      ["浏览器自动化", "Playwright浏览器自动化工具", "browser"],
      ["浏览器自动化", "小红书MCP发布器", "browser"],
      ["browser-automation", "Chrome开发者工具MCP", "browser"],
      ["Search", "Jina-AI-MCP-Tools", "search"],
      ["search", "必应搜索中文", "search"],
      ["搜索与信息检索", "Serper多语言搜索", "search"],
      ["搜索与信息检索", "微信读书", "search"],
      ["developer-tools", "@supabase-community/supabase-mcp", "developer"],
      ["开发者工具", "时间服务", "developer"],
      ["数据库与文件", "MySQL MCP 服务器", "developer"],
      ["文档工具", "PDF2MD PDF转Markdown工具", "documents"],
      ["文档工具", "Excel-MCP服务", "documents"],
      ["other", "ChatPPT-MCP", "documents"],
      ["finance", "天眼查MCP", "finance"],
      ["数据库与文件", "MCP股票数据服务器", "finance"],
      ["communication", "钉钉MCP", "social"],
      ["location-services", "@amap/amap-maps", "lifestyle"],
      ["位置服务", "百度地图", "lifestyle"],
      ["travel-and-transportation", "12306-MCP车票查询工具", "lifestyle"],
      ["knowledge-and-memory", "MemOS 记忆操作系统", "knowledge"],
      ["设计与创意", "MasterGo设计协作工具", "design"],
      ["other", "麦当劳MCP Server", "other"],
      ["something-new", "Unlabelled plugin", "other"],
    ];
    for (const [category, title, expected] of cases) {
      const entry = row("case/" + title, title, category, { tags: [category] });
      expect(normalizeMcpCategory(entry), title).toBe(expected);
      expect(mcpCategoryLabelOf(entry), title).toBe(mcpCategoryLabel(expected as Parameters<typeof mcpCategoryLabel>[0]));
    }
    expect(normalizeMcpCategory({})).toBe("other");
    expect(normalizeMcpCategory({ title: "RollingGo酒店MCP", category: "search", tags: ["search", "location-services"] })).toBe("lifestyle");
  });

  it("lets title keywords and secondary tags decide when the raw category is a vendor bucket or a vague label", () => {
    // 腾讯产品MCP is a vendor bucket: each entry lands on its real subject instead of one meaningless pile.
    expect(normalizeMcpCategory(row("tencent/11803", "腾讯文档MCP", "腾讯产品MCP", { tags: ["腾讯产品MCP", "文档工具"] }))).toBe("documents");
    expect(normalizeMcpCategory(row("tencent/11764", "元宝搜索MCP", "腾讯产品MCP", { tags: ["腾讯产品MCP", "搜索与信息检索", "浏览器自动化"] }))).toBe("search");
    expect(normalizeMcpCategory(row("tencent/11721", "TDesign MCP Server", "腾讯产品MCP", { tags: ["腾讯产品MCP", "设计与创意"] }))).toBe("design");
    expect(normalizeMcpCategory(row("tencent/11698", "云开发MCP", "腾讯产品MCP", { tags: ["腾讯产品MCP", "开发者工具"] }))).toBe("developer");
    expect(normalizeMcpCategory(row("tencent/11471", "腾讯位置服务", "腾讯产品MCP", { tags: ["腾讯产品MCP", "位置服务"] }))).toBe("lifestyle");
    expect(normalizeMcpCategory(row("tencent/11710", "腾讯云日志服务CLS", "腾讯产品MCP", { tags: ["腾讯产品MCP"] }))).toBe("developer");
    // 内容抓取: Context7 is developer documentation, Hyperbrowser is browser automation.
    expect(normalizeMcpCategory(row("tencent/11602", "Context7 MCP", "内容抓取", { tags: ["内容抓取", "开发者工具"] }))).toBe("developer");
    expect(normalizeMcpCategory(row("tencent/10047", "超浏览器AI自动化", "内容抓取", { tags: ["内容抓取"] }))).toBe("browser");
    expect(normalizeMcpCategory(row("tencent/99999", "Future scraper", "内容抓取", { tags: ["内容抓取"] }))).toBe("search");
    // Figma is published under 开发者工具 but is a design tool; Chrome DevTools is the opposite case.
    expect(normalizeMcpCategory(row("tencent/10018", "Figma", "开发者工具"))).toBe("design");
    expect(normalizeMcpCategory(row("tencent/11721", "TDesign MCP Server", "developer-tools"))).toBe("design");
    expect(normalizeMcpCategory(row("@ChromeDevTools/chrome-devtools-mcp", "Chrome开发者工具MCP", "browser-automation"))).toBe("browser");
  });
});

describe("newest-first MCP order", () => {
  it("reads only a real leading ISO date from the version label", () => {
    expect(mcpVersionDay("2026-11-08")).toBe(Date.UTC(2026, 10, 8));
    expect(mcpVersionDay("2026-11-08T09:30:00Z")).toBe(Date.UTC(2026, 10, 8));
    for (const undated of ["", "1.0.0", "v2026-11-08", "latest", "2026-02-31", "2026-13-01", "2026-11-8", undefined]) {
      expect(mcpVersionDay(undated), String(undated)).toBe(0);
    }
  });

  it("orders by version date descending, then featured, then title, with undated entries last and full ties stable", () => {
    const rows = [
      row("same-b", "Beta", "developer", { version: "2026-11-08" }),
      row("undated-b", "Zulu two", "developer", { version: "" }),
      row("old", "Older", "developer", { version: "2025-10-13", featured: true }),
      row("same-a", "Alpha", "developer", { version: "2026-11-08" }),
      row("bad", "Aardvark", "developer", { version: "1.0.0" }),
      row("new", "November", "developer", { version: "2026-11-08", featured: false }),
      row("featured", "Zed featured", "developer", { version: "2026-11-08", featured: true }),
      row("undated-a", "Bravo two", "developer", { version: "not-a-date", featured: true }),
      row("march", "March", "developer", { version: "2026-03-11", featured: true }),
      row("tie-1", "Same title", "developer", { version: "2025-01-01" }),
      row("tie-2", "Same title", "developer", { version: "2025-01-01" }),
    ];
    const snapshot = rows.map((item) => item.id);
    const sorted = sortMcpsNewestFirst(rows);
    expect(sorted.map((item) => item.id)).toEqual([
      // same day 2026-11-08: featured first, then title; the older featured entry never jumps a newer date
      "featured", "same-a", "same-b", "new",
      // 2026-03-11 featured, then 2025 dates newest first; same day with only one featured entry
      "march", "old", "tie-1", "tie-2",
      // undated: featured first, then title; invalid labels sort with the undated instead of as year 1
      "undated-a", "bad", "undated-b",
    ]);
    expect(sorted).toHaveLength(rows.length);
    expect(new Set(sorted.map((item) => item.id)).size).toBe(rows.length);
    expect(rows.map((item) => item.id)).toEqual(snapshot);
  });

  it("keeps the published order for entries that tie on date, featured and title", () => {
    const first = row("first", "Same", "other", { version: "2026-01-01" });
    const second = { ...first, id: "second" };
    expect(sortMcpsNewestFirst([first, second]).map((item) => item.id)).toEqual(["first", "second"]);
    expect(sortMcpsNewestFirst([second, first]).map((item) => item.id)).toEqual(["second", "first"]);
  });
});

describe("MCP shelf grouping and filtering", () => {
  const rows: Row[] = [
    row("douyin", "抖音小助手", "entertainment-and-media", { version: "2026-11-08", summary: "视频文案" }),
    row("fetch", "Fetch网页内容抓取", "browser-automation", { version: "2026-11-08" }),
    row("amap", "高德地图", "location-services", { version: "2026-11-08" }),
    row("chatppt", "ChatPPT-MCP", "other", { version: "2026-11-08", tags: ["other"] }),
    row("hotel", "RollingGo酒店MCP", "search", { version: "2026-11-08", tags: ["search", "location-services"] }),
    row("old-mysql", "MySQL MCP 服务器", "数据库与文件", { version: "2025-04-22" }),
    row("short-drama", "短剧工坊", "other", { version: "2026-12-01", summary: "短剧" }),
  ];

  it("counts every entry once, including zero-count shelves for the pills", () => {
    const counts = mcpCategoryCounts(rows);
    expect(counts.all).toBe(7);
    expect(counts.categories.map((option) => option.id)).toEqual(MCP_CATEGORIES.map((category) => category.id));
    expect(Object.fromEntries(counts.categories.map((option) => [option.id, option.count]))).toMatchObject({
      video: 2, browser: 1, lifestyle: 2, documents: 1, developer: 1, search: 0, finance: 0, social: 0, knowledge: 0, design: 0, other: 0,
    });
    expect(counts.categories.reduce((sum, option) => sum + option.count, 0)).toBe(rows.length);
  });

  it("filters by one unified category without ever touching the raw labels", () => {
    expect(filterMcpsByCategory(rows, "all")).toHaveLength(rows.length);
    expect(filterMcpsByCategory(rows, "video").map((item) => item.id)).toEqual(["douyin", "short-drama"]);
    expect(filterMcpsByCategory(rows, "lifestyle").map((item) => item.id)).toEqual(["amap", "hotel"]);
    expect(filterMcpsByCategory(rows, "documents").map((item) => item.id)).toEqual(["chatppt"]);
    expect(filterMcpsByCategory(rows, "social")).toEqual([]);
  });

  it("groups non-empty shelves in display order, video first", () => {
    const groups = groupMcpsByCategory(rows);
    expect(groups[0]?.id).toBe("video");
    expect(groups.map((group) => group.id)).toEqual(["video", "developer", "browser", "documents", "lifestyle"]);
    expect(groups.flatMap((group) => group.items)).toHaveLength(rows.length);
  });

  it("pins video creation first in the default view and keeps every other entry in the newest-first shelf", () => {
    const { video, latest } = splitMcpShelf(rows);
    expect(video.map((item) => item.id)).toEqual(["short-drama", "douyin"]);
    // Locale collation orders same-day titles; the dates themselves must never go backwards and the 2025 entry is last.
    expect(new Set(latest.map((item) => item.id))).toEqual(new Set(["hotel", "chatppt", "amap", "fetch", "old-mysql"]));
    expect(latest.at(-1)?.id).toBe("old-mysql");
    for (let index = 1; index < latest.length; index += 1) {
      expect(mcpVersionDay(latest[index - 1]!.version)).toBeGreaterThanOrEqual(mcpVersionDay(latest[index]!.version));
    }
    const all = [...video, ...latest].map((item) => item.id).sort();
    expect(all).toEqual(rows.map((item) => item.id).sort());
    // A market with no video entries still yields an ordered latest shelf and an empty video shelf for the hint.
    const noVideo = splitMcpShelf(rows.filter((item) => item.id !== "douyin" && item.id !== "short-drama"));
    expect(noVideo.video).toEqual([]);
    expect(noVideo.latest).toHaveLength(5);
  });

  it("moves unavailable entries behind the available ones without reordering either side", () => {
    const items = ["a", "b", "c", "d", "e"];
    const split = partitionMcpsByAvailability(items, (item) => item === "b" || item === "e");
    expect(split).toEqual({ available: ["a", "c", "d"], unavailable: ["b", "e"] });
  });
});
