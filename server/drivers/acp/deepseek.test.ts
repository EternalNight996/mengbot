import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ProviderInstance } from "../../contracts.ts";
import { removeTempDir } from "../../testing/cleanup.ts";
import { recordEvents } from "../../testing/events.ts";
import { saveDeepSeekAccountGrant } from "../deepseek-credentials.ts";
import {
  DEEPSEEK_MODELS,
  DEEPSEEK_MODELS_DEFAULT_TIMEOUT_MS,
  DEEPSEEK_MODELS_TIMEOUT_ENV,
  DEEPSEEK_NATIVE_IMAGE_MODELS,
  DSH_NATIVE_IMAGE_FLOOR,
  DSH_UPDATE_COMMAND,
  DeepSeekAgentDriver,
  deepseekImagePatchPath,
  deepseekImagePatchYaml,
  deepseekNativeImageArgs,
  deepseekPickerId,
  deepseekReadsImagesNatively,
  dshUpdateFor,
  dshVersionNewer,
  deepseekSupport,
  deepseekWireValue,
  dshHome,
  fetchDeepSeekCatalog,
  hasDeepSeekKey,
  parseDeepSeekCatalog,
  rememberDshVersion,
} from "./deepseek.ts";

describe("DeepSeek model ids", () => {
  it("maps a picker id to dsh's JSON pair and back", () => {
    expect(deepseekWireValue("deepseek-official/deepseek-v4-pro")).toBe('["deepseek-official","deepseek-v4-pro"]');
    expect(deepseekPickerId('["deepseek-official","deepseek-v4-pro"]')).toBe("deepseek-official/deepseek-v4-pro");
  });

  it("splits on the first slash so gateway model ids keep their own slashes", () => {
    expect(deepseekWireValue("my-gateway/vendor/model-v2")).toBe('["my-gateway","vendor/model-v2"]');
    expect(deepseekPickerId('["my-gateway","vendor/model-v2"]')).toBe("my-gateway/vendor/model-v2");
  });

  it("passes an id without a provider through unchanged and rejects a non-pair", () => {
    expect(deepseekWireValue("deepseek-v4-pro")).toBe("deepseek-v4-pro");
    expect(deepseekPickerId("deepseek-v4-pro")).toBeNull();
    expect(deepseekPickerId('["only-one"]')).toBeNull();
    expect(deepseekPickerId('["a",1]')).toBeNull();
  });

  it("ships both payment routes, with V4-Flash as default", () => {
    // The account group must be listed before any Refresh: on a machine with no DEEPSEEK_API_KEY the official group
    // fails the first prompt, and the picker used to offer nothing else.
    expect(DEEPSEEK_MODELS.default).toBe("deepseek-official/deepseek-v4-flash");
    expect(DEEPSEEK_MODELS.options.map((o) => o.id)).toEqual([
      "deepseek-official/deepseek-v4-flash",
      "deepseek-official/deepseek-flash",
      "deepseek-official/deepseek-v4-pro",
      "deepseek-account/deepseek-flash",
      "deepseek-account/deepseek-v4-pro",
    ]);
    expect(DEEPSEEK_MODELS.options.find((o) => o.id === "deepseek-account/deepseek-flash")?.provider).toBe("DeepSeek Account");
  });
});

describe("DeepSeek key detection", () => {
  const dirs: string[] = [];
  afterEach(async () => {
    for (const d of dirs.splice(0)) await removeTempDir(d);
  });
  const home = () => {
    const d = mkdtempSync(join(tmpdir(), "mengbot-dsh-"));
    dirs.push(d);
    return d;
  };

  it("honours DSH_HOME over the default ~/.dsh", () => {
    expect(dshHome({ DSH_HOME: "/x/dsh", HOME: "/h" })).toBe("/x/dsh");
    expect(dshHome({ HOME: "/h" })).toBe(join("/h", ".dsh"));
  });

  it("is authenticated on DEEPSEEK_API_KEY in the env", () => {
    expect(hasDeepSeekKey({ DEEPSEEK_API_KEY: "sk-x", DSH_HOME: home() })).toBe(true);
    expect(hasDeepSeekKey({ DEEPSEEK_API_KEY: "  ", DSH_HOME: home() })).toBe(false);
  });

  it("reads a stored key from $DSH_HOME/.credentials.yaml", () => {
    const h = home();
    writeFileSync(join(h, ".credentials.yaml"), "DEEPSEEK_API_KEY: sk-stored\n");
    expect(hasDeepSeekKey({ DSH_HOME: h })).toBe(true);
  });

  it("treats an empty or commented credential as missing", () => {
    const h = home();
    writeFileSync(join(h, ".credentials.yaml"), "# DEEPSEEK_API_KEY: sk-old\nDEEPSEEK_API_KEY: \n");
    expect(hasDeepSeekKey({ DSH_HOME: h })).toBe(false);
  });

  it("accepts the harness-home .env fallback", () => {
    const h = home();
    writeFileSync(join(h, ".env"), "export DEEPSEEK_API_KEY=sk-env\n");
    expect(hasDeepSeekKey({ DSH_HOME: h })).toBe(true);
  });

  it("reads a stored key from dsh's version-1 refs layout", () => {
    const h = home();
    writeFileSync(join(h, ".credentials.yaml"), "version: 1\nrefs:\n  DEEPSEEK_API_KEY: sk-stored\nrecords: {}\n");
    expect(hasDeepSeekKey({ DSH_HOME: h })).toBe(true);
  });

  it.each([
    'DEEPSEEK_API_KEY: ""',
    "DEEPSEEK_API_KEY: ''",
    "DEEPSEEK_API_KEY:\nOTHER_KEY: x\n",
    "version: 1\nrefs:\n  DEEPSEEK_API_KEY: \"\"\n  OTHER_KEY: x\n",
    "version: 1\nrefs:\n  OTHER_KEY: x\nrecords: {}\n",
    "refs:\n  DEEPSEEK_API_KEY:\n  OTHER_KEY: x\n",
    "not: [valid",
  ])("treats an empty, quoted-empty or absent stored credential as missing: %j", (text) => {
    const h = home();
    writeFileSync(join(h, ".credentials.yaml"), text);
    expect(hasDeepSeekKey({ DSH_HOME: h })).toBe(false);
  });

  it.each([
    "DEEPSEEK_API_KEY=\nOPENAI_API_KEY=sk-other\n",
    'DEEPSEEK_API_KEY=""\n',
    "DEEPSEEK_API_KEY=''\n",
    "# DEEPSEEK_API_KEY=sk-old\n",
    "DEEPSEEK_API_KEY_BACKUP=sk-x\n",
  ])("treats a blank or commented .env value as missing: %j", (text) => {
    const h = home();
    writeFileSync(join(h, ".env"), text);
    expect(hasDeepSeekKey({ DSH_HOME: h })).toBe(false);
  });

  it("reads a quoted .env value", () => {
    const h = home();
    writeFileSync(join(h, ".env"), 'DEEPSEEK_API_KEY="sk-quoted" # comment\n');
    expect(hasDeepSeekKey({ DSH_HOME: h })).toBe(true);
  });

  it("is not authenticated with no key anywhere", () => {
    const h = home();
    mkdirSync(join(h, "profiles"), { recursive: true });
    expect(hasDeepSeekKey({ DSH_HOME: h })).toBe(false);
  });
});

