// The one short line a trace shows beside a tool: the query, the page, the action. Typed text, messages and file bodies are
// never kept, and every line passes the secret redaction before it is stored.
import { redactSecretsInText } from "../../shared/redact.ts";
import { TOOL_NAMESPACE } from "../../shared/tool-surface.ts";

export const DETAIL_MAX = 80;
export const ERROR_MAX = 120;

const clip = (text: string, max: number): string | undefined => {
  const flat = redactSecretsInText(text.replace(/\s+/g, " ").trim());
  if (!flat) return undefined;
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

function fieldsOf(input: unknown): Record<string, unknown> | null {
  if (input && typeof input === "object" && !Array.isArray(input)) return input as Record<string, unknown>;
  if (typeof input !== "string" || !/^\s*\{/.test(input)) return null;
  try {
    const parsed: unknown = JSON.parse(input);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function pageOf(raw: string): string | undefined {
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    const path = url.pathname === "/" ? "" : url.pathname;
    return `${url.host.replace(/^www\./, "")}${path}`;
  } catch {
    return undefined;
  }
}

const QUERY_KEYS = ["query", "q", "search", "search_query", "pattern", "searchTerm"];
const PAGE_KEYS = ["url", "uri", "href", "link"];
const FILE_KEYS = ["file_path", "filePath", "path", "notebook_path", "file"];
const ACTION_KEYS = ["action", "operation", "method", "kind"];

/** A tool's detail from its call: a shell summary, a parsed preview, or nothing. Never the raw arguments. */
export function toolDetail(name: string, input: unknown, summary?: string): string | undefined {
  if (summary) return clip(summary, DETAIL_MAX);
  const fields = fieldsOf(input);
  if (!fields) return undefined;
  const text = (key: string) => typeof fields[key] === "string" ? (fields[key] as string) : undefined;
  for (const key of QUERY_KEYS) if (text(key)) return clip(text(key)!, DETAIL_MAX);
  for (const key of PAGE_KEYS) {
    const page = text(key) && pageOf(text(key)!);
    if (page) return clip(page, DETAIL_MAX);
  }
  for (const key of FILE_KEYS) {
    const path = text(key);
    if (path) return clip(path.split(/[\\/]/).filter(Boolean).slice(-2).join("/"), DETAIL_MAX);
  }
  if (text("command")) return clip(text("command")!, DETAIL_MAX);
  const bare = name.replace(TOOL_NAMESPACE, "");
  for (const key of ACTION_KEYS) if (text(key)) return clip(text(key)!.replace(/[_-]+/g, " "), DETAIL_MAX);
  if (typeof fields.name === "string" && /^(?:use_tool|call_tool)$/.test(bare)) return clip(fields.name, DETAIL_MAX);
  if (Array.isArray(fields.coordinate) && fields.coordinate.length === 2) return clip(`at ${fields.coordinate.join(", ")}`, DETAIL_MAX);
  return undefined;
}

/** A page title a browser tool reported, when its output states one. */
export function pageTitle(output: unknown): string | undefined {
  if (typeof output !== "string") return undefined;
  const match = /(?:^|\n|"|\b)(?:page )?title["']?\s*[:=]\s*["']?([^"'\n]{1,120})/i.exec(output);
  return match ? clip(match[1]!, 60) : undefined;
}

/** 从 JSON 形态的错误里挖出那句人话：ACP/引擎常把整个 rpc 错误对象塞进 output。 */
function messageOfJson(output: string): string | undefined {
  const trimmed = output.trim();
  if (!/^[[{]/.test(trimmed)) return undefined;
  const parsed = (() => {
    try { return JSON.parse(trimmed) as unknown; } catch { return undefined; }
  })();
  if (parsed === undefined) return undefined;
  // 广度优先找第一个像消息的字符串，别把整棵对象拼进一行。
  const queue: unknown[] = [parsed];
  for (let guard = 0; queue.length && guard < 40; guard += 1) {
    const node = queue.shift();
    if (typeof node === "string") {
      const line = node.replace(/\s+/g, " ").trim();
      if (line && /[A-Za-z\u4e00-\u9fa5]/.test(line)) return line;
      continue;
    }
    if (Array.isArray(node)) { queue.push(...node.slice(0, 20)); continue; }
    if (node && typeof node === "object") {
      const record = node as Record<string, unknown>;
      for (const key of ["message", "error", "detail", "reason", "text"]) {
        if (record[key] !== undefined) queue.unshift(record[key]);
      }
      queue.push(...Object.values(record).slice(0, 20));
    }
  }
  return undefined;
}

export function errorLine(output: unknown): string | undefined {
  if (typeof output !== "string") return undefined;
  const lines = output.split("\n").map((line) => line.trim()).filter(Boolean);
  const first = lines[0];
  if (!first) return undefined;
  // 只见一行「[」对读日志的人毫无用处：能解析出消息就用消息，否则跳到第一句像话的文字。
  const fromJson = messageOfJson(output);
  if (fromJson) return clip(fromJson, ERROR_MAX);
  const sentence = lines.find((line) => /[A-Za-z\u4e00-\u9fa5]/.test(line));
  return clip(sentence ?? first, ERROR_MAX);
}
