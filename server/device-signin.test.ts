import { describe, expect, it } from "vitest";

import { createDeviceSignIn } from "./device-signin.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const AUTHORIZE = { deviceCode: "dc", userCode: "ABCDE-FGHIJ", verificationUriComplete: "https://cloud.example/cloud/desktop?code=ABCDE-FGHIJ", expiresIn: 600, interval: 5 };

describe("client-synchronized sign-in", () => {
  it("hands out a code, waits for the approval, then turns the account into local scopes", async () => {
    let approved = false;
    const fetchImpl = (async (input: Parameters<typeof fetch>[0]) => {
      const url = String(input);
      if (url.endsWith("/api/cloud/desktop/authorize")) return json(AUTHORIZE);
      if (!approved) return json({ error: "authorization_pending" }, 400);
      return json({ accessToken: "t", account: { id: "usr_1", email: "her@example.test" } });
    }) as typeof fetch;
    const signIn = createDeviceSignIn({
      allow: { admins: ["her@example.test"], members: [] },
      env: { MB_CLOUD_ADMIN_URL: "https://cloud.example" },
      fetchImpl,
    });
    const started = await signIn.start();
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(started.userCode).toBe("ABCDE-FGHIJ");
    expect(await signIn.poll(started.id)).toEqual({ ok: false, pending: true });
    approved = true;
    expect(await signIn.poll(started.id)).toEqual({ ok: true, email: "her@example.test", userId: "usr_1", scopes: ["admin", "client"] });
    expect(await signIn.poll(started.id)).toMatchObject({ ok: false, status: 401 });
  });

  it("refuses an account that is not on the server's list", async () => {
    const fetchImpl = (async (input: Parameters<typeof fetch>[0]) => {
      const url = String(input);
      if (url.endsWith("/api/cloud/desktop/authorize")) return json(AUTHORIZE);
      return json({ accessToken: "t", account: { id: "u", email: "stranger@example.test" } });
    }) as typeof fetch;
    const signIn = createDeviceSignIn({
      allow: { admins: ["her@example.test"], members: [] },
      env: { MB_CLOUD_ADMIN_URL: "https://cloud.example" },
      fetchImpl,
    });
    const started = await signIn.start();
    if (!started.ok) throw new Error("start failed");
    expect(await signIn.poll(started.id)).toMatchObject({ ok: false, status: 403 });
  });
});
