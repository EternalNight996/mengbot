// Market MCP install recipes: one canonical shape for what the market publishes and the desktop app installs.
// Shared by the server parser and the renderer, so both accept the same aliases and refuse the same unsafe shapes.

export type MarketMcpTransport = "stdio" | "http" | "sse" | "streamable-http";

/** One env value or header the install recipe declares. A string shorthand becomes { default: value }. */
export interface MarketMcpValueSpec {
  /** The person must supply a value before installing; a usable default satisfies it. */
  required?: boolean;
  /** Short, secret-free explanation shown above the input. */
  description?: string;
  /** A fixed value, used when the person supplies none. Placeholder-looking defaults are dropped and become required. */
  default?: string;
  /** The value is a credential: input is masked and it is never logged or placed in a URL. */
  secret?: boolean;
}

/** OAuth hints a remote recipe may carry. Existing MCP settings hold the client registration. */
export interface MarketMcpOAuthRecipe {
  clientId?: string;
  clientSecret?: string;
  scopes?: string[];
}

interface MarketMcpRecipeBase {
  /** Launcher/runtime hint: npx, uvx, uv, node, python, docker, bunx, pnpm, pipx... Inferred from command when omitted. */
  runtime?: string;
  /** Additional runtime hints the publisher listed (for example ["node", "docker"]). */
  requires?: string[];
}

/** A stdio MCP server the market says how to start. Commands are spawned without a shell; unsafe ones are refused. */
export interface MarketMcpStdioInstallRecipe extends MarketMcpRecipeBase {
  transport: "stdio";
  command: string;
  args?: string[];
  env?: Record<string, MarketMcpValueSpec>;
}

/** A remote MCP server the market says how to reach. Only https addresses without credentials are accepted. */
export interface MarketMcpRemoteInstallRecipe extends MarketMcpRecipeBase {
  transport: "http" | "sse" | "streamable-http";
  url: string;
  headers?: Record<string, MarketMcpValueSpec>;
  oauth?: boolean | MarketMcpOAuthRecipe;
}

export type MarketMcpInstallRecipe = MarketMcpStdioInstallRecipe | MarketMcpRemoteInstallRecipe;

/** One value the install form must ask the person for before saving the recipe. Never carries the value itself. */
export interface MarketMcpInputField {
  name: string;
  target: "env" | "headers";
  description?: string;
  secret: boolean;
}

const isRecordObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const MAX_RECIPE_ARGS = 128;
const MAX_RECIPE_ENV = 64;
const MAX_ARG_LENGTH = 4096;
const MAX_RECIPE_VALUE = 16_384;
// Commands are single executable tokens: no whitespace, shell metacharacters, redirection, or quoting.
const SAFE_COMMAND = /^[A-Za-z0-9_./\\~][A-Za-z0-9_@+./\\:~-]*$/u;
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/u;
const HEADER_NAME = /^[A-Za-z0-9-]{1,128}$/u;
const RUNTIME_HINT = /^[a-z0-9][a-z0-9._-]{0,31}$/u;
function hasControlChars(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}
const PRINTABLE_ASCII = /^[\x20-\x7e]+$/u;
const SCOPES = /^[\x21\x23-\x5b\x5d-\x7e]+$/u;
const PROTO_KEYS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"]);
const SHELL_INTERPRETERS: ReadonlySet<string> = new Set([
  "cmd", "powershell", "pwsh", "sh", "bash", "zsh", "dash", "ksh", "fish", "cscript", "wscript", "mshta", "rundll32", "regsvr32",
]);
const RUNTIME_ALIASES: Record<string, string> = {
  nodejs: "node", node: "node", npx: "npx", npm: "npm", pnpm: "pnpm", bun: "bun", bunx: "bunx", deno: "deno",
  uv: "uv", uvx: "uvx", pipx: "pipx", docker: "docker", python: "python", python3: "python", py: "python",
};
const DANGEROUS_RECIPE_KEYS = ["shell", "sudo", "runAsRoot", "runAsAdmin", "dangerouslySkipPermissions", "preinstall", "postinstall", "hooks"] as const;

/** Whether a market-supplied "default" is really a placeholder the person has to replace. */
export function isMarketMcpPlaceholder(value: string): boolean {
  const text = value.trim();
  if (!text) return true;
  if (/^\$\{?[A-Za-z_][A-Za-z0-9_]*\}?$/u.test(text)) return true;
  if (/^<[^<>]{1,80}>$/u.test(text)) return true;
  if (/^(?:your|YOUR)[_-][A-Za-z0-9_-]+$/u.test(text)) return true;
  if (/^(?:changeme|change_me|change-me|replace[_-]?me|placeholder|todo)$/iu.test(text)) return true;
  if (/^(?:x{3,}|\*{3,}|\.{3,})$/iu.test(text)) return true;
  return false;
}