describe("DeepSeek ACP support", () => {
  it("spawns dsh in its ACP profile and selects model + variants over the wire", () => {
    expect(deepseekSupport.driverKind).toBe("deepseekAgent");
    expect(deepseekSupport.displayName).toBe("DeepSeek Harness");
    expect(deepseekSupport.defaultCli).toBe("dsh");
    expect(deepseekSupport.spawnArgs({ cli: "dsh", fullAuto: false }, {} as never)).toEqual(["--profile", "acp"]);
    expect(deepseekSupport.selectModel).toEqual({ configId: "model" });
    expect(deepseekSupport.modelVariants).toBe(true);
    expect(deepseekSupport.resumeMethod).toBe("resume");
    expect(deepseekSupport.resolveModelsOnCreate).toBe(false);
    expect(deepseekSupport.credentialEnv).toEqual(["DEEPSEEK_API_KEY"]);
    expect(deepseekSupport.authFailure).toBe("continue");
    expect(deepseekSupport.pickAuthMethod([], {})).toBeNull();
    expect(deepseekSupport.install?.command?.darwin).toBe("npm install -g @deepseek-ai/dsh");
    expect(deepseekSupport.install?.command?.win32).toBe("npm install -g @deepseek-ai/dsh");
    expect(deepseekSupport.install?.needsNode).toBe(true);
  expect(deepseekSupport.install?.npmPackage).toBe("@deepseek-ai/dsh");
    // Keyless means "paste a key in Settings", never "sign in in Terminal".
    expect(deepseekSupport.install?.settings).toBe("connections");
  });

  it("declares the OCR bridge instead of native image input", () => {
    // dsh's initialize reports promptCapabilities.image: false; claiming images:true would let the composer
    // promise a native attachment the prompt cannot carry.
    expect(deepseekSupport.images).toBe(false);
    expect(deepseekSupport.imageOcr).toBe(true);
    expect(deepseekSupport.imageModels).toEqual(DEEPSEEK_NATIVE_IMAGE_MODELS);
  });

  it("enables native images for deepseek-flash only, on either provider", () => {
    expect(deepseekReadsImagesNatively("deepseek-official/deepseek-flash")).toBe(true);
    expect(deepseekReadsImagesNatively("deepseek-account/deepseek-flash")).toBe(true);
    expect(deepseekReadsImagesNatively('["deepseek-official","deepseek-flash"]')).toBe(true);
    expect(deepseekReadsImagesNatively("deepseek-official/deepseek-v4-flash")).toBe(false);
    expect(deepseekReadsImagesNatively("deepseek-official/deepseek-v4-pro")).toBe(false);
    expect(deepseekReadsImagesNatively("my-gateway/deepseek-flash")).toBe(false);
    expect(deepseekReadsImagesNatively(undefined)).toBe(false);
  });

  it("patches only the static route, because initialize resolves the image flag from it", () => {
    expect(deepseekImagePatchYaml("deepseek-official")).toBe(
      "- id: acp\n  config:\n    provider: deepseek-official\n    model: deepseek-flash\n",
    );
    expect(deepseekImagePatchYaml("deepseek-account")).toContain("provider: deepseek-account");
    expect(deepseekImagePatchPath("deepseek-account")).toMatch(/mengbot-dsh-patches[\\/]acp-deepseek-account-flash\.patch\.yml$/);
  });

  it("passes --patch only for an image model on a new enough dsh", () => {
    const args = deepseekNativeImageArgs("deepseek-official/deepseek-flash", DSH_NATIVE_IMAGE_FLOOR);
    expect(args).toEqual(["--patch", deepseekImagePatchPath("deepseek-official")]);
    expect(deepseekNativeImageArgs("deepseek-official/deepseek-flash", "0.2.2-rc.4")).toBeNull();
    expect(deepseekNativeImageArgs("deepseek-official/deepseek-flash", null)).toBeNull();
    expect(deepseekNativeImageArgs("deepseek-official/deepseek-v4-pro", DSH_NATIVE_IMAGE_FLOOR)).toBeNull();
    expect(deepseekNativeImageArgs(null, DSH_NATIVE_IMAGE_FLOOR)).toBeNull();
  });

  it("spawns the route patch for flash bots and the plain profile for everything else", () => {
    const cli = "dsh-native-image-test";
    rememberDshVersion(cli, DSH_NATIVE_IMAGE_FLOOR);
    const flash = deepseekSupport.spawnArgs(
      { cli, fullAuto: false },
      { model: deepseekWireValue("deepseek-account/deepseek-flash") } as never,
    );
    expect(flash.slice(0, 2)).toEqual(["--profile", "acp"]);
    expect(flash).toContain("--patch");
    expect(flash.at(-1)).toBe(deepseekImagePatchPath("deepseek-account"));
    expect(deepseekSupport.spawnArgs(
      { cli, fullAuto: false },
      { model: deepseekWireValue("deepseek-official/deepseek-v4-pro") } as never,
    )).toEqual(["--profile", "acp"]);
  });

  it("is authenticated exactly when a DeepSeek key is reachable", () => {
    expect(dshVersionNewer("0.2.2-rc.5", "0.1.7-rc.2")).toBe(true);
  expect(dshVersionNewer("0.2.2", "0.2.2-rc.5")).toBe(true);
  expect(dshVersionNewer("0.2.2-rc.1", "0.2.2-rc.5")).toBe(false);
  expect(dshVersionNewer("0.1.7-rc.2", "0.1.7-rc.2")).toBe(false);
  expect(dshUpdateFor("0.1.7-rc.2", "0.2.2-rc.5")).toMatchObject({ command: DSH_UPDATE_COMMAND, title: "DeepSeek Harness 0.2.2-rc.5 is available" });
  expect(dshUpdateFor("0.2.2-rc.5", "0.2.2-rc.5")).toBeUndefined();
  expect(dshUpdateFor("0.2.2-rc.5", null)).toBeUndefined();
  expect(deepseekSupport.isAuthenticated({ DEEPSEEK_API_KEY: "sk-x", DSH_HOME: "/nonexistent/dsh" }, { cli: "dsh", fullAuto: false }, "deepseek")).toBe(true);
    expect(deepseekSupport.isAuthenticated({ DSH_HOME: "/nonexistent/dsh" }, { cli: "dsh", fullAuto: false }, "deepseek")).toBe(false);
  });

  it("resolves the turn model to the wire pair", () => {
    expect(deepseekSupport.resolveTurnModel?.("deepseek-official/deepseek-v4-pro", {})).toBe('["deepseek-official","deepseek-v4-pro"]');
    expect(deepseekSupport.resolveTurnModel?.(undefined, {})).toBeUndefined();
  });

  it("falls back to the catalog default when offered, else the session's current model", () => {
    const session = {
      configOptions: [{
        id: "model",
        currentValue: '["deepseek-official","deepseek-flash"]',
        options: [
          { group: "deepseek-official", options: [
            { value: '["deepseek-official","deepseek-flash"]' },
            { value: '["deepseek-official","deepseek-v4-flash"]' },
          ] },
        ],
      }],
    };
    expect(deepseekSupport.fallbackModel?.(session, "deepseek-official/deepseek-v4-flash")).toBe('["deepseek-official","deepseek-v4-flash"]');
    expect(deepseekSupport.fallbackModel?.(session, "deepseek-official/deepseek-v4-pro")).toBe('["deepseek-official","deepseek-flash"]');
    expect(deepseekSupport.fallbackModel?.({}, "deepseek-official/deepseek-v4-pro")).toBeNull();
  });

  it("puts the persona ahead of the prompt text", () => {
    expect(deepseekSupport.buildPromptText?.({ system: "You are Meng.", text: "hi" } as never)).toBe("You are Meng.\n\nhi");
    expect(deepseekSupport.buildPromptText?.({ system: "", text: "hi" } as never)).toBe("hi");
  });
});

