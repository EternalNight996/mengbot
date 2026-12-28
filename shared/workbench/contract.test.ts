import { describe, expect, it } from "vitest";
import {
  DEFAULT_WORKBENCH_LIMITS,
  WORKBENCH_FORMAT,
  WORKBENCH_FORMAT_VERSION,
  parseSemver,
  parseSemverRange,
  satisfiesSemverRange,
  validateWorkbenchPackage,
  type WorkbenchHostFacts,
} from "./contract.ts";
import { workbenchHostFacts } from "./host.ts";

const FACTS = workbenchHostFacts("0.1.36");

/** Minimal valid manifest; tests clone and mutate it to isolate one rule at a time. */
function manifest(): Record<string, any> {
  return {
    format: WORKBENCH_FORMAT,
    formatVersion: WORKBENCH_FORMAT_VERSION,
    id: "sample-workbench",
    name: "Sample workbench",
    tagline: "A sample.",
    icon: "file-text",
    version: "1.2.3",
    host: ">=0.1.36 <1.0.0",
    source: { kind: "official" },
    permissions: ["chat.context", "chat.prefill"],
    capabilities: ["script.plan", "image.generate"],
    tools: ["mcp:agents:generate_image"],
    projectView: "project.list",
    home: {
      hero: { title: "Sample hero", subtitle: "Sample subtitle" },
      quickGroups: [
        {
          id: "group-one",
          title: "Group one",
          description: "First group",
          icon: "file-text",
          tasks: [
            { id: "task-one", title: "Task one", description: "First task", prompt: "Do the first task.", roleId: "writer", tools: [] },
            { id: "task-two", title: "Task two", description: "Second task", prompt: "Make an image." },
          ],
        },
      ],
      experts: [
        { id: "writer", name: "Writer", title: "Script writer", description: "Writes scripts", instructions: "Write clearly." },
      ],
    },
  };
}

function issuesOf(input: unknown, facts: WorkbenchHostFacts = FACTS) {
  const result = validateWorkbenchPackage(input, facts);
  if (result.ok) throw new Error("expected validation to fail");
  return result.issues;
}

describe("semver helpers", () => {
  it("accepts only strict major.minor.patch versions", () => {
    expect(parseSemver("0.1.36")).toEqual({ major: 0, minor: 1, patch: 36 });
    for (const bad of ["1.0", "v1.0.0", "1.0.0-beta.1", "01.2.3", "1.2.x", "", "dev"]) expect(parseSemver(bad)).toBeUndefined();
  });

  it("parses comparator ranges and evaluates them", () => {
    expect(parseSemverRange(">=0.1.36 <1.0.0")?.length).toBe(2);
    expect(parseSemverRange("1.0.0")?.length).toBe(1);
    for (const bad of ["", "^0.1.36", "~0.1.36", ">=1.0.0 || <2.0.0", ">= 1.0.0", ">=1.0", "*"]) expect(parseSemverRange(bad)).toBeUndefined();
    const host = parseSemver("0.1.36")!;
    expect(satisfiesSemverRange(host, ">=0.1.36 <1.0.0")).toBe(true);
    expect(satisfiesSemverRange(host, ">0.1.36")).toBe(false);
    expect(satisfiesSemverRange(host, "=0.1.36")).toBe(true);
    expect(satisfiesSemverRange(host, "<=0.1.35")).toBe(false);
  });
});

describe("validateWorkbenchPackage: shape and text", () => {
  it("accepts a well-formed manifest", () => {
    const result = validateWorkbenchPackage(manifest(), FACTS);
    expect(result.ok).toBe(true);
  });

  it.each([null, undefined, "text", 42, [], true])("rejects a non-object package (%s)", (input) => {
    const issues = issuesOf(input);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ path: "", code: "type" });
  });

  it("reports missing and wrongly typed fields with readable paths", () => {
    const missing = manifest();
    delete missing.name;
    expect(issuesOf(missing)).toContainEqual(expect.objectContaining({ path: "name", code: "required", message: expect.stringContaining("name is required") }));

    const wrong = manifest();
    wrong.home.hero.title = 7;
    expect(issuesOf(wrong)).toContainEqual(expect.objectContaining({ path: "home.hero.title", code: "type", message: expect.stringContaining("must be a string") }));
  });

  it("rejects blank and overlong text", () => {
    const blank = manifest();
    blank.tagline = "   ";
    expect(issuesOf(blank)).toContainEqual(expect.objectContaining({ path: "tagline", code: "value" }));

    const long = manifest();
    long.name = "x".repeat(DEFAULT_WORKBENCH_LIMITS.maxNameChars + 1);
    expect(issuesOf(long)).toContainEqual(expect.objectContaining({ path: "name", code: "limit" }));

    const longPrompt = manifest();
    longPrompt.home.quickGroups[0].tasks[0].prompt = "p".repeat(DEFAULT_WORKBENCH_LIMITS.maxPromptChars + 1);
    expect(issuesOf(longPrompt)).toContainEqual(expect.objectContaining({ path: "home.quickGroups[0].tasks[0].prompt", code: "limit" }));
  });

  it("rejects unknown fields at every level instead of silently ignoring them", () => {
    const input = manifest();
    input.extra = true;
    input.home.hero.extra = 1;
    input.home.quickGroups[0].tasks[0].extra = 2;
    input.home.experts[0].extra = 3;
    input.source.extra = 4;
    const paths = issuesOf(input).filter((issue) => issue.code === "unknown_field").map((issue) => issue.path);
    expect(paths).toEqual([
      "extra",
      "source.extra",
      "home.hero.extra",
      // Experts are checked before quick groups; any stable order is fine as long as every path is reported.
      "home.experts[0].extra",
      "home.quickGroups[0].tasks[0].extra",
    ]);
  });
});

