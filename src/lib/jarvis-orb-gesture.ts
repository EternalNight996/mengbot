// DOM-free pointer gesture recognizer for the real-time voice assistant orb. A press is only a candidate click until the pointer travels
// past a small slop distance; only then does it become a drag that may move the window through main. Keeping this pure
// lets the tests replay shaky clicks, drags and cancelled pointers without a browser.

/** Euclidean screen distance (CSS px) the pointer must travel before a press counts as a drag. */
export const ORB_DRAG_THRESHOLD_PX = 6;

/** The subset of PointerEvent the recognizer reads. `button` is optional so move/up samples can omit it. */
export interface OrbPointerInput {
  readonly pointerId: number;
  readonly button?: number;
  readonly screenX: number;
  readonly screenY: number;
}

/** What the orb renderer does for each recognized gesture step; wired to window.jarvisOrb in src/orb.ts. */
export interface OrbGestureEffects {
  /** The press has just become a drag: main should anchor its drag origin at the cursor now. */
  dragStart(): void;
  dragMove(): void;
  dragEnd(): void;
  /** A still primary click (no drag ever started). */
  click(): void;
}

export interface OrbGestureOptions {
  thresholdPx?: number;
}

export interface OrbGesture {
  /** Returns true when the press was accepted (primary button, no gesture in flight) so the caller may capture it. */
  pointerDown(sample: OrbPointerInput): boolean;
  pointerMove(sample: OrbPointerInput): void;
  pointerUp(sample: OrbPointerInput): void;
  /** pointercancel / lostpointercapture: never a click; ends the drag only if one had really started. */
  pointerCancel(pointerId: number): void;
  readonly pressed: boolean;
  readonly dragging: boolean;
}

/**
 * Creates the orb's press/drag/click state machine.
 * - pointerdown never emits anything: main is not asked to move or even anchor the window.
 * - Once the pointer leaves the slop radius, dragStart fires exactly once and later moves fire dragMove.
 * - Releasing a drag fires dragEnd and never a click; releasing a still press fires click and never a drag call.
 */
export function createOrbGesture(effects: OrbGestureEffects, options: OrbGestureOptions = {}): OrbGesture {
  const requested = Number(options.thresholdPx);
  const threshold = Number.isFinite(requested) && requested > 0 ? requested : ORB_DRAG_THRESHOLD_PX;
  let active: { pointerId: number; startX: number; startY: number; phase: "pressing" | "dragging" } | null = null;

  return {
    get pressed() { return active !== null; },
    get dragging() { return active?.phase === "dragging"; },
    pointerDown(sample) {
      if (active) return false;
      if ((sample.button ?? 0) !== 0) return false;
      if (!Number.isFinite(sample.screenX) || !Number.isFinite(sample.screenY)) return false;
      active = { pointerId: sample.pointerId, startX: sample.screenX, startY: sample.screenY, phase: "pressing" };
      return true;
    },
    pointerMove(sample) {
      if (!active || sample.pointerId !== active.pointerId) return;
      if (!Number.isFinite(sample.screenX) || !Number.isFinite(sample.screenY)) return;
      if (active.phase === "pressing") {
        if (Math.hypot(sample.screenX - active.startX, sample.screenY - active.startY) < threshold) return;
        active.phase = "dragging";
        effects.dragStart();
        return;
      }
      effects.dragMove();
    },
    pointerUp(sample) {
      if (!active || sample.pointerId !== active.pointerId) return;
      // A secondary button released while the primary press is still held is not the end of our gesture.
      if (typeof sample.button === "number" && sample.button !== 0) return;
      const finished = active;
      active = null;
      if (finished.phase === "dragging") effects.dragEnd();
      else effects.click();
    },
    pointerCancel(pointerId) {
      if (!active || pointerId !== active.pointerId) return;
      const finished = active;
      active = null;
      if (finished.phase === "dragging") effects.dragEnd();
    },
  };
}
