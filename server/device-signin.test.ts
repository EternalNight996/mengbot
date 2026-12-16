import { describe, expect, it } from "vitest";

import { createDeviceSignIn } from "./device-signin.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const BASE = "https://apikey.example";
const GRANT = {
  device_code: "mb_dev_abcdefghijklmnop",
  user_code: "ABCD-EFGH",
  verification_uri: `${BASE}/device`,
  verification_uri_complete: `${BASE}/device?code=ABCD-EFGH`,
  expires_in: 600,
  interval: 5,
};
const TOKEN = `mb_acct_${'a'.repeat(43)}`;

type Call = { url: string; init?: RequestInit };

function fakeApi(answer: (url: string, init?: RequestInit) => Response | null, calls: Call[]) {
  return (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    return answer(url, init) ?? json({ error: "not_found" }, 404);
  }) as typeof fetch;
}

describe("unified account device sign-in", () => {
  it("starts a gateway device grant, waits through 202, then turns the approved account into local scopes", async () => {
    let approved = false;
    const calls: Call[] = [];
    const fetchImpl = fakeApi((url) => {
      if (url === `${BASE}/api/mb/device/start`) return json(GRANT);
      if (url === `${BASE}/api/mb/device/token`) {
        return approved
          ? json({ ok: true, pending: false, status: "approved", token: TOKEN, token_type: "bearer", expires_in: null, user: { id: "usr_1", email: "her@example.test", role: "user" }, device: { id: 7, name: "MengBot Web" } })
          : json({ pending: true, status: "pending", interval: 5, error: "authorization_pending" }, 202);
      }
      if (url === `${BASE}/api/mb/device/revoke`) return json({ ok: true, deviceId: 7 });
      return null;
    }, calls);
    // The old Cloud Admin variable must not steer sign-in any more: only the unified account API base is used.
    const signIn = createDeviceSignIn({
      allow: { admins: ["her@example.test"], members: [] },
      env: { MB_ACCOUNT_API_BASE: BASE, MB_CLOUD_ADMIN_URL: "https://old-admin.invalid" },
      fetchImpl,
    });
    expect(signIn.enabled()).toBe(true);
    const started = await signIn.start();
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(started.userCode).toBe("ABCD-EFGH");
    expect(started.verificationUri).toBe(`${BASE}/device?code=ABCD-EFGH`);
    expect(JSON.stringify(started)).not.toContain("mb_dev_");
    const startCall = calls.find((call) => call.url === `${BASE}/api/mb/device/start`);
    expect(JSON.parse(String(startCall?.init?.body))).toEqual({ name: "MengBot Web" });
    expect(await signIn.poll(started.id)).toEqual({ ok: false, pending: true });
    approved = true;
    expect(await signIn.poll(started.id)).toEqual({ ok: true, email: "her@example.test", userId: "usr_1", scopes: ["admin", "client"] });
    // One-shot local state: polling again never reuses the consumed grant.
    expect(await signIn.poll(started.id)).toMatchObject({ ok: false, status: 401 });
    const tokenCalls = calls.filter((call) => call.url === `${BASE}/api/mb/device/token`);
    expect(tokenCalls.length).toBe(2);
    expect(JSON.parse(String(tokenCalls[1]?.init?.body))).toEqual({ device_code: GRANT.device_code });
    // The account token stays server-side and is revoked right after it confirmed the identity.
    const revoke = calls.find((call) => call.url === `${BASE}/api/mb/device/revoke`);
    expect((revoke?.init?.headers as Record<string, string>).authorization).toBe(`Bearer ${TOKEN}`);
  });

  it("refuses an account that is not on the server's list and still retires the token", async () => {
    const calls: Call[] = [];
    const fetchImpl = fakeApi((url) => {
      if (url === `${BASE}/api/mb/device/start`) return json(GRANT);
      if (url === `${BASE}/api/mb/device/token`) return json({ ok: true, token: TOKEN, user: { id: "u", email: "stranger@example.test" } });
      if (url === `${BASE}/api/mb/device/revoke`) return json({ ok: true });
      return null;
    }, calls);
    const signIn = createDeviceSignIn({ allow: { admins: ["her@example.test"], members: [] }, env: { MB_ACCOUNT_API_BASE: BASE }, fetchImpl });
    const started = await signIn.start();
    if (!started.ok) throw new Error("start failed");
    expect(await signIn.poll(started.id)).toMatchObject({ ok: false, status: 403 });
    expect(calls.some((call) => call.url === `${BASE}/api/mb/device/revoke`)).toBe(true);
  });

  it("reads the account from /api/mb/me when the token answer omits an email", async () => {
    const fetchImpl = fakeApi((url, init) => {
      if (url === `${BASE}/api/mb/device/start`) return json(GRANT);
      if (url === `${BASE}/api/mb/device/token`) return json({ ok: true, token: TOKEN, user: { id: "usr_2", email: null } });
      if (url === `${BASE}/api/mb/me`) {
        expect((init?.headers as Record<string, string>).authorization).toBe(`Bearer ${TOKEN}`);
        return json({ id: "usr_2", email: "member@example.test", role: "user" });
      }
      if (url === `${BASE}/api/mb/device/revoke`) return json({ ok: true });
      return null;
    }, []);
    const signIn = createDeviceSignIn({ allow: { admins: [], members: ["member@example.test"] }, env: { MB_ACCOUNT_API_BASE: BASE }, fetchImpl });
    const started = await signIn.start();
    if (!started.ok) throw new Error("start failed");
    expect(await signIn.poll(started.id)).toMatchObject({ ok: true, email: "member@example.test", userId: "usr_2", scopes: ["client"] });
  });

  it("fails closed when the account service sends the browser to another origin or is disabled without an allow-list", async () => {
    const fetchImpl = fakeApi((url) => url === `${BASE}/api/mb/device/start` ? json({ ...GRANT, verification_uri_complete: "https://evil.example/device?code=ABCD-EFGH" }) : null, []);
    const signIn = createDeviceSignIn({ allow: { admins: ["her@example.test"], members: [] }, env: { MB_ACCOUNT_API_BASE: BASE }, fetchImpl });
    expect(await signIn.start()).toMatchObject({ ok: false, status: 502 });
    expect(createDeviceSignIn({ allow: { admins: [], members: [] }, env: { MB_ACCOUNT_API_BASE: BASE } }).enabled()).toBe(false);
    expect(createDeviceSignIn({ allow: { admins: ["*"], members: [] }, env: { MB_ACCOUNT_API_BASE: "http://apikey.example" } }).enabled()).toBe(false);
  });
});
