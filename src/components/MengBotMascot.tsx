// The 装备守夜 v5 (C2) mascot — a night-watch owl with a head lamp and a chest token. Two drawings live here, both exactly
// as the approved design exports draw them: the avatar crop (MengBotMascotAvatar) for the account's own small slots, and
// the full figure (MengBotMascotFigure) for the first-run screen and the empty chat. Same paths, same numbers, same flat
// fills — no gradients, no runtime image to fetch and flash.
//
// Two crop drawings, one rule: at and below 32px the simplified crop is the one that reads (no blush, one lamp bead, no
// lamp band) — the detailed crop's cheek and lamp rings collapse into a smudge there; above 32px the detailed crop,
// where those rings finally have pixels. Every slot the app has for this mark today is 18–30px, so the simplified
// drawing is the one that ships; the detailed one is here for the larger places as they arrive.
//
// The figure has one drawing and three faces (mascot-full.svg / -happy.svg / -focus.svg). The exports differ in the face
// group alone: head, cheek, lamp, badge, wings and feet are byte-identical between the three, so they are written once
// below and only the face is chosen. (The happy export's README mentions two sparkles; no sparkle geometry is in the
// exported file itself, so none is drawn.)
//
// Colours are the design's literal hexes on both skins: the mark is brand, not theme, so [data-skin] never repaints it.
import type { ReactElement } from "react";
import { cn } from "@/lib/cn";
import { OWL_CREAM, OWL_INK, OWL_PLATE, OWL_SAND } from "./owl-face";

/** The exports' own crop of the head, in their own units — 192x160, not a square: the crop is the head, not the plate. */
export const MENG_BOT_MASCOT_VIEWBOX = "64 46 192 160";

/** The exports' own full figure, in their own units — 252x246: head, token, wings and feet. */
export const MENG_BOT_MASCOT_FIGURE_VIEWBOX = "34 44 252 246";

/** tokens.json: 盘紫深 plateDeep — the lamp band the bead sits on. */
export const MENG_BOT_MASCOT_PLATE_DEEP = "#1E1140";
/** tokens.json: 极光 aurora — the plate's edge, the lamp ring, the blush. */
export const MENG_BOT_MASCOT_AURORA = "#6C4CFF";
// The four materials the flat drawing and the live owl body share, defined once in owl-face.ts and named here for the
// flat crop and its call sites: 盘紫 plate (body, ear feathers), 奶油 cream (the face discs), 暖砂 sand (lamp, beak),
// 墨 ink (the eyes).
/** tokens.json: 盘紫 plate — body, ear feathers. */
export const MENG_BOT_MASCOT_PLATE = OWL_PLATE;
/** tokens.json: 奶油 cream — the two face discs. */
export const MENG_BOT_MASCOT_CREAM = OWL_CREAM;
/** tokens.json: 暖砂 sand — the lamp bead and the beak. */
export const MENG_BOT_MASCOT_SAND = OWL_SAND;
/** tokens.json: 墨 ink — the eyes. */
export const MENG_BOT_MASCOT_INK = OWL_INK;
/** tokens.json: statusLight.idle 待命 — the lamp the export draws on the chest token. The same lamp is 工作 sand and 完成
 *  cream; the design switches those two fields to say so, and the geometry never changes. */
export const MENG_BOT_MASCOT_IDLE_LIGHT = "#9B84FF";

// The shared geometry: both exports draw the ears, the body, the face discs, the eyes and the beak from these exact
// strings. Only the cheek, the lamp and (outside the crop) the token differ between them, so those are the only parts
// that get two versions below — the head can never drift between the drawings.
const EAR_LEFT = "M116 92 Q98 60 108 52 Q124 62 144 88 Z";
const EAR_RIGHT = "M204 92 Q222 60 212 52 Q196 62 176 88 Z";
const BODY =
  "M160 86 C247 86 253 132 253 164 C253 236 221 262 160 262 C99 262 67 236 67 164 C67 132 73 86 160 86 Z";
const BEAK = "M160 168 L169 184 L151 184 Z";

// The drawings, shared by both slots: every group here is the export's own markup, so the figure and the avatar can
// never drift apart. Only the face, the blush and the lamp's level of detail differ, and those take an argument.

/** head: the two ear feathers, the body plate, its aurora edge, the two cream face discs. */
function MascotHead() {
  return (
    <>
      <path d={EAR_LEFT} fill={MENG_BOT_MASCOT_PLATE} />
      <path d={EAR_RIGHT} fill={MENG_BOT_MASCOT_PLATE} />
      <path d={BODY} fill={MENG_BOT_MASCOT_PLATE} />
      <path d={BODY} fill="none" stroke={MENG_BOT_MASCOT_AURORA} strokeWidth="2.2" opacity="0.5" />
      <circle cx="112" cy="152" r="42" fill={MENG_BOT_MASCOT_CREAM} />
      <circle cx="208" cy="152" r="42" fill={MENG_BOT_MASCOT_CREAM} />
    </>
  );
}

