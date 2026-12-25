// DOM-free geometry for the orb's Canvas 2D backing store. The orb window also hosts the call panel, so its bounds grow
// and shrink while the ball keeps its own square CSS box. Only a change of that box (the size setting) or of the device
// pixel ratio may reallocate the backing store, because assigning canvas.width/height clears the bitmap.

export const ORB_SURFACE_MIN_RATIO = 1;
export const ORB_SURFACE_MAX_RATIO = 3;
export const ORB_SURFACE_FALLBACK_SIZE = 112;

export interface OrbSurfaceMetrics {
  /** Ball diameter in CSS pixels. Drawing coordinates are always relative to this square, never to the window. */
  readonly cssWidth: number;
  readonly cssHeight: number;
  /** Backing-store pixels; width * ratio, rounded. */
  readonly pixelWidth: number;
  readonly pixelHeight: number;
  readonly ratio: number;
}

/** The two properties of HTMLCanvasElement this module writes. */
export interface OrbCanvasTarget {
  width: number;
  height: number;
}

/** The CanvasRenderingContext2D method needed to re-establish CSS-pixel coordinates after a backing-store reset. */
export interface OrbCanvasTransform {
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
}

export interface OrbSurfaceSync {
  readonly metrics: OrbSurfaceMetrics;
  /** True only on the call that reassigned canvas.width or canvas.height (and therefore cleared the bitmap). */
  readonly backingStoreReset: boolean;
}

function positive(value: unknown, fallback: number): number {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

/** Converts the ball's CSS box and the current DPR into the backing store it needs; missing/zero measurements use the fallback. */
export function orbSurfaceMetrics(cssWidth: unknown, cssHeight: unknown, devicePixelRatio: unknown, fallbackSize: unknown = ORB_SURFACE_FALLBACK_SIZE): OrbSurfaceMetrics {
  const fallback = positive(fallbackSize, ORB_SURFACE_FALLBACK_SIZE);
  const width = Math.max(1, Math.round(positive(cssWidth, fallback)));
  const height = Math.max(1, Math.round(positive(cssHeight, fallback)));
  const ratio = Math.min(ORB_SURFACE_MAX_RATIO, Math.max(ORB_SURFACE_MIN_RATIO, positive(devicePixelRatio, 1)));
  return {
    cssWidth: width,
    cssHeight: height,
    pixelWidth: Math.max(1, Math.round(width * ratio)),
    pixelHeight: Math.max(1, Math.round(height * ratio)),
    ratio,
  };
}

/**
 * Makes a canvas match the ball's own box without needlessly clearing it.
 * - canvas.width / canvas.height are assigned only when the required pixel size really differs, so a window-only resize
 *   (opening or folding the panel) leaves the backing store, and the frame already painted into it, untouched.
 * - The DPR transform is always re-applied, so even a genuine reset leaves drawing coordinates in CSS pixels of the ball.
 */
export function syncOrbSurface(
  canvas: OrbCanvasTarget,
  ctx: OrbCanvasTransform | null | undefined,
  cssWidth: unknown,
  cssHeight: unknown,
  devicePixelRatio: unknown,
  fallbackSize: unknown = ORB_SURFACE_FALLBACK_SIZE,
): OrbSurfaceSync {
  const metrics = orbSurfaceMetrics(cssWidth, cssHeight, devicePixelRatio, fallbackSize);
  let backingStoreReset = false;
  if (canvas.width !== metrics.pixelWidth) { canvas.width = metrics.pixelWidth; backingStoreReset = true; }
  if (canvas.height !== metrics.pixelHeight) { canvas.height = metrics.pixelHeight; backingStoreReset = true; }
  ctx?.setTransform(metrics.ratio, 0, 0, metrics.ratio, 0, 0);
  return { metrics, backingStoreReset };
}
