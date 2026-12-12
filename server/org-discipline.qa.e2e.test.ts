// QA 验收：组织纪律完整链路，全程走真实服务端 HTTP，不直接调纯函数做判定。
// 1) POST /api/groups 带 leadBotId + cwd 建项目组；
// 2) 回读 /api/bots 的持久化状态，用服务端返回的 bots/groups 判定 lead / member 层级；
// 3) 组员用 coordinate_bots 联系他组成员，真实路由必须 403 并指出正确对象。
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { launchOwnHomeFixture, type OwnHomeFixture } from "../scripts/testing/own-home-fixture.ts";
import { orgLevel } from "./org-reach.ts";
import type { BotRecord, GroupRecord } from "./store.ts";
import { hostTimeout } from "./testing/host-timeout.ts";

const KEY = randomBytes(16).toString("hex");
let fx: OwnHomeFixture;
let folder: string;

beforeAll(async () => {
  fx = await launchOwnHomeFixture({ env: { MB_TEST_INTERNAL_CAPABILITY_KEY: KEY } });
  folder = mkdtempSync(join(tmpdir(), "mengbot-qa-org-"));
}, hostTimeout(120_000));

afterAll(async () => {
  await fx?.close();
  if (folder) rmSync(folder, { recursive: true, force: true });
});

type Bot = { id: string; threadId: string; name: string };

async function makeBot(name: string, section: string): Promise<Bot> {
  const created = await fx.local("POST", "/api/bots", { name, section });
  expect(created.status, `create bot ${name}: ${JSON.stringify(created.body)}`).toBe(201);
  return created.body.bot as Bot;
}

/** 以 fromBot 身份走真实 coordinate_bots 路由联系 targetId。 */
async function coordinate(fromBot: Bot, targetId: string): Promise<{ status: number; error?: string }> {
  const minted = await fetch(`${fx.desktopBase}/api/testing/internal-capability`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-mengbot-test-capability": KEY },
    body: JSON.stringify({ botId: fromBot.id, threadId: fromBot.threadId }),
  });
  const { token } = (await minted.json()) as { token: string };
  const asked = await fetch(`${fx.desktopBase}/api/internal/coordinate-bots`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ botIds: [targetId], message: "跨组直接联系测试" }),
  });
  return { status: asked.status, error: ((await asked.json()) as { error?: string }).error };
}

it("builds a project room with lead + cwd, reads lead/member back, and 403s a member's cross-room contact", async () => {
  const engLead = await makeBot("QA Eng lead", "Engineering");
  const engMember = await makeBot("QA Eng member", "Engineering");
  const mktLead = await makeBot("QA Mkt lead", "Marketing");
  const mktMember = await makeBot("QA Mkt member", "Marketing");

  const created = await fx.local("POST", "/api/groups", {
    name: "Project QA",
    memberIds: [engLead.id, engMember.id],
    section: "Engineering",
    cwd: folder,
    leadBotId: engLead.id,
  });
  expect(created.status, `create group: ${JSON.stringify(created.body)}`).toBe(201);
  expect(created.body.group).toMatchObject({ name: "Project QA", section: "Engineering", cwd: folder, leadBotId: engLead.id });
  const room = created.body.group as { id: string; threadId: string };

  const other = await fx.local("POST", "/api/groups", {
    name: "Project QA Other",
    memberIds: [mktLead.id, mktMember.id],
    section: "Marketing",
    leadBotId: mktLead.id,
  });
  expect(other.status).toBe(201);

  try {
    // 回读服务端持久化状态，而不是复用建组时的入参。
    const state = await fx.local("GET", "/api/bots");
    expect(state.status).toBe(200);
    const bots = state.body.bots as Array<BotRecord & Bot>;
    const groups = state.body.groups as GroupRecord[];
    const bot = (id: string) => {
      const found = bots.find((candidate) => candidate.id === id);
      expect(found, `bot ${id} persisted`).toBeTruthy();
      return found!;
    };
    const saved = groups.find((group) => group.id === room.id);
    expect(saved, "room persisted").toBeTruthy();
    expect(saved!.leadBotId).toBe(engLead.id);
    expect(saved!.cwd).toBe(folder);

    const levels = {
      lead: orgLevel(bot(engLead.id), groups),
      member: orgLevel(bot(engMember.id), groups),
      otherMember: orgLevel(bot(mktMember.id), groups),
    };
    expect(levels.lead).toBe("lead");
    expect(levels.member).toBe("member");
    expect(levels.otherMember).toBe("member");
    console.log(`[QA] POST /api/groups -> 201 room=${room.id} leadBotId=${saved!.leadBotId} cwd=${saved!.cwd}`);
    console.log(`[QA] GET /api/bots -> orgLevel ${JSON.stringify(levels)}`);

    // 越级：组员直接找他组成员，必须 403，且提示先找本组组长。
    const overreach = await coordinate(engMember, mktMember.id);
    console.log(`[QA] coordinate_bots ${engMember.name} -> ${mktMember.name}: HTTP ${overreach.status} | ${overreach.error}`);
    expect(overreach.status, JSON.stringify(overreach)).toBe(403);
    expect(overreach.error).toContain("组长");
    expect(overreach.error).toContain("QA Eng lead");
    expect(overreach.error).toContain("QA Mkt member");
  } finally {
    for (const group of [room, other.body.group as { id: string }]) {
      await fx.local("DELETE", `/api/groups/${group.id}`);
    }
    for (const captured of [engLead, engMember, mktLead, mktMember]) {
      await fx.local("DELETE", `/api/bots/${captured.id}`);
    }
  }
}, hostTimeout(120_000));

