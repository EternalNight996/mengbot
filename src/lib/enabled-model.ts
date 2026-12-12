// A new bot must not inherit a provider the person switched off. Given the instances this window knows and the set of
// providers turned off, pick the first one that is actually ready and has a model to name.
import type { ModelSelection } from "@/state/store";

interface InstanceLike {
  instanceId: string;
  enabled?: boolean;
  disabledModels?: readonly string[];
  snapshot?: { state?: string };
  models?: { default?: string; options?: Array<{ id: string }> };
}

function firstModel(instance: InstanceLike): string | undefined {
  const off = new Set(instance.disabledModels ?? []);
  const offered = [instance.models?.default, ...(instance.models?.options ?? []).map((option) => option.id)]
    .filter((id): id is string => Boolean(id) && !off.has(id!));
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

/** The selection a new bot should start on: the template's own, unless that provider is switched off. */
export function keepEnabledSelection(template: ModelSelection | undefined, disabled: ReadonlySet<string>, fallback: ModelSelection | null): ModelSelection | undefined {
  if (!template?.instanceId || !disabled.has(template.instanceId)) return template;
  return fallback ?? undefined;
}
