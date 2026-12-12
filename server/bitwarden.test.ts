import { pbkdf2Sync } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { LoginBots } from "../shared/logins.ts";
import { Argon2Error, argon2id, blake2b, blake2bLong } from "./argon2id.ts";
import {
  BITWARDEN_KDF_INVALID, BITWARDEN_KDF_UNSUPPORTED, BITWARDEN_NOT_BITWARDEN, BITWARDEN_REFUSED, BITWARDEN_UNREACHABLE, BITWARDEN_UNREADABLE,
  BitwardenError, BitwardenLogins, bitwardenProblem, decryptEncString, decryptUserKey, deriveMasterKey, httpBitwardenClient,
  isBitwardenLoginId, argon2MemoryKiB, masterPasswordHash, normalizeServerUrl, stretchKey,
} from "./bitwarden.ts";
import { fillLogin, type FillCandidate } from "./login/login-fill.ts";
import { fakeBitwardenAccount, fakeBitwardenClient } from "./testing/fake-bitwarden.ts";
import { FakeLoginPage, LOGIN_FORM } from "./testing/fake-login-page.ts";
import { parseTotpKey, totpCode } from "./totp.ts";

// Obvious fakes only; no network.
const MASTER = "master-password-1";
const EMAIL = "person@example.test";
const ITERATIONS = 1000;
const VAULT_PASSWORD = "fake-vault-Passw0rd";
const KEY = "otpauth://totp/Example:alice?secret=JBSWY3DPEHPK3PXP&issuer=Example";

// Vectors from an independent PBKDF2/HKDF/AES run: a change in derivation breaks them, never the other way around.
const MASTER_KEY_HEX = "ff9434eef50d1fdd410c205d16fb997684e91a45cda2c6ac17a5d20a29fd4b96";
// Two steps: the master key above, then PBKDF2-SHA256(masterKey, masterPassword, 1, 32), base64 (Bitwarden's hashMasterKey).
const LOGIN_HASH_B64 = "P0h6dCVzyGb+JUM/rWehO1pXU+NBwaoXLVe8nTNTRUk=";
const OTHER_LOGIN_HASH_B64 = "4CgIFolr5mIRrE7z4YeyvCGU5FJAX7aPmtGTYE3W798=";
const ENC_KEY_STRETCHED_HEX = "5788693c68508306ddb44d737fa980e102421e0d2f3cf0cf215f0837e8e53d84";
const ENC_KEY = Buffer.from("00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff", "hex");
const MAC_KEY = Buffer.from("ffeeddccbbaa99887766554433221100ffeeddccbbaa99887766554433221100", "hex");
const USER_KEY_HEX = ENC_KEY.toString("hex") + MAC_KEY.toString("hex");
const USERNAME_ENC = "2.ABEiM0RVZneImaq7zN3u/w==|HE9SSb2DdgPy9uOXs249iBA9V5nZ6L4D6LmVl0D2qdA=|e6Cdk8G97cc6hZV/8E7uwz9rkVeb/4jLHFNRxm1Oh0U=";
const PROFILE_KEY_ENC = "2.ABEiM0RVZneImaq7zN3u/w==|dKYVb816Kg3LzrUwnqlOwWeMCdc5q/ubGHI0fBEISlnjQPBupvlCO8PP9Q+dABoGDcZKElKkhhQfBPPf0rOoYyhUfnLbYpYEU3N5TSjWI9U=|08Mjyo1FkigbwI4ePRq7iongdhvwTg2uWFegb3l+3/E=";

const CREDENTIALS = { serverUrl: "https://vault.example.test", email: EMAIL, masterPassword: MASTER };

