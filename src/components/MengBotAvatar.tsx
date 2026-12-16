// The MengBot mark as an avatar — approved design B (紫夜): the cream deer on the deep-purple plate, edged with the
// aurora ring so the plate stays visible on a dark surface. Shape is the official public/app-icon.svg path, inlined
// unchanged in ./mengbot-mark; this file only places it on the box and never redraws, reshapes or dresses the deer.
//
// Two framings, one shape. At avatar sizes the deer is drawn at 0.71 of the box (the design's crop, which keeps the
// antlers clear of the plate's corners). Under 28px that crop plus a thickened outline turned the mark into a white
// blob, so small marks use the official icon's own framing instead: the path exactly where public/app-icon.svg puts it,
// no stroke, no transform — a 16/20/24px mark is then the app icon at 16/20/24px.
import { cn } from "@/lib/cn";
import { MENG_BOT_DEER_PATH } from "./mengbot-mark";

/** The mark's own grid: every number below is in these units, whatever size the avatar renders at. */
export const MENG_BOT_VIEWBOX = 1024;
/** The official plate's corner radius (232/1024, the same 22.66% public/app-icon.svg uses). */
export const MENG_BOT_PLATE_RADIUS = 232;
export const MENG_BOT_PLATE = "#2B1B56";
export const MENG_BOT_DEER = "#F7F4EC";
export const MENG_BOT_RING = "#6C4CFF";

/** The deer's drawn box on the grid (the measured outline x188 y113 w650 h797, grown to 750x897 with even margins). */
const DEER_BOX = { x: 138, y: 63, width: 750, height: 897 };
/**
 * k = deer width ÷ avatar size, measured pixel by pixel for this rounded-square plate (the circular plate would take
 * 0.65). At 0.71 the antlers clear the plate's corners while the deer keeps the official icon's proportions instead of
 * filling the box.
 */
const DEER_SCALE = 0.71;
const DEER_WIDTH = 650;

/** Four decimals of the 1024 grid: far below a device pixel at any size this avatar renders at. */
function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

/** The deer's scale on the 1024 grid, matching the design's exports (deer 0.71 of the box). */
const DEER_UNIT_SCALE = (DEER_SCALE * MENG_BOT_VIEWBOX) / DEER_WIDTH;
export const MENG_BOT_DEER_SCALE = round4(DEER_UNIT_SCALE);
/** The same 9.04% padding each side the approved exports use, in 1024 units. */
export const MENG_BOT_DEER_PAD = round4((MENG_BOT_VIEWBOX - DEER_UNIT_SCALE * DEER_BOX.width) / 2);
/** The avatar framing: where the path sits on the grid from MENG_BOT_AVATAR_FRAME_MIN up. */
export const MENG_BOT_DEER_TRANSFORM =
  `translate(${MENG_BOT_DEER_PAD} ${MENG_BOT_DEER_PAD}) scale(${MENG_BOT_DEER_SCALE}) translate(-${DEER_BOX.x} -${DEER_BOX.y})`;

/**
 * Below this the mark is drawn as the app icon is (official framing, no stroke); at and above it, as the design's
 * avatar (0.71 of the box). 28px is where the crop first has pixels to spare: the deer's antlers keep their fork and
 * the plate keeps its dark margin.
 */
export const MENG_BOT_AVATAR_FRAME_MIN = 28;

/**
 * Where the deer's path sits for a given size: the avatar transform, or null for the official icon's own framing.
 * Small marks carry no transform at all, so they are the shipped icon pixel for pixel.
 */
export function mengBotDeerTransform(size: number): string | null {
  return size >= MENG_BOT_AVATAR_FRAME_MIN ? MENG_BOT_DEER_TRANSFORM : null;
}

export type MengBotAvatarStatus = "online" | "busy" | "away" | "offline";

/** The presence tints the app already draws (TeamMonitorRail.stateTone): nothing new to theme. */
export const MENG_BOT_STATUS_TONE: Record<MengBotAvatarStatus, string> = {
  online: "bg-success",
  busy: "bg-amber-500",
  away: "bg-amber-400",
  offline: "bg-ink-tertiary/40",
};