it("switches and clears a room's lead as room settings does, and orgLevel follows", async () => {
  const oldLead = await makeBot("QA Old lead", "Engineering");
  const newLead = await makeBot("QA New lead", "Engineering");
  const outsider = await makeBot("QA Outsider", "Engineering");

  const created = await fx.local("POST", "/api/groups", {
    name: "Project QA Lead Switch",
    memberIds: [oldLead.id, newLead.id],
    section: "Engineering",
    cwd: folder,
    leadBotId: oldLead.id,
  });
  expect(created.status, `create group: ${JSON.stringify(created.body)}`).toBe(201);
  const room = created.body.group as { id: string };

  // 每次判定都重新 GET 服务端持久化状态，等价于房间设置关闭后客户端重新拉取。
  const levelOf = async (botId: string) => {
    const state = await fx.local("GET", "/api/bots");
    expect(state.status).toBe(200);
    const bots = state.body.bots as Array<BotRecord & Bot>;
    const groups = state.body.groups as GroupRecord[];
    const found = bots.find((candidate) => candidate.id === botId);
    expect(found, `bot ${botId} persisted`).toBeTruthy();
    return orgLevel(found!, groups);
  };

  try {
    expect(await levelOf(oldLead.id)).toBe("lead");
    expect(await levelOf(newLead.id)).toBe("member");

    // 房间设置「改组长」：选择器只在成员内可选，PATCH 后 lead/member 互换。
    const switched = await fx.local("PATCH", `/api/groups/${room.id}`, { leadBotId: newLead.id });
    expect(switched.status, `switch lead: ${JSON.stringify(switched.body)}`).toBe(200);
    expect(switched.body.group.leadBotId).toBe(newLead.id);
    const afterSwitch = { oldLead: await levelOf(oldLead.id), newLead: await levelOf(newLead.id) };
    console.log(`[QA] room settings PATCH leadBotId=${newLead.name} -> 200; orgLevel ${JSON.stringify(afterSwitch)}`);
    expect(afterSwitch).toEqual({ oldLead: "member", newLead: "lead" });

    // 服务端兜底：非成员当组长仍被 400 拒绝，选择器之外也绕不过。
    const outsiderTry = await fx.local("PATCH", `/api/groups/${room.id}`, { leadBotId: outsider.id });
    expect(outsiderTry.status).toBe(400);

    // 房间设置「清空组长」：房间保留，两人都回到 flat。
    const cleared = await fx.local("PATCH", `/api/groups/${room.id}`, { leadBotId: null });
    expect(cleared.status, `clear lead: ${JSON.stringify(cleared.body)}`).toBe(200);
    expect(cleared.body.group.leadBotId).toBeUndefined();
    const afterClear = { oldLead: await levelOf(oldLead.id), newLead: await levelOf(newLead.id) };
    console.log(`[QA] room settings PATCH leadBotId=null -> 200; orgLevel ${JSON.stringify(afterClear)}`);
    expect(afterClear).toEqual({ oldLead: "flat", newLead: "flat" });
  } finally {
    await fx.local("DELETE", `/api/groups/${room.id}`);
    for (const captured of [oldLead, newLead, outsider]) {
      await fx.local("DELETE", `/api/bots/${captured.id}`);
    }
  }
}, hostTimeout(120_000));