function account() {
  return fakeBitwardenAccount({ masterPassword: MASTER, email: EMAIL, vaults: {
    v2: { title: "Finance", items: [
      { id: "f1", title: "Bank", urls: ["https://bank.example.net/login"], username: "treasurer", password: "fake-bank-pass" },
    ] },
    v1: { title: "Shared with MengBot", items: [
      { id: "i1", title: "Example", urls: ["https://accounts.example.com/login", "accounts.example.com"], username: "alice@example.com", password: VAULT_PASSWORD, totp: KEY },
      { id: "i2", title: "Two sites", urls: ["https://crm.example.org", "https://www.crm.example.org/"], username: "team", password: "fake-crm-pass" },
      { id: "i3", title: "No website", urls: [], username: "x", password: "fake-x-pass" },
      { id: "i5", title: "No password", urls: ["https://empty.example.com"], username: "nobody" },
    ] },
  } });
}

function setup(options: { credentials?: typeof CREDENTIALS | null; grants?: Record<string, LoginBots>; fail?: () => Error | null; now?: () => number } = {}) {
  const fake = fakeBitwardenClient({ credentials: CREDENTIALS, fail: options.fail, vaults: {
    v2: { title: "Finance", items: [
      { id: "f1", title: "Bank", urls: ["https://bank.example.net/login"], username: "treasurer", password: "fake-bank-pass" },
    ] },
    v1: { title: "Shared with MengBot", items: [
      { id: "i1", title: "Example", urls: ["https://accounts.example.com/login", "accounts.example.com"], username: "alice@example.com", password: VAULT_PASSWORD, totp: KEY },
      { id: "i2", title: "Two sites", urls: ["https://crm.example.org", "https://www.crm.example.org/"], username: "team", password: "fake-crm-pass" },
      { id: "i3", title: "No website", urls: [], username: "x", password: "fake-x-pass" },
      { id: "i5", title: "No password", urls: ["https://empty.example.com"], username: "nobody" },
    ] },
  } });
  let credentials: typeof CREDENTIALS | null = options.credentials === undefined ? CREDENTIALS : options.credentials;
  const grants = options.grants ?? {};
  const source = new BitwardenLogins({ credentials: () => credentials, grants: () => grants, connect: fake.connect, now: options.now });
  return { source, calls: fake.calls, setCredentials: (value: typeof CREDENTIALS | null) => { credentials = value; } };
}

let page: FakeLoginPage | null = null;
afterEach(() => { page?.close(); page = null; vi.unstubAllGlobals(); });


