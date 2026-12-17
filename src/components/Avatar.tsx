import {
  forwardRef,
  memo,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { cn } from "@/lib/cn";
import { CHROME_EYES, CHROME_GRADIENT, MENG_COLORS, type MengColor, type MengMotion, type MengState } from "@/lib/mascot";
import { CursorAvatar, type CursorAvatarHandle } from "./CursorAvatar";
import { avatarCropRadius, botAvatarProfile, clampAvatarFocus, clampAvatarZoom, mascotFaceInk, type BotAvatarCrop, type MascotFaceColor } from "../../shared/bot-avatar";
import { MASCOT_BODIES, botMascotBody, type MascotBody } from "../../shared/mascot-bodies";
import { isDreamyBody, isHalloweenBody, type BotBodyId } from "../../shared/bot-body";
import { useHalloweenDressed, wornBody } from "@/lib/halloween-dress";
import { useDreamyDressed, wornDreamyBody } from "@/lib/dreamy-dress";
import { CarvedAvatar } from "./CarvedAvatar";
import { usePrefersReducedMotion } from "./mascot-clock";
import { steelBodyImage } from "@/lib/steel-body";
import { DEER_EYE_INK } from "./deer-silhouette";
import { deerExpressionForState } from "./deer-face";
import { OWL_PLATE, owlExpressionForState, owlFacePalette } from "./owl-face";
import { DEFAULT_BOT_BODY, DEFAULT_BOT_COLOR, effectiveBotColor, isOfficialDefaultBotLook } from "../../shared/default-bot";
import { MengBotMascotAvatar, MENG_BOT_MASCOT_SIMPLE_MAX } from "./MengBotMascot";
import { ClientEmployeeAvatar } from "./ClientEmployeeAvatar";
import { clientEmployeeKindOf } from "../../shared/client-employee";

export const EYE_SCALE = 1.12;
export const MOUTH_WEIGHT = 11;
/** The size an avatar slot starts from; the owl mark has no default of its own and reuses this one. */
const DEFAULT_AVATAR_SIZE = 44;

const POINTER_GAZE = { forward: 1, authored: 0.25 };

interface MotionFaces
  extends Partial<
    Record<Exclude<MengMotion, "none">, { state?: MengState; blink?: boolean; spin?: number }>
  > {}

const MOTION_FACE: MotionFaces = {
  arrive: { state: "spawning", spin: 900 },
  switch: { state: "waking", spin: 620 },
  customize: { state: "proud", blink: true },
  alert: { state: "alerting" },
  thinking: { state: "thinking" },
  working: { state: "working" },
  launch: { state: "loading" },
  success: { state: "happy", blink: true },
  celebrate: { state: "celebrate", spin: 700 },
  blink: { blink: true },
  surprise: { state: "surprised", blink: true },
  failure: { state: "sad" },
};

const MOTION_FACE_MS = 1400;

function mix(hex: string, toward: string, t: number): string {
  const a = Number.parseInt(hex.slice(1), 16);
  const b = Number.parseInt(toward.slice(1), 16);
  const channel = (shift: number) => {
    const va = (a >> shift) & 0xff;
    const vb = (b >> shift) & 0xff;
    return Math.round(va + (vb - va) * t);
  };
  return `#${[channel(16), channel(8), channel(0)]
    .map((part) => part.toString(16).padStart(2, "0"))
    .join("")}`;
}

/** One fill and its two shades: light at the top-right, deep at the bottom-left. */
const gradientFromFill = (fill: string): [string, string, string] => [
  mix(fill, "#ffffff", 0.55),
  fill,
  mix(fill, "#000000", 0.42),
];

const gradientFor = (color: MengColor): [string, string, string] =>
  color === "chrome" ? CHROME_GRADIENT : gradientFromFill(MENG_COLORS[color] ?? MENG_COLORS.green);

/** 守夜's official finish: the exports' own 盘紫 plate, shaded by the same rule as every other body. The untouched helper
 * is the purple night watch the design draws; the first colour its person picks is what repaints it. */
export const OFFICIAL_OWL_GRADIENT: [string, string, string] = gradientFromFill(OWL_PLATE);

export function roomAvatarGradient(color: MengColor): [string, string, string] {
  const fill = `var(--identity-${color})`;
  return [
    `color-mix(in srgb, ${fill} 82%, #ffffff)`,
    fill,
    `color-mix(in srgb, ${fill} 82%, #000000)`,
  ];
}

export type MengAvatarHandle = CursorAvatarHandle;

export type MengAvatarProps = {
  color: MengColor;
  state?: MengState;
  expression?: number;
  size?: number;
  label?: string;
  motion?: MengMotion;
  motionKey?: number;
  turn?: number;
  gaze?: { x?: number; y?: number };
  spring?: number;
  eyeScale?: number;
  showMouth?: boolean;
  mouthStroke?: number;
  forward?: boolean;
  lookAround?: number;
  trackPointer?: boolean;
  animated?: boolean;
  /** A spoken reply is playing: the mouth follows the 0.42s speech cycle. */
  speaking?: boolean;
  bodyId?: BotBodyId;
  gradient?: [string, string, string];
  faceColor?: MascotFaceColor | null;
  /** Draw this silhouette instead of the bot's worn body, e.g. the peach the default bot wears. */
  silhouette?: MascotBody | null;
  /** This slot draws the built-in helper's own look (守夜). At and below the design's 32px threshold that is the flat
   * exported crop, which is the drawing that reads at 18–30px; above it the very same owl is a real mascot body, so its
   * expressions, colour and face colour all apply. Slots that preview a body rather than a bot leave it off. */
  defaultMascot?: boolean;
};

function MengAvatarComponent(props: MengAvatarProps, ref: React.Ref<MengAvatarHandle>) {
  const { bodyId, color, size, state, motion, motionKey, gaze, trackPointer, animated, label, defaultMascot } = props;
  // The built-in helper's own look is the owl. The small slots keep the design's flat crop, which is the drawing that
  // reads at 18–30px; anything above 32px is drawn by the mascot engine from MASCOT_BODIES.owl, so the same owl wears
  // every expression, the chosen colour and the chosen face colour. It keeps the slot's size and its label either way.
  const slotSize = size ?? DEFAULT_AVATAR_SIZE;
  if (defaultMascot && slotSize <= MENG_BOT_MASCOT_SIMPLE_MAX) {
    return (
      <span data-default-mascot="owl" className="inline-flex shrink-0">
        <MengBotMascotAvatar size={slotSize} label={label} />
      </span>
    );
  }
  // Dreamy bodies are worn in every theme, like the Halloween ones: the skin
  // decides the window's colours, not which bodies a bot may keep.
  const resolvedBody = bodyId;
  if (isHalloweenBody(resolvedBody) || isDreamyBody(resolvedBody)) {
    return (
      <CarvedAvatar
        ref={ref}
        body={resolvedBody}
        color={color}
        faceColor={props.faceColor}
        size={size}
        state={state}
        motion={motion}
        motionKey={motionKey}
        gaze={gaze}
        trackPointer={trackPointer}
        animated={animated}
        label={label}
      />
    );
  }
  return <GradientAvatar ref={ref} {...props} bodyId={resolvedBody} />;
}

function GradientAvatarComponent(
  {
    color,
    state = "idle",
    expression,
    size = DEFAULT_AVATAR_SIZE,
    label,
    motion = "none",
    motionKey = 0,
    turn,
    gaze,
    spring,
    eyeScale,
    showMouth,
    mouthStroke,
    forward = true,
    lookAround,
    trackPointer = true,
    animated = true,
    speaking = false,
    bodyId,
    gradient,
    faceColor,
    defaultMascot = false,
    silhouette: silhouetteOverride,
  }: MengAvatarProps,
  ref: React.Ref<MengAvatarHandle>,
) {
  const silhouette = silhouetteOverride ?? MASCOT_BODIES[botMascotBody(bodyId)];
  const chrome = color === "chrome";
  const faceInk = mascotFaceInk(faceColor);
  const silhouetteId = (silhouette as { id?: string }).id;
  const deer = silhouetteId === "deer";
  // 守夜 draws its own face (cream discs, ink eyes, sand beak), so the chosen face colour picks that palette first: its
  // ink is the one that reads on the disc, and its outline still paints the eyes.
  const owl = silhouetteId === "owl";
  const owlPalette = owl ? owlFacePalette(faceColor) : null;
  // The helper's own look wears the design's 盘紫 plate until its person picks a colour: still the default colour means no
  // colour was ever chosen, so the palette (the helper's default of orange included) must not repaint the official owl.
  const officialPlate = owl && defaultMascot && color === DEFAULT_BOT_COLOR;
  const inner = useRef<CursorAvatarHandle>(null);
  useImperativeHandle(ref, () => ({
    blink: () => inner.current?.blink(),
    spin: (durationMs?: number) => inner.current?.spin(durationMs),
    setExpression: (index: number) => inner.current?.setExpression(index),
  }));

  const [motionState, setMotionState] = useState<MengState | null>(null);
  useEffect(() => {
    if (motion === "none" || !animated) return;
    const beat = MOTION_FACE[motion];
    if (!beat) return;
    if (beat.blink) inner.current?.blink();
    if (beat.spin) inner.current?.spin(beat.spin);
    if (!beat.state) return;
    setMotionState(beat.state);
    const timer = setTimeout(() => setMotionState(null), MOTION_FACE_MS);
    return () => clearTimeout(timer);
  }, [motion, motionKey, animated]);

  const [pointer, setPointer] = useState({ x: 0, y: 0 });
  const reduced = usePrefersReducedMotion();
  const lastSpin = useRef(0);
  const range = forward ? POINTER_GAZE.forward : POINTER_GAZE.authored;
  const onPointerMove = (event: ReactPointerEvent<HTMLSpanElement>) => {
    if (!trackPointer || !animated) return;
    const rect = event.currentTarget.getBoundingClientRect();
    setPointer({
      x: Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width) * 2 - 1)) * range,
      y: Math.max(-1, Math.min(1, ((event.clientY - rect.top) / rect.height) * 2 - 1)) * range,
    });
  };
  const onPointerLeave = () => setPointer({ x: 0, y: 0 });
  // Every bot avatar turns once when clicked, with the same 1.2s cooldown as 小梦. Reduced motion
  // keeps the click useful (the pointer handler still runs) but never spins.
  const spinOnClick = () => {
    if (!animated || reduced) return;
    const now = Date.now();
    if (now - lastSpin.current < 1_200) return;
    lastSpin.current = now;
    inner.current?.spin(550);
  };

  return (
    <span
      data-meng-mascot={(silhouette as { id?: string }).id}
      className={cn("inline-flex shrink-0", animated && !reduced && (motionState ?? state) === "idle" && "meng-avatar-float")}
      onClick={spinOnClick}
      onPointerMove={trackPointer && animated ? onPointerMove : undefined}
      onPointerLeave={trackPointer && animated ? onPointerLeave : undefined}
    >
      <CursorAvatar
        ref={inner}
        state={motionState ?? state}
        // The deer and the owl wear their own designed faces for every state; other mascots keep the shared pools.
        expression={
          owl
            ? (expression ?? owlExpressionForState(motionState ?? state))
            : deer
              ? (expression ?? deerExpressionForState(motionState ?? state))
              : expression
        }
        size={size}
        silhouette={silhouette}
        gradient={gradient ?? (officialPlate ? OFFICIAL_OWL_GRADIENT : gradientFor(color))}
        picture={chrome && !faceInk ? steelBodyImage(silhouette.id, size, globalThis.devicePixelRatio ?? 1) : null}
        cuteFace={(silhouette as { id: string }).id === "peach"}
        deerFace={deer}
        owlFace={owl}
        owlFaceDisc={owlPalette?.disc}
        eyeColor={owlPalette?.ink ?? faceInk ?? (deer ? DEER_EYE_INK : chrome ? CHROME_EYES : undefined)}
        title={label ?? null}
        lookAround={lookAround ?? (forward ? 0 : 1)}
        gaze={{ x: (gaze?.x ?? 0) + pointer.x, y: (gaze?.y ?? 0) + pointer.y }}
        turn={turn}
        spring={spring}
        eyeScale={eyeScale}
        showMouth={showMouth}
        mouthStroke={mouthStroke}
        speaking={speaking}
        paused={!animated}
      />
    </span>
  );
}

