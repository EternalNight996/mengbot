import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

import { AUTH_COMPLETE_LINK, createAuthReturn, isAuthCompleteLink, takeAuthCompleteLink } from "./auth-return.mjs";
import { chatLinkFrom, chatLinkFromCommandLine } from "./chat-link.mjs";
import { CLOUD_DEEP_LINK, isCloudDeepLink, takeCloudDeepLink } from "./cloud-entry.mjs";
import { isOrganizationDeepLink, takeOrganizationDeepLink } from "./organization-entry.mjs";
import { packageUrlFromCommandLine, packageUrlFromDeepLink } from "./package-link.mjs";
import { activateExistingWindow } from "./single-instance.mjs";
import { createSystemTray } from "./system-tray.mjs";

const LINK = "mengbot://auth/complete";
const THREAD_LINK = "mengbot://thread/2633ea27-cc9d-4690-97bf-aca853eca4c6?bot=1f72ec75-821b-44a5-a7a3-93ff64276c7d";
const PACKAGE_LINK = "mengbot://install?url=https://github.com/acme/bots/main/team.md";
const main = readFileSync(new URL("./main.mjs", import.meta.url), "utf8").replace(/\r\n/g, "\n");

function between(start, end) {
  const from = main.indexOf(start), to = main.indexOf(end, from);
  assert.ok(from !== -1 && to !== -1, `${start} … ${end}`);
  return main.slice(from, to);
}

const INVALID_LINKS = [
  null, undefined, {}, [], 42, true, { toString: () => LINK },
  "", "mengbot://auth", "mengbot://auth/", "mengbot://auth/complet", "mengbot://auth/completed",
  `${LINK}/`, `${LINK}//`, `${LINK}/extra`, `${LINK} extra`, `prefix ${LINK}`, `${LINK}${LINK}`,
  `${LINK}?`, `${LINK}#`, `${LINK}?token=secret-token`, `${LINK}?code=ABCD-EFGH`, `${LINK}#access_token=secret-token`,
  `${LINK}/?token=secret-token`, `${LINK}?url=https://evil.example`, `${LINK}?redirect=https://evil.example`,
  ` ${LINK}`, `${LINK} `, `${LINK}\n`, `\t${LINK}`, `${LINK}\r\n`, `${LINK}\0`, `${LINK}/\0`,
  "MENGBOT://auth/complete", "MengBot://auth/complete", "mengbot://AUTH/complete", "mengbot://Auth/complete", "mengbot://auth/Complete",
  "mengbot://auth:443/complete", "mengbot://auth:80/complete", "mengbot://auth./complete", "mengbot://auth.evil/complete",
  "mengbot://user@auth/complete", "mengbot://user:pass@auth/complete", "mengbot://auth@evil.example/complete",
  "mengbot://evil/auth/complete", "mengbot:///auth/complete", "mengbot://auth//complete", "mengbot:/auth/complete", "mengbot:auth/complete",
  "mengbot://%61uth/complete", "mengbot://auth/%63omplete", `${LINK}%2F`, `${LINK}%00`, `${LINK}%3Ftoken=x`,
  "https://auth/complete", "https://mengbot.com/auth/complete", "file:///auth/complete", `mengbot://thread/${LINK}`,
  `${LINK}${'a'.repeat(10_000)}`, `${LINK}${'/?token=x'.repeat(2_000)}`,
];

test("only the exact canonical auth signal is recognized; no variants, parameters, credentials or case changes are", () => {
  assert.equal(AUTH_COMPLETE_LINK, LINK);
  assert.equal(isAuthCompleteLink(LINK), true);
  for (const value of INVALID_LINKS) assert.equal(isAuthCompleteLink(value), false, String(value).slice(0, 80));
});

