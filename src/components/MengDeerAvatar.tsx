import { useRef, useState, type KeyboardEvent } from "react";

import { botAvatarProfile } from "../../shared/bot-avatar";
import { cn } from "@/lib/cn";
import type { MengMotion, MengState } from "@/lib/mascot";
import { usePrefersReducedMotion } from "./mascot-clock";

/** The shipped official MengBot app icon (deer mark); served from public like every other app icon use. */
export const MENG_DEER_AVATAR_SRC = "/app-icon.svg";

const SPIN_COOLDOWN_MS = 1_200;

export type MengDeerAvatarProps = {
  size?: number;
  /** Accepted for drop-in compatibility with MengAvatar callers; the official mark is a still logo. */
  state?: MengState;
  motion?: MengMotion;
  motionKey?: number;
  /** Lets the mark spin once on click/Enter/Space, with the same cooldown and reduced-motion calm as the mascot. */
  interactive?: boolean;
  animated?: boolean;
  label?: string;
  className?: string;
};

/**
 * Whether a bot is wearing MengBot's official deer portrait rather than an editable mascot body.
 * The built-in helper keeps the mark until its person picks a body of their own: an uploaded
 * picture only wins while a flat crop is active, and seasonal costumes still dress it as before.
 */
export function wearsOfficialDeerMark(
  bot: { defaultBot?: unknown; mascotBody?: unknown; avatarUrl?: unknown; avatarCrop?: unknown },
  dressed = false,
): boolean {
  if (!bot.defaultBot || bot.mascotBody || dressed) return false;
  return botAvatarProfile(bot).avatarCrop === "mascot";
}

/**
 * 小梦 in its default look: the official MengBot app icon, drawn as the shipped SVG at any size.
 * The official artwork is reused as-is; this component only supplies sizing, labeling and the
 * mascot's familiar idle float / click spin. It owns no timers, so unmounting is always safe.
 */
export function MengDeerAvatar({
  size = 64,
  interactive = false,
  animated = true,
  label = "MengBot",
  className,
}: MengDeerAvatarProps) {
  const reduced = usePrefersReducedMotion();
  const [spin, setSpin] = useState(0);
  const lastSpin = useRef(0);

  const turn = () => {
    if (!interactive || !animated || reduced) return;
    const now = Date.now();
    if (now - lastSpin.current < SPIN_COOLDOWN_MS) return;
    lastSpin.current = now;
    setSpin((value) => value + 1);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLSpanElement>) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    turn();
  };

  return (
    <span data-meng-deer-avatar="" className={cn("inline-flex shrink-0 align-middle", className)} style={{ width: size, height: size }}>
      <span className={cn("block size-full", animated && !reduced && "meng-avatar-float")}>
        <span
          key={spin}
          role={interactive ? "button" : undefined}
          tabIndex={interactive ? 0 : undefined}
          aria-label={interactive ? label : undefined}
          onClick={interactive ? turn : undefined}
          onKeyDown={interactive ? onKeyDown : undefined}
          className={cn(
            "block size-full",
            interactive && "cursor-pointer rounded-[22%] outline-none focus-visible:ring-2 focus-visible:ring-accent/70",
            spin > 0 && animated && !reduced && "meng-deer-spin",
          )}
        >
          <img
            src={MENG_DEER_AVATAR_SRC}
            alt={label}
            width={size}
            height={size}
            draggable={false}
            className="block size-full select-none object-contain"
          />
        </span>
      </span>
    </span>
  );
}
