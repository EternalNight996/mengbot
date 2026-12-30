// The one tool a Seeduplex voice call may call while "allow the bot to act for me during this call" is on.
//
// The voice model never receives MengBot's real tool schemas. It can only hand a natural-language request back to the
// bot through this narrow bridge; the bot then runs its normal engine turn (acceptDirectSend) with its own tools,
// memory, permissions and approvals. botId/threadId are fixed by the call, never chosen by the model.
//
// Beside it (same switch, same server-side gate) the call may declare mengbot_computer_action for structured pointer
// gestures that execute directly in the desktop host without a bot turn; see live-fast-tool.ts / live-fast-actions.ts.
import { MENGBOT_COMPUTER_ACTION_TOOL } from "./live-fast-tool.ts";

/** The natural-language delegation tool of the call bridge. */
export const MENGBOT_OPERATE_TOOL_NAME = "mengbot_operate";

/** Longest spoken request (characters) forwarded to the bot for one tool call. */
export const LIVE_BRIDGE_REQUEST_MAX_CHARS = 4_000;
/** Longest raw arguments JSON string read from a vendor event. */
export const LIVE_BRIDGE_ARGUMENTS_MAX_CHARS = 32_000;
/** Longest result text returned to the voice model for one tool call. */
export const LIVE_BRIDGE_RESULT_MAX_CHARS = 4_000;

/** Standard JSON Schema function definition, as the Seeduplex session.create / session.update `tools` array expects. */
export interface LiveBridgeTool {
  readonly type: "function";
  readonly name: string;
  readonly description: string;
  readonly parameters: {
    readonly type: "object";
    readonly properties: Readonly<Record<string, unknown>>;
    readonly required?: readonly string[];
    readonly additionalProperties?: boolean;
    readonly [key: string]: unknown;
  };
}

export const MENGBOT_OPERATE_TOOL: LiveBridgeTool = {
  type: "function",
  name: MENGBOT_OPERATE_TOOL_NAME,
  description: "把需要实际动手的请求交给 MengBot 机器人本体执行：发消息/邮件、查资料或搜索、打开或操作电脑上的软件与浏览器、读写文件、使用已连接的应用或 MCP 工具、记住或查询事情，以及任何需要在本次对话之外产生实际结果的操作，都必须调用本工具。参数 request 是用户的完整请求，尽量保留原话和关键细节（对象、内容、时间、地点）。纯闲聊、问候、复述或解释不需要调用。工具返回 {ok:true,result} 表示已完成，返回 {ok:false,error} 表示失败或超时，必须如实告知用户。",
  parameters: {
    type: "object",
    properties: {
      request: { type: "string", description: "用户要机器人做的事，用自然语言完整描述，尽量保留原话与关键细节（对象、内容、时间、地点）。" },
    },
    required: ["request"],
    additionalProperties: false,
  },
};

/** The tools array handed to Seeduplex when the per-bot switch is on: the untouched delegation tool plus the
 * structured pointer fast lane. Returns undefined when it is off: no tools are declared at all. */
export function seeduplexBridgeTools(enabled: boolean): readonly LiveBridgeTool[] | undefined {
  return enabled ? [MENGBOT_OPERATE_TOOL, MENGBOT_COMPUTER_ACTION_TOOL] : undefined;
}

export type ParsedBridgeRequest = { ok: true; request: string } | { ok: false; error: string };

/**
 * Reads the arguments JSON of a mengbot_operate call. Requires an object with a non-blank string `request`; the request
 * is trimmed, stripped of NULs and clipped to LIVE_BRIDGE_REQUEST_MAX_CHARS. Never throws.
 */
export function parseBridgeRequest(raw: string): ParsedBridgeRequest {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) return { ok: false, error: "没有收到要执行的内容（工具参数为空）。" };
  if (text.length > LIVE_BRIDGE_ARGUMENTS_MAX_CHARS) return { ok: false, error: "这次请求的内容太长，无法交给机器人执行。" };
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { return { ok: false, error: "这次请求的参数格式不正确，无法交给机器人执行。" }; }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { ok: false, error: "这次请求的参数格式不正确，无法交给机器人执行。" };
  const value = (parsed as Record<string, unknown>).request;
  if (typeof value !== "string") return { ok: false, error: "这次请求没有说明要机器人做什么。" };
  const request = value.replaceAll("\u0000", "").trim().slice(0, LIVE_BRIDGE_REQUEST_MAX_CHARS).trim();
  if (!request) return { ok: false, error: "这次请求没有说明要机器人做什么。" };
  return { ok: true, request };
}

/**
 * The `content[0].text` sent back to the voice model for one tool call: a JSON string {ok:true,result} or
 * {ok:false,error}. Result text is bounded to LIVE_BRIDGE_RESULT_MAX_CHARS. Never throws.
 */
export function bridgeToolResultContent(result: { ok: boolean; text: string }): string {
  const raw = typeof result.text === "string" ? result.text.replaceAll("\u0000", "").trim() : "";
  const text = raw.length > LIVE_BRIDGE_RESULT_MAX_CHARS ? `${raw.slice(0, LIVE_BRIDGE_RESULT_MAX_CHARS - 2).trimEnd()} …` : raw;
  return JSON.stringify(result.ok ? { ok: true, result: text } : { ok: false, error: text || "机器人没有返回结果。" });
}
