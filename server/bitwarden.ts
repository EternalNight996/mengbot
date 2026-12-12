// Bitwarden / Vaultwarden: the person's own server, signed in with their email and master password.
// The master password lives in the sealed login store, never in config.json or a log, and is only
// used here, on this computer, to derive the account key and read login items. It is never sent:
// only the two-step master password hash goes to the server's token endpoint.
//
// This used to read 1Password through its SDK; the shape of the client below is the same so
// login-fill, bot-logins and login-handoff did not change.
import { createDecipheriv, createHmac, pbkdf2Sync, randomUUID, timingSafeEqual } from "node:crypto";

import { Argon2Error, argon2id } from "./argon2id.ts";

import type { BitwardenCredentials, BitwardenStatus, BitwardenVault, LoginBots, LoginPlace, LoginSummary } from "../shared/logins.ts";
import { loginMatchesHost, loginSite, loginUsableBy, normalizeLoginHost } from "../shared/logins.ts";
import type { FillCandidate } from "./login/login-fill.ts";
import { parseTotpKey } from "./totp.ts";

export interface BitwardenItemFields {
  username: string;
  password: string;
  totp: string | null;
}

/** What the rest of the server reads a vault through, whichever server it is. */
export interface BitwardenClient {
  vaults(): Promise<Array<{ id: string; title: string }>>;
  loginItems(vaultId: string): Promise<Array<{ id: string; title: string; urls: string[] }>>;
  fields(vaultId: string, itemIds: string[]): Promise<Map<string, BitwardenItemFields>>;
}

/** The vault id of items in no folder. */
export const NO_FOLDER_VAULT = "no-folder";

export const BITWARDEN_ADDRESS = "Enter the address of your Bitwarden or Vaultwarden server, such as https://vault.example.com.";
export const BITWARDEN_UNREACHABLE = "Could not reach the Bitwarden server. Check the address, that the server is running, and the network, then try again.";
export const BITWARDEN_NOT_BITWARDEN = "That address does not answer like a Bitwarden or Vaultwarden server. Check the address of your server, then try again.";
export const BITWARDEN_REFUSED = "Bitwarden did not accept that email and master password. Check them, and that the account can sign in on your server, then try again.";
export const BITWARDEN_KDF_UNSUPPORTED = "This Bitwarden account uses a key derivation method MengBot does not support. Change the account's KDF to PBKDF2 or Argon2id in Bitwarden's web vault, then connect again.";
export const BITWARDEN_KDF_INVALID = "This Bitwarden account's KDF settings cannot be used (the server sent invalid memory, iterations or parallelism). Fix the KDF settings in Bitwarden's web vault, then connect again.";
export const BITWARDEN_UNREADABLE = "Bitwarden sent data this computer could not read. Try again, or disconnect and connect it again.";

export type BitwardenProblemCode = "address" | "unreachable" | "not-bitwarden" | "refused" | "kdf" | "unreadable";

/** A fault explained in words for the person, never with the master password or the account key. */
export class BitwardenError extends Error {
  readonly problem: BitwardenProblemCode;

  constructor(problem: BitwardenProblemCode, message: string) {
    super(message);
    this.name = "BitwardenError";
    this.problem = problem;
  }
}

/** Words for the person, from whatever went wrong; never the master password. */
export function bitwardenProblem(error: unknown): string {
  if (error instanceof BitwardenError) return error.message;
  const text = error instanceof Error ? error.message : String(error);
  if (/fetch failed|network|ENOTFOUND|ECONN|ETIMEDOUT|timed? ?out|dns|aborted/iu.test(text)) return BITWARDEN_UNREACHABLE;
  return BITWARDEN_UNREADABLE;
}

/** The address the person typed, as this server calls it: https when no scheme is given, no trailing slash. */
export function normalizeServerUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  if (!text || text.length > 2048) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z\d+.-]*:/iu.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if ((url.protocol !== "https:" && url.protocol !== "http:") || !url.hostname || url.username || url.password) return null;
  if (url.search || url.hash) return null;
  const path = url.pathname.replace(/\/+$/u, "");
  return `${url.protocol}//${url.host}${path}`;
}

