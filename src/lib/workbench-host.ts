import rootPackage from "../../package.json";
import {
  createOfficialWorkbenchRegistry,
  workbenchHostFacts,
  type WorkbenchPackage,
  type WorkbenchRegistry,
} from "../../shared/workbench/index.ts";
import type { LocaleKey } from "@/locales";
import { activeLocale, t } from "./i18n";

/**
 * Browser-side read helpers for the official, built-in workbench manifests.
 *
 * Manifests only describe the gallery and task cards. Whether a task may actually start is
 * decided by the host API (src/lib/workbench-api.ts): the browser never writes role guidance into
 * a draft and never keeps an execution switch in localStorage.
 */

/** The app version the host advertises to workbench compatibility ranges. */
export function hostAppVersion(): string {
  // __APP_VERSION__ is injected by Vite at build time and absent under vitest.
  if (typeof __APP_VERSION__ === "string" && __APP_VERSION__) return __APP_VERSION__;
  return (rootPackage as { version?: string }).version ?? "0.0.0";
}

let cachedRegistry: { locale: string; registry: WorkbenchRegistry } | null = null;

/**
 * The registry of official, built-in workbenches for the active locale.
 * Re-translated when the UI language changes; callers read it during render so
 * a language switch followed by a re-render picks up the new copy.
 */
export function officialWorkbenchRegistry(locale: string = activeLocale()): WorkbenchRegistry {
  if (cachedRegistry?.locale === locale) return cachedRegistry.registry;
  const registry = createOfficialWorkbenchRegistry(workbenchHostFacts(hostAppVersion()), (key) => t(key as unknown as LocaleKey));
  cachedRegistry = { locale, registry };
  return registry;
}

export interface WorkbenchAssistantCandidate {
  id: string;
  threadId: string;
  movedTo?: unknown;
  clientKind?: string | null;
}

/**
 * Choose the assistant a task should land in: the currently selected one when
 * it can still chat, otherwise the first available assistant in list order.
 */
export function pickWorkbenchAssistant<T extends WorkbenchAssistantCandidate>(
  bots: readonly T[],
  deletingBots: Readonly<Record<string, true>>,
  selectedId: string,
): T | undefined {
  const usable = bots.filter((bot) => bot.threadId && !bot.movedTo && !deletingBots[bot.id] && !bot.clientKind);
  return usable.find((bot) => bot.id === selectedId) ?? usable[0];
}

/** The composer draft id an assistant's current conversation uses (typing only; not policy). */
export function workbenchDraftId(botId: string, threadId: string): string {
  return `bot:${botId}:${threadId}`;
}

export type { WorkbenchPackage };
