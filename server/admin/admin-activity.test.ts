import { describe, expect, it } from "vitest";

import { configChangeRows } from "./admin-activity.ts";

describe("the settings audit", () => {
  it("records sign-in allow-list changes, including the address list", () => {
    const rows = configChangeRows(
      { signIn: { admins: ["old@example.test"], members: [], ips: [] } },
      { signIn: { admins: ["new@example.test"], members: ["@team.test"], ips: ["10.0.0.0/8"] } },
    );
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row).toMatchObject({ category: "people", action: "people.update", target: { kind: "settings" } });
    expect(row!.changed).toEqual(expect.arrayContaining(["signIn.admins", "signIn.members", "signIn.ips"]));
    expect(row!.after).toMatchObject({ "signIn.ips": ["10.0.0.0/8"] });
  });
});