describe("Argon2id (pure TypeScript, RFC 9106)", () => {
  const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");
  const text = (value: string) => new TextEncoder().encode(value);

  it("hashes BLAKE2b like the reference, including the variable-length form", () => {
    expect(hex(blake2b(new Uint8Array(0), 64))).toBe(
      "786a02f742015903c6c6fd852552d272912f4740e15847618a86e217f71f5419d25e1031afee585313896444934eb04b903a685b1448b755d56f701afe9be2ce");
    expect(hex(blake2b(text("abc"), 64))).toBe(
      "ba80a53f981c4d0d6a2797b69f12f6e94c212f14685ac4b74b12bb6fdbffa2d17d87c5392aab792dc252d5de4533cc9518d38aa8dbf1925ab92386edd4009923");
    expect(blake2bLong(text("abc"), 32)).toHaveLength(32);
    expect(blake2bLong(text("abc"), 1024)).toHaveLength(1024);
  });

  it("matches RFC 9106 section 5.3: m=32 KiB, t=3, p=4, with secret and associated data", () => {
    const tag = argon2id({
      password: new Uint8Array(32).fill(1),
      salt: new Uint8Array(16).fill(2),
      secret: new Uint8Array(8).fill(3),
      associatedData: new Uint8Array(12).fill(4),
      memoryKiB: 32, iterations: 3, parallelism: 4, hashLength: 32,
    });
    expect(hex(tag)).toBe("0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659");
  });

  it("matches the reference implementation with custom parameters and more than one lane", () => {
    const one = argon2id({ password: text("password"), salt: text("somesalt"), memoryKiB: 256, iterations: 2, parallelism: 1 });
    expect(hex(one)).toBe("9dfeb910e80bad0311fee20f9c0e2b12c17987b4cac90c2ef54d5b3021c68bfe");
    const two = argon2id({ password: text("password"), salt: text("somesalt"), memoryKiB: 256, iterations: 2, parallelism: 2 });
    expect(hex(two)).toBe("6d093c501fd5999645e0ea3bf620d7b8be7fd2db59c20d9fff9539da2bf57037");
    expect(hex(argon2id({ password: text("password"), salt: text("diffsalt"), memoryKiB: 256, iterations: 2, parallelism: 1 })))
      .not.toBe(hex(one));
  });

  it("handles the memory Bitwarden asks for (64 MiB) over two passes", () => {
    const tag = argon2id({ password: text("password"), salt: text("somesalt"), memoryKiB: 65536, iterations: 2, parallelism: 1 });
    expect(hex(tag)).toBe("09316115d5cf24ed5a15a31a3ba326e5cf32edc24702987c02b6566f61913cf7");
  }, 120_000);

  it("refuses parameters that cannot work, in words", () => {
    const base = { password: text("password"), salt: text("somesalt"), iterations: 2, parallelism: 1 };
    expect(() => argon2id({ ...base, memoryKiB: 4 })).toThrow(Argon2Error);
    expect(() => argon2id({ ...base, memoryKiB: 4 })).toThrow(/at least 8 KiB per lane/u);
    expect(() => argon2id({ ...base, memoryKiB: 256, parallelism: 0 })).toThrow(/parallelism must be between 1 and 32/u);
    expect(() => argon2id({ ...base, memoryKiB: 256, iterations: 0 })).toThrow(/iterations must be between 1 and 128/u);
  });
});
describe("Bitwarden keys", () => {
  it("derives the master key with PBKDF2 and hashes it a second time with the master password, as Bitwarden does", () => {
    const master = deriveMasterKey(MASTER, EMAIL, { kdf: 0, iterations: ITERATIONS });
    expect(master.toString("hex")).toBe(MASTER_KEY_HEX);
    // The identity password is PBKDF2-SHA256(masterKey, masterPassword, 1, 32), not the master key itself.
    expect(masterPasswordHash(master, MASTER)).toBe(LOGIN_HASH_B64);
    expect(masterPasswordHash(master, MASTER)).not.toBe(master.toString("base64"));
    expect(masterPasswordHash(master, "another-master-password")).toBe(OTHER_LOGIN_HASH_B64);
    expect(deriveMasterKey(MASTER, " Person@Example.test ", { kdf: 0, iterations: ITERATIONS }).toString("hex")).toBe(MASTER_KEY_HEX);
    expect(masterPasswordHash(deriveMasterKey("other", EMAIL, { kdf: 0, iterations: ITERATIONS }), "other")).not.toBe(LOGIN_HASH_B64);
    expect(argon2MemoryKiB(64)).toBe(65_536);
    expect(argon2MemoryKiB(65_536)).toBe(65_536);
    expect(argon2MemoryKiB(undefined)).toBeUndefined();
  });

  it("stretches the master key into the two keys items are sealed with", () => {
    const master = deriveMasterKey(MASTER, EMAIL, { kdf: 0, iterations: ITERATIONS });
    expect(stretchKey(master, "enc").toString("hex")).toBe(ENC_KEY_STRETCHED_HEX);
    expect(stretchKey(master, "mac").toString("hex")).not.toBe(ENC_KEY_STRETCHED_HEX);
  });

  it("opens a type 2 EncString and refuses one whose MAC was changed", () => {
    expect(decryptEncString(USERNAME_ENC, { encKey: ENC_KEY, macKey: MAC_KEY })).toBe("alice@example.test");
    const [iv, data, mac] = USERNAME_ENC.split(".")[1]!.split("|") as [string, string, string];
    const changed = Buffer.from(mac, "base64");
    changed[0] = changed[0]! ^ 1;
    const tampered = `2.${iv}|${data}|${changed.toString("base64")}`;
    expect(() => decryptEncString(tampered, { encKey: ENC_KEY, macKey: MAC_KEY })).toThrow(BitwardenError);
    expect(() => decryptEncString(USERNAME_ENC, { encKey: ENC_KEY, macKey: Buffer.alloc(32, 9) })).toThrow(BITWARDEN_UNREADABLE);
    expect(decryptEncString("plain words", { encKey: ENC_KEY, macKey: MAC_KEY })).toBe("plain words");
    expect(decryptEncString("0.plain words", { encKey: ENC_KEY, macKey: MAC_KEY })).toBe("plain words");
    expect(decryptEncString("", { encKey: ENC_KEY, macKey: MAC_KEY })).toBe("");
  });

  it("unseals the 64-byte account key from profile.key", () => {
    const accountKeys = decryptUserKey(PROFILE_KEY_ENC, deriveMasterKey(MASTER, EMAIL, { kdf: 0, iterations: ITERATIONS }));
    expect(accountKeys.encKey.toString("hex") + accountKeys.macKey.toString("hex")).toBe(USER_KEY_HEX);
    expect(() => decryptUserKey(PROFILE_KEY_ENC, deriveMasterKey("wrong", EMAIL, { kdf: 0, iterations: ITERATIONS }))).toThrow(BITWARDEN_UNREADABLE);
  });

  it("takes the server address people type, and refuses anything that is not a plain http(s) address", () => {
    expect(normalizeServerUrl("vault.example.com")).toBe("https://vault.example.com");
    expect(normalizeServerUrl("https://vault.example.com/")).toBe("https://vault.example.com");
    expect(normalizeServerUrl(" http://127.0.0.1:8080/bw/ ")).toBe("http://127.0.0.1:8080/bw");
    for (const bad of ["", "   ", "ftp://vault.example.com", "javascript:alert(1)", "https://user:pass@vault.example.com", "https://vault.example.com/?a=1", 42, null]) {
      expect(normalizeServerUrl(bad), String(bad)).toBeNull();
    }
  });
});

