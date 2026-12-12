import { DECIDER_PRESETS } from "@/components/keys/domestic-presets";
import type { ConfigStatus } from "@/state/store";

/** The name people see for whoever routes room messages: the Cloud's decisions, LingDT-Decision, a China-hosted
 * gateway's vendor name, or Jev. The internal key is still "jev"; the room says what is actually configured. */
export function decisionModelName(config: ConfigStatus | null | undefined): string {
  const decider = config?.decider;
  if (decider?.included) return "MengBot Cloud";
  if (decider?.provider === "openrouter") {
    const model = decider.model?.trim() ?? "";
    if (/lingdt/i.test(model)) return "LingDT-Decision";
    const preset = DECIDER_PRESETS.find((candidate) => candidate.model === model);
    if (preset) return preset.name;
    if (model) return model;
  }
  return "Jev";
}