/** cheek: the exports' aurora blush, two flat petals under the eyes. */
function MascotCheek() {
  return (
    <>
      <ellipse cx="102" cy="168" rx="15" ry="9" fill={MENG_BOT_MASCOT_AURORA} opacity="0.18" />
      <ellipse cx="218" cy="168" rx="15" ry="9" fill={MENG_BOT_MASCOT_AURORA} opacity="0.18" />
    </>
  );
}

/** lamp: band, bead, aurora ring and glow when detailed; one bead and a smaller glow when not. */
function MascotLamp({ detailed }: { detailed: boolean }) {
  return (
    <>
      {detailed && <rect x="133" y="68" width="54" height="15" rx="7.5" fill={MENG_BOT_MASCOT_PLATE_DEEP} />}
      <circle cx="160" cy="76" r={detailed ? 9 : 7} fill={MENG_BOT_MASCOT_SAND} />
      {detailed && <circle cx="160" cy="76" r="13" fill="none" stroke={MENG_BOT_MASCOT_AURORA} strokeWidth="2.2" opacity="0.7" />}
      <circle cx="160" cy="76" r={detailed ? 24 : 14} fill={MENG_BOT_MASCOT_SAND} opacity="0.14" />
    </>
  );
}

/** The calm face the avatar crop always wears: two ink eyes with two cream highlights each, then the sand beak. */
function MascotCalmFace() {
  return (
    <>
      <ellipse cx="112" cy="150" rx="16" ry="16.96" fill={MENG_BOT_MASCOT_INK} />
      <circle cx="117.76" cy="143.5552" r="5" fill={MENG_BOT_MASCOT_CREAM} />
      <circle cx="105.6" cy="157.1232" r="3" fill={MENG_BOT_MASCOT_CREAM} />
      <ellipse cx="208" cy="150" rx="16" ry="16.96" fill={MENG_BOT_MASCOT_INK} />
      <circle cx="213.76" cy="143.5552" r="5" fill={MENG_BOT_MASCOT_CREAM} />
      <circle cx="201.6" cy="157.1232" r="3" fill={MENG_BOT_MASCOT_CREAM} />
      <path d={BEAK} fill={MENG_BOT_MASCOT_SAND} />
    </>
  );
}

/** 开心: both eyes closed into upturned arcs, the beak, and a smile under it. */
function MascotHappyFace() {
  return (
    <>
      <path d="M95.2 158 q16.8 -30 33.6 0" fill="none" stroke={MENG_BOT_MASCOT_INK} strokeWidth="11.52" strokeLinecap="round" />
      <path d="M191.2 158 q16.8 -30 33.6 0" fill="none" stroke={MENG_BOT_MASCOT_INK} strokeWidth="11.52" strokeLinecap="round" />
      <path d={BEAK} fill={MENG_BOT_MASCOT_SAND} />
      <path d="M147.9 196 q12.100000000000001 11 24.200000000000003 0" fill="none" stroke={MENG_BOT_MASCOT_INK} strokeWidth="4" strokeLinecap="round" />
    </>
  );
}

/** 专注: brows pressed down into two flat bars over the eyes, and a straight mouth. */
function MascotFocusFace() {
  return (
    <>
      <rect x="95.2" y="142.8" width="33.6" height="14.4" rx="7.2" fill={MENG_BOT_MASCOT_INK} />
      <rect x="191.2" y="142.8" width="33.6" height="14.4" rx="7.2" fill={MENG_BOT_MASCOT_INK} />
      <path d={BEAK} fill={MENG_BOT_MASCOT_SAND} />
      <line x1="151.2" y1="196" x2="168.8" y2="196" fill="none" stroke={MENG_BOT_MASCOT_INK} strokeWidth="4" strokeLinecap="round" />
    </>
  );
}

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
        <g data-mengbot-mascot-group="head"><MascotHead /></g>
        {/* cheek: the exports' aurora blush, only where it has pixels to sit on */}
        {detailed && (
          <g data-mengbot-mascot-group="cheek"><MascotCheek /></g>
        )}
        {/* face: the two ink eyes with their two highlights each, then the sand beak */}
        <g data-mengbot-mascot-group="face"><MascotCalmFace /></g>
        {/* lamp: the one bead at 32px and below; band, bead, aurora ring and glow above it */}
        <g data-mengbot-mascot-group="lamp"><MascotLamp detailed={detailed} /></g>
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

/** The figure's three faces: 平静, 开心 and 专注. Each is the whole face group of its own export. */
export type MengBotMascotMood = "calm" | "happy" | "focus";

