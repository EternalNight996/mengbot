import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DESKTOP_PORTS, serverPortCandidates } from "./desktop-ports.mjs";
import { INSTALLER_SERVER_PORT, STORE_SERVER_PORT } from "./store-data-dir.mjs";

const main = () => readFileSync(new URL("./main.mjs", import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("a Store package tries its own port before the shared ones", () => {
  const preferred = serverPortCandidates(STORE_SERVER_PORT, DESKTOP_PORTS);
  assert.equal(preferred[0], STORE_SERVER_PORT, "the Store port is the one this build wants");
  assert.deepEqual(preferred, [8798, 8799, 18799, 28799], "and the installer's port still backstops it");
  assert.equal(new Set(preferred).size, preferred.length, "no port is tried twice");
});

test("the website installer keeps the port order it always had", () => {
  assert.deepEqual(serverPortCandidates(INSTALLER_SERVER_PORT, DESKTOP_PORTS), [...DESKTOP_PORTS]);
  assert.deepEqual([...DESKTOP_PORTS], [8799, 18799, 28799]);
});

test("a port named twice in the shared list is offered once", () => {
  assert.deepEqual(serverPortCandidates(18799, [8799, 18799, 18799, 28799, 8799]), [18799, 8799, 28799]);
});

test("an unusable preference still leaves every shared port", () => {
  for (const current of [undefined, null, 0, -1, 65_536, 8799.5, "8799", Number.NaN]) {
    assert.deepEqual(serverPortCandidates(current, DESKTOP_PORTS), [...DESKTOP_PORTS], String(current));
  }
});

test("building the list changes neither the shared ports nor their order", () => {
  const all = [8799, 18799, 28799];
  serverPortCandidates(8798, all);
  assert.deepEqual(all, [8799, 18799, 28799]);
  assert.equal(Object.isFrozen(DESKTOP_PORTS), true);
});

test("main asks this module for the ports and walks that list, so both builds can run at once", () => {
  const source = main();
  assert.match(source, /const preferred = serverPortCandidates\(SERVER_PORT, DESKTOP_PORTS\);/,
    "every build tries the port it initialised before falling back");
  assert.match(source, /for \(const port of preferred\) \{/);
  assert.doesNotMatch(source, /for \(const port of DESKTOP_PORTS\)/,
    "a Store package must not start by fighting the installer for 8799");
  assert.match(source, /let SERVER_PORT = isStoreBuild\(\) \? STORE_SERVER_PORT : INSTALLER_SERVER_PORT;/);
});
