/**
 * The chat models the person's own AI providers can run right now, as Settings → AI lists them.
 *
 * Under takeover every capability points at the MengBot aggregate by default, but a capability may
 * still be pinned to a provider this computer already runs. Those models are not in the aggregate
 * catalogue, so they are read from the same instance records the model picker uses: an enabled
 * provider that is ready and lists models. Ids keep the `own:<instanceId>/<model>` shape the server
 * resolves a pinned chat choice from, so the pin means the same thing on both sides.
 */
import type { InstanceInfo } from "@/state/store";
import { engineReady } from "@/components/EngineLibrary";
import { isEngineDisabled } from "@/lib/engine-disable";
import type { AiModel } from "./ai-capabilities";

/** One option per model of an own provider a bot could start this second. */
export function ownChatModelOptions(instances: readonly InstanceInfo[] | undefined): AiModel[] {
  const rows: AiModel[] = [];
  for (const instance of instances ?? []) {
    // The app-managed account instance is the aggregate itself, already listed as MengBot models.
    if (instance.instanceId === "mengbotAccount") continue;
    if (instance.enabled === false || instance.policy || !engineReady(instance)) continue;
    if (isEngineDisabled(instance.instanceId)) continue;
    const off = new Set(instance.disabledModels ?? []);
    const options = instance.models.options
      .filter((option) => Boolean(option.id) && !off.has(option.id) && option.orgBlocked !== true)
      // The provider's own default first: it is the model automatic mode would use.
      .sort((a, b) => Number(b.id === instance.models.default) - Number(a.id === instance.models.default));
    options.forEach((option, index) => {
      rows.push({
        id: `own:${instance.instanceId}/${option.id}`,
        capability: "chat",
        label: option.label || option.id,
        // A subscription engine is the plan the person already pays for; anything else is their own key or endpoint.
        source: instance.access === "subscription" ? "subscription" : "own",
        kind: "chat",
        kindKey: "settings.ai.kind.chat",
        provider: instance.displayName?.trim() || instance.instanceId,
        vendor: option.vendor ?? instance.driverKind,
        priority: index,
        connected: true,
        operation: "chat",
      });
    });
  }
  return rows;
}
