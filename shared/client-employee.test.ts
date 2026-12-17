// One desktop client = one employee, in rules the server and the screens both read.
import { describe, expect, it } from "vitest";

import {
  CLIENT_PROOF_STALE_MS,
  boundEmployee,
  clientEmployeeName,
  clientEmployeeWorkspace,
  clientLinkState,
  clientEmployeeKindOf,
  isClientEmployee,
  isWiredClientKind,
  normalizeClientKind,
  planClientHostedMigration,
  safeEmployeeFolderName,
} from "./client-employee";

describe("what an employee is", () => {
  it("knows its client from one field, and a MengBot employee from its absence", () => {
    expect(clientEmployeeKindOf({ clientKind: "dshDesktop" })).toBe("dshDesktop");
    expect(isClientEmployee({ clientKind: "codexDesktop" })).toBe(true);
    expect(isClientEmployee({})).toBe(false);
    expect(isClientEmployee({ clientKind: null })).toBe(false);
    // A hand-edited or older record that names something else is a MengBot employee, not a crash.
    expect(normalizeClientKind("claudeCode")).toBeNull();
    expect(isClientEmployee({ clientKind: "nonsense" })).toBe(false);
  });

  it("offers Codex as a type and refuses to run it: only DeepSeek Harness is wired this release", () => {
    expect(isWiredClientKind("dshDesktop")).toBe(true);
    expect(isWiredClientKind("codexDesktop")).toBe(false);
  });
});

describe("a new employee’s name", () => {
  it("is the client’s own name, numbered after the first employee of that client", () => {
    expect(clientEmployeeName({ kind: "dshDesktop", taken: [] })).toBe("DeepSeek Harness");
    expect(clientEmployeeName({ kind: "dshDesktop", taken: ["小梦"] })).toBe("DeepSeek Harness");
    expect(clientEmployeeName({ kind: "dshDesktop", taken: ["DeepSeek Harness"] })).toBe("DeepSeek Harness 2");
    expect(clientEmployeeName({ kind: "dshDesktop", taken: ["DeepSeek Harness", "deepseek harness 2"] })).toBe("DeepSeek Harness 3");
    // The client as this computer names it wins over the built-in name.
    expect(clientEmployeeName({ kind: "dshDesktop", clientName: "Work Harness", taken: [] })).toBe("Work Harness");
    expect(clientEmployeeName({ kind: "codexDesktop", taken: [] })).toBe("Codex");
  });
});

describe("a new employee’s folder", () => {
  it("is its own folder under the client’s, so a second employee never lands in the first one’s", () => {
    const first = clientEmployeeWorkspace({ root: "C:/Users/ada/Documents/DeepSeek Harness", name: "DeepSeek Harness" });
    const second = clientEmployeeWorkspace({ root: "C:/Users/ada/Documents/DeepSeek Harness", name: "DeepSeek Harness 2" });
    expect(first).toBe("C:/Users/ada/Documents/DeepSeek Harness/DeepSeek Harness");
    expect(second).toBe("C:/Users/ada/Documents/DeepSeek Harness/DeepSeek Harness 2");
    expect(second).not.toBe(first);
    // A trailing separator on the root never doubles up.
    expect(clientEmployeeWorkspace({ root: "C:/x/", name: "a" })).toBe("C:/x/a");
    // Windows-style roots keep their own separator.
    expect(clientEmployeeWorkspace({ root: "C:\\x", name: "a", separator: "\\" })).toBe("C:\\x\\a");
  });

  it("is a folder name every client accepts", () => {
    expect(safeEmployeeFolderName("a/b:c*d?e\"f<g>h|i")).toBe("a-b-c-d-e-f-g-h-i");
    expect(safeEmployeeFolderName("  spaced   name  ")).toBe("spaced name");
    expect(safeEmployeeFolderName("ends with a dot.")).toBe("ends with a dot");
    expect(safeEmployeeFolderName("///")).toBe("-");
    expect(safeEmployeeFolderName("   ")).toBe("employee");
  });
});

describe("the connection an employee shows", () => {
  const base = { linked: true, installed: true };

  it("is connected only while the proof is fresh, and says disconnected otherwise", () => {
    expect(clientLinkState({ ...base, lastProofAt: 1_000, now: 1_000 + CLIENT_PROOF_STALE_MS })).toBe("connected");
    expect(clientLinkState({ ...base, lastProofAt: 1_000, now: 1_000 + CLIENT_PROOF_STALE_MS + 1 })).toBe("disconnected");
    expect(clientLinkState({ ...base, lastProofAt: null, now: 5_000 })).toBe("disconnected");
    // No app and no employee are their own answers, never a guess.
    expect(clientLinkState({ ...base, installed: false, lastProofAt: 5_000, now: 5_000 })).toBe("disconnected");
    expect(clientLinkState({ ...base, linked: false, lastProofAt: 5_000, now: 5_000 })).toBe("disconnected");
  });
});

describe("the removed hosting switch, turned into an employee", () => {
  const root = "/home/ada/Documents/DeepSeek Harness";

  it("creates the DeepSeek Harness employee once and clears the flag", () => {
    const plan = planClientHostedMigration({ ai: { clientHosted: true }, bots: [], at: 1_700_000_000_000, workspaceRoot: root });
    expect(plan.clearsFlag).toBe(true);
    expect(plan.employee).toEqual({
      name: "DeepSeek Harness",
      clientKind: "dshDesktop",
      clientWorkspace: "/home/ada/Documents/DeepSeek Harness/DeepSeek Harness",
      migratedFrom: { clientHosted: true, at: 1_700_000_000_000 },
    });
  });

  it("only clears the flag when that employee is already there, and does nothing without the flag", () => {
    const existing = planClientHostedMigration({
      ai: { clientHosted: true }, bots: [{ name: "小梦", clientKind: "dshDesktop" }], at: 1, workspaceRoot: root,
    });
    expect(existing.clearsFlag).toBe(true);
    expect(existing.employee).toBeUndefined();

    const off = planClientHostedMigration({ ai: { clientHosted: false }, bots: [], at: 1, workspaceRoot: root });
    expect(off).toEqual({ clearsFlag: false });
    const absent = planClientHostedMigration({ ai: {}, bots: [], at: 1, workspaceRoot: root });
    expect(absent).toEqual({ clearsFlag: false });
    const nothing = planClientHostedMigration({ ai: undefined, bots: [], at: 1, workspaceRoot: root });
    expect(nothing).toEqual({ clearsFlag: false });
  });

  it("numbers the migrated employee after the names the place already uses", () => {
    const plan = planClientHostedMigration({
      ai: { clientHosted: true }, bots: [{ name: "DeepSeek Harness" }], at: 1, workspaceRoot: root,
    });
    expect(plan.employee?.name).toBe("DeepSeek Harness 2");
  });
});

describe("the employee an AI card is bound to", () => {
  it("is the first one running in that client, and none when there is none", () => {
    const bots = [{ name: "A" }, { name: "B", clientKind: "dshDesktop" }, { name: "C", clientKind: "dshDesktop" }];
    expect(boundEmployee(bots, "dshDesktop")?.name).toBe("B");
    expect(boundEmployee(bots, "codexDesktop")).toBeNull();
  });
});