describe("DeepSeek live catalog", () => {
  const SESSION_NEW = {
    sessionId: "s1",
    configOptions: [
      {
        id: "model", name: "Model", category: "model", type: "select",
        currentValue: '["deepseek-official","deepseek-v4-flash"]',
        options: [
          { group: "deepseek-official", name: "DeepSeek", options: [
            { value: '["deepseek-official","deepseek-v4-flash"]', name: "deepseek-v4-flash" },
            { value: '["deepseek-official","deepseek-v4-pro"]', name: "DeepSeek-V4-Pro", description: "Stronger." },
          ] },
          { group: "anthropic", name: "Anthropic", options: [{ value: '["anthropic","claude-opus-4.6"]', name: "Claude Opus 4.6" }] },
          { value: "not-a-pair", name: "dropped" },
        ],
      },
      { id: "reasoning_effort", category: "thought_level", type: "select", currentValue: "high", options: [{ value: "off", name: "Off" }, { value: "high", name: "High" }] },
    ],
  };
  const PARSED = {
    default: "deepseek-official/deepseek-v4-flash",
    options: [
      { id: "deepseek-official/deepseek-v4-flash", label: "deepseek-v4-flash", provider: "DeepSeek" },
      { id: "deepseek-official/deepseek-v4-pro", label: "DeepSeek-V4-Pro", provider: "DeepSeek" },
      { id: "anthropic/claude-opus-4.6", label: "Claude Opus 4.6", provider: "Anthropic" },
    ],
  };

  describe("parseDeepSeekCatalog", () => {
    it("flattens provider groups into picker ids with dsh's names as labels", () => {
      expect(parseDeepSeekCatalog(SESSION_NEW)).toEqual(PARSED);
    });
    it("falls back to the first model when the current one is not offered", () => {
      const session = { ...SESSION_NEW, configOptions: [{ ...SESSION_NEW.configOptions[0], currentValue: '["gone","model"]' }] };
      expect(parseDeepSeekCatalog(session).default).toBe("deepseek-official/deepseek-v4-flash");
    });
    it("throws when dsh advertises no model option", () => {
      expect(() => parseDeepSeekCatalog({ sessionId: "s", configOptions: [] })).toThrow(/no models/);
      expect(() => parseDeepSeekCatalog({ sessionId: "s", configOptions: [{ id: "model", options: [{ value: "x" }] }] })).toThrow(/no models/);
    });
  });

  // A fake `dsh --profile acp`: newline JSON-RPC on stdio, the real initialize
  // shape, session/new from FAKE_DSH_SESSION, every request dumped to FAKE_DSH_DUMP.
  const FAKE_CLI_SOURCE = `#!/usr/bin/env node
const fs = require("node:fs");
const mode = process.env.FAKE_DSH_MODE || "happy";
const calls = [];
let buf = "";
const reply = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\\n");
const dump = () => { if (process.env.FAKE_DSH_DUMP) fs.writeFileSync(process.env.FAKE_DSH_DUMP, JSON.stringify(calls)); };
process.stdin.on("data", (chunk) => {
  buf += String(chunk);
  let nl;
  while ((nl = buf.indexOf("\\n")) >= 0) {
    const line = buf.slice(0, nl);
    buf = buf.slice(nl + 1);
    let msg;
    try { msg = JSON.parse(line); } catch { continue; }
    calls.push({ method: msg.method, params: msg.params });
    dump();
    if (mode === "hang") continue;
    if (mode === "exit") process.exit(0);
    if (msg.method === "initialize") {
      reply(msg.id, { protocolVersion: 1, agentInfo: { name: "deepseek-harness-acp", version: "0.0.1" },
        agentCapabilities: { mcpCapabilities: { http: true }, promptCapabilities: { image: false, audio: false, embeddedContext: false }, sessionCapabilities: { close: {}, list: {}, resume: {} } },
        authMethods: [] });
    } else if (msg.method === "session/new") {
      reply(msg.id, JSON.parse(process.env.FAKE_DSH_SESSION));
    } else if (msg.method === "session/close") {
      reply(msg.id, {});
    }
  }
});
`;

  const dirs: string[] = [];
  afterEach(async () => {
    for (const d of dirs.splice(0)) await removeTempDir(d);
  });

  function fakeCli(env: Record<string, string>): { cli: string; env: Record<string, string>; dump: string } {
    const home = mkdtempSync(join(tmpdir(), "mengbot-dsh-probe-"));
    dirs.push(home);
    // CommonJS, so Node 24 runs it whatever the package type is; require above needs that.
    const cli = join(home, "fake-dsh.cjs");
    writeFileSync(cli, FAKE_CLI_SOURCE, { mode: 0o755 });
    const dump = join(home, "calls.json");
    // The spawn gets exactly this env, so PATH must survive for the `/usr/bin/env node` shebang.
    return { cli, dump, env: { PATH: process.env.PATH ?? "", ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}), HOME: home, USERPROFILE: home, FAKE_DSH_SESSION: JSON.stringify(SESSION_NEW), FAKE_DSH_DUMP: dump, ...env } };
  }

  it("drives initialize → session/new → session/close and returns the catalog", async () => {
    const { cli, env, dump } = fakeCli({});
    const cwd = mkdtempSync(join(tmpdir(), "mengbot-dsh-ws-"));
    dirs.push(cwd);
    await expect(fetchDeepSeekCatalog(cli, env, cwd)).resolves.toEqual(PARSED);
    const calls = JSON.parse(readFileSync(dump, "utf8")) as Array<{ method: string; params: any }>;
    expect(calls.map((c) => c.method)).toEqual(["initialize", "session/new", "session/close"]);
    expect(calls[0]!.params).toMatchObject({ protocolVersion: 1 });
    expect(calls[1]!.params).toEqual({ cwd, mcpServers: [] });
    expect(calls[2]!.params).toEqual({ sessionId: "s1" });
  });

  it("rejects within the timeout when dsh never answers", async () => {
    const { cli, env } = fakeCli({ FAKE_DSH_MODE: "hang", [DEEPSEEK_MODELS_TIMEOUT_ENV]: "300" });
    const started = Date.now();
    await expect(fetchDeepSeekCatalog(cli, env, tmpdir())).rejects.toThrow(/timed out/);
    expect(Date.now() - started).toBeLessThan(3000);
  });

  it("rejects when dsh exits before answering", async () => {
    const { cli, env } = fakeCli({ FAKE_DSH_MODE: "exit" });
    await expect(fetchDeepSeekCatalog(cli, env, tmpdir())).rejects.toThrow(/exited/);
  });

  it("rejects when the binary is missing", async () => {
    const { env } = fakeCli({});
    await expect(fetchDeepSeekCatalog("/nonexistent/dsh-fixture", env, tmpdir())).rejects.toThrow();
  });

  it.each(["not-a-number", "0", "-1", "2147483648"])("ignores invalid timeout %s and keeps the 60 s default", async (timeout) => {
    expect(DEEPSEEK_MODELS_DEFAULT_TIMEOUT_MS).toBe(60_000);
    const { cli, env } = fakeCli({ [DEEPSEEK_MODELS_TIMEOUT_ENV]: timeout });
    await expect(fetchDeepSeekCatalog(cli, env, tmpdir())).resolves.toEqual(PARSED);
  });

  it("is what Refresh runs, against the instance's own cli", async () => {
    const { cli, env } = fakeCli({});
    await expect(deepseekSupport.resolveModels!(env, { cli, fullAuto: false }, "deepseek")).resolves.toEqual(PARSED);
  });
});

