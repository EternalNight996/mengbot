import { describe, expect, it } from "vitest";

import {
  createOidcClient,
  decryptClientSecret,
  encryptClientSecret,
  loadProviderClients,
  newClientId,
  normalizeScopes,
  rotateOidcClientSecret,
  validateRedirectUri,
} from "./oidc-clients.ts";

const KEY = "test-master-key";

describe("oidc client registry", () => {
  it("accepts https and loopback redirect uris, rejects the rest", () => {
    expect(validateRedirectUri("https://mem.example.com/cb")).toBeNull();
    expect(validateRedirectUri("http://127.0.0.1:7999/cb")).toBeNull();
    expect(validateRedirectUri("http://localhost:3000/cb")).toBeNull();
    expect(validateRedirectUri("http://evil.example.com/cb")).toBe("必须是 https（回环地址可用 http）");
    expect(validateRedirectUri("https://mem.example.com/cb#frag")).toBe("不能带 fragment");
    expect(validateRedirectUri("")).toBe("不能为空");
  });

  it("normalizes scopes: keeps the allow-list, forces openid, dedupes", () => {
    expect(normalizeScopes(undefined)).toEqual(["openid", "profile", "email"]);
    expect(normalizeScopes(["email", "email", "openid", "admin"])).toEqual(["openid", "email"]);
    expect(normalizeScopes(["profile"])).toEqual(["openid", "profile"]);
  });

  it("round-trips the client secret through AES-256-GCM", () => {
    const secret = "mbo_abcdefghijklmnop";
    const payload = encryptClientSecret(KEY, secret);
    expect(payload).not.toContain(secret);
    expect(payload.split(".")).toHaveLength(3);
    expect(decryptClientSecret(KEY, payload)).toBe(secret);
    expect(() => decryptClientSecret("another-key", payload)).toThrow();
  });

  it("derives a stable client id slug", () => {
    expect(newClientId("Memory Eternal Cloud").startsWith("memory-eternal-cloud-")).toBe(true);
    expect(newClientId("!!!").startsWith("partner-")).toBe(true);
  });

  it("creates a client, stores ciphertext, returns the secret once", async () => {
    const calls: Array<{ sql: string; values?: unknown[] }> = [];
    const pool = {
      async query(sql: string, values?: unknown[]) {
        calls.push({ sql, values });
        if (sql.includes("insert into oidc_clients")) {
          return {
            rows: [
              {
                client_id: values![0],
                name: values![1],
                redirect_uris: values![3],
                scopes: values![4],
                enabled: true,
                created_at: "2026-11-13T00:00:00Z",
                last_used_at: null,
              },
            ],
          };
        }
        return { rows: [] };
      },
    };
    const result = await createOidcClient(pool, KEY, { name: "Memory Eternal", redirectUris: ["https://mem.example.com/cb"] });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.client.clientSecret.startsWith("mbo_")).toBe(true);
    const insert = calls.find((call) => call.sql.includes("insert into oidc_clients"));
    expect(insert).toBeTruthy();
    // 存库的是密文，不是明文
    expect(String(insert!.values![2])).not.toContain(result.client.clientSecret);
    expect(decryptClientSecret(KEY, String(insert!.values![2]))).toBe(result.client.clientSecret);
  });

  it("rejects an invalid redirect uri before touching the database", async () => {
    const pool = { async query() { return { rows: [] }; } };
    const result = await createOidcClient(pool, KEY, { name: "x", redirectUris: ["http://evil.example.com/cb"] });
    expect(result.ok).toBe(false);
  });

  it("loads enabled clients with decrypted secrets", async () => {
    const secret = "mbo_live_client_secret";
    const pool = {
      async query(sql: string) {
        if (sql.includes("create table")) return { rows: [] };
        return {
          rows: [
            {
              client_id: "memory-eternal-cloud",
              secret_enc: encryptClientSecret(KEY, secret),
              redirect_uris: ["https://mem.example.com/cb"],
              scopes: ["openid", "profile", "email"],
            },
          ],
        };
      },
    };
    const clients = await loadProviderClients(pool, KEY);
    expect(clients).toHaveLength(1);
    expect(clients[0]).toMatchObject({
      client_id: "memory-eternal-cloud",
      client_secret: secret,
      token_endpoint_auth_method: "client_secret_basic",
      scope: "openid profile email",
    });
    expect(clients[0]!.response_types).toEqual(["code"]);
  });

  it("skips a client whose secret cannot be decrypted instead of failing the provider", async () => {
    const pool = {
      async query(sql: string) {
        if (sql.includes("create table")) return { rows: [] };
        return { rows: [{ client_id: "broken", secret_enc: "not-a-valid-payload", redirect_uris: [], scopes: [] }] };
      },
    };
    const clients = await loadProviderClients(pool, KEY);
    expect(clients).toEqual([]);
  });

  it("rotates the secret to a new value", async () => {
    const calls: unknown[][] = [];
    const pool = {
      async query(sql: string, values?: unknown[]) {
        calls.push([sql, values]);
        if (sql.includes("create table")) return { rows: [] };
        return { rows: [{ client_id: "x" }] };
      },
    };
    const result = await rotateOidcClientSecret(pool, KEY, "x");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // 建表会先发若干条语句，更新语句不一定在第 2 条：按语句内容找，不按位置找。
    const update = calls.find(([sql]) => typeof sql === "string" && sql.startsWith("update oidc_clients set secret_enc"));
    expect(update).toBeDefined();
    const stored = (update as [string, unknown[]])[1]![0];
    expect(decryptClientSecret(KEY, String(stored))).toBe(result.clientSecret);
  });
});
