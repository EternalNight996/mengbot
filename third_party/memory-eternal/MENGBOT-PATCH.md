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

## 2. Reflect MengBot's in-app MCP mount in the Agent MCP panel

- Files: `lib/mcp-hosts.js` (`HOSTS.mengbot`) and `lib/mcp-mount.js` (`getMount`).
- Upstream's `mengbot` host adapter only knew about a project `.mcp.json` (and only counted as installed when `MEMORY_HOST_MENGBOT_PROJECT` was set). MengBot actually mounts `memory-eternal` through its in-app MCP servers (`~/.mengbot/config.json` → `mcpServers.memory-eternal`), so the built-in memory page's 「Agent MCP 挂载状态」 showed `MengBot（机器人项目）未挂载` even though every bot already had the memory tools.
- Patch: the `mengbot` host adapter now reads `~/.mengbot/config.json` (or `MEMORY_HOST_MENGBOT_CONFIG`):
  - entry present and `enabled !== false` → host is installed + mounted, path `~/.mengbot/config.json`; label 「MengBot（应用内 MCP）」;
  - entry missing or `enabled: false` → installed + not mounted (truthful);
  - write/remove in this app-config mode is refused with a message pointing to MengBot's 「应用 → MCP servers」 — the running MengBot app holds the same config file, so the memory panel only reflects it and never races a second writer;
  - `MEMORY_HOST_MENGBOT_PROJECT=<project root>` still switches the row to the project-level `.mcp.json` mode and keeps the original read/write/remove behaviour.
- `getMount()` now falls back to the first mounted JSON host entry (e.g. the in-app MCP entry) for `entry`, `drift` and self-test when DSH itself is not mounted, and infers the local target vault from `MEMORY_VAULT_DIR` when no mount state file exists yet.
- Why not launch DSH host from here: MengBot's built-in memory service sets `DSH_HOME=~/.mengbot` on purpose so this panel never writes DSH's own `~/.dsh/mcp-servers.json`; DSH's host is managed by DSH's memory plugin.