describe("the Bitwarden server client", () => {
  it("signs in with the hashed master password, then reads and unseals the vaults", async () => {
    const fake = account();
    vi.stubGlobal("fetch", fake.fetch);
    const client = await httpBitwardenClient(CREDENTIALS);
    const sent = fake.tokenRequests[0]!;
    expect(sent.get("grant_type")).toBe("password");
    expect(sent.get("scope")).toBe("api offline_access");
    expect(sent.get("client_id")).toBe("browser");
    expect(sent.get("deviceType")).toBe("10");
    expect(sent.get("deviceIdentifier")).toMatch(/^[0-9a-f-]{36}$/u);
    expect(sent.get("deviceName")).toBe("MengBot");
    expect(sent.get("username")).toBe(EMAIL);
    expect(sent.get("password")).toBe(fake.masterPasswordHash);
    expect(JSON.stringify([...sent.entries()])).not.toContain(MASTER);
    expect(await client.vaults()).toEqual([{ id: "no-folder", title: "No folder" }, { id: "v2", title: "Finance" }, { id: "v1", title: "Shared with MengBot" }].sort((a, b) => a.title.localeCompare(b.title)));
    const items = await client.loginItems("v1");
    expect(items.map((item) => [item.title, item.urls.length])).toEqual([["Example", 2], ["Two sites", 2], ["No password", 1]]);
    const fields = await client.fields("v1", ["i1", "i5"]);
    expect(fields.get("i1")).toEqual({ username: "alice@example.com", password: VAULT_PASSWORD, totp: KEY });
    expect(fields.get("i5")).toEqual({ username: "nobody", password: "", totp: null });
    expect(fake.tokenRequests).toHaveLength(1);
  });

  it("says the email or master password is wrong without blaming the server", async () => {
    const fake = account();
    vi.stubGlobal("fetch", fake.fetch);
    await expect(httpBitwardenClient({ ...CREDENTIALS, masterPassword: "not-it" })).rejects.toThrow(BITWARDEN_REFUSED);
    await expect(httpBitwardenClient({ ...CREDENTIALS, email: "other@example.test" })).rejects.toThrow(BITWARDEN_REFUSED);
  });

  it("signs in to an Argon2id account, with the same two-step password hash", async () => {
    const fake = fakeBitwardenAccount({
      masterPassword: MASTER, email: EMAIL, kdf: 1, iterations: 2, kdfMemoryMiB: 15, kdfParallelism: 1,
      vaults: { v1: { title: "Shared with MengBot", items: [
        { id: "i1", title: "CRM", urls: ["https://crm.example.test/login"], username: EMAIL, password: VAULT_PASSWORD },
      ] } },
    });
    vi.stubGlobal("fetch", fake.fetch);
    const client = await httpBitwardenClient(CREDENTIALS);
    const sent = fake.tokenRequests[0]!;
    expect(sent.get("password")).toBe(fake.masterPasswordHash);
    // The Argon2id master key is never sent: the identity password is its second step, over the master password.
    const argonMaster = deriveMasterKey(MASTER, EMAIL, { kdf: 1, iterations: 2, memoryKiB: 15 * 1024, parallelism: 1 });
    expect(sent.get("password")).not.toBe(argonMaster.toString("base64"));
    expect(sent.get("password")).toBe(pbkdf2Sync(argonMaster, MASTER, 1, 32, "sha256").toString("base64"));
    expect((await client.vaults()).map((vault) => vault.title)).toEqual(expect.arrayContaining(["Shared with MengBot"]));
  }, 60_000);

  it("refuses a key derivation it does not know, before asking for a token", async () => {
    const fake = account();
    const config = fake.fetch;
    // The account's KDF comes from prelogin, which the server answers before any token is asked for.
    vi.stubGlobal("fetch", (async (input: string | URL | Request, init?: RequestInit) => String(input).endsWith("/identity/accounts/prelogin")
      ? new Response(JSON.stringify({ kdf: 2, kdfIterations: 3 }), { status: 200, headers: { "content-type": "application/json" } })
      : config(input, init)) as typeof fetch);
    await expect(httpBitwardenClient(CREDENTIALS)).rejects.toThrow(BITWARDEN_KDF_UNSUPPORTED);
    expect(fake.tokenRequests).toHaveLength(0);
  });

  it("refuses Argon2 parameters that cannot work, before asking for a token", async () => {
    const fake = account();
    const config = fake.fetch;
    vi.stubGlobal("fetch", (async (input: string | URL | Request, init?: RequestInit) => String(input).endsWith("/identity/accounts/prelogin")
      ? new Response(JSON.stringify({ kdf: 1, kdfIterations: 2, kdfMemory: 15, kdfParallelism: 0 }), { status: 200, headers: { "content-type": "application/json" } })
      : config(input, init)) as typeof fetch);
    await expect(httpBitwardenClient(CREDENTIALS)).rejects.toThrow(BITWARDEN_KDF_INVALID);
    expect(fake.tokenRequests).toHaveLength(0);
  });

  it("tells a server that is not Bitwarden from one that cannot be reached", async () => {
    vi.stubGlobal("fetch", (async () => new Response("<html>hello</html>", { status: 200, headers: { "content-type": "text/html" } })) as typeof fetch);
    await expect(httpBitwardenClient(CREDENTIALS)).rejects.toThrow(BITWARDEN_NOT_BITWARDEN);
    vi.stubGlobal("fetch", (async () => { throw new TypeError("fetch failed"); }) as typeof fetch);
    await expect(httpBitwardenClient(CREDENTIALS)).rejects.toThrow(BITWARDEN_UNREACHABLE);
    expect(bitwardenProblem(new Error("fetch failed"))).toBe(BITWARDEN_UNREACHABLE);
    expect(bitwardenProblem(new BitwardenError("kdf", BITWARDEN_KDF_INVALID))).toBe(BITWARDEN_KDF_INVALID);
  });

  it("reads a token the server refuses at sync as a refused account", async () => {
    const fake = account();
    const config = fake.fetch;
    vi.stubGlobal("fetch", (async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).endsWith("/api/sync")) return new Response("{}", { status: 401 });
      return config(input, init);
    }) as typeof fetch);
    await expect(httpBitwardenClient(CREDENTIALS)).rejects.toThrow(BITWARDEN_REFUSED);
  });
});

