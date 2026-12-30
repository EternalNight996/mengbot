import { blankCode, offersSkillCommand } from "../../shared/skill-command";

export type ComposerSlashCommandId = "goal" | "learn" | "setup";

export type ComposerSlashCommand =
  | { kind: "command"; id: ComposerSlashCommandId; label: `/${ComposerSlashCommandId}`; description: string }
  | { kind: "skill"; id: string; label: `/${string}`; description: string }
  | { kind: "plugin"; id: string; label: `#${string}`; description: string; displayName?: string };

export interface SlashSkill {
  name: string;
  description: string;
}

export function skillSlashCommands(skills: readonly SlashSkill[]): ComposerSlashCommand[] {
  return skills
    .filter((skill) => offersSkillCommand(skill.name))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((skill) => ({ kind: "skill", id: skill.name, label: `/${skill.name}`, description: skill.description }));
}

export interface SlashPlugin {
  name: string;
  description?: string;
  /** Friendly label shown in the menu (for example 剪映 for jianying); the inserted token stays `#name`. */
  displayName?: string;
}

/** Enabled MCP plugins of this bot as `#name` rows (plugins always carry the `#` keyword, even when picked from `/`). */
export function pluginSlashCommands(plugins: readonly SlashPlugin[]): ComposerSlashCommand[] {
  const seen = new Set<string>();
  return plugins
    .filter((plugin) => /^[a-z][a-z0-9_-]{0,31}$/.test(plugin.name) && !seen.has(plugin.name) && seen.add(plugin.name))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((plugin) => {
      const displayName = plugin.displayName?.trim();
      return { kind: "plugin", id: plugin.name, label: `#${plugin.name}`, description: plugin.description ?? "", ...(displayName && displayName !== `#${plugin.name}` ? { displayName } : {}) };
    });
}

export function slashCommandMatches(command: ComposerSlashCommand, query: string): boolean {
  const needle = query.toLowerCase();
  // Plugins match by their #name only: a shared generic description must not keep every plugin in a narrowed search.
  if (command.kind === "plugin") return !needle || command.id.toLowerCase().includes(needle) || (command.displayName ?? "").toLowerCase().includes(needle);
  return !needle || command.id.startsWith(needle) || command.description.toLowerCase().includes(needle);
}

export interface ComposerSlashTrigger {
  query: string;
  start: number;
  end: number;
}

function composerTriggerAt(text: string, caretInput: number, symbol: "/" | "#"): ComposerSlashTrigger | null {
  const caret = Math.max(0, Math.min(text.length, Math.floor(caretInput)));
  const prefix = text.slice(0, caret);
  // Plugin search also accepts a friendly name typed in any script (for example `#剪映`); the picked token is still `#id`.
  const match = (symbol === "/" ? /(?:^|\s)\/([a-z0-9_-]*)$/i : /(?:^|\s)#([^\s#]*)$/).exec(prefix);
  if (!match) return null;
  const query = match[1] ?? "";
  const start = caret - query.length - 1;
  return blankCode(text)[start] === symbol ? { query, start, end: caret } : null;
}

export function composerSlashTrigger(text: string, caretInput: number): ComposerSlashTrigger | null {
  return composerTriggerAt(text, caretInput, "/");
}

/** The unfinished `#plugin` token at the caret (start of a message or after whitespace, never inside code). */
export function composerHashTrigger(text: string, caretInput: number): ComposerSlashTrigger | null {
  return composerTriggerAt(text, caretInput, "#");
}

export function goalTextFromComposer(text: string): string | null {
  const match = /^\/goal(?:\s+([\s\S]*))?$/i.exec(text);
  return match ? (match[1] ?? "").trimStart() : null;
}

export function replaceComposerTrigger(
  text: string,
  trigger: ComposerSlashTrigger,
  replacement: string,
): { text: string; caret: number } {
  const next = `${text.slice(0, trigger.start)}${replacement}${text.slice(trigger.end)}`;
  return { text: next, caret: trigger.start + replacement.length };
}

/** Kept for existing callers/tests: a slash and a hash trigger share the same replacement rule. */
export function replaceComposerSlashTrigger(
  text: string,
  trigger: ComposerSlashTrigger,
  replacement: string,
): { text: string; caret: number } {
  return replaceComposerTrigger(text, trigger, replacement);
}

/**
 * Completed keyword tokens in already-sent text (user bubbles, queued rows): every `#plugin` / `/skill`-shaped word at a
 * boundary outside code, regardless of which plugins or skills this bot has today. The composer mirror uses the stricter
 * composerTokenRanges() that only colours names currently available to the bot.
 */
export function keywordTokenRanges(text: string): ComposerTokenRange[] {
  const code = blankCode(text);
  const ranges: ComposerTokenRange[] = [];
  const pattern = /(^|\s)([#/])([a-z][a-z0-9_-]{0,31})(?=\s|$)/gi;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    const start = match.index + match[1]!.length;
    const end = start + 1 + match[3]!.length;
    if (code.slice(start, end) !== text.slice(start, end)) continue;
    ranges.push({ start, end, kind: match[2] === "#" ? "plugin" : "skill" });
  }
  return ranges;
}

function escapeTokenPattern(token: string): string {
  return token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Adds the workbench's reference tokens (for example `#jianying`) to the text actually sent, so the plugin reference stays
 * attached after the composer clears its chips: queued rows, sent bubbles and the model all see it. A token the person
 * already typed is never duplicated.
 */
export function withReferenceTokens(text: string, tokens: readonly string[] | undefined): string {
  if (!tokens?.length) return text;
  const seen = new Set<string>();
  const missing: string[] = [];
  for (const token of tokens) {
    const normalized = token.trim().toLowerCase();
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    const present = new RegExp(`(^|[^a-z0-9_-])${escapeTokenPattern(token.trim())}(?![a-z0-9_-])`, "i").test(text);
    if (!present) missing.push(token.trim());
  }
  return missing.length ? `${missing.join(" ")} ${text}` : text;
}

export type ComposerTokenKind = "plugin" | "skill";

export interface ComposerTokenRange {
  start: number;
  end: number;
  kind: ComposerTokenKind;
}

/**
 * Completed, recognised keyword tokens in the composer mirror: `#plugin` (amber) and `/skill` (violet).
 * Only names currently available to this bot are recognised, at a word boundary and outside code blocks.
 */
export function composerTokenRanges(
  text: string,
  plugins: readonly { name: string }[],
  skills: readonly { name: string }[],
): ComposerTokenRange[] {
  const pluginNames = new Set(plugins.map((plugin) => plugin.name.toLowerCase()));
  const skillNames = new Set(skills.map((skill) => skill.name.toLowerCase()));
  const code = blankCode(text);
  const ranges: ComposerTokenRange[] = [];
  const pattern = /(^|\s)([#/])([a-z][a-z0-9_-]{0,31})(?=\s|$)/gi;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    const symbol = match[2]!;
    const name = match[3]!.toLowerCase();
    const start = match.index + match[1]!.length;
    const end = start + 1 + match[3]!.length;
    if (code.slice(start, end) !== text.slice(start, end)) continue;
    const kind: ComposerTokenKind = symbol === "#" ? "plugin" : "skill";
    if (!(kind === "plugin" ? pluginNames : skillNames).has(name)) continue;
    ranges.push({ start, end, kind });
  }
  return ranges;
}
