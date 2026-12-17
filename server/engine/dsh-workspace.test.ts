// The DeepSeek Harness employee's workspace: its folder is made, the client's workspace list gains one row named after
// the employee, and running it again reuses that row instead of duplicating it.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { ensureDshDesktopWorkspace } from "./dsh-workspace.ts";

const roots: string[] = [];
function home(): string {
  const dir = mkdtempSync(join(tmpdir(), "mb-dsh-workspace-"));
  roots.push(dir);
  return dir;
}
afterEach(() => { for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true }); });

describe("a DeepSeek Harness employee's workspace", () => {
  it("creates the employee's folder and adds a workspace named after it to the client's list", () => {
    const dshHome = home();
    const folder = join(dshHome, "Documents", "DeepSeek Harness", "小梦");
    const result = ensureDshDesktopWorkspace({ name: "小梦", path: folder, env: { DSH_HOME: dshHome } });
    expect(result).toMatchObject({ path: folder, title: "小梦", registered: true, created: true });
    expect(existsSync(folder)).toBe(true);
    const stored = JSON.parse(readFileSync(join(dshHome, "storages", "workspace.json"), "utf8"));
    expect(stored.unit).toEqual({ name: "workspace", version: 2 });
    expect(stored.global.workspaceIds).toContain(result.workspaceId);
    expect(result.workspaceId).toBeTruthy();
    expect(stored.tables.workspaces[result.workspaceId as string]).toMatchObject({ path: folder, title: "小梦", sessionIds: [] });
  });

  it("reuses the same workspace on a second call and never duplicates it", () => {
    const dshHome = home();
    const folder = join(dshHome, "Documents", "DeepSeek Harness", "小梦");
    const first = ensureDshDesktopWorkspace({ name: "小梦", path: folder, env: { DSH_HOME: dshHome } });
    const again = ensureDshDesktopWorkspace({ name: "小梦", path: folder + "\\", env: { DSH_HOME: dshHome } });
    expect(again).toMatchObject({ workspaceId: first.workspaceId, registered: true, created: false });
    const stored = JSON.parse(readFileSync(join(dshHome, "storages", "workspace.json"), "utf8"));
    expect(Object.keys(stored.tables.workspaces)).toHaveLength(1);
    expect(stored.global.workspaceIds).toHaveLength(1);
  });

  it("keeps the person's existing workspaces when adding the employee's", () => {
    const dshHome = home();
    mkdirSync(join(dshHome, "storages"), { recursive: true });
    writeFileSync(join(dshHome, "storages", "workspace.json"), JSON.stringify({
      unit: { name: "workspace", version: 2 },
      global: { initialized: true, defaultWorkspaceId: "existing", workspaceIds: ["existing"], archivedSessionIds: ["session-a"], pinnedSessionIds: [] },
      tables: { workspaces: { existing: { path: "E:\\Desktop\\worker", title: "worker", sessionIds: ["session-a"], createdAt: "2026-12-04T12:05:20.732Z", updatedAt: "2026-12-08T19:01:11.272Z" } } },
    }));
    const folder = join(dshHome, "Documents", "DeepSeek Harness", "小满");
    const result = ensureDshDesktopWorkspace({ name: "小满", path: folder, env: { DSH_HOME: dshHome } });
    expect(result.registered).toBe(true);
    const stored = JSON.parse(readFileSync(join(dshHome, "storages", "workspace.json"), "utf8"));
    expect(stored.global.defaultWorkspaceId).toBe("existing");
    expect(stored.global.archivedSessionIds).toEqual(["session-a"]);
    expect(stored.tables.workspaces.existing.title).toBe("worker");
    expect(stored.global.workspaceIds).toEqual(["existing", result.workspaceId]);
  });

  it("still creates the folder and says why when the client's list cannot be read", () => {
    const dshHome = home();
    mkdirSync(join(dshHome, "storages"), { recursive: true });
    writeFileSync(join(dshHome, "storages", "workspace.json"), "{ not json");
    const folder = join(dshHome, "Documents", "DeepSeek Harness", "小安");
    const result = ensureDshDesktopWorkspace({ name: "小安", path: folder, env: { DSH_HOME: dshHome } });
    expect(result.registered).toBe(false);
    expect(result.reason).toBeTruthy();
    expect(existsSync(folder)).toBe(true);
  });
});