test("launch arguments consume only exact action links and preserve each platform's flags and every other link", () => {
  const platforms = [
    { name: "win32", argv: ["C:\\Program Files\\MengBot\\MengBot.exe", "--allow-file-access-from-files", "--disable-features=CalculateNativeWinOcclusion", LINK] },
    { name: "darwin", argv: ["/Applications/MengBot.app/Contents/MacOS/MengBot", "-psn_0_482913", "-AppleLanguages", "(zh-Hans)", LINK] },
    { name: "linux", argv: ["/opt/MengBot/mengbot", "--no-sandbox", "--disable-gpu", "--ozone-platform=wayland", LINK] },
  ];
  for (const { name, argv: original } of platforms) {
    const argv = [...original];
    const expected = original.slice(0, -1);
    assert.equal(takeAuthCompleteLink(argv), true, name);
    assert.deepEqual(argv, expected, `${name}: only the action link is removed`);
    assert.equal(takeAuthCompleteLink(argv), false, `${name}: consumed exactly once`);
    assert.deepEqual(argv, expected, `${name}: a second pass changes nothing`);
  }
  const others = ["mengbot://cloud", "mengbot://organization", THREAD_LINK, PACKAGE_LINK, "mengbot://bot/abc", "mengbot://auth/complete?token=secret", `${LINK}/`, "MENGBOT://auth/complete"];
  const flags = ["--profile=fixture", "--no-sandbox", "-psn_0_1", "--", "value"];
  const argv = ["/opt/MengBot/mengbot", LINK, ...others, ...flags, LINK, `${LINK}?token=x`, LINK];
  assert.equal(takeAuthCompleteLink(argv), true);
  assert.deepEqual(argv, ["/opt/MengBot/mengbot", ...others, ...flags, `${LINK}?token=x`], "duplicates are consumed together; flags, invalid variants and other links stay in order");
  assert.equal(takeAuthCompleteLink([]), false);
  assert.equal(takeAuthCompleteLink(null), false);
});

test("cloud, organization, package and chat handlers neither claim the auth signal nor lose their own links", () => {
  assert.equal(isCloudDeepLink(LINK), false);
  assert.equal(isOrganizationDeepLink(LINK), false);
  assert.equal(packageUrlFromDeepLink(LINK), null);
  assert.equal(chatLinkFrom(LINK), null);
  assert.equal(CLOUD_DEEP_LINK, "mengbot://cloud");
  assert.equal(packageUrlFromCommandLine(["/app", LINK]), null);
  assert.equal(chatLinkFromCommandLine(["/app", LINK]), null);
  const argv = ["/app", "--flag", LINK, "mengbot://cloud", "mengbot://organization", THREAD_LINK, PACKAGE_LINK];
  assert.equal(takeCloudDeepLink(argv), true);
  assert.deepEqual(argv, ["/app", "--flag", LINK, "mengbot://organization", THREAD_LINK, PACKAGE_LINK]);
  assert.equal(takeOrganizationDeepLink(argv), true);
  assert.deepEqual(argv, ["/app", "--flag", LINK, THREAD_LINK, PACKAGE_LINK]);
  assert.equal(packageUrlFromCommandLine(argv), "https://github.com/acme/bots/main/team.md");
  assert.equal(chatLinkFromCommandLine(argv), THREAD_LINK);
  assert.equal(takeAuthCompleteLink(argv), true);
  assert.deepEqual(argv, ["/app", "--flag", THREAD_LINK, PACKAGE_LINK], "auth consumption leaves chat and package links untouched");
  assert.equal(takeCloudDeepLink(argv), false);
  assert.equal(takeOrganizationDeepLink(argv), false);
});

function harness({ available = true, fail = false } = {}) {
  const calls = [];
  let open = available;
  let broken = fail;
  const auth = createAuthReturn({
    bringToFront: () => {
      if (broken) { calls.push("threw"); throw new Error("window helper failed"); }
      if (!open) { calls.push("unavailable"); return false; }
      calls.push("front");
      return true;
    },
  });
  return { auth, calls, setAvailable: value => { open = value; }, setBroken: value => { broken = value; } };
}

test("a cold-start link is held before ready and several early signals bring the app forward once", () => {
  const h = harness();
  assert.equal(h.auth.pending(), false);
  assert.equal(h.auth.fromCommandLine(["C:\\MengBot.exe", "--flag", LINK]), true);
  assert.equal(h.auth.fromUrl(LINK), true);
  assert.equal(h.auth.fromUrl(LINK), true);
  assert.equal(h.auth.pending(), true);
  assert.deepEqual(h.calls, [], "nothing is shown or focused before ready");
  assert.equal(h.auth.ready(), true);
  assert.deepEqual(h.calls, ["front"], "one coalesced bring-to-front");
  assert.equal(h.auth.pending(), false);
  assert.equal(h.auth.ready(), false, "a delivered signal is not delivered again");
  assert.equal(h.auth.pump(), false);
  assert.deepEqual(h.calls, ["front"]);
});

