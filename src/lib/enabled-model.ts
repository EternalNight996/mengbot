// A new bot must not inherit a provider the person switched off. Given the instances this window knows and the set of
// providers turned off, pick the first one that is actually ready and has a model to name.
import type { ModelSelection } from "@/state/store";
import { chatModelIds, isChatModelOption, type InstanceModelTypeFields } from "./model-types";

export interface InstanceLike {
  instanceId: string;
  enabled?: boolean;
  disabledModels?: readonly string[];
  snapshot?: { state?: string };
  models?: { default?: string; options?: Array<{ id: string } & InstanceModelTypeFields> };
}

function firstModel(instance: InstanceLike): string | undefined {
  const off = new Set(instance.disabledModels ?? []);
  // A provider whose only models are realtime-typed cannot seed a chat turn; try the next provider.
  const offered = chatModelIds({ default: instance.models?.default, options: instance.models?.options ?? [] })
    .filter((id) => !off.has(id));
  return offered[0];
}

export function firstEnabledSelection(instances: readonly InstanceLike[], disabled: ReadonlySet<string>): ModelSelection | null {
  for (const instance of instances) {
    if (instance.enabled === false || disabled.has(instance.instanceId)) continue;
    if (instance.snapshot?.state !== "available") continue;
    const model = firstModel(instance);
    if (!model) continue;
    return { instanceId: instance.instanceId, model };
  }
  return null;
}

/**
 * The selection a new bot should start on: the template's own, unless that provider is switched off or
 * the model it names is typed for another capability. Then the first usable chat fallback wins.
 */
export function keepEnabledSelection(template: ModelSelection | undefined, disabled: ReadonlySet<string>, fallback: ModelSelection | null, instances?: readonly InstanceLike[]): ModelSelection | undefined {
  if (!template?.instanceId) return template;
  const instance = instances?.find((candidate) => candidate.instanceId === template.instanceId);
  const option = instance?.models?.options?.find((candidate) => candidate.id === template.model);
  const incompatible = Boolean(instance && option && !isChatModelOption(option));
  if (!disabled.has(template.instanceId) && !incompatible) return template;
  return fallback ?? undefined;
}
