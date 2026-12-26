import { TurnTimeline } from "./TurnTimeline";
import { runtimeFailureStep, type TimelineStep } from "@/lib/turn-timeline";

/** A turn whose reply came back but a step it ran failed or wasn't allowed: done in part, not broken. It draws the
 * turn timeline card now; `steps` are the turn's real stored steps, and without them the runtime failure is its one step. */
export function PartlyDoneRow({ cause, onRetry, steps }: { cause: string; onRetry?: () => void; steps?: readonly TimelineStep[] }) {
  const timeline = steps && steps.length > 0 ? steps : [runtimeFailureStep("partial-failure", cause)];
  return <TurnTimeline steps={timeline} partial onRetry={onRetry} />;
}
