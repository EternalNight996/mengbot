// Real-level double ring for the floating ball. The call page already publishes smoothed real microphone and playback
// levels (~25 fps); these pure helpers shape that single true scalar into 24 bars per ring and five meter segments. No
// random noise is added at silence: level zero yields zero bars, so the ring only rests on its static baseline.

export const ORB_WAVE_BARS = 24;
export const ORB_MIC_RING_COLOR = Object.freeze([92, 214, 255]);
export const ORB_PLAY_RING_COLOR = Object.freeze([68, 232, 164]);
export const ORB_WAVE_MIN_LEVEL = 0.02;

const clamp01 = (value: unknown): number => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.min(1, number)) : 0;
};

const envelopeCache = new Map<number, readonly number[]>();
/** Fixed spectral envelope shared by both rings: a few soft lobes, symmetric enough to read as a dial, not random data. */
function envelopeFor(count: number): readonly number[] {
  const cached = envelopeCache.get(count);
  if (cached) return cached;
  const weights: number[] = [];
  for (let index = 0; index < count; index += 1) {
    const u = index / count;
    const lobe = 0.5 + 0.5 * Math.cos((u - 0.5) * Math.PI * 2);
    const ripple = 0.5 + 0.5 * Math.abs(Math.sin(u * Math.PI * 6 + 0.7) * Math.cos(u * Math.PI * 2.5));
    weights.push(clamp01(0.22 + 0.78 * lobe * (0.55 + 0.45 * ripple)));
  }
  envelopeCache.set(count, weights);
  return weights;
}

/**
 * 24 radial bar heights in 0..1 for one true level. Below the floor every bar is exactly 0 (silence). Above it the
 * whole envelope rises with the level; `motion` only gently shifts the lobes while sound is actually present.
 */
export function orbWaveBars(level: unknown, motion = 0, count = ORB_WAVE_BARS): number[] {
  const bars = Math.max(1, Math.round(Number.isFinite(Number(count)) ? Number(count) : ORB_WAVE_BARS));
  const energy = clamp01(level);
  const envelope = envelopeFor(bars);
  const phase = Number.isFinite(motion) ? motion : 0;
  if (energy < ORB_WAVE_MIN_LEVEL) return new Array<number>(bars).fill(0);
  return Array.from({ length: bars }, (_, index) => {
    const shift = 0.72 + 0.28 * Math.sin(phase + index * 0.83);
    return clamp01(energy * shift * envelope[index]! * 1.45);
  });
}

/** Five LED-like volume segments for a true level: [1,0.5,0,0,0] at half volume, all zero at silence. */
export function orbMeterSegments(level: unknown, segments = 5): number[] {
  const count = Math.max(1, Math.round(Number.isFinite(Number(segments)) ? Number(segments) : 5));
  const energy = clamp01(level);
  const filled = energy * count;
  return Array.from({ length: count }, (_, index) => clamp01(filled - index));
}
