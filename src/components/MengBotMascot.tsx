// The MengBot account's own avatar: the 装备守夜 v5 (C2) mascot — a night-watch owl with a head lamp and, in the full
// figure, a chest token. This file holds the avatar crop only, and it holds it as the approved design exports draw it:
// the same paths, the same numbers, the same flat fills (no gradients, no runtime image to fetch and flash).
//
// Two crop drawings, one rule: at and below 32px the simplified crop is the one that reads (no blush, one lamp bead, no
// lamp band) — the detailed crop's cheek and lamp rings collapse into a smudge there; above 32px the detailed crop,
// where those rings finally have pixels. Every slot the app has for this mark today is 18–30px, so the simplified
// drawing is the one that ships; the detailed one is here for the larger places as they arrive.
//
// Colours are the design's literal hexes on both skins: the mark is brand, not theme, so [data-skin] never repaints it.
import { cn } from "@/lib/cn";

/** The exports' own crop of the head, in their own units — 192x160, not a square: the crop is the head, not the plate. */
export const MENG_BOT_MASCOT_VIEWBOX = "64 46 192 160";

/** tokens.json: 盘紫 plate — body, ear feathers. */
export const MENG_BOT_MASCOT_PLATE = "#2B1B56";
/** tokens.json: 盘紫深 plateDeep — the lamp band the bead sits on. */
export const MENG_BOT_MASCOT_PLATE_DEEP = "#1E1140";
/** tokens.json: 奶油 cream — the two face discs. */
export const MENG_BOT_MASCOT_CREAM = "#F7F4EC";
/** tokens.json: 极光 aurora — the plate's edge, the lamp ring, the blush. */
export const MENG_BOT_MASCOT_AURORA = "#6C4CFF";
/** tokens.json: 暖砂 sand — the lamp bead and the beak. */
export const MENG_BOT_MASCOT_SAND = "#E0C8A2";
/** tokens.json: 墨 ink — the eyes. */
export const MENG_BOT_MASCOT_INK = "#17102E";

// The shared geometry: both exports draw the ears, the body, the face discs, the eyes and the beak from these exact
// strings. Only the cheek, the lamp and (outside the crop) the token differ between them, so those are the only parts
// that get two versions below — the head can never drift between the drawings.
const EAR_LEFT = "M116 92 Q98 60 108 52 Q124 62 144 88 Z";
const EAR_RIGHT = "M204 92 Q222 60 212 52 Q196 62 176 88 Z";
const BODY =
  "M160 86 C247 86 253 132 253 164 C253 236 221 262 160 262 C99 262 67 236 67 164 C67 132 73 86 160 86 Z";
const BEAK = "M160 168 L169 184 L151 184 Z";

/** At and below this the simplified crop is drawn; above it, the detailed one. */
export const MENG_BOT_MASCOT_SIMPLE_MAX = 32;

export type MengBotMascotVariant = "auto" | "simple" | "detail";
export type MengBotMascotDrawing = Exclude<MengBotMascotVariant, "auto">;

/**
 * Which crop a given size draws: the design's own threshold, or the drawing the caller forces. `auto` is what every
 * slot uses; `simple`/`detail` exist so a place that knows better (a dense list, a large empty state) can say so.
 */
export function mengBotMascotDrawing(variant: MengBotMascotVariant, size: number): MengBotMascotDrawing {
  if (variant !== "auto") return variant;
  return size <= MENG_BOT_MASCOT_SIMPLE_MAX ? "simple" : "detail";
}

export type MengBotMascotStatus = "online" | "busy" | "away" | "offline";

/** The presence tints the app already draws (TeamMonitorRail.stateTone): nothing new to theme. */
export const MENG_BOT_MASCOT_STATUS_TONE: Record<MengBotMascotStatus, string> = {
  online: "bg-success",
  busy: "bg-amber-500",
  away: "bg-amber-400",
  offline: "bg-ink-tertiary/40",
};

/** Below this the dot would eat the head, so a status is simply not drawn. */
export const MENG_BOT_MASCOT_STATUS_MIN_SIZE = 24;

/** The dot's diameter, bucketed like the presence dots the rest of the app draws (6/8/10px). */
export function mengBotMascotStatusDot(size: number): number {
  if (size < 28) return 6;
  if (size < 40) return 8;
  return 10;
}

export type MengBotMascotAvatarProps = {
  /** Rendered size of the slot in px; 28 unless the slot asks for its own. */
  size?: number;
  /** A presence dot; slots under 24px have no room for one, so it is dropped there. */
  status?: MengBotMascotStatus | null;
  /** Announced as the avatar's own text; without it the avatar is decoration and hidden from screen readers. */
  label?: string;
  className?: string;
  /** `auto` (the default) picks the crop by size; the other two force one. */
  variant?: MengBotMascotVariant;
  /** The surface behind the dot, so its separator ring matches what the avatar sits on. */
  dotRingClassName?: string;
};

