import { t } from "@/lib/i18n";
import type { InstanceInfo } from "@/state/store";
import { clientExecutionOf } from "../../shared/client-execution";

/** The desktop app (or another client) that runs this engine's turns, or null for an engine MengBot runs itself. */
export function executedInClient(instance: InstanceInfo | undefined | null): string | null {
  return clientExecutionOf(instance?.driverKind)?.client ?? null;
}

/** One sentence, the same words in the chat status line, a thread row and a notification. */
export function executedInClientText(instance: InstanceInfo | undefined | null): string | null {
  const client = executedInClient(instance);
  return client ? t("engine.clientExecution.by", { client }) : null;
}
