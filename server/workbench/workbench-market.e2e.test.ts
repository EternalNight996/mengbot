// Real offline E2E: generated Ed25519 keys, the actual CLI publisher, a real static HTTP server on
// 127.0.0.1, a temporary DATA_DIR, route calls, turn-policy resolution and on-disk tampering.
import { spawnSync } from "node:child_process";
import { generateKeyPairSync, sign as cryptoSign, type KeyObject } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { canonicalJson as canonical } from "../../shared/package-format.ts";
import { parseWorkbenchBinding, type WorkbenchTaskBinding } from "../../shared/workbench/binding.ts";
import { validateWorkbenchPackage, type WorkbenchHostFacts, type WorkbenchPackage } from "../../shared/workbench/contract.ts";
import { resolveWorkbenchTurnPolicy } from "../../shared/workbench/enforcement.ts";
import { workbenchHostFacts } from "../../shared/workbench/host.ts";
import { createOfficialWorkbenchPackages, SHORT_VIDEO_WORKBENCH_ID } from "../../shared/workbench/official.ts";
import { createOfficialWorkbenchRegistry, createWorkbenchRegistry } from "../../shared/workbench/registry.ts";
import { createWorkbenchRoutes, type WorkbenchRouteDeps } from "../routes/workbenches.ts";
import { SEES_EVERYTHING, VisibleSet } from "../bot/bot-visibility.ts";
import { officialWorkbenchCopy } from "./official.ts";
import {
  createWorkbenchReleasePayload,
  releaseSigningBytes,
  sha256Hex,
  WORKBENCH_RELEASE_MAX_BYTES,
  type WorkbenchReleaseEnvelope,
} from "./release.ts";
import { signWorkbenchRelease, type SignedWorkbenchRelease } from "./publish.ts";
import { workbenchReleasePath } from "./market.ts";
import { WORKBENCH_MARKET_URL_ENV, WORKBENCH_TRUSTED_KEYS_ENV, createWorkbenchRuntime, type WorkbenchRuntime } from "./runtime-core.ts";
import { WorkbenchPrefsStore } from "./prefs.ts";
import { WorkbenchProjectsStore } from "./projects.ts";
import { createWorkbenchStore, type WorkbenchStoreFaults } from "./store.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../..");
const SCRIPT = join(ROOT, "scripts", "workbench-market.ts");
const KEY_ID = "official-test-2026";
const FACTS: WorkbenchHostFacts = workbenchHostFacts("0.1.36");
const SHORT = SHORT_VIDEO_WORKBENCH_ID;
const STORY = "official-story-studio";
const INDEX_PATH = "/files/workbenches/index.json";

let tempRoot: string;
let channelDir: string;
let dataCounter = 0;
let publicPem: string;
let privatePem: string;
let privateKey: KeyObject;
let server: Server;
let baseUrl: string;
let originalIndex: Buffer;
let originalIndexBody: Record<string, any>;
let builtinManifest: WorkbenchPackage;
interface Override { status?: number; body?: Uint8Array; delayMs?: number }
const overrides = new Map<string, Override>();

function manifestFor(id: string, version: string, marker: string): WorkbenchPackage {
  const clone = JSON.parse(JSON.stringify(builtinManifest)) as WorkbenchPackage;
  clone.id = id;
  clone.version = version;
  clone.name = `${marker} studio`;
  clone.home.quickGroups[0]!.tasks[0]!.prompt = `${clone.home.quickGroups[0]!.tasks[0]!.prompt}\nRelease marker: ${marker}.`;
  const checked = validateWorkbenchPackage(clone, FACTS);
  if (!checked.ok) throw new Error("test fixture manifest invalid");
  return checked.value;
}