describe("Bitwarden logins", () => {
  it("lists every Login item with a website and a password by site, read-only, with each vault for every bot", async () => {
    const { source, calls } = setup();
    expect(await source.refresh()).toEqual({ connected: true, serverUrl: CREDENTIALS.serverUrl, email: EMAIL, items: 3, vaults: [
      { id: "v2", title: "Finance", items: 1, bots: "all" },
      { id: "v1", title: "Shared with MengBot", items: 2, bots: "all" },
    ] });
    expect(calls).toEqual(["connect https://vault.example.test person@example.test", "vaults", "loginItems v2", "fields v2 f1", "loginItems v1", "fields v1 i1,i2,i5"]);
    const rows = source.list();
    expect(rows.map((row) => [row.site, row.hosts, row.username, row.hasTotp, row.source, row.bots])).toEqual([
      ["example.com", ["accounts.example.com"], "alice@example.com", true, "bitwarden", "all"],
      ["example.net", ["bank.example.net"], "treasurer", false, "bitwarden", "all"],
      ["example.org", ["crm.example.org", "www.crm.example.org"], "team", false, "bitwarden", "all"],
    ]);
    expect(rows.every((row) => isBitwardenLoginId(row.id))).toBe(true);
    expect(JSON.stringify(rows)).not.toContain(VAULT_PASSWORD);
    expect(JSON.stringify(source.status())).not.toContain(MASTER);
    expect(source.sitesFor("pepper")).toContainEqual({ site: "example.com", hosts: ["accounts.example.com"], exactHost: false, username: "alice@example.com" });
  });

  it("offers a login on its site, and reads its password and 2FA key from Bitwarden at fill time", async () => {
    const { source, calls } = setup();
    await source.refresh();
    expect(source.candidates("example.org.evil.test", "pepper")).toEqual([]);
    expect(source.candidates("login.accounts.example.com", "pepper")).toHaveLength(1);
    const [candidate] = source.candidates("example.com", "pepper");
    expect(candidate).toMatchObject({ site: "example.com", hosts: ["accounts.example.com"], username: "alice@example.com", source: "bitwarden" });
    calls.length = 0;
    expect(await candidate!.secrets()).toEqual({ password: VAULT_PASSWORD, totp: parseTotpKey(KEY) });
    expect(calls).toEqual(["fields v1 i1"]);
  });

  it("hides a vault narrowed to other bots from every bot it is not for", async () => {
    const { source } = setup({ grants: { v2: ["quill"], v1: [] } });
    await source.refresh();
    expect(source.status().vaults).toEqual([
      { id: "v2", title: "Finance", items: 1, bots: ["quill"] },
      { id: "v1", title: "Shared with MengBot", items: 2, bots: [] },
    ]);
    expect(source.candidates("bank.example.net", "pepper")).toEqual([]);
    expect(source.candidates("accounts.example.com", "pepper")).toEqual([]);
    expect(source.sitesFor("pepper")).toEqual([]);
    expect(source.candidates("bank.example.net", "quill").map((candidate) => candidate.username)).toEqual(["treasurer"]);
    expect(source.sitesFor("quill").map((login) => login.site)).toEqual(["example.net"]);
    expect(source.list().find((row) => row.site === "example.net")?.bots).toEqual(["quill"]);
    expect(source.hasVault("v2")).toBe(true);
    expect(source.hasVault("v9")).toBe(false);
  });

  it("is filled through the same path as a saved login: same origin rule, same TOTP, nothing back to the bot", async () => {
    const { source } = setup();
    await source.refresh();
    const now = 1_700_000_010_000;
    page = new FakeLoginPage("https://accounts.example.com/login", LOGIN_FORM + '<input name="otp" autocomplete="one-time-code">');
    const remembered: string[] = [];
    const saved: FillCandidate = { id: "local", site: "example.org", hosts: ["other.example.org"], exactHost: true, username: "local", source: "settings", secrets: async () => ({ password: "fake-local", totp: null }) };
    const fill = () => fillLogin({
      submit: false,
      candidates: async (host) => [...[saved].filter((login) => login.hosts.includes(host)), ...source.candidates(host, "pepper")],
      available: async () => [{ ...saved }, ...source.sitesFor("pepper")],
    }, {
      engine: (args) => page!.engine(args), insertText: (text) => page!.insertText(text), press: (key) => page!.press(key), click: (selector) => page!.click(selector),
      remember: (value) => { remembered.push(value); }, now: () => now, sleep: async () => undefined,
    });
    const outcome = await fill();
    expect(outcome).toMatchObject({ ok: true, filled: ["username", "password", "code"] });
    expect(outcome.text).toContain("for alice@example.com (from Bitwarden) on accounts.example.com.");
    expect(page.field("#password").value).toBe(VAULT_PASSWORD);
    expect(page.field("input[name=otp]").value).toBe(totpCode(parseTotpKey(KEY)!, now));
    expect(remembered).toEqual(expect.arrayContaining([VAULT_PASSWORD, totpCode(parseTotpKey(KEY)!, now)]));
    expect(JSON.stringify(outcome)).not.toContain(VAULT_PASSWORD);
    expect(JSON.stringify(page.engineCalls)).not.toContain(VAULT_PASSWORD);

    page.navigate("https://crm.example.org.evil.test/login", LOGIN_FORM);
    const typed = page.typed.length;
    const refused = await fill();
    expect(refused.ok).toBe(false);
    expect(refused.text).toContain("No saved login for crm.example.org.evil.test.");
    expect(page.typed).toHaveLength(typed);
  });

  it("refuses an account Bitwarden does not accept, in words, without keeping anything", async () => {
    const { source } = setup({ credentials: null });
    await expect(source.refresh({ ...CREDENTIALS, masterPassword: "wrong" })).rejects.toThrow(BITWARDEN_REFUSED);
    expect(source.status()).toEqual({ connected: false });
    expect(source.list()).toEqual([]);
  });

  it("keeps what it read, and says why, when Bitwarden stops answering", async () => {
    let failure: Error | null = null;
    const { source } = setup({ fail: () => failure });
    await source.refresh();
    failure = new BitwardenError("unreachable", BITWARDEN_UNREACHABLE);
    expect(await source.refresh()).toMatchObject({ connected: true, error: BITWARDEN_UNREACHABLE });
    expect(source.list()).toHaveLength(3);
    expect(source.status().vaults).toHaveLength(2);
  });

  it("reads Bitwarden again only once its index is stale, and forgets everything when disconnected", async () => {
    let now = 0;
    const { source, calls, setCredentials } = setup({ now: () => now });
    await source.fresh();
    expect(calls.filter((call) => call === "vaults")).toHaveLength(1);
    now = 5 * 60_000;
    await source.fresh();
    expect(calls.filter((call) => call === "vaults")).toHaveLength(1);
    now = 11 * 60_000;
    await source.fresh();
    expect(calls.filter((call) => call === "vaults")).toHaveLength(2);
    setCredentials(null);
    expect(source.list()).toEqual([]);
    expect(source.sitesFor("pepper")).toEqual([]);
    expect(source.candidates("accounts.example.com", "pepper")).toEqual([]);
    source.clear();
    expect(source.list()).toEqual([]);
    expect(source.candidates("accounts.example.com", "pepper")).toEqual([]);
    expect(source.status()).toEqual({ connected: false });
    expect(isBitwardenLoginId("bitwarden:v1:i1:example.com")).toBe(true);
    expect(isBitwardenLoginId("bitwarden")).toBe(false);
  });
});