/**
 * The MengBot identity mark at avatar size. A real Cloud photo always wins over it, so call sites decide; this
 * component only draws the mascot, inside the square slot its caller reserved (the 192x160 crop is centred in that
 * square, never blown up past it).
 */
export function MengBotMascotAvatar({
  size = 28,
  status = null,
  label,
  className,
  variant = "auto",
  dotRingClassName = "ring-2 ring-app",
}: MengBotMascotAvatarProps) {
  const drawing = mengBotMascotDrawing(variant, size);
  const detailed = drawing === "detail";
  const dot = status !== null && size >= MENG_BOT_MASCOT_STATUS_MIN_SIZE ? status : null;
  return (
    <span
      className={cn("relative inline-flex shrink-0 items-center justify-center", className)}
      style={{ width: size, height: size }}
      data-mengbot-avatar={size}
    >
      <svg
        viewBox={MENG_BOT_MASCOT_VIEWBOX}
        width={size}
        height={size}
        className="block size-full"
        data-mengbot-mascot={drawing}
        role={label ? "img" : undefined}
        aria-label={label}
        aria-hidden={label ? undefined : true}
        focusable="false"
      >
        {/* head: ears, body plate, its aurora edge, the two cream face discs */}
        <g data-mengbot-mascot-group="head">
          <path d={EAR_LEFT} fill={MENG_BOT_MASCOT_PLATE} />
          <path d={EAR_RIGHT} fill={MENG_BOT_MASCOT_PLATE} />
          <path d={BODY} fill={MENG_BOT_MASCOT_PLATE} />
          <path d={BODY} fill="none" stroke={MENG_BOT_MASCOT_AURORA} strokeWidth="2.2" opacity="0.5" />
          <circle cx="112" cy="152" r="42" fill={MENG_BOT_MASCOT_CREAM} />
          <circle cx="208" cy="152" r="42" fill={MENG_BOT_MASCOT_CREAM} />
        </g>
        {/* cheek: the exports' aurora blush, only where it has pixels to sit on */}
        {detailed && (
          <g data-mengbot-mascot-group="cheek">
            <ellipse cx="102" cy="168" rx="15" ry="9" fill={MENG_BOT_MASCOT_AURORA} opacity="0.18" />
            <ellipse cx="218" cy="168" rx="15" ry="9" fill={MENG_BOT_MASCOT_AURORA} opacity="0.18" />
          </g>
        )}
        {/* face: the two ink eyes with their two highlights each, then the sand beak */}
        <g data-mengbot-mascot-group="face">
          <ellipse cx="112" cy="150" rx="16" ry="16.96" fill={MENG_BOT_MASCOT_INK} />
          <circle cx="117.76" cy="143.5552" r="5" fill={MENG_BOT_MASCOT_CREAM} />
          <circle cx="105.6" cy="157.1232" r="3" fill={MENG_BOT_MASCOT_CREAM} />
          <ellipse cx="208" cy="150" rx="16" ry="16.96" fill={MENG_BOT_MASCOT_INK} />
          <circle cx="213.76" cy="143.5552" r="5" fill={MENG_BOT_MASCOT_CREAM} />
          <circle cx="201.6" cy="157.1232" r="3" fill={MENG_BOT_MASCOT_CREAM} />
          <path d={BEAK} fill={MENG_BOT_MASCOT_SAND} />
        </g>
        {/* lamp: the one bead at 32px and below; band, bead, aurora ring and glow above it */}
        <g data-mengbot-mascot-group="lamp">
          {detailed && <rect x="133" y="68" width="54" height="15" rx="7.5" fill={MENG_BOT_MASCOT_PLATE_DEEP} />}
          <circle cx="160" cy="76" r={detailed ? 9 : 7} fill={MENG_BOT_MASCOT_SAND} />
          {detailed && <circle cx="160" cy="76" r="13" fill="none" stroke={MENG_BOT_MASCOT_AURORA} strokeWidth="2.2" opacity="0.7" />}
          <circle cx="160" cy="76" r={detailed ? 24 : 14} fill={MENG_BOT_MASCOT_SAND} opacity="0.14" />
        </g>
      </svg>
      {dot && (
        <span
          aria-hidden
          data-mengbot-mascot-status={dot}
          // Top-end, where the account dot has always sat.
          className={cn("absolute -end-0.5 -top-0.5 rounded-full", dotRingClassName, MENG_BOT_MASCOT_STATUS_TONE[dot])}
          style={{ width: mengBotMascotStatusDot(size), height: mengBotMascotStatusDot(size) }}
        />
      )}
    </span>
  );
}