/** How a server says its accounts' master keys are derived (/api/config's kdf). */
export interface BitwardenKdf {
  /** 0 = PBKDF2-SHA256, 1 = Argon2id. */
  kdf: number;
  iterations: number;
  /** Argon2id only: memory in KiB and lanes. */
  memoryKiB?: number;
  parallelism?: number;
}

/**
 * The master key: KDF(master password, lower-cased email), 32 bytes.
 * PBKDF2-SHA256 is Bitwarden's classic KDF; Argon2id is the alternative, and is this repo's own
 * implementation (server/argon2id.ts, RFC 9106) so no native module is needed.
 */
export function deriveMasterKey(masterPassword: string, email: string, kdf: BitwardenKdf): Buffer {
  const salt = email.trim().toLowerCase();
  if (kdf.kdf === 0) return pbkdf2Sync(masterPassword, salt, kdf.iterations, 32, "sha256");
  if (kdf.kdf === 1) {
    try {
      return Buffer.from(argon2id({
        password: Buffer.from(masterPassword, "utf8"),
        salt: Buffer.from(salt, "utf8"),
        memoryKiB: kdf.memoryKiB ?? 0,
        iterations: kdf.iterations,
        parallelism: kdf.parallelism ?? 0,
        hashLength: 32,
      }));
    } catch (error) {
      if (error instanceof Argon2Error) throw new BitwardenError("kdf", BITWARDEN_KDF_INVALID);
      throw error;
    }
  }
  throw new BitwardenError("kdf", BITWARDEN_KDF_UNSUPPORTED);
}

/**
 * What the token endpoint is sent as the password. Bitwarden hashes in two steps: the master key is derived from the
 * master password (PBKDF2 or Argon2id), then that key is run through PBKDF2-SHA256 with the master password as salt and
 * one iteration (Bitwarden clients' hashMasterKey). Both KDFs use the same second step.
 */
export function masterPasswordHash(masterKey: Buffer, masterPassword: string): string {
  return pbkdf2Sync(masterKey, masterPassword, 1, 32, "sha256").toString("base64");
}

/**
 * Bitwarden's /api/config reports kdfMemory in MiB (its web vault asks for memory in MiB, 15–1024), while the Argon2
 * API counts KiB. A server that reports KiB is larger than any allowed MiB setting, so its size tells them apart.
 */
export function argon2MemoryKiB(memory: number | undefined): number | undefined {
  if (typeof memory !== "number" || !Number.isFinite(memory) || memory <= 0) return undefined;
  const value = Math.floor(memory);
  return value > 1024 ? value : value * 1024;
}

/** HKDF-Expand-SHA256(masterKey, info): the 32-byte key one thing is encrypted with. */
export function stretchKey(masterKey: Buffer, info: "enc" | "mac"): Buffer {
  return createHmac("sha256", masterKey).update(Buffer.concat([Buffer.from(info, "utf8"), Buffer.from([1])])).digest();
}

export interface AccountKeys {
  encKey: Buffer;
  macKey: Buffer;
}

/** The raw bytes of a Bitwarden EncString: `2.iv|ct|mac` (AES-256-CBC, checked), `0.iv|ct` (older, unchecked), or plain text. */
function decryptBytes(value: string, keys: AccountKeys): Buffer {
  const match = /^(\d+)\.(.*)$/su.exec(value);
  if (!match) return Buffer.from(value, "utf8");
  const type = match[1];
  const parts = match[2]!.split("|");
  if (type === "0" && parts.length === 1) return Buffer.from(parts[0]!, "utf8");
  if (parts.length < 2) throw new BitwardenError("unreadable", BITWARDEN_UNREADABLE);
  const iv = Buffer.from(parts[0]!, "base64");
  const data = Buffer.from(parts[1]!, "base64");
  if (iv.length !== 16 || data.length === 0 || data.length % 16 !== 0) throw new BitwardenError("unreadable", BITWARDEN_UNREADABLE);
  if (type === "2") {
    const mac = Buffer.from(parts[2] ?? "", "base64");
    const expected = createHmac("sha256", keys.macKey).update(Buffer.concat([iv, data])).digest();
    if (mac.length !== expected.length || !timingSafeEqual(mac, expected)) throw new BitwardenError("unreadable", BITWARDEN_UNREADABLE);
  } else if (type !== "0") {
    throw new BitwardenError("unreadable", BITWARDEN_UNREADABLE);
  }
  const decipher = createDecipheriv("aes-256-cbc", keys.encKey, iv);
  try {
    return Buffer.concat([decipher.update(data), decipher.final()]);
  } catch {
    // Some servers encrypt without padding; read that too rather than lose the login.
    const plain = createDecipheriv("aes-256-cbc", keys.encKey, iv);
    plain.setAutoPadding(false);
    return Buffer.concat([plain.update(data), plain.final()]);
  }
}

