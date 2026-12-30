import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ATTACHMENTS_DIR } from "../attachments.ts";
import { DATA_DIR } from "../config.ts";
import type { ModelSelection } from "../contracts.ts";
import { json, readBody } from "../harness/http.ts";
import type { RequestAuth } from "../request-auth.ts";
import { Store } from "../store.ts";
import { dispatchRoutes } from "./table.ts";
import { createThreadRoutes, type ThreadRouteDeps } from "./threads.ts";

const sonnet: ModelSelection = { instanceId: "claude", model: "claude-sonnet-5" };
const servers: Server[] = [];

beforeEach(() => rmSync(DATA_DIR, { recursive: true, force: true }));
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
});

async function serve(keptAttachments: () => ReadonlySet<string> | null, existingStore?: Store): Promise<string> {
  const deps = { store: existingStore ?? new Store(() => sonnet), viewerFor: () => ({}), visibleTo: () => ({ bot: () => true, group: () => true }), workspaceAccess: () => null, desktopMutationToken: () => undefined, companionMutationToken: () => undefined, cliOwnerToken: () => undefined, userName: () => "Mengyou", keptAttachments } as unknown as ThreadRouteDeps;
  const routes = [createThreadRoutes(deps)];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const auth = { kind: "loopback", scopes: ["admin"] } as RequestAuth;
    try {
      if (!await dispatchRoutes(routes, { req, res, url, path: url.pathname, method: req.method ?? "GET", auth, json, readBody })) json(res, 404, {});
    } catch (error) {
      json(res, 500, { error: String(error) });
    }
  });
  servers.push(server);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

describe("POST /api/attachment-storage", () => {
  // routines.attachmentPaths() is null while routines.json is unreadable or a saved row's attachments are malformed.
  it("deletes nothing while the files to keep are unknown", async () => {
    mkdirSync(ATTACHMENTS_DIR, { recursive: true });
    const file = join(ATTACHMENTS_DIR, "brief.pdf");
    writeFileSync(file, "brief");
    const base = await serve(() => null);

    const cleared = await fetch(`${base}/api/attachment-storage`, { method: "POST" });

    expect([cleared.status, await cleared.text()]).toEqual([503, JSON.stringify({ error: "Routines are still loading. Try again in a moment." })]);
    expect(existsSync(file)).toBe(true);
  });
});

describe("exact-message file preview for artifact basenames", () => {
  it("resolves a basename only on the message that actually owns that attachment", async () => {
    const store = new Store(() => sonnet);
    const bot = store.createBot({ name: "Media bot" }, { seedMessages: false });
    const thread = bot.threadId;
    mkdirSync(ATTACHMENTS_DIR, { recursive: true });
    const clip = join(ATTACHMENTS_DIR, "clip-safe-abc.mp4");
    writeFileSync(clip, "fake-mp4-bytes");
    const withClip = store.appendMessage(thread, {
      role: "bot", kind: "text", text: "here is the clip",
      attachments: [{ kind: "file", path: clip, mime: "video/mp4", name: "clip.mp4", model: "video-model", source: "mb" }],
    });
    const withoutClip = store.appendMessage(thread, { role: "bot", kind: "text", text: "no attachment here" });
    const duplicated = store.appendMessage(thread, {
      role: "bot", kind: "text", text: "two files share a basename",
      attachments: [
        { kind: "file", path: join(ATTACHMENTS_DIR, "a", "same-name.mp4"), mime: "video/mp4", name: "one.mp4", model: "video-model" },
        { kind: "file", path: join(ATTACHMENTS_DIR, "b", "same-name.mp4"), mime: "video/mp4", name: "two.mp4", model: "video-model" },
      ],
    });
    const base = await serve(() => new Set(), store);
    const post = (messageId: string, path: unknown) => fetch(`${base}/api/threads/${thread}/messages/${messageId}/file`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path }),
    });

    // Artifact DTOs send only the safe basename; the server maps it to the real stored path.
    const named = await post(withClip.id, "clip-safe-abc.mp4");
    expect(named.status).toBe(200);
    expect(await named.text()).toBe("fake-mp4-bytes");
    expect(named.headers.get("content-type")).toBe("video/mp4");
    // Existing full-path callers continue to work unchanged.
    const full = await post(withClip.id, clip);
    expect(full.status).toBe(200);
    expect(await full.text()).toBe("fake-mp4-bytes");
    // Another message cannot claim the same basename; path traversal spellings are not resolved.
    expect((await post(withoutClip.id, "clip-safe-abc.mp4")).status).toBe(403);
    expect((await post(withClip.id, "../clip-safe-abc.mp4")).status).toBe(403);
    expect((await post(withClip.id, "/clip-safe-abc.mp4")).status).toBe(403);
    // Ambiguous duplicate basenames on one message are refused rather than guessed.
    expect((await post(duplicated.id, "same-name.mp4")).status).toBe(403);
    // A user message cannot use the bot-basename path.
    const userLine = store.appendMessage(thread, { role: "user", kind: "text", text: "uploaded" });
    expect((await post(userLine.id, "clip-safe-abc.mp4")).status).toBe(403);
  });
});
