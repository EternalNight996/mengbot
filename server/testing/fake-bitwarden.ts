// A stand-in for a Bitwarden / Vaultwarden server, with the same wire shapes: /api/config, the identity token
// endpoint, /api/sync with encrypted items, and a client over them. No network: the fetch below answers from memory.
import { createCipheriv, createHmac, randomBytes } from "node:crypto";

import type { BitwardenCredentials } from "../../shared/logins.ts";
import { BITWARDEN_REFUSED, BitwardenError, deriveMasterKey, masterPasswordHash, stretchKey, type BitwardenClient, type BitwardenItemFields } from "../bitwarden.ts";

export const FAKE_BITWARDEN_ITERATIONS = 1000;
export const FAKE_BITWARDEN_TOKEN = "fake-bearer-token";

export interface FakeBitwardenItem {
  id: string;
  title: string;
  urls: string[];
  username?: string;
  password?: string;
  /** The one-time-password value (an otpauth:// address or a setup key). */
  totp?: string;
}

export interface FakeBitwardenAccount {
  credentials: BitwardenCredentials;
  iterations: number;
  /** What the token endpoint is sent as the password: the two-step master password hash, base64. */
  masterPasswordHash: string;
  config: { kdf: number; kdfIterations: number; kdfMemory?: number; kdfParallelism?: number };
  sync: Record<string, unknown>;
  /** What the token endpoint was sent, one entry per attempt. */
  tokenRequests: URLSearchParams[];
  fetch: typeof fetch;
}

function encString(encKey: Buffer, macKey: Buffer, value: string | Buffer, iv = randomBytes(16)): string {
  const cipher = createCipheriv("aes-256-cbc", encKey, iv);
  const data = Buffer.concat([cipher.update(typeof value === "string" ? Buffer.from(value, "utf8") : value), cipher.final()]);
  const mac = createHmac("sha256", macKey).update(Buffer.concat([iv, data])).digest();
  return "2." + iv.toString("base64") + "|" + data.toString("base64") + "|" + mac.toString("base64");
}