function dataDir(): string {
  dataCounter += 1;
  const dir = join(tempRoot, `data-${dataCounter}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

const defaultEnv = (): Record<string, string | undefined> => ({
  [WORKBENCH_MARKET_URL_ENV]: baseUrl,
  [WORKBENCH_TRUSTED_KEYS_ENV]: JSON.stringify({ [KEY_ID]: publicPem }),
});

function runtimeAt(dir = dataDir(), env: Record<string, string | undefined> = {}, timeoutMs?: number): WorkbenchRuntime {
  return createWorkbenchRuntime({
    dataDir: dir,
    appVersion: "0.1.36",
    env: { ...defaultEnv(), ...env },
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  });
}

/** A fresh runtime whose bundled catalog is supplied explicitly (baseline-upgrade/host-facts scenarios). */
function runtimeWithBuiltins(
  dir: string,
  appVersion: string,
  manifests: readonly WorkbenchPackage[],
  env: Record<string, string | undefined> = {},
): WorkbenchRuntime {
  const facts = workbenchHostFacts(appVersion);
  const registry = createWorkbenchRegistry(facts);
  for (const manifest of manifests) {
    const checked = validateWorkbenchPackage(manifest, facts);
    if (!checked.ok) throw new Error("custom bundled fixture is invalid for its host facts");
    registry.registerOrThrow(checked.value);
  }
  return createWorkbenchRuntime({ dataDir: dir, appVersion, env: { ...defaultEnv(), ...env }, builtins: registry });
}

/** Store with real disk/crypto and explicit transaction fault hooks, sharing the E2E data directory. */
function storeWithFaults(dir: string, faults: WorkbenchStoreFaults) {
  const builtins = createOfficialWorkbenchRegistry(FACTS, officialWorkbenchCopy);
  return createWorkbenchStore({
    dataDir: dir,
    facts: FACTS,
    builtins: new Map(builtins.list().map((workbench) => [workbench.id, workbench])),
    trustedKeys: { [KEY_ID]: publicPem },
    faults,
  });
}

function harness(runtime: WorkbenchRuntime, dir: string) {
  const bots: any[] = [{ id: "bot-a", threadId: "thread-a", modelSelection: { instanceId: "claude" }, voiceNotes: false }];
  let nextThread = 0;
  const deps: WorkbenchRouteDeps = {
    registry: runtime.catalog,
    market: runtime.market,
    store: runtime.store,
    prefs: new WorkbenchPrefsStore(dir),
    projects: new WorkbenchProjectsStore(dir),
    bots: () => bots,
    bot: (id) => bots.find((bot) => bot.id === id),
    visibleFor: () => new VisibleSet(bots as never, [], SEES_EVERYTHING),
    artifactMessages: () => [],
    engineOf: () => "claudeAgent",
    toolAvailability: () => ({ "mcp:agents:generate_image": true, "mcp:agents:generate_video": true, "mcp:agents:send_voice_note": true }),
    createBoundTask: (botId, binding, title, reuseThreadId) => {
      if (reuseThreadId) return { threadId: reuseThreadId };
      const bot = bots.find((candidate) => candidate.id === botId);
      if (!bot) return null;
      nextThread += 1;
      const threadId = `thread-bound-${nextThread}`;
      bot.tasks ??= [];
      bot.tasks.push({ threadId, title, workbench: binding });
      return { threadId };
    },
    deleteTask: (botId, threadId) => {
      const bot = bots.find((candidate) => candidate.id === botId);
      if (!bot?.tasks) return null;
      const index = bot.tasks.findIndex((task: any) => task.threadId === threadId);
      if (index < 0) return null;
      bot.tasks.splice(index, 1);
      return true;
    },
  };
  return { handler: createWorkbenchRoutes(deps), bots };
}

const ADMIN_AUTH = { kind: "loopback", scopes: ["admin", "client"] };

async function exchange(handler: ReturnType<typeof createWorkbenchRoutes>, method: string, path: string, body?: unknown, auth: unknown = ADMIN_AUTH) {
  let result: { status: number; body: any } | undefined;
  const res = {
    writeHead(status: number) { result = { status, body: undefined }; return this; },
    end(data: string) { if (result) result.body = JSON.parse(data); },
  };
  const req = body === undefined ? Readable.from([]) : Readable.from([Buffer.from(JSON.stringify(body))]);
  const url = new URL(path, "http://localhost");
  const outcome = await handler({ req, res, path: url.pathname, method, url, auth } as never);
  return { outcome, ...(result ?? { status: 0, body: undefined }) };
}

async function installViaApi(handler: ReturnType<typeof createWorkbenchRoutes>, id: string, version: string) {
  return exchange(handler, "POST", "/api/workbenches/install", { id, version });
}

function diskState(dir: string): any {
  return JSON.parse(readFileSync(join(dir, "workbenches", "state.json"), "utf8"));
}

function blobPath(dir: string, rawSha256: string): string {
  return join(dir, "workbenches", "blobs", `${rawSha256}.json`);
}

function expectNoLeak(body: unknown, dir?: string): void {
  const text = JSON.stringify(body);
  expect(text).not.toContain(tempRoot);
  expect(text).not.toContain(channelDir);
  if (dir) expect(text).not.toContain(dir);
  expect(text).not.toContain("BEGIN");
}

function overrideIndex(index: unknown): void {
  overrides.set(INDEX_PATH, { body: Buffer.from(canonical(index), "utf8") });
}

function overrideEntry(release: SignedWorkbenchRelease): void {
  overrides.set(workbenchReleasePath(release.manifest.id, release.manifest.version, release.rawSha256), { body: Buffer.from(release.bytes) });
}

function withEntry(release: SignedWorkbenchRelease, options: { replace?: boolean } = {}): Record<string, any> {
  const index = JSON.parse(JSON.stringify(originalIndexBody));
  const item = index.items.find((candidate: any) => candidate.id === release.manifest.id);
  const entry = {
    version: release.manifest.version,
    rawSha256: release.rawSha256,
    bytes: release.bytes.byteLength,
    path: workbenchReleasePath(release.manifest.id, release.manifest.version, release.rawSha256),
  };
  if (options.replace) {
    const at = item.versions.findIndex((candidate: any) => candidate.version === release.manifest.version);
    item.versions[at] = entry;
  } else {
    item.versions.push(entry);
  }
  return index;
}

function signedRaw(input: { id: string; version: string; marker: string }): SignedWorkbenchRelease {
  return signWorkbenchRelease({ manifest: manifestFor(input.id, input.version, input.marker), facts: FACTS, privateKey, keyId: KEY_ID });
}

/** Re-sign an arbitrary (possibly schema-invalid) payload with the real test private key. */
function resignPayload(payload: unknown): Buffer {
  const digest = sha256Hex(Buffer.from(canonical(payload), "utf8"));
  const signature = cryptoSign(null, releaseSigningBytes(digest), privateKey);
  const envelope = { payload, sha256: digest, signature: { alg: "ed25519", keyId: KEY_ID, value: signature.toString("base64") } };
  return Buffer.from(canonical(envelope), "utf8");
}

function tamperSignature(raw: Uint8Array): Buffer {
  const envelope = JSON.parse(Buffer.from(raw).toString("utf8")) as WorkbenchReleaseEnvelope;
  const value = Buffer.from(envelope.signature.value, "base64");
  value[0] = (value[0]! ^ 0x01) & 0xff;
  envelope.signature.value = value.toString("base64");
  return Buffer.from(canonical(envelope), "utf8");
}

async function launch(handler: ReturnType<typeof createWorkbenchRoutes>, bots: any[], expectedVersion: string): Promise<WorkbenchTaskBinding> {
  const reply = await exchange(handler, "POST", "/api/workbenches/tasks", { workbenchId: SHORT, taskId: "script", botId: "bot-a" });
  expect(reply.status).toBe(200);
  const task = bots[0].tasks.find((candidate: any) => candidate.threadId === reply.body.threadId);
  const parsed = parseWorkbenchBinding(task.workbench);
  expect(parsed.ok).toBe(true);
  if (!parsed.ok) throw new Error("binding missing");
  expect(parsed.binding.workbenchVersion).toBe(expectedVersion);
  return parsed.binding;
}

function expectPolicyResolves(runtime: WorkbenchRuntime, binding: WorkbenchTaskBinding, marker?: string): void {
  const resolved = resolveWorkbenchTurnPolicy(binding, runtime.catalog, { engine: "claudeAgent", baseScope: undefined });
  expect(resolved.ok).toBe(true);
  if (!resolved.ok) return;
  expect(resolved.policy.workbench.version).toBe(binding.workbenchVersion);
  if (marker) {
    expect(resolved.policy.workbench.name).toContain(marker);
    expect(resolved.policy.prompt).toContain(`Release marker: ${marker}.`);
  }
}

beforeAll(async () => {
  tempRoot = mkdtempSync(join(tmpdir(), "mengbot-workbench-market-"));
  channelDir = join(tempRoot, "static-market");
  const generated = generateKeyPairSync("ed25519");
  publicPem = generated.publicKey.export({ type: "spki", format: "pem" }).toString();
  privatePem = generated.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  privateKey = generated.privateKey;
  const rawOfficial = createOfficialWorkbenchPackages(officialWorkbenchCopy)[0];
  const validated = validateWorkbenchPackage(rawOfficial, FACTS);
  if (!validated.ok) throw new Error("official fixture invalid");
  builtinManifest = validated.value;

  const manifests = [
    manifestFor(SHORT, "1.1.0", "update-one"),
    manifestFor(SHORT, "1.2.0", "update-two"),
    manifestFor(STORY, "1.0.0", "story-one"),
    manifestFor(STORY, "1.1.0", "story-two"),
  ];
  const files: string[] = [];
  for (const manifest of manifests) {
    const file = join(tempRoot, `${manifest.id}-${manifest.version}.json`);
    writeFileSync(file, JSON.stringify(manifest));
    files.push(file);
  }
  // Exercise the real CLI signing path (not the in-process public functions) with an ephemeral key.
  const invocation = spawnSync(process.execPath, [
    "--experimental-strip-types", SCRIPT, "build", "--out", channelDir, "--key-id", KEY_ID,
    ...files.flatMap((file) => ["--manifest", file]),
  ], {
    cwd: ROOT,
    env: { ...process.env, MB_WORKBENCH_SIGNING_KEY: privatePem, MB_WORKBENCH_SIGNING_KEY_ID: KEY_ID },
    encoding: "utf8",
    timeout: 60_000,
  });
  if (invocation.status !== 0) throw new Error(`market CLI failed: ${invocation.stderr}`);
  originalIndex = readFileSync(join(channelDir, "files", "workbenches", "index.json"));
  originalIndexBody = JSON.parse(originalIndex.toString("utf8"));
  expect(originalIndexBody.items.map((item: any) => item.id)).toEqual([SHORT, STORY]);
  // Channel metadata reflects the newest signed release, not the lowest version.
  expect(originalIndexBody.items.find((item: any) => item.id === SHORT).title).toBe("update-two studio");
  expect(originalIndexBody.items.find((item: any) => item.id === STORY).title).toBe("story-two studio");

  server = createServer((req, res) => {
    void (async () => {
      const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
      const override = overrides.get(pathname);
      if (override?.delayMs) await new Promise((resolveDelay) => setTimeout(resolveDelay, override.delayMs));
      if (res.destroyed) return;
      let status = override?.status ?? 200;
      let body: Uint8Array | undefined = override?.body;
      if (!body && !override) {
        try {
          body = readFileSync(join(channelDir, ...pathname.split("/").filter(Boolean)));
        } catch {
          status = 404;
        }
      }
      res.writeHead(status, { "content-type": "application/json", "content-length": body?.byteLength ?? 0 });
      res.end(body);
    })().catch(() => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
  await new Promise<void>((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});

afterEach(() => { overrides.clear(); });

afterAll(async () => {
  await new Promise<void>((resolveClose) => { server.close(() => resolveClose()); server.closeAllConnections(); });
  rmSync(tempRoot, { recursive: true, force: true });
});

describe("signed workbench market: real lifecycle", () => {
  it("discovers, installs, reverifies after restart, updates, rolls back and keeps frozen bindings", async () => {
    const dir = dataDir();
    const runtime = runtimeAt(dir);
    expect(runtime.marketConfigured).toBe(true);
    const { handler, bots } = harness(runtime, dir);

    // Bundled baseline is the only active workbench before any installation.
    let root = await exchange(handler, "GET", "/api/workbenches");
    expect(root.status).toBe(200);
    expect(root.body.workbenches).toHaveLength(1);
    expect(root.body.workbenches[0]).toMatchObject({
      origin: "builtin", active: true, manifest: { id: SHORT, version: "1.0.0", name: builtinManifest.name },
    });
    expect(root.body.workbenches[0].digest).toBeUndefined();

    // Discovery comes from the real static index and annotates update state without installing.
    let market = await exchange(handler, "GET", "/api/workbenches/market");
    expect(market.status).toBe(200);
    expect(market.body.available).toBe(true);
    let shortMarket = market.body.workbenches.find((item: any) => item.id === SHORT);
    expect(shortMarket).toMatchObject({
      activeVersion: "1.0.0", activeSource: "builtin", builtinVersion: "1.0.0", latestVersion: "1.2.0",
      updateAvailable: true, installed: false,
    });
    expect(shortMarket.versions.every((version: any) => version.installed === false)).toBe(true);
    expect(shortMarket.versions[0].rawSha256).toMatch(/^[0-9a-f]{64}$/);
    const storyMarket = market.body.workbenches.find((item: any) => item.id === STORY);
    expect(storyMarket).toMatchObject({ active: false, activeSource: null, builtinVersion: null, latestVersion: "1.1.0", updateAvailable: false });
    expectNoLeak(market.body, dir);

    // Original built-in task is bound at 1.0.0.
    const oldBuiltinBinding = await launch(handler, bots, "1.0.0");
    expectPolicyResolves(runtime, oldBuiltinBinding);

    // Fresh install of a higher official release.
    let installed = await installViaApi(handler, SHORT, "1.1.0");
    expect(installed).toMatchObject({ status: 200, body: { ok: true, id: SHORT, version: "1.1.0", idempotent: false } });
    const stateV110 = diskState(dir);
    const record110 = stateV110.workbenches[SHORT].versions["1.1.0"];
    expect(stateV110.workbenches[SHORT].active).toBe("1.1.0");
    const raw110 = readFileSync(blobPath(dir, record110.rawSha256));
    expect(sha256Hex(raw110)).toBe(record110.rawSha256);
    expect(raw110.byteLength).toBeLessThanOrEqual(WORKBENCH_RELEASE_MAX_BYTES);

    root = await exchange(handler, "GET", "/api/workbenches");
    expect(root.body.workbenches).toHaveLength(1);
    expect(root.body.workbenches[0]).toMatchObject({
      origin: "market", active: true,
      manifest: { id: SHORT, version: "1.1.0", name: "update-one studio" },
      digest: record110.sha256, rawSha256: record110.rawSha256,
    });
    expect(root.body.workbenches[0].manifest.home.quickGroups[0].tasks[0].prompt).toContain("Release marker: update-one.");
    expect(root.body.workbenches[0].manifest.source).toEqual({ kind: "official" });
    expectNoLeak(root.body, dir);

    market = await exchange(handler, "GET", "/api/workbenches/market");
    shortMarket = market.body.workbenches.find((item: any) => item.id === SHORT);
    expect(shortMarket).toMatchObject({ installed: true, activeSource: "market", activeVersion: "1.1.0", updateAvailable: true });
    expect(shortMarket.versions.find((v: any) => v.version === "1.1.0")).toMatchObject({ installed: true, active: true, builtin: false });
    expect(shortMarket.versions.find((v: any) => v.version === "1.2.0")).toMatchObject({ installed: false, active: false });

    // Same version and same digest is idempotent; no new blob/state change.
    const stateBeforeRepeat = readFileSync(join(dir, "workbenches", "state.json"));
    installed = await installViaApi(handler, SHORT, "1.1.0");
    expect(installed).toMatchObject({ status: 200, body: { ok: true, idempotent: true, version: "1.1.0" } });
    expect(readFileSync(join(dir, "workbenches", "state.json")).equals(stateBeforeRepeat)).toBe(true);

    // A new task binds the new active version; the old task still resolves its bundled version.
    const binding110 = await launch(handler, bots, "1.1.0");
    // (bindings do not carry thread ids; the two persisted tasks are distinct)
    expect(bots[0].tasks).toHaveLength(2);
    expectPolicyResolves(runtime, binding110, "update-one");
    expectPolicyResolves(runtime, oldBuiltinBinding);

    // Disk reopen: a brand-new store/runtime rehashes and reverifies every blob and signature.
    const reopened = runtimeAt(dir);
    expect(reopened.catalog.resolve(SHORT)).toMatchObject({ ok: true, workbench: { version: "1.1.0", name: "update-one studio" } });
    expect(reopened.catalog.resolveBound(SHORT, "1.0.0")).toMatchObject({ ok: true, workbench: { version: "1.0.0", name: builtinManifest.name } });
    expect(reopened.catalog.resolveBound(SHORT, "1.1.0")).toMatchObject({ ok: true, workbench: { version: "1.1.0" } });
    expectPolicyResolves(reopened, binding110, "update-one");

    // Preferences persist across the dynamic catalog and gate only new launches, not bound turns.
    let reply = await exchange(handler, "PUT", "/api/workbenches/prefs", { workbenchId: SHORT, enabled: false });
    expect(reply).toMatchObject({ status: 200, body: { enabled: { [SHORT]: false } } });
    reply = await exchange(handler, "POST", "/api/workbenches/tasks", { workbenchId: SHORT, taskId: "script", botId: "bot-a" });
    expect(reply).toMatchObject({ status: 409, body: { code: "workbench_disabled" } });
    reply = await exchange(handler, "GET", `/api/workbenches/tasks?workbenchId=${SHORT}&botId=bot-a`);
    expect(reply.body.tasks.script).toMatchObject({ ok: false, code: "workbench_disabled" });
    expectPolicyResolves(runtime, binding110, "update-one");
    reply = await exchange(handler, "PUT", "/api/workbenches/prefs", { workbenchId: SHORT, enabled: true });
    expect(reply).toMatchObject({ status: 200, body: { enabled: { [SHORT]: true } } });

    // Higher-version update: new tasks use 1.2.0; both earlier frozen bindings remain valid.
    installed = await installViaApi(handler, SHORT, "1.2.0");
    expect(installed).toMatchObject({ status: 200, body: { ok: true, version: "1.2.0", idempotent: false } });
    const stateV120 = diskState(dir);
    const record120 = stateV120.workbenches[SHORT].versions["1.2.0"];
    expect(stateV120.workbenches[SHORT].active).toBe("1.2.0");
    const raw120 = readFileSync(blobPath(dir, record120.rawSha256));
    expect(readFileSync(blobPath(dir, record110.rawSha256)).equals(raw110)).toBe(true);
    const binding120 = await launch(handler, bots, "1.2.0");
    expectPolicyResolves(runtime, binding120, "update-two");
    expectPolicyResolves(runtime, binding110, "update-one");
    expectPolicyResolves(runtime, oldBuiltinBinding);
    // While 1.2.0 is active, /install cannot move to the older installed 1.1.0: only rollback may.
    reply = await installViaApi(handler, SHORT, "1.1.0");
    expect(reply).toMatchObject({ status: 409, body: { code: "downgrade_not_allowed" } });
    expect(diskState(dir).workbenches[SHORT].active).toBe("1.2.0");

    // Rollback to 1.1.0: active changes, the old 1.2.0 binding still resolves its own release.
    let rolledBack = await exchange(handler, "POST", "/api/workbenches/rollback", { id: SHORT, version: "1.1.0" });
    expect(rolledBack).toMatchObject({ status: 200, body: { ok: true, id: SHORT, version: "1.1.0" } });
    expect(diskState(dir).workbenches[SHORT].active).toBe("1.1.0");
    root = await exchange(handler, "GET", "/api/workbenches");
    expect(root.body.workbenches[0].manifest).toMatchObject({ version: "1.1.0", name: "update-one studio" });
    expectPolicyResolves(runtime, binding120, "update-two");
    expectPolicyResolves(runtime, binding110, "update-one");
    // Repeating the active version after rollback is an idempotent success.
    reply = await installViaApi(handler, SHORT, "1.1.0");
    expect(reply).toMatchObject({ status: 200, body: { ok: true, idempotent: true } });

    // Built-in baseline rollback is always available and does not delete installed blobs.
    rolledBack = await exchange(handler, "POST", "/api/workbenches/rollback", { id: SHORT, version: "1.0.0" });
    expect(rolledBack).toMatchObject({ status: 200, body: { ok: true, id: SHORT, version: "1.0.0" } });
    expect(diskState(dir).workbenches[SHORT].active).toBeNull();
    root = await exchange(handler, "GET", "/api/workbenches");
    expect(root.body.workbenches[0]).toMatchObject({ origin: "builtin", manifest: { version: "1.0.0", name: builtinManifest.name } });
    expect(readFileSync(blobPath(dir, record110.rawSha256)).equals(raw110)).toBe(true);
    expect(readFileSync(blobPath(dir, record120.rawSha256)).equals(raw120)).toBe(true);
    expectPolicyResolves(runtime, binding120, "update-two");
    expectPolicyResolves(runtime, binding110, "update-one");
    expectPolicyResolves(runtime, oldBuiltinBinding);
    // A launch at builtin active reuses the old builtin-bound task; no silent rebind of 1.1/1.2 tasks.
    const launchesBefore = bots[0].tasks.length;
    const reused = await exchange(handler, "POST", "/api/workbenches/tasks", { workbenchId: SHORT, taskId: "script", botId: "bot-a" });
    expect(reused.status).toBe(200);
    expect(bots[0].tasks).toHaveLength(launchesBefore);
    expect(bots[0].tasks.find((task: any) => task.threadId === reused.body.threadId).workbench.workbenchVersion).toBe("1.0.0");
    expectPolicyResolves(runtime, binding120, "update-two");
    expectPolicyResolves(runtime, binding110, "update-one");

    // Re-installing an already verified higher version reactivates it without rewriting its blob.
    installed = await installViaApi(handler, SHORT, "1.2.0");
    expect(installed).toMatchObject({ status: 200, body: { ok: true, id: SHORT, version: "1.2.0", idempotent: false } });
    expect(diskState(dir).workbenches[SHORT].active).toBe("1.2.0");
    root = await exchange(handler, "GET", "/api/workbenches");
    expect(root.body.workbenches[0]).toMatchObject({ origin: "market", manifest: { version: "1.2.0", name: "update-two studio" } });
    expect(readFileSync(blobPath(dir, record110.rawSha256)).equals(raw110)).toBe(true);
    expect(readFileSync(blobPath(dir, record120.rawSha256)).equals(raw120)).toBe(true);
    expectPolicyResolves(runtime, binding110, "update-one");
    expectPolicyResolves(runtime, binding120, "update-two");

    // Market-only official ID: install, update, rollback with no built-in baseline and no deletion.
    installed = await installViaApi(handler, STORY, "1.0.0");
    expect(installed).toMatchObject({ status: 200, body: { ok: true, version: "1.0.0" } });
    root = await exchange(handler, "GET", "/api/workbenches");
    expect(root.body.workbenches.map((entry: any) => entry.manifest.id)).toEqual([SHORT, STORY]);
    expect(root.body.workbenches[1]).toMatchObject({ origin: "market", manifest: { id: STORY, version: "1.0.0", name: "story-one studio" } });
    expect(runtime.catalog.resolveBound(STORY, "1.0.0")).toMatchObject({ ok: true, workbench: { version: "1.0.0", name: "story-one studio" } });
    installed = await installViaApi(handler, STORY, "1.1.0");
    expect(installed).toMatchObject({ status: 200, body: { ok: true, version: "1.1.0" } });
    expect(runtime.catalog.resolve(STORY)).toMatchObject({ ok: true, workbench: { version: "1.1.0", name: "story-two studio" } });
    rolledBack = await exchange(handler, "POST", "/api/workbenches/rollback", { id: STORY, version: "1.0.0" });
    expect(rolledBack).toMatchObject({ status: 200, body: { ok: true, version: "1.0.0" } });
    expect(runtime.catalog.resolve(STORY)).toMatchObject({ ok: true, workbench: { version: "1.0.0", name: "story-one studio" } });
    expect(runtime.catalog.resolveBound(STORY, "1.1.0")).toMatchObject({ ok: true, workbench: { version: "1.1.0", name: "story-two studio" } });
    expect((await exchange(handler, "POST", "/api/workbenches/rollback", { id: STORY, version: "1.0.0" })).body.idempotent).toBe(true);
    expect((await exchange(handler, "POST", "/api/workbenches/rollback", { id: STORY, version: "9.9.9" })).body.code).toBe("version_not_installed");
  });
});

describe("signed workbench market: rejection and fail-closed behavior", () => {
  it("reports unconfigured trust or market URL without inventing a default key or installing", async () => {
    for (const env of [
      { [WORKBENCH_TRUSTED_KEYS_ENV]: undefined },
      { [WORKBENCH_TRUSTED_KEYS_ENV]: "{}" },
      { [WORKBENCH_MARKET_URL_ENV]: undefined },
      { [WORKBENCH_TRUSTED_KEYS_ENV]: "not-json" },
      { [WORKBENCH_MARKET_URL_ENV]: "http://example.invalid/market/" },
    ]) {
      const dir = dataDir();
      const runtime = runtimeAt(dir, env);
      expect(runtime.marketConfigured).toBe(false);
      const { handler } = harness(runtime, dir);
      const market = await exchange(handler, "GET", "/api/workbenches/market");
      expect(market).toMatchObject({ status: 503, body: { code: "market_unavailable" } });
      const installed = await installViaApi(handler, SHORT, "1.1.0");
      expect(installed).toMatchObject({ status: 503, body: { code: "market_unavailable" } });
      expect(existsSync(join(dir, "workbenches"))).toBe(false);
      expectNoLeak(market.body, dir);
      // Built-ins remain available when no signed blob is installed.
      expect(runtime.catalog.resolve(SHORT)).toMatchObject({ ok: true, workbench: { version: "1.0.0" } });
    }
  });

  it("rejects tampered bytes, signature, key id, unknown fields, mismatched manifest id/version and malformed manifests", async () => {
    const dir = dataDir();
    const runtime = runtimeAt(dir);
    const { handler } = harness(runtime, dir);
    const good = signedRaw({ id: SHORT, version: "1.3.0", marker: "good-130" });

    // Byte changed but index still advertises the original hash.
    overrides.set(workbenchReleasePath(SHORT, "1.3.0", good.rawSha256), { body: Buffer.from(good.bytes).fill(0x20, 0, 1) });
    overrideIndex(withEntry(good));
    let reply = await installViaApi(handler, SHORT, "1.3.0");
    expect(reply).toMatchObject({ status: 422, body: { code: "release_invalid" } });
    expectNoLeak(reply.body, dir);
    overrides.clear();

    // Signature corrupted, but the index and raw hash match the corrupted bytes.
    const badSig = tamperSignature(good.bytes);
    const badSigInfo = { ...good, bytes: badSig, rawSha256: sha256Hex(badSig) } as SignedWorkbenchRelease;
    overrideIndex(withEntry(badSigInfo));
    overrideEntry(badSigInfo);
    reply = await installViaApi(handler, SHORT, "1.3.0");
    expect(reply).toMatchObject({ status: 422, body: { code: "release_invalid" } });
    overrides.clear();

    // A valid signature made by the real test key, but under an unknown key id.
    const unknownKeyEnvelope = JSON.parse(Buffer.from(good.bytes).toString("utf8")) as WorkbenchReleaseEnvelope;
    unknownKeyEnvelope.signature.keyId = "unknown-key";
    const unknownKeyRaw = Buffer.from(canonical(unknownKeyEnvelope), "utf8");
    const unknownKeyInfo = { ...good, bytes: unknownKeyRaw, rawSha256: sha256Hex(unknownKeyRaw) } as SignedWorkbenchRelease;
    overrideIndex(withEntry(unknownKeyInfo));
    overrideEntry(unknownKeyInfo);
    reply = await installViaApi(handler, SHORT, "1.3.0");
    expect(reply).toMatchObject({ status: 422, body: { code: "release_invalid" } });
    overrides.clear();

    // Unknown envelope field.
    const extraEnvelope = JSON.parse(Buffer.from(good.bytes).toString("utf8"));
    extraEnvelope.extra = "not allowed";
    const extraRaw = Buffer.from(canonical(extraEnvelope), "utf8");
    const extraInfo = { ...good, bytes: extraRaw, rawSha256: sha256Hex(extraRaw) } as SignedWorkbenchRelease;
    overrideIndex(withEntry(extraInfo));
    overrideEntry(extraInfo);
    reply = await installViaApi(handler, SHORT, "1.3.0");
    expect(reply).toMatchObject({ status: 422, body: { code: "release_invalid" } });
    overrides.clear();

    // Unknown manifest field, correctly re-signed: signature/digest are valid, contract rejects the manifest.
    const payload = createWorkbenchReleasePayload(manifestFor(SHORT, "1.3.0", "bad-manifest"));
    (payload.manifest as unknown as Record<string, unknown>).script = "alert(1)";
    const badManifestRaw = resignPayload(payload);
    const badManifestInfo = { ...good, bytes: badManifestRaw, rawSha256: sha256Hex(badManifestRaw) } as SignedWorkbenchRelease;
    overrideIndex(withEntry(badManifestInfo));
    overrideEntry(badManifestInfo);
    reply = await installViaApi(handler, SHORT, "1.3.0");
    expect(reply).toMatchObject({ status: 422, body: { code: "release_invalid" } });
    overrides.clear();
    expect((await runtime.store.install(badManifestRaw, { id: SHORT, version: "1.3.0" })).ok).toBe(false);

    // Signed valid release but request/store expects another id or version.
    const wrongId = await runtime.store.install(Buffer.from(good.bytes), { id: STORY, version: "1.3.0" });
    expect(wrongId).toMatchObject({ ok: false, code: "release_invalid" });
    const wrongVersion = await runtime.store.install(Buffer.from(good.bytes), { id: SHORT, version: "1.3.1" });
    expect(wrongVersion).toMatchObject({ ok: false, code: "release_invalid" });
    const emptyStore = runtime.store.snapshot();
    expect(emptyStore.ok).toBe(true);
    if (emptyStore.ok) expect(emptyStore.snapshot.byId.size).toBe(0);
    expect(runtime.catalog.resolve(SHORT)).toMatchObject({ ok: true, workbench: { version: "1.0.0" } });
    expect(existsSync(join(dir, "workbenches", "state.json"))).toBe(false);
  });

  it("rejects index path traversal, arbitrary URLs, unknown fields, duplicates, oversize and hash/size mismatches", async () => {
    const dir = dataDir();
    const runtime = runtimeAt(dir);
    const { handler } = harness(runtime, dir);
    const view = async () => exchange(handler, "GET", "/api/workbenches/market");

    const badIndexes: unknown[] = [];
    const traversal = JSON.parse(JSON.stringify(originalIndexBody));
    traversal.items[0].versions[0].path = "/files/workbenches/../../secret.json";
    badIndexes.push(traversal);
    const absolute = JSON.parse(JSON.stringify(originalIndexBody));
    absolute.items[0].versions[0].path = "https://evil.invalid/files/workbenches/x.json";
    badIndexes.push(absolute);
    const unknownTop = JSON.parse(JSON.stringify(originalIndexBody));
    unknownTop.extra = true;
    badIndexes.push(unknownTop);
    const unknownItem = JSON.parse(JSON.stringify(originalIndexBody));
    unknownItem.items[0].script = "x";
    badIndexes.push(unknownItem);
    const duplicate = JSON.parse(JSON.stringify(originalIndexBody));
    duplicate.items.push(JSON.parse(JSON.stringify(duplicate.items[0])));
    badIndexes.push(duplicate);
    const badBytes = JSON.parse(JSON.stringify(originalIndexBody));
    badBytes.items[0].versions[0].bytes = WORKBENCH_RELEASE_MAX_BYTES + 1;
    badIndexes.push(badBytes);
    for (const bad of badIndexes) {
      overrides.set(INDEX_PATH, { body: Buffer.from(canonical(bad)) });
      const reply = await view();
      expect(reply).toMatchObject({ status: 502, body: { code: "market_invalid" } });
      expectNoLeak(reply.body, dir);
    }
    // Malformed JSON and an oversized index body are also rejected as a bad index.
    overrides.set(INDEX_PATH, { body: Buffer.from("{not json") });
    expect(await view()).toMatchObject({ status: 502, body: { code: "market_invalid" } });
    overrides.set(INDEX_PATH, { body: Buffer.alloc(256 * 1024 + 1, 0x20) });
    expect(await view()).toMatchObject({ status: 502, body: { code: "market_invalid" } });
    overrides.clear();

    // Index declares fewer bytes than the real artifact: channel hash/byte check refuses before storage.
    const fewer = JSON.parse(JSON.stringify(originalIndexBody));
    fewer.items[0].versions[0].bytes -= 1;
    overrideIndex(fewer);
    expect(await installViaApi(handler, SHORT, "1.1.0")).toMatchObject({ status: 422, body: { code: "release_invalid" } });
    overrides.clear();

    // Valid index shape pointing at a 512 KiB + 1 byte response: the download cap refuses it.
    const oversize = JSON.parse(JSON.stringify(originalIndexBody));
    const oversizeHash = "a".repeat(64);
    oversize.items[0].versions.push({
      version: "1.9.0", rawSha256: oversizeHash, bytes: 10,
      path: workbenchReleasePath(SHORT, "1.9.0", oversizeHash),
    });
    overrideIndex(oversize);
    overrides.set(workbenchReleasePath(SHORT, "1.9.0", oversizeHash), { body: Buffer.alloc(WORKBENCH_RELEASE_MAX_BYTES + 1, 0x20) });
    expect(await installViaApi(handler, SHORT, "1.9.0")).toMatchObject({ status: 422, body: { code: "release_invalid" } });

    // Request paths are ids/semver only; traversal or arbitrary URLs never reach the network.
    overrides.clear();
    for (const bad of [
      { id: "../../etc/passwd", version: "1.1.0" }, { id: SHORT, version: "latest" },
      { id: "https://evil.invalid/x", version: "1.1.0" }, { id: SHORT, version: "1.1.0", path: "/etc/passwd" },
    ]) {
      const reply = await exchange(handler, "POST", "/api/workbenches/install", bad);
      expect(reply).toMatchObject({ status: 400, body: { code: "bad_request" } });
    }
    expect(await installViaApi(handler, "official-not-listed", "1.0.0")).toMatchObject({ status: 404, body: { code: "release_not_found" } });
    expect(await installViaApi(handler, SHORT, "9.9.9")).toMatchObject({ status: 404, body: { code: "release_not_found" } });
    const untouched = runtime.store.snapshot();
    expect(untouched.ok).toBe(true);
    if (untouched.ok) expect(untouched.snapshot.byId.size).toBe(0);
  });

  it("rejects same-version different content, built-in overwrite and downgrade without changing active bytes", async () => {
    const dir = dataDir();
    const runtime = runtimeAt(dir);
    const { handler } = harness(runtime, dir);
    expect(await installViaApi(handler, SHORT, "1.1.0")).toMatchObject({ status: 200 });
    expect(await installViaApi(handler, SHORT, "1.2.0")).toMatchObject({ status: 200 });
    const before = diskState(dir);
    const activeBefore = readFileSync(join(dir, "workbenches", "state.json"));
    const blobBefore = readFileSync(blobPath(dir, before.workbenches[SHORT].versions["1.2.0"].rawSha256));

    // Same id/version 1.1.0, different manifest text => different payload digest.
    const altered110 = signedRaw({ id: SHORT, version: "1.1.0", marker: "altered-same-version" });
    overrideIndex(withEntry(altered110, { replace: true }));
    overrideEntry(altered110);
    let reply = await installViaApi(handler, SHORT, "1.1.0");
    expect(reply).toMatchObject({ status: 409, body: { code: "version_conflict" } });
    overrides.clear();
    // Direct store call with same version as active but altered content.
    const direct = await runtime.store.install(Buffer.from(altered110.bytes), { id: SHORT, version: "1.1.0" });
    expect(direct).toMatchObject({ ok: false, code: "version_conflict" });

    // Try same-active-version replacement through the store for an active 1.2.0 first installed baseline.
    const dir2 = dataDir();
    const runtime2 = runtimeAt(dir2);
    const { handler: handler2 } = harness(runtime2, dir2);
    expect(await installViaApi(handler2, SHORT, "1.1.0")).toMatchObject({ status: 200 });
    const active110 = signedRaw({ id: SHORT, version: "1.1.0", marker: "altered-active" });
    const state110Before = readFileSync(join(dir2, "workbenches", "state.json"));
    const directConflict = await runtime2.store.install(Buffer.from(active110.bytes), { id: SHORT, version: "1.1.0" });
    expect(directConflict).toMatchObject({ ok: false, code: "version_conflict" });
    expect(readFileSync(join(dir2, "workbenches", "state.json")).equals(state110Before)).toBe(true);

    // Bundled built-in version cannot be overwritten or shadowed by a same-version signed blob.
    const signedBuiltin = signWorkbenchRelease({ manifest: builtinManifest, facts: FACTS, privateKey, keyId: KEY_ID });
    const builtinOverwrite = await runtime.store.install(Buffer.from(signedBuiltin.bytes), { id: SHORT, version: "1.0.0" });
    expect(builtinOverwrite).toMatchObject({ ok: false, code: "version_conflict" });
    expect((await runtime.store.install(Buffer.from(signedBuiltin.bytes), { id: SHORT, version: "0.9.9" })).ok).toBe(false);

    // Downgrade through /install is refused; rollback is the only route to an older version.
    overrideIndex(originalIndexBody);
    reply = await installViaApi(handler, SHORT, "1.1.0");
    expect(reply).toMatchObject({ status: 409, body: { code: "downgrade_not_allowed" } });
    expect(readFileSync(join(dir, "workbenches", "state.json")).equals(activeBefore)).toBe(true);
    expect(readFileSync(blobPath(dir, before.workbenches[SHORT].versions["1.2.0"].rawSha256)).equals(blobBefore)).toBe(true);
    // Rollback cannot move "up" through the rollback endpoint.
    expect(await exchange(handler, "POST", "/api/workbenches/rollback", { id: SHORT, version: "1.2.0" })).toMatchObject({ status: 200, body: { idempotent: true } });
    expect(await exchange(handler, "POST", "/api/workbenches/rollback", { id: SHORT, version: "9.9.9" })).toMatchObject({ status: 404, body: { code: "version_not_installed" } });
    expect(await exchange(handler, "POST", "/api/workbenches/rollback", { id: "unknown-workbench", version: "1.0.0" })).toMatchObject({ status: 404, body: { code: "version_not_installed" } });
  });

  it("handles non-2xx, redirects and timeouts without changing installed state", async () => {
    const dir = dataDir();
    const runtime = runtimeAt(dir, {}, 40);
    const { handler } = harness(runtime, dir);
    expect(await installViaApi(handler, SHORT, "1.1.0")).toMatchObject({ status: 200 });
    const before = readFileSync(join(dir, "workbenches", "state.json"));
    for (const override of [{ status: 500, body: Buffer.from("error") }, { status: 302, body: Buffer.from("") }, { status: 200, body: Buffer.from("not-json") }]) {
      overrides.set(INDEX_PATH, override);
      const reply = await exchange(handler, "GET", "/api/workbenches/market");
      expect([502, 503]).toContain(reply.status);
      expect(["market_unavailable", "market_invalid"]).toContain(reply.body.code);
      expectNoLeak(reply.body, dir);
    }
    overrides.clear();
    overrides.set(INDEX_PATH, { delayMs: 150, body: originalIndex });
    const timedOut = await exchange(handler, "GET", "/api/workbenches/market");
    expect(timedOut).toMatchObject({ status: 503, body: { code: "market_unavailable" } });
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 180));
    expect(readFileSync(join(dir, "workbenches", "state.json")).equals(before)).toBe(true);
    expect(runtime.catalog.resolve(SHORT)).toMatchObject({ ok: true, workbench: { version: "1.1.0" } });
  });
});

describe("signed workbench market: local storage integrity and interrupted writes", () => {
  it("ignores leftover temp files, then accepts an update without touching old blobs", async () => {
    const dir = dataDir();
    const first = runtimeAt(dir);
    const { handler } = harness(first, dir);
    expect(await installViaApi(handler, SHORT, "1.1.0")).toMatchObject({ status: 200 });
    const record110 = diskState(dir).workbenches[SHORT].versions["1.1.0"];
    const oldBlob = readFileSync(blobPath(dir, record110.rawSha256));
    const workbenchDir = join(dir, "workbenches");
    // Simulate a crash midway through state or blob writes: only .tmp files were left behind.
    writeFileSync(join(workbenchDir, "state.json.4242.00000000-0000-4000-8000-000000000000.tmp"), '{"format":"partial');
    writeFileSync(join(workbenchDir, "blobs", `${record110.rawSha256}.json.4242.00000000-0000-4000-8000-000000000001.tmp`), "partial");
    // Simulate a hard crash after the 1.2.0 blob was renamed into blobs/ but before state.json was
    // atomically replaced. The durable pending intent explains the unreferenced bytes; they are
    // never active or usable as a bound version, while the previous 1.1.0 stays healthy.
    const interrupted = signedRaw({ id: SHORT, version: "1.2.0", marker: "update-two" });
    writeFileSync(join(workbenchDir, `${interrupted.rawSha256}.pending.json`), JSON.stringify({
      format: "mengbot.workbench.pending", formatVersion: 1,
      id: SHORT, version: "1.2.0", rawSha256: interrupted.rawSha256,
    }));
    writeFileSync(blobPath(dir, interrupted.rawSha256), interrupted.bytes);
    const reopened = runtimeAt(dir);
    const { handler: handler2 } = harness(reopened, dir);
    expect((await exchange(handler2, "GET", "/api/workbenches")).body.workbenches[0].manifest.version).toBe("1.1.0");
    expect(reopened.catalog.resolveBound(SHORT, "1.2.0").ok).toBe(false);
    expect(diskState(dir).workbenches[SHORT].active).toBe("1.1.0");
    expect(await installViaApi(handler2, SHORT, "1.2.0")).toMatchObject({ status: 200 });
    expect((await exchange(handler2, "GET", "/api/workbenches")).body.workbenches[0].manifest.version).toBe("1.2.0");
    expect(readFileSync(blobPath(dir, record110.rawSha256)).equals(oldBlob)).toBe(true);
    expect(existsSync(join(workbenchDir, `${interrupted.rawSha256}.pending.json`))).toBe(false);
  });

  it("keeps built-ins available when installed state is structurally corrupt, and isolates a corrupt old blob", async () => {
    // Structurally corrupt state: only the installed store is invalid; bundled catalog stays usable.
    let dir = dataDir();
    let runtime = runtimeAt(dir);
    let { handler } = harness(runtime, dir);
    expect(await installViaApi(handler, SHORT, "1.1.0")).toMatchObject({ status: 200 });
    const record = diskState(dir).workbenches[SHORT].versions["1.1.0"];
    const blobBefore = readFileSync(blobPath(dir, record.rawSha256));
    const statePath = join(dir, "workbenches", "state.json");
    writeFileSync(statePath, '{"format":"mengbot.workbench.state","formatVersion":1,"workbenches":');
    let reply = await exchange(handler, "GET", "/api/workbenches");
    expect(reply.status).toBe(200);
    expect(reply.body.workbenches[0]).toMatchObject({ origin: "builtin", manifest: { version: "1.0.0", name: builtinManifest.name } });
    expectNoLeak(reply.body, dir);
    expect((await exchange(handler, "GET", "/api/workbenches/market")).status).toBe(503);
    expect((await exchange(handler, "GET", "/api/workbenches/market")).body.code).toBe("store_invalid");
    expect(runtime.catalog.resolve(SHORT)).toMatchObject({ ok: true, workbench: { version: "1.0.0", name: builtinManifest.name } });
    expect(runtime.catalog.resolveBound(SHORT, "1.0.0").ok).toBe(true);
    expect(runtime.catalog.resolveBound(SHORT, "1.1.0").ok).toBe(false);
    expect(await installViaApi(handler, SHORT, "1.2.0")).toMatchObject({ status: 503, body: { code: "store_invalid" } });
    expect(readFileSync(blobPath(dir, record.rawSha256)).equals(blobBefore)).toBe(true);
    expect((await exchange(handler, "POST", "/api/workbenches/rollback", { id: SHORT, version: "1.0.0" })).status).toBe(503);
    expect((await exchange(handler, "POST", "/api/workbenches/activate", { id: SHORT, version: "1.1.0" })).status).toBe(503);

    // Corrupt an older installed blob after an update: only that old version is isolated.
    dir = dataDir();
    runtime = runtimeAt(dir);
    const healthy = harness(runtime, dir);
    handler = healthy.handler;
    expect(await installViaApi(handler, SHORT, "1.1.0")).toMatchObject({ status: 200 });
    const rec110 = diskState(dir).workbenches[SHORT].versions["1.1.0"];
    expect(await installViaApi(handler, SHORT, "1.2.0")).toMatchObject({ status: 200 });
    const binding120 = await launch(handler, healthy.bots, "1.2.0");
    const stateBefore = readFileSync(join(dir, "workbenches", "state.json"));
    const oldPath = blobPath(dir, rec110.rawSha256);
    const oldBytes = readFileSync(oldPath);
    writeFileSync(oldPath, Buffer.concat([oldBytes, Buffer.from(" ")]));
    const corrupted = readFileSync(oldPath);
    const reopened = runtimeAt(dir);
    const { handler: handler2 } = harness(reopened, dir);
    reply = await exchange(handler2, "GET", "/api/workbenches");
    expect(reply.status).toBe(200);
    expect(reply.body.workbenches[0].manifest).toMatchObject({ version: "1.2.0", name: "update-two studio" });
    expect(reopened.catalog.resolveBound(SHORT, "1.1.0").ok).toBe(false);
    expect(reopened.catalog.resolveBound(SHORT, "1.2.0")).toMatchObject({ ok: true, workbench: { version: "1.2.0", name: "update-two studio" } });
    expect(await exchange(handler2, "POST", "/api/workbenches/rollback", { id: SHORT, version: "1.1.0" })).toMatchObject({ status: 422, body: { code: "installed_version_invalid" } });
    expect(await exchange(handler2, "POST", "/api/workbenches/activate", { id: SHORT, version: "1.1.0" })).toMatchObject({ status: 422, body: { code: "installed_version_invalid" } });
    expect(readFileSync(join(dir, "workbenches", "state.json")).equals(stateBefore)).toBe(true);
    expect(readFileSync(oldPath).equals(corrupted)).toBe(true);
    // A different healthy version can still be installed and rolled back while the bad record remains isolated.
    const fresh = signedRaw({ id: SHORT, version: "1.3.0", marker: "healthy-130" });
    overrideIndex(withEntry(fresh));
    overrideEntry(fresh);
    expect(await installViaApi(handler2, SHORT, "1.3.0")).toMatchObject({ status: 200 });
    expect(diskState(dir).workbenches[SHORT].active).toBe("1.3.0");
    expect(diskState(dir).workbenches[SHORT].versions["1.1.0"]).toEqual(rec110);
    expect(readFileSync(oldPath).equals(corrupted)).toBe(true);
    overrides.clear();
    expect(await exchange(handler2, "POST", "/api/workbenches/rollback", { id: SHORT, version: "1.2.0" })).toMatchObject({ status: 200, body: { ok: true, version: "1.2.0" } });
    expectPolicyResolves(reopened, binding120, "update-two");

    // Orphan final blob is a structural store error, but never disables built-ins.
    dir = dataDir();
    runtime = runtimeAt(dir);
    ({ handler } = harness(runtime, dir));
    expect(await installViaApi(handler, SHORT, "1.1.0")).toMatchObject({ status: 200 });
    const installedRec = diskState(dir).workbenches[SHORT].versions["1.1.0"];
    const orphanName = `${sha256Hex(Buffer.from("orphan"))}.json`;
    const orphanPath = join(dir, "workbenches", "blobs", orphanName);
    copyFileSync(blobPath(dir, installedRec.rawSha256), orphanPath);
    reply = await exchange(handler, "GET", "/api/workbenches");
    expect(reply.status).toBe(200);
    expect(reply.body.workbenches[0]).toMatchObject({ origin: "builtin", manifest: { version: "1.0.0" } });
    expect((await exchange(handler, "GET", "/api/workbenches/market")).status).toBe(503);
    expect(runtimeAt(dir).catalog.resolveBound(SHORT, "1.1.0").ok).toBe(false);
    unlinkSync(orphanPath);
    expect(runtimeAt(dir).catalog.resolve(SHORT)).toMatchObject({ ok: true, workbench: { version: "1.1.0" } });
    // An unexpected directory (even with a hash-like name) is rejected.
    mkdirSync(join(dir, "workbenches", "blobs", `${"b".repeat(64)}.json`));
    expect(runtimeAt(dir).store.snapshot()).toMatchObject({ ok: false, code: "store_invalid" });
  });
});

describe("installed-workbench fault isolation, recovery and pending cleanup", () => {
  it("keeps built-ins active across baseline upgrades, preserves compatible old bound releases, and fails closed on equal-version ambiguity", async () => {
    const dir = dataDir();
    const initial = runtimeAt(dir);
    const installed999 = signedRaw({ id: SHORT, version: "9.9.9", marker: "installed-999" });
    expect(await initial.store.install(Buffer.from(installed999.bytes), { id: SHORT, version: "9.9.9" })).toMatchObject({ ok: true });
    const oldHarness = harness(initial, dir);
    const oldBinding = await launch(oldHarness.handler, oldHarness.bots, "9.9.9");
    expectPolicyResolves(initial, oldBinding, "installed-999");
    const stateBefore = readFileSync(join(dir, "workbenches", "state.json"));
    const blob999 = readFileSync(blobPath(dir, installed999.rawSha256));

    // Baseline reaches the same version with different content: built-in is active, legacy
    // version-only binding to that exact id+version is ambiguous and fails closed.
    const equalDifferent = runtimeWithBuiltins(dir, "0.1.36", [manifestFor(SHORT, "9.9.9", "bundled-999")]);
    let root = await exchange(harness(equalDifferent, dir).handler, "GET", "/api/workbenches");
    expect(root).toMatchObject({ status: 200, body: { workbenches: [{ origin: "builtin", manifest: { version: "9.9.9", name: "bundled-999 studio" } }] } });
    expect(equalDifferent.catalog.resolveBound(SHORT, "9.9.9").ok).toBe(false);
    expect(resolveWorkbenchTurnPolicy(oldBinding, equalDifferent.catalog, { engine: "claudeAgent", baseScope: undefined }).ok).toBe(false);
    expect(readFileSync(join(dir, "workbenches", "state.json")).equals(stateBefore)).toBe(true);
    expect(readFileSync(blobPath(dir, installed999.rawSha256)).equals(blob999)).toBe(true);

    // Equal version with byte-for-byte identical canonical content is not ambiguous.
    const equalSame = runtimeWithBuiltins(dir, "0.1.36", [manifestFor(SHORT, "9.9.9", "installed-999")]);
    root = await exchange(harness(equalSame, dir).handler, "GET", "/api/workbenches");
    expect(root.body.workbenches[0]).toMatchObject({ origin: "builtin", manifest: { version: "9.9.9", name: "installed-999 studio" } });
    expect(equalSame.catalog.resolveBound(SHORT, "9.9.9")).toMatchObject({ ok: true, workbench: { name: "installed-999 studio" } });
    expectPolicyResolves(equalSame, oldBinding, "installed-999");

    // New baseline is strictly higher: it is active for new tasks, while the verified old signed
    // release remains usable only through its frozen binding (not for new launches).
    const newer = runtimeWithBuiltins(dir, "0.1.36", [manifestFor(SHORT, "10.0.0", "bundled-1000")]);
    const newerHarness = harness(newer, dir);
    root = await exchange(newerHarness.handler, "GET", "/api/workbenches");
    expect(root.body.workbenches[0]).toMatchObject({ origin: "builtin", manifest: { version: "10.0.0", name: "bundled-1000 studio" } });
    expect(newer.catalog.resolveBound(SHORT, "9.9.9")).toMatchObject({ ok: true, workbench: { version: "9.9.9", name: "installed-999 studio" } });
    expectPolicyResolves(newer, oldBinding, "installed-999");
    const newBinding = await launch(newerHarness.handler, newerHarness.bots, "10.0.0");
    expectPolicyResolves(newer, newBinding, "bundled-1000");
    // A strictly higher signed update is still allowed over the new baseline.
    const update101 = signedRaw({ id: SHORT, version: "10.1.0", marker: "installed-1010" });
    expect(await newer.store.install(Buffer.from(update101.bytes), { id: SHORT, version: "10.1.0" })).toMatchObject({ ok: true });
    root = await exchange(newerHarness.handler, "GET", "/api/workbenches");
    expect(root.body.workbenches[0]).toMatchObject({ origin: "market", manifest: { version: "10.1.0", name: "installed-1010 studio" } });
    expectPolicyResolves(newer, oldBinding, "installed-999");
  });

  it("keeps built-ins usable when installed keys are missing or wrong, preserves data, and restores installed active when trust returns", async () => {
    const dir = dataDir();
    const runtime = runtimeAt(dir);
    const { handler, bots } = harness(runtime, dir);
    expect(await installViaApi(handler, SHORT, "1.1.0")).toMatchObject({ status: 200 });
    const binding110 = await launch(handler, bots, "1.1.0");
    const stateBefore = readFileSync(join(dir, "workbenches", "state.json"));
    const record = diskState(dir).workbenches[SHORT].versions["1.1.0"];
    const blobBefore = readFileSync(blobPath(dir, record.rawSha256));
    const other = generateKeyPairSync("ed25519");
    const wrongPem = other.publicKey.export({ type: "spki", format: "pem" }).toString();

    for (const env of [
      { [WORKBENCH_TRUSTED_KEYS_ENV]: undefined },
      { [WORKBENCH_TRUSTED_KEYS_ENV]: JSON.stringify({ [KEY_ID]: wrongPem }) },
      { [WORKBENCH_TRUSTED_KEYS_ENV]: "not-json" },
    ]) {
      const isolated = runtimeAt(dir, env);
      const view = harness(isolated, dir);
      const root = await exchange(view.handler, "GET", "/api/workbenches");
      expect(root).toMatchObject({ status: 200, body: { workbenches: [{ origin: "builtin", manifest: { version: "1.0.0", name: builtinManifest.name } }] } });
      expect(isolated.catalog.resolveBound(SHORT, "1.0.0").ok).toBe(true);
      expect(isolated.catalog.resolveBound(SHORT, "1.1.0").ok).toBe(false);
      expect(resolveWorkbenchTurnPolicy(binding110, isolated.catalog, { engine: "claudeAgent", baseScope: undefined }).ok).toBe(false);
      expect(readFileSync(join(dir, "workbenches", "state.json")).equals(stateBefore)).toBe(true);
      expect(readFileSync(blobPath(dir, record.rawSha256)).equals(blobBefore)).toBe(true);
      const market = await exchange(view.handler, "GET", "/api/workbenches/market");
      if (isolated.marketConfigured) {
        // With a valid but wrong trusted key the market can still browse via bundled data; the
        // installed record is visibly unusable, never active.
        expect(market.status).toBe(200);
        const item = market.body.workbenches.find((entry: any) => entry.id === SHORT);
        expect(item).toMatchObject({ activeSource: "builtin", activeVersion: "1.0.0" });
        expect(item.versions.find((entry: any) => entry.version === "1.1.0")).toMatchObject({ installed: true, usable: false, active: false });
      } else {
        expect(market).toMatchObject({ status: 503, body: { code: "market_unavailable" } });
      }
    }

    const restored = runtimeAt(dir);
    expect((await exchange(harness(restored, dir).handler, "GET", "/api/workbenches")).body.workbenches[0]).toMatchObject({
      origin: "market", manifest: { version: "1.1.0", name: "update-one studio" }, rawSha256: record.rawSha256,
    });
    expectPolicyResolves(restored, binding110, "update-one");
    expect(readFileSync(join(dir, "workbenches", "state.json")).equals(stateBefore)).toBe(true);
  });

  it("isolates a host-facts-incompatible installed version while another verified installed version stays active", async () => {
    const dir = dataDir();
    const oldHost = runtimeAt(dir);
    const incompatible = manifestFor(SHORT, "1.1.0", "incompatible-host");
    incompatible.host = ">=0.1.36 <0.2.0";
    const signedIncompatible = signWorkbenchRelease({ manifest: incompatible, facts: FACTS, privateKey, keyId: KEY_ID });
    expect(await oldHost.store.install(Buffer.from(signedIncompatible.bytes), { id: SHORT, version: "1.1.0" })).toMatchObject({ ok: true });
    const oldView = harness(oldHost, dir);
    expect(await installViaApi(oldView.handler, SHORT, "1.2.0")).toMatchObject({ status: 200 });
    const compatibleRecord = diskState(dir).workbenches[SHORT].versions["1.2.0"];
    const stateBefore = readFileSync(join(dir, "workbenches", "state.json"));

    // Same data on a newer host: 1.1.0's host range is no longer compatible; 1.2.0 still is.
    const newerHost = createWorkbenchRuntime({
      dataDir: dir, appVersion: "0.2.0", env: defaultEnv(),
      builtins: createOfficialWorkbenchRegistry(workbenchHostFacts("0.2.0"), officialWorkbenchCopy),
    });
    const view = harness(newerHost, dir);
    const root = await exchange(view.handler, "GET", "/api/workbenches");
    expect(root.body.workbenches[0]).toMatchObject({ origin: "market", manifest: { version: "1.2.0", name: "update-two studio" } });
    expect(newerHost.catalog.resolveBound(SHORT, "1.1.0").ok).toBe(false);
    expect(newerHost.catalog.resolveBound(SHORT, "1.2.0")).toMatchObject({ ok: true, workbench: { version: "1.2.0" } });
    const market = await exchange(view.handler, "GET", "/api/workbenches/market");
    const versions = market.body.workbenches.find((item: any) => item.id === SHORT).versions;
    expect(versions.find((entry: any) => entry.version === "1.1.0")).toMatchObject({ installed: true, usable: false, active: false });
    expect(versions.find((entry: any) => entry.version === "1.2.0")).toMatchObject({ installed: true, usable: true, active: true });
    expect(readFileSync(join(dir, "workbenches", "state.json")).equals(stateBefore)).toBe(true);
    expect(diskState(dir).workbenches[SHORT].versions["1.2.0"]).toEqual(compatibleRecord);
  });

  it("reset-installed atomically quarantines only workbenches, keeps unrelated data, and restores built-ins and future installs", async () => {
    const dir = dataDir();
    const runtime = runtimeAt(dir);
    const { handler, bots } = harness(runtime, dir);
    expect(await installViaApi(handler, SHORT, "1.1.0")).toMatchObject({ status: 200 });
    const binding110 = await launch(handler, bots, "1.1.0");
    const record = diskState(dir).workbenches[SHORT].versions["1.1.0"];
    const oldBlob = readFileSync(blobPath(dir, record.rawSha256));
    const statePath = join(dir, "workbenches", "state.json");
    const corruptState = Buffer.from('{"format":"mengbot.workbench.state","broken":');
    writeFileSync(statePath, corruptState);
    // Files outside DATA_DIR/workbenches are sentinels: reset must not touch them.
    const sentinels: Record<string, Buffer> = {
      "bots.json": Buffer.from('{"bots":["keep-me"]}\n'),
      "messages.sqlite": Buffer.from("message-data-sentinel"),
      "workbench-projects.json": Buffer.from('{"projects":["keep-me"]}\n'),
      "workbench-prefs.json": Buffer.from('{"version":1,"enabled":{"official-short-video":false}}\n'),
      "attachments/sentinel.bin": Buffer.from("attachment-sentinel"),
    };
    for (const [name, data] of Object.entries(sentinels)) {
      mkdirSync(dirname(join(dir, name)), { recursive: true });
      writeFileSync(join(dir, name), data);
    }

    // Non-admin cannot reset; corrupted bytes stay untouched.
    const denied = await exchange(handler, "POST", "/api/workbenches/reset-installed", undefined, { kind: "session", scopes: ["client"] });
    expect(denied).toMatchObject({ status: 403, body: { code: "admin_required" } });
    expect(readFileSync(statePath).equals(corruptState)).toBe(true);
    expect(readFileSync(join(dir, "bots.json")).equals(sentinels["bots.json"]!)).toBe(true);

    const reset = await exchange(handler, "POST", "/api/workbenches/reset-installed");
    expect(reset).toMatchObject({ status: 200, body: { ok: true, reset: true, backupCreated: true } });
    expectNoLeak(reset.body, dir);
    expect(JSON.stringify(reset.body)).not.toContain("quarantine");
    expect(existsSync(join(dir, "workbenches"))).toBe(false);
    const backups = readdirSync(dir).filter((name) => name.startsWith("workbenches.quarantine-"));
    expect(backups).toHaveLength(1);
    const backup = join(dir, backups[0]!);
    expect(readFileSync(join(backup, "state.json")).equals(corruptState)).toBe(true);
    expect(readFileSync(join(backup, "blobs", `${record.rawSha256}.json`)).equals(oldBlob)).toBe(true);
    for (const [name, data] of Object.entries(sentinels)) expect(readFileSync(join(dir, name)).equals(data)).toBe(true);

    // Current runtime (no restart) immediately sees built-ins and an empty installed store.
    let root = await exchange(handler, "GET", "/api/workbenches");
    expect(root.body.workbenches).toHaveLength(1);
    expect(root.body.workbenches[0]).toMatchObject({ origin: "builtin", manifest: { version: "1.0.0", name: builtinManifest.name } });
    expect(runtime.catalog.resolve(SHORT)).toMatchObject({ ok: true, workbench: { version: "1.0.0" } });
    expect(resolveWorkbenchTurnPolicy(binding110, runtime.catalog, { engine: "claudeAgent", baseScope: undefined }).ok).toBe(false);
    const market = await exchange(handler, "GET", "/api/workbenches/market");
    expect(market.status).toBe(200);
    expect(market.body.workbenches.find((item: any) => item.id === SHORT)).toMatchObject({
      installed: false, activeSource: "builtin", activeVersion: "1.0.0", builtinVersion: "1.0.0",
    });
    // Idempotent when there is nothing installed; no second backup is made.
    expect(await exchange(handler, "POST", "/api/workbenches/reset-installed")).toMatchObject({ status: 200, body: { ok: true, reset: false, backupCreated: false } });
    expect(readdirSync(dir).filter((name) => name.startsWith("workbenches.quarantine-"))).toHaveLength(1);
    // The same runtime accepts a fresh install; a fresh runtime on disk sees it too.
    expect(await installViaApi(handler, SHORT, "1.1.0")).toMatchObject({ status: 200 });
    root = await exchange(harness(runtimeAt(dir), dir).handler, "GET", "/api/workbenches");
    expect(root.body.workbenches[0]).toMatchObject({ origin: "market", manifest: { version: "1.1.0" } });
  });

  it("cleans stale pending intents for a re-signed same version with or without an old final blob", async () => {
    for (const leaveBlob of [false, true]) {
      const dir = dataDir();
      const runtime = runtimeAt(dir);
      const { handler } = harness(runtime, dir);
      expect(await installViaApi(handler, SHORT, "1.1.0")).toMatchObject({ status: 200 });
      const rec110 = diskState(dir).workbenches[SHORT].versions["1.1.0"];
      const old110 = readFileSync(blobPath(dir, rec110.rawSha256));
      const oldAttempt = signedRaw({ id: SHORT, version: "1.2.0", marker: "update-two" });
      const reSigned = signedRaw({ id: SHORT, version: "1.2.0", marker: "resigned-two" });
      expect(reSigned.rawSha256).not.toBe(oldAttempt.rawSha256);
      const workbenchDir = join(dir, "workbenches");
      const oldPending = join(workbenchDir, `${oldAttempt.rawSha256}.pending.json`);
      writeFileSync(oldPending, JSON.stringify({
        format: "mengbot.workbench.pending", formatVersion: 1,
        id: SHORT, version: "1.2.0", rawSha256: oldAttempt.rawSha256,
      }));
      if (leaveBlob) writeFileSync(blobPath(dir, oldAttempt.rawSha256), oldAttempt.bytes);
      const reopened = runtimeAt(dir);
      const view = harness(reopened, dir);
      expect((await exchange(view.handler, "GET", "/api/workbenches")).body.workbenches[0].manifest.version).toBe("1.1.0");
      expect(reopened.catalog.resolveBound(SHORT, "1.2.0").ok).toBe(false);

      overrideIndex(withEntry(reSigned, { replace: true }));
      overrideEntry(reSigned);
      expect(await installViaApi(view.handler, SHORT, "1.2.0")).toMatchObject({ status: 200, body: { ok: true, version: "1.2.0" } });
      overrides.clear();
      expect(existsSync(oldPending)).toBe(false);
      expect(existsSync(blobPath(dir, oldAttempt.rawSha256))).toBe(false);
      expect(readFileSync(blobPath(dir, rec110.rawSha256)).equals(old110)).toBe(true);
      const state = diskState(dir).workbenches[SHORT];
      expect(state.active).toBe("1.2.0");
      expect(Object.keys(state.versions).sort()).toEqual(["1.1.0", "1.2.0"]);
      expect(state.versions["1.2.0"].rawSha256).toBe(reSigned.rawSha256);

      const finalRuntime = runtimeAt(dir);
      const snap = finalRuntime.store.snapshot();
      expect(snap.ok).toBe(true);
      const root = await exchange(harness(finalRuntime, dir).handler, "GET", "/api/workbenches");
      expect(root.body.workbenches[0]).toMatchObject({ origin: "market", manifest: { version: "1.2.0", name: "resigned-two studio" } });
      expect(finalRuntime.catalog.resolveBound(SHORT, "1.1.0")).toMatchObject({ ok: true, workbench: { version: "1.1.0", name: "update-one studio" } });
    }
  });

  it("keeps pending with the blob when state write and blob unlink fail; removes both when cleanup succeeds", async () => {
    for (const rejectUnlink of [true, false]) {
      const dir = dataDir();
      let failStateWrite = false;
      let blockBlobUnlink = rejectUnlink;
      const signed110 = signedRaw({ id: SHORT, version: "1.1.0", marker: "update-one" });
      const signed120 = signedRaw({ id: SHORT, version: "1.2.0", marker: "update-two" });
      const store = storeWithFaults(dir, {
        beforeStateWrite: () => { if (failStateWrite) throw new Error("injected state write failure"); },
        unlink: (path) => {
          if (blockBlobUnlink && path.endsWith(`${signed120.rawSha256}.json`)) throw new Error("injected blob unlink failure");
          unlinkSync(path);
        },
      });
      expect(await store.install(Buffer.from(signed110.bytes), { id: SHORT, version: "1.1.0" })).toMatchObject({ ok: true });
      const stateBefore = readFileSync(join(dir, "workbenches", "state.json"));
      failStateWrite = true;
      const failed = await store.install(Buffer.from(signed120.bytes), { id: SHORT, version: "1.2.0" });
      expect(failed).toMatchObject({ ok: false, code: "store_unavailable", status: 503 });
      const pendingPath = join(dir, "workbenches", `${signed120.rawSha256}.pending.json`);
      const finalBlob = blobPath(dir, signed120.rawSha256);
      if (rejectUnlink) {
        expect(existsSync(pendingPath)).toBe(true);
        expect(existsSync(finalBlob)).toBe(true);
      } else {
        expect(existsSync(pendingPath)).toBe(false);
        expect(existsSync(finalBlob)).toBe(false);
      }
      expect(readFileSync(join(dir, "workbenches", "state.json")).equals(stateBefore)).toBe(true);
      // Either way the store stays structurally valid and the old active stays usable; partial bytes never activate.
      const healthy = runtimeAt(dir);
      const healthyView = harness(healthy, dir);
      expect((await exchange(healthyView.handler, "GET", "/api/workbenches")).body.workbenches[0].manifest.version).toBe("1.1.0");
      expect(healthy.catalog.resolveBound(SHORT, "1.2.0").ok).toBe(false);
      const snap = healthy.store.snapshot();
      expect(snap.ok).toBe(true);
      if (snap.ok) expect(snap.snapshot.byId.get(SHORT)?.versions.has("1.2.0")).toBe(false);

      failStateWrite = false;
      blockBlobUnlink = false;
      expect(await store.install(Buffer.from(signed120.bytes), { id: SHORT, version: "1.2.0" })).toMatchObject({ ok: true });
      expect(existsSync(pendingPath)).toBe(false);
      expect(existsSync(finalBlob)).toBe(true);
      const restarted = runtimeAt(dir);
      const root = await exchange(harness(restarted, dir).handler, "GET", "/api/workbenches");
      expect(root.body.workbenches[0]).toMatchObject({ origin: "market", manifest: { version: "1.2.0", name: "update-two studio" } });
    }
  });

  it("activates a verified higher installed version offline, including recovery from a corrupt active blob, but never uses activate as rollback", async () => {
    const dir = dataDir();
    const runtime = runtimeAt(dir);
    const { handler } = harness(runtime, dir);
    expect(await installViaApi(handler, SHORT, "1.1.0")).toMatchObject({ status: 200 });
    expect(await installViaApi(handler, SHORT, "1.2.0")).toMatchObject({ status: 200 });
    expect(await exchange(handler, "POST", "/api/workbenches/rollback", { id: SHORT, version: "1.1.0" })).toMatchObject({ status: 200 });

    // No market URL/keys on this runtime: activation is purely local and needs no network.
    const offline = runtimeAt(dir, { [WORKBENCH_MARKET_URL_ENV]: undefined });
    expect(offline.marketConfigured).toBe(false);
    const offlineView = harness(offline, dir);
    expect((await exchange(offlineView.handler, "GET", "/api/workbenches")).body.workbenches[0].manifest.version).toBe("1.1.0");
    expect(await exchange(offlineView.handler, "POST", "/api/workbenches/activate", { id: SHORT, version: "1.2.0" }, { kind: "session", scopes: ["client"] })).toMatchObject({ status: 403, body: { code: "admin_required" } });
    expect(await exchange(offlineView.handler, "POST", "/api/workbenches/activate", { id: SHORT, version: "1.2.0", extra: true })).toMatchObject({ status: 400, body: { code: "bad_request" } });
    expect(await exchange(offlineView.handler, "POST", "/api/workbenches/activate", { id: SHORT, version: "1.2.0" })).toMatchObject({ status: 200, body: { ok: true, id: SHORT, version: "1.2.0", idempotent: false } });
    expect(diskState(dir).workbenches[SHORT].active).toBe("1.2.0");
    let root = await exchange(offlineView.handler, "GET", "/api/workbenches");
    expect(root.body.workbenches[0]).toMatchObject({ origin: "market", manifest: { version: "1.2.0", name: "update-two studio" } });
    expect(await exchange(offlineView.handler, "POST", "/api/workbenches/activate", { id: SHORT, version: "1.2.0" })).toMatchObject({ status: 200, body: { idempotent: true } });
    expect(await exchange(offlineView.handler, "POST", "/api/workbenches/activate", { id: SHORT, version: "1.1.0" })).toMatchObject({ status: 409, body: { code: "rollback_not_allowed" } });
    expect(await exchange(offlineView.handler, "POST", "/api/workbenches/rollback", { id: SHORT, version: "1.1.0" })).toMatchObject({ status: 200 });
    expect(await exchange(offlineView.handler, "POST", "/api/workbenches/activate", { id: SHORT, version: "9.9.9" })).toMatchObject({ status: 404, body: { code: "version_not_installed" } });

    // Corrupt the stored active 1.2.0: effective active falls back to builtin, 1.1.0 remains valid
    // and can be activated offline to recover without deleting the bad blob or using the network.
    const rec120 = diskState(dir).workbenches[SHORT].versions["1.2.0"];
    expect(await exchange(offlineView.handler, "POST", "/api/workbenches/activate", { id: SHORT, version: "1.2.0" })).toMatchObject({ status: 200 });
    const badActive = blobPath(dir, rec120.rawSha256);
    writeFileSync(badActive, Buffer.concat([readFileSync(badActive), Buffer.from(" ")]));
    const recovered = runtimeAt(dir, { [WORKBENCH_MARKET_URL_ENV]: undefined });
    const recoveredView = harness(recovered, dir);
    root = await exchange(recoveredView.handler, "GET", "/api/workbenches");
    expect(root.body.workbenches[0]).toMatchObject({ origin: "builtin", manifest: { version: "1.0.0" } });
    expect(recovered.catalog.resolveBound(SHORT, "1.2.0").ok).toBe(false);
    expect(recovered.catalog.resolveBound(SHORT, "1.1.0")).toMatchObject({ ok: true, workbench: { version: "1.1.0" } });
    expect(await exchange(recoveredView.handler, "POST", "/api/workbenches/rollback", { id: SHORT, version: "1.1.0" })).toMatchObject({ status: 409, body: { code: "rollback_not_allowed" } });
    expect(await exchange(recoveredView.handler, "POST", "/api/workbenches/activate", { id: SHORT, version: "1.2.0" })).toMatchObject({ status: 422, body: { code: "installed_version_invalid" } });
    expect(await exchange(recoveredView.handler, "POST", "/api/workbenches/activate", { id: SHORT, version: "1.1.0" })).toMatchObject({ status: 200, body: { ok: true, version: "1.1.0" } });
    root = await exchange(recoveredView.handler, "GET", "/api/workbenches");
    expect(root.body.workbenches[0]).toMatchObject({ origin: "market", manifest: { version: "1.1.0", name: "update-one studio" } });
    const restarted = runtimeAt(dir, { [WORKBENCH_MARKET_URL_ENV]: undefined });
    expect((await exchange(harness(restarted, dir).handler, "GET", "/api/workbenches")).body.workbenches[0].manifest.version).toBe("1.1.0");
  });
});
