// The single projection from a stored bot/task selection to the engine a direct turn actually runs on.
// Used by beginTurn and by the workbench launch API/preflight so "which engine will run" has one answer.
import type { AppConfig } from "./config.ts";
import type { ModelSelection } from "./contracts.ts";
import { forcedChatSelection } from "./ai-model-resolver.ts";
import { CLIENT_DRIVER_KINDS, clientEmployeeKindOf } from "../shared/client-employee.ts";

/** The parts of a provider instance this projection reads. ProviderInstance satisfies it structurally. */
export interface ProjectedEngineInstance {
  instanceId: string;
  models?: { default?: string; options?: ReadonlyArray<{ id: string }> };
}

export interface ProjectableTurnBot {
  modelSelection: ModelSelection;
  clientKind?: unknown;
}

/**
 * Applies the rules beginTurn uses before it looks up the engine instance:
 * 1. `projectBotForTask` has already chosen the task's own model selection when it has one.
 * 2. A forced chat takeover replaces that selection for every bot-level/main conversation.
 * 3. A client employee always runs on its desktop client's engine, keeping its model when offered.
 */
export function projectTurnEngine<T extends ProjectableTurnBot>(
  bot: T,
  cfg: AppConfig,
  instanceOf: (instanceId: string) => ProjectedEngineInstance | null,
): T {
  let selection: ModelSelection = bot.modelSelection;
  const forcedChat = forcedChatSelection(cfg);
  if (forcedChat) selection = forcedChat;
  const employeeClient = clientEmployeeKindOf(bot);
  if (employeeClient) {
    const clientInstance = instanceOf(CLIENT_DRIVER_KINDS[employeeClient]);
    if (clientInstance) {
      const options = clientInstance.models?.options ?? [];
      const keep = options.some((option) => option.id === selection.model);
      const model = keep
        ? selection.model
        : options.find((option) => option.id.startsWith("deepseek-account/"))?.id
          ?? clientInstance.models?.default ?? options[0]?.id ?? selection.model;
      if (selection.instanceId !== clientInstance.instanceId || selection.model !== model) {
        selection = { instanceId: clientInstance.instanceId, model };
      }
    }
  }
  return selection === bot.modelSelection ? bot : { ...bot, modelSelection: selection };
}
