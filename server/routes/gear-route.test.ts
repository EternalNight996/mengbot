// 装备模式 (shared/gear.ts): the field a PATCH carries, the minimal whole-body endpoint other hosts call, and what
// the store does with a value it did not write. Each test file gets its own throwaway home, so bots.json is local.
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { parseGear } from "../../shared/gear.ts";
import type { WireBot } from "../../shared/wire.ts";
import { DATA_DIR, type AppConfig } from "../config.ts";
import type { ModelSelection } from "../contracts.ts";
import type { RequestAuth } from "../request-auth.ts";
import { Store, type BotRecord } from "../store.ts";
import { createBotPatchRoutes, type BotPatchRouteDeps } from "./bot-patch.ts";
import { PASS, type RouteContext } from "./table.ts";

const sonnet: ModelSelection = { instanceId: "claude", model: "claude-sonnet-5" };
const BOTS_FILE = join(DATA_DIR, "bots.json");

beforeEach(() => {
  rmSync(DATA_DIR, { recursive: true, force: true });
});

const savedBots = (): any[] => JSON.parse(readFileSync(BOTS_FILE, "utf8"));

function fixture(level: "none" | "view" | "chat" | "edit" = "chat") {
  const store = new Store(() => sonnet);
  const bot = store.createBot({ name: "Scout" });
  const frames: Array<Record<string, unknown>> = [];
  // Only what these routes touch; any other dependency is absent, and a route that reached for one would throw.
  const deps = {
    store,
    cfg: {} as AppConfig,
    requestedTaskBot: () => null,
    activeVpsThreads: new Set<string>(),
    wireBot: (record: BotRecord) => record as unknown as WireBot,
    broadcast: (payload: Record<string, unknown>) => { frames.push(payload); },
    audienceChanged: () => {},
    assertTeamComputerChangeIdle: () => {},
    routines: () => null,
    levelOf: () => level,
    mainThreadTasks: (botId: string) => store.tasks(botId),
  } as unknown as BotPatchRouteDeps;
  const handler = createBotPatchRoutes(deps);
  const call = async (method: string, path: string, body: unknown, as: { auth?: RequestAuth; headers?: Record<string, string> } = {}) => {
    const sent: Array<{ status: number; body: any }> = [];
    const out = await handler({
      req: { headers: as.headers ?? {} } as unknown as IncomingMessage,
      res: {} as ServerResponse,
      url: new URL(`http://localhost${path}`),
      path,
      method,
      auth: as.auth ?? ({ kind: "loopback", scopes: ["admin"] } as RequestAuth),
      json: ((_res: ServerResponse, status: number, response: unknown) => {
        sent.push({ status, body: response });
      }) as RouteContext["json"],
      readBody: (async () => body) as RouteContext["readBody"],
    });
    if (out === PASS) throw new Error(`${method} ${path} was not handled`);
    expect(sent).toHaveLength(1);
    return sent[0]!;
  };
  const patch = (botId: string, body: Record<string, unknown>, as: { auth?: RequestAuth; headers?: Record<string, string> } = {}) =>
    call("PATCH", `/api/bots/${botId}`, body, as);
  const gear = (botId: string, body: unknown, method = "POST", as: { auth?: RequestAuth; headers?: Record<string, string> } = {}) =>
    call(method, `/api/bots/${botId}/gear`, body, as);
  return { store, bot, frames, call, patch, gear };
}

const member = (email = "member@example.com") =>
  ({ kind: "session", via: "bearer", scopes: ["client"], session: { id: "s-member", email, label: "Front desk" } } as unknown as RequestAuth);

describe("PATCH /api/bots/:id gear", () => {
  it("writes the gear to bots.json and answers with the wire bot carrying it", async () => {
    const { bot, patch } = fixture();

    const stored = await patch(bot.id, { gear: "recon" });

    expect(stored.status, JSON.stringify(stored.body)).toBe(200);
    expect(stored.body.bot.gear).toBe("recon");
    expect(savedBots().find((row) => row.id === bot.id).gear).toBe("recon");

    const cleared = await patch(bot.id, { gear: "" });

    expect(cleared.status).toBe(200);
    expect(cleared.body.bot.gear).toBe("");
    expect(savedBots().find((row) => row.id === bot.id).gear).toBe("");
  });

  it("stores no gear for anything that is not one of the six ids, and never throws", async () => {
    const { store, bot, patch } = fixture();

    for (const garbage of ["../../etc", "RedTeam", 42, null, {}, [], true]) {
      const answered = await patch(bot.id, { gear: garbage });

      expect(answered.status, JSON.stringify(garbage)).toBe(200);
      expect(store.bot(bot.id)?.gear, JSON.stringify(garbage)).toBe("");
      expect(answered.body.bot.gear).toBe("");
    }
    expect(savedBots().find((row) => row.id === bot.id).gear).toBe("");
  });

  it("refuses a member's session and a paired device", async () => {
    const { store, bot, patch } = fixture();

    const fromMember = await patch(bot.id, { gear: "redteam" }, { auth: member() });
    const fromPhone = await patch(bot.id, { gear: "redteam" }, { headers: { "x-mengbot-companion": "1" } });

    expect(fromMember.status).toBe(403);
    expect(fromMember.body.error).toMatch(/not "gear"/);
    expect(fromPhone.status).toBe(403);
    expect(store.bot(bot.id)?.gear).toBeUndefined();
  });
});

