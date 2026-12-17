// The server’s half: what a creation request may say about the employee it makes, and the one-time migration of the
// removed hosting switch.
import { describe, expect, it, vi } from "vitest";

import {
  defaultClientWorkspace,
  parseClientEmployeeSetup,
  validateClientWorkspacePath,
} from "./client-employee.js";
import { migrateClientHostedEmployee, type ClientHostedEmployeeDraft } from "./client-hosted-migration.js";
import { renameLegacyClientEmployees } from "./client-employee.js";

describe("the employee fields of a creation request", () => {
  it("leaves a request that names no client exactly as it was", () => {
    expect(parseClientEmployeeSetup({ name: "小梦" })).toEqual({ ok: true, clientKind: null, clientWorkspace: null });
    expect(parseClientEmployeeSetup({ clientKind: null, name: "小梦" })).toEqual({ ok: true, clientKind: null, clientWorkspace: null });
  });

  it("gives a DeepSeek Harness employee its own folder when the request names none", () => {
    const checked = parseClientEmployeeSetup({ clientKind: "dshDesktop", name: "小梦" });
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    expect(checked.clientKind).toBe("dshDesktop");
    expect(checked.clientWorkspace).toBe(defaultClientWorkspace("dshDesktop", "小梦"));
    // One folder per employee: the name is part of the path, not the client’s folder itself.
    expect(checked.clientWorkspace).toContain("小梦");
  });

  it("refuses a Codex employee: the type is listed, the connection does not exist yet", () => {
    const checked = parseClientEmployeeSetup({ clientKind: "codexDesktop", name: "Codex" });
    expect(checked.ok).toBe(false);
    if (checked.ok) return;
    expect(checked.error).toContain("not connected yet");
  });

  it("refuses a kind nobody ships, a folder with no client, and a folder that is not a folder", () => {
    expect(parseClientEmployeeSetup({ clientKind: "claudeCode", name: "x" })).toMatchObject({ ok: false });
    expect(parseClientEmployeeSetup({ clientWorkspace: "C:\\Employees\\x", name: "x" })).toMatchObject({ ok: false });
    const relative = parseClientEmployeeSetup({ clientKind: "dshDesktop", clientWorkspace: "Documents/x", name: "x" });
    expect(relative).toMatchObject({ ok: false });
    if (!relative.ok) expect(relative.error).toContain("absolute");
    const climbing = parseClientEmployeeSetup({ clientKind: "dshDesktop", clientWorkspace: "C:\\Employees\\..\\..\\x", name: "x" });
    expect(climbing).toMatchObject({ ok: false });
  });

  it("keeps a folder the person chose, resolved", () => {
    const checked = parseClientEmployeeSetup({ clientKind: "dshDesktop", clientWorkspace: "C:\\Work\\Harness", name: "x" });
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    expect(checked.clientWorkspace).toBe("C:\\Work\\Harness");
  });
});

describe("a workspace path on its own", () => {
  it("accepts an absolute folder, existing or not, and refuses the rest", () => {
    expect(validateClientWorkspacePath("C:\\New\\Folder")).toEqual({ ok: true, clientWorkspace: "C:\\New\\Folder" });
    expect(validateClientWorkspacePath("")).toMatchObject({ ok: false });
    expect(validateClientWorkspacePath(42)).toMatchObject({ ok: false });
    expect(validateClientWorkspacePath("C:\\a\u0000b")).toMatchObject({ ok: false });
    expect(validateClientWorkspacePath("C:\\")).toMatchObject({ ok: false });
    // Windows reserves these names outright, at any depth.
    expect(validateClientWorkspacePath("C:\\work\\con")).toMatchObject({ ok: false });
    expect(validateClientWorkspacePath(`C:\\${"a".repeat(950)}`)).toMatchObject({ ok: false });
  });
});

describe("the removed hosting switch, applied once", () => {
  const base = { ai: { clientHosted: true }, at: 1_700_000_000_000, workspaceRoot: "C:\\Employees" };

  it("creates the employee, then clears the flag, and reports both", () => {
    const created: Array<Record<string, unknown>> = [];
    const clearFlag = vi.fn();
    const report = migrateClientHostedEmployee({
      ...base,
      bots: [],
      create: (employee: ClientHostedEmployeeDraft) => { created.push(employee as unknown as Record<string, unknown>); return "bot-1"; },
      clearFlag,
    });
    expect(report).toEqual({ cleared: true, created: { id: "bot-1", name: "deepseek 小梦" } });
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      name: "deepseek 小梦",
      clientKind: "dshDesktop",
      migratedFrom: { clientHosted: true, at: base.at },
    });
    expect(String(created[0]!.clientWorkspace)).toContain("Employees");
    expect(String(created[0]!.clientWorkspace)).toContain("deepseek 小梦");
    expect(clearFlag).toHaveBeenCalledTimes(1);
  });

  it("creates nothing the second time, because the flag is gone", () => {
    const create = vi.fn(() => "bot-1");
    const clearFlag = vi.fn();
    const report = migrateClientHostedEmployee({ ...base, ai: {}, bots: [], create, clearFlag });
    expect(report).toEqual({ cleared: false });
    expect(create).not.toHaveBeenCalled();
    expect(clearFlag).not.toHaveBeenCalled();
  });

  it("clears the flag without a second employee when one already runs in that client", () => {
    const create = vi.fn(() => "bot-2");
    const clearFlag = vi.fn();
    const report = migrateClientHostedEmployee({
      ...base, bots: [{ id: "bot-2", name: "小梦", clientKind: "dshDesktop" }], create, clearFlag,
    });
    expect(report).toEqual({ cleared: true });
    expect(create).not.toHaveBeenCalled();
    expect(clearFlag).toHaveBeenCalledTimes(1);
  });

  it("leaves the flag in place when the employee cannot be created, so the next boot retries", () => {
    const clearFlag = vi.fn();
    expect(() => migrateClientHostedEmployee({
      ...base, bots: [], clearFlag, create: () => { throw new Error("disk full"); },
    })).toThrow("disk full");
    expect(clearFlag).not.toHaveBeenCalled();
  });
});

describe("the old default labels, tidied once at boot", () => {
  it("gives client employees a personal name and leaves everyone else alone", () => {
    const bots = [
      { id: "a", name: "小梦" },
      { id: "b", name: "DeepSeek Harness", clientKind: "dshDesktop" },
      { id: "c", name: "DeepSeek Harness", clientKind: "dshDesktop" },
      { id: "d", name: "阿福", clientKind: "dshDesktop" },
      { id: "e", name: "deepseek 小满", clientKind: "dshDesktop" },
    ];
    const calls: Array<[string, string]> = [];
    // Renaming writes into the live record, as the store does: the second employee must still get its own name.
    const renamed = renameLegacyClientEmployees(bots, (id, name) => {
      calls.push([id, name]);
      const live = bots.find((bot) => bot.id === id);
      if (live) live.name = name;
    });
    expect(renamed.map((r) => [r.id, r.from, r.to])).toEqual([
      ["b", "DeepSeek Harness", "deepseek 小梦"],
      ["c", "DeepSeek Harness", "deepseek 小星"],
    ]);
    expect(calls).toEqual([["b", "deepseek 小梦"], ["c", "deepseek 小星"]]);
    expect(bots.map((bot) => bot.name)).toEqual(["小梦", "deepseek 小梦", "deepseek 小星", "阿福", "deepseek 小满"]);
  });
});

