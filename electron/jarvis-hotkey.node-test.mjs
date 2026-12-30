import assert from "node:assert/strict";
import test from "node:test";
import { JARVIS_HOTKEYS, acceleratorLabel, registerJarvisHotkey } from "./jarvis-hotkey.mjs";

function fakeShortcuts({ refuse = new Set(), busy = new Set(), throws = new Set() } = {}) {
  const registered = new Map();
  const attempts = [];
  return {
    registered, attempts,
    isRegistered: (accelerator) => busy.has(accelerator) || registered.has(accelerator),
    register(accelerator, handler) {
      attempts.push(accelerator);
      if (throws.has(accelerator)) throw new Error("registration blew up");
      if (refuse.has(accelerator) || busy.has(accelerator) || registered.has(accelerator)) return false;
      registered.set(accelerator, handler);
      return true;
    },
    unregister(accelerator) { registered.delete(accelerator); },
  };
}

test("Alt+Space is the primary real-time voice assistant accelerator and the only one registered when it is free", () => {
  const shortcuts = fakeShortcuts();
  let pressed = 0;
  const registration = registerJarvisHotkey({ globalShortcut: shortcuts, onPress: () => { pressed += 1; } });
  assert.equal(JARVIS_HOTKEYS.primary, "Alt+Space");
  assert.equal(registration.ok, true);
  assert.equal(registration.accelerator, "Alt+Space");
  assert.equal(registration.usingFallback, false);
  assert.deepEqual([...shortcuts.registered.keys()], ["Alt+Space"]);
  shortcuts.registered.get("Alt+Space")();
  assert.equal(pressed, 1);
  assert.equal(registration.info().label, "Alt + Space");
  registration.dispose();
  registration.dispose();
  assert.equal(shortcuts.registered.size, 0);
});

test("when Windows or another app owns Alt+Space, registration falls back to Ctrl+Alt+Space and says so", () => {
  for (const shortcuts of [fakeShortcuts({ refuse: new Set(["Alt+Space"]) }), fakeShortcuts({ throws: new Set(["Alt+Space"]) })]) {
    const logs = [];
    let pressed = 0;
    const registration = registerJarvisHotkey({ globalShortcut: shortcuts, onPress: () => { pressed += 1; }, log: (line) => logs.push(line) });
    assert.equal(registration.ok, true);
    assert.equal(registration.usingFallback, true);
    assert.equal(registration.accelerator, "Control+Alt+Space");
    assert.deepEqual([...shortcuts.registered.keys()], ["Control+Alt+Space"]);
    assert.equal(registration.info().usingFallback, true);
    assert.equal(registration.info().label, "Ctrl + Alt + Space");
    assert.ok(registration.info().failures.some((item) => item.accelerator === "Alt+Space"));
    assert.ok(logs.some((line) => line.includes("fallback") && line.includes("Control+Alt+Space")));
    assert.ok(logs.every((line) => line.startsWith("[voice-assistant]")), "hotkey logs use the new voice-assistant prefix");
    assert.ok(!logs.some((line) => /jarvis/i.test(line)));
    shortcuts.registered.get("Control+Alt+Space")();
    assert.equal(pressed, 1);
    registration.dispose();
    assert.equal(shortcuts.registered.size, 0);
  }
});

test("when both accelerators are taken nothing crashes, the failure is logged, and the button remains the fallback path", () => {
  const shortcuts = fakeShortcuts({ busy: new Set(["Alt+Space", "Control+Alt+Space"]) });
  const logs = [];
  const registration = registerJarvisHotkey({ globalShortcut: shortcuts, onPress: () => assert.fail("must not fire"), log: (line) => logs.push(line) });
  assert.equal(registration.ok, false);
  assert.equal(registration.accelerator, null);
  assert.equal(shortcuts.registered.size, 0);
  assert.equal(registration.info().registered, null);
  assert.equal(registration.info().failures.length, 2);
  assert.ok(logs.some((line) => line.includes("no global hotkey")));
  assert.ok(logs.every((line) => line.startsWith("[voice-assistant]")));
  assert.ok(logs.some((line) => line.includes("Float button") && !/jarvis/i.test(line)));
  registration.dispose();
});

test("a throwing press handler is contained and labels read naturally", () => {
  const shortcuts = fakeShortcuts();
  const logs = [];
  const registration = registerJarvisHotkey({ globalShortcut: shortcuts, onPress: () => { throw new Error("boom"); }, log: (line) => logs.push(line) });
  assert.doesNotThrow(() => shortcuts.registered.get("Alt+Space")());
  assert.ok(logs.some((line) => line.includes("boom")));
  assert.ok(logs.every((line) => line.startsWith("[voice-assistant]")));
  assert.equal(acceleratorLabel("Control+Alt+Space"), "Ctrl + Alt + Space");
  assert.equal(acceleratorLabel("Alt+Space"), "Alt + Space");
  assert.equal(acceleratorLabel(""), "");
  registration.dispose();
});
