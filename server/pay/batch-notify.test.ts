import { describe, expect, it } from "vitest";

import {
  BATCH_RECIPIENT_LIMIT,
  decodeRecipientCursor,
  encodeRecipientCursor,
  loadRecipientPage,
  normalizeNotice,
  normalizeRecipientPageSize,
  selectRecipientIds,
  sendBatchNotice,
  type InboxRecipient,
} from "./batch-notify.ts";
import {
  createPgInboxSink,
  listInboxRecipients,
  markInboxPopupsRead,
  readInboxPopups,
  sendInboxPopups,
  type InboxPopupSink,
} from "./notify.ts";

function person(id: string, createdAt: string, extra: Partial<InboxRecipient> = {}): InboxRecipient {
  return { id, email: id + "@example.com", name: id, disabled: false, createdAt, ...extra };
}

/** 内存版收件人来源：与 server.ts 的 SQL 同一套排序（created_at desc, id desc）与游标语义。 */
function memorySource(rows: InboxRecipient[]) {
  const calls: Array<{ search: string; cursor: string | null; limit: number }> = [];
  const source = async (query: { search: string; cursor: { createdAt: string; id: string } | null; limit: number }) => {
    calls.push({ search: query.search, cursor: query.cursor ? query.cursor.createdAt + "|" + query.cursor.id : null, limit: query.limit });
    const matched = rows
      .filter((row) => !query.search || row.email.includes(query.search) || row.name.includes(query.search))
      .filter((row) => {
        if (!query.cursor) return true;
        const at = Date.parse(row.createdAt);
        const edge = Date.parse(query.cursor.createdAt);
        return at < edge || (at === edge && row.id < query.cursor.id);
      });
    return matched.slice(0, query.limit);
  };
  return { source, calls };
}

describe("the recipient picker's cursor paging", () => {
  it("round-trips a cursor and treats a mangled one as the first page", () => {
    const cursor = encodeRecipientCursor({ id: "usr_2", createdAt: "2026-11-16T01:00:00.000Z" });
    expect(decodeRecipientCursor(cursor)).toEqual({ createdAt: "2026-11-16T01:00:00.000Z", id: "usr_2" });
    expect(decodeRecipientCursor("")).toBeNull();
    expect(decodeRecipientCursor("not-base64!!")).toBeNull();
    expect(decodeRecipientCursor(Buffer.from("no-separator", "utf8").toString("base64url"))).toBeNull();
    expect(decodeRecipientCursor(Buffer.from("not-a-date|usr_1", "utf8").toString("base64url"))).toBeNull();
  });

  it("clamps pageSize the way the other admin lists do", () => {
    expect(normalizeRecipientPageSize(undefined)).toBe(20);
    expect(normalizeRecipientPageSize("abc")).toBe(20);
    expect(normalizeRecipientPageSize(0)).toBe(20);
    expect(normalizeRecipientPageSize(-5)).toBe(20);
    expect(normalizeRecipientPageSize(7.9)).toBe(7);
    expect(normalizeRecipientPageSize(1000)).toBe(100);
  });

  it("asks for one extra row, reports hasMore, and never repeats a person across pages", async () => {
    const rows = [
      person("usr_4", "2026-11-16T04:00:00.000Z"),
      person("usr_3", "2026-11-16T03:00:00.000Z"),
      person("usr_2", "2026-11-16T02:00:00.000Z"),
      person("usr_1", "2026-11-16T01:00:00.000Z"),
    ];
    const { source, calls } = memorySource(rows);

    const first = await loadRecipientPage(source, { limit: 2 });
    expect(calls[0]).toEqual({ search: "", cursor: null, limit: 3 });
    expect(first.items.map((row) => row.id)).toEqual(["usr_4", "usr_3"]);
    expect(first.hasMore).toBe(true);
    expect(decodeRecipientCursor(first.nextCursor)).toEqual({ createdAt: "2026-11-16T03:00:00.000Z", id: "usr_3" });

    const second = await loadRecipientPage(source, { limit: 2, cursor: decodeRecipientCursor(first.nextCursor) });
    expect(second.items.map((row) => row.id)).toEqual(["usr_2", "usr_1"]);
    expect(second.hasMore).toBe(false);
    expect(second.nextCursor).toBeNull();

    const ids = [...first.items, ...second.items].map((row) => row.id);
    expect(new Set(ids).size).toBe(4);
  });

  it("drops duplicate rows inside one page and passes the search straight through", async () => {
    const rows = [person("usr_9", "2026-11-16T09:00:00.000Z"), person("usr_9", "2026-11-16T09:00:00.000Z"), person("usr_8", "2026-11-16T08:00:00.000Z")];
    const { source, calls } = memorySource(rows);
    const page = await loadRecipientPage(source, { limit: 5, search: "  usr_9  " });
    expect(calls[0]!.search).toBe("usr_9");
    expect(page.items.map((row) => row.id)).toEqual(["usr_9"]);
    expect(page.hasMore).toBe(false);
  });
});

