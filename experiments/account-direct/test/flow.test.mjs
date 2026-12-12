import assert from "node:assert/strict";
import test from "node:test";
import { createMockAccountServer } from "../lib/mock-server.mjs";
import { DeviceFlowError, assertVerificationUri, maskToken, normalizeStartResponse, redactToken } from "../lib/contract.mjs";
import { fetchAccountSnapshot, pollDeviceGrant, runDeviceFlow, startDeviceGrant } from "../lib/flow.mjs";

/** No wall-clock waiting: the flow's sleep and the mock's interval are both injected. */
const noSleep = async () => {};

async function withServer(fn, options) {
  const server = await createMockAccountServer(options);
  try {
    return await fn(server);
  } finally {
    await server.close();
  }
}

test("happy path: start → pending → approve → one-time token → /v1 works", async () => {
  await withServer(async (server) => {
    const grant = await startDeviceGrant({ apiBase: server.apiBase, allowLoopback: true });
    assert.match(grant.userCode, /^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    assert.equal(grant.verificationUri, server.url + "/device");
    assert.equal(grant.verificationUriComplete, `${server.url}/device?code=${grant.userCode}`);

    const pending = await pollDeviceGrant({ apiBase: server.apiBase, deviceCode: grant.deviceCode });
    assert.equal(pending.status, "pending");

    server.approve(grant.userCode);
    const approved = await pollDeviceGrant({ apiBase: server.apiBase, deviceCode: grant.deviceCode });
    assert.equal(approved.status, "approved");
    assert.match(approved.token, /^mb_acct_mock_/);
    assert.equal(approved.user.email, "mock@example.test");

    // The spec makes the token one-shot. A second exchange must end the flow, not hand out another token.
    await assert.rejects(
      () => pollDeviceGrant({ apiBase: server.apiBase, deviceCode: grant.deviceCode }),
      (error) => error instanceof DeviceFlowError && error.code === "consumed",
    );

    const snapshot = await fetchAccountSnapshot({ apiBase: server.apiBase, token: approved.token });
    assert.equal(snapshot.status, "ok");
    assert.equal(snapshot.dreamcoin, 1200);
    assert.deepEqual(snapshot.models, ["mengbot-deepseek-flash", "mengbot-deepseek-pro", "mengbot-hunyuan", "mengbot-image"]);
  });
});

test("start sends the desktop name and the pending answer carries P0's interval", async () => {
  await withServer(async (server) => {
    const grant = await startDeviceGrant({ apiBase: server.apiBase, allowLoopback: true, deviceName: "MengBot desktop · QA-01" });
    assert.equal(server.state().devices[0].name, "MengBot desktop · QA-01");
    const pending = await pollDeviceGrant({ apiBase: server.apiBase, deviceCode: grant.deviceCode });
    assert.equal(pending.status, "pending");
    assert.equal(pending.interval, 0.01);
  }, { interval: 0.01 });
});

test("runDeviceFlow waits through pending polls and returns after approval", async () => {
  await withServer(async (server) => {
    let pendingSeen = 0;
    const result = await runDeviceFlow({
      apiBase: server.apiBase,
      allowLoopback: true,
      sleep: noSleep,
      onCode: () => {},
      onPending: () => {
        pendingSeen += 1;
        if (pendingSeen === 2) server.approve(server.state().devices[0].userCode);
      },
    });
    assert.equal(pendingSeen, 2);
    assert.match(result.token, /^mb_acct_mock_/);
  }, { interval: 0.01 });
});

test("denied in the browser ends the flow with a clear code", async () => {
  await withServer(async (server) => {
    await assert.rejects(
      () => runDeviceFlow({
        apiBase: server.apiBase,
        allowLoopback: true,
        sleep: noSleep,
        onCode: (grant) => server.deny(grant.userCode),
      }),
      (error) => error instanceof DeviceFlowError && error.code === "denied",
    );
  }, { interval: 0.01 });
});

test("expired grant ends the flow instead of polling forever", async () => {
  await withServer(async (server) => {
    await assert.rejects(
      () => runDeviceFlow({
        apiBase: server.apiBase,
        allowLoopback: true,
        sleep: noSleep,
        onCode: (grant) => server.expire(grant.userCode),
      }),
      (error) => error instanceof DeviceFlowError && error.code === "expired",
    );
  }, { interval: 0.01 });
});

test("transient gateway errors back off and recover", async () => {
  await withServer(async (server) => {
    server.failNextToken(2);
    let codes = [];
    const result = await runDeviceFlow({
      apiBase: server.apiBase,
      allowLoopback: true,
      sleep: noSleep,
      onCode: (grant) => server.approve(grant.userCode),
      onPending: () => codes.push("pending"),
    });
    assert.match(result.token, /^mb_acct_mock_/);
    const failures = server.state().requests.filter((request) => request.path === "/api/mb/device/token" && request.status === 500);
    assert.equal(failures.length, 2);
  }, { interval: 0.01 });
});

test("429 slow_down is honoured before the next poll", async () => {
  await withServer(async (server) => {
    const waits = [];
    server.rateLimitNextToken();
    const result = await runDeviceFlow({
      apiBase: server.apiBase,
      allowLoopback: true,
      sleep: async (ms) => { waits.push(ms); },
      onCode: (grant) => server.approve(grant.userCode),
    });
    assert.match(result.token, /^mb_acct_mock_/);
    assert.equal(waits.some((ms) => ms >= 2000), true, `waits=${waits.join(",")}`);
  }, { interval: 0.01 });
});

test("revocation makes the saved token unusable and asks for re-authorisation", async () => {
  await withServer(async (server) => {
    const result = await runDeviceFlow({
      apiBase: server.apiBase,
      allowLoopback: true,
      sleep: noSleep,
      onCode: (grant) => server.approve(grant.userCode),
    });
    server.revoke(result.token);
    const snapshot = await fetchAccountSnapshot({ apiBase: server.apiBase, token: result.token });
    assert.deepEqual(snapshot, { status: "reauth-required", reason: "device_revoked" });
  }, { interval: 0.01 });
});

test("cancellation stops the loop before another poll", async () => {
  await withServer(async (server) => {
    const controller = new AbortController();
    await assert.rejects(
      () => runDeviceFlow({
        apiBase: server.apiBase,
        allowLoopback: true,
        signal: controller.signal,
        sleep: async () => { controller.abort(); },
        onCode: () => {},
      }),
      (error) => error instanceof DeviceFlowError && error.code === "cancelled",
    );
  }, { interval: 0.01 });
});

test("malformed grant and a phishing verification URL fail closed", async () => {
  assert.throws(() => normalizeStartResponse({
    device_code: "short",
    user_code: "ABCD-1234",
    verification_uri: "https://apikey.mengbot.com.cn/device",
    expires_in: 600,
    interval: 5,
  }), (error) => error instanceof DeviceFlowError && error.code === "invalid_response");

  assert.throws(() => assertVerificationUri("https://evil.test/device?user_code=ABCD-1234", { apiBase: "https://apikey.mengbot.com.cn" }),
    (error) => error instanceof DeviceFlowError && error.code === "invalid_response");
  assert.throws(() => assertVerificationUri("https://apikey.mengbot.com.cn.evil.test/device", { apiBase: "https://apikey.mengbot.com.cn" }),
    (error) => error instanceof DeviceFlowError && error.code === "invalid_response");
  assert.throws(() => assertVerificationUri("https://apikey.mengbot.com.cn/device#token", { apiBase: "https://apikey.mengbot.com.cn" }),
    (error) => error instanceof DeviceFlowError && error.code === "invalid_response");

  const ok = assertVerificationUri("https://apikey.mengbot.com.cn/device?user_code=ABCD-1234", { apiBase: "https://apikey.mengbot.com.cn" });
  assert.equal(ok, "https://apikey.mengbot.com.cn/device?user_code=ABCD-1234");
});

test("tokens are masked in every diagnostic", () => {
  const token = "mb_acct_mock_abcdefghijklmnopqrstuvwxyz";
  assert.equal(maskToken(token), "mb_acct_…wxyz");
  assert.equal(maskToken("sk-gl-secret"), "—");
  assert.equal(redactToken(`request failed for ${token}`), "request failed for mb_acct_…");
  assert.equal(redactToken(`request failed for ${token}`).includes(token), false);
});
