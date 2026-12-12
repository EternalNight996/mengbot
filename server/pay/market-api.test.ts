import { describe, expect, it } from "vitest";

import { actorKey, catalogOf, countRows, marketDetailUrl, marketInstallUrl, marketMembers, marketVersion, marketWireItem, parseMarketEvent } from "./market-api.ts";

const BASE = "https://market.mengbot.com.cn";
const item = { id: "skills-sh/playwright-cli", title: "Playwright 浏览器自动化", summary: "驱动浏览器", category: "技能", tags: ["browser"], author: "microsoft" };

describe("market detail addresses", () => {
  it("points at the static page the build wrote, with the id's slash as a tilde", () => {
    expect(marketDetailUrl(BASE, "skills", "skills-sh/playwright-cli")).toBe(BASE + "/skills/skills-sh~playwright-cli.html");
    expect(marketDetailUrl(BASE, "apps", "acme/one")).toBe(BASE + "/connectors/app/acme~one.html");
    expect(marketDetailUrl(BASE, "mcp", "x")).toBe(BASE + "/connectors/mcp/x.html");
    expect(marketDetailUrl(BASE, "teams", "qa-squad")).toBe(BASE + "/teams/qa-squad.html");
  });

  it("uses the /intl storefront for the global region", () => {
    expect(marketDetailUrl(BASE, "staff", "writer", "global")).toBe(BASE + "/intl/staff/writer.html");
  });

  it("carries an install package only when the source data names one", () => {
    expect(marketInstallUrl(BASE, { extra: { installUrl: "files/packages/zh/x.md" } })).toBe(BASE + "/files/packages/zh/x.md");
    expect(marketInstallUrl(BASE, { extra: { installUrl: "https://example.test/x.md" } })).toBe("https://example.test/x.md");
    expect(marketInstallUrl(BASE, { extra: {} })).toBeNull();
    expect(marketInstallUrl(BASE, undefined)).toBeNull();
  });
});

describe("an item as the API publishes it", () => {
  it("keeps the static page address and the counts, and lets the admin's words win", () => {
    const wire = marketWireItem({
      base: BASE, region: "cn", type: "skills", item,
      override: { title: "手改标题", summary: "手改摘要", featured: true, tags: ["a"] },
      counts: { views: 12, likes: 3, installs: 1 },
    });
    expect(wire).toMatchObject({
      type: "skills", id: "skills-sh/playwright-cli", title: "手改标题", summary: "手改摘要",
      featured: true, tags: ["a"], detailUrl: BASE + "/skills/skills-sh~playwright-cli.html",
      stats: { views: 12, likes: 3, installs: 1 },
    });
    expect(wire.installUrl).toBeUndefined();
  });

  it("counts zero for an item nobody touched", () => {
    const wire = marketWireItem({ base: BASE, region: "cn", type: "apps", item: { ...item, id: "app-1" } });
    expect(wire.stats).toEqual({ views: 0, likes: 0, installs: 0 });
    expect(wire.featured).toBe(false);
  });
});

describe("the version a card shows", () => {
  it("prefers the console's label, then the item's own, then the day it went up", () => {
    expect(marketVersion({ id: "a", published: "2026-11-08" }, { version: "1.2.3" })).toBe("1.2.3");
    expect(marketVersion({ id: "a", published: "2026-11-08", version: "0.9.0" }, {})).toBe("0.9.0");
    expect(marketVersion({ id: "a", published: "2026-11-08", extra: { version: "7" } }, undefined)).toBe("7");
    expect(marketVersion({ id: "a", published: "2026-11-08" }, undefined)).toBe("2026-11-08");
    expect(marketVersion({ id: "a" }, undefined)).toBe("");
    const wire = marketWireItem({ base: BASE, region: "cn", type: "skills", item, raw: { published: "2026-11-08" } });
    expect(wire.version).toBe("2026-11-08");
  });
});

