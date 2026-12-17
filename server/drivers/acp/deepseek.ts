// DeepSeek Harness support — DeepSeek's `dsh` (github.com/deepseek-ai/deepseek-harness)
// over ACP stdio (`dsh --profile acp`). The generic protocol runtime lives in
// acp/core.ts; this file is only the per-harness quirks. Verified against
// @deepseek-ai/dsh 0.2.1-rc.2 on 2026-10-22 (0.2.2-rc.1 is newer, released 2026-11-04, but has not been verified yet):
//
//   - initialize answers protocolVersion 1, authMethods [] (no sign-in step:
//     the DeepSeek key is read from DEEPSEEK_API_KEY or dsh's own
//     $DSH_HOME/.credentials.yaml), promptCapabilities.image false,
//     sessionCapabilities {close, list, resume} — resume is session/resume,
//     there is no session/load.
//   - session/new advertises two config options: `model` (category "model",
//     values are JSON pairs such as ["deepseek-official","deepseek-v4-flash"],
//     grouped per provider) and `reasoning_effort` (category "thought_level":
//     off | low | high | max). Both are set with session/set_config_option,
//     which answers with the full configOptions so the core can confirm the
//     change. That is exactly the OpenCode-shaped path (selectModel +
//     modelVariants), so model and effort need no driver code of their own.
//   - Warm boot to initialize is 1.6 s; the first boot after an install
//     creates $DSH_HOME/profiles/acp (a cold `npx` boot took ~120 s because
//     it downloaded the dependency tree, so the catalog is only probed on an
//     explicit Refresh, never at app startup).
//
// Picker ids are `<provider>/<model>` so bot settings, badges and config.json
// stay readable; resolveTurnModel turns them into dsh's wire pair just before
// the core selects the model.
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";

import type { ModelCatalog, ProviderSnapshot } from "../../contracts.ts";
import { execCli, resolveCli } from "../../procs.ts";
import { versionFromProbe } from "./version-probe.ts";
import { DeepSeekAccountAuth } from "../deepseek-account-auth.ts";
import { deepSeekAccountToken, dshHome, hasDeepSeekAccount } from "../deepseek-credentials.ts";
import { createAcpDriver, type AcpSupport } from "./core.ts";
export { dshHome };

/**
 * What the picker shows before anyone asks dsh: dsh's own catalog is only probed on an explicit Refresh (a cold first
 * boot can take ~120 s), so this list has to cover both ways this machine can pay. `deepseek-account` is the signed-in
 * subscription — the one that works when there is no DEEPSEEK_API_KEY — and it was missing here, so account users saw
 * only the official group the first prompt fails on.
 */
export const DEEPSEEK_MODELS: ModelCatalog = {
  default: "deepseek-official/deepseek-v4-flash",
  options: [
    { id: "deepseek-official/deepseek-v4-flash", label: "DeepSeek-V4-Flash" },
    { id: "deepseek-official/deepseek-flash", label: "DeepSeek-V4.1-Flash" },
    { id: "deepseek-official/deepseek-v4-pro", label: "DeepSeek-V4-Pro" },
    { id: "deepseek-account/deepseek-flash", label: "DeepSeek-V4.1-Flash", provider: "DeepSeek Account" },
    { id: "deepseek-account/deepseek-v4-pro", label: "DeepSeek-V4-Pro", provider: "DeepSeek Account" },
  ],
};

/** `provider/model` → dsh's `["provider","model"]`. An id with no provider
 * is handed to dsh as-is so its own error names the problem. */
export function deepseekWireValue(pickerId: string): string {
  const slash = pickerId.indexOf("/");
  if (slash <= 0 || slash === pickerId.length - 1) return pickerId;
  return JSON.stringify([pickerId.slice(0, slash), pickerId.slice(slash + 1)]);
}

/** Inverse of deepseekWireValue; null for anything but a two-string pair. */
export function deepseekPickerId(wireValue: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(wireValue);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed) || parsed.length !== 2) return null;
  const [provider, model] = parsed;
  if (typeof provider !== "string" || typeof model !== "string" || !provider || !model) return null;
  return `${provider}/${model}`;
}

