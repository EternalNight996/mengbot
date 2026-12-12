import { describe, expect, it } from "vitest";

import { orgLevel, orgReachRefusal } from "./org-reach.ts";
import type { BotRecord, GroupRecord } from "./store.ts";

const bot = (id: string, over: Record<string, unknown> = {}): BotRecord =>
  ({ id, name: id, title: "", description: "", ...over }) as unknown as BotRecord;

const room = (id: string, memberIds: string[], leadBotId?: string, section?: string): GroupRecord =>
  ({ id, name: id, memberIds, ...(leadBotId ? { leadBotId } : {}), ...(section ? { section } : {}) }) as unknown as GroupRecord;

describe("orgLevel", () => {
  it("orders coordinator > department head > lead > member, and leaves loose bots flat", () => {
    const coord = bot("coord", { defaultBot: {}, chiefOfStaff: true });
    const head = bot("head", { chiefOfStaff: true });
    const lead = bot("lead");
    const member = bot("member");
    const groups = [
      room("r1", ["lead", "member"], "lead", "Engineering"),
    ];
    expect(orgLevel(coord, groups)).toBe("coordinator");
    expect(orgLevel(head, groups)).toBe("department-head");
    expect(orgLevel(lead, groups)).toBe("lead");
    expect(orgLevel(member, groups)).toBe("member");
    expect(orgLevel(bot("solo"), groups)).toBe("flat");
  });
});

describe("orgReachRefusal", () => {
  const coord = bot("coord", { defaultBot: {}, chiefOfStaff: true });
  const engHead = bot("eng-head", { chiefOfStaff: true, section: "Engineering" });
  const mktHead = bot("mkt-head", { chiefOfStaff: true, section: "Marketing" });
  const engLead = bot("eng-lead", { section: "Engineering" });
  const engLead2 = bot("eng-lead-2", { section: "Engineering" });
  const mktLead = bot("mkt-lead", { section: "Marketing" });
  const engMember = bot("eng-member", { section: "Engineering" });
  const engMember2 = bot("eng-member-2", { section: "Engineering" });
  const mktMember = bot("mkt-member", { section: "Marketing" });
  const groups: GroupRecord[] = [
    room("eng-room", ["eng-lead", "eng-member"], "eng-lead", "Engineering"),
    room("eng-room-2", ["eng-lead-2", "eng-member-2"], "eng-lead-2", "Engineering"),
    room("mkt-room", ["mkt-lead", "mkt-member"], "mkt-lead", "Marketing"),
  ];
  const bots = [coord, engHead, mktHead, engLead, engLead2, mktLead, engMember, engMember2, mktMember];

  const refuse = (from: BotRecord, to: BotRecord) => orgReachRefusal(from, to, bots, groups);

  it("rejects a member reaching another group's member, naming its own lead", () => {
    const refusal = refuse(engMember, mktMember);
    expect(refusal).toContain("组长");
    expect(refusal).toContain("eng-lead");
    expect(refusal).toContain("mkt-member");
  });

  it("lets a member reach its own lead and its own members", () => {
    expect(refuse(engMember, engLead)).toBeNull();
    expect(refuse(engLead, engMember)).toBeNull();
  });

  it("rejects a lead reaching another group's member, naming that group's lead", () => {
    const refusal = refuse(engLead, mktMember);
    expect(refusal).toContain("组长");
    expect(refusal).toContain("mkt-lead");
  });

  it("lets a lead reach its own department head and the coordinator", () => {
    expect(refuse(engLead, engHead)).toBeNull();
    expect(refuse(engLead, coord)).toBeNull();
  });

  it("rejects a lead reaching another department's lead, naming its own department head", () => {
    const refusal = refuse(engLead, mktLead);
    expect(refusal).toContain("部门长");
    expect(refusal).toContain("eng-head");
    expect(refusal).toContain("mkt-lead");
  });

  it("lets a lead reach another lead in the same department", () => {
    expect(refuse(engLead, engLead2)).toBeNull();
  });

  it("rejects a lead reaching another department's head directly", () => {
    // engLead → mktHead: a lead may only reach its own department head.
    expect(refuse(engLead, mktHead)).toContain("组长");
  });

  it("lets a department head reach other department heads across departments", () => {
    expect(refuse(engHead, mktHead)).toBeNull();
    expect(refuse(engHead, coord)).toBeNull();
  });

  it("rejects a department head reaching another department's member directly", () => {
    const refusal = refuse(engHead, mktMember);
    expect(refusal).toContain("部门长");
    expect(refusal).toContain("Marketing");
  });

  it("lets a department head reach its own department's members", () => {
    expect(refuse(engHead, engMember)).toBeNull();
    expect(refuse(engHead, engLead)).toBeNull();
  });

  it("lets the coordinator reach anyone", () => {
    for (const target of [engHead, mktHead, engLead, mktLead, engMember, mktMember]) {
      expect(refuse(coord, target)).toBeNull();
    }
  });

  it("leaves a flat (unorganized) bot's reach unchanged", () => {
    const solo = bot("solo");
    const soloBots = [...bots, solo];
    expect(orgReachRefusal(solo, mktMember, soloBots, groups)).toBeNull();
    expect(orgReachRefusal(solo, coord, soloBots, groups)).toBeNull();
  });

  it("never refuses self", () => {
    expect(refuse(engMember, engMember)).toBeNull();
  });
});
