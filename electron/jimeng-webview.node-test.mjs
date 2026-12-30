import test from "node:test";
import assert from "node:assert/strict";
import { JIMENG_WEBVIEW_PARTITION, JIMENG_WEBVIEW_URL, jimengEmbeddedPermissionAllowed, jimengWebviewAttachAllowed, jimengWebviewUrlAllowed, lockJimengWebviewPreferences } from "./jimeng-webview.mjs";

test("only the Jimeng workbench home URL may attach as the embedded webview", () => {
  assert.equal(JIMENG_WEBVIEW_URL, "https://jimeng.jianying.com/ai-tool/home");
  assert.equal(jimengWebviewAttachAllowed(JIMENG_WEBVIEW_URL), true);
  assert.equal(jimengWebviewAttachAllowed("https://jimeng.jianying.com/ai-tool/home/"), true);
  assert.equal(jimengWebviewAttachAllowed("https://jimeng.jianying.com.evil.example/ai-tool/home"), false);
  assert.equal(jimengWebviewAttachAllowed("http://jimeng.jianying.com/ai-tool/home"), false);
  assert.equal(jimengWebviewAttachAllowed("https://jimeng.jianying.com/ai-tool/other"), false);
  assert.equal(jimengWebviewAttachAllowed("file:///C:/Windows/win.ini"), false);
  assert.equal(jimengWebviewAttachAllowed(""), false);
});

test("the embedded guest is locked to a sandboxed, preload-free persistent partition", () => {
  const prefs = { preload: "/tmp/evil.js", preloadURL: "file:///evil.js", nodeIntegration: true, contextIsolation: false, sandbox: false, webSecurity: false };
  lockJimengWebviewPreferences(prefs);
  assert.equal(prefs.preload, undefined);
  assert.equal(prefs.preloadURL, undefined);
  assert.equal(prefs.nodeIntegration, false);
  assert.equal(prefs.contextIsolation, true);
  assert.equal(prefs.sandbox, true);
  assert.equal(prefs.webSecurity, true);
  assert.equal(prefs.partition, JIMENG_WEBVIEW_PARTITION);
  assert.equal(JIMENG_WEBVIEW_PARTITION, "persist:jimeng");
});

test("embedded navigation stays on http(s) and only Jimeng may use clipboard-write/fullscreen", () => {
  assert.equal(jimengWebviewUrlAllowed("https://jimeng.jianying.com/ai-tool/home"), true);
  assert.equal(jimengWebviewUrlAllowed("https://sso.jianying.com/login"), true);
  assert.equal(jimengWebviewUrlAllowed("javascript:alert(1)"), false);
  assert.equal(jimengWebviewUrlAllowed("file:///etc/passwd"), false);
  assert.equal(jimengEmbeddedPermissionAllowed("clipboard-sanitized-write", "https://jimeng.jianying.com/ai-tool/home"), true);
  assert.equal(jimengEmbeddedPermissionAllowed("fullscreen", "https://jimeng.jianying.com"), true);
  for (const permission of ["media", "geolocation", "notifications", "clipboard-read", "openExternal"]) {
    assert.equal(jimengEmbeddedPermissionAllowed(permission, "https://jimeng.jianying.com/ai-tool/home"), false);
  }
  assert.equal(jimengEmbeddedPermissionAllowed("fullscreen", "https://jimeng.jianying.com.evil.example/ai-tool/home"), false);
  assert.equal(jimengEmbeddedPermissionAllowed("clipboard-sanitized-write", "https://example.com"), false);
});
