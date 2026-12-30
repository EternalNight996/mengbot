// In-app Jimeng AI workbench: the vendor page is embedded as a sandboxed Electron webview guest.
// jimeng.jianying.com sends X-Frame-Options: SAMEORIGIN, so a normal iframe from the app origin cannot show it;
// a webview is a separate browser context, keeps its own persistent login partition, and never gets app preload/node access.

export const JIMENG_WEBVIEW_URL = "https://jimeng.jianying.com/ai-tool/home";
export const JIMENG_WEBVIEW_PARTITION = "persist:jimeng";
export const JIMENG_WEBVIEW_ORIGIN = "https://jimeng.jianying.com";

/** Only the workbench home URL may be attached as the app's Jimeng webview. */
export function jimengWebviewAttachAllowed(src) {
  try {
    const url = new URL(src);
    return url.protocol === "https:" && url.hostname === "jimeng.jianying.com" && url.pathname.replace(/\/+$/, "") === "/ai-tool/home";
  } catch {
    return false;
  }
}

/** Whether a URL may be navigated to inside the embedded browser (the page and its own login flow). */
export function jimengWebviewUrlAllowed(rawUrl) {
  try {
    const url = new URL(rawUrl);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

/** Force secure guest preferences even if the renderer's attach request asked for more. */
export function lockJimengWebviewPreferences(webPreferences) {
  delete webPreferences.preload;
  delete webPreferences.preloadURL;
  webPreferences.nodeIntegration = false;
  webPreferences.nodeIntegrationInSubFrames = false;
  webPreferences.contextIsolation = true;
  webPreferences.sandbox = true;
  webPreferences.webSecurity = true;
  webPreferences.allowRunningInsecureContent = false;
  webPreferences.partition = JIMENG_WEBVIEW_PARTITION;
  return webPreferences;
}

/** The embedded page gets only copy-after-click and fullscreen, only on its own https origin. */
export function jimengEmbeddedPermissionAllowed(permission, requestingUrlOrOrigin) {
  if (permission !== "clipboard-sanitized-write" && permission !== "fullscreen") return false;
  try {
    const url = new URL(requestingUrlOrOrigin);
    return url.protocol === "https:" && url.hostname === "jimeng.jianying.com";
  } catch {
    return false;
  }
}
