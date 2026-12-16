import { MonitorSmartphone } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { executedInClient } from "@/lib/client-execution";
import type { InstanceInfo } from "@/state/store";

/** "Executed by DeepSeek Harness Desktop": the sentence every surface shows when a bot's turns run inside a desktop
 *  app rather than in MengBot. It reads the described engine only — never a model name, never a guess. */
export function ClientExecutionLine({ instance, className }: { instance: InstanceInfo | undefined | null; className?: string }) {
  const client = executedInClient(instance);
  if (!client) return null;
  return (
    <p data-client-execution className={cn("flex items-center gap-1.5 text-[11px] leading-4 text-ink-tertiary", className)}>
      <MonitorSmartphone size={12} aria-hidden="true" className="shrink-0" />
      {t("engine.clientExecution.by", { client })}
    </p>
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
