/**
 * What one capability row may print about the model that really answers.
 *
 * `resolveAiSelection` stays the one decision (it is read elsewhere); this only decides what may be
 * said. Three rules follow from what the person sees:
 *  - a model that cannot answer is never named — the row says so instead of printing a model name
 *    beside the words "no model available";
 *  - under takeover the assigned aggregate model is the one shown, and it is shown as automatic,
 *    because the app picked it rather than the person pinning it;
 *  - "nothing answers here" and "the model you picked does not answer" are different sentences. The
 *    first means the capability has no usable model at all; the second means a working model exists
 *    and the pin is the thing to change. Reporting the second as the first is what made a capability
 *    with three usable MengBot models read "no model available".
 */
import type { ModelAvailability, ResolvedAiSelection } from "./ai-capabilities";

/** What a capability row's badge and subtitle say. */
export type CapabilityState = "available" | "pinned-unavailable" | "none";

export interface CapabilityModelDisplay {
  /** The model to name; absent when nothing usable answers. */
  model?: ModelAvailability;
  /** The takeover assignment answers this capability, so the row reads "automatic", not "pinned". */
  assigned: boolean;
  /** A pin exists but cannot answer: worth one secondary sentence beside the state. */
  pinnedUnavailable: boolean;
  /** How many models the picker would really offer: the same set `state` is judged from. */
  usableCount: number;
  /** `pinned-unavailable` keeps its own words: a working model exists, the pin is what to change. */
  state: CapabilityState;
}

/**
 * `models` is the capability's whole list, the same one the resolver read; `assignedId` is
 * config.ai.assigned[capability]. An assignment counts only when it is in that list and connected —
 * a model that is missing or offline is not what the next call will use.
 */
export function displayedCapabilityModel(input: {
  selection: ResolvedAiSelection;
  models: readonly ModelAvailability[];
  takeover: boolean;
  assignedId?: string;
}): CapabilityModelDisplay {
  const { selection, models, takeover, assignedId } = input;
  const usableCount = models.filter((model) => model.connected).length;
  const pinnedUnavailable = selection.status === "unavailable";
  const assigned = takeover && assignedId ? models.find((model) => model.id === assignedId) : undefined;
  if (assigned?.connected) return { model: assigned, assigned: true, pinnedUnavailable, usableCount, state: "available" };
  if (selection.status === "unavailable" || selection.status === "none") {
    return { assigned: false, pinnedUnavailable, usableCount, state: usableCount > 0 ? "pinned-unavailable" : "none" };
  }
  return { model: selection.model, assigned: false, pinnedUnavailable: false, usableCount, state: "available" };
}