/** The text of a Bitwarden EncString, as every field but the account key is. */
export function decryptEncString(value: string | null | undefined, keys: AccountKeys): string {
  if (!value) return "";
  return decryptBytes(value, keys).toString("utf8");
}

/** The 64-byte account key, split into the keys items are encrypted with; profile.key is sealed with the master key. */
export function decryptUserKey(profileKey: string, masterKey: Buffer): AccountKeys {
  const encKey = stretchKey(masterKey, "enc");
  const macKey = stretchKey(masterKey, "mac");
  const raw = decryptBytes(profileKey, { encKey, macKey });
  if (raw.length !== 64) throw new BitwardenError("unreadable", BITWARDEN_UNREADABLE);
  return { encKey: raw.subarray(0, 32), macKey: raw.subarray(32) };
}

interface CipherLogin {
  username?: string | null;
  password?: string | null;
  totp?: string | null;
  uris?: Array<{ uri?: string | null } | null> | null;
}

interface Cipher {
  id?: string;
  type?: number;
  name?: string | null;
  folderId?: string | null;
  organizationId?: string | null;
  collectionIds?: string[] | null;
  login?: CipherLogin | null;
}

interface SyncData {
  profile?: {
    key?: string | null;
    organizations?: Array<{ id?: string; name?: string; key?: string | null }> | null;
  } | null;
  folders?: Array<{ id?: string; name?: string | null }> | null;
  collections?: Array<{ id?: string; name?: string | null; organizationId?: string | null }> | null;
  ciphers?: Cipher[] | null;
}

interface ServerConfig {
  kdf?: number;
  kdfIterations?: number;
  /** Argon2 accounts: memory in MiB, lanes. */
  kdfMemory?: number;
  kdfParallelism?: number;
}

const TIMEOUT_MS = 20_000;
const DEFAULT_ITERATIONS = 600_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

async function requestJson(url: string, init: RequestInit): Promise<{ status: number; body: unknown }> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "follow" });
  } catch (error) {
    throw new BitwardenError("unreachable", bitwardenProblem(error));
  }
  const text = await response.text().catch(() => "");
  let body: unknown = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = null; }
  return { status: response.status, body };
}

/** The KDF fields of one answer; absent or unusable fields fall back to the server default. */
function readKdfFields(body: Record<string, unknown>): ServerConfig {
  const kdf = typeof body.kdf === "number" ? body.kdf : 0;
  const kdfIterations = typeof body.kdfIterations === "number" && body.kdfIterations > 0 ? body.kdfIterations : DEFAULT_ITERATIONS;
  const kdfMemory = typeof body.kdfMemory === "number" ? body.kdfMemory : undefined;
  const kdfParallelism = typeof body.kdfParallelism === "number" ? body.kdfParallelism : undefined;
  return { kdf, kdfIterations, ...(kdfMemory === undefined ? {} : { kdfMemory }), ...(kdfParallelism === undefined ? {} : { kdfParallelism }) };
}

