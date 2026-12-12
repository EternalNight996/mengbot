import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const html = readFileSync(join(import.meta.dirname, "register.html"), "utf8");
const account = readFileSync(join(import.meta.dirname, "account.html"), "utf8");

describe("the Cloud registration page", () => {
  it("asks for the mailed code next to the address, before any password", () => {
    expect(html).toContain('id="code"');
    expect(html.indexOf('id="code"')).toBeLessThan(html.indexOf('id="password"'));
    expect(html).toContain('id="sendBtn"');
  });

  it("hands the code to the API, so the server can refuse a registration without one", () => {
    expect(html).toContain("JSON.stringify({ email: address, password: password, name: name, code: code })");
    expect(html).toContain("if (code.length !== 8)");
  });

  it("keeps the resend wait across reloads instead of offering a fresh code", () => {
    expect(html).toContain("mengbot.cooldown.register:");
    expect(html).toContain("localStorage.setItem(COOLDOWN + key");
    expect(html).toContain("resumeCountdown();");
  });

  it("is reachable from the login card, with the same return trip", () => {
    expect(account).toContain('id="registerLink"');
    expect(account).toContain("'/register' + (next ? '?next=' + encodeURIComponent(next) : '')");
    expect(account).toContain("'mengbot.cooldown.' + scope + ':' + email");
    expect(account).toContain("writeCooldown('login'");
    expect(account).toContain("restorePendingCode");
  });
});
