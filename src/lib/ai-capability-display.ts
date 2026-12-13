/**
 * What one capability row may print about the model that really answers.
 *
 * `resolveAiSelection` stays the one decision (it is read elsewhere); this only decides what may be
 * said. Two rules follow from what the person sees:
 *  - a model that cannot answer is never named — the row says "no model" instead of printing a model
 *    name beside the words "no model available";
 *  - under takeover the assigned aggregate model is the one shown, and it is shown as automatic,
 *    because the app picked it rather than the person pinning it.
 */
import type { ModelAvailability, ResolvedAiSelection } from "./ai-capabilities";

export interface CapabilityModelDisplay {
  /** The model to name; absent when nothing usable answers. */
  model?: ModelAvailability;
  /** The takeover assignment answers this capability, so the row reads "automatic", not "pinned". */
  assigned: boolean;
  /** A pin exists but cannot answer: worth one secondary sentence beside "no model". */
  pinnedUnavailable: boolean;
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
  const pinnedUnavailable = selection.status === "unavailable";
  const assigned = takeover && assignedId ? models.find((model) => model.id === assignedId) : undefined;
  if (assigned?.connected) return { model: assigned, assigned: true, pinnedUnavailable };
  if (selection.status === "unavailable" || selection.status === "none") return { assigned: false, pinnedUnavailable };
  return { model: selection.model, assigned: false, pinnedUnavailable: false };
}