/** An account whose vaults are folders, each item a Login item. */
export function fakeBitwardenAccount(options: {
  masterPassword: string;
  email: string;
  serverUrl?: string;
  vaults: Record<string, { title: string; items: FakeBitwardenItem[] }>;
  /** 0 = PBKDF2-SHA256 (default), 1 = Argon2id. */
  kdf?: number;
  iterations?: number;
  /** Argon2id only, in MiB, as Bitwarden's /api/config reports it. */
  kdfMemoryMiB?: number;
  kdfParallelism?: number;
}): FakeBitwardenAccount {
  const iterations = options.iterations ?? FAKE_BITWARDEN_ITERATIONS;
  const kdf = options.kdf ?? 0;
  const serverUrl = options.serverUrl ?? "https://vault.example.test";
  const masterKey = deriveMasterKey(options.masterPassword, options.email, {
    kdf,
    iterations,
    ...(options.kdfMemoryMiB === undefined ? {} : { memoryKiB: options.kdfMemoryMiB * 1024 }),
    ...(options.kdfParallelism === undefined ? {} : { parallelism: options.kdfParallelism }),
  });
  const encKey = randomBytes(32);
  const macKey = randomBytes(32);
  const seal = (value: string) => encString(encKey, macKey, value);
  const profileKey = encString(stretchKey(masterKey, "enc"), stretchKey(masterKey, "mac"), Buffer.concat([encKey, macKey]));
  const folders = Object.entries(options.vaults).map(([id, vault]) => ({ id, name: seal(vault.title) }));
  const ciphers = Object.entries(options.vaults).flatMap(([folderId, vault]) => vault.items.map((item) => ({
    id: item.id,
    type: 1,
    name: seal(item.title),
    folderId,
    login: {
      username: seal(item.username ?? ""),
      password: seal(item.password ?? ""),
      totp: item.totp ? seal(item.totp) : null,
      uris: item.urls.map((url) => ({ uri: seal(url) })),
    },
  })));
  const sync = { profile: { email: options.email, key: profileKey, organizations: [] }, folders, collections: [], ciphers };
  const tokenRequests: URLSearchParams[] = [];
  const expectedHash = masterPasswordHash(masterKey, options.masterPassword);
  const base = serverUrl.replace(/\/+$/u, "");
  const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (!url.startsWith(base)) return answer(503, { error: "offline fixture" });
    const kdfBody = { kdf, kdfIterations: iterations,
      ...(kdf === 1 ? { kdfMemory: options.kdfMemoryMiB, kdfParallelism: options.kdfParallelism } : {}) };
    if (url === base + "/api/config") return answer(200, kdfBody);
    if (url === base + "/identity/accounts/prelogin") {
      let asked = "";
      try { asked = String((JSON.parse(typeof init?.body === "string" ? init.body : "{}") as { email?: unknown }).email ?? ""); } catch { asked = ""; }
      if (asked.trim().toLowerCase() !== options.email.trim().toLowerCase()) return answer(400, { error: "invalid_email" });
      return answer(200, kdfBody);
    }
    if (url === base + "/identity/connect/token") {
      const form = new URLSearchParams(typeof init?.body === "string" ? init.body : "");
      tokenRequests.push(form);
      return form.get("password") === expectedHash ? answer(200, { access_token: FAKE_BITWARDEN_TOKEN, token_type: "Bearer" }) : answer(400, { error: "invalid_grant" });
    }
    if (url === base + "/api/sync") {
      const authorization = (init?.headers as Record<string, string> | undefined)?.authorization;
      return authorization === "Bearer " + FAKE_BITWARDEN_TOKEN ? answer(200, sync) : answer(401, { error: "unauthorized" });
    }
    return answer(404, { error: "not found" });
  }) as typeof fetch;
  return {
    credentials: { serverUrl, email: options.email, masterPassword: options.masterPassword },
    iterations,
    masterPasswordHash: expectedHash,
    config: { kdf, kdfIterations: iterations,
      ...(kdf === 1 ? { kdfMemory: options.kdfMemoryMiB, kdfParallelism: options.kdfParallelism } : {}) },
    sync,
    tokenRequests,
    fetch: fetchImpl,
  };
}

/** A client with the server shapes, without the network: what BitwardenLogins reads for a route test. */
export function fakeBitwardenClient(options: {
  credentials: BitwardenCredentials;
  vaults: Record<string, { title: string; items: FakeBitwardenItem[] }>;
  fail?: () => Error | null;
}) {
  const calls: string[] = [];
  const client: BitwardenClient = {
    vaults: async () => {
      calls.push("vaults");
      const error = options.fail?.();
      if (error) throw error;
      return Object.entries(options.vaults).map(([id, vault]) => ({ id, title: vault.title }));
    },
    loginItems: async (vaultId) => {
      calls.push("loginItems " + vaultId);
      const error = options.fail?.();
      if (error) throw error;
      return (options.vaults[vaultId]?.items ?? []).filter((item) => item.urls.length > 0).map((item) => ({ id: item.id, title: item.title, urls: item.urls }));
    },
    fields: async (vaultId, itemIds) => {
      calls.push("fields " + vaultId + " " + itemIds.join(","));
      const error = options.fail?.();
      if (error) throw error;
      const found = new Map<string, BitwardenItemFields>();
      for (const id of itemIds) {
        const item = options.vaults[vaultId]?.items.find((candidate) => candidate.id === id);
        if (item) found.set(id, { username: item.username ?? "", password: item.password ?? "", totp: item.totp ?? null });
      }
      return found;
    },
  };
  const connect = async (credentials: BitwardenCredentials) => {
    calls.push("connect " + credentials.serverUrl + " " + credentials.email);
    const expected = options.credentials;
    if (credentials.serverUrl !== expected.serverUrl || credentials.email !== expected.email || credentials.masterPassword !== expected.masterPassword) {
      throw new BitwardenError("refused", BITWARDEN_REFUSED);
    }
    return client;
  };
  return { connect, client, calls };
}