const nonEmpty = (value: unknown): boolean => typeof value === "string" && value.trim() !== "";

/** dsh 0.2.1 writes `version: 1` with the key under `refs:`; it also migrates
 * the pre-release flat layout (the key at the top level), so both count. An
 * empty or quoted-empty value is "no key": dsh treats it as a boot error. */
function storedCredentialPresent(path: string): boolean {
  let doc: unknown;
  try {
    doc = parseYaml(readFileSync(path, "utf8"));
  } catch {
    return false;
  }
  if (!doc || typeof doc !== "object") return false;
  const root = doc as Record<string, unknown>;
  const refs = root.refs && typeof root.refs === "object" ? root.refs as Record<string, unknown> : {};
  return nonEmpty(refs.DEEPSEEK_API_KEY) || nonEmpty(root.DEEPSEEK_API_KEY);
}

const DOTENV_LINE = /^[ \t]*(?:export[ \t]+)?DEEPSEEK_API_KEY[ \t]*=(.*)$/;

/** One dotenv assignment with a non-empty value, quotes and a trailing comment stripped. */
function dotenvValuePresent(path: string): boolean {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return false;
  }
  for (const line of text.split(/\r?\n/)) {
    const match = DOTENV_LINE.exec(line);
    if (!match) continue;
    let value = match[1]!.trim();
    const quoted = /^(["'])(.*)\1(?:[ \t]+#.*)?$/.exec(value);
    if (quoted) value = quoted[2]!;
    else value = value.replace(/[ \t]+#.*$/, "").trim();
    if (value !== "") return true;
  }
  return false;
}

/** A DeepSeek key dsh will find: the launch env, its stored credential file,
 * or its home .env (the layers dsh documents, read-only here). The stored
 * file outranks the env inside dsh; for "is there a key at all" any layer counts. */
export function hasDeepSeekKey(env: Record<string, string | undefined>): boolean {
  if (nonEmpty(env.DEEPSEEK_API_KEY)) return true;
  const home = dshHome(env);
  return storedCredentialPresent(join(home, ".credentials.yaml")) || dotenvValuePresent(join(home, ".env"));
}

/** Every `value` string under a select option, descending into groups. */
function offeredWireValues(sessionConfig: unknown, configId: string): { values: string[]; current: string | null } {
  const options = (sessionConfig as { configOptions?: unknown[] } | undefined)?.configOptions;
  const option = (Array.isArray(options) ? options : []).find(
    (entry: any) => entry?.id === configId,
  ) as { currentValue?: unknown; options?: unknown } | undefined;
  const values: string[] = [];
  const collect = (entries: unknown) => {
    if (!Array.isArray(entries)) return;
    for (const entry of entries) {
      if (typeof entry?.value === "string") values.push(entry.value);
      else if (Array.isArray(entry?.options)) collect(entry.options);
    }
  };
  collect(option?.options);
  return { values, current: typeof option?.currentValue === "string" ? option.currentValue : null };
}

/** A picker id for either dsh's wire pair or an already-readable id. */
const deepseekModelName = (value: string): string => deepseekPickerId(value) ?? value;

/** An offered session value for `wanted` (a picker id or wire pair), or null when dsh does not offer it. */
function offeredModelValue(wanted: string, values: readonly string[], current: string | null): string | null {
  if (values.includes(wanted) || wanted === current) return wanted;
  const picker = wanted.includes("/") && !wanted.startsWith("[") ? wanted : deepseekPickerId(wanted) ?? wanted;
  return values.find((value) => deepseekModelName(value) === picker) ?? null;
}

/** The account route dsh actually advertises: deepseek-flash first, else whatever account model comes first. */
function offeredAccountValue(values: readonly string[]): string | null {
  const accounts = values.filter((value) => deepseekModelName(value).startsWith("deepseek-account/"));
  return accounts.find((value) => deepseekModelName(value) === "deepseek-account/deepseek-flash") ?? accounts[0] ?? null;
}

/** The `model` config option of a session/new answer, as a picker catalog.
 * Groups carry dsh's provider display name, kept as the option's provider
 * badge so a gateway's copy of a model stays distinguishable. */
export function parseDeepSeekCatalog(sessionResult: unknown): ModelCatalog {
  const options = (sessionResult as { configOptions?: unknown[] } | undefined)?.configOptions;
  const option = (Array.isArray(options) ? options : []).find((entry: any) => entry?.id === "model") as
    { currentValue?: unknown; options?: unknown } | undefined;
  const out: ModelCatalog["options"] = [];
  const collect = (entries: unknown, provider: string | undefined) => {
    if (!Array.isArray(entries)) return;
    for (const entry of entries) {
      if (Array.isArray(entry?.options)) {
        const name = typeof entry.name === "string" && entry.name.trim() ? entry.name.trim()
          : typeof entry.group === "string" ? entry.group : provider;
        collect(entry.options, name);
        continue;
      }
      if (typeof entry?.value !== "string") continue;
      const id = deepseekPickerId(entry.value);
      if (!id || out.some((row) => row.id === id)) continue;
      const label = typeof entry.name === "string" && entry.name.trim() ? entry.name.trim() : id;
      out.push({ id, label, ...(provider ? { provider } : {}) });
    }
  };
  collect(option?.options, undefined);
  if (!out.length) throw new Error("dsh advertised no models");
  const current = typeof option?.currentValue === "string" ? deepseekPickerId(option.currentValue) : null;
  return {
    default: current && out.some((row) => row.id === current) ? current : out[0]!.id,
    options: out,
  };
}

export const DSH_LATEST_URL = "https://registry.npmjs.org/@deepseek-ai/dsh/latest";
export const DSH_UPDATE_COMMAND = "npm install -g @deepseek-ai/dsh@latest";

/** The newest published CLI, cached briefly: a status read must not hit npm on every Settings open. */
let latestDsh: { at: number; version: string | null } | null = null;
export async function fetchLatestDshVersion(now = Date.now(), fetcher: typeof fetch = fetch): Promise<string | null> {
  if (latestDsh && now - latestDsh.at < 10 * 60_000) return latestDsh.version;
  const remember = (version: string | null) => {
    latestDsh = { at: now, version };
    return version;
  };
  try {
    const response = await fetcher(DSH_LATEST_URL, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(4_000) });
    if (!response.ok) return remember(null);
    const body = await response.json() as { version?: unknown };
    const version = typeof body.version === "string" && /^\d+\.\d+\.\d+(?:[-+].*)?$/u.test(body.version) ? body.version : null;
    return remember(version);
  } catch {
    return remember(null);
  }
}

/** Semantic ordering enough for npm versions: core numbers, then a release above its own prereleases. */
export function dshVersionNewer(latest: string, current: string): boolean {
  const parse = (value: string) => {
    const [core, pre = ""] = value.split("-", 2);
    const parts = core.split(".").map((part) => Number.parseInt(part, 10));
    if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) return null;
    return { parts, pre };
  };
  const a = parse(latest), b = parse(current);
  if (!a || !b) return false;
  for (let index = 0; index < 3; index += 1) {
    if (a.parts[index] !== b.parts[index]) return a.parts[index]! > b.parts[index]!;
  }
  if (!a.pre && b.pre) return true;
  if (a.pre && !b.pre) return false;
  return a.pre.localeCompare(b.pre, "en", { numeric: true }) > 0;
}

