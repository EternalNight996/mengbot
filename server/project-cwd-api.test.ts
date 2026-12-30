import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { launchVerificationServer, type VerificationServer } from "../scripts/control-mengbot.ts";

describe("workspace folders bound to a working directory through the local API", () => {
  let fixture: VerificationServer;
  const evidence: unknown[] = [];
  const api = async (method: string, path: string, body?: unknown, token?: string) => {
    const response = await fetch(`${fixture.info.url}${path}`, {
      method,
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const result = { status: response.status, body: await response.json() as any };
    // Pairing credentials stay inside this disposable test, never in evidence.
    if (!path.startsWith("/api/auth/")) evidence.push({ method, path, body, result });
    return result;
  };
  const folder = (name: string) => { const dir = join(fixture.info.dataDir, name); mkdirSync(dir, { recursive: true }); return dir; };
  const getBot = async (botId: string) => (await api("GET", "/api/bots?messages=30")).body.bots.find((bot: any) => bot.id === botId);

  beforeAll(async () => { fixture = await launchVerificationServer(); });
  afterAll(async () => {
    if (!fixture) return;
    const evidencePath = `${fixture.info.logPath}.project-cwd.json`;
    writeFileSync(evidencePath, JSON.stringify({ fixture: fixture.info, requests: evidence }, null, 2));
    console.info(JSON.stringify({ ...fixture.info, evidencePath }));
    await fixture.close();
  });

  it("creates a workspace from a chosen folder, inherits it for new conversations, keeps old ones frozen, and clears it", async () => {
    const alpha = folder("ws-alpha");
    const beta = folder("ws-beta");
    const note = join(alpha, "note.txt"); writeFileSync(note, "fixture\n");
    const bot = (await api("POST", "/api/bots", { name: "Workspace fixture" })).body.bot;

    const created = await api("POST", `/api/bots/${bot.id}/projects`, { cwd: alpha });
    expect(created.status).toBe(201);
    expect(created.body.project).toMatchObject({ name: "ws-alpha", cwd: alpha });
    const workspaceId = created.body.project.id;
    const first = await api("POST", `/api/bots/${bot.id}/tasks`, { projectId: workspaceId, title: "First" });
    expect(first.status).toBe(201);
    expect(first.body.task.cwd).toBe(alpha);

    const named = await api("POST", `/api/bots/${bot.id}/projects`, { name: "  Beta work  ", emoji: "🚀", cwd: `  ${beta}  ` });
    expect(named.status).toBe(201);
    expect(named.body.project).toEqual({ id: expect.any(String), name: "Beta work", emoji: "🚀", cwd: beta });

    const rebound = await api("PATCH", `/api/bots/${bot.id}/projects/${workspaceId}`, { cwd: beta });
    expect(rebound.status).toBe(200);
    expect(rebound.body.project.cwd).toBe(beta);
    const second = await api("POST", `/api/bots/${bot.id}/tasks`, { projectId: workspaceId, title: "Second" });
    expect(second.body.task.cwd).toBe(beta);
    expect((await getBot(bot.id)).tasks.find((task: any) => task.threadId === first.body.task.threadId).cwd).toBe(alpha);

    const cleared = await api("PATCH", `/api/bots/${bot.id}/projects/${workspaceId}`, { cwd: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.project.cwd).toBeUndefined();
    const third = await api("POST", `/api/bots/${bot.id}/tasks`, { projectId: workspaceId, title: "Third" });
    expect(third.status).toBe(201);
    expect(third.body.task).not.toHaveProperty("cwd");

    for (const cwd of ["relative/path", join(alpha, "missing"), note, "", 7, [], true]) {
      expect((await api("POST", `/api/bots/${bot.id}/projects`, { name: "Bad", cwd })).status).toBe(400);
    }
    expect((await api("POST", `/api/bots/${bot.id}/projects`, { cwd: null })).status).toBe(400);
    expect((await api("POST", `/api/bots/${bot.id}/projects`, { name: "Grouping only" })).status).toBe(201);
    expect((await api("PATCH", `/api/bots/${bot.id}/projects/${workspaceId}`, { modelSelection: null })).status).toBe(400);

    const persisted = () => JSON.parse(readFileSync(join(fixture.info.dataDir, "bots.json"), "utf8")).find((item: any) => item.id === bot.id);
    expect(persisted().projects.find((project: any) => project.id === named.body.project.id).cwd).toBe(beta);
  });

  it("lets a non-admin use a preset workspace folder for a new conversation, but not create or change workspaces", async () => {
    const gamma = folder("ws-gamma");
    const delta = folder("ws-delta");
    const bot = (await api("POST", "/api/bots", { name: "Workspace member fixture" })).body.bot;
    const preset = (await api("POST", `/api/bots/${bot.id}/projects`, { name: "Gamma", cwd: gamma })).body.project;
    const pairing = (await api("POST", "/api/auth/pairing", { scopes: ["client"] })).body;
    const session = (await api("POST", "/api/auth/pair", { code: pairing.code, label: "Workspace-only fixture" })).body;
    const token = session.token as string;
    expect(typeof token).toBe("string");

    expect((await api("POST", `/api/bots/${bot.id}/projects`, { name: "Notes" }, token)).status).toBe(403);
    expect((await api("POST", `/api/bots/${bot.id}/projects`, { name: "Nope", cwd: gamma }, token)).status).toBe(403);
    expect((await api("PATCH", `/api/bots/${bot.id}/projects/${preset.id}`, { cwd: null }, token)).status).toBe(403);
    expect((await api("PATCH", `/api/bots/${bot.id}/projects/${preset.id}`, { cwd: delta }, token)).status).toBe(403);

    const inherited = await api("POST", `/api/bots/${bot.id}/tasks`, { projectId: preset.id, title: "Inherited" }, token);
    expect(inherited.status).toBe(201);
    expect(inherited.body.task.cwd).toBe(gamma);
    expect((await api("POST", `/api/bots/${bot.id}/tasks`, { projectId: preset.id, cwd: delta, title: "Explicit" }, token)).status).toBe(403);
    expect((await api("PATCH", `/api/bots/${bot.id}/projects/${preset.id}`, { name: "Gamma renamed" }, token)).status).toBe(403);
  });

  it("refuses to start a new conversation in a bound workspace whose folder disappeared", async () => {
    const gone = folder("ws-gone");
    const bot = (await api("POST", "/api/bots", { name: "Workspace gone fixture" })).body.bot;
    const preset = (await api("POST", `/api/bots/${bot.id}/projects`, { cwd: gone })).body.project;
    rmSync(gone, { recursive: true, force: true });
    expect(existsSync(gone)).toBe(false);
    const refused = await api("POST", `/api/bots/${bot.id}/tasks`, { projectId: preset.id, title: "Missing folder" });
    expect(refused.status).toBe(400);
    expect(refused.body.error).toContain("doesn't exist");
  });
});
