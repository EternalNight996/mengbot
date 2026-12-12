// 组织纪律运行时端到端：coordinate_bots 越级联系在真实服务端被拒绝，并给出正确对象。
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { launchOwnHomeFixture, type OwnHomeFixture } from "../scripts/testing/own-home-fixture.ts";
import { hostTimeout } from "./testing/host-timeout.ts";

const KEY = randomBytes(16).toString("hex");
let fx: OwnHomeFixture;

beforeAll(async () => {
  fx = await launchOwnHomeFixture({ env: { MB_TEST_INTERNAL_CAPABILITY_KEY: KEY } });
}, hostTimeout(120_000));
afterAll(async () => { await fx?.close(); });

type Bot = { id: string; threadId: string };

async function makeBot(name: string, section: string): Promise<Bot> {
  const bot = (await fx.local("POST", "/api/bots", { name, section })).body.bot as Bot;
  return bot;
}

/** A turn of `fromBot`'s hands work to `targetId`, as coordinate_bots does, and returns the route's answer. */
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
    body: JSON.stringify({ botIds: [targetId], message: "Check this month's numbers." }),
  });
  return { status: asked.status, error: ((await asked.json()) as { error?: string }).error };
}

it("rejects org overreach in coordinate_bots and names the right object", async () => {
  const engLead = await makeBot("Eng lead", "Engineering");
  const engMember = await makeBot("Eng member", "Engineering");
  const mktLead = await makeBot("Mkt lead", "Marketing");
  const mktMember = await makeBot("Mkt member", "Marketing");

  const engRoom = (await fx.local("POST", "/api/groups", {
    name: "Eng room", memberIds: [engLead.id, engMember.id], section: "Engineering", leadBotId: engLead.id,
  })).body.group as { id: string };
  const mktRoom = (await fx.local("POST", "/api/groups", {
    name: "Mkt room", memberIds: [mktLead.id, mktMember.id], section: "Marketing", leadBotId: mktLead.id,
  })).body.group as { id: string };

  try {
    // 组员越级找别组组员：被拒，提示先找本组组长。
    const memberOverreach = await coordinate(engMember, mktMember.id);
    expect(memberOverreach.status).toBe(403);
    expect(memberOverreach.error).toContain("组长");
    expect(memberOverreach.error).toContain("Eng lead");

    // 组长直接找别组组员：被拒，提示先找该组组长。
    const leadOverreach = await coordinate(engLead, mktMember.id);
    expect(leadOverreach.status).toBe(403);
    expect(leadOverreach.error).toContain("Mkt lead");
  } finally {
    await fx.local("DELETE", `/api/groups/${engRoom.id}`);
    await fx.local("DELETE", `/api/groups/${mktRoom.id}`);
    for (const bot of [engLead, engMember, mktLead, mktMember]) await fx.local("DELETE", `/api/bots/${bot.id}`);
  }
}, hostTimeout(120_000));
