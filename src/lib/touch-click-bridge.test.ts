// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installTouchClickBridge } from "./touch-click-bridge";

function touchEnd(target: Element, x = 10, y = 20) {
  const event = new Event("touchend", { bubbles: true, cancelable: true }) as TouchEvent;
  Object.defineProperty(event, "changedTouches", { value: [{ clientX: x, clientY: y }] });
  target.dispatchEvent(event);
}

describe("the touch-to-click bridge", () => {
  let stop: () => void;

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = "";
    stop = installTouchClickBridge();
  });

  afterEach(() => {
    stop();
    vi.useRealTimers();
  });

  it("runs the control under the finger when the shell never sends a click", () => {
    const button = document.createElement("button");
    button.textContent = "登录";
    document.body.append(button);
    const clicked = vi.fn();
    button.addEventListener("click", clicked);
    document.elementFromPoint = () => button;

    touchEnd(button);
    vi.advanceTimersByTime(400);

    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it("stays out of the way when the browser delivers its own click", () => {
    const button = document.createElement("button");
    button.textContent = "登录";
    document.body.append(button);
    const clicked = vi.fn();
    button.addEventListener("click", clicked);
    document.elementFromPoint = () => button;

    touchEnd(button);
    // The real click lands inside the grace window.
    vi.advanceTimersByTime(100);
    button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    vi.advanceTimersByTime(600);

    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it("leaves fields alone, because they focus natively", () => {
    const input = document.createElement("input");
    document.body.append(input);
    const clicked = vi.fn();
    input.addEventListener("click", clicked);
    document.elementFromPoint = () => input;

    touchEnd(input);
    vi.advanceTimersByTime(400);

    expect(clicked).not.toHaveBeenCalled();
  });
});