/** Below this the dot would eat the mark, so a status is simply not drawn. */
export const MENG_BOT_STATUS_MIN_SIZE = 24;

/** A 1–2px ring at any size, so the plate's edge reads on the dark skins too. */
export function mengBotRingWidth(size: number): number {
  // The design's ladder: 1px on the tiny marks, 1.5px through the sidebar sizes, 2px from 64.
  if (size <= 24) return 1;
  if (size < 64) return 1.5;
  return 2;
}

/** The dot's diameter, bucketed like the presence dots the rest of the app draws (6/8/10px). */
export function mengBotStatusDot(size: number): number {
  if (size < 28) return 6;
  if (size < 40) return 8;
  return 10;
}

export type MengBotAvatarProps = {
  /** Rendered size in px; 28 unless a slot asks for its own. */
  size?: number;
  /** A presence dot; sizes under 24px have no room for one, so it is dropped there. */
  status?: MengBotAvatarStatus | null;
  /** The aurora ring (on by default). */
  ring?: boolean;
  /** Announced as the avatar's own text; without it the avatar is decoration and hidden from screen readers. */
  label?: string;
  className?: string;
  /** The surface behind the dot, so its separator ring matches what the avatar sits on. */
  dotRingClassName?: string;
};

/**
 * The MengBot account's avatar: the deer mark, with an optional presence dot. A real Cloud photo always wins over it,
 * so call sites decide; this component only draws the mark.
 */
export function MengBotAvatar({
  size = 28,
  status = null,
  ring = true,
  label,
  className,
  dotRingClassName = "ring-2 ring-app",
}: MengBotAvatarProps) {
  const transform = mengBotDeerTransform(size);
  // In grid units, so the ring stays 1–2px at every size. It rides the plate's own edge: the design drew it as an
  // outer box-shadow, which would grow the avatar past the `size` its slot reserved.
  const ringWidth = (mengBotRingWidth(size) * MENG_BOT_VIEWBOX) / Math.max(size, 1);
  const dot = status !== null && size >= MENG_BOT_STATUS_MIN_SIZE ? status : null;
  return (
    <span
      className={cn("relative inline-flex shrink-0", className)}
      style={{ width: size, height: size }}
      data-mengbot-avatar={size}
    >
      <svg
        viewBox={`0 0 ${MENG_BOT_VIEWBOX} ${MENG_BOT_VIEWBOX}`}
        width={size}
        height={size}
        className="block size-full"
        data-mengbot-mark=""
        role={label ? "img" : undefined}
        aria-label={label}
        aria-hidden={label ? undefined : true}
        focusable="false"
      >
        <rect width={MENG_BOT_VIEWBOX} height={MENG_BOT_VIEWBOX} rx={MENG_BOT_PLATE_RADIUS} fill={MENG_BOT_PLATE} />
        {ring && (
          <rect
            data-mengbot-ring=""
            x={ringWidth / 2}
            y={ringWidth / 2}
            width={MENG_BOT_VIEWBOX - ringWidth}
            height={MENG_BOT_VIEWBOX - ringWidth}
            rx={MENG_BOT_PLATE_RADIUS - ringWidth / 2}
            fill="none"
            stroke={MENG_BOT_RING}
            strokeWidth={ringWidth}
          />
        )}
        <path
          data-mengbot-deer=""
          data-deer-frame={transform ? "avatar" : "icon"}
          d={MENG_BOT_DEER_PATH}
          fill={MENG_BOT_DEER}
          // The official icon's own fill rule, kept with the shape: this path draws identically under either rule.
          fillRule="evenodd"
          transform={transform ?? undefined}
        />
      </svg>
      {dot && (
        <span
          aria-hidden
          data-mengbot-status={dot}
          // Top-end, where the account dot has always sat (the design keeps that slot).
          className={cn("absolute -end-0.5 -top-0.5 rounded-full", dotRingClassName, MENG_BOT_STATUS_TONE[dot])}
          style={{ width: mengBotStatusDot(size), height: mengBotStatusDot(size) }}
        />
      )}
    </span>
  );
}