function secretLookingName(name: string): boolean {
  return /(?:key|token|secret|password|passwd|authorization|auth|cookie|credential)/iu.test(name);
}

function canonicalTransport(value: unknown): MarketMcpTransport | null {
  if (isRecordObject(value)) return canonicalTransport(value.type ?? value.kind ?? value.transport ?? value.protocol);
  if (typeof value !== "string") return null;
  const compact = value.trim().toLowerCase().replace(/[\s_-]+/gu, "");
  if (compact === "stdio") return "stdio";
  if (compact === "sse") return "sse";
  if (compact === "http") return "http";
  if (compact === "streamablehttp" || compact === "streamable") return "streamable-http";
  if (compact === "local" || compact === "command" || compact === "process") return "stdio";
  return null;
}

function normalizeRuntime(value: unknown): string[] {
  const out: string[] = [];
  const add = (raw: unknown) => {
    if (typeof raw !== "string") return;
    const token = raw.trim().toLowerCase();
    if (!token) return;
    const canonical = RUNTIME_ALIASES[token] ?? token.replace(/\.(?:exe|cmd|bat|ps1)$/u, "");
    if (RUNTIME_HINT.test(canonical) && !out.includes(canonical) && out.length < 16) out.push(canonical);
  };
  const visit = (raw: unknown) => {
    if (typeof raw === "string") { add(raw); return; }
    if (Array.isArray(raw)) { for (const item of raw.slice(0, 16)) visit(item); return; }
    if (!isRecordObject(raw)) return;
    if (typeof raw.command === "string") add(raw.command);
    if (typeof raw.runtime === "string") add(raw.runtime);
    if (typeof raw.launcher === "string") add(raw.launcher);
    if (typeof raw.name === "string") add(raw.name);
    for (const [key, flag] of Object.entries(raw)) if (flag === true) add(key);
  };
  visit(value);
  return out;
}

function capability(raw: Record<string, unknown>, keys: readonly string[]): unknown {
  for (const key of keys) if (raw[key] !== undefined && raw[key] !== null) return raw[key];
  return undefined;
}

type FieldKind = "env" | "headers";

/** One requiredEnv / env / headers declaration in any of the shapes the market or a publisher config may use. */
function normalizeValueRecord(value: unknown, kind: FieldKind): Record<string, MarketMcpValueSpec> | null {
  const out: Record<string, MarketMcpValueSpec> = {};
  const namePattern = kind === "env" ? ENV_NAME : HEADER_NAME;
  const addOne = (name: unknown, specRaw: unknown, forcedRequired: boolean): boolean => {
    if (typeof name !== "string") return false;
    const key = name.trim();
    if (!namePattern.test(key) || PROTO_KEYS.has(key.toLowerCase())) return false;
    if (typeof specRaw === "string") {
      if (specRaw.length > MAX_RECIPE_VALUE || hasControlChars(specRaw)) return false;
      if (isMarketMcpPlaceholder(specRaw)) out[key] = { required: true, secret: secretLookingName(key) || /^\$/u.test(specRaw.trim()) };
      else out[key] = { default: specRaw };
      return true;
    }
    if (specRaw === true) {
      out[key] = { required: true, ...(secretLookingName(key) ? { secret: true } : {}) };
      return true;
    }
    if (!isRecordObject(specRaw)) return false;
    const spec: MarketMcpValueSpec = {};
    if (typeof specRaw.description === "string") {
      const description = specRaw.description.trim().slice(0, 240);
      if (description && !hasControlChars(description)) spec.description = description;
    }
    if (typeof specRaw.default === "string") {
      const fallback = specRaw.default;
      if (fallback.length > MAX_RECIPE_VALUE || hasControlChars(fallback)) return false;
      if (isMarketMcpPlaceholder(fallback)) {
        spec.required = true;
        if (secretLookingName(key)) spec.secret = true;
      } else spec.default = fallback;
    } else if (specRaw.default !== undefined && specRaw.default !== null) return false;
    if (specRaw.secret === true) spec.secret = true;
    if (specRaw.required === true || forcedRequired) spec.required = true;
    if (specRaw.optional === true) delete spec.required;
    out[key] = spec;
    return true;
  };
  if (Array.isArray(value)) {
    for (const item of value.slice(0, MAX_RECIPE_ENV + 1)) {
      if (typeof item === "string") {
        if (!addOne(item, true, true)) return null;
      } else if (isRecordObject(item)) {
        const spec = { ...item };
        delete spec.name;
        if (!addOne(item.name, Object.keys(spec).length ? spec : true, true)) return null;
      } else return null;
    }
  } else if (isRecordObject(value)) {
    for (const [key, item] of Object.entries(value)) {
      if (!addOne(key, item, false)) return null;
      if (Object.keys(out).length > MAX_RECIPE_ENV) return null;
    }
  } else if (value !== undefined && value !== null) return null;
  return out;
}