describe("validateWorkbenchPackage: identity, format and compatibility", () => {
  it("rejects wrong format markers and versions", () => {
    const input = manifest();
    input.format = "something.else";
    input.formatVersion = 2;
    const issues = issuesOf(input);
    expect(issues).toContainEqual(expect.objectContaining({ path: "format", code: "unsupported" }));
    expect(issues).toContainEqual(expect.objectContaining({ path: "formatVersion", code: "unsupported" }));
  });

  it("rejects invalid ids and package versions", () => {
    for (const id of ["Bad-Id", "1abc", "a--b", "a_b", "abc ", "-abc", ""]) {
      const input = manifest();
      input.id = id;
      expect(issuesOf(input).some((issue) => issue.path === "id"), id).toBe(true);
    }
    for (const version of ["1.0", "v1.0.0", "1.0.0-beta.1", "1.0.0 "]) {
      const input = manifest();
      input.version = version;
      expect(issuesOf(input)).toContainEqual(expect.objectContaining({ path: "version", code: "format" }));
    }
  });

  it("rejects malformed host ranges and incompatible hosts", () => {
    const malformed = manifest();
    malformed.host = "^0.1.36";
    expect(issuesOf(malformed)).toContainEqual(expect.objectContaining({ path: "host", code: "format" }));

    const tooOld = manifest();
    tooOld.host = ">=1.0.0";
    expect(issuesOf(tooOld)).toContainEqual(
      expect.objectContaining({ path: "host", code: "compatibility", message: "Workbench requires host >=1.0.0, but this host is 0.1.36." }),
    );

    const boundary = manifest();
    boundary.host = ">=0.1.36 <=0.1.36";
    expect(validateWorkbenchPackage(boundary, FACTS).ok).toBe(true);
  });

  it("refuses to pass compatibility when the host version is not a real semver", () => {
    const issues = issuesOf(manifest(), workbenchHostFacts("dev"));
    expect(issues).toContainEqual(expect.objectContaining({ path: "host", code: "compatibility" }));
  });

  it("only accepts official packages and supported permissions/views", () => {
    const input = manifest();
    input.source = { kind: "community" };
    input.permissions = ["chat.context", "engine.shell"];
    input.projectView = "project.board";
    const issues = issuesOf(input);
    expect(issues).toContainEqual(expect.objectContaining({ path: "source.kind", code: "unsupported" }));
    expect(issues).toContainEqual(expect.objectContaining({ path: "permissions[1]", code: "unsupported" }));
    expect(issues).toContainEqual(expect.objectContaining({ path: "projectView", code: "unsupported" }));
  });
});

describe("validateWorkbenchPackage: references and duplicates", () => {
  it("rejects unknown capabilities, icons and tools", () => {
    const input = manifest();
    input.capabilities = ["script.plan", "auto.compose"];
    input.icon = "rocket";
    input.tools = ["mcp:agents:generate_image", "mcp:agents:compose_final_cut"];
    const issues = issuesOf(input);
    expect(issues).toContainEqual(expect.objectContaining({ path: "capabilities[1]", code: "unknown_ref", message: expect.stringContaining("auto.compose") }));
    expect(issues).toContainEqual(expect.objectContaining({ path: "icon", code: "unknown_ref" }));
    expect(issues).toContainEqual(expect.objectContaining({ path: "tools[1]", code: "unknown_ref", message: expect.stringContaining("compose_final_cut") }));
  });

  it("rejects malformed tool selectors and wildcards", () => {
    const input = manifest();
    input.tools = ["*", "mcp:Bad Server:generate_image", "not-a-selector"];
    const issues = issuesOf(input).filter((issue) => issue.path.startsWith("tools["));
    expect(issues.map((issue) => issue.code)).toEqual(["format", "format", "format"]);
    expect(issues[0]!.message).toContain("wildcard");
  });

  it("rejects duplicate permissions, capabilities, tools, ids and task ids", () => {
    const input = manifest();
    input.permissions = ["chat.context", "chat.context"];
    input.capabilities = ["script.plan", "script.plan"];
    input.tools = ["mcp:agents:generate_image", "mcp:agents:generate_image"];
    input.home.quickGroups[0].tasks[0].tools = ["mcp:agents:generate_image", "mcp:agents:generate_image"];
    input.home.quickGroups.push({
      id: "group-one",
      title: "Second group",
      tasks: [{ id: "task-one", title: "Duplicate task", description: "Same id as in the first group", prompt: "Again.", roleId: "writer" }],
    });
    input.home.experts.push({ ...input.home.experts[0] });
    const duplicates = issuesOf(input).filter((issue) => issue.code === "duplicate").map((issue) => issue.path);
    expect(duplicates).toEqual(expect.arrayContaining([
      "permissions[1]",
      "capabilities[1]",
      "tools[1]",
      "home.experts[1].id",
      "home.quickGroups[1].id",
      "home.quickGroups[0].tasks[0].tools[1]",
      "home.quickGroups[1].tasks[0].id",
    ]));
  });

  it("checks role references, task tool subsets and array minimums", () => {
    const input = manifest();
    input.home.quickGroups[0].tasks[0].roleId = "ghost";
    input.home.quickGroups[0].tasks[0].tools = ["mcp:agents:generate_video"];
    const issues = issuesOf(input);
    expect(issues).toContainEqual(expect.objectContaining({ path: "home.quickGroups[0].tasks[0].roleId", code: "unknown_ref" }));
    expect(issues).toContainEqual(expect.objectContaining({ path: "home.quickGroups[0].tasks[0].tools[0]", code: "unknown_ref" }));

    const empty = manifest();
    empty.capabilities = [];
    empty.home.quickGroups = [];
    const emptyIssues = issuesOf(empty);
    expect(emptyIssues).toContainEqual(expect.objectContaining({ path: "capabilities", code: "value" }));
    expect(emptyIssues).toContainEqual(expect.objectContaining({ path: "home.quickGroups", code: "value" }));
  });

  it("collects every issue in one pass", () => {
    const input = manifest();
    input.name = "";
    input.version = "x";
    input.icon = "nope";
    input.capabilities = ["nope"];
    expect(issuesOf(input).length).toBeGreaterThanOrEqual(4);
  });
});