const GradientAvatar = forwardRef(GradientAvatarComponent);

export const MengAvatar = memo(forwardRef(MengAvatarComponent));

export type BotAvatarProps = Omit<MengAvatarProps, "color" | "gradient"> & {
  readable?: boolean;
  bot: {
    name?: string;
    color: MengColor;
    avatarUrl?: string | null;
    avatarCrop?: BotAvatarCrop;
    avatarZoom?: number;
    avatarFocusX?: number;
    avatarFocusY?: number;
    mascotBody?: BotBodyId | null;
    mascotFaceColor?: MascotFaceColor | null;
    defaultBot?: unknown;
    /** The desktop client that runs this employee: it draws that client's own mark, never the mascot. */
    clientKind?: unknown;
  };
};

export type BotAvatarOutcome = "flatImage" | "gradientMascot";

/** Mirrored name for name by resolveBotAvatarOutcome in ios/Sources/CompanionCore/BotAvatarRendering.swift. */
export function resolveBotAvatarOutcome(params: {
  avatarCrop: BotAvatarCrop;
  hasUrl: boolean;
  imageFailed: boolean;
}): BotAvatarOutcome {
  const { avatarCrop, hasUrl, imageFailed } = params;
  if (!hasUrl) return "gradientMascot";
  if (avatarCrop === "mascot") return "gradientMascot";
  if (imageFailed) return "gradientMascot";
  return "flatImage";
}