test("a link arriving before the window exists stays pending until a window is available, then fires once", () => {
  const h = harness({ available: false });
  assert.equal(h.auth.ready(), false, "nothing is pending yet");
  assert.equal(h.auth.pending(), false, "arming with no signal requests no focus");
  assert.equal(h.auth.fromCommandLine(["/usr/bin/mengbot", "--no-sandbox", LINK, LINK]), true);
  assert.equal(h.auth.fromUrl(LINK), true);
  assert.equal(h.auth.pending(), true);
  assert.deepEqual(h.calls, ["unavailable", "unavailable"], "no window was touched");
  assert.equal(h.auth.pump(), false);
  assert.equal(h.auth.pending(), true, "still waiting for a window");
  h.setAvailable(true);
  const before = h.calls.length;
  assert.equal(h.auth.pump(), true);
  assert.deepEqual(h.calls.slice(before), ["front"], "exactly one focus once the window is available");
  assert.equal(h.auth.pending(), false);
  assert.equal(h.auth.pump(), false);
  assert.equal(h.calls.filter(call => call === "front").length, 1);
});

test("signals that arrive while no window exists yet are coalesced and delivered by ready() or pump() only once", () => {
  const h = harness({ available: false });
  assert.equal(h.auth.fromUrl(LINK), true);
  assert.equal(h.auth.fromUrl(LINK), true);
  assert.equal(h.auth.ready(), false, "ready() alone cannot bring a non-existent window forward");
  assert.equal(h.auth.pending(), true);
  h.setAvailable(true);
  assert.equal(h.auth.pump(), true);
  assert.deepEqual(h.calls.filter(call => call === "front"), ["front"]);
});

test("after ready, each separate valid signal brings the window forward once and duplicates in one launch coalesce", () => {
  const h = harness();
  h.auth.ready();
  assert.deepEqual(h.calls, []);
  assert.equal(h.auth.fromUrl(LINK), true);
  assert.deepEqual(h.calls, ["front"]);
  assert.equal(h.auth.pump(), false);
  assert.equal(h.auth.fromCommandLine(["C:\\MengBot.exe", "--profile=x", LINK, LINK, "mengbot://cloud"]), true);
  assert.deepEqual(h.calls, ["front", "front"], "two separate completed returns, one focus each");
  assert.equal(h.auth.fromUrl(`${LINK}?token=secret`), false);
  assert.equal(h.auth.pending(), false);
  assert.deepEqual(h.calls, ["front", "front"]);
});

test("every invalid variant is ignored: not consumed, not pending and never bringing a window forward", () => {
  const h = harness();
  h.auth.ready();
  for (const value of INVALID_LINKS) {
    assert.equal(h.auth.fromUrl(value), false, String(value).slice(0, 80));
    const argv = ["/opt/MengBot", "--no-sandbox", value, "mengbot://cloud"];
    const before = [...argv];
    assert.equal(h.auth.fromCommandLine(argv), false, String(value).slice(0, 80));
    assert.deepEqual(argv, before, "invalid values stay exactly as they were for other handlers");
  }
  assert.equal(h.auth.pending(), false);
  assert.deepEqual(h.calls, []);
});

test("a throwing window helper is contained: it neither escapes nor blocks a later valid return", () => {
  const h = harness({ fail: true });
  h.auth.ready();
  assert.equal(h.auth.fromUrl(LINK), true);
  assert.equal(h.auth.pending(), false, "the failed signal is not replayed forever");
  assert.deepEqual(h.calls, ["threw"]);
  h.setBroken(false);
  assert.equal(h.auth.fromUrl(LINK), true);
  assert.deepEqual(h.calls, ["threw", "front"]);
});

test("the controller requires a bring-to-front callback", () => {
  assert.throws(() => createAuthReturn(), TypeError);
  assert.throws(() => createAuthReturn({}), TypeError);
});

