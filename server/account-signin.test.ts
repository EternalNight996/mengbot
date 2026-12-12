import { describe, expect, it } from "vitest";

import { allowedScopes, createEmailSignIn, parseAllowList, signInEnabled } from "./account-signin.ts";
import { startControlPlaneStub } from "./testing/control-plane-stub.ts";

describe("the sign-in allow-list", () => {
  it("splits on commas, spaces and newlines and ignores case", () => {
    expect(parseAllowList(" Her@Example.test, @Agentada.test\nstaff@example.test ")).toEqual(["her@example.test", "@agentada.test", "staff@example.test"]);
    expect(parseAllowList(undefined)).toEqual([]);
  });

  it("maps addresses and @domains to scopes, and never matches a look-alike domain", () => {
    const list = { admins: ["her@example.test", "@agentada.test"], members: ["staff@example.test", "@partner.test"] };
    expect(allowedScopes("HER@example.test", list)).toEqual(["admin", "client"]);
    expect(allowedScopes("anyone@agentada.test", list)).toEqual(["admin", "client"]);
    expect(allowedScopes("staff@example.test", list)).toEqual(["client"]);
    expect(allowedScopes("x@partner.test", list)).toEqual(["client"]);
    expect(allowedScopes("x@evilagentada.test", list)).toBeNull();
    expect(allowedScopes("x@agentada.test.evil", list)).toBeNull();
    expect(allowedScopes("@agentada.test", list)).toBeNull();
    expect(allowedScopes("stranger@example.test", list)).toBeNull();
    expect(signInEnabled(list)).toBe(true);
    expect(signInEnabled({ admins: [], members: [] })).toBe(false);
  });
});

describe("the site's own account API", () => {
  it("mails a code to a welcome address and turns the verified account into local scopes", async () => {
    const calls: string[] = [];
    const fetchImpl = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const url = String(input);
      calls.push(url);
      if (url.endsWith("/api/auth/email/start")) return new Response(JSON.stringify({ ok: true }), { status: 200 });
      if (url.endsWith("/api/auth/plan")) {
        return new Response(JSON.stringify({ subscription: { name: "Pro", activeUntil: "2027-01-01T00:00:00.000Z" } }), { status: 200 });
      }
      const body = JSON.parse(String(init?.body ?? "{}")) as { code?: string };
      if (body.code === "12345678") {
        return new Response(JSON.stringify({ token: "t", user: { id: "usr_1", email: "her@example.test" } }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "验证码不正确" }), { status: 400 });
    }) as typeof fetch;
    const signIn = createEmailSignIn({
      allow: { admins: ["her@example.test"], members: [] },
      accountBase: "https://pay.example.test/",
      fetchImpl,
    });
    expect(signIn.enabled()).toBe(true);
    expect(await signIn.start("nobody@example.test")).toMatchObject({ ok: false, status: 403 });
    expect(calls).toEqual([]);
    expect(await signIn.start("HER@example.test")).toEqual({ ok: true });
    expect(calls).toContain("https://pay.example.test/api/auth/email/start");
    const wrong = await signIn.verify("her@example.test", "00000000");
    expect(wrong).toMatchObject({ ok: false, status: 401 });
    expect(wrong.ok ? "" : wrong.error).toBe("验证码不正确");
    expect(await signIn.verify("nobody@example.test", "12345678")).toMatchObject({ ok: false, status: 403 });
    expect(await signIn.verify("her@example.test", "12345678")).toEqual({
      ok: true,
      email: "her@example.test",
      userId: "usr_1",
      scopes: ["admin", "client"],
      plan: { label: "Pro", endsAt: "2027-01-01T00:00:00.000Z" },
    });
  });

  it("resets a forgotten password through the account service, refusing a short one locally", async () => {
    const calls: string[] = [];
    const fetchImpl = (async (input: Parameters<typeof fetch>[0]) => {
      calls.push(String(input));
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;
    const signIn = createEmailSignIn({
      allow: { admins: ["her@example.test"], members: [] },
      accountBase: "https://pay.example.test",
      fetchImpl,
    });
    expect(await signIn.reset!("her@example.test", "12345678", "short")).toMatchObject({ ok: false, status: 400 });
    expect(calls).toEqual([]);
    expect(await signIn.reset!("her@example.test", "12345678", "longenough")).toEqual({ ok: true });
    expect(calls).toEqual(["https://pay.example.test/api/auth/password/reset"]);
  });

  it("creates an account through the account service, refusing a taken address", async () => {
    const fetchImpl = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/auth/register")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { email?: string; name?: string };
        if (body.email === "taken@example.test") return new Response(JSON.stringify({ error: "该邮箱已注册" }), { status: 409 });
        return new Response(JSON.stringify({ token: "t", user: { id: "usr_9", email: body.email, name: body.name } }), { status: 200 });
      }
      if (url.endsWith("/api/auth/plan")) return new Response(JSON.stringify({ subscription: { name: "Free" } }), { status: 200 });
      return new Response("{}", { status: 404 });
    }) as typeof fetch;
    const signIn = createEmailSignIn({ allow: { admins: ["*"], members: [] }, accountBase: "https://pay.example.test", fetchImpl });
    expect(await signIn.register!("taken@example.test", "12345678", "longenough")).toMatchObject({ ok: false, status: 409 });
    expect(await signIn.register!("new@example.test", "12345678", "short")).toMatchObject({ ok: false, status: 400 });
    expect(await signIn.register!("new@example.test", "12345678", "longenough")).toMatchObject({
      ok: true,
      email: "new@example.test",
      userId: "usr_9",
      scopes: ["admin", "client"],
      name: "new",
      plan: { label: "Free" },
    });
  });

  it("proves an email and password the same way, and maps the account service's refusal", async () => {
    const fetchImpl = (async (_input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { password?: string };
      if (body.password === "correct horse") {
        return new Response(JSON.stringify({ token: "t", user: { id: "usr_1", email: "her@example.test" } }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "邮箱或密码不正确" }), { status: 401 });
    }) as typeof fetch;
    const signIn = createEmailSignIn({
      allow: { admins: ["her@example.test"], members: [] },
      accountBase: "https://pay.example.test",
      fetchImpl,
    });
    expect(await signIn.password!("her@example.test", "nope")).toMatchObject({ ok: false, status: 401 });
    expect(await signIn.password!("her@example.test", "correct horse")).toEqual({
      ok: true,
      email: "her@example.test",
      userId: "usr_1",
      scopes: ["admin", "client"],
    });
  });
});

