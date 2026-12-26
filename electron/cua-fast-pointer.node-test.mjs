// Electron helper node tests: the Windows pointer helper compiles once and speaks its entire line protocol in dry-run
// mode (MB_CUA_FAST_DRY_RUN semantics via the dryRun option). No SendInput call is made, so the developer's pointer is
// never moved and no button is ever pressed.
import test from "node:test";
import assert from "node:assert/strict";
import { CUA_FAST_POINTER_SCRIPT, createNativePointerHelper, encodePowerShellCommand, NativePointerError } from "./cua-fast-pointer.mjs";

test("pointer helper script contains no keyboard, shell or file primitives", () => {
  assert.match(CUA_FAST_POINTER_SCRIPT, /SendInput/);
  assert.match(CUA_FAST_POINTER_SCRIPT, /MB_CUA_FAST_DRY_RUN|\$dry/);
  for (const forbidden of ["keybd_event", "SendKeys", "VK_PACKET", "Invoke-Expression", "iex ", "Start-Process", "cmd.exe", "WScript.Shell", "DownloadString"]) {
    assert.equal(CUA_FAST_POINTER_SCRIPT.includes(forbidden), false, `script must not contain ${forbidden}`);
  }
  const encoded = encodePowerShellCommand(CUA_FAST_POINTER_SCRIPT);
  assert.equal(Buffer.from(encoded, "base64").toString("utf16le"), CUA_FAST_POINTER_SCRIPT);
});

test("non-Windows platforms and invalid commands are refused without spawning", async () => {
  const helper = createNativePointerHelper({ platform: "darwin", spawnImpl: () => { throw new Error("must not spawn"); } });
  await assert.rejects(() => helper.move(1, 2), (error) => error instanceof NativePointerError && error.code === "unavailable");
  const bad = createNativePointerHelper({ platform: "win32", spawnImpl: () => { throw new Error("must not spawn"); } });
  await assert.rejects(() => bad.move(Number.NaN, 2), (error) => error instanceof NativePointerError && error.code === "unavailable");
  bad.dispose();
});

test("Windows dry-run: armEscape reports a simulated physical Esc once, and disarmEscape stops it", { skip: process.platform !== "win32", timeout: 30_000 }, async () => {
  const helper = createNativePointerHelper({ dryRun: true, platform: "win32", log: () => {} });
  try {
    const events = [];
    await helper.armEscape((reason) => events.push(reason));
    await helper.simulateEscape();
    assert.deepEqual(events, ["escape"]); // unsolicited "event esc" line reached the listener without confusing command replies
    await helper.disarmEscape();
    await assert.rejects(() => helper.simulateEscape(), (error) => error instanceof NativePointerError && error.code === "helper_error");
    assert.deepEqual(events, ["escape"]); // no further events after disarming
    await helper.move(1, 2); // ordinary command replies still work after the unsolicited event
  } finally {
    helper.dispose();
  }
});

test("Windows real hook: WH_KEYBOARD_LL installs, re-arms and is removed again without sending any input", { skip: process.platform !== "win32", timeout: 45_000 }, async () => {
  const helper = createNativePointerHelper({ dryRun: false, platform: "win32", log: () => {} });
  try {
    const events = [];
    for (let round = 0; round < 2; round += 1) {
      await helper.armEscape((reason) => events.push(reason));
      await helper.disarmEscape();
    }
    assert.deepEqual(events, []); // no key was pressed: nothing may fire, and no SendInput call was made by these commands
  } finally {
    helper.dispose();
  }
});

test("Windows dry-run: Add-Type compile, ping, screen, move, down/up, wheel and release all acknowledge ok", { skip: process.platform !== "win32", timeout: 45_000 }, async () => {
  const helper = createNativePointerHelper({ dryRun: true, platform: "win32", log: () => {} });
  try {
    const screen = await helper.screen();
    assert.ok(Number.isInteger(screen.width) && screen.width > 0);
    assert.ok(Number.isInteger(screen.height) && screen.height > 0);
    await helper.move(100, 200);
    await helper.buttonDown("left");
    await helper.buttonUp("left");
    await helper.buttonDown("right");
    await helper.buttonUp("right");
    await helper.buttonDown("middle");
    await helper.buttonUp("middle");
    await helper.wheel(0, 3);
    await helper.wheel(-1, 0);
    await helper.releaseAll();
  } finally {
    helper.dispose();
  }
});
