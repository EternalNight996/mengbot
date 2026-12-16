/**
 * The subscription engine and the desktop app are one thing on screen: one sign-in, one program, one card.
 *
 * They stay two instances underneath — two drivers, two readiness rules, two rows automatic selection may pick —
 * because merging the records would change what a bot runs. Only the rendering collapses: the subscription card is
 * the one shown, and the app’s own settings sit inside it.
 */
import type { InstanceInfo } from "@/state/store";

export interface DeepSeekHarnessPair {
  /** The DeepSeek Harness subscription engine: the card’s head, its sign-in, its version. */
  subscription: InstanceInfo;
  /** The app that runs the same program on this computer. */
  desktop: InstanceInfo;
}

export const SUBSCRIPTION_DRIVER_KIND = "deepseekAgent";
export const DESKTOP_DRIVER_KIND = "dshDesktop";

/** The pair this list holds, when it holds both halves. */
export function deepseekHarnessPair(instances: readonly InstanceInfo[]): DeepSeekHarnessPair | null {
  const subscription = instances.find((instance) => instance.driverKind === SUBSCRIPTION_DRIVER_KIND);
  const desktop = instances.find((instance) => instance.driverKind === DESKTOP_DRIVER_KIND);
  return subscription && desktop ? { subscription, desktop } : null;
}

/** The rows to draw: the app’s own row is dropped, because its card *is* the subscription card. */
export function mergedEngineRows(rows: readonly InstanceInfo[], pair: DeepSeekHarnessPair | null): InstanceInfo[] {
  if (!pair) return [...rows];
  return rows.filter((instance) => instance.instanceId !== pair.desktop.instanceId);
}

/** Whether this row is the merged card (the subscription stands for both), or a plain engine card. */
export function isMergedRow(instance: InstanceInfo, pair: DeepSeekHarnessPair | null): boolean {
  return pair !== null && instance.instanceId === pair.subscription.instanceId;
}

/**
 * The model id that hands a bot’s turns to the app: `own:<desktop>/<model>`, the shape the settings page already
 * resolves a pinned chat choice through. The model is the app’s own default, because the app decides it — MengBot
 * only names the executable. Null when the app lists nothing to name.
 */
export function desktopClientModelId(desktop: InstanceInfo | undefined): string | null {
  if (!desktop) return null;
  const model = desktop.models.default?.trim() || desktop.models.options[0]?.id?.trim();
  return model ? `own:${desktop.instanceId}/${model}` : null;
}
