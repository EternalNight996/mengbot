import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");

describe("admin console escaping", () => {
  it("routes every user-controlled account field through escapeHtml", () => {
    const users = read("./users-admin.js");
    expect(users).toContain("escapeHtml(user.email)");
    expect(users).toContain("escapeHtml(user.name || '')");
    expect(users).toContain("escapeHtml(admin.email)");
    expect(users).toContain("escapeHtml(label)");
    expect(users).not.toMatch(/\+\s*user\.email\s*\+/);
    expect(users).not.toMatch(/\+\s*admin\.email\s*\+/);
  });

  it("escapes the buyer's email/phone in the order table", () => {
    const page = read("./admin.html");
    expect(page).toContain("escapeHtml(o.phone || o.email || '—')");
  });
});