export function dshUpdateFor(current: string, latest: string | null): ProviderSnapshot["update"] | undefined {
  if (!latest || !dshVersionNewer(latest, current)) return undefined;
  return {
    title: `DeepSeek Harness ${latest} is available`,
    message: `This computer has ${current}. Update to get the newest models and fixes; your key and settings stay.`,
    command: DSH_UPDATE_COMMAND,
  };
}

/** Models this driver hands images to natively. dsh's DeepSeek catalog declares image input for `deepseek-flash`
 *  only; `deepseek-v4-flash` / `deepseek-v4-pro` remain text-only. */
export const DEEPSEEK_NATIVE_IMAGE_MODELS: readonly string[] = [
  "deepseek-official/deepseek-flash",
  "deepseek-account/deepseek-flash",
];

/** First dsh release whose ACP accepts inline images when the route model declares them. */
export const DSH_NATIVE_IMAGE_FLOOR = "0.2.2-rc.5";

/** `version` is at least `floor` (releases above their own prereleases). */
export function dshAtLeast(version: string, floor: string): boolean {
  return !dshVersionNewer(floor, version);
}

/**
 * The static ACP route only seeds initialize: dsh resolves `promptCapabilities.image` from this exact provider/model,
 * while every session may still switch models through `session/set_config_option`. So a bot that reads images
 * natively must spawn with the route on an image-capable model; the per-turn model gate lives in MengBot.
 *
 * Measured 2026-11-26 on 0.2.2-rc.5: the route-only patch makes both providers advertise `image: true`, and the
 * account provider already declares `deepseek-flash` with image input, so no `modelOverrides` are needed.
 */
