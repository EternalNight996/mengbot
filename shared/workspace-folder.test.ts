import { describe, expect, it } from "vitest";
import { workspaceNameFromFolder } from "./workspace-folder";

describe("workspaceNameFromFolder", () => {
  it("uses the last segment of Windows and POSIX paths", () => {
    expect(workspaceNameFromFolder("E:\\Projects\\my-new-video")).toBe("my-new-video");
    expect(workspaceNameFromFolder("E:\\Projects\\my-new-video\\")).toBe("my-new-video");
    expect(workspaceNameFromFolder("/home/me/work/")).toBe("work");
    expect(workspaceNameFromFolder("  /Users/ann/Website  ")).toBe("Website");
  });
  it("gives no suggestion for drive roots, empty input or overlong names", () => {
    expect(workspaceNameFromFolder("E:\\")).toBe("");
    expect(workspaceNameFromFolder("/")).toBe("");
    expect(workspaceNameFromFolder("   ")).toBe("");
    expect(workspaceNameFromFolder("C:\\" + "a".repeat(120))).toHaveLength(80);
  });
});