describe("POST/PUT /api/bots/:id/gear", () => {
  it("sets the gear and tells a running UI, for every accepted path and verb", async () => {
    const { store, bot, frames, call } = fixture();

    const set = await call("POST", `/api/bots/${bot.id}/gear`, { gear: "recon" });
    expect(set.status, JSON.stringify(set.body)).toBe(200);
    expect(set.body).toEqual({ ok: true, gear: "recon" });
    expect(store.bot(bot.id)?.gear).toBe("recon");
    expect(savedBots().find((row) => row.id === bot.id).gear).toBe("recon");
    expect(frames.at(-1)).toMatchObject({ kind: "bot", bot: { id: bot.id, gear: "recon" } });

    const put = await call("PUT", `/api/bots/${bot.id}/gear`, { gear: "lateral" });
    expect(put.status, JSON.stringify(put.body)).toBe(200);
    expect(put.body).toEqual({ ok: true, gear: "lateral" });

    const alias = await call("POST", `/api/bot/${bot.id}/gear`, { gear: "radio" });
    expect(alias.status, JSON.stringify(alias.body)).toBe(200);
    expect(alias.body).toEqual({ ok: true, gear: "radio" });

    const aliasPut = await call("PUT", `/api/bot/${bot.id}/gear`, { gear: "re" });
    expect(aliasPut.status).toBe(200);
    expect(aliasPut.body).toEqual({ ok: true, gear: "re" });
    expect(store.bot(bot.id)?.gear).toBe("re");
  });

  it("answers with the stored value for an unknown or absent gear, never a 400", async () => {
    const { store, bot, gear } = fixture();
    await gear(bot.id, { gear: "recon" });

    for (const body of [{ gear: "nonsense" }, { gear: 42 }, { gear: null }, {}, undefined]) {
      const answered = await gear(bot.id, body);

      expect(answered.status, JSON.stringify(body)).toBe(200);
      expect(answered.body).toEqual({ ok: true, gear: "" });
      expect(store.bot(bot.id)?.gear).toBe("");
    }
  });

  it("404s an unknown bot, on both spellings", async () => {
    const { call } = fixture();

    for (const path of ["/api/bots/nope/gear", "/api/bot/nope/gear"]) {
      const answered = await call("POST", path, { gear: "recon" });

      expect(answered.status, path).toBe(404);
      expect(answered.body.error).toBeTruthy();
    }
  });

  it("403s a member's session at any level and a paired device, and stores nothing", async () => {
    const { bot, gear } = fixture("edit");

    const fromMember = await gear(bot.id, { gear: "redteam" }, "POST", { auth: member() });
    const fromPhone = await gear(bot.id, { gear: "redteam" }, "POST", { headers: { "x-mengbot-companion": "1" } });

    expect(fromMember.status).toBe(403);
    expect(fromMember.body.error).toContain('"gear"');
    expect(fromPhone.status).toBe(403);
    expect(fromPhone.body.error).toMatch(/not "gear"/);
    expect(savedBots().find((row) => row.id === bot.id).gear).toBeUndefined();
  });

  it("lets the desktop owner (a loopback admin) set the gear", async () => {
    const { store, bot, gear } = fixture("none");

    const set = await gear(bot.id, { gear: "custom" });

    expect(set.status).toBe(200);
    expect(set.body).toEqual({ ok: true, gear: "custom" });
    expect(store.bot(bot.id)?.gear).toBe("custom");
  });
});

describe("store load: 装备模式", () => {
  it("reads a record without the field as no gear, and leaves the old file untouched", () => {
    const first = new Store(() => sonnet);
    const bot = first.createBot({ name: "Legacy" });
    // A load settles this file's other normalisations once; from here the text is what an old file looks like.
    new Store(() => sonnet);
    const settled = readFileSync(BOTS_FILE, "utf8");
    expect(JSON.parse(settled).find((row: any) => row.id === bot.id).gear).toBeUndefined();

    const reloaded = new Store(() => sonnet);

    expect(reloaded.bot(bot.id)?.gear).toBeUndefined();
    expect(parseGear(reloaded.bot(bot.id)?.gear)).toBe("");
    // Absent gear is no reason to rewrite: the file still has no field and no byte changed.
    expect(JSON.parse(readFileSync(BOTS_FILE, "utf8")).find((row: any) => row.id === bot.id).gear).toBeUndefined();
    expect(readFileSync(BOTS_FILE, "utf8")).toBe(settled);
  });

  it("keeps a stored id, and drops a value that is not one of the six", () => {
    const first = new Store(() => sonnet);
    const kept = first.createBot({ name: "Kept" });
    const dropped = first.createBot({ name: "Typo" });
    const rows = savedBots();
    rows.find((row) => row.id === kept.id).gear = "radio";
    rows.find((row) => row.id === dropped.id).gear = "recteam";
    writeFileSync(BOTS_FILE, JSON.stringify(rows, null, 2));

    const reloaded = new Store(() => sonnet);

    expect(reloaded.bot(kept.id)?.gear).toBe("radio");
    expect(reloaded.bot(dropped.id)?.gear).toBeUndefined();
    const after = savedBots();
    expect(after.find((row) => row.id === kept.id).gear).toBe("radio");
    expect(after.find((row) => row.id === dropped.id).gear).toBeUndefined();
  });
});