export function deepseekImagePatchYaml(provider: "deepseek-official" | "deepseek-account"): string {
  return `- id: acp\n  config:\n    provider: ${provider}\n    model: deepseek-flash\n`;
}

export function deepseekImagePatchPath(provider: "deepseek-official" | "deepseek-account"): string {
  return join(tmpdir(), "mengbot-dsh-patches", `acp-${provider}-flash.patch.yml`);
}

/** Args appended after `--profile acp`; null keeps dsh's default route. Version-gated so an older CLI is never
 *  handed a flag it cannot read — it simply keeps its declared text-only route and the OCR bridge takes over. */
export function deepseekNativeImageArgs(pickerId: string | null | undefined, version: string | null): string[] | null {
  if (!pickerId || !version || !dshAtLeast(version, DSH_NATIVE_IMAGE_FLOOR)) return null;
  if (!DEEPSEEK_NATIVE_IMAGE_MODELS.includes(pickerId)) return null;
  const provider = pickerId.slice(0, pickerId.indexOf("/")) as "deepseek-official" | "deepseek-account";
  if (provider !== "deepseek-official" && provider !== "deepseek-account") return null;
  return ["--patch", deepseekImagePatchPath(provider)];
}

/** True for either a picker id or dsh's wire pair; tolerant because core and settings disagree on the shape. */
export function deepseekReadsImagesNatively(model: string | null | undefined): boolean {
  if (!model) return false;
  return DEEPSEEK_NATIVE_IMAGE_MODELS.includes(deepseekPickerId(model) ?? model);
}

/** Per-CLI version cache: resolveCommand probes once, spawnArgs (sync) reads the answer. */
const dshVersions = new Map<string, { version: string | null; at: number }>();
const VERSION_FRESH_MS = 10 * 60_000;
const VERSION_RETRY_MS = 60_000;

/** Test seam: record a known CLI version without running it. */
export function rememberDshVersion(cli: string, version: string | null, at = Date.now()): void {
  dshVersions.set(cli, { version, at });
}

function cachedDshVersion(cli: string): string | null {
  return dshVersions.get(cli)?.version ?? null;
}

function probeDshVersion(cli: string, env: Record<string, string | undefined>): Promise<string | null> {
  return new Promise((resolve) => {
    execCli(cli, ["--version"], { timeout: 8_000, env }, (error, stdout, stderr) => {
      resolve(error ? null : versionFromProbe(stdout, stderr));
    });
  });
}

let imagePatchesWritten = false;
/** Write the two route patches under the OS temp dir once per process; never touches $DSH_HOME. */
export function writeDeepseekImagePatches(): void {
  if (imagePatchesWritten) return;
  mkdirSync(join(tmpdir(), "mengbot-dsh-patches"), { recursive: true });
  for (const provider of ["deepseek-official", "deepseek-account"] as const) {
    writeFileSync(deepseekImagePatchPath(provider), deepseekImagePatchYaml(provider), "utf8");
  }
  imagePatchesWritten = true;
}

