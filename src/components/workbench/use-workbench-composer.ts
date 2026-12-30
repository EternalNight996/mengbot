// Shared composer staging for the workflow workbenches: picking a template/stage/tool only attaches
// reference chips and fills an empty draft — nothing is sent, installed or executed until the person presses Send.
import { useState } from "react";
import { fillEmptyComposerDraft } from "@/lib/drafts";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { currentTaskBot, useStore, type Bot } from "@/state/store";
import type { ReferenceChipData } from "./ReferenceChip";

export interface WorkbenchReferenceDef {
  id: string;
  kind: "plugin" | "skill";
  /** Token prepended to the outgoing message, e.g. "#jianying" or "/mxai-creative". */
  token: string;
  nameKey: LocaleKey;
  detailKey: LocaleKey;
}

export interface WorkbenchReference extends ReferenceChipData {
  token: string;
}

export type WorkbenchReferenceDefs = Readonly<Record<string, WorkbenchReferenceDef>>;

function draftIdFor(target: Bot): string {
  return "bot:" + target.id + ":" + target.threadId;
}

export function useWorkbenchComposer(bot: Bot | undefined, definitions: WorkbenchReferenceDefs) {
  const { dispatch } = useStore();
  const [referencesByBot, setReferencesByBot] = useState<Record<string, string[]>>({});
  const activeTarget = bot ? currentTaskBot(bot) : undefined;
  const activeIds = activeTarget ? referencesByBot[activeTarget.id] ?? [] : [];
  const activeReferences: WorkbenchReference[] = activeIds.flatMap((id) => {
    const definition = definitions[id];
    if (!definition) return [];
    return [{ id: definition.id, kind: definition.kind, token: definition.token, name: t(definition.nameKey), detail: t(definition.detailKey) }];
  });

  /** Attach reference chips and fill the draft if it is empty. Returns false when no assistant is selected. */
  const apply = (ids: readonly string[], prompt: string): boolean => {
    if (!activeTarget) return false;
    const valid = ids.filter((id) => definitions[id] !== undefined);
    if (valid.length > 0) {
      setReferencesByBot((previous) => {
        const current = previous[activeTarget.id] ?? [];
        const next = [...current];
        for (const id of valid) if (!next.includes(id)) next.push(id);
        return next.length === current.length ? previous : { ...previous, [activeTarget.id]: next };
      });
    }
    if (prompt) fillEmptyComposerDraft(draftIdFor(activeTarget), prompt);
    return true;
  };

  const remove = (referenceId: string): void => {
    if (!activeTarget) return;
    setReferencesByBot((previous) => ({
      ...previous,
      [activeTarget.id]: (previous[activeTarget.id] ?? []).filter((id) => id !== referenceId),
    }));
  };

  /** Composer sent the message: clear the staged chips and switch to the bot chat like the video page does. */
  const handleSent = (): void => {
    if (!bot || !activeTarget) return;
    setReferencesByBot((previous) => ({ ...previous, [activeTarget.id]: [] }));
    dispatch({ type: "select", id: bot.id });
  };

  return { activeTarget, activeReferences, apply, remove, handleSent };
}
