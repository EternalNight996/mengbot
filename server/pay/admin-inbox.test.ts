import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import { createFileInboxStore, INBOX_MAX_ITEMS, normalizeInboxDraft, inboxId } from "./admin-inbox.ts";

const store = () => createFileInboxStore(join(mkdtempSync(join(tmpdir(), "mengbot-inbox-")), "inbox.json"));

describe("管理台收件箱", () => {
  it("落一条、按时间倒序列出、未读数正确", async () => {
    const s = store();
    await s.add({ kind: "order", title: "新订单待确认", target: { page: "orders", focus: "MB1" }, at: "2026-11-16T10:00:00.000Z" });
    await s.add({ kind: "review", title: "商城投稿待审", target: { page: "market", tab: "promptmall" }, at: "2026-11-16T11:00:00.000Z" });
    const { items, unread } = await s.list();
    expect(unread).toBe(2);
    expect(items.map((item) => item.title)).toEqual(["商城投稿待审", "新订单待确认"]);
    expect(items[0]!.target).toEqual({ page: "market", tab: "promptmall" });
  });

  it("标已读只改指定的那几条，全部已读清零", async () => {
    const s = store();
    const a = await s.add({ kind: "lead", title: "新线索", target: { page: "site" } });
    await s.add({ kind: "system", title: "系统消息", target: { page: "orders" } });
    expect(await s.markRead([a.id])).toBe(1);
    expect((await s.list()).unread).toBe(1);
    expect(await s.markAllRead()).toBe(1);
    expect((await s.list()).unread).toBe(0);
  });

  it("没有标题的推送被拒；不认识的类别与字段被收敛", async () => {
    expect(() => normalizeInboxDraft({ kind: "order" })).toThrow(/标题/);
    const draft = normalizeInboxDraft({ kind: "weird", title: " t ", body: "b", target: { page: "", focus: "x".repeat(200) } });
    expect(draft.kind).toBe("system");
    expect(draft.title).toBe("t");
    expect(draft.target.page).toBe("orders");
    expect(draft.target.focus!.length).toBe(80);
  });

  it("最多留 500 条，更早的丢掉", async () => {
    const s = store();
    for (let i = 0; i < INBOX_MAX_ITEMS + 5; i += 1) {
      await s.add({ kind: "system", title: "n" + i, target: { page: "orders" } });
    }
    const { items } = await s.list({ limit: 200 });
    expect(items.length).toBe(200);
    expect(items[0]!.title).toBe("n" + (INBOX_MAX_ITEMS + 4));
    expect(inboxId()).toMatch(/^in_[0-9a-f]{16}$/);
  });
});