export const DEEPSEEK_MODELS_TIMEOUT_ENV = "MENGBOT_DEEPSEEK_MODELS_TIMEOUT_MS";
/** A warm `dsh --profile acp` answers session/new in ~2 s; the first boot
 * after an install also creates the profile, so leave real headroom. */
export const DEEPSEEK_MODELS_DEFAULT_TIMEOUT_MS = 60_000;

function catalogTimeoutMs(env: Record<string, string | undefined>): number {
  const raw = env[DEEPSEEK_MODELS_TIMEOUT_ENV];
  if (raw === undefined) return DEEPSEEK_MODELS_DEFAULT_TIMEOUT_MS;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 2_147_483_647 ? parsed : DEEPSEEK_MODELS_DEFAULT_TIMEOUT_MS;
}

/** Ask the installed dsh what it offers: initialize, session/new in `cwd`,
 * read the catalog, session/close. Rejects on any failure so the core keeps
 * the last usable catalog; never resolves to an empty or guessed list. */
export function fetchDeepSeekCatalog(
  cli: string,
  env: Record<string, string | undefined>,
  cwd: string,
): Promise<ModelCatalog> {
  return new Promise((resolve, reject) => {
    let child: ReturnType<typeof spawn>;
    try {
      const resolved = resolveCli(cli, ["--profile", "acp"], env);
      child = spawn(resolved.command, resolved.args, { stdio: ["pipe", "pipe", "ignore"], env: env as NodeJS.ProcessEnv, windowsHide: true });
    } catch (error) {
      return reject(error instanceof Error ? error : new Error(String(error)));
    }
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (outcome: { catalog: ModelCatalog } | { error: Error }) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      try {
        child.stdin?.end();
      } catch {}
      try {
        if (child.kill()) {
          const hardKill = setTimeout(() => {
            try {
              child.kill("SIGKILL");
            } catch {}
          }, 1_000);
          hardKill.unref?.();
        }
      } catch {}
      if ("catalog" in outcome) resolve(outcome.catalog);
      else reject(outcome.error);
    };
    timer = setTimeout(() => finish({ error: new Error(`dsh timed out after ${catalogTimeoutMs(env)} ms without answering session/new`) }), catalogTimeoutMs(env));
    child.once("error", (error) => finish({ error }));
    // A child that already exited makes stdin emit EPIPE, and an unhandled stream 'error' crashes the server.
    child.stdin?.on("error", (error) => finish({ error }));
    child.once("close", (code, signal) => finish({ error: new Error(`dsh exited (${signal ?? code}) before answering session/new`) }));

    let buf = "";
    let nextId = 0;
    const send = (method: string, params: unknown): number => {
      nextId += 1;
      try {
        child.stdin!.write(`${JSON.stringify({ jsonrpc: "2.0", id: nextId, method, params })}\n`, (error) => {
          if (error) finish({ error });
        });
      } catch (error) {
        finish({ error: error instanceof Error ? error : new Error(String(error)) });
      }
      return nextId;
    };
    let initId = 0;
    let sessionReqId = 0;
    let closeId = 0;
    let catalog: ModelCatalog | null = null;
    child.stdout?.on("data", (chunk) => {
      buf += String(chunk);
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        let msg: any;
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        if (msg?.id === initId) {
          if (!msg.result) return finish({ error: new Error(`dsh rejected initialize: ${JSON.stringify(msg.error ?? msg)}`) });
          sessionReqId = send("session/new", { cwd, mcpServers: [] });
        } else if (sessionReqId && msg?.id === sessionReqId) {
          const sessionId = typeof msg.result?.sessionId === "string" ? msg.result.sessionId : null;
          try {
            catalog = parseDeepSeekCatalog(msg.result);
          } catch (error) {
            // Best effort: the close is sent, but an unusable answer does not wait on it.
            if (sessionId) send("session/close", { sessionId });
            return finish({ error: error instanceof Error ? error : new Error(String(error)) });
          }
          if (!sessionId) return finish({ catalog });
          // Leave no half-open session behind in dsh's persisted list.
          closeId = send("session/close", { sessionId });
        } else if (closeId && msg?.id === closeId) {
          finish({ catalog: catalog! });
        }
      }
    });
    initId = send("initialize", {
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false } },
      clientInfo: { name: "mengbot", version: "catalog" },
    });
  });
}

