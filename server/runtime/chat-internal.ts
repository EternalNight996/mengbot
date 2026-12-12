// server/runtime/chat-internal.ts
// 内部能力开关与按回合的生成状态。
import { type InternalCapability, EXTERNAL_RUNTIME_GENERATION, EXTERNAL_RUNTIMES_FILE } from "./answers.ts";
import { ProviderTurnGenerationRegistry } from "../turn/turn-dispatch-guard.ts";
import { externalRuntimeIsActive } from "../external-runtime.ts";
import { store } from "./context.ts";
import { computerSelectionTurns, teamComputerTurns } from "./computers.ts";
import { localVmLeaseFor, localVmOwnerBusy } from "./local-vm.ts";
import { type LocalVmTarget } from "../container/container-computer.ts";

export const internalCapabilities = new Map<string, InternalCapability>();

export const activeInternalGenerationByThread = new Map<string, string>();

export const internalGenerationByProviderTurn = new ProviderTurnGenerationRegistry();

export function internalCapabilityIsActive(capability: InternalCapability): boolean {
  if (capability.generation === EXTERNAL_RUNTIME_GENERATION) {
    return Boolean(capability.externalRuntime && capability.externalRuntime.botId === capability.botId &&
      capability.externalRuntime.threadId === capability.threadId &&
      externalRuntimeIsActive(EXTERNAL_RUNTIMES_FILE, capability.externalRuntime, id => store.bot(id)));
  }
  const switching = computerSelectionTurns.get(capability.threadId);
  if ((capability.kind === "computer" || capability.kind === "browser") &&
      switching?.generation === capability.generation && switching.selected) return false;
  if (capability.teamComputerId) {
    const pinned = teamComputerTurns.get(capability.threadId);
    if (pinned?.computerId !== capability.teamComputerId || pinned.owner.generation !== capability.generation ||
        pinned.botId !== capability.botId) return false;
  }
  if (capability.localVmTarget) {
    const owner = localVmLeaseFor(capability.localVmTarget).current(localVmOwnerBusy);
    if (localVmThreadTargets.get(capability.threadId) !== capability.localVmTarget ||
        owner?.threadId !== capability.threadId || owner.botId !== capability.botId) return false;
  }
  return (
    capability.orphanExpiresAt > Date.now() &&
    activeInternalGenerationByThread.get(capability.threadId) === capability.generation
  );
}

export const localVmThreadTargets = new Map<string, LocalVmTarget>();
