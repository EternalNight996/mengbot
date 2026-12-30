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

/**
 * Display-only copy for one host catalog entry.
 *
 * - Market releases are returned untouched: their canonical text is plain data from the signed
 *   package, never an i18n key.
 * - A bundled built-in may reuse the existing translation keys as a visual overlay, but only for
 *   descriptive text and only when the bundled id and version match the host snapshot. Ids, task and
 *   role identifiers, tools, prompts and every other field still come from the host snapshot, so
 *   nothing shown here can change what the host binds or enforces.
 */
export function workbenchForDisplay(
  manifest: WorkbenchPackage,
  origin: "builtin" | "market" | "local",
  locale: string = activeLocale(),
): WorkbenchPackage {
  if (origin !== "builtin") return manifest;
  const bundled = officialWorkbenchRegistry(locale).resolve(manifest.id);
  if (!bundled.ok || bundled.workbench.version !== manifest.version) return manifest;
  const copy = bundled.workbench;
  const copyGroup = new Map(copy.home.quickGroups.map((group) => [group.id, group] as const));
  const copyTask = new Map(copy.home.quickGroups.flatMap((group) => group.tasks.map((task) => [task.id, task] as const)));
  const copyExpert = new Map(copy.home.experts.map((expert) => [expert.id, expert] as const));
  return {
    ...manifest,
    name: copy.name,
    tagline: copy.tagline,
    home: {
      hero: { title: copy.home.hero.title, subtitle: copy.home.hero.subtitle },
      quickGroups: manifest.home.quickGroups.map((group) => {
        const localGroup = copyGroup.get(group.id);
        return {
          ...group,
          ...(localGroup ? { title: localGroup.title } : {}),
          ...(localGroup?.description !== undefined ? { description: localGroup.description } : {}),
          tasks: group.tasks.map((task) => {
            const localTask = copyTask.get(task.id);
            return localTask ? { ...task, title: localTask.title, description: localTask.description } : task;
          }),
        };
      }),
      experts: manifest.home.experts.map((expert) => {
        const localExpert = copyExpert.get(expert.id);
        return localExpert ? { ...expert, name: localExpert.name, title: localExpert.title, description: localExpert.description } : expert;
      }),
    },
  };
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