function normalizeOAuth(value: unknown): boolean | MarketMcpOAuthRecipe | undefined {
  if (value === true) return true;
  if (!isRecordObject(value)) return undefined;
  const recipe: MarketMcpOAuthRecipe = {};
  if (typeof value.clientId === "string") {
    const clientId = value.clientId.trim();
    if (clientId && clientId.length <= 512 && PRINTABLE_ASCII.test(clientId)) recipe.clientId = clientId;
  }
  if (typeof value.clientSecret === "string" && value.clientSecret && value.clientSecret.length <= 4096 && PRINTABLE_ASCII.test(value.clientSecret)) {
    recipe.clientSecret = value.clientSecret;
  }
  if (Array.isArray(value.scopes)) {
    const scopes = value.scopes.filter((scope): scope is string => typeof scope === "string" && scope.length <= 256 && SCOPES.test(scope));
    if (scopes.length) recipe.scopes = scopes.slice(0, 32);
  }
  return Object.keys(recipe).length ? recipe : true;
}

function runtimeFields(raw: Record<string, unknown>): Pick<MarketMcpRecipeBase, "runtime" | "requires"> {
  const explicitRuntime = normalizeRuntime(capability(raw, ["runtime", "requiredRuntime", "runner"]));
  const requires = normalizeRuntime(capability(raw, ["requires", "requiredRuntimes", "runtimes"]));
  const runtime = explicitRuntime[0];
  const rest = requires.filter((item) => item !== runtime);
  const out: Pick<MarketMcpRecipeBase, "runtime" | "requires"> = {};
  if (runtime) out.runtime = runtime;
  if (rest.length) out.requires = rest;
  return out;
}

function inferredRuntime(command: string): string | undefined {
  const head = command.trim().split(/\s+/u)[0] ?? "";
  const name = head.replaceAll("\\", "/").split("/").pop()?.toLowerCase().replace(/\.(?:exe|cmd|bat|ps1)$/u, "") ?? "";
  return RUNTIME_ALIASES[name] ?? (RUNTIME_HINT.test(name) ? name : undefined);
}

