// A real server started the way a Cloud home root supervisor starts it: the environment is what
// cloudHomeChildEnvironments hands the server from the image ENV, and the secrets come over the launcher pipe.
// The Bitwarden / Vaultwarden server is a fake on loopback that speaks the same wire shapes. Disposable home; no
// other network.
import { randomBytes } from "node:crypto";
import { type ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, expect, it } from "vitest";
import { cloudHomeConfiguration, cloudPairingSignature } from "./cloud/cloud-home.ts";
import { cloudHomeChildEnvironments, spawnWithSecrets } from "./cloud/cloud-home-start.ts";
import { BITWARDEN_REFUSED } from "./bitwarden.ts";
import { fakeBitwardenAccount } from "./testing/fake-bitwarden.ts";
import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { hostTimeout } from "./testing/host-timeout.ts";
import { freePortBlock } from "./testing/ports.ts";

const SERVER_DIR = dirname(fileURLToPath(import.meta.url));
const HOST = "mengbot-t-0123456789ab.fly.dev";
// Obvious fakes only.
const MASTER = `fake-cloud-master-${randomBytes(6).toString("hex")}`;
const EMAIL = "person@example.test";
const VAULT_PASSWORD = `fake-vault-Passw0rd-${randomBytes(6).toString("hex")}`;
const secret = randomBytes(32).toString("base64url");
let home = "";
let base = "";
let child: ChildProcess;
let log = "";
let owner = "";
let vault: { serverUrl: string; close(): Promise<void> } | null = null;
const answers: string[] = [];

async function api(method: string, path: string, body?: unknown) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      // What the Caddy edge adds: every network request is remote.
      host: HOST, "x-forwarded-for": "203.0.113.9", "x-forwarded-proto": "https", origin: `https://${HOST}`,
      ...(owner ? { authorization: `Bearer ${owner}` } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  answers.push(text);
  let parsed: any = null;
  try { parsed = JSON.parse(text); } catch {}
  return { status: response.status, body: parsed };
}

async function pairOwner(): Promise<string> {
  const body = JSON.stringify({ label: "MengBot app (Cloud)", ttlSeconds: 300 });
  const timestamp = String(Math.floor(Date.now() / 1000)), nonce = randomBytes(16).toString("base64url");
  const response = await fetch(`${base}/api/cloud/pairing`, { method: "POST", headers: {
    host: HOST, "x-forwarded-for": "203.0.113.9", "x-forwarded-proto": "https", "content-type": "application/json",
    "x-mengbot-cloud-timestamp": timestamp, "x-mengbot-cloud-nonce": nonce, "x-mengbot-cloud-signature": `v1=${cloudPairingSignature(secret, timestamp, nonce, body)}`,
  }, body });
  const granted = await response.json() as { code: string };
  const paired = await api("POST", "/api/auth/pair", { code: granted.code });
  expect(paired.status, JSON.stringify(paired.body)).toBe(200);
  return paired.body.token;
}

/** A Vaultwarden-shaped server on loopback, holding one Login item, as the Cloud home reads it. */
async function startVault(): Promise<{ serverUrl: string; close(): Promise<void> }> {
  const port = await freePortBlock([1]);
  const serverUrl = `http://127.0.0.1:${port}`;
  const account = fakeBitwardenAccount({ masterPassword: MASTER, email: EMAIL, serverUrl, vaults: { v1: { title: "Shared with MengBot", items: [
    { id: "i1", title: "CRM", urls: ["https://crm.example.test/login"], username: EMAIL, password: VAULT_PASSWORD },
  ] } } });
  const server: Server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const answer = await account.fetch(serverUrl + req.url, { method: req.method, headers: req.headers as Record<string, string>,
      ...(chunks.length ? { body: Buffer.concat(chunks).toString("utf8") } : {}) });
    res.writeHead(answer.status, { "content-type": "application/json" });
    res.end(await answer.text());
  });
  await new Promise<void>((ready) => server.listen(port, "127.0.0.1", ready));
  return { serverUrl, close: () => new Promise<void>((done) => server.close(() => done())) };
}