export type MengBotMascotFigureProps = {
  /** Rendered size of the square slot in px; 96 unless the slot asks for its own. */
  size?: number;
  /** Which face the figure wears; 平静 unless a caller says what it is doing. */
  mood?: MengBotMascotMood;
  /** Announced as the figure's own text; without it the figure is decoration and hidden from screen readers. */
  label?: string;
  className?: string;
};

/** The three exported faces, by mood: the only group that is not shared across the drawings. */
const FIGURE_FACES: Record<MengBotMascotMood, () => ReactElement> = {
  calm: MascotCalmFace,
  happy: MascotHappyFace,
  focus: MascotFocusFace,
};

/**
 * The mascot's full figure, for the places with room for more than a head: the first-run screen and the MengBot's own
 * empty chat. It is the same drawing at every mood — a face is what changes — and the same flat design hexes on either
 * skin, so a light or dark surface never repaints it and needs no plate behind it (the 盘紫 body carries the edge).
 */
export function MengBotMascotFigure({ size = 96, mood = "calm", label, className }: MengBotMascotFigureProps) {
  const Face = FIGURE_FACES[mood];
  return (
    <span
      className={cn("relative inline-flex shrink-0 items-center justify-center", className)}
      style={{ width: size, height: size }}
      data-mengbot-figure={size}
      data-mengbot-mood={mood}
    >
      <svg
        viewBox={MENG_BOT_MASCOT_FIGURE_VIEWBOX}
        width={size}
        height={size}
        className="block size-full"
        role={label ? "img" : undefined}
        aria-label={label}
        aria-hidden={label ? undefined : true}
        focusable="false"
      >
        {/* head: ears, body plate, its aurora edge, the two cream face discs */}
        <g data-mengbot-figure-group="head"><MascotHead /></g>
        {/* cheek: the aurora blush, two flat petals under the eyes */}
        <g data-mengbot-figure-group="cheek"><MascotCheek /></g>
        {/* face: the one group that differs between 平静 / 开心 / 专注 */}
        <g data-mengbot-figure-group="face"><Face /></g>
        {/* lamp: band, bead, aurora ring and glow — the full drawing, never the avatar's simplified one */}
        <g data-mengbot-figure-group="lamp"><MascotLamp detailed /></g>
        {/* badge: the chest token and its status lamp, drawn in its idle (待命) state */}
        <g data-mengbot-figure-group="badge">
          <rect x="134" y="222" width="52" height="28" rx="9" fill={MENG_BOT_MASCOT_CREAM} />
          <circle cx="147" cy="236" r="8.5" fill={MENG_BOT_MASCOT_PLATE} />
          <circle cx="147" cy="236" r="8.5" fill="none" stroke={MENG_BOT_MASCOT_IDLE_LIGHT} strokeWidth="2.4" opacity="0.9" />
          <circle cx="147" cy="236" r="3.2" fill={MENG_BOT_MASCOT_IDLE_LIGHT} opacity="0.9" />
          <rect x="159" y="231" width="22" height="3" rx="1.5" fill={MENG_BOT_MASCOT_INK} opacity="0.3" />
          <rect x="159" y="238" width="15" height="3" rx="1.5" fill={MENG_BOT_MASCOT_AURORA} opacity="0.55" />
        </g>
        {/* wings: the two arms with their rounded hands */}
        <g data-mengbot-figure-group="wings">
          <line x1="73" y1="174" x2="55" y2="218" stroke={MENG_BOT_MASCOT_PLATE} strokeWidth="22" strokeLinecap="round" />
          <line x1="247" y1="174" x2="265" y2="218" stroke={MENG_BOT_MASCOT_PLATE} strokeWidth="22" strokeLinecap="round" />
          <circle cx="53" cy="226" r="12" fill={MENG_BOT_MASCOT_CREAM} />
          <circle cx="267" cy="226" r="12" fill={MENG_BOT_MASCOT_CREAM} />
        </g>
        {/* feet: two legs and their sand feet */}
        <g data-mengbot-figure-group="feet">
          <line x1="134" y1="258" x2="134" y2="276" stroke={MENG_BOT_MASCOT_SAND} strokeWidth="13" strokeLinecap="round" />
          <line x1="186" y1="258" x2="186" y2="276" stroke={MENG_BOT_MASCOT_SAND} strokeWidth="13" strokeLinecap="round" />
          <rect x="124" y="274" width="20" height="9" rx="4.5" fill={MENG_BOT_MASCOT_SAND} />
          <rect x="176" y="274" width="20" height="9" rx="4.5" fill={MENG_BOT_MASCOT_SAND} />
        </g>
      </svg>
    </span>
  );
}