describe("validateWorkbenchPackage: v2 community workbenches", () => {
  function community(): Record<string, any> {
    return { ...manifest(), formatVersion: 2, id: "my-cover-notes", source: { kind: "community" }, author: { name: "张三", url: "https://example.com/author" } };
  }
  it("accepts a community v2 manifest with a display-only author", () => {
    const result = validateWorkbenchPackage(community(), FACTS);
    expect(result.ok).toBe(true);
    if (result.ok) { expect(result.value.formatVersion).toBe(2); expect(result.value.source).toEqual({ kind: "community" }); expect(result.value.author).toEqual({ name: "张三", url: "https://example.com/author" }); }
  });
  it("requires author.name for community and rejects unknown author fields", () => {
    const missing = community(); delete missing.author;
    expect(issuesOf(missing)).toContainEqual(expect.objectContaining({ path: "author", code: "required" }));
    const noName = community(); noName.author = { url: "https://example.com" };
    expect(issuesOf(noName)).toContainEqual(expect.objectContaining({ path: "author.name", code: "required" }));
    const extra = community(); extra.author.avatar = "https://example.com/a.png";
    expect(issuesOf(extra)).toContainEqual(expect.objectContaining({ path: "author.avatar", code: "unknown_field" }));
  });
  it("caps the author name at 40 chars and only accepts credential-free https urls", () => {
    const long = community(); long.author.name = "x".repeat(41);
    expect(issuesOf(long)).toContainEqual(expect.objectContaining({ path: "author.name", code: "limit" }));
    for (const url of ["http://example.com", "javascript:alert(1)", "https://u:p@example.com", "not a url"]) {
      const bad = community(); bad.author.url = url;
      expect(issuesOf(bad)).toContainEqual(expect.objectContaining({ path: "author.url", code: "format" }));
    }
  });
  it("keeps official on v1 and community on v2 only", () => {
    const v1 = community(); v1.formatVersion = 1;
    expect(issuesOf(v1)).toContainEqual(expect.objectContaining({ path: "source.kind", code: "unsupported" }));
    const officialV2 = community(); officialV2.source = { kind: "official" }; delete officialV2.author;
    expect(issuesOf(officialV2)).toContainEqual(expect.objectContaining({ path: "formatVersion", code: "unsupported" }));
    const officialAuthor = manifest(); officialAuthor.author = { name: "Fake" };
    expect(issuesOf(officialAuthor)).toContainEqual(expect.objectContaining({ path: "author", code: "unsupported" }));
  });
  it("reserves official- prefix and rejects ids outside lower-kebab-case", () => {
    const reserved = community(); reserved.id = "official-fake";
    expect(issuesOf(reserved)).toContainEqual(expect.objectContaining({ path: "id", code: "value" }));
    const bad = community(); bad.id = "Bad_ID";
    expect(issuesOf(bad)).toContainEqual(expect.objectContaining({ path: "id", code: "format" }));
  });
  it("checks the v2 host range against the target host facts", () => {
    const future = community(); future.host = ">=0.1.95 <1.0.0";
    expect(issuesOf(future, workbenchHostFacts("0.1.36"))).toContainEqual(expect.objectContaining({ path: "host", code: "compatibility" }));
    expect(validateWorkbenchPackage(future, workbenchHostFacts("0.1.95")).ok).toBe(true);
  });
});
