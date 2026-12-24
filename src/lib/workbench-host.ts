import { useSyncExternalStore } from "react";

import rootPackage from "../../package.json";
import {
  composeWorkbenchDraft,
  composeWorkbenchEnvelope,
  createOfficialWorkbenchRegistry,
  createWorkbenchStateStore,
  previousWorkbenchPrompt,
  resolveWorkbenchContext,
  workbenchHostFacts,
  workbenchSessionMeta,
  type WorkbenchContextResolution,
  type WorkbenchEnvelopeCopy,
  type WorkbenchPackage,
  type WorkbenchRegistry,
  type WorkbenchSessionMeta,
  type WorkbenchStateStore,
  type WorkbenchStorageLike,
  type WorkbenchTaskContext,
} from "../../shared/workbench/index.ts";
import { draftTooLarge } from "./draft-limits.js";
import type { LocaleKey } from "@/locales";
import { activeLocale, t } from "./i18n";

/**
 * Browser side glue between the first-party workbench registry and the chat composer.
 *
 * The registry itself is pure (shared/workbench). This module only injects the
 * live host facts (app version, English/Chinese copy) and the persisted
 * enabled switches, and prepares the draft text a task puts into a chat.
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

/** Translate the workbench envelope labels through the app's locale packs. */
export function workbenchEnvelopeCopy(): WorkbenchEnvelopeCopy {
  return {
    title: t("workbench.envelope.title"),
    role: t("workbench.envelope.role"),
    task: t("workbench.envelope.task"),
    instructions: t("workbench.envelope.instructions"),
    tools: t("workbench.envelope.tools"),
    noTools: t("workbench.envelope.noTools"),
    boundary: t("workbench.envelope.boundary"),
  };
}

function browserWorkbenchStorage(): WorkbenchStorageLike | null {
  try {
    if (typeof window === "undefined") return null;
    const local = window.localStorage;
    return {
      getItem: (key) => local.getItem(key),
      setItem: (key, value) => local.setItem(key, value),
    };
  } catch {
    // Private mode or a blocked storage partition: the store keeps switches in memory.
    return null;
  }
}

let stateStore: WorkbenchStateStore | undefined;

/** Process-wide enabled/disabled switches, persisted in localStorage when usable. */
export function workbenchStateStore(): WorkbenchStateStore {
  stateStore ??= createWorkbenchStateStore(browserWorkbenchStorage());
  return stateStore;
}

/** Turn a workbench on or off; remembered across restarts. */
export function setWorkbenchEnabled(id: string, enabled: boolean): void {
  workbenchStateStore().setEnabled(id, enabled);
}

/** Subscribe a component to one workbench's enabled switch. */
export function useWorkbenchEnabled(id: string): boolean {
  const store = workbenchStateStore();
  return useSyncExternalStore(store.subscribe, () => store.isEnabled(id));
}

export type WorkbenchLaunchFailure = "disabled" | "unavailable" | "draftTooLong" | "failed";

export type WorkbenchLaunchResult =
  | { ok: true; text: string; context: WorkbenchTaskContext; session: WorkbenchSessionMeta; workbench: WorkbenchPackage }
  | { ok: false; reason: WorkbenchLaunchFailure };

/** Locale key for the inline notice shown when a launch is refused. */
export function workbenchLaunchFailureKey(reason: WorkbenchLaunchFailure | "noAssistant"): LocaleKey {
  switch (reason) {
    case "disabled":
      return "workbench.launch.disabled";
    case "draftTooLong":
      return "workbench.launch.draftTooLong";
    case "noAssistant":
      return "workbench.launch.noAssistant";
    default:
      return "workbench.launch.failed";
  }
}

export interface LaunchWorkbenchTaskInput {
  /** Text currently in the target conversation's composer draft. */
  existingDraft: string;
  workbenchId: string;
  taskId: string;
  /** Defaults to the live official registry; injectable for tests. */
  registry?: WorkbenchRegistry;
  /** Defaults to the app's translated labels; injectable for tests. */
  copy?: WorkbenchEnvelopeCopy;
  /** Whether the workbench is enabled; defaults to the persisted switch. */
  enabled?: boolean;
}

/**
 * Build the composer draft for starting a workbench task in a conversation.
 *
 * The result is plain draft text: a marked workbench block (workbench, role,
 * guidance and the tools that may be suggested) followed by the task prompt.
 * It replaces guidance from a previous launch but keeps anything the person
 * typed themselves. Nothing is written here; the caller commits the text.
 */
export function launchWorkbenchTask(input: LaunchWorkbenchTaskInput): WorkbenchLaunchResult {
  const registry = input.registry ?? officialWorkbenchRegistry();
  const resolved = registry.resolve(input.workbenchId);
  if (!resolved.ok) return { ok: false, reason: "unavailable" };
  if (!(input.enabled ?? workbenchStateStore().isEnabled(input.workbenchId))) return { ok: false, reason: "disabled" };
  const contextResolution: WorkbenchContextResolution = resolveWorkbenchContext(resolved.workbench, { taskId: input.taskId });
  if (!contextResolution.ok) return { ok: false, reason: "failed" };
  const context = contextResolution.context;
  const envelope = composeWorkbenchEnvelope(context, input.copy ?? workbenchEnvelopeCopy());
  const text = composeWorkbenchDraft({
    existingDraft: input.existingDraft,
    envelope,
    prompt: context.task?.prompt ?? "",
    previousPrompt: previousWorkbenchPrompt(input.existingDraft, registry),
  });
  if (draftTooLarge(text)) return { ok: false, reason: "draftTooLong" };
  return { ok: true, text, context, session: workbenchSessionMeta(context), workbench: resolved.workbench };
}

/** Whether a launched workbench session still belongs to the conversation being shown. */
export function isWorkbenchSessionActive(
  session: { botId: string; threadId: string } | null | undefined,
  botId: string,
  threadId: string,
): boolean {
  return Boolean(session && session.botId === botId && session.threadId === threadId);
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

/** The composer draft id an assistant's current conversation uses. */
export function workbenchDraftId(botId: string, threadId: string): string {
  return `bot:${botId}:${threadId}`;
}
