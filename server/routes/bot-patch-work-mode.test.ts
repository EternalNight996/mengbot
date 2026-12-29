import type { IncomingMessage, ServerResponse } from "node:http";
import { beforeEach, describe, expect, it } from "vitest";

import type { WireBot } from "../../shared/wire.ts";
import { parseWorkMode } from "../../shared/work-mode.ts";
import { DATA_DIR, type AppConfig } from "../config.ts";
import type { ModelSelection } from "../contracts.ts";
import type { RequestAuth } from "../request-auth.ts";
import { Store, type BotRecord } from "../store.ts";
import { rmSync } from "node:fs";
import { createBotPatchRoutes, type BotPatchRouteDeps } from "./bot-patch.ts";
import { PASS, type RouteContext } from "./table.ts";

const sonnet: ModelSelection = { instanceId: "claude", model: "claude-sonnet-5" };
const DRIVERS: Record<string, string> = { claude: "claudeAgent", codex: "codex", pi: "piAgent" };

beforeEach(() => {
  rmSync(DATA_DIR, { recursive: true, force: true });
});

function fixture() {
  const store = new Store(() => sonnet);
  const bot = store.createBot({ name: "Scout", modelSelection: sonnet });
  const deps = {
    store,
    cfg: {} as AppConfig,
    registry: { get: (instanceId: string) => DRIVERS[instanceId] ? { instanceId, driverKind: DRIVERS[instanceId] } : undefined },
    requestedTaskBot: () => null,
    activeVpsThreads: new Set<string>(),
    wireBot: (record: BotRecord) => record as unknown as WireBot,
    broadcast: () => {},
    audienceChanged: () => {},
    assertTeamComputerChangeIdle: () => {},
    memoryUpkeep: { dropBot: () => {} },
    cacheKeepWarm: { refresh: () => {} },
    browserLive: { closeForBot: () => {} },
    browserRuntime: { heldBy: () => false },
    sessions: { isLive: () => true },
    routines: () => null,
    levelOf: () => "edit",
    mainThreadTasks: () => [],
  } as unknown as BotPatchRouteDeps;
  const handler = createBotPatchRoutes(deps);
  const patch = async (botId: string, body: Record<string, unknown>, as: { auth?: RequestAuth; headers?: Record<string, string> } = {}) => {
    const sent: Array<{ status: number; body: any }> = [];
    const out = await handler({
      req: { headers: as.headers ?? {} } as unknown as IncomingMessage,
      res: {} as ServerResponse,
      url: new URL(`http://localhost/api/bots/${botId}`),
      path: `/api/bots/${botId}`,
      method: "PATCH",
      auth: as.auth ?? ({ kind: "loopback", scopes: ["admin"] } as RequestAuth),
      json: ((_res: ServerResponse, status: number, response: unknown) => {
        sent.push({ status, body: response });
      }) as RouteContext["json"],
      readBody: (async () => body) as RouteContext["readBody"],
    });
    expect(out).not.toBe(PASS);
    expect(sent).toHaveLength(1);
    return sent[0]!;
  };
  return { store, bot, patch };
}

describe("PATCH /api/bots/:id workMode", () => {
  it("reads a legacy bot without a stored workMode as standard", () => {
    const { store, bot } = fixture();
    expect(store.bot(bot.id)?.workMode).toBeUndefined();
    expect(parseWorkMode(store.bot(bot.id)?.workMode)).toBe("standard");
  });

  it("rejects values outside standard, chat, minimal with 400 and stores nothing", async () => {
    const { store, bot, patch } = fixture();
    for (const value of ["full", "STANDARD", "chatty", 1, null, true]) {
      const refused = await patch(bot.id, { workMode: value });
      expect(refused.status, JSON.stringify(value)).toBe(400);
      expect(refused.body.error).toBe("workMode must be standard, chat, or minimal");
    }
    expect(store.bot(bot.id)?.workMode).toBeUndefined();
  });

  it("stores chat and minimal on an engine that can enforce them (Claude Code)", async () => {
    const { store, bot, patch } = fixture();
    const chat = await patch(bot.id, { workMode: "chat" });
    expect(chat.status).toBe(200);
    expect(chat.body.bot.workMode).toBe("chat");
    expect(store.bot(bot.id)?.workMode).toBe("chat");

    const minimal = await patch(bot.id, { workMode: "minimal" });
    expect(minimal.status).toBe(200);
    expect(store.bot(bot.id)?.workMode).toBe("minimal");

    const standard = await patch(bot.id, { workMode: "standard" });
    expect(standard.status).toBe(200);
    expect(store.bot(bot.id)?.workMode).toBe("standard");
  });

  it("refuses chat/minimal on an engine without native tool enforcement (Codex, DSH, unknown) with 409", async () => {
    for (const instanceId of ["codex", "dsh", "missing"]) {
      const { store, bot, patch } = fixture();
      store.patchBot(bot.id, { modelSelection: { instanceId, model: "m" } });
      for (const mode of ["chat", "minimal"]) {
        const refused = await patch(bot.id, { workMode: mode });
        expect(refused.status).toBe(409);
        expect(refused.body.code).toBe("work_mode_unsupported");
        expect(refused.body.error).toMatch(/不支持「(纯聊天|极简)」工作模式/);
        expect(refused.body.error).toContain("请改用标准模式或更换引擎");
        // The stored mode is untouched: a failed switch never looks successful.
        expect(store.bot(bot.id)?.workMode).toBeUndefined();
      }
      const standard = await patch(bot.id, { workMode: "standard" });
      expect(standard.status).toBe(200);
    }
  });

  it("accepts minimal on Pi but refuses chat there (no native web tools)", async () => {
    const { store, bot, patch } = fixture();
    store.patchBot(bot.id, { modelSelection: { instanceId: "pi", model: "m" } });
    const refused = await patch(bot.id, { workMode: "chat" });
    expect(refused.status).toBe(409);
    expect(refused.body.error).toContain("纯聊天");
    const ok = await patch(bot.id, { workMode: "minimal" });
    expect(ok.status).toBe(200);
    expect(store.bot(bot.id)?.workMode).toBe("minimal");
  });

  it("lets a paired device keep display-only access: workMode is admin-only", async () => {
    const { store, bot, patch } = fixture();
    const refused = await patch(bot.id, { workMode: "chat" }, { headers: { "x-mengbot-companion": "1" } });
    expect(refused.status).toBe(403);
    expect(store.bot(bot.id)?.workMode).toBeUndefined();
  });
});

describe("Store workMode persistence", () => {
  it("persists workMode through createBot and patchBot and validates unknown values", () => {
    const { store, bot } = fixture();
    const created = store.createBot({ name: "Reader", modelSelection: sonnet, workMode: "chat" });
    expect(created.workMode).toBe("chat");
    expect(store.patchBot(bot.id, { workMode: "minimal" })?.workMode).toBe("minimal");
    expect(() => store.patchBot(bot.id, { workMode: "bogus" as never })).toThrow(/workMode must be standard, chat, or minimal/);
    expect(store.bot(bot.id)?.workMode).toBe("minimal");
  });
});