export const deepseekSupport: AcpSupport = {
  driverKind: "deepseekAgent",
  displayName: "DeepSeek Harness CLI",
  models: DEEPSEEK_MODELS,
  defaultCli: "dsh",
  nativeSource: "deepseek.acp",
  // dsh's ACP initialize only advertises images when the static route model declares image input, so the engine as a
  // whole is not "images: true". `imageModels` carries the model-level exception: `deepseek-flash` is read natively,
  // every other model keeps the OCR bridge. The route patch is applied per spawn (see deepseekNativeImageArgs).
  images: false,
  imageOcr: true,
  imageModels: DEEPSEEK_NATIVE_IMAGE_MODELS,
  imagesForModel: (model) => deepseekReadsImagesNatively(model),
  loginNote: "DeepSeek Harness has no DeepSeek API key — paste one under Settings → Connections → Model providers, or set DEEPSEEK_API_KEY",

  install: {
    command: {
      darwin: "npm install -g @deepseek-ai/dsh",
      linux: "npm install -g @deepseek-ai/dsh",
      win32: "npm install -g @deepseek-ai/dsh",
    },
    docsUrl: "https://github.com/deepseek-ai/deepseek-harness",
    npmPackage: "@deepseek-ai/dsh",
    needsNode: true,
    // Keyless is "paste a key in Settings", not a terminal sign-in.
    settings: "connections",
  },

  spawnArgs: (config, turn) => {
    const picker = turn.model ? deepseekPickerId(turn.model) ?? turn.model : null;
    const patchArgs = deepseekNativeImageArgs(picker, cachedDshVersion(config.cli || "dsh"));
    return ["--profile", "acp", ...(patchArgs ?? [])];
  },
  // Only this hook can await: learn the CLI version before spawnArgs decides whether `--patch` is safe to pass.
  resolveCommand: async (env, config) => {
    const cli = config.cli || "dsh";
    const cached = dshVersions.get(cli);
    const freshFor = cached?.version ? VERSION_FRESH_MS : VERSION_RETRY_MS;
    if (!cached || Date.now() - cached.at >= freshFor) rememberDshVersion(cli, await probeDshVersion(cli, env));
    writeDeepseekImagePatches();
    return { command: cli };
  },
  credentialEnv: ["DEEPSEEK_API_KEY"],
  // Model and reasoning effort are session config options (see header).
  selectModel: { configId: "model" },
  modelVariants: true,
  resumeMethod: "resume",
  // dsh 0.2 rejects session/resume of a session still open in the same process
  // ("session is already active"), so a turn with new tools needs a new process.
  restartOnMcpChange: true,
  // Refresh only: a fresh profile boot can take long, and startup must not wait on it.
  resolveModels: (env, config) => fetchDeepSeekCatalog(config.cli || "dsh", env, tmpdir()),
  resolveModelsOnCreate: false,

  // The installed CLI's version plus the newest npm release: an update is a one-click npm install in Settings, with the
  // terminal command kept as the fallback. A registry that cannot be reached simply leaves no update notice.
  snapshot: async (env, config): Promise<ProviderSnapshot> => {
    const cli = config.cli || "dsh";
    const version = await new Promise<string | null>((resolve) => {
      execCli(cli, ["--version"], { timeout: 8_000, env }, (error, stdout, stderr) => {
        resolve(error ? null : versionFromProbe(stdout, stderr));
      });
    });
    if (!version) {
      return { state: "unavailable", reason: `\`${cli}\` did not answer --version. Install DeepSeek Harness for this computer, or set its CLI, then check again.` };
    }
    const update = dshUpdateFor(version, await fetchLatestDshVersion());
    return {
      state: "available",
      version,
      authenticated: hasDeepSeekKey(env) || hasDeepSeekAccount(env),
      ...(update ? { update } : {}),
    };
  },

  // initialize advertises no auth methods; the key rides in the child env or
  // dsh's own credential file, so there is nothing to call authenticate for.
  pickAuthMethod: () => null,
  authFailure: "continue",
  isAuthenticated: (env) => hasDeepSeekKey(env) || hasDeepSeekAccount(env),

  resolveTurnModel: (model) => (model ? deepseekWireValue(model) : model),
  fallbackModel: (sessionConfig, catalogDefault) => {
    const { values, current } = offeredWireValues(sessionConfig, "model");
    const wanted = catalogDefault ? deepseekWireValue(catalogDefault) : "";
    if (wanted && values.includes(wanted)) return wanted;
    if (current && values.includes(current)) return current;
    return null;
  },

  /** Model and reasoning are session config options (see header). Chat turns select through SessionModelControls first
   *  and land here with the selected wire pair already current. One-shot calls (connection checks, memory upkeep, side
   *  jobs) have no turn model: an account-only machine has no official API key, so follow the route dsh itself offers
   *  for its DeepSeek Account grant instead of letting session/new's official default fail. A machine with an API key
   *  keeps the official default; no credential at all leaves the default to fail with dsh's own reason. Returns the
   *  picker id the session runs so one-shot usage is booked to the model that answered. */
  async configureSession({ request, sessionId, env, turn, configOptions }) {
    const { values, current } = offeredWireValues({ configOptions }, "model");
    if (!values.length) return;
    let target: string | null;
    if (turn.model) {
      target = offeredModelValue(turn.model, values, current);
      if (!target) throw new Error(`${deepseekSupport.displayName} does not offer model ${deepseekModelName(turn.model)}`);
    } else if (hasDeepSeekAccount(env) && !hasDeepSeekKey(env)) {
      target = offeredAccountValue(values);
      // A grant without an advertised account model cannot be routed here; let dsh's own default failure stand.
      if (!target) return;
    } else {
      return current ? deepseekModelName(current) : undefined;
    }
    if (target === current) return deepseekModelName(target);
    let response: any;
    try {
      response = await request("session/set_config_option", { sessionId, configId: "model", value: target });
    } catch (error) {
      throw new Error(`${deepseekSupport.displayName} could not switch to ${deepseekModelName(target)}: ${error instanceof Error ? error.message : String(error)}`);
    }
    const confirmed = offeredWireValues({ configOptions: response?.configOptions }, "model").current;
    if (confirmed !== target) {
      throw new Error(`${deepseekSupport.displayName} did not confirm the switch to ${deepseekModelName(target)} (still ${confirmed ? deepseekModelName(confirmed) : "unknown"})`);
    }
    return deepseekModelName(target);
  },

  // House convention for ACP harnesses: the persona rides in the prompt text.
  buildPromptText: (turn) => (turn.system ? `${turn.system}\n\n${turn.text}` : turn.text),
};

