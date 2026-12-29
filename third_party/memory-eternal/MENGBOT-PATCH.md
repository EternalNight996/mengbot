# MengBot local patch — memory-eternal 0.62.0

Source: published `@mengbot/mem@0.62.0` build (MIT), vendored under `third_party/memory-eternal/`.
Upstream repository: `E:\Desktop\worker\memory-eternal` (v0.62.0, commit `243b7c9`).

## 1. Allow the MengBot desktop frame to embed the memory UI

- File: `lib/api.js` (`SECURITY_HEADERS`, also used by `lib/web.js` for every page/API/static response).
- Upstream CSP `frame-ancestors 'self' dsh-app:` only allows DSH's `dsh-app:` renderer, so MengBot's renderer origin (`http://127.0.0.1:<port>` packaged, `http://localhost:5173` dev) is refused with "127.0.0.1:18799 不允许其他应用显示它".
- Patch: `frame-ancestors 'self' dsh-app: http://127.0.0.1:* http://localhost:*` — loopback HTTP origins only; remote origins are still refused.
- MengBot checks the same header with `server/web-panel-framing.ts` before showing the panel.

```diff
-    "frame-ancestors 'self' dsh-app:",
+    "frame-ancestors 'self' dsh-app: http://127.0.0.1:* http://localhost:*",
```
