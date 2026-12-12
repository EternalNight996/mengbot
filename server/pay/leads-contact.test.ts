import { describe, expect, it } from "vitest";
import { LEAD_NOTE_KINDS, parseLeadInput, parseLeadPatch } from "./leads.ts";

describe("线索的联系方式与备注类别", () => {
  it("登录用户不填联系方式时，联系人就是他的账号", () => {
    const lead = parseLeadInput({ message: "想了解团队版" }, { userEmail: "yg@example.com", userId: "usr_1" });
    expect(lead.contact).toBe("yg@example.com");
    expect(lead.contactType).toBe("account");
  });

  it("自己填了联系方式就按填的记，账号另存一份", () => {
    const lead = parseLeadInput({ contact: "13800000000" }, { userEmail: "yg@example.com" });
    expect(lead.contact).toBe("13800000000");
    expect(lead.contactType).toBe("phone");
    expect(lead.userEmail).toBe("yg@example.com");
  });

  it("访客没有账号也没有联系方式时仍然拒绝", () => {
    expect(() => parseLeadInput({ message: "hi" }, {})).toThrow(/联系方式/);
  });

  it("备注能带类别，默认是备注，非法类别被拒", () => {
    expect(parseLeadInput({ contact: "a@b.com" }, {}).noteKind).toBe("note");
    expect(parseLeadPatch({ noteKind: "call", note: "明天回访" }).noteKind).toBe("call");
    expect(() => parseLeadPatch({ noteKind: "phone-call" })).toThrow(/备注类别/);
    expect(LEAD_NOTE_KINDS).toContain("meeting");
  });
});
