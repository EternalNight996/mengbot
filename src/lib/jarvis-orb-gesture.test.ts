import { describe, expect, it } from "vitest";
import { ORB_DRAG_THRESHOLD_PX, createOrbGesture, type OrbPointerInput } from "./jarvis-orb-gesture";

function rig(thresholdPx?: number) {
  const calls: string[] = [];
  const gesture = createOrbGesture({
    dragStart: () => calls.push("dragStart"),
    dragMove: () => calls.push("dragMove"),
    dragEnd: () => calls.push("dragEnd"),
    click: () => calls.push("click"),
  }, thresholdPx === undefined ? {} : { thresholdPx });
  const at = (x: number, y: number): OrbPointerInput => ({ pointerId: 1, button: 0, screenX: 100 + x, screenY: 200 + y });
  return { calls, gesture, at };
}

describe("orb pointer gestures", () => {
  it("a still click never asks main to drag: only click fires, on release", () => {
    const { calls, gesture, at } = rig();
    expect(gesture.pointerDown(at(0, 0))).toBe(true);
    expect(calls).toEqual([]);
    expect(gesture.pressed).toBe(true);
    expect(gesture.dragging).toBe(false);
    gesture.pointerUp(at(0, 0));
    expect(calls).toEqual(["click"]);
    expect(gesture.pressed).toBe(false);
  });

  it("a shaky click inside the slop radius stays a click and emits no drag IPC", () => {
    const { calls, gesture, at } = rig();
    gesture.pointerDown(at(0, 0));
    for (const [x, y] of [[2, 0], [3, 3], [0, ORB_DRAG_THRESHOLD_PX - 1], [-4, -2], [1, 1]]) {
      gesture.pointerMove(at(x, y));
      expect(calls).toEqual([]);
      expect(gesture.dragging).toBe(false);
    }
    gesture.pointerUp(at(1, 1));
    expect(calls).toEqual(["click"]);
  });

  it("crossing the threshold starts the drag once; further moves move, release ends without a click", () => {
    const { calls, gesture, at } = rig();
    gesture.pointerDown(at(0, 0));
    gesture.pointerMove(at(ORB_DRAG_THRESHOLD_PX - 1, 0));
    expect(calls).toEqual([]);
    gesture.pointerMove(at(ORB_DRAG_THRESHOLD_PX, 0));
    expect(calls).toEqual(["dragStart"]);
    expect(gesture.dragging).toBe(true);
    // The confirmation move itself must not also ask main to move: the window follows later pointer travel only.
    expect(calls).not.toContain("dragMove");
    gesture.pointerMove(at(ORB_DRAG_THRESHOLD_PX + 10, 4));
    gesture.pointerMove(at(ORB_DRAG_THRESHOLD_PX + 20, 8));
    expect(calls).toEqual(["dragStart", "dragMove", "dragMove"]);
    gesture.pointerUp(at(ORB_DRAG_THRESHOLD_PX + 20, 8));
    expect(calls).toEqual(["dragStart", "dragMove", "dragMove", "dragEnd"]);
    expect(calls).not.toContain("click");
  });

  it("measures diagonal travel with the Euclidean distance, not per-axis", () => {
    const { calls, gesture, at } = rig(10);
    gesture.pointerDown(at(0, 0));
    gesture.pointerMove(at(6, 6)); // 8.49 px: still inside a 10 px radius
    expect(calls).toEqual([]);
    gesture.pointerMove(at(7, 7)); // 9.90 px
    expect(calls).toEqual([]);
    gesture.pointerMove(at(8, 8)); // 11.31 px
    expect(calls).toEqual(["dragStart"]);
  });

  it("cancelling a press is not a click; cancelling a drag ends it exactly once", () => {
    const { calls, gesture, at } = rig();
    gesture.pointerDown(at(0, 0));
    gesture.pointerCancel(1);
    expect(calls).toEqual([]);
    expect(gesture.pressed).toBe(false);

    gesture.pointerDown(at(0, 0));
    gesture.pointerMove(at(20, 0));
    gesture.pointerCancel(1);
    expect(calls).toEqual(["dragStart", "dragEnd"]);
    gesture.pointerCancel(1); // a late lostpointercapture notification is a no-op
    expect(calls).toEqual(["dragStart", "dragEnd"]);
    expect(gesture.pressed).toBe(false);
  });

  it("ignores right-button presses, other pointers and stray releases", () => {
    const { calls, gesture, at } = rig();
    expect(gesture.pointerDown({ ...at(0, 0), button: 2 })).toBe(false);
    expect(gesture.pointerDown(at(0, 0))).toBe(true);
    expect(gesture.pointerDown({ ...at(5, 5), pointerId: 2 })).toBe(false); // second finger while pressing
    gesture.pointerMove({ ...at(50, 0), pointerId: 2 }); // not our pointer
    gesture.pointerUp({ ...at(0, 0), pointerId: 2 });
    expect(calls).toEqual([]);
    gesture.pointerUp({ ...at(0, 0), button: 2 }); // right button released during our left press
    expect(calls).toEqual([]);
    expect(gesture.pressed).toBe(true);
    gesture.pointerUp(at(0, 0));
    expect(calls).toEqual(["click"]);
  });

  it("returns to idle after a drag so the next still click opens the panel again", () => {
    const { calls, gesture, at } = rig();
    gesture.pointerDown(at(0, 0));
    gesture.pointerMove(at(30, 0));
    gesture.pointerUp(at(30, 0));
    gesture.pointerDown(at(30, 0));
    gesture.pointerUp(at(30, 0));
    expect(calls).toEqual(["dragStart", "dragEnd", "click"]);
  });

  it("rejects nonsense thresholds by falling back to the default slop", () => {
    const { calls, gesture, at } = rig(Number.NaN);
    gesture.pointerDown(at(0, 0));
    gesture.pointerMove(at(ORB_DRAG_THRESHOLD_PX - 1, 0));
    expect(calls).toEqual([]);
    gesture.pointerMove(at(ORB_DRAG_THRESHOLD_PX, 0));
    expect(calls).toEqual(["dragStart"]);
  });
});
