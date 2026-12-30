// 工作模式的工具收窄：模式能力集 → 各引擎自己的 native 工具名，再与用户已有 toolScope 取交集。
// 纯函数，服务端与测试共用；不放宽任何用户限制，也不假装在不支持的引擎上生效。
import { allowsTool, type ToolScope } from "./tool-scope.ts";
import type { ToolCapability, WorkMode } from "./work-mode.ts";
import { CHAT_MODE_CAPABILITIES, MINIMAL_MODE_CAPABILITIES } from "./work-mode.ts";

/** 一个引擎能真正按回合强制收窄 native 工具的机制。 */
export type WorkModeEngineMechanism =
  /** Claude Code：按回合 `--tools <内置工具名列表>`，同时用有效 toolScope 去掉全部外部 MCP 挂载。 */
  | "claude-builtin-tools"
  /** Pi：扩展用 setActiveTools/getActiveTools 在工具调用与请求体两层过滤。 */
  | "pi-active-tools";

export type WorkModeEngineSpec = {
  mechanism: WorkModeEngineMechanism;
  /** 抽象能力 → 该引擎自己的 native 工具名；缺哪项，依赖它的模式就不支持。 */
  tools: Partial<Record<ToolCapability, string>>;
};

/**
 * 引擎支持矩阵（driverKind → 机制与 native 工具名）。
 *
 * 已支持：
 * - claudeAgent：`claude --tools` 限定内置工具（Read/Edit/Write/Bash/WebSearch/WebFetch，图片也走 Read），
 *   有效 scope 的 allow 只含 native 选择子，使所有外部 MCP（agents/browser/computer/自定义）卸载。
 *   支持 chat（WebSearch、WebFetch）与 minimal（Bash、Read）。
 * - piAgent：Pi 内置工具 read/edit/write/bash 可被 setActiveTools 限制；没有内置的联网搜索/抓取工具，
 *   所以只有 minimal（bash、read）可用，chat 拒绝。
 *
 * 明确不支持（内核里没有按回合一刀切到 native 工具列表的执行接口，或无法证明其生效）：
 * - codex：只有 guest 级 features 开关（shell_tool/unified_exec/view_image/web_search）与 MCP 门，没有
 *   通用 native 工具清单；不能把 chat/minimal 精确表达出来。
 * - dshGui / dshDesktop：DSH ACP 没有 toolScopeSessionParams，mcp-only；无法限制其自带工具。
 * - grokAgent（ACP）：虽有 toolScopeSessionParams，但注册表里没有联网搜索/抓取原生工具，读图能力也未验证。
 * - geminiAgent / kimiAgent / droidAgent / cursorAgent / opencodeGo / qwenAgent / hermesAgent / clineAgent /
 *   copilotAgent / deepseekAgent / customAcp / antigravityAgent / museCode：ACP 未提供 toolScopeSessionParams，
 *   narrowsNativeTools 时一律拒绝。
 * - openai-compat / mistral / minimax / cerebras / groq / greenference / meta（以及 openai-responses 一类 API
 *   对话驱动）：它们只有 MCP 工具与 ask_user，没有可收窄的 native 文件/终端/联网工具。
 * - 任何未知 driverKind：无法判定，按不支持处理，在回合开始前明确失败。
 */
export const WORK_MODE_ENGINE_SUPPORT: Readonly<Record<string, WorkModeEngineSpec>> = {
  claudeAgent: {
    mechanism: "claude-builtin-tools",
    tools: {
      "fs.read": "Read",
      "fs.edit": "Edit",
      "fs.write": "Write",
      "shell.exec": "Bash",
      "web.search": "WebSearch",
      "web.fetch": "WebFetch",
      "image.read": "Read",
    },
  },
  piAgent: {
    mechanism: "pi-active-tools",
    tools: {
      "fs.read": "read",
      "fs.edit": "edit",
      "fs.write": "write",
      "shell.exec": "bash",
      "image.read": "read",
    },
  },
};

const MODE_LABEL: Record<WorkMode, string> = { standard: "标准", chat: "纯聊天", minimal: "极简" };

function modeCapabilities(mode: WorkMode): readonly ToolCapability[] {
  return mode === "chat" ? CHAT_MODE_CAPABILITIES : mode === "minimal" ? MINIMAL_MODE_CAPABILITIES : [];
}

/** 某引擎能否跑某档模式：standard 永远可以；其他档要求引擎映射覆盖该档全部能力。 */
export function workModeEngineSupports(mode: WorkMode, driverKind: string | undefined): boolean {
  if (mode === "standard") return true;
  const spec = driverKind === undefined ? undefined : WORK_MODE_ENGINE_SUPPORT[driverKind];
  if (!spec) return false;
  return modeCapabilities(mode).every((capability) => spec.tools[capability] !== undefined);
}

/** 引擎不支持时的可读拒绝文案（服务端 409 与回合失败共用）。 */
export function workModeUnsupportedMessage(mode: WorkMode, driverKind?: string): string {
  const engine = driverKind ? `（${driverKind}）` : "";
  return `当前引擎${engine}不支持「${MODE_LABEL[mode]}」工作模式，请改用标准模式或更换引擎`;
}

export type WorkModeScopeResult =
  | { ok: true; scope: ToolScope; tools: string[] }
  | { ok: false; code: "work_mode_unsupported"; error: string };

/**
 * 计算一回合的有效工具范围（mode ∩ 用户 toolScope）：
 * - 仅非标准模式使用；standard 调用方保持用户原 scope 不动。
 * - allow：只放行“模式所需且用户允许、未被用户 deny”的 native 工具；
 * - deny：保留用户原有的全部 deny（用户显式禁用永远优先）。
 * - 引擎不支持该档时返回可读错误，绝不退回全工具或用户原 scope。
 */
export function workModeEffectiveScope(mode: WorkMode, userScope: ToolScope | undefined, driverKind: string | undefined): WorkModeScopeResult {
  if (mode === "standard") return { ok: true, scope: userScope ?? {}, tools: [] };
  if (!workModeEngineSupports(mode, driverKind)) {
    return { ok: false, code: "work_mode_unsupported", error: workModeUnsupportedMessage(mode, driverKind) };
  }
  const spec = WORK_MODE_ENGINE_SUPPORT[driverKind!]!;
  const names = [...new Set(modeCapabilities(mode).map((capability) => spec.tools[capability]!))];
  const allowed = names.filter((name) => allowsTool(userScope, { kind: "native", name }));
  const deny = [...new Set(userScope?.deny ?? [])];
  return {
    ok: true,
    scope: { allow: allowed.map((name) => `native:${name}`), ...(deny.length ? { deny } : {}) },
    tools: allowed,
  };
}

/** 该引擎是否自带编码系统提示词（决定 standard 注入完整基线还是短增量）。 */
export const NATIVE_CODING_PROMPT_ENGINES: ReadonlySet<string> = new Set([
  "claudeAgent", "codex", "piAgent", "dshGui", "dshDesktop",
  "grokAgent", "geminiAgent", "kimiAgent", "droidAgent", "cursorAgent", "opencodeGo", "qwenAgent",
  "hermesAgent", "clineAgent", "copilotAgent", "deepseekAgent", "customAcp", "antigravityAgent", "museCode",
]);

/** 无法判定（未知或空 driverKind）时按 false：注入完整基线，保证新 bot 有指令可用。 */
export function nativeCodingPromptForDriver(driverKind: string | undefined): boolean {
  return driverKind !== undefined && NATIVE_CODING_PROMPT_ENGINES.has(driverKind);
}
