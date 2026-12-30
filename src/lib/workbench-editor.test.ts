import { describe, expect, it } from "vitest";
import { exportWorkbenchJson, newCommunityWorkbench, nextWorkbenchVersion, workbenchIssueField } from "./workbench-editor.ts";
describe("workbench editor helpers", () => {
  it("creates a structurally valid v2 community draft that can be saved", () => {
    const draft = newCommunityWorkbench(" 张三 ");
    expect(draft).toMatchObject({ formatVersion: 2, source: { kind: "community" }, author: { name: "张三" }, version: "1.0.0" });
  });
  it("bumps only the patch component and rejects non-semver", () => {
    expect(nextWorkbenchVersion("1.2.9")).toBe("1.2.10");
    expect(nextWorkbenchVersion("0.0.0")).toBe("0.0.1");
    expect(nextWorkbenchVersion("1.2")).toBeUndefined();
    expect(nextWorkbenchVersion("v1.2.3")).toBeUndefined();
  });
  it("exports pretty plain JSON with trailing newline", () => {
    const draft = newCommunityWorkbench("张三"); const text = exportWorkbenchJson(draft);
    expect(text.endsWith("\n")).toBe(true);
    expect(JSON.parse(text)).toEqual(draft);
  });
  it("maps issue paths to the editor field that should receive focus", () => {
    expect(workbenchIssueField("author.name")).toBe("basic");
    expect(workbenchIssueField("home.hero.title")).toBe("hero");
    expect(workbenchIssueField("home.quickGroups[0].tasks[1].prompt")).toBe("groups");
    expect(workbenchIssueField("home.experts[2].instructions")).toBe("experts");
    expect(workbenchIssueField("tools[0]")).toBe("permissions");
    expect(workbenchIssueField("home")).toBe("summary");
  });
});
