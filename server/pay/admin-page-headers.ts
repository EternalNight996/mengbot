// Headers for the management console's single-page HTML. The page is one file with inline event handlers, so
// 'unsafe-inline' is required for scripts; the policy still blocks cross-origin script loads (including dynamic
// import), network exfiltration through fetch/XHR/WebSocket, framing, and base/form hijacking.
export const ADMIN_PAGE_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "content-security-policy": [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    // Ad previews and QR images are data: or the storefront host.
    "img-src 'self' data: https:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; "),
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
} as const;
