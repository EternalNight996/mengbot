import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  applyAppOverrides,
  applyOverrides,
  filterTeamCatalog,
  hiddenTemplatePaths,
  normalizeOverrides,
  rankItems,
  readOverrides,
} from "../apps/market/scripts/overrides.mjs";

const temporaryDirectories = [];
function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "market-overrides-"));
  temporaryDirectories.push(dir);
  return dir;
}
afterAll(() => {
  for (const dir of temporaryDirectories) fs.rmSync(dir, { recursive: true, force: true });
});

const skill = (id, extra = {}) => ({ kind: "skill", id, title: id, summary: "", tags: [], regions: ["cn"], ...extra });
const team = (id, extra = {}) => ({ kind: "team", id, title: id, summary: "", tags: [], regions: ["cn"], ...extra });

describe("normalizeOverrides", () => {
  it("keeps only the fields the build understands", () => {
    const store = normalizeOverrides({
      items: {
        "skills:a": { hidden: true, featured: true, title: " 标题 ", summary: " 摘要 ", tags: [" x ", ""], junk: 1 },
        "skills:b": { featured: false },
        "skills:c": "nope",
      },
    });
    expect(store["skills:a"]).toEqual({ hidden: true, featured: true, title: "标题", summary: "摘要", tags: ["x"] });
    expect(store["skills:b"]).toEqual({ featured: false });
    expect(store["skills:c"]).toBeUndefined();
  });
});

describe("applyOverrides", () => {
  it("drops hidden items from every shelf", () => {
    const items = [skill("a"), team("t"), skill("b")];
    const visible = applyOverrides(items, normalizeOverrides({ items: { "skills:a": { hidden: true }, "teams:t": { hidden: true } } }));
    expect(visible.map((item) => item.id)).toEqual(["b"]);
  });

  it("recommended items lead and keep the curated order inside each group", () => {
    const items = [skill("a"), skill("b"), skill("c"), skill("d")];
    const ranked = applyOverrides(items, normalizeOverrides({ items: { "skills:c": { featured: true }, "skills:a": { featured: true } } }));
    expect(ranked.map((item) => item.id)).toEqual(["a", "c", "b", "d"]);
  });

  it("applies the console's title, summary and tags over the catalog", () => {
    const [entry] = applyOverrides([skill("a", { title: "旧标题", summary: "旧摘要", tags: ["old"] })], normalizeOverrides({
      items: { "skills:a": { title: "新标题", summary: "新摘要", tags: ["new"] } },
    }));
    expect(entry).toMatchObject({ title: "新标题", summary: "新摘要", tags: ["new"] });
  });

  it("lets 取消推荐 override the catalog's own featured flag", () => {
    const [entry] = applyOverrides([team("t", { featured: true })], normalizeOverrides({ items: { "teams:t": { featured: false } } }));
    expect(entry.featured).toBe(false);
  });

  it("keeps the catalog's featured flag when the console never touched it", () => {
    const [entry] = applyOverrides([team("t", { featured: true })], {});
    expect(entry.featured).toBe(true);
  });
});

describe("rankItems", () => {
  it("is stable: equal flags keep their incoming order", () => {
    const ranked = rankItems([{ id: "a" }, { id: "b" }, { id: "c", featured: true }]);
    expect(ranked.map((item) => item.id)).toEqual(["c", "a", "b"]);
  });
});

describe("hiddenTemplatePaths", () => {
  it("names the team folders and install packages a hidden template leaves behind", () => {
    const hidden = hiddenTemplatePaths({
      "teams:seo-growth": { hidden: true },
      "workflows:ao-wf-001": { hidden: true },
      "staff:ao-role-x": { hidden: true },
      "skills:skills-sh/a": { hidden: true },
      "teams:visible": {},
    });
    expect([...hidden.teams]).toEqual(["seo-growth"]);
    expect([...hidden.packages].sort()).toEqual(["ao-role-x", "ao-wf-001", "seo-growth"]);
  });
});

describe("filterTeamCatalog", () => {
  it("drops hidden teams, applies the console's edits and ranks featured first", () => {
    const catalog = {
      format: "mengbot.catalog",
      version: 1,
      teams: [
        { slug: "a", name: "A", summary: "" },
        { slug: "b", name: "B", summary: "" },
        { slug: "c", name: "C", summary: "", featured: true },
      ],
    };
    const filtered = filterTeamCatalog(catalog, normalizeOverrides({
      items: { "teams:a": { hidden: true }, "teams:b": { name: "ignored", title: "B2", featured: true } },
    }));
    expect(filtered.teams.map((entry) => entry.slug)).toEqual(["b", "c"]);
    expect(filtered.teams[0].name).toBe("B2");
    expect(filtered.format).toBe("mengbot.catalog");
  });
});

describe("applyAppOverrides", () => {
  it("keeps hidden apps out of the client index", () => {
    const apps = [{ id: "feishu" }, { id: "wecom" }];
    const kept = applyAppOverrides(apps, normalizeOverrides({ items: { "apps:feishu": { hidden: true } } }));
    expect(kept.map((app) => app.id)).toEqual(["wecom"]);
  });
});

describe("readOverrides", () => {
  it("reads a snapshot written by the console", () => {
    const dir = tempDir();
    const file = path.join(dir, "overrides.json");
    fs.writeFileSync(file, JSON.stringify({ items: { "skills:a": { hidden: true } } }));
    expect(readOverrides(file)).toEqual({ "skills:a": { hidden: true } });
  });

  it("treats a missing or broken file as nothing hidden", () => {
    const dir = tempDir();
    const broken = path.join(dir, "broken.json");
    fs.writeFileSync(broken, "{");
    expect(readOverrides(path.join(dir, "missing.json"))).toEqual({});
    expect(readOverrides(broken)).toEqual({});
  });
});