describe("picking many people at once", () => {
  it("dedupes by identity (emails case-insensitively) and keeps the first spelling", () => {
    const picked = selectRecipientIds(["usr_1", " usr_1 ", "Someone@Example.com", "someone@example.com", "", null]);
    expect(picked).toEqual({ ids: ["usr_1", "Someone@Example.com"], truncated: 0, invalid: [] });
  });

  it("accepts a comma or newline separated string from a form field", () => {
    expect(selectRecipientIds("usr_1,usr_2\nusr_3；bad id!").ids).toEqual(["usr_1", "usr_2", "usr_3"]);
  });

  it("reports the values it refused instead of silently posting them", () => {
    const picked = selectRecipientIds(["usr_1", "drop table users;", "a".repeat(200)]);
    expect(picked.ids).toEqual(["usr_1"]);
    expect(picked.invalid).toHaveLength(2);
  });

  it("caps one batch at 500 and says how many were cut", () => {
    const ids = Array.from({ length: 600 }, (_unused, index) => "usr_" + index);
    const picked = selectRecipientIds(ids);
    expect(picked.ids).toHaveLength(BATCH_RECIPIENT_LIMIT);
    expect(picked.truncated).toBe(100);
  });
});

describe("the popup body", () => {
  it("refuses an empty title, content or sender", () => {
    expect(normalizeNotice({ body: "x", sender: "ops@example.com" })).toEqual({ ok: false, error: "请填写弹窗标题" });
    expect(normalizeNotice({ title: "t", sender: "ops@example.com" })).toEqual({ ok: false, error: "请填写弹窗内容" });
    expect(normalizeNotice({ title: "t", body: "x" })).toEqual({ ok: false, error: "缺少发送人" });
  });

  it("trims, caps length and drops control characters but keeps line breaks", () => {
    const ok = normalizeNotice({ title: "  " + "标".repeat(100) + "  ", body: "第一行\n第二行\u0007", sender: " ops@example.com " });
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(ok.value.title).toHaveLength(80);
    expect(ok.value.body).toBe("第一行\n第二行");
    expect(ok.value.sender).toBe("ops@example.com");
  });
});