const AcpDeepSeekDriver = createAcpDriver(deepseekSupport);

/** DeepSeek Harness over ACP, plus the Platform account sign-in that writes the grant dsh already reads. */
export const DeepSeekAgentDriver: typeof AcpDeepSeekDriver = {
  ...AcpDeepSeekDriver,
  async create(input) {
    const instance = await AcpDeepSeekDriver.create(input);
    const environment = () => ({ ...process.env, ...input.environment });
    const auth = new DeepSeekAccountAuth({
      environment,
      onAuthenticated: () => instance.refreshModels?.(),
    });
    const baseSnapshot = instance.snapshot.bind(instance);
    return {
      ...instance,
      async snapshot() {
        const snapshot = await baseSnapshot();
        const env = environment();
        const method = deepSeekAccountToken(env) ? "login" as const : hasDeepSeekKey(env) ? "api-key" as const : undefined;
        return method ? { ...snapshot, account: { ...snapshot.account, method } } : snapshot;
      },
      startAuthentication: () => auth.start(),
      getAuthentication: async (flowId) => auth.get(flowId),
      completeAuthentication: (flowId, callbackUrl) => auth.complete(flowId, callbackUrl),
      cancelAuthentication: () => auth.cancel(),
      signOut: () => auth.signOut(),
      dispose: async () => {
        await auth.dispose();
        await instance.dispose();
      },
    };
  },
};
