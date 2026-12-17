import { Loader2, MonitorSmartphone } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { executedInClient } from "@/lib/client-execution";
import type { InstanceInfo } from "@/state/store";

/** "Executed by DeepSeek Harness Desktop": the sentence every surface shows when a bot's turns run inside a desktop
 *  app rather than in MengBot. It reads the described engine only — never a model name, never a guess. While the turn
 *  is running it also carries the task progress bar: the client owns the work, so its width is not knowable and the
 *  fill slides instead of claiming a percentage. */
export function ClientExecutionLine({ instance, className, busy = false }: {
  instance: InstanceInfo | undefined | null;
  className?: string;
  /** The employee's turn is in flight: show the task progress bar under the sentence. */
  busy?: boolean;
}) {
  const client = executedInClient(instance);
  if (!client) return null;
  return (
    <div data-client-execution className={cn("flex flex-col", className)}>
      <p className="flex items-center gap-1.5 text-[11px] leading-4 text-ink-tertiary">
        <MonitorSmartphone size={12} aria-hidden="true" className="shrink-0" />
        {t("engine.clientExecution.by", { client })}
      </p>
      {busy && (
        <div data-client-task-progress role="progressbar" aria-label={t("engine.clientExecution.working", { client })} className="mt-1.5">
          <span className="flex items-center gap-1.5 text-[11px] leading-4 text-ink-secondary">
            <Loader2 size={11} aria-hidden="true" className="shrink-0 animate-spin" />
            {t("engine.clientExecution.working", { client })}
          </span>
          <span className="mt-1 block h-1 w-full overflow-hidden rounded-full bg-control">
            <span data-client-task-bar className="client-task-bar block h-full w-1/3 rounded-full bg-accent" />
          </span>
        </div>
      )}
    </div>
  );
}

/** The thread list's light mark: one icon and one word, with the whole sentence as its title. */
export function ClientExecutionChip({ instance, className }: { instance: InstanceInfo | undefined | null; className?: string }) {
  const client = executedInClient(instance);
  if (!client) return null;
  return (
    <span data-client-execution-chip title={t("engine.clientExecution.by", { client })}
      className={cn("inline-flex shrink-0 items-center gap-1 rounded px-1 text-[10px] font-normal text-ink-tertiary", className)}>
      <MonitorSmartphone size={10} aria-hidden="true" />
      {t("engine.clientExecution.short")}
    </span>
  );
}