describe("the exchange with the control plane", () => {
  it("sends a code only to welcome addresses, turns the right code into scopes, and explains the wrong one", async () => {
    const stub = await startControlPlaneStub();
    try {
      const signIn = createEmailSignIn({
        allow: { admins: ["her@example.test"], members: ["@team.test"] },
        env: { ...process.env, MB_CONTROL_PLANE_URL: stub.url },
      });
      expect(signIn.enabled()).toBe(true);
      expect(await signIn.start("nobody@example.test")).toMatchObject({ ok: false, status: 403 });
      expect(await signIn.start("not an email")).toMatchObject({ ok: false, status: 400 });
      expect(stub.calls).not.toContain("POST /api/auth/email-otp/send-verification-otp");
      expect(await signIn.start("Her@Example.test")).toEqual({ ok: true });
      expect(stub.calls).toContain("POST /api/auth/email-otp/send-verification-otp");

      const wrong = await signIn.verify("her@example.test", "00000000");
      expect(wrong).toMatchObject({ ok: false, status: 401 });
      expect(wrong.ok ? "" : wrong.error).toMatch(/wrong or has expired/);
      expect(await signIn.verify("her@example.test", "12")).toMatchObject({ ok: false, status: 400 });
      expect(await signIn.verify("nobody@example.test", stub.otp)).toMatchObject({ ok: false, status: 403 });

      const admin = await signIn.verify("her@example.test", stub.otp);
      expect(admin).toEqual({ ok: true, email: "her@example.test", userId: "user_stub", scopes: ["admin", "client"] });
      const member = await signIn.verify("someone@team.test", stub.otp);
      expect(member).toMatchObject({ ok: true, scopes: ["client"] });
      await new Promise((r) => setTimeout(r, 50));
      expect(stub.calls.filter((call) => call === "POST /api/auth/sign-out").length).toBe(2);
    } finally {
      await stub.close();
    }
  });

  it("is off with an empty allow-list and says so when the sign-in service is down", async () => {
    const off = createEmailSignIn({ allow: () => ({ admins: [], members: [] }) });
    expect(off.enabled()).toBe(false);
    const down = createEmailSignIn({ allow: { admins: ["a@b.test"], members: [] }, env: { ...process.env, MB_CONTROL_PLANE_URL: "http://127.0.0.1:9" } });
    expect(await down.start("a@b.test")).toMatchObject({ ok: false, status: 502 });
  });
});