/** This account's KDF: /identity/accounts/prelogin first, since /api/config only holds the server's default. */
async function readServerConfig(base: string, email: string): Promise<ServerConfig> {
  const prelogin = await requestJson(`${base}/identity/accounts/prelogin`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ email }),
  });
  if (prelogin.status === 200 && isRecord(prelogin.body) && typeof prelogin.body.kdf === "number") {
    return readKdfFields(prelogin.body);
  }
  // An older server without prelogin: its public config still names the defaults.
  const { status, body } = await requestJson(`${base}/api/config`, { headers: { accept: "application/json" } });
  if (status === 404) return { kdf: 0, kdfIterations: DEFAULT_ITERATIONS };
  if (status !== 200 || !isRecord(body)) throw new BitwardenError("not-bitwarden", BITWARDEN_NOT_BITWARDEN);
  return readKdfFields(body);
}

/** The bearer token for one account, from the identity endpoint the server shares with Bitwarden clients. */
async function loginToken(base: string, email: string, masterKey: Buffer, masterPassword: string): Promise<string> {
  const form = new URLSearchParams({
    grant_type: "password",
    scope: "api offline_access",
    client_id: "browser",
    deviceType: "10",
    deviceIdentifier: randomUUID(),
    deviceName: "MengBot",
    username: email,
    password: masterPasswordHash(masterKey, masterPassword),
  });
  const { status, body } = await requestJson(`${base}/identity/connect/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded; charset=utf-8", accept: "application/json" },
    body: form.toString(),
  });
  const token = isRecord(body) && typeof body.access_token === "string" ? body.access_token : "";
  if (status === 200 && token) return token;
  if (status === 200 || status === 400 || status === 401 || status === 403) throw new BitwardenError("refused", BITWARDEN_REFUSED);
  // No identity endpoint answering at all: that address is not a Bitwarden or Vaultwarden server.
  if (status === 404 || status === 405 || status >= 500) throw new BitwardenError("not-bitwarden", BITWARDEN_NOT_BITWARDEN);
  throw new BitwardenError("refused", BITWARDEN_REFUSED);
}

async function readSync(base: string, token: string): Promise<SyncData> {
  const { status, body } = await requestJson(`${base}/api/sync`, { headers: { accept: "application/json", authorization: `Bearer ${token}` } });
  if (status === 401 || status === 403) throw new BitwardenError("refused", BITWARDEN_REFUSED);
  if (status !== 200 || !isRecord(body)) throw new BitwardenError("not-bitwarden", BITWARDEN_NOT_BITWARDEN);
  return body as SyncData;
}

/** One account's vault read through its server: folders and collections are the vaults, Login items their logins. */
class HttpBitwardenClient implements BitwardenClient {
  private readonly sync: SyncData;
  private readonly account: AccountKeys;
  private readonly organizationKeys = new Map<string, AccountKeys>();
  private readonly folders = new Map<string, string>();
  private readonly collections = new Map<string, string>();
  private readonly titles = new Map<string, string>();
  private vaultList: Array<{ id: string; title: string }> | null = null;

  constructor(sync: SyncData, account: AccountKeys) {
    this.sync = sync;
    this.account = account;
    for (const organization of sync.profile?.organizations ?? []) {
      if (typeof organization?.id !== "string" || typeof organization.key !== "string" || !organization.key) continue;
      try { this.organizationKeys.set(organization.id, decryptUserKeyLike(organization.key, account)); } catch { /* a lost organization key only hides its items */ }
    }
    for (const folder of sync.folders ?? []) {
      if (typeof folder?.id !== "string" || !folder.id) continue;
      this.folders.set(folder.id, this.readName(folder.name) || folder.id);
    }
    for (const collection of sync.collections ?? []) {
      if (typeof collection?.id !== "string" || !collection.id) continue;
      this.collections.set(collection.id, this.readName(collection.name, collection.organizationId ?? undefined) || collection.id);
    }
    for (const cipher of sync.ciphers ?? []) {
      if (typeof cipher?.id !== "string") continue;
      const title = this.readName(cipher.name, cipher.organizationId ?? undefined);
      if (title) this.titles.set(cipher.id, title);
    }
  }

  private keysFor(organizationId: string | null | undefined): AccountKeys {
    return (organizationId && this.organizationKeys.get(organizationId)) || this.account;
  }

  private readName(value: string | null | undefined, organizationId?: string): string {
    try { return decryptEncString(value, this.keysFor(organizationId)); } catch { return ""; }
  }

  private vaultOf(cipher: Cipher): string {
    for (const id of cipher.collectionIds ?? []) if (this.collections.has(id)) return id;
    return cipher.folderId && this.folders.has(cipher.folderId) ? cipher.folderId : NO_FOLDER_VAULT;
  }

  async vaults(): Promise<Array<{ id: string; title: string }>> {
    if (this.vaultList) return this.vaultList;
    const vaults = [
      ...[...this.folders].map(([id, title]) => ({ id, title })),
      ...[...this.collections].map(([id, title]) => ({ id, title })),
      { id: NO_FOLDER_VAULT, title: "No folder" },
    ];
    this.vaultList = vaults.sort((a, b) => a.title.localeCompare(b.title));
    return this.vaultList;
  }

  async loginItems(vaultId: string): Promise<Array<{ id: string; title: string; urls: string[] }>> {
    const items: Array<{ id: string; title: string; urls: string[] }> = [];
    for (const cipher of this.sync.ciphers ?? []) {
      if (cipher.type !== 1 || typeof cipher.id !== "string" || this.vaultOf(cipher) !== vaultId) continue;
      const keys = this.keysFor(cipher.organizationId);
      let urls: string[];
      try {
        urls = (cipher.login?.uris ?? []).flatMap((entry) => {
          const uri = entry?.uri ? decryptEncString(entry.uri, keys) : "";
          return uri ? [uri] : [];
        });
      } catch { continue; }
      if (!urls.length) continue;
      items.push({ id: cipher.id, title: this.titles.get(cipher.id) ?? cipher.id, urls });
    }
    return items;
  }

  async fields(_vaultId: string, itemIds: string[]): Promise<Map<string, BitwardenItemFields>> {
    const found = new Map<string, BitwardenItemFields>();
    const wanted = new Set(itemIds);
    for (const cipher of this.sync.ciphers ?? []) {
      if (cipher.type !== 1 || typeof cipher.id !== "string" || !wanted.has(cipher.id)) continue;
      const keys = this.keysFor(cipher.organizationId);
      try {
        found.set(cipher.id, {
          username: decryptEncString(cipher.login?.username, keys),
          password: decryptEncString(cipher.login?.password, keys),
          totp: cipher.login?.totp ? decryptEncString(cipher.login.totp, keys) || null : null,
        });
      } catch { /* one unreadable item never hides the rest */ }
    }
    return found;
  }
}

/** An organization's key is itself sealed with the account key. */
function decryptUserKeyLike(value: string, account: AccountKeys): AccountKeys {
  const raw = decryptBytes(value, account);
  if (raw.length !== 64) throw new BitwardenError("unreadable", BITWARDEN_UNREADABLE);
  return { encKey: raw.subarray(0, 32), macKey: raw.subarray(32) };
}

/** Connect to one account: read its KDF, sign in, then read and unseal the account key. */
export async function httpBitwardenClient(credentials: BitwardenCredentials): Promise<BitwardenClient> {
  const base = normalizeServerUrl(credentials.serverUrl);
  if (!base) throw new BitwardenError("address", BITWARDEN_ADDRESS);
  const email = credentials.email.trim();
  if (!email || !credentials.masterPassword) throw new BitwardenError("refused", BITWARDEN_REFUSED);
  const config = await readServerConfig(base, email);
  const masterKey = deriveMasterKey(credentials.masterPassword, email, {
    kdf: config.kdf ?? 0,
    iterations: config.kdfIterations ?? DEFAULT_ITERATIONS,
    memoryKiB: argon2MemoryKiB(config.kdfMemory),
    parallelism: config.kdfParallelism,
  });
  const token = await loginToken(base, email, masterKey, credentials.masterPassword);
  const sync = await readSync(base, token);
  const profileKey = sync.profile?.key;
  if (!profileKey) throw new BitwardenError("not-bitwarden", BITWARDEN_NOT_BITWARDEN);
  const account = decryptUserKey(profileKey, masterKey);
  return new HttpBitwardenClient(sync, account);
}

/** One item's website hosts on one site. */
interface Entry extends LoginPlace {
  id: string;
  vaultId: string;
  itemId: string;
  username: string;
  hasTotp: boolean;
}

const ID_PREFIX = "bitwarden:";
const MAX_ITEMS = 500;
const FIELDS_BATCH = 50;
const STALE_MS = 10 * 60_000;

export function isBitwardenLoginId(id: string): boolean {
  return id.startsWith(ID_PREFIX);
}

function bySite(hosts: Iterable<string>): Map<string, string[]> {
  const sites = new Map<string, string[]>();
  for (const host of hosts) {
    const site = loginSite(host);
    sites.set(site, [...(sites.get(site) ?? []), host]);
  }
  return sites;
}

export class BitwardenLogins {
  private readonly credentials: () => BitwardenCredentials | null;
  private readonly connect: (credentials: BitwardenCredentials) => Promise<BitwardenClient>;
  private readonly grants: () => Record<string, LoginBots>;
  private readonly now: () => number;
  private client: { key: string; client: BitwardenClient } | null = null;
  /** The account the last read was of; status names it before the store has kept it. */
  private account: BitwardenCredentials | null = null;
  private entries: Entry[] = [];
  private vaults: Array<Omit<BitwardenVault, "bots">> = [];
  private items = 0;
  private refreshedAt: number | null = null;
  private error: string | undefined;
  private refreshing: Promise<BitwardenStatus> | null = null;
  private readonly lastUsed = new Map<string, number>();

  constructor(options: { credentials: () => BitwardenCredentials | null; connect: (credentials: BitwardenCredentials) => Promise<BitwardenClient>; grants?: () => Record<string, LoginBots>; now?: () => number }) {
    this.credentials = options.credentials;
    this.connect = options.connect;
    this.grants = options.grants ?? (() => ({}));
    this.now = options.now ?? Date.now;
  }

  private botsFor(vaultId: string): LoginBots {
    return this.grants()[vaultId] ?? "all";
  }

  private connected(): BitwardenStatus {
    const vaults: BitwardenVault[] = this.vaults.map((vault) => ({ ...vault, bots: this.botsFor(vault.id) }));
    const account = this.account ?? this.credentials();
    return { connected: true, ...(account ? { serverUrl: account.serverUrl, email: account.email } : {}), vaults, items: this.items, ...(this.error ? { error: this.error } : {}) };
  }

  status(): BitwardenStatus {
    return this.credentials() ? this.connected() : { connected: false };
  }

  hasVault(id: string): boolean {
    return Boolean(this.credentials()) && this.vaults.some((vault) => vault.id === id);
  }

  private async clientFor(credentials: BitwardenCredentials): Promise<BitwardenClient> {
    const key = clientKey(credentials);
    if (this.client?.key === key) return this.client.client;
    const client = await this.connect(credentials);
    this.client = { key, client };
    return client;
  }

  refresh(credentials?: BitwardenCredentials): Promise<BitwardenStatus> {
    if (!credentials && this.refreshing) return this.refreshing;
    const run = this.read(credentials).finally(() => { if (this.refreshing === run) this.refreshing = null; });
    if (!credentials) this.refreshing = run;
    return run;
  }

  private async read(candidate?: BitwardenCredentials): Promise<BitwardenStatus> {
    const credentials = candidate ?? this.credentials();
    if (!credentials) { this.clear(); return this.status(); }
    try {
      const client = await this.clientFor(credentials);
      this.account = credentials;
      const vaults = await client.vaults();
      const entries: Entry[] = [];
      const counted: Array<Omit<BitwardenVault, "bots">> = [];
      for (const vault of vaults) {
        let items = 0;
        const logins = (await client.loginItems(vault.id)).slice(0, MAX_ITEMS);
        for (let start = 0; start < logins.length; start += FIELDS_BATCH) {
          const batch = logins.slice(start, start + FIELDS_BATCH);
          // The password in this answer is dropped here and read again at fill.
          const fields = await client.fields(vault.id, batch.map((item) => item.id));
          for (const item of batch) {
            const found = fields.get(item.id);
            if (!found?.password) continue;
            items++;
            for (const [site, hosts] of bySite(new Set(item.urls.flatMap((url) => normalizeLoginHost(url) ?? [])))) {
              entries.push({ id: `${ID_PREFIX}${vault.id}:${item.id}:${site}`, vaultId: vault.id, itemId: item.id, site, hosts, exactHost: false,
                username: found.username, hasTotp: Boolean(found.totp && parseTotpKey(found.totp)) });
            }
          }
        }
        counted.push({ id: vault.id, title: vault.title, items });
      }
      this.entries = entries.sort((a, b) => a.site.localeCompare(b.site) || a.username.localeCompare(b.username));
      this.vaults = counted.sort((a, b) => a.title.localeCompare(b.title));
      this.items = counted.reduce((sum, vault) => sum + vault.items, 0);
      this.refreshedAt = this.now();
      this.error = undefined;
      return this.connected();
    } catch (error) {
      this.client = null;
      if (candidate) throw new Error(bitwardenProblem(error));
      this.error = bitwardenProblem(error);
      return this.status();
    }
  }

  clear(): void {
    this.client = null;
    this.account = null;
    this.entries = [];
    this.vaults = [];
    this.items = 0;
    this.refreshedAt = null;
    this.error = undefined;
    this.lastUsed.clear();
  }

  async fresh(): Promise<void> {
    if (!this.credentials()) return;
    if (this.refreshedAt === null || this.now() - this.refreshedAt > STALE_MS) await this.refresh();
  }

  list(): LoginSummary[] {
    if (!this.credentials()) return [];
    return this.entries.map((entry) => ({
      id: entry.id, site: entry.site, hosts: [...entry.hosts], exactHost: false, username: entry.username, hasTotp: entry.hasTotp, source: "bitwarden",
      bots: this.botsFor(entry.vaultId), createdAt: 0, ...(this.lastUsed.has(entry.itemId) ? { lastUsedAt: this.lastUsed.get(entry.itemId)! } : {}),
    }));
  }

  /** A vault narrowed to other bots is invisible to this one. */
  private usable(botId: string): Entry[] {
    return this.credentials() ? this.entries.filter((entry) => loginUsableBy({ bots: this.botsFor(entry.vaultId) }, botId)) : [];
  }

  sitesFor(botId: string): Array<LoginPlace & { username: string }> {
    return this.usable(botId).map((entry) => ({ site: entry.site, hosts: [...entry.hosts], exactHost: false, username: entry.username }));
  }

  candidates(pageHost: string, botId: string): FillCandidate[] {
    const credentials = this.credentials();
    if (!credentials) return [];
    return this.usable(botId).filter((entry) => loginMatchesHost(entry, pageHost)).map((entry) => ({
      id: entry.id, site: entry.site, hosts: [...entry.hosts], exactHost: false, username: entry.username, source: "bitwarden" as const,
      secrets: async () => {
        let found: BitwardenItemFields | undefined;
        try {
          const client = await this.clientFor(credentials);
          found = (await client.fields(entry.vaultId, [entry.itemId])).get(entry.itemId);
        } catch (error) {
          this.client = null;
          throw new Error(bitwardenProblem(error));
        }
        if (!found?.password) throw new Error("This login is no longer in Bitwarden, or has no password there.");
        return { password: found.password, totp: found.totp ? parseTotpKey(found.totp) : null };
      },
    }));
  }

  markUsed(id: string): void {
    const entry = this.entries.find((candidate) => candidate.id === id);
    if (entry) this.lastUsed.set(entry.itemId, this.now());
  }
}

function clientKey(credentials: BitwardenCredentials): string {
  return JSON.stringify([credentials.serverUrl, credentials.email, credentials.masterPassword]);
}
