/** A bot's work mode: which working instructions and tool baseline it runs with.
 *  Absent means "standard", so older bots need no migration. */
export const WORK_MODES = ["standard", "chat", "minimal"] as const;
export type WorkMode = (typeof WORK_MODES)[number];

export const DEFAULT_WORK_MODE: WorkMode = "standard";

export function isWorkMode(value: unknown): value is WorkMode {
  return value === "standard" || value === "chat" || value === "minimal";
}

/** Stored values that are absent or not a known mode read as the default "standard". */
export function parseWorkMode(value: unknown): WorkMode {
  return isWorkMode(value) ? value : DEFAULT_WORK_MODE;
}

/** Abstract capabilities a mode asks of its engine. Adapters map each to their
 *  engine's own native tool names, so a mode is stated once and enforced per engine. */
export const TOOL_CAPABILITIES = [
  "fs.read",
  "fs.edit",
  "fs.write",
  "shell.exec",
  "web.search",
  "web.fetch",
  "image.read",
] as const;
export type ToolCapability = (typeof TOOL_CAPABILITIES)[number];

/** The core tools "standard" mode requires from its engine. */
export const STANDARD_MODE_CAPABILITIES: readonly ToolCapability[] = [
  "fs.read",
  "fs.edit",
  "fs.write",
  "shell.exec",
  "web.search",
  "web.fetch",
];

/** "chat" keeps only web search and web fetch; nothing may touch files, the shell or the computer. */
export const CHAT_MODE_CAPABILITIES: readonly ToolCapability[] = ["web.search", "web.fetch"];

/** "minimal" is the comparison baseline: a persistent shell and reading images, nothing else. */
export const MINIMAL_MODE_CAPABILITIES: readonly ToolCapability[] = ["shell.exec", "image.read"];