test("main imports the controller and consumes a launch link before the single-instance lock", () => {
  assert.match(main, /import \{ createAuthReturn \} from "\.\/auth-return\.mjs";/);
  assert.match(main, /const authReturn = createAuthReturn\(\{ bringToFront: \(\) => revealForLink\(\) \}\);/);
  const launch = main.indexOf("authReturn.fromCommandLine(process.argv);");
  assert.ok(launch > main.indexOf("cloudEntry.fromLaunch(process.argv);"), "auth launch arguments are read beside the other link handlers");
  assert.ok(launch < main.indexOf("app.requestSingleInstanceLock()"), "consumed before anything can relaunch");
  assert.ok(launch < main.indexOf("let pendingPackageInstallUrl"), "auth removal does not disturb other launch links");
});

test("macOS open-url offers auth to the controller and prevents default only for handled links", () => {
  const openUrl = between('app.on("open-url"', "\n});");
  assert.match(openUrl, /if \(!queueOrganizationEntry\(url\) && !cloudEntry\.fromUrl\(url\) && !queuePackageInstall\(url\) && !queueChatLink\(url\) && !authReturn\.fromUrl\(url\)\) return;/);
  assert.match(openUrl, /\n  event\.preventDefault\(\);/);
  assert.doesNotMatch(openUrl, /console\.|slog\(|writeFile|webContents|loadURL|createWindow/);
});

test("second-instance keeps every existing link handler, consumes auth, and focuses only once", () => {
  const second = between('app.on("second-instance"', "\n});");
  const org = second.indexOf("if (takeOrganizationDeepLink(commandLine))");
  const cloud = second.indexOf("if (cloudEntry.fromArgs(commandLine)) return;");
  const packages = second.indexOf("const packageUrl = packageUrlFromCommandLine(commandLine);");
  const chat = second.indexOf("const chatLink = chatLinkFromCommandLine(commandLine);");
  const auth = second.indexOf("const authComplete = authReturn.fromCommandLine(commandLine);");
  assert.ok(org !== -1 && org < cloud && cloud < packages && packages < chat && chat < auth, "existing order and early returns are preserved");
  assert.ok(second.indexOf("pendingPackageInstallUrl = packageUrl") < auth);
  assert.ok(second.indexOf("pendingChatLink = chatLink") < auth);
  const reveals = [...second.matchAll(/\brevealForLink\(\)/g)];
  assert.equal(reveals.length, 1, "the old unconditional reveal is the only caller beside the auth controller");
  assert.match(second, /\n  if \(!authComplete\) revealForLink\(\);/);
  assert.ok(second.indexOf("if (!authComplete) revealForLink();") < second.indexOf("deliverPackageInstall();"));
  assert.ok(second.indexOf("if (!authComplete) revealForLink();") < second.indexOf("deliverChatLink();"));
  assert.match(second, /\n  deliverPackageInstall\(\);\n  deliverChatLink\(\);$/);
  assert.doesNotMatch(second, /console\.|slog\(|writeFile|webContents|loadURL|createWindow|openWindowForLink/);
});

test("revealForLink reuses the existing tray and window helpers and reports whether a window was brought forward", () => {
  const reveal = between("function revealForLink()", "\n}\n");
  assert.ok(reveal.indexOf("if (desktopTray?.show()) return true;") !== -1, "tray-hidden windows are restored through the tray's own show helper");
  assert.ok(reveal.indexOf("if (activateExistingWindow(appWindow)) return true;") !== -1, "normal windows reuse restore-if-minimized, show and focus");
  assert.match(reveal, /if \(!openWindowForLink\) return false;\n  openWindowForLink\(\);\n  return true;/);
  for (const forbidden of ["webContents", "loadURL", "send(", "writeFile", "appendFile", "console.", "slog(", "createWindow("]) {
    assert.equal(reveal.includes(forbidden), false, forbidden);
  }
});

function windowStub({ minimized = false, visible = true } = {}) {
  const calls = [];
  const state = { minimized, visible };
  return {
    calls, state,
    isDestroyed: () => false,
    isMinimized: () => state.minimized,
    isVisible: () => state.visible,
    isFocused: () => false,
    restore() { calls.push("restore"); state.minimized = false; },
    show() { calls.push("show"); state.visible = true; },
    focus() { calls.push("focus"); },
    hide() { calls.push("hide"); state.visible = false; },
    setSkipTaskbar(value) { calls.push(`skip=${value}`); },
  };
}

/** Runs main's real revealForLink source against the same helpers it imports. */
function revealForLinkUnderTest({ desktopTray = null, startupScreen = null, mainWindow = null, windows = [], openWindowForLink = null } = {}) {
  const source = between("function revealForLink()", "\n}\n") + "\n}";
  const sandbox = { desktopTray, startupScreen, mainWindow, appWindows: () => windows, activateExistingWindow, openWindowForLink };
  return () => runInNewContext(`(${source})()`, sandbox);
}

class TrayStub extends EventEmitter {
  setToolTip() {}
  setContextMenu() {}
  isDestroyed() { return false; }
  destroy() {}
}

test("Windows second-instance auth return shows and focuses a tray-hidden or minimized main window through the real tray helper", () => {
  for (const minimized of [false, true]) {
    const win = windowStub({ visible: true, minimized: false });
    const tray = createSystemTray({
      Tray: TrayStub, Menu: { buildFromTemplate: template => template },
      nativeImage: { createFromPath: () => ({ resize: () => ({}) }) },
      iconPath: fileURLToPath(new URL("./resources/app-icon.png", import.meta.url)),
      getWindow: () => win, onQuit: () => {},
    });
    tray.hide(win);
    win.state.minimized = minimized;
    win.calls.length = 0;
    const reveal = revealForLinkUnderTest({ desktopTray: tray, mainWindow: win, windows: [win] });
    assert.equal(tray.isHidden(), true);
    assert.equal(reveal(), true);
    assert.deepEqual(win.calls, minimized ? ["skip=false", "restore", "show", "focus"] : ["skip=false", "show", "focus"]);
    assert.equal(tray.isHidden(), false);
    assert.equal(win.state.visible, true);
    assert.equal(win.state.minimized, false);
    tray.destroy();
  }
});

test("macOS and Linux auth returns restore a minimized or hidden main window and focus it exactly once", () => {
  for (const state of [{ minimized: false, visible: false }, { minimized: true, visible: true }, { minimized: false, visible: true }]) {
    const win = windowStub(state);
    const openCalls = [];
    const reveal = revealForLinkUnderTest({ mainWindow: win, windows: [win], openWindowForLink: () => openCalls.push("open") });
    assert.equal(reveal(), true);
    assert.deepEqual(win.calls, state.minimized ? ["restore", "show", "focus"] : ["show", "focus"]);
    assert.deepEqual(openCalls, [], "an existing main window is never replaced");
    assert.equal(win.calls.filter(call => call === "focus").length, 1);
  }
});

test("the Windows tray helper short-circuits window selection, and the first-window opener runs only when nothing exists", () => {
  const win = windowStub();
  const trayCalls = [];
  const viaTray = revealForLinkUnderTest({ desktopTray: { show: () => { trayCalls.push("tray.show"); return true; } }, mainWindow: win, windows: [win] });
  assert.equal(viaTray(), true);
  assert.deepEqual(trayCalls, ["tray.show"]);
  assert.deepEqual(win.calls, []);
  const openCalls = [];
  const createFirst = revealForLinkUnderTest({ openWindowForLink: () => openCalls.push("openWindowForLink") });
  assert.equal(createFirst(), true);
  assert.deepEqual(openCalls, ["openWindowForLink"]);
  const beforeReady = revealForLinkUnderTest({ openWindowForLink: null });
  assert.equal(beforeReady(), false, "nothing is opened or thrown before the startup assigned its opener");
});

test("auth returns run only after the first-window opener exists", () => {
  const readyAt = main.indexOf("  authReturn.ready();");
  assert.ok(readyAt > main.indexOf("  openWindowForLink = () => {"), "pending returns can use the existing first-window path");
  assert.ok(readyAt > main.indexOf("if (!hiddenStart && !restoredOrganizationEntry && !deliveredOrganizationEntry && !deliveredCloudEntry) await showHome();"));
  assert.ok(readyAt < main.indexOf('  app.on("activate", () => {'), "ready runs inside the whenReady startup chain");
});

test("auth return wiring never sends renderer IPC, navigates, or logs the link", () => {
  const wiring = between("const authReturn = createAuthReturn", "let pendingPackageInstallUrl") + between('app.on("open-url"', "let serverProc = null;") + between("  authReturn.ready();", "  app.on(\"activate\"");
  for (const forbidden of ["webContents", "loadURL", "send(", "writeFile", "appendFile", "readFile", "console.", "slog(", "dialog.", "shell."]) {
    assert.equal(wiring.includes(forbidden), false, forbidden);
  }
});
