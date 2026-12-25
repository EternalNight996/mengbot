// Official MCP install manifests shipped with this build. The canonical copy lives in the market repo
// (data/mcp-install-manifests.json) and is validated before release; shared/mcp-market-installs.ts is generated from
// apps/market/data/mcp-install-manifests.json by scripts/generate-mcp-install-manifests.mjs.

export type McpInstallRuntimeKind = "npx" | "uvx" | "docker" | "python" | "remote";

export interface McpInstallRuntime {
  kind: McpInstallRuntimeKind;
  label: string;
  note?: string;
}

export interface McpInstallInput {
  /** Placeholder / environment variable name used in the config template. */
  key: string;
  label: string;
  required: boolean;
  secret?: boolean;
  default?: string;
  placeholder?: string;
  description?: string;
}

export interface McpInstallReady {
  status: "ready";
  /** Local registry name (1–32 lowercase letters, digits, underscores or hyphens). */
  registryName: string;
  transport: "stdio" | "http" | "sse";
  runtime: McpInstallRuntime;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  inputs: McpInstallInput[];
  auth: { kind: string; note: string };
  provenance: { source: string; upstream?: string; checkedAt: string };
  notes?: string;
}

export interface McpInstallUnavailable {
  status: "unavailable";
  reason: string;
  provenance: { source?: string; checkedAt: string };
}

export type McpInstallManifest = McpInstallReady | McpInstallUnavailable;

export interface McpInstallCatalog {
  format: "mengbot.mcp.installs";
  version: number;
  updatedAt: string;
  items: Record<string, McpInstallManifest>;
}

/** The official manifest for one market id, or undefined when the bundled table has no entry for it. */
export function mcpInstallManifest(catalog: McpInstallCatalog, marketId: string): McpInstallManifest | undefined {
  if (!catalog || !catalog.items || typeof catalog.items !== "object") return undefined;
  return Object.hasOwn(catalog.items, marketId) ? catalog.items[marketId] : undefined;
}

export type McpInstallBuildError =
  | { ok: false; code: "unavailable"; message: string }
  | { ok: false; code: "missing-input"; message: string; missing: string[]; missingKeys?: string[] }
  | { ok: false; code: "invalid-manifest"; message: string };

export interface McpInstallPlan {
  name: string;
  /** Body POSTed to this computer's /api/mcp/servers. It is the same shape the McpServerEditor saves. */
  body: Record<string, unknown>;
  runtime: McpInstallRuntime;
  auth: { kind: string; note: string };
  provenance: McpInstallReady["provenance"];
}

export type McpInstallBuild = { ok: true; plan: McpInstallPlan } | McpInstallBuildError;

const PLACEHOLDER = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g;
const LEFTOVER = /\$\{[A-Za-z_][A-Za-z0-9_]*\}/;
const REGISTRY_NAME = /^[a-z][a-z0-9_-]{0,31}$/u;
const INPUT_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/u;
const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/u;
const HEADER_NAME = /^[A-Za-z0-9-]{1,128}$/u;
const SAFE_COMMAND = /^[A-Za-z0-9_./\\~][A-Za-z0-9_@+./\\:~-]*$/u;
const PROTO_KEYS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"]);
const SHELL_INTERPRETERS: ReadonlySet<string> = new Set(["cmd", "powershell", "pwsh", "sh", "bash", "zsh", "dash", "ksh", "fish", "cscript", "wscript", "mshta", "rundll32", "regsvr32"]);
const RUNTIME_KINDS: ReadonlySet<string> = new Set(["npx", "uvx", "docker", "python", "remote"]);