export function BotAvatar({ bot, size = 44, label, readable = false, ...mascotProps }: BotAvatarProps) {
  const profile = botAvatarProfile(bot);
  // A client employee is drawn as its client: the app's own mark, with the badge that says who executes. The mascot
  // and any uploaded picture belong to MengBot employees, so one rule decides the whole look from one field.
  const clientKind = clientEmployeeKindOf(bot);
  const dressedHalloween = useHalloweenDressed();
  const dressedDreamy = useDreamyDressed();
  const [imageFailed, setImageFailed] = useState(false);
  // The built-in helper's legacy chrome record (no body chosen) is its old default finish, not a colour choice: it is
  // drawn orange. Seasonal costumes use the same effective colour as every other orange bot.
  const color = effectiveBotColor(bot);

  useEffect(() => setImageFailed(false), [profile.avatarUrl]);

  const outcome = resolveBotAvatarOutcome({
    avatarCrop: profile.avatarCrop,
    hasUrl: Boolean(profile.avatarUrl),
    imageFailed,
  });

  if (clientKind) return <ClientEmployeeAvatar kind={clientKind} size={size} label={label ?? bot.name} />;

  // Only the active skin dresses the bots; the other skin's switch is ignored.
  const worn = dressedHalloween
    ? wornBody(bot.mascotBody, color, true)
    : dressedDreamy
      ? wornDreamyBody(bot.mascotBody, color, true)
      : bot.mascotBody;

  if (outcome !== "flatImage") {
    // The built-in helper's untouched look is the 守夜 (C2) owl mark: no body of its own (records from before bodies
    // existed) and the deer body it shipped with are both the official look, and the same official-look rule every other
    // surface reads decides it here. A body its person picked — and any seasonal costume it is dressed in, which is not
    // that body — still draws through the gradient engine, exactly as any other bot's does. Flat crops keep their picture.
    const bodyId = worn ?? (bot.defaultBot ? DEFAULT_BOT_BODY : undefined);
    // Official look or not, the drawing is the owl: no body at all (records from before bodies existed) and the deer
    // earlier releases shipped both resolve to the owl; a body its person picked still draws that body.
    const officialLook = isOfficialDefaultBotLook({ defaultBot: bot.defaultBot, mascotBody: bodyId });
    return (
      <MengAvatar
        bodyId={officialLook ? DEFAULT_BOT_BODY : bodyId}
        {...mascotProps}
        defaultMascot={officialLook}
        color={color}
        faceColor={bot.mascotFaceColor}
        gradient={readable ? roomAvatarGradient(color) : undefined}
        size={size}
        label={label ?? bot.name}
      />
    );
  }

  const radius = avatarCropRadius(profile.avatarCrop);
  const zoom = clampAvatarZoom(bot.avatarZoom ?? 1);
  const focusX = clampAvatarFocus(bot.avatarFocusX ?? 0.5);
  const focusY = clampAvatarFocus(bot.avatarFocusY ?? 0.5);
  const origin = `${focusX * 100}% ${focusY * 100}%`;
  return (
    <span
      className="relative block shrink-0 overflow-hidden bg-raised"
      style={{ width: size, height: size, borderRadius: radius }}
    >
      <img
        src={profile.avatarUrl}
        alt={label ?? (bot.name ? `${bot.name} avatar` : "Bot avatar")}
        width={size}
        height={size}
        draggable={false}
        onError={() => setImageFailed(true)}
        className="block size-full max-w-none object-cover"
        style={{
          width: size,
          height: size,
          objectPosition: origin,
          transform: zoom === 1 ? undefined : `scale(${zoom})`,
          transformOrigin: origin,
        }}
      />
    </span>
  );
}

export function InitialsAvatar({
  initials,
  avatarUrl,
  size = 32,
  fallback,
  fontSize,
  className,
}: {
  initials: string;
  avatarUrl?: string;
  size?: number;
  className?: string;
  /** drawn instead of the initials, for a person with no name or email to take them from */
  fallback?: ReactNode;
  fontSize?: number;
}) {
  // A picture that is gone (a restored backup carries the address, not the file) falls back to the initials.
  const [failed, setFailed] = useState<string | null>(null);
  if (avatarUrl && failed !== avatarUrl) {
    return <img src={avatarUrl} alt="" onError={() => setFailed(avatarUrl)} className={cn("shrink-0 rounded-full object-cover", className)} style={{ width: size, height: size }} />;
  }
  return (
    <div
      className={cn("flex shrink-0 items-center justify-center rounded-full bg-raised text-ink-secondary font-medium", className)}
      style={{ width: size, height: size, fontSize: fontSize ?? size * 0.38 }}
    >
      {fallback ?? initials}
    </div>
  );
}
