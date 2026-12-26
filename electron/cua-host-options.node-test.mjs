import { test } from "node:test";
import assert from "node:assert/strict";
import { CUA_DAEMON_ENVIRONMENT, createEmbeddedHost } from "./cua-host-options.mjs";

test("embedded CUA host turns the drawn agent cursor overlay off and keeps the driver binary", () => {
  const seen = [];
  class Host { constructor(binary, id) { this.via = "constructor"; seen.push({ binary, id }); } }
  Host.withOptions = (options) => { seen.push({ options }); return { via: "options", options }; };
  const EmbeddedDriverHostOptions = { new: (partial) => ({ ...partial }) };
  const host = createEmbeddedHost({ EmbeddedCuaDriverHost: Host, EmbeddedDriverHostOptions }, "C:/app/cua-driver.exe", "com.mengbot.app");
  assert.equal(host.via, "options");
  assert.equal(seen.length, 1);
  const { options } = seen[0];
  assert.equal(options.noOverlay, true, "cua-driver must not draw its own small cursor over the desktop");
  assert.equal(options.binaryPath, "C:/app/cua-driver.exe");
  assert.equal(options.hostBundleId, "com.mengbot.app");
  assert.equal(options.approveCapabilityManifest, false);
  assert.equal(options.dangerouslyBypassApprovals, false);
  assert.deepEqual(options.environment, [{ name: "CUA_DRIVER_RS_TELEMETRY_ENABLED", value: "0" }],
    "cua-driver 0.82.1 must be told explicitly not to start its console-flashing telemetry workers");
  assert.notEqual(options.environment, CUA_DAEMON_ENVIRONMENT, "each host gets its own environment array");
  assert.equal(options.inheritStderr, false);
  assert.equal(options.captureStderr, false);
});

test("older SDKs without withOptions keep the positional constructor", () => {
  const seen = [];
  class Host { constructor(binary, id) { seen.push([binary, id]); this.ok = true; } }
  const host = createEmbeddedHost({ EmbeddedCuaDriverHost: Host }, "/fixture/cua-driver", "com.mengbot.app");
  assert.equal(host.ok, true);
  assert.deepEqual(seen, [["/fixture/cua-driver", "com.mengbot.app"]]);
});

test("a module without an embedded host is refused instead of inventing one", () => {
  assert.throws(() => createEmbeddedHost({}, "x", "y"), /embedded host is unavailable/);
});

test("the Electron launch path builds its embedded host through the overlay-off helper", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("./cua.mjs", import.meta.url), "utf8");
  assert.ok(source.includes("createEmbeddedHost(sdk, resolveEmbeddedDriverBinary(binary), HOST_BUNDLE_ID)"));
  assert.ok(!source.includes("new sdk.EmbeddedCuaDriverHost("));
});
