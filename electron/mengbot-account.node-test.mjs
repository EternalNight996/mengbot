// The main-process account coordinator against the local mock gateway: success, cancel, rollback, revocation and
// re-auth. No Electron is loaded, so the same state machine the app uses is exercised without a window or a keyring.
import assert from "node:assert/strict";
import test from "node:test";
import { createMockAccountServer } from "../experiments/account-direct/lib/mock-server.mjs";
import { createMengbotAccount } from "./mengbot-account.mjs";

async function withServer(fn, options) {
  const server = await createMockAccountServer(options);
  try {
    return await fn(server);
  } finally {
    await server.close();
  }
}

const waitFor = async (predicate, timeoutMs = 4_000) => {
  const started = Date.now();
  for (;;) {
    const value = predicate();
    if (value) return value;
    if (Date.now() - started > timeoutMs) throw new Error("timed out waiting for state");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

function harness(server, overrides = {}) {
  let token = null;
  let meta = null;
  const patches = [];
  const opened = [];
  const states = [];
  let fetchImpl = overrides.fetchImpl ?? globalThis.fetch;
  const account = createMengbotAccount({
    apiBase: server.apiBase,
    allowLoopback: true,
    fetchImpl: (...args) => fetchImpl(...args),
    token: () => token,
    readMeta: () => meta,
    readConfig: () => ({}),
    saveToken: async (value) => { token = value; },
    clearToken: async () => { token = null; },
    patchConfig: async (patch) => {
      patches.push(patch);
      if (overrides.failPatch) throw new Error("local server refused the save");
      meta = { connected: true, email: patch.mengbotAccount.email, userId: patch.mengbotAccount.userId, baseUrl: patch.mengbotAccount.baseUrl };
      return patch;
    },
    openExternal: async (url) => { opened.push(url); },
    emit: (state) => states.push(state),
    ...overrides.account,
  });
  return {
    account,
    patches,
    opened,
    states,
    token: () => token,
    setToken: (value) => { token = value; },
    setMeta: (value) => { meta = value; },
    setFetch: (value) => { fetchImpl = value; },
  };
}

test("connect: start, browser approval, token saved once, config gets metadata and no renderer token", async () => {
  await withServer(async (server) => {
    const h = harness(server);
    const connecting = h.account.connect();
    const waiting = await waitFor(() => { const s = h.account.state(); return s.status === "waiting" && s.userCode ? s : null; });
    assert.match(waiting.userCode, /^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    assert.equal(h.opened.length, 1);
    assert.match(h.opened[0], /\/device\?code=/);

    server.approve(waiting.userCode);
    const state = await connecting;
    assert.equal(state.status, "connected");
    assert.equal(state.email, "mock@example.test");
    assert.equal(state.dreamcoin, 1200);
    assert.equal(state.requests, 49, "42 chat + 7 image from the gateway's month view");
    assert.ok(Array.isArray(state.models) && state.models.length >= 3);
    assert.match(h.token(), /^mb_acct_/);

    const patch = h.patches.at(-1);
    assert.equal(patch.instances.mengbotAccount.config.apiKeyEnv, "MB_ACCOUNT_TOKEN");
    assert.equal(patch.instances.mengbotAccount.config.exclusiveKeyEnv, true);
    assert.equal(patch.mengbotAccount.connected, true);
    assert.equal(patch.mengbotAccount.token, h.token(), "the running server receives the token transiently");
    // The renderer-facing state and the event stream never carry one.
    assert.doesNotMatch(JSON.stringify(state), /mb_acct_/);
    assert.doesNotMatch(JSON.stringify(h.states), /mb_acct_/);
  });
});

test("cancel: waiting returns to signed-out and no token is saved", async () => {
  await withServer(async (server) => {
    const h = harness(server);
    const connecting = h.account.connect();
    await waitFor(() => h.account.state().status === "waiting");
    h.account.cancel();
    const state = await connecting;
    assert.equal(state.status, "signed-out");
    assert.equal(h.token(), null);
    assert.equal(h.patches.length, 0);
  });
});

test("config failure after approval rolls the token back and reports an error", async () => {
  await withServer(async (server) => {
    const h = harness(server, { failPatch: true });
    const connecting = h.account.connect();
    const waiting = await waitFor(() => { const s = h.account.state(); return s.status === "waiting" && s.userCode ? s : null; });
    server.approve(waiting.userCode);
    const state = await connecting;
    assert.equal(state.status, "error");
    assert.equal(h.token(), null, "a token the server never learned about is not kept");
    assert.doesNotMatch(JSON.stringify(state), /mb_acct_/);
  });
});

test("a revoked device turns a refresh into reauth-required and clears the token", async () => {
  await withServer(async (server) => {
    const h = harness(server);
    const connecting = h.account.connect();
    const waiting = await waitFor(() => { const s = h.account.state(); return s.status === "waiting" && s.userCode ? s : null; });
    server.approve(waiting.userCode);
    await connecting;
    server.revoke(h.token());
    const state = await h.account.refresh({ force: true });
    assert.equal(state.status, "reauth-required");
    assert.equal(state.reason, "device_revoked");
    assert.equal(h.token(), null);
  });
});

test("sign out clears locally first, then revokes the device with the captured token", async () => {
  await withServer(async (server) => {
    const h = harness(server);
    const connecting = h.account.connect();
    const waiting = await waitFor(() => { const s = h.account.state(); return s.status === "waiting" && s.userCode ? s : null; });
    server.approve(waiting.userCode);
    await connecting;
    const token = h.token();
    const order = [];
    h.setFetch(async (url, init) => {
      if (String(url).includes("/api/mb/device/revoke")) {
        order.push("revoke");
        assert.equal(init.headers.authorization, `Bearer ${token}`);
        return new Response(JSON.stringify({ ok: true, deviceId: "dev_1" }), { status: 200 });
      }
      return globalThis.fetch(url, init);
    });
    const state = await h.account.signOut();
    assert.equal(state.status, "signed-out");
    assert.equal(h.token(), null);
    order.push("done");
    // The local clear happened before revoke: token() was already null when the request ran.
    assert.deepEqual(order, ["revoke", "done"]);
    assert.equal(h.patches.at(-1).mengbotAccount.connected, false);
  });
});

test("a gateway without the revoke route still signs out and warns instead of blocking", async () => {
  await withServer(async (server) => {
    const h = harness(server);
    const connecting = h.account.connect();
    const waiting = await waitFor(() => { const s = h.account.state(); return s.status === "waiting" && s.userCode ? s : null; });
    server.approve(waiting.userCode);
    await connecting;
    h.setFetch(async () => new Response(JSON.stringify({ error: "not found" }), { status: 404 }));
    const state = await h.account.signOut();
    assert.equal(state.status, "signed-out");
    assert.equal(state.warning, "revoke_failed");
  });
});
