import { useEffect, useRef, useState } from "react";

import base from "@/assets/mascot/mascot-base.png";
import eyeLeft from "@/assets/mascot/eye-left.png";
import eyeRight from "@/assets/mascot/eye-right.png";
import mouth from "@/assets/mascot/mouth.png";
import { cn } from "@/lib/cn";
import { usePrefersReducedMotion } from "./mascot-clock";

export type PeachState = "idle" | "listening" | "thinking" | "speaking";

const LAYERS = {
  eyeL: { left: "36.71875%", top: "53.02734%", width: "8.203125%", height: "11.328125%" },
  eyeR: { left: "57.22656%", top: "53.02734%", width: "8.398438%", height: "11.328125%" },
  mouth: { left: "44.53125%", top: "60.54688%", width: "12.988281%", height: "10.15625%" },
};

/**
 * 小梦's layered avatar, from the designer's 1024px mascot: a base, two eyes and a mouth placed by
 * layers.json. It is not Live2D; it follows the agreed motion table: idle float ±3px / 3.2s,
 * blink every 4–6s for 120ms, mouth at 0.42s while speaking, a 360° turn on click with a 1.2s
 * cooldown. Reduced motion turns off float and spin but keeps blink and a gentler mouth.
 */
export function MengPeachAvatar({
  size = 64,
  state = "idle",
  speaking = false,
  interactive = true,
  label = "MengBot",
  onSay,
  className,
  animated = true,
}: {
  size?: number;
  state?: PeachState;
  speaking?: boolean;
  interactive?: boolean;
  label?: string;
  onSay?: () => void;
  className?: string;
  animated?: boolean;
}) {
  const reduced = usePrefersReducedMotion();
  const [blink, setBlink] = useState(false);
  const [spin, setSpin] = useState(0);
  const lastSpin = useRef(0);
  const alive = useRef(true);
  const talking = speaking || state === "speaking";

  useEffect(() => {
    alive.current = true;
    let timer = 0;
    const loop = () => {
      const wait = 4_000 + Math.random() * 2_000;
      timer = window.setTimeout(() => {
        if (!alive.current) return;
        setBlink(true);
        window.setTimeout(() => { if (alive.current) setBlink(false); }, 120);
        loop();
      }, wait);
    };
    loop();
    return () => { alive.current = false; window.clearTimeout(timer); };
  }, []);

  const press = () => {
    if (!interactive) return;
    onSay?.();
    if (reduced || !animated) return;
    const now = Date.now();
    if (now - lastSpin.current < 1_200) return;
    lastSpin.current = now;
    setSpin((value) => value + 1);
  };

  return (
    <span className={cn("inline-flex shrink-0 align-middle", className)} style={{ width: size, height: size }} data-meng-peach={state}>
      <span
        role={interactive ? "button" : undefined}
        tabIndex={interactive ? 0 : undefined}
        aria-label={interactive ? `和${label}互动` : label}
        onClick={interactive ? press : undefined}
        onKeyDown={interactive ? (event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          press();
        } : undefined}
        className={cn(
          "relative block size-full shrink-0 cursor-pointer overflow-visible rounded-[22%] outline-none focus-visible:ring-2 focus-visible:ring-accent/70",
          !interactive && "cursor-default",
          animated && !reduced && "meng-peach-float",
          state === "listening" && "meng-peach-listen",
          state === "thinking" && "meng-peach-think",
        )}
      >
        <span key={spin} className={cn("absolute inset-0 block", spin > 0 && !reduced && animated && "meng-peach-spin")}>
          <img src={base} alt="" aria-hidden="true" draggable={false} className="absolute inset-0 size-full select-none" />
          <img
            src={eyeLeft} alt="" aria-hidden="true" draggable={false}
            data-peach-eye="left"
            className={cn("absolute select-none", blink && "meng-peach-blink")}
            style={{ ...LAYERS.eyeL, transformOrigin: "50% 50%" }}
          />
          <img
            src={eyeRight} alt="" aria-hidden="true" draggable={false}
            data-peach-eye="right"
            className={cn("absolute select-none", blink && "meng-peach-blink")}
            style={{ ...LAYERS.eyeR, transformOrigin: "50% 50%" }}
          />
          <img
            src={mouth} alt="" aria-hidden="true" draggable={false}
            data-peach-mouth={talking ? "talking" : "rest"}
            className={cn("absolute select-none", talking && (reduced ? "meng-peach-talk-calm" : "meng-peach-talk"))}
            style={{ ...LAYERS.mouth, transformOrigin: "50% 0%" }}
          />
        </span>
        {state === "thinking" && <span aria-hidden="true" className="meng-peach-dots"><i /><i /><i /></span>}
      </span>
    </span>
  );
}
