# MengBot bridge (DSH host plugin)

A token-protected loopback bridge inside the DeepSeek Harness Host. MengBot uses it to create a fresh workspace and session in the same GUI instance, submit text, and consume live events without CUA or accessibility automation.

Discovery: `%USERPROFILE%\.dsh\mengbot-bridge\bridge.json` contains the ephemeral loopback URL and bearer token. Do not copy that file into logs or repositories.

Endpoints (Bearer token required except health):
- `GET /v1/health`
- `POST /v1/tasks` with `{prompt,title?}` → creates workspace + blank session + submits prompt
- `GET /v1/tasks/:id` → snapshot and recent events
- `GET /v1/tasks/:id/events` → SSE
- `POST /v1/tasks/:id/cancel`
- `GET /v1/tasks/:id/wait?timeoutMs=30000` → sessionController.wait output

DSH plugin APIs are fast-moving; this bundle targets the installed 0.3.0-rc.3 profile.
