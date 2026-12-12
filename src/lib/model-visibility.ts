// A provider can keep some of its models switched off. Model lists are built from this view, so a switched-off
// model is never offered, while Settings still reads the full list from the server.
import type { InstanceInfo } from "@/state/store";

/** `keep` names the model currently selected: it stays listed so the picker can still name it. */
export function withEnabledModels(instance: InstanceInfo, keep?: string): InstanceInfo {
  const off = instance.disabledModels;
  if (!off?.length) return instance;
  const drop = off.filter((id) => id !== keep);
  if (!drop.length) return instance;
  const hidden = new Set(drop);
  return { ...instance, models: { ...instance.models, options: instance.models.options.filter((option) => !hidden.has(option.id)) } };
}

/** On here and on the server: the two switches a provider has (the instant local one is only a preview). */
export function providerOn(instance: Pick<InstanceInfo, "instanceId" | "enabled">, locallyDisabled: ReadonlySet<string>): boolean {
  return instance.enabled !== false && !locallyDisabled.has(instance.instanceId);
}