function hasControl(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function launcherName(command: string): string {
  const head = command.trim().split(/\s+/u)[0] ?? "";
  return head.replaceAll("\\", "/").split("/").pop()?.toLowerCase().replace(/\.(?:exe|cmd|bat|ps1)$/u, "") ?? "";
}

function substitute(template: string, values: Readonly<Record<string, string>>): string | null {
  let missing = false;
  const out = template.replace(PLACEHOLDER, (_all, key: string) => {
    const value = values[key];
    if (typeof value !== "string" || !value) { missing = true; return ""; }
    return value;
  });
  return missing ? null : out;
}

const invalid = (message: string): McpInstallBuildError => ({ ok: false, code: "invalid-manifest", message });

/** Validate the parts of an official manifest the plan builder depends on; the market validator checks the rest at publish time. */
function readyManifestProblem(manifest: McpInstallReady): string | null {
  if (!REGISTRY_NAME.test(manifest.registryName ?? "")) return "安装清单里的注册名不合法。";
  if (!manifest.runtime || typeof manifest.runtime !== "object" || !RUNTIME_KINDS.has(manifest.runtime.kind)) return "安装清单缺少受支持的运行时。";
  if (!Array.isArray(manifest.inputs)) return "安装清单的输入项格式不正确。";
  const keys = new Set<string>();
  for (const input of manifest.inputs) {
    if (!isRecord(input) || typeof input.key !== "string" || !INPUT_KEY.test(input.key) || PROTO_KEYS.has(input.key.toLowerCase())) return "安装清单的输入项缺少合法的 key。";
    if (keys.has(input.key)) return "安装清单的输入项 key 重复。";
    keys.add(input.key);
    if (typeof input.label !== "string") return "安装清单的输入项缺少说明文字。";
  }
  if (manifest.transport === "stdio") {
    if (manifest.runtime.kind === "remote") return "安装清单的传输方式与运行时不一致。";
    if (typeof manifest.command !== "string" || !manifest.command.trim()) return "安装清单缺少启动命令。";
    if (!SAFE_COMMAND.test(manifest.command.trim()) || manifest.command.trim().includes("..") || SHELL_INTERPRETERS.has(launcherName(manifest.command))) return "安装清单里的启动命令不合法。";
    if (manifest.args !== undefined && (!Array.isArray(manifest.args) || manifest.args.some((arg) => typeof arg !== "string"))) return "安装清单的启动参数格式不正确。";
    if (manifest.env !== undefined) {
      if (!isRecord(manifest.env)) return "安装清单的环境变量格式不正确。";
      for (const [key, value] of Object.entries(manifest.env)) {
        if (!ENV_KEY.test(key) || PROTO_KEYS.has(key.toLowerCase()) || typeof value !== "string") return "安装清单的环境变量格式不正确。";
        if (hasControl(value)) return "安装清单里出现了控制字符，已拒绝。";
      }
    }
    return null;
  }
  if (manifest.transport === "http" || manifest.transport === "sse") {
    if (manifest.runtime.kind !== "remote") return "安装清单的传输方式与运行时不一致。";
    if (typeof manifest.url !== "string" || !manifest.url.trim()) return "安装清单缺少远程地址。";
    if (manifest.headers !== undefined) {
      if (!isRecord(manifest.headers)) return "安装清单的请求头格式不正确。";
      for (const [name, value] of Object.entries(manifest.headers)) {
        if (!HEADER_NAME.test(name) || PROTO_KEYS.has(name.toLowerCase()) || typeof value !== "string") return "安装清单的请求头格式不正确。";
        if (hasControl(value)) return `请求头 ${name} 不能包含换行。`;
      }
    }
    return null;
  }
  return "不支持的 MCP 传输方式。";
}

/**
 * Turn one official manifest plus the values the person typed into the exact MCP server body the local API accepts.
 * Secrets stay in memory for this call only: they are never logged, never put into localStorage and never sent anywhere
 * except this computer's loopback server. Input values override manifest defaults; empty optional values are omitted.
 */
export function buildMcpInstallPlan(manifest: McpInstallManifest | undefined, values: Readonly<Record<string, string | undefined>> = {}): McpInstallBuild {
  if (!manifest) return { ok: false, code: "unavailable", message: "没有这条 MCP 服务的安装清单。" };
  if (!isRecord(manifest)) return invalid("安装清单格式不正确。");
  if (manifest.status !== "ready") return { ok: false, code: "unavailable", message: typeof manifest.reason === "string" && manifest.reason.trim() ? manifest.reason : "这条 MCP 服务暂不可安装。" };
  const problem = readyManifestProblem(manifest);
  if (problem) return invalid(problem);
  const provided: Record<string, string> = {};
  const missing: string[] = [];
  const missingKeys: string[] = [];
  for (const input of manifest.inputs) {
    const raw = values[input.key];
    const value = (typeof raw === "string" ? raw : input.default ?? "").trim();
    if (hasControl(value)) return invalid(`输入项 ${input.key} 不能包含控制字符。`);
    if (!value && input.required) { missing.push(input.label || input.key); missingKeys.push(input.key); continue; }
    provided[input.key] = value;
  }
  if (missing.length) return { ok: false, code: "missing-input", message: `请填写：${missing.join("、")}`, missing, missingKeys };
  if (manifest.transport === "stdio") {
    const args: string[] = [];
    for (const arg of manifest.args ?? []) {
      const out = substitute(arg, provided);
      if (out === null || LEFTOVER.test(out)) return invalid("安装参数里还有未填写的占位符。");
      if (hasControl(out)) return invalid("安装清单里出现了换行，已拒绝。");
      args.push(out);
    }
    const env: Record<string, string> = { ...(manifest.env ?? {}) };
    for (const input of manifest.inputs) {
      const value = provided[input.key];
      if (value) env[input.key] = value;
    }
    if (Object.values(env).some((value) => hasControl(value))) return invalid("安装清单里出现了换行，已拒绝。");
    return { ok: true, plan: { name: manifest.registryName, body: { command: manifest.command!, args, env }, runtime: manifest.runtime, auth: manifest.auth, provenance: manifest.provenance } };
  }
  if (manifest.transport !== "http" && manifest.transport !== "sse") return invalid("不支持的 MCP 传输方式。");
  if (!manifest.url) return invalid("安装清单缺少远程地址。");
  const url = substitute(manifest.url, provided);
  if (!url) return invalid("远程地址还有未填写的占位符。");
  if (hasControl(url) || LEFTOVER.test(url)) return invalid("远程地址还有未填写的占位符。");
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return invalid("远程地址必须是 https 且不能内嵌账号密码。");
  } catch { return invalid("远程地址格式不正确。"); }
  const headers: Record<string, string> = {};
  for (const [name, template] of Object.entries(manifest.headers ?? {})) {
    const out = substitute(template, provided);
    if (out === null || LEFTOVER.test(out)) return invalid(`请求头 ${name} 还有未填写的占位符。`);
    if (hasControl(out)) return invalid(`请求头 ${name} 不能包含换行。`);
    headers[name] = out;
  }
  return { ok: true, plan: { name: manifest.registryName, body: { type: manifest.transport, url, headers }, runtime: manifest.runtime, auth: manifest.auth, provenance: manifest.provenance } };
}