/** The server alone, as the supervisor starts it; resolves once it answers health. */
async function startCloudHome(at: string, port: number, onLog: (chunk: string) => void): Promise<ChildProcess> {
  const contract = { MB_CLOUD_ROLE: "home", MB_CLOUD_MACHINE_ID: "3f9c2a4e-8b1d-4c6e-9a7f-2d5e8c1b0a93", MB_CLOUD_ADMIN_URL: "https://cloud.example.test",
    MB_CLOUD_BOOTSTRAP_SECRET: secret, MB_PUBLIC_URL: `https://${HOST}` };
  const native = join(at, "native");
  mkdirSync(native, { recursive: true });
  const imageEnv = { PATH: process.env.PATH, MB_DUCKDB_DIR: native, ...contract };
  const { server, secrets } = cloudHomeChildEnvironments(cloudHomeConfiguration(imageEnv)!, imageEnv, at);
  const offline = `data:text/javascript,${encodeURIComponent('const real = globalThis.fetch; globalThis.fetch = async (url, init) => String(url).startsWith("http://127.0.0.1:") ? real(url, init) : new Response("offline fixture", { status: 503 });')}`;
  const started = spawnWithSecrets(process.execPath, ["--import", offline, join(SERVER_DIR, "index.ts")], {
    ...server, MB_PORT: String(port), MB_WEBHOOK_PORT: String(port + 1), USERPROFILE: at,
    ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
  }, secrets, null, true);
  let seen = "";
  const capture = (chunk: Buffer) => { seen += chunk; onLog(String(chunk)); };
  started.stdout?.on("data", capture);
  started.stderr?.on("data", capture);
  const deadline = Date.now() + 45_000;
  for (;;) {
    if (started.exitCode !== null) throw new Error(`the Cloud home exited:\n${seen}`);
    try { if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) return started; } catch {}
    if (Date.now() > deadline) throw new Error(`the Cloud home did not start:\n${seen}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

beforeAll(async () => {
  home = mkdtempSync(join(tmpdir(), "mengbot-cloud-bitwarden-"));
  const dataDir = join(home, ".mengbot");
  mkdirSync(dataDir, { recursive: true });
  const cli = join(home, "fixture-claude.mjs");
  writeFileSync(cli, `#!/usr/bin/env node
if (process.argv[2] === "auth") { console.log(JSON.stringify({ loggedIn: true, email: "person@example.test" })); process.exit(0); }
process.env.FAKE_CLAUDE_VERSION = "2.1.284";
await import(${JSON.stringify(pathToFileURL(join(SERVER_DIR, "testing", "fake-claude-cli.ts")).href)});
`, { mode: 0o755 });
  writeFileSync(join(dataDir, "config.json"), JSON.stringify({ instances: {
    ...Object.fromEntries(["codex", "cursor", "githubCopilot", "openaiCompat", "qwen", "hermes", "pi", "grok"].map((id) => [id, { driver: "not-a-real-driver" }])),
    claude: { driver: "claudeAgent", displayName: "Claude", config: { cli } },
  } }));
  vault = await startVault();
  const port = await freePortBlock([0, 1]);
  base = `http://127.0.0.1:${port}`;
  child = await startCloudHome(home, port, (chunk) => { log += chunk; });
  owner = await pairOwner();
}, hostTimeout(30_000));

afterAll(async () => {
  if (child) await waitForExit(child, { signal: "SIGTERM" });
  await vault?.close();
  if (home) await removeTempDir(home);
});

it("says plainly when the address is not a Bitwarden server and when the email or master password is wrong", async () => {
  const missing = await api("POST", "/api/logins/bitwarden", { serverUrl: "http://127.0.0.1:9", email: EMAIL, masterPassword: MASTER });
  expect(missing.status).toBe(400);
  expect(missing.body.error).toMatch(/^Could not reach the Bitwarden server\./u);
  const wrong = await api("POST", "/api/logins/bitwarden", { serverUrl: vault!.serverUrl, email: EMAIL, masterPassword: "wrong-master" });
  expect(wrong).toMatchObject({ status: 400, body: { error: BITWARDEN_REFUSED } });
  expect((await api("POST", "/api/logins/bitwarden", { serverUrl: "not a server", email: EMAIL, masterPassword: MASTER })).status).toBe(400);
});

it("connects a self-hosted Bitwarden account on a Cloud home and lists its logins read-only", async () => {
  const connected = await api("POST", "/api/logins/bitwarden", { serverUrl: vault!.serverUrl, email: EMAIL, masterPassword: MASTER });
  expect(connected, log).toMatchObject({ status: 200, body: { bitwarden: { connected: true, serverUrl: vault!.serverUrl, email: EMAIL, items: 1 } } });
  expect(connected.body.bitwarden.vaults).toEqual(expect.arrayContaining([expect.objectContaining({ id: "v1", title: "Shared with MengBot", items: 1 })]));
  const listed = await api("GET", "/api/logins");
  expect(listed.body.logins).toEqual([expect.objectContaining({ site: "example.test", username: EMAIL, source: "bitwarden" })]);
  const loginId = listed.body.logins[0].id as string;
  expect(await api("PATCH", `/api/logins/${encodeURIComponent(loginId)}`, { password: "fake-x" })).toMatchObject({ status: 409 });
  expect((await api("POST", "/api/logins/bitwarden/refresh", {})).body.bitwarden).toMatchObject({ connected: true, items: 1 });
  for (const where of [...answers, log]) {
    expect(where).not.toContain(MASTER);
    expect(where).not.toContain(VAULT_PASSWORD);
  }
});

it("disconnects, and the Cloud holds no account any more", async () => {
  expect((await api("DELETE", "/api/logins/bitwarden")).body.bitwarden).toEqual({ connected: false });
  expect((await api("GET", "/api/logins")).body.logins).toEqual([]);
});