describe("DeepSeek Harness after a provider was added in dsh since its process started", () => {
  const FAKE_CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "testing", "fake-acp-cli.ts");
  const base = '["deepseek-official","deepseek-v4-flash"]';
  const addedPicker = "deepseek-official/deepseek-v4-pro";
  const added = '["deepseek-official","deepseek-v4-pro"]';
  const fixtures: Array<{ scratch: string; instance: ProviderInstance; recorder: ReturnType<typeof recordEvents> }> = [];
  afterEach(async () => {
    for (const entry of fixtures.splice(0)) {
      entry.recorder.stop();
      await entry.instance.dispose();
      await removeTempDir(entry.scratch);
    }
  });
  const open = async () => {
    const scratch = mkdtempSync(join(tmpdir(), "mengbot-deepseek-stale-"));
    const modelsFile = join(scratch, "models");
    writeFileSync(modelsFile, `${base}\n`);
    const instance = await DeepSeekAgentDriver.create({
      instanceId: "deepseek-stale", displayName: "DeepSeek Harness", enabled: true,
      config: { cli: FAKE_CLI, fullAuto: false, workspace: scratch },
      environment: {
        HOME: scratch, USERPROFILE: scratch, DSH_HOME: join(scratch, "dsh"), DEEPSEEK_API_KEY: "sk-fixture",
        FAKE_ACP_MODELS_FILE: modelsFile, FAKE_ACP_LAUNCH_COUNT_FILE: join(scratch, "launches"),
        FAKE_ACP_RPC_APPEND_FILE: join(scratch, "rpc.jsonl"),
      },
    });
    const recorder = recordEvents(instance.adapter);
    fixtures.push({ scratch, instance, recorder });
    const run = async (model: string) => {
      const { turnId } = await instance.adapter.sendTurn({ threadId: "t-stale", text: "hello", model });
      const done = await recorder.until((event) => event.type === "turn.completed" && event.turnId === turnId);
      return { done, events: recorder.events.filter((event) => event.turnId === turnId) };
    };
    const launches = () => Number(readFileSync(join(scratch, "launches"), "utf8"));
    const prompts = () => readFileSync(join(scratch, "rpc.jsonl"), "utf8").trim().split("\n")
      .filter((line) => (JSON.parse(line) as { method: string }).method === "session/prompt").length;
    return { run, launches, prompts, modelsFile };
  };

  it("sends the wire pair for the picker id and reports it on session.started", async () => {
    const f = await open();
    const { done, events } = await f.run("deepseek-official/deepseek-v4-flash");
    expect(done).toMatchObject({ ok: true });
    expect(events.find((event) => event.type === "session.started")).toMatchObject({ model: base });
  });

  it("never swaps a catalog model for another one: fails the stale process and retries on a fresh one", async () => {
    const f = await open();
    expect((await f.run("deepseek-official/deepseek-v4-flash")).done).toMatchObject({ ok: true });
    writeFileSync(f.modelsFile, `${base}\n${added}\n`);
    const stale = await f.run(addedPicker);
    expect(stale.done).toMatchObject({ ok: false });
    expect(stale.events.some((event) => event.type === "runtime.notice")).toBe(false);
    expect(stale.events.find((event) => event.type === "runtime.error")).toMatchObject({ message: expect.stringContaining("deepseek-v4-pro") });
    expect(f.prompts()).toBe(1);
    const retry = await f.run(addedPicker);
    expect(retry.done).toMatchObject({ ok: true });
    expect(f.launches()).toBe(2);
  });
});

