import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { createCredentialReveal, REVEAL_ATTEMPTS, revealFailure } from "./credential-reveal.mjs";

const ORIGIN = "https://cloud.example.test";
const NAMES = ["openaiLiveKey", "xaiApiKey"];

function harness({ email = "person@example.test", stored = { openaiLiveKey: "sk-live-1" } } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), init });
    if (String(url).endsWith("/api/auth/login")) {
      const body = JSON.parse(init.body);
      if (body.password !== "right-one") return new Response(JSON.stringify({ error: "no" }), { status: 401 });
      return new Response(JSON.stringify({ token: "tok_1", user: { email: body.email } }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return new Response("{}", { status: 200 });
  };
  let now = 1_000;
  const reveal = createCredentialReveal({
    names: () => NAMES,
    credentials: () => stored,
    cloudOrigin: () => ORIGIN,
    signedInEmail: async () => email,
    fetchImpl,
    now: () => now,
  });
  return { reveal, calls, advance: (ms) => { now += ms; } };
}

test("a saved key comes back only after the Cloud accepts the account's password", async () => {
  const { reveal, calls } = harness();
  assert.equal(await reveal("openaiLiveKey", "right-one"), "sk-live-1");
  assert.equal(calls[0].url, ORIGIN + "/api/auth/login");
  assert.deepEqual(JSON.parse(calls[0].init.body), { email: "person@example.test", password: "right-one" });
  // The check opens a Cloud session; it is revoked at once, so nothing usable is left behind.
  assert.equal(calls[1].url, ORIGIN + "/api/auth/logout");
  assert.equal(calls[1].init.headers.authorization, "Bearer tok_1");
});

test("a wrong password, an unsigned-in computer or an unknown key never hands the value back", async () => {
  const wrong = harness();
  await assert.rejects(() => wrong.reveal("openaiLiveKey", "nope"), (error) => error.code === "wrong-password" && /not accepted/.test(error.message));

  const signedOut = harness({ email: null });
  await assert.rejects(() => signedOut.reveal("openaiLiveKey", "right-one"), (error) => error.code === "cloud-sign-in");
  assert.equal(signedOut.calls.length, 0);

  const missing = harness();
  await assert.rejects(() => missing.reveal("composioApiKey", "right-one"), /cannot be shown/);

  const notStored = harness({ stored: {} });
  await assert.rejects(() => notStored.reveal("openaiLiveKey", "right-one"), (error) => error.code === "not-stored");
});

test("an unreachable Cloud and an empty password are refusals, never a value", async () => {
  const unreachable = createCredentialReveal({
    names: () => NAMES,
    credentials: () => ({ openaiLiveKey: "sk-live-1" }),
    cloudOrigin: () => ORIGIN,
    signedInEmail: async () => "person@example.test",
    fetchImpl: async () => { throw new Error("offline"); },
  });
  await assert.rejects(() => unreachable("openaiLiveKey", "right-one"), (error) => error.code === "cloud-unreachable");

  const empty = harness();
  await assert.rejects(() => empty.reveal("openaiLiveKey", ""), (error) => error.code === "wrong-password");
});

test("five failed attempts close the door for a while instead of letting a password be guessed", async () => {
  const { reveal, advance } = harness();
  for (let attempt = 0; attempt < REVEAL_ATTEMPTS; attempt += 1) {
    await assert.rejects(() => reveal("openaiLiveKey", "nope"), (error) => error.code === "wrong-password");
  }
  await assert.rejects(() => reveal("openaiLiveKey", "right-one"), (error) => error.code === "too-many");
  advance(11 * 60 * 1000);
  assert.equal(await reveal("openaiLiveKey", "right-one"), "sk-live-1");
});

test("the failure words are readable and carry a code", () => {
  assert.equal(revealFailure("cloud-sign-in").code, "cloud-sign-in");
  assert.match(revealFailure("cloud-sign-in").message, /Sign in to MengBot Cloud/);
});

test("main mounts the reveal behind the local-origin gate and the packaged app", () => {
  const main = readFileSync(new URL("./main.mjs", import.meta.url), "utf8");
  assert.match(main, /ipcMain\.handle\("credential:reveal", localOnly\("credential:reveal"/);
  assert.match(main, /createCredentialReveal\(\{/);
  assert.match(main, /credentials: \(\) => secureCredentials,/);
  assert.match(main, /if \(!app\.isPackaged\) throw new Error/);
  assert.doesNotMatch(main, /console\.(log|info)\([^)]*reveal/i);
});