/** Normalize one candidate install block into the canonical recipe; undefined when absent, incomplete, or unsafe. */
function normalizeRecipe(raw: Record<string, unknown>, depth: number): MarketMcpInstallRecipe | undefined {
  if (depth > 4) return undefined;
  // Refuse a recipe that asks for a shell or lifecycle hook: the client only starts a fixed command without a shell.
  for (const key of DANGEROUS_RECIPE_KEYS) {
    const dangerous = raw[key];
    if (dangerous !== undefined && dangerous !== null && dangerous !== false) return undefined;
  }
  // Publisher configs often wrap one server in an mcpServers / servers map, or nest it under `server` / `install`.
  for (const key of ["mcpServers", "servers", "server", "install", "config", "connection", "mcp"]) {
    const nested = raw[key];
    if (Array.isArray(nested)) {
      for (const item of nested.slice(0, 8)) {
        if (!isRecordObject(item)) continue;
        const found = normalizeRecipe(item, depth + 1);
        if (found) return found;
      }
    } else if (isRecordObject(nested)) {
      const hasOwnFields = ["command", "cmd", "url", "endpoint", "transport", "type"].some((field) => nested[field] !== undefined);
      const namedMap = key === "mcpServers" || key === "servers";
      if (namedMap && !hasOwnFields) {
        for (const item of Object.values(nested).slice(0, 8)) {
          if (!isRecordObject(item)) continue;
          const found = normalizeRecipe(item, depth + 1);
          if (found) return found;
        }
      } else {
        const found = normalizeRecipe(nested, depth + 1);
        if (found) return found;
      }
    }
  }
  const rawCommand = capability(raw, ["command", "cmd", "executable"]);
  const rawUrl = capability(raw, ["url", "endpoint", "serverUrl", "uri"]);
  let transport = capability(raw, ["transport", "protocol"]);
  if (transport === undefined || transport === null) transport = raw.type;
  const explicit = canonicalTransport(transport);
  const command = typeof rawCommand === "string" ? rawCommand.trim() : undefined;
  const urlText = typeof rawUrl === "string" ? rawUrl.trim() : undefined;
  const wanted = explicit ?? (command ? "stdio" : urlText ? "http" : null);
  if (!wanted) return undefined;
  if (wanted === "stdio") {
    if (!command || command.length > 512 || !SAFE_COMMAND.test(command) || command.includes("..")) return undefined;
    const launcher = command.replaceAll("\\", "/").split("/").pop()?.toLowerCase().replace(/\.(?:exe|cmd|bat|ps1)$/u, "") ?? "";
    if (SHELL_INTERPRETERS.has(launcher)) return undefined;
    const rawArgs = capability(raw, ["args", "arguments", "argv"]);
    let args: string[] | undefined;
    if (rawArgs !== undefined && rawArgs !== null) {
      if (!Array.isArray(rawArgs) || rawArgs.length > MAX_RECIPE_ARGS) return undefined;
      const normalized: string[] = [];
      for (const arg of rawArgs) {
        if (typeof arg !== "string" || arg.length > MAX_ARG_LENGTH || hasControlChars(arg)) return undefined;
        normalized.push(arg);
      }
      if (normalized.length) args = normalized;
    }
    const env = normalizeValueRecord(capability(raw, ["env", "environment"]), "env");
    if (env === null) return undefined;
    const requiredEnv = normalizeValueRecord(capability(raw, ["requiredEnv", "requiredEnvironment"]), "env");
    if (requiredEnv === null) return undefined;
    for (const [key, spec] of Object.entries(requiredEnv)) env[key] = { ...(env[key] ?? {}), ...spec, required: true };
    const fields = runtimeFields(raw);
    const runtime = fields.runtime ?? inferredRuntime(command);
    const requires = (fields.requires ?? []).filter((item) => item !== runtime);
    return {
      transport: "stdio",
      command,
      ...(args ? { args } : {}),
      ...(Object.keys(env).length ? { env } : {}),
      ...(runtime ? { runtime } : {}),
      ...(requires.length ? { requires } : {}),
    };
  }
  if (!urlText || urlText.length > 2048) return undefined;
  let parsed: URL;
  try { parsed = new URL(urlText); } catch { return undefined; }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) return undefined;
  let headers = normalizeValueRecord(capability(raw, ["headers", "header"]), "headers");
  if (headers === null) return undefined;
  const requiredHeaders = normalizeValueRecord(capability(raw, ["requiredHeaders"]), "headers");
  if (requiredHeaders === null) return undefined;
  for (const [key, spec] of Object.entries(requiredHeaders)) headers[key] = { ...(headers[key] ?? {}), ...spec, required: true };
  const oauth = normalizeOAuth(raw.oauth);
  const fields = runtimeFields(raw);
  return {
    transport: wanted,
    url: parsed.toString(),
    ...(Object.keys(headers).length ? { headers } : {}),
    ...(oauth !== undefined ? { oauth } : {}),
    ...fields,
  };
}

/** Read and validate the optional install recipe on a market entry. Never throws: a missing or unsafe recipe is undefined. */
export function normalizeMarketMcpInstall(raw: unknown, depth = 0): MarketMcpInstallRecipe | undefined {
  if (!isRecordObject(raw) || depth > 4) return undefined;
  const candidates: unknown[] = [];
  for (const key of ["install", "mcp", "connection", "config", "mcpConfig", "mcpServers", "servers"]) {
    if (raw[key] !== undefined && raw[key] !== null) candidates.push(raw[key]);
  }
  candidates.push(raw);
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      for (const item of candidate.slice(0, 8)) {
        if (!isRecordObject(item)) continue;
        const recipe = normalizeRecipe(item, depth + 1);
        if (recipe) return recipe;
      }
    } else if (isRecordObject(candidate)) {
      const recipe = normalizeRecipe(candidate, depth + 1);
      if (recipe) return recipe;
    }
  }
  return undefined;
}

/** The values a person must fill before this recipe can be saved: required fields, and secrets with no usable default. */
export function marketMcpInputFields(recipe: MarketMcpInstallRecipe): MarketMcpInputField[] {
  const entries = recipe.transport === "stdio" ? Object.entries(recipe.env ?? {}) : Object.entries(recipe.headers ?? {});
  const fields: MarketMcpInputField[] = [];
  for (const [name, spec] of entries) {
    const hasDefault = typeof spec.default === "string" && spec.default.trim() !== "";
    if ((spec.required === true || spec.secret === true) && !hasDefault) {
      fields.push({
        name,
        target: recipe.transport === "stdio" ? "env" : "headers",
        ...(spec.description ? { description: spec.description } : {}),
        secret: spec.secret === true || secretLookingName(name),
      });
    }
  }
  return fields;
}
