import { describe, expect, it } from "vitest";

import {
  createWebhookEndpoint,
  loadEnabledEndpoints,
  normalizeEvents,
  validateWebhookUrl,
  WEBHOOK_EVENTS,
} from "./webhook-endpoints.ts";

const KEY = "test-master-key";

describe("webhook endpoints", () => {
  it("accepts https and loopback, rejects plain http on public hosts", () => {
    expect(validateWebhookUrl("https://mem.example.com/hook")).toBeNull();
    expect(validateWebhookUrl("http://127.0.0.1:8022/memory-eternal/api/cloud/webhook/mengbot")).toBeNull();
    expect(validateWebhookUrl("http://mem.example.com/hook")).toBe("必须是 https（回环地址可用 http 调试）");
    expect(validateWebhookUrl("")).toBe("不能为空");
  });

  it("keeps only known events, defaults to all of them", () => {
    expect(normalizeEvents(undefined)).toEqual([...WEBHOOK_EVENTS]);
    expect(normalizeEvents(["entitlement.updated", "unknown.event"])).toEqual(["entitlement.updated"]);
  });

  it("creates an endpoint with a sealed secret and returns it once", async () => {
    const calls: Array<{ sql: string; values?: unknown[] }> = [];
    const pool = {
      async query(sql: string, values?: unknown[]) {
        calls.push({ sql, values });
        if (sql.includes("insert into webhook_endpoints")) {
          return {
            rows: [
              {
                id: values![0],
                name: values![1],
                url: values![2],
                events: values![4],
                enabled: true,
                created_at: "2026-11-13T00:00:00Z",
                last_delivered_at: null,
                last_error: null,
              },
            ],
          };
        }
        return { rows: [] };
      },
    };
    const result = await createWebhookEndpoint(pool, KEY, {
      name: "memory-eternal-cloud",
      url: "https://mem.example.com/memory-eternal/api/cloud/webhook/mengbot",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.secret.startsWith("mwhsec_")).toBe(true);
    const insert = calls.find((call) => call.sql.includes("insert into webhook_endpoints"));
    expect(String(insert!.values![3])).not.toContain(result.secret);
    // 解出来的 secret 能解密回原文（经 loadEnabledEndpoints 走同一条路径）
    const loader = {
      async query(sql: string) {
        if (sql.includes("create table")) return { rows: [] };
        return {
          rows: [
            {
              id: result.endpoint.id,
              name: result.endpoint.name,
              url: result.endpoint.url,
              secret_enc: insert!.values![3],
              events: result.endpoint.events,
              enabled: true,
              created_at: "2026-11-13T00:00:00Z",
              last_delivered_at: null,
              last_error: null,
            },
          ],
        };
      },
    };
    const loaded = await loadEnabledEndpoints(loader, KEY);
    expect(loaded).toHaveLength(1);
    expect(loaded[0]!.secret).toBe(result.secret);
  });

  it("rejects an invalid url before writing", async () => {
    const pool = { async query() { return { rows: [] }; } };
    const result = await createWebhookEndpoint(pool, KEY, { name: "x", url: "http://evil.example.com/hook" });
    expect(result.ok).toBe(false);
  });

  it("skips endpoints whose secret cannot be decrypted", async () => {
    const pool = {
      async query(sql: string) {
        if (sql.includes("create table")) return { rows: [] };
        return { rows: [{ id: "wh_bad", name: "bad", url: "https://x/y", secret_enc: "broken", events: [], enabled: true, created_at: "", last_delivered_at: null, last_error: null }] };
      },
    };
    expect(await loadEnabledEndpoints(pool, KEY)).toEqual([]);
  });
});