describe("the people inside a pack", () => {
  it("sends a workflow's members with absolute avatar URLs so a card can stack them", () => {
    const raw = {
      id: "ao-wf-001",
      extra: {
        membersList: [
          { name: "学习规划师", emoji: "📚", color: "#10B981", avatar: "/assets/avatars/academic-study-planner.svg" },
          { name: "历史学家", emoji: "📜", color: "#B45309", avatar: "https://cdn.example.test/a.svg" },
        ],
      },
    };
    expect(marketMembers(raw, BASE)).toEqual([
      { name: "学习规划师", avatar: BASE + "/assets/avatars/academic-study-planner.svg", emoji: "📚", color: "#10B981" },
      { name: "历史学家", avatar: "https://cdn.example.test/a.svg", emoji: "📜", color: "#B45309" },
    ]);
    const wire = marketWireItem({ base: BASE, region: "cn", type: "workflows", item: { ...item, id: "ao-wf-001" }, raw });
    expect(wire.members).toHaveLength(2);
  });

  it("keeps a single-person pack on the employee card and ignores junk", () => {
    const one = marketWireItem({ base: BASE, region: "cn", type: "staff", item: { ...item, id: "role-1" }, raw: { extra: { membersList: [{ name: "作者" }] } } });
    expect(one.members).toBeUndefined();
    expect(marketMembers({ extra: { membersList: [{ name: "" }, "x", null] } }, BASE)).toEqual([]);
    expect(marketMembers(undefined, BASE)).toEqual([]);
    expect(marketMembers({ extra: { membersList: Array.from({ length: 9 }, (_, i) => ({ name: "m" + i })) } }, BASE)).toHaveLength(4);
    // A data: avatar is not an address a client should load.
    expect(marketMembers({ extra: { membersList: [{ name: "a", avatar: "data:image/png;base64,AAAA" }] } }, BASE)[0]?.avatar).toBe("");
  });
});

describe("the published catalog", () => {
  it("leaves hidden items out and keeps the admin's order-independent overrides", () => {
    const items = [{ ...item }, { id: "skills-sh/other", title: "另一个", summary: "", category: "", tags: [], author: "" }];
    const catalog = catalogOf({
      base: BASE, region: "cn", type: "skills", items, rows: [], counts: new Map(),
      overrides: { "skills:skills-sh/other": { hidden: true } },
    });
    expect(catalog.map((entry) => entry.id)).toEqual(["skills-sh/playwright-cli"]);
  });

  it("puts the console's recommendations first and keeps the curated order under them", () => {
    const items = [
      { ...item, id: "a", title: "A" },
      { ...item, id: "b", title: "B" },
      { ...item, id: "c", title: "C" },
      { ...item, id: "d", title: "D" },
    ];
    const catalog = catalogOf({
      base: BASE, region: "cn", type: "skills", items, rows: [], counts: new Map(),
      overrides: { "skills:b": { featured: true }, "skills:d": { hidden: true } },
    });
    expect(catalog.map((entry) => entry.id)).toEqual(["b", "a", "c"]);
    expect(catalog[0]!.featured).toBe(true);
  });
});

describe("interaction events", () => {
  it("accepts the three kinds and hashes the actor so no device id is stored", () => {
    for (const kind of ["view", "like", "install"]) {
      const event = parseMarketEvent({ type: "skills", id: item.id, kind, actor: "device-123", client: "desktop", version: "0.1.179" });
      expect(event).toMatchObject({ type: "skills", id: item.id, kind, client: "desktop", version: "0.1.179" });
      expect(event!.actor).toBe(actorKey("device-123"));
      expect(event!.actor).not.toContain("device-123");
    }
  });

  it("refuses anything the storefront could not have meant", () => {
    for (const body of [null, "x", [], {}, { type: "nope", id: "x", kind: "view" }, { type: "skills", id: "", kind: "view" },
      { type: "skills", id: "x", kind: "click" }, { type: "skills", id: "x" }]) {
      expect(parseMarketEvent(body)).toBeNull();
    }
  });

  it("counts views, likes and installs per item", () => {
    const counts = countRows([
      { type: "skills", item_id: "a", kind: "view", n: 5 },
      { type: "skills", item_id: "a", kind: "like", n: "2" },
      { type: "skills", item_id: "a", kind: "install", n: 1 },
      { type: "apps", item_id: "b", kind: "view", n: 7 },
    ]);
    expect(counts.get("skills:a")).toEqual({ views: 5, likes: 2, installs: 1 });
    expect(counts.get("apps:b")).toEqual({ views: 7, likes: 0, installs: 0 });
  });
});
