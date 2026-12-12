// Auth smoke test against a running harness: pairing, session, device list/revoke, registration and reset refusals,
// device-code start. No email codes are minted, so the account flows are exercised only up to their refusal paths.
const BASE = (process.env.MB_SMOKE_BASE ?? "http://127.0.0.1:8801").replace(/\/+$/, "");
let failures = 0;
const check = (name, ok, detail = "") => {
  console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " — " + detail : ""));
  if (!ok) failures += 1;
};
const json = async (path, init = {}, cookie = "") => {
  const response = await fetch(BASE + path, {
    ...init,
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}), ...(init.headers ?? {}) },
  });
  const body = await response.json().catch(() => null);
  return { status: response.status, body, cookie: response.headers.get("set-cookie") ?? "" };
};
const mint = async (label) => {
  const { status, body } = await json("/api/auth/pairing", { method: "POST", body: JSON.stringify({ label }) });
  if (status !== 200 || typeof body?.code !== "string") throw new Error("could not mint a pairing code: " + status);
  return body.code;
};
const pair = async (code, label) => {
  const result = await json("/api/auth/pair", {
    method: "POST",
    body: JSON.stringify({ code, label, cookie: true, attemptId: crypto.randomUUID() }),
  });
  const cookie = (result.cookie.match(/^[^;]+/) ?? [""])[0];
  return { status: result.status, cookie, body: result.body };
};

const first = await pair(await mint("smoke A"), "smoke A");
check("pair a device", first.status === 200 && Boolean(first.cookie), String(first.status));
const sessionA = await json("/api/auth/session", {}, first.cookie);
check("the paired cookie is an admin session", sessionA.status === 200 && sessionA.body?.kind === "session" && sessionA.body?.scopes?.includes("admin"));

const second = await pair(await mint("smoke B"), "smoke B");
check("pair a second device", second.status === 200 && Boolean(second.cookie));
const secondId = second.body?.session?.id;
const firstId = first.body?.session?.id;
const list = await json("/api/auth/sessions", {}, first.cookie);
check("the device list names both sessions", list.status === 200 && Array.isArray(list.body?.sessions) && list.body.sessions.length >= 2, String(list.body?.sessions?.length));
check("the list marks the current session", Boolean(list.body?.current) && list.body?.current === firstId, String(list.body?.current));
if (secondId) {
  const revoked = await json("/api/auth/sessions/" + secondId, { method: "DELETE" }, first.cookie);
  check("revoke another device", revoked.status === 200);
  const after = await json("/api/auth/session", {}, second.cookie);
  check("the revoked device is signed out", after.status === 401 || after.body?.kind === "unauthenticated", String(after.status));
}
// Leave the server as it was found: end this smoke test's own sessions.
if (firstId) await json("/api/auth/sessions/" + firstId, { method: "DELETE" }, first.cookie);

const register = await json("/api/auth/account/register", { method: "POST", body: JSON.stringify({ email: "smoke-" + Date.now() + "@example.invalid", code: "00000000", password: "longenough" }) });
check("registration refuses a bogus code", register.status === 400 || register.status === 401, String(register.status) + " " + (register.body?.error ?? ""));
const reset = await json("/api/auth/account/reset", { method: "POST", body: JSON.stringify({ email: "smoke-" + Date.now() + "@example.invalid", code: "00000000", password: "longenough" }) });
check("password reset refuses a bogus code", [400, 401, 404].includes(reset.status), String(reset.status));
const device = await json("/api/auth/device/start", { method: "POST", body: "{}" });
check("device sign-in hands out a code or explains its setup", device.status === 200 ? typeof device.body?.userCode === "string" : device.status === 404 || device.status === 502, String(device.status));

console.log(failures ? "SMOKE FAILED (" + failures + ")" : "SMOKE PASSED");
process.exit(failures ? 1 : 0);
