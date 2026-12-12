// 组织纪律的一次完整链路：建项目组（部门/文件夹/组长）→ 组长在组内派活 → 组员组内回报 →
// 组长升级部门长 → 部门长升级总协调（CEO）。全部走真实服务端和真实 coordinate_bots 路由，模型用仓库自带的
// scripted fake CLI，本机不连任何外部服务。
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { launchVerificationServer, runControlMb } from "../scripts/control-mengbot.ts";
import { request } from "../scripts/mcp-server.ts";
import { readHandoffs } from "./testing/handoff-rows.ts";

type Bot = { id: string; name: string; threadId: string; defaultBot?: unknown };

it("runs a project room and escalates member → lead → department head → CEO", async () => {
  const session = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, { scripted: true });
  const env = { MENGBOT_URL: session.info.url };
  const cli = (...args: string[]) => runControlMb(args, { env }) as Promise<any>;
  const api = (path: string, body?: unknown, method = body === undefined ? "GET" : "POST") =>
    request(path, body === undefined ? { method } : { method, body: JSON.stringify(body) }, session.info.url) as Promise<any>;
  const folder = mkdtempSync(join(tmpdir(), "mengbot-org-flow-"));
  const planPath = join(session.info.dataDir, "room-plan.json");
  try {
    const lead = (await cli("new-bot", "--name", "Lin Lead", "--section", "Engineering")).bot as Bot;
    const member = (await cli("new-bot", "--name", "Mia Member", "--section", "Engineering")).bot as Bot;
    const head = (await cli("new-bot", "--name", "Dana Head", "--section", "Engineering")).bot as Bot;
    await api(`/api/bots/${head.id}`, { chiefOfStaff: true, acknowledgePeerScope: true }, "PATCH");
    const all = (await api("/api/bots")).bots as Bot[];
    const ceo = all.find((bot) => bot.defaultBot);
    expect(ceo, "the workspace's own MengBot is the coordinator").toBeTruthy();

    const created = await api("/api/groups", {
      name: "Project Atlas",
      memberIds: [lead.id, member.id],
      section: "Engineering",
      cwd: folder,
      leadBotId: lead.id,
      setup: { bulletin: "", defaultResponder: { kind: "mentions" } },
    });
    expect(created.group).toMatchObject({ name: "Project Atlas", section: "Engineering", cwd: folder, leadBotId: lead.id });
    const room = created.group as { id: string; threadId: string };

    // Turn 0: the lead hands a piece of the project to its own member, inside the room.
    // Turn 1: after the member reports back, the lead escalates to the department head.
    // Turn 2: the lead receives the head's answer.
    writeFileSync(planPath, JSON.stringify({
      [lead.id]: { turns: [
        { steps: [{ tool: "coordinate_bots", arguments: { group_id: room.id, bot_ids: [member.id], message: "组内子任务：统计本周数据" } }], reply: "已派给组员" },
        { steps: [{ tool: "coordinate_bots", arguments: { bot_ids: [head.id], message: "升级部门长：组内已完成，请部门确认" } }], reply: "已升级部门长" },
        { reply: "收到部门长结论" },
      ] },
      [member.id]: { turns: [{ reply: "组内回报：本周数据已完成" }] },
      [head.id]: { turns: [
        { steps: [{ tool: "coordinate_bots", arguments: { bot_ids: [ceo!.id], message: "升级总协调：项目组结论请知悉" } }], reply: "部门已确认" },
        { reply: "已报 CEO" },
      ] },
      [ceo!.id]: { turns: [{ reply: "CEO 已收到" }] },
    }));

    await cli("send-channel", "--channel", room.id, "--text", "@Lin Lead 启动 Project Atlas");
    const settled = await cli("wait", "--channel", room.id, "--timeout", "90");
    expect(settled.status).toBe("settled");

    // 1) The room's folder is pinned to the project folder when its first turn runs.
    const after = (await api("/api/bots")).groups.find((group: { id: string }) => group.id === room.id);
    expect(after.pinnedCwd).toBe(folder);

    // 2) The room conversation carries the member's in-room report.
    const messages = (await api(`/api/threads/${room.threadId}/messages?limit=100`)).messages as Array<{ text?: string }>;
    expect(messages.some((message) => message.text?.includes("组内回报：本周数据已完成"))).toBe(true);
    expect(messages.some((message) => message.text?.includes("已派给组员"))).toBe(true);

    // 3) Real handoff rows: member in the room, then lead → head, then head → CEO.
    const handoffs = readHandoffs(session.info.dataDir).filter((node) => node.parentId);
    const toMember = handoffs.find((node) => node.botId === member.id);
    const toHead = handoffs.find((node) => node.botId === head.id);
    const toCeo = handoffs.find((node) => node.botId === ceo!.id);
    expect(toMember, "lead → member").toMatchObject({ status: "completed", groupId: room.id });
    expect(toHead, "lead → department head").toMatchObject({ status: "completed" });
    expect(toCeo, "department head → CEO").toMatchObject({ status: "completed" });
    expect(toCeo!.parentId).toBe(toHead!.id);
    expect(toHead!.parentId).toBe(toMember!.parentId);

    // 4) Each escalation carried the previous result, so the chain is not four unrelated messages.
    const evidence = readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
    const turnsOf = (botId: string) => evidence.filter((entry: { botId: string }) => entry.botId === botId);
    expect(turnsOf(member.id)).toHaveLength(1);
    expect(turnsOf(head.id)).toHaveLength(2);
    expect(turnsOf(ceo!.id)).toHaveLength(1);
    expect(JSON.stringify(turnsOf(lead.id)[1].prompt)).toContain("组内回报：本周数据已完成");
    expect(JSON.stringify(turnsOf(head.id)[0].prompt)).toContain("升级部门长");
    expect(JSON.stringify(turnsOf(ceo!.id)[0].prompt)).toContain("升级总协调");
  } finally {
    await session.close();
    rmSync(folder, { recursive: true, force: true });
  }
}, 180_000);