describe("sending to everyone in one batch", () => {
  it("returns a per-recipient result when only some of them fail", async () => {
    const lines: string[] = [];
    const result = await sendBatchNotice({
      recipientIds: ["usr_1", "usr_2", "usr_3"],
      notice: { title: "续费提醒", body: "你的订阅 3 天后到期", sender: "ops@example.com" },
      deliver: async (id) => {
        if (id === "usr_2") throw new Error("db down");
      },
      retries: 0,
      log: (line) => lines.push(line),
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.report).toMatchObject({ total: 3, planned: 3, sent: 2, failed: 1, truncated: 0, invalid: [] });
    expect(result.report.results).toEqual([
      { id: "usr_1", ok: true, attempts: 1 },
      { id: "usr_2", ok: false, attempts: 1, error: "db down" },
      { id: "usr_3", ok: true, attempts: 1 },
    ]);
    expect(result.report.failures).toEqual([{ id: "usr_2", error: "db down" }]);
    expect(lines).toEqual(["站内弹窗 notify failed: usr_2 db down"]);
  });

  it("retries a failed recipient once, then records the attempts", async () => {
    const attempts = new Map<string, number>();
    const slept: number[] = [];
    const result = await sendBatchNotice({
      recipientIds: ["usr_1", "usr_2"],
      notice: { title: "t", body: "b", sender: "ops@example.com" },
      deliver: async (id) => {
        const seen = (attempts.get(id) ?? 0) + 1;
        attempts.set(id, seen);
        if (id === "usr_1" && seen === 1) throw new Error("locked");
      },
      sleep: async (ms) => {
        slept.push(ms);
      },
      log: () => {},
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(slept).toEqual([300]);
    expect(result.report.results).toEqual([
      { id: "usr_1", ok: true, attempts: 2 },
      { id: "usr_2", ok: true, attempts: 1 },
    ]);
    expect(result.report.sent).toBe(2);
  });

  it("gives up after the configured retries and keeps the last error", async () => {
    const result = await sendBatchNotice({
      recipientIds: ["usr_1"],
      notice: { title: "t", body: "b", sender: "ops@example.com" },
      deliver: async () => {
        throw new Error("still down");
      },
      retries: 1,
      sleep: async () => {},
      log: () => {},
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.report.failures).toEqual([{ id: "usr_1", error: "still down" }]);
    expect(result.report.results[0]!.attempts).toBe(2);
  });

  it("sends to at most 500 people and reports the cut", async () => {
    const delivered: string[] = [];
    const result = await sendBatchNotice({
      recipientIds: Array.from({ length: 600 }, (_unused, index) => "usr_" + index),
      notice: { title: "t", body: "b", sender: "ops@example.com" },
      deliver: async (id) => {
        delivered.push(id);
      },
      log: () => {},
    });
    expect(delivered).toHaveLength(500);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.report).toMatchObject({ total: 600, planned: 500, sent: 500, truncated: 100 });
  });

  it("refuses to send when nobody was picked or the copy is empty", async () => {
    let calls = 0;
    const deliver = async () => {
      calls += 1;
    };
    const nobody = await sendBatchNotice({ recipientIds: ["", "  "], notice: { title: "t", body: "b", sender: "s" }, deliver });
    expect(nobody).toEqual({ ok: false, error: "请选择要通知的用户", invalid: [] });
    const empty = await sendBatchNotice({ recipientIds: ["usr_1"], notice: { title: "", body: "b", sender: "s" }, deliver });
    expect(empty).toEqual({ ok: false, error: "请填写弹窗标题" });
    expect(calls).toBe(0);
  });

  it("uses one timestamp for the whole batch", async () => {
    const at = new Date("2026-11-16T02:00:00.000Z");
    const pushes: Date[] = [];
    const sink: InboxPopupSink = {
      async push(input) {
        pushes.push(input.at);
        expect(input.notice.sender).toBe("ops@example.com");
      },
    };
    const result = await sendInboxPopups(sink, { recipientIds: ["usr_1", "usr_2"], title: "t", body: "b", sender: "ops@example.com" }, { now: () => at });
    expect(result.ok).toBe(true);
    expect(pushes).toEqual([at, at]);
  });
});

describe("the inbox storage contract server.ts has to wire", () => {
  it("writes one row per recipient through the pg sink", async () => {
    const calls: Array<{ sql: string; values: unknown[] | undefined }> = [];
    const pool = {
      async query(sql: string, values?: unknown[]) {
        calls.push({ sql, values });
        return { rows: [] };
      },
    };
    await createPgInboxSink(pool).push({
      recipientId: "usr_7",
      notice: { title: "续费提醒", body: "3 天后到期", sender: "ops@example.com" },
      at: new Date("2026-11-16T02:00:00.000Z"),
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.sql).toContain("insert into user_inbox");
    expect(calls[0]!.values).toEqual(["usr_7", "续费提醒", "3 天后到期", "ops@example.com", "2026-11-16T02:00:00.000Z"]);
  });

  it("queries the users table with the decoded cursor and a limit of one extra", async () => {
    const calls: Array<{ sql: string; values: unknown[] | undefined }> = [];
    const pool = {
      async query(sql: string, values?: unknown[]) {
        calls.push({ sql, values });
        return {
          rows: [
            { id: "usr_2", email: "b@example.com", name: "B", disabled: false, created_at: new Date("2026-11-16T02:00:00.000Z") },
            { id: "usr_1", email: "a@example.com", name: "A", disabled: true, created_at: "2026-11-16T01:00:00.000Z" },
          ],
        };
      },
    };
    const page = await listInboxRecipients(pool, { search: "a@", pageSize: 1 });
    expect(calls[0]!.values).toEqual(["a@", null, null, 2]);
    expect(page.items).toEqual([{ id: "usr_2", email: "b@example.com", name: "B", disabled: false, createdAt: "2026-11-16T02:00:00.000Z" }]);
    expect(page.hasMore).toBe(true);
    expect(decodeRecipientCursor(page.nextCursor)).toEqual({ createdAt: "2026-11-16T02:00:00.000Z", id: "usr_2" });

    const cursor = encodeRecipientCursor({ id: "usr_2", createdAt: "2026-11-16T02:00:00.000Z" });
    await listInboxRecipients(pool, { cursor });
    expect(calls[1]!.values).toEqual(["", "2026-11-16T02:00:00.000Z", "usr_2", 21]);
  });

  it("reads only the signed-in user's unread popups, capped at 50", async () => {
    const calls: Array<{ sql: string; values: unknown[] | undefined }> = [];
    const pool = {
      async query(sql: string, values?: unknown[]) {
        calls.push({ sql, values });
        return { rows: [{ id: "12", title: "t", body: "b", sender: "ops@example.com", created_at: new Date("2026-11-16T02:00:00.000Z"), read_at: null }] };
      },
    };
    const rows = await readInboxPopups(pool, "usr_7", { limit: 999 });
    expect(calls[0]!.values).toEqual(["usr_7", true, 50]);
    expect(rows).toEqual([{ id: "12", title: "t", body: "b", sender: "ops@example.com", createdAt: "2026-11-16T02:00:00.000Z", read: false }]);

    await readInboxPopups(pool, "usr_7", { unreadOnly: false });
    expect(calls[1]!.values).toEqual(["usr_7", false, 20]);
  });

  it("never touches another account's rows when marking read", async () => {
    const calls: Array<{ sql: string; values: unknown[] | undefined }> = [];
    const pool = {
      async query(sql: string, values?: unknown[]) {
        calls.push({ sql, values });
        return { rows: [{ id: "12" }] };
      },
    };
    expect(await markInboxPopupsRead(pool, "usr_7", ["12", "13"]))
      .toBe(1);
    expect(calls[0]!.sql).toContain("where user_id = $1");
    expect(calls[0]!.values).toEqual(["usr_7", ["12", "13"]]);

    calls.length = 0;
    expect(await markInboxPopupsRead(pool, "usr_7", ["1 or 1=1", "x"])).toBe(0);
    expect(calls).toHaveLength(0);
  });
});
