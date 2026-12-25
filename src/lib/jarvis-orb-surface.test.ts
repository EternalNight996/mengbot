import { describe, expect, it } from "vitest";
import { ORB_SURFACE_MAX_RATIO, orbSurfaceMetrics, syncOrbSurface } from "./jarvis-orb-surface";

/** Mirrors HTMLCanvasElement: assigning width or height clears the bitmap and resets the context transform. */
class FakeCanvas {
  width = 300; height = 150; // the HTML default before the orb first syncs
  clears = 0; paintedFrames = 0;
  private backingWidth = 300; private backingHeight = 150;
  constructor() {
    Object.defineProperty(this, "width", { get: () => this.backingWidth, set: (value: number) => { this.backingWidth = value; this.clears += 1; this.paintedFrames = 0; } });
    Object.defineProperty(this, "height", { get: () => this.backingHeight, set: (value: number) => { this.backingHeight = value; this.clears += 1; this.paintedFrames = 0; } });
  }
  paintFrame() { this.paintedFrames += 1; }
}
class FakeContext {
  transforms: Array<[number, number, number, number, number, number]> = [];
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number) { this.transforms.push([a, b, c, d, e, f]); }
}

describe("orb canvas surface continuity", () => {
  it("derives backing-store pixels from the ball box and clamps the DPR", () => {
    expect(orbSurfaceMetrics(112, 112, 1)).toEqual({ cssWidth: 112, cssHeight: 112, pixelWidth: 112, pixelHeight: 112, ratio: 1 });
    expect(orbSurfaceMetrics(112, 112, 1.5)).toEqual({ cssWidth: 112, cssHeight: 112, pixelWidth: 168, pixelHeight: 168, ratio: 1.5 });
    expect(orbSurfaceMetrics(160, 160, 2)).toMatchObject({ pixelWidth: 320, pixelHeight: 320, ratio: 2 });
    expect(orbSurfaceMetrics(112, 112, 4).ratio).toBe(ORB_SURFACE_MAX_RATIO);
    expect(orbSurfaceMetrics(112, 112, 0.5).ratio).toBe(1);
    expect(orbSurfaceMetrics(0, 0, Number.NaN, 112)).toMatchObject({ cssWidth: 112, cssHeight: 112, ratio: 1 });
    expect(orbSurfaceMetrics(undefined, undefined, undefined, 96)).toMatchObject({ cssWidth: 96, cssHeight: 96, pixelWidth: 96 });
  });

  it("opening the panel (window grows, ball box unchanged) never reallocates or clears the canvas", () => {
    const canvas = new FakeCanvas(); const ctx = new FakeContext();
    // Boot in the folded square window.
    const boot = syncOrbSurface(canvas, ctx, 112, 112, 1.5, 112);
    expect(boot.backingStoreReset).toBe(true);
    expect([canvas.width, canvas.height]).toEqual([168, 168]);
    canvas.paintFrame(); canvas.paintFrame();
    const clearsAfterBoot = canvas.clears;

    // Click: main resizes the window to 268x278 and the renderer gets resize/ResizeObserver callbacks. The ball remains
    // its own 112x112 square (positioned by CSS), so every sync -- open, open, fold, open -- still measures the same box.
    for (let toggle = 0; toggle < 4; toggle += 1) {
      const sync = syncOrbSurface(canvas, ctx, 112, 112, 1.5, 112);
      expect(sync.metrics).toEqual(boot.metrics);
      expect(sync.backingStoreReset).toBe(false);
    }
    expect(canvas.clears).toBe(clearsAfterBoot);
    expect(canvas.paintedFrames).toBe(2); // the already painted frame survived the panel toggles
    expect(ctx.transforms.at(-1)).toEqual([1.5, 0, 0, 1.5, 0, 0]);
  });

  it("still refreshes the backing store when the ball itself is resized or moved to a denser screen", () => {
    const canvas = new FakeCanvas(); const ctx = new FakeContext();
    syncOrbSurface(canvas, ctx, 112, 112, 1, 112);
    canvas.paintFrame();
    const bigger = syncOrbSurface(canvas, ctx, 128, 128, 1, 112);
    expect(bigger.backingStoreReset).toBe(true);
    expect([canvas.width, canvas.height]).toEqual([128, 128]);
    canvas.paintFrame();
    const denser = syncOrbSurface(canvas, ctx, 128, 128, 1.25, 112);
    expect(denser.backingStoreReset).toBe(true);
    expect([canvas.width, canvas.height]).toEqual([160, 160]);
    expect(denser.metrics.cssWidth).toBe(128); // drawing coordinates stay in ball CSS pixels
    expect(ctx.transforms.at(-1)).toEqual([1.25, 0, 0, 1.25, 0, 0]);
  });

  it("tolerates a missing 2D context and fractional CSS measurements", () => {
    const canvas = new FakeCanvas();
    const first = syncOrbSurface(canvas, null, 112.4, 112.4, 1.25, 112);
    expect(first.metrics).toMatchObject({ cssWidth: 112, cssHeight: 112, pixelWidth: 140, pixelHeight: 140, ratio: 1.25 });
    expect(canvas.width).toBe(140);
  });
});
