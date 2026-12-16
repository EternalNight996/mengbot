// The desktop bundle served from MB_STATIC_DIR: content types, cache rules and the SPA fallback.
import { readFileSync } from "node:fs";
import type { ServerResponse } from "node:http";
import { extname, join } from "node:path";
import { accountConfigScript } from "../shared/account-endpoints.mjs";

const MIME: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
};

/**
 * The desktop window's document. The app has no inline scripts, so script-src stays 'self' (an injected inline
 * script or an external loader is refused); inline styles are required by React. Web panels are framed on
 * purpose, hence frame-src; the renderer talks to the local server over http/ws, and avatars/audio may be blob/data.
 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "media-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' ws: wss:",
  "worker-src 'self' blob:",
  "frame-src 'self' https: http:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

/** Never framed (a hidden frame could act on a pair or sign-in page unseen), and no Referer. */
const PAGE_HEADERS = {
  "content-security-policy": CONTENT_SECURITY_POLICY,
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
} as const;

/** Pages with an entry of their own: the app, and the desktop window's rail of places. */
const PAGES: Record<string, string> = { "/": "/index.html", "/rail": "/rail.html" };

/**
 * Public account / top-up links come from the server's environment, not from build-time constants: the container can
 * be repointed with MB_ACCOUNT_CENTER_URL, MB_RECHARGE_URL, MB_OIDC_ISSUER or MB_ACCOUNT_API_BASE without a rebuild.
 * The renderer reads them from a same-origin script (script-src 'self' stays intact; no inline script is added).
 */
const ACCOUNT_CONFIG_PATH = "/mb-account-config.js";
const ACCOUNT_CONFIG_TAG = `<script src="${ACCOUNT_CONFIG_PATH}"></script>`;

function withAccountConfig(html: string): string {
  // Only real documents get the tag; the synthetic bodies some tests serve are left byte-for-byte alone.
  // It goes first inside <head> so the synchronous config script runs before any deferred module bundle.
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (head) => `${head}${ACCOUNT_CONFIG_TAG}`);
  return html.includes("</head>") ? html.replace("</head>", `${ACCOUNT_CONFIG_TAG}</head>`) : html;
}

/** Public by design: the same bundle anyone can download, with no secrets, and /pair must load before a session exists. */
export function serveStatic(res: ServerResponse, path: string, staticDir: string | null): boolean {
  if (!staticDir) return false;
  if (path === ACCOUNT_CONFIG_PATH) {
    res.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" });
    res.end(Buffer.from(accountConfigScript(process.env), "utf8"));
    return true;
  }
  const safe = PAGES[path] ?? path.replace(/\.\./g, "");
  const file = join(staticDir, safe);
  try {
    const data = readFileSync(file);
    const type = MIME[extname(file)] ?? "application/octet-stream";
    // Vite content-hashes every file under /assets/, so those URLs are immutable while public/ has no assets/ dir.
    const cache = type === "text/html" ? "no-cache" : safe.startsWith("/assets/") ? "public, max-age=31536000, immutable" : null;
    res.writeHead(200, { "content-type": type, ...(type === "text/html" ? PAGE_HEADERS : {}), ...(cache ? { "cache-control": cache } : {}) });
    res.end(type === "text/html" ? Buffer.from(withAccountConfig(data.toString("utf8")), "utf8") : data);
    return true;
  } catch {
      // SPA fallback, never immutable: a missing chunk answered with the page must not stay cached under the chunk's URL.
    try {
      const data = readFileSync(join(staticDir, "index.html"));
      res.writeHead(200, { "content-type": "text/html", "cache-control": "no-cache", ...PAGE_HEADERS });
      res.end(Buffer.from(withAccountConfig(data.toString("utf8")), "utf8"));
      return true;
    } catch {
      return false;
    }
  }
}
