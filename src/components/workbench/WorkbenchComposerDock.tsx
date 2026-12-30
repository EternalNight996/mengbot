import { Composer } from "@/components/Composer";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { ReferenceChip } from "./ReferenceChip";
import type { WorkbenchReference } from "./use-workbench-composer";

/** Docked real composer under a workflow workbench home: the person talks to the selected sidebar bot.
 * Staged reference chips are shown inside the composer and their tokens are prepended on Send. */
export function WorkbenchComposerDock({ bot, references, onRemove, onSent, scope }: {
  bot?: Bot;
  references: readonly WorkbenchReference[];
  onRemove: (referenceId: string) => void;
  onSent: () => void;
  /** data-workbench-composer-dock value, e.g. "coding-dev" or "video-workflow". */
  scope: string;
}) {
  if (!bot) {
    return (
      <p data-workbench-composer-no-bot={scope} className="pointer-events-none absolute inset-x-4 bottom-6 z-20 mx-auto w-fit rounded-full border border-[#2b3038] bg-[#121417]/90 px-3 py-1.5 text-[12px] text-[#8f96a0]">
        {t("workbench.composer.noBot")}
      </p>
    );
  }
  const tokens = references.map((reference) => reference.token);
  return (
    <div data-workbench-composer-dock={scope} className="pointer-events-none absolute inset-x-0 bottom-0 z-20 chat-column-dock">
      <Composer
        key={bot.threadId}
        bot={bot}
        referenceChips={references.length > 0 ? references.map((reference) => (
          <ReferenceChip key={reference.id} reference={reference} onRemove={() => onRemove(reference.id)} />
        )) : undefined}
        referenceTokens={tokens.length > 0 ? tokens : undefined}
        topSlot={(
          <div data-workbench-composer-bot={bot.id} className="flex items-center gap-2 px-1 pb-1 text-[11.5px] text-[#8f96a0]">
            <span className="inline-block size-1.5 rounded-full bg-emerald-400/80" aria-hidden="true" />
            <span>{t("workbench.composer.botContext", { name: bot.name })}</span>
          </div>
        )}
        onSent={onSent}
      />
    </div>
  );
}
