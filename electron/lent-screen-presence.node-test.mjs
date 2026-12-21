import assert from "node:assert/strict";
import { test } from "node:test";
import { createLentScreenPresence, PERSON_AWAY_SECONDS, personActiveText, takesForeground } from "./lent-screen-presence.mjs";

test("which lent screen calls would take the person's mouse, keyboard or front window", () => {
  const window = { pid: 42, window_id: 7 };
  const session = { session: "s" };
  for (const [name, args] of [
    ["get_window_state", {}], ["get_desktop_state", {}], ["list_windows", {}], ["list_apps", {}], ["zoom", {}],
    ["get_screen_size", {}], ["get_cursor_position", {}], ["get_browser_state", {}], ["get_session", session],
    ["get_agent_cursor_state", session], ["set_agent_cursor_enabled", { ...session, enabled: true }],
    ["set_agent_cursor_motion", { ...session, style: "signature_arc", timing: "steady" }],
    ["set_agent_cursor_theme", { ...session, theme_id: "default", reduced_motion: "on" }],
    ["set_agent_cursor_badge", { ...session, show_session_label: true }], ["start_session", session], ["end_session", session],
    ["move_cursor", { x: 1, y: 1, scope: "window" }], ["launch_app", { name: "FreeShow" }],
    ["browser_click", { ref: "e1", delivery_mode: "background" }], ["browser_dialog", { action: "inspect" }],
    ["browser_dialog", { action: "accept", delivery_mode: "background" }],
    ["click", { ...window, element_token: "s0123abcd:3" }], ["click", { ...window, x: 4, y: 4 }],
    ["type_text", { ...window, element_token: "s0123abcd:2", text: "hi" }], ["type_text", { ...window, text: "hi" }],
    ["press_key", { ...window, key: "return" }], ["press_key", { ...window, key: "return", modifiers: [] }],
    ["hotkey", { ...window, keys: ["cmd", "s"] }], ["scroll", { ...window, direction: "down" }],
    ["set_value", { ...window, element_token: "s0123abcd:1", value: "x" }],
    ["set_value", { ...window, element_token: "s0123abcd:1", value: "x", delivery_mode: "background" }],
    ["click", { ...window, element_token: "s0123abcd:3", delivery_mode: "background" }],
  ]) assert.equal(takesForeground(name, args), false, `${name} ${JSON.stringify(args)} stays in the background`);
  for (const [name, args] of [
    ["bring_to_front", window], ["drag", { ...window, from_x: 1, from_y: 1, to_x: 2, to_y: 2 }],
    ["click", { ...window, element_token: "s0123abcd:3", delivery_mode: "foreground" }], ["press_key", { ...window, key: "a", scope: "desktop" }],
    // press_key modifiers use SendInput even when the supplied delivery mode is background or omitted.
    ["press_key", { ...window, key: "a", modifiers: ["ctrl"], delivery_mode: "background" }],
    ["press_key", { ...window, key: "a", modifiers: ["shift"] }],
    // An explicit foreground request is never swallowed by the browser exemption.
    ["browser_dialog", { action: "accept", delivery_mode: "foreground" }],
    ["set_value", { ...window, element_token: "s0123abcd:1", value: "x", delivery_mode: "foreground" }],
    // The overlay is safe only when explicitly scoped to the window; desktop and ambiguous moves wait.
    ["move_cursor", { x: 1, y: 1, scope: "desktop" }], ["move_cursor", { x: 1, y: 1 }], ["move_cursor", { ...window, x: 1, y: 1 }],
    // No window: it lands on whatever app or field the person has in front.
    ["click", { x: 4, y: 4 }], ["type_text", { text: "hi" }], ["press_key", { key: "return" }], ["hotkey", { keys: ["cmd", "q"] }],
    ["click", undefined], ["click", { pid: "42" }],
  ]) assert.equal(takesForeground(name, args), true, `${name} ${JSON.stringify(args)} takes the foreground`);
});

test("a foreground call waits while the person is using the computer; background calls never wait", () => {
  let idle = 0, clock = 1_000_000;
  const presence = createLentScreenPresence({ idleSeconds: () => idle, now: () => clock });
  assert.equal(presence.refusal("click", { pid: 42, window_id: 7, element_token: "s0123abcd:3" }), null);
  assert.equal(presence.refusal("click", { x: 1, y: 1 }), personActiveText("click"));
  idle = PERSON_AWAY_SECONDS - 1;
  assert.equal(presence.refusal("drag", {}), personActiveText("drag"));
  idle = PERSON_AWAY_SECONDS;
  assert.equal(presence.refusal("drag", {}), null);
  // A system that cannot tell idle time waits for nothing, as before.
  for (const unknown of [null, undefined, Number.NaN]) {
    assert.equal(createLentScreenPresence({ idleSeconds: () => unknown }).refusal("bring_to_front", {}), null);
  }
  assert.equal(createLentScreenPresence().refusal("bring_to_front", {}), null);
});

test("the bot's own foreground input is not mistaken for the person; the person's next touch is", () => {
  let idle = PERSON_AWAY_SECONDS, clock = 1_000_000;
  const presence = createLentScreenPresence({ idleSeconds: () => idle, now: () => clock });
  assert.equal(presence.refusal("click", { x: 1, y: 1 }), null);
  clock += 400; presence.acted("click", { x: 1, y: 1 });
  // The click itself reset the system's idle time.
  clock += 600; idle = 0;
  assert.equal(presence.refusal("type_text", { text: "a" }), null, "the bot's own click");
  clock += 3_000; idle = 3;
  assert.equal(presence.refusal("type_text", { text: "a" }), null, "still the bot's click, three seconds on");
  // The person touched the trackpad well after the bot's last foreground action.
  clock += 5_000; idle = 0;
  assert.equal(presence.refusal("type_text", { text: "a" }), personActiveText("type_text"));
  // A background action is never counted as the bot's own touch, however often it runs.
  presence.acted("click", { pid: 42, window_id: 7, element_token: "s0123abcd:1" });
  assert.equal(presence.refusal("type_text", { text: "a" }), personActiveText("type_text"));
});

test("only foreground cursor moves, modified keys and explicit foreground browser dialogs wait for the person", () => {
  let idle = 0;
  const presence = createLentScreenPresence({ idleSeconds: () => idle });
  assert.equal(presence.refusal("move_cursor", { x: 1, y: 1, scope: "window" }), null);
  assert.equal(presence.refusal("set_agent_cursor_motion", { session: "s", style: "signature_arc" }), null);
  assert.equal(presence.refusal("get_session", { session: "s" }), null);
  assert.equal(presence.refusal("move_cursor", { x: 1, y: 1 }), personActiveText("move_cursor"));
  assert.equal(presence.refusal("move_cursor", { x: 1, y: 1, scope: "desktop" }), personActiveText("move_cursor"));
  assert.equal(presence.refusal("press_key", { pid: 42, window_id: 7, key: "a", modifiers: ["ctrl"] }), personActiveText("press_key"));
  assert.equal(presence.refusal("browser_dialog", { target_id: "t", tab_id: "1", action: "accept", delivery_mode: "foreground" }), personActiveText("browser_dialog"));
  assert.equal(presence.refusal("browser_dialog", { target_id: "t", tab_id: "1", action: "inspect" }), null);
  assert.equal(presence.refusal("set_value", { pid: 42, window_id: 7, element_token: "s0123abcd:1", value: "x", delivery_mode: "foreground" }), personActiveText("set_value"));
});