// dsh 0.2 refuses session/resume of a session still open in the same process (-32602 "session is already active"),
// so a turn whose tools changed must not resume on the live process: the message went unanswered.
describe("DeepSeek Harness when a turn's tools change", () => {
  const FAKE_CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "testing", "fake-acp-cli.ts");
  let cleanup: (() => Promise<void>) | null = null;
  afterEach(async () => {
    await cleanup?.();
    cleanup = null;
  });

  it("resumes the session in a fresh process instead of the one where it is still open", async () => {
    const scratch = mkdtempSync(join(tmpdir(), "mengbot-deepseek-active-"));
    const instance = await DeepSeekAgentDriver.create({
      instanceId: "deepseek-active", displayName: "DeepSeek Harness", enabled: true,
      config: { cli: FAKE_CLI, fullAuto: false, workspace: scratch },
      environment: {
        HOME: scratch, USERPROFILE: scratch, DSH_HOME: join(scratch, "dsh"), DEEPSEEK_API_KEY: "sk-fixture",
        FAKE_ACP_REJECT_LIVE_LOAD_FILE: join(scratch, "reject"), FAKE_ACP_REJECT_LIVE_LOAD_DSH: "1",
        FAKE_ACP_LAUNCH_COUNT_FILE: join(scratch, "launches"), FAKE_ACP_RPC_APPEND_FILE: join(scratch, "rpc.jsonl"),
        FAKE_ACP_DUMP: join(scratch, "dump"),
      },
    });
    const recorder = recordEvents(instance.adapter);
    cleanup = async () => {
      recorder.stop();
      await instance.dispose();
      await removeTempDir(scratch);
    };
    writeFileSync(join(scratch, "reject"), "1");
    const agents = (token: string) => ({ agents: { command: process.execPath, args: [FAKE_CLI], env: { MB_COMMS_TOKEN: token } } });
    const run = async (text: string, token: string, resumeCursor?: string) => {
      const { turnId } = await instance.adapter.sendTurn({ threadId: "t-active", text, integrations: agents(token), ...(resumeCursor ? { resumeCursor } : {}) });
      return recorder.until((event) => event.type === "turn.completed" && event.turnId === turnId);
    };
    expect(await run("one", "token-one")).toMatchObject({ ok: true });
    const second = await run("two", "token-two", "fake-acp-session");
    expect(recorder.events.filter((event) => event.type === "runtime.error")).toEqual([]);
    expect(second).toMatchObject({ ok: true });
    const calls = readFileSync(join(scratch, "rpc.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line) as { pid: number; method: string; sessionId?: string });
    expect(calls.filter((call) => call.method === "session/new")).toHaveLength(1);
    expect(calls.filter((call) => call.method === "session/resume").map((call) => call.sessionId)).toEqual(["fake-acp-session"]);
    expect(calls.filter((call) => call.method === "session/prompt")).toHaveLength(2);
    expect(Number(readFileSync(join(scratch, "launches"), "utf8"))).toBe(2);
    const servers = JSON.parse(readFileSync(join(scratch, "dump.mcp.json"), "utf8")) as Array<{ name: string }>;
    const agentsServer = JSON.stringify(servers.find((server) => server.name === "agents"));
    expect(agentsServer).toContain("MB_COMMS_TOKEN");
    expect(agentsServer).toContain("token-two");
  });
});

const wireModel = (provider: string, model: string) => JSON.stringify([provider, model]);
const DSH_OFFICIAL = wireModel("deepseek-official", "deepseek-v4-flash");
const DSH_ACCOUNT_FLASH = wireModel("deepseek-account", "deepseek-flash");
const DSH_ACCOUNT_PRO = wireModel("deepseek-account", "deepseek-v4-pro");
const DSH_MODEL_GROUPS = {
  "deepseek-official": ["deepseek-v4-flash", "deepseek-flash"],
  "deepseek-account": ["deepseek-flash", "deepseek-v4-pro"],
};
function dshSessionOptions(current: string, groups: Record<string, string[]> = DSH_MODEL_GROUPS) {
  return [{
    id: "model", name: "Model", category: "model", type: "select", currentValue: current,
    options: Object.entries(groups).map(([group, models]) => ({ group, options: models.map((model) => ({ value: wireModel(group, model), name: model })) })),
  }, { id: "reasoning_effort", category: "thought_level", type: "select", currentValue: "high", options: [{ value: "off" }, { value: "high" }] }];
}

describe("DeepSeek Harness one-shot model routing", () => {
  const dirs: string[] = [];
  afterEach(async () => {
    for (const dir of dirs.splice(0)) await removeTempDir(dir);
  });
  const home = (credential: "grant" | "none" = "none") => {
    const dir = mkdtempSync(join(tmpdir(), "mengbot-dsh-route-"));
    dirs.push(dir);
    // A made-up grant: the same version-1 record layout dsh reads, never a real token.
    if (credential === "grant") saveDeepSeekAccountGrant({ DSH_HOME: dir }, "fixture-account-grant", "https://example.test");
    return dir;
  };
  async function configure(
    env: Record<string, string | undefined>,
    input: { model?: string; configOptions?: unknown[]; reply?: (params: any) => unknown } = {},
  ) {
    const calls: Array<{ method: string; params: any }> = [];
    const configOptions = input.configOptions ?? dshSessionOptions(DSH_OFFICIAL);
    const request = vi.fn(async (method: string, params: any) => {
      calls.push({ method, params });
      if (input.reply) return input.reply(params);
      return { configOptions: dshSessionOptions(params.value) };
    });
    const notice = vi.fn();
    const result = await deepseekSupport.configureSession!({
      request: request as never, sessionId: "s1", env, config: { cli: "dsh", fullAuto: false },
      turn: { threadId: "t1", text: "check", approvalMode: "ask", cwd: dirs[0] ?? ".", ...(input.model ? { model: input.model } : {}) } as never,
      sessionModels: [], currentModelId: undefined, configOptions: configOptions as never, notice,
    });
    return { calls, result, notice };
  }

  it("follows dsh's own deepseek-account/deepseek-flash route when only an account grant exists", async () => {
    const { calls, result } = await configure({ DSH_HOME: home("grant") });
    expect(calls).toEqual([{ method: "session/set_config_option", params: { sessionId: "s1", configId: "model", value: DSH_ACCOUNT_FLASH } }]);
    expect(result).toBe("deepseek-account/deepseek-flash");
  });

  it("picks deepseek-flash from the account group even when it is not listed first, and falls back to the first account model", async () => {
    const reordered = dshSessionOptions(DSH_OFFICIAL, { "deepseek-official": ["deepseek-v4-flash"], "deepseek-account": ["deepseek-v4-pro", "deepseek-flash"] });
    const flash = await configure({ DSH_HOME: home("grant") }, { configOptions: reordered });
    expect(flash.calls.map((call) => call.params.value)).toEqual([DSH_ACCOUNT_FLASH]);
    const withoutFlash = dshSessionOptions(DSH_OFFICIAL, { "deepseek-official": ["deepseek-v4-flash"], "deepseek-account": ["deepseek-v4-pro", "deepseek-reasoner"] });
    const pro = await configure({ DSH_HOME: home("grant") }, { configOptions: withoutFlash });
    expect(pro.calls.map((call) => call.params.value)).toEqual([DSH_ACCOUNT_PRO]);
    expect(pro.result).toBe("deepseek-account/deepseek-v4-pro");
  });

  it("keeps the official default without any request when only an API key is present", async () => {
    for (const env of [{ DSH_HOME: home(), DEEPSEEK_API_KEY: "sk-fixture" }, { DSH_HOME: home("grant"), DEEPSEEK_API_KEY: "sk-fixture" }]) {
      const { calls, result } = await configure(env);
      expect(calls).toEqual([]);
      expect(result).toBe("deepseek-official/deepseek-v4-flash");
    }
  });

  it("leaves the default alone when neither a key nor an account grant exists, so dsh's own failure stands", async () => {
    const { calls, result } = await configure({ DSH_HOME: home() });
    expect(calls).toEqual([]);
    expect(result).toBe("deepseek-official/deepseek-v4-flash");
  });

  it("does nothing when a grant exists but dsh advertises no account model", async () => {
    const officialOnly = dshSessionOptions(DSH_OFFICIAL, { "deepseek-official": ["deepseek-v4-flash"] });
    const { calls, result } = await configure({ DSH_HOME: home("grant") }, { configOptions: officialOnly });
    expect(calls).toEqual([]);
    expect(result).toBeUndefined();
  });

  it("honours an explicit model choice and does not repeat a request when that model is already current", async () => {
    const explicit = await configure({ DSH_HOME: home(), DEEPSEEK_API_KEY: "sk-fixture" }, { model: "deepseek-account/deepseek-v4-pro" });
    expect(explicit.calls).toEqual([{ method: "session/set_config_option", params: { sessionId: "s1", configId: "model", value: DSH_ACCOUNT_PRO } }]);
    expect(explicit.result).toBe("deepseek-account/deepseek-v4-pro");
    const already = await configure({ DSH_HOME: home("grant") }, { model: DSH_ACCOUNT_FLASH, configOptions: dshSessionOptions(DSH_ACCOUNT_FLASH) });
    expect(already.calls).toEqual([]);
    expect(already.result).toBe("deepseek-account/deepseek-flash");
    const defaultCurrent = await configure({ DSH_HOME: home(), DEEPSEEK_API_KEY: "sk-fixture" }, { model: "deepseek-official/deepseek-v4-flash" });
    expect(defaultCurrent.calls).toEqual([]);
  });

  it("refuses an explicit model the session does not offer", async () => {
    await expect(configure({ DSH_HOME: home(), DEEPSEEK_API_KEY: "sk-fixture" }, { model: "deepseek-account/retired" })).rejects.toThrow(/does not offer model deepseek-account\/retired/);
  });

  it("fails loudly when dsh rejects the model switch", async () => {
    await expect(configure({ DSH_HOME: home("grant") }, { reply: () => { throw new Error("Invalid params: model not allowed"); } }))
      .rejects.toThrow(/could not switch to deepseek-account\/deepseek-flash: Invalid params: model not allowed/);
  });

  it.each([
    ["still the old model", dshSessionOptions(DSH_OFFICIAL)],
    ["no config options", {}],
  ])("fails loudly when dsh does not confirm the switch (%s)", async (_label, reply) => {
    await expect(configure({ DSH_HOME: home("grant") }, { reply: () => reply })).rejects.toThrow(/did not confirm the switch to deepseek-account\/deepseek-flash/);
  });
});

describe("DeepSeek Harness one-shot through the ACP core", () => {
  const FAKE_CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "testing", "fake-acp-cli.ts");
  const dirs: string[] = [];
  const engines: ProviderInstance[] = [];
  afterEach(async () => {
    for (const engine of engines.splice(0)) await engine.dispose();
    for (const dir of dirs.splice(0)) await removeTempDir(dir);
  });
  async function open(options: { grant?: boolean; key?: string; accountModels?: string[] }) {
    const scratch = mkdtempSync(join(tmpdir(), "mengbot-deepseek-oneshot-"));
    dirs.push(scratch);
    const dsh = join(scratch, "dsh");
    if (options.grant) saveDeepSeekAccountGrant({ DSH_HOME: dsh }, "fixture-account-grant", "https://example.test");
    const modelsFile = join(scratch, "models.txt");
    const account = (options.accountModels ?? ["deepseek-flash", "deepseek-v4-pro"]).map((model) => wireModel("deepseek-account", model));
    writeFileSync(modelsFile, [DSH_OFFICIAL, ...account].join("\n") + "\n");
    const dump = join(scratch, "dump");
    const instance = await DeepSeekAgentDriver.create({
      instanceId: "deepseek-one-shot", displayName: "DeepSeek Harness", enabled: true,
      config: { cli: FAKE_CLI, fullAuto: false, workspace: scratch },
      environment: {
        HOME: scratch, USERPROFILE: scratch, DSH_HOME: dsh, PATH: process.env.PATH ?? "",
        ...(options.key ? { DEEPSEEK_API_KEY: options.key } : {}),
        FAKE_ACP_MODELS_FILE: modelsFile, FAKE_ACP_TEXT_REPLY: "OK", FAKE_ACP_DUMP: dump,
      },
    });
    engines.push(instance);
    const configCalls = () => existsSync(dump + ".config.json") ? JSON.parse(readFileSync(dump + ".config.json", "utf8")) as Array<{ method: string; params: any }> : [];
    const prompts = () => existsSync(dump + ".prompts.jsonl") ? readFileSync(dump + ".prompts.jsonl", "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as { model: string }) : [];
    return { instance, configCalls, prompts };
  }

  it("switches an account-only connection check to the offered account model before prompting", async () => {
    const f = await open({ grant: true });
    const usage: Array<{ model: string }> = [];
    await expect(f.instance.generateMemoryText!("This is a connection check. Reply OK.", { onUsage: (row) => usage.push(row) })).resolves.toBe("OK");
    expect(f.configCalls()).toEqual([{ method: "session/set_config_option", params: { sessionId: "fake-acp-session", configId: "model", value: DSH_ACCOUNT_FLASH } }]);
    expect(f.prompts().at(-1)?.model).toBe(DSH_ACCOUNT_FLASH);
    expect(usage).toEqual([expect.objectContaining({ model: "deepseek-account/deepseek-flash", input: 12, output: 4 })]);
  });

  it("leaves a keyed machine on the official default with no config request", async () => {
    const f = await open({ key: "sk-fixture" });
    await expect(f.instance.generateMemoryText!("This is a connection check. Reply OK.")).resolves.toBe("OK");
    expect(f.configCalls()).toEqual([]);
    expect(f.prompts().at(-1)?.model).toBe(DSH_OFFICIAL);
  });

  it("keeps the official default when the machine has both a key and an account grant", async () => {
    const f = await open({ key: "sk-fixture", grant: true });
    await expect(f.instance.generateMemoryText!("check")).resolves.toBe("OK");
    expect(f.configCalls()).toEqual([]);
    expect(f.prompts().at(-1)?.model).toBe(DSH_OFFICIAL);
  });

  it("sends dsh's own error rather than pretending to work when there is no credential at all", async () => {
    const scratch = mkdtempSync(join(tmpdir(), "mengbot-deepseek-nokey-"));
    dirs.push(scratch);
    const cli = join(scratch, "dsh-no-credentials.cjs");
    // A tiny dsh-shaped CLI that behaves like dsh 0.3 when nothing can pay: session/new defaults to the official route and prompt refuses it.
    writeFileSync(cli, [
      "#!/usr/bin/env node",
      "if (process.argv.includes(\"--version\")) { process.stdout.write(\"0.3.0-rc.2\\n\"); process.exit(0); }",
      "const fs = require(\"node:fs\");",
      "const calls = [];",
      "let buf = \"\";",
      "const reply = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: \"2.0\", id, result }) + \"\\n\");",
      "const fail = (id, message) => process.stdout.write(JSON.stringify({ jsonrpc: \"2.0\", id, error: { code: -32603, message } }) + \"\\n\");",
      "const OFFICIAL = JSON.stringify([\"deepseek-official\",\"deepseek-v4-flash\"]);",
      "const ACCOUNT = JSON.stringify([\"deepseek-account\",\"deepseek-flash\"]);",
      "let current = OFFICIAL;",
      "const configOptions = () => [{ id: \"model\", category: \"model\", type: \"select\", currentValue: current, options: [{ group: \"deepseek-official\", options: [{ value: OFFICIAL }] }, { group: \"deepseek-account\", options: [{ value: ACCOUNT }] }] }];",
      "process.stdin.on(\"data\", (chunk) => {",
      "  buf += String(chunk); let nl;",
      "  while ((nl = buf.indexOf(\"\\n\")) >= 0) {",
      "    const line = buf.slice(0, nl); buf = buf.slice(nl + 1); let msg;",
      "    try { msg = JSON.parse(line); } catch { continue; }",
      "    calls.push({ method: msg.method, params: msg.params });",
      "    if (process.env.FAKE_DSH_DUMP) fs.writeFileSync(process.env.FAKE_DSH_DUMP, JSON.stringify(calls));",
      "    if (msg.method === \"initialize\") reply(msg.id, { protocolVersion: 1, authMethods: [], agentCapabilities: { promptCapabilities: { image: false } } });",
      "    else if (msg.method === \"session/new\") reply(msg.id, { sessionId: \"no-key-session\", configOptions: configOptions() });",
      "    else if (msg.method === \"session/set_config_option\") { current = msg.params.value; reply(msg.id, { configOptions: configOptions() }); }",
      "    else if (msg.method === \"session/prompt\") fail(msg.id, \"Internal error: turn failed: llm-deepseek: no API key for provider route \\\"deepseek-official\\\"; store DEEPSEEK_API_KEY\");",
      "  }",
      "});",
    ].join("\n"), { mode: 0o755 });
    const dump = join(scratch, "calls.json");
    const instance = await DeepSeekAgentDriver.create({
      instanceId: "deepseek-no-credentials", displayName: "DeepSeek Harness", enabled: true,
      config: { cli, fullAuto: false, workspace: scratch },
      environment: { HOME: scratch, USERPROFILE: scratch, DSH_HOME: join(scratch, "dsh"), FAKE_DSH_DUMP: dump },
    });
    engines.push(instance);
    await expect(instance.generateMemoryText!("This is a connection check. Reply OK.")).rejects.toThrow(/no API key for provider route/);
    const calls = JSON.parse(readFileSync(dump, "utf8")) as Array<{ method: string }>;
    expect(calls.map((call) => call.method)).not.toContain("session/set_config_option");
  });

  it("honours options.model on a one-shot call and switches to the account route it names", async () => {
    const f = await open({ key: "sk-fixture" });
    const usage: Array<{ model: string }> = [];
    await expect(f.instance.generateMemoryText!("write a summary", { model: "deepseek-account/deepseek-v4-pro", onUsage: (row) => usage.push(row) })).resolves.toBe("OK");
    expect(f.configCalls()).toEqual([{ method: "session/set_config_option", params: { sessionId: "fake-acp-session", configId: "model", value: DSH_ACCOUNT_PRO } }]);
    expect(f.prompts().at(-1)?.model).toBe(DSH_ACCOUNT_PRO);
    expect(usage).toEqual([expect.objectContaining({ model: "deepseek-account/deepseek-v4-pro" })]);
  });

  it("does not send a config request when options.model is already the session's current model", async () => {
    const f = await open({ key: "sk-fixture" });
    await expect(f.instance.generateMemoryText!("write a summary", { model: "deepseek-official/deepseek-v4-flash" })).resolves.toBe("OK");
    expect(f.configCalls()).toEqual([]);
    expect(f.prompts().at(-1)?.model).toBe(DSH_OFFICIAL);
  });

  it("sets the chosen account model only once on an ordinary chat turn", async () => {
    const scratch = mkdtempSync(join(tmpdir(), "mengbot-deepseek-chat-turn-"));
    dirs.push(scratch);
    const modelsFile = join(scratch, "models.txt");
    writeFileSync(modelsFile, [DSH_OFFICIAL, DSH_ACCOUNT_FLASH, DSH_ACCOUNT_PRO].join("\n") + "\n");
    const dump = join(scratch, "dump");
    const instance = await DeepSeekAgentDriver.create({
      instanceId: "deepseek-chat-turn", displayName: "DeepSeek Harness", enabled: true,
      config: { cli: FAKE_CLI, fullAuto: false, workspace: scratch },
      environment: {
        HOME: scratch, USERPROFILE: scratch, DSH_HOME: join(scratch, "dsh"), PATH: process.env.PATH ?? "", DEEPSEEK_API_KEY: "sk-fixture",
        FAKE_ACP_MODELS_FILE: modelsFile, FAKE_ACP_DUMP: dump,
      },
    });
    engines.push(instance);
    const recorder = recordEvents(instance.adapter);
    try {
      const { turnId } = await instance.adapter.sendTurn({ threadId: "t-chat", text: "hello", model: "deepseek-account/deepseek-flash" });
      const done = await recorder.until((event) => event.type === "turn.completed" && event.turnId === turnId);
      expect(done).toMatchObject({ ok: true });
    } finally {
      recorder.stop();
    }
    const calls = JSON.parse(readFileSync(dump + ".config.json", "utf8")) as Array<{ method: string; params: any }>;
    expect(calls.filter((call) => call.method === "session/set_config_option")).toEqual([{ method: "session/set_config_option", params: { sessionId: "fake-acp-session", configId: "model", value: DSH_ACCOUNT_FLASH } }]);
    const prompts = readFileSync(dump + ".prompts.jsonl", "utf8").trim().split("\n").map((line) => JSON.parse(line) as { model: string });
    expect(prompts.at(-1)?.model).toBe(DSH_ACCOUNT_FLASH);
  });
});
