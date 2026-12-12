import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";

const STYLE = `
@keyframes pm-breathe { 0%,100% { transform: translateY(0) scale(1); } 50% { transform: translateY(-2px) scale(1.015); } }
@keyframes pm-sway { 0%,100% { transform: rotate(-3deg); } 50% { transform: rotate(4deg); } }
@keyframes pm-sparkle { 0% { opacity: 0; transform: scale(.4); } 30% { opacity: 1; transform: scale(1); } 100% { opacity: 0; transform: scale(1.5); } }
.pm-breathe { animation: pm-breathe 3.6s ease-in-out infinite; transform-origin: 100px 150px; }
.pm-leaf { animation: pm-sway 4.2s ease-in-out infinite; transform-origin: 100px 58px; }
.pm-pressed { animation: pm-press .32s cubic-bezier(.2,1.6,.4,1); }
@keyframes pm-press { 0% { transform: scale(1); } 40% { transform: scale(1.08,.92); } 70% { transform: scale(.96,1.04); } 100% { transform: scale(1); } }
.pm-sparkle { animation: pm-sparkle .7s ease-out both; }
@media (prefers-reduced-motion: reduce) {
  .pm-breathe, .pm-leaf, .pm-pressed, .pm-sparkle { animation: none !important; }
}
`;

/** The peach mascot: a small, original character with a real click, blink, gaze and talking mouth. */
export function PeachMascot({
  size = 72,
  interactive = true,
  speaking = false,
  className,
  onSay,
}: {
  size?: number;
  interactive?: boolean;
  speaking?: boolean;
  className?: string;
  onSay?: () => void;
}) {
  const [pressed, setPressed] = useState(false);
  const [blink, setBlink] = useState(false);
  const [wink, setWink] = useState(false);
  const [sparkle, setSparkle] = useState(false);
  const [mouthOpen, setMouthOpen] = useState(false);
  const [gaze, setGaze] = useState({ x: 0, y: 0 });
  const alive = useRef(true);
  const pressTimer = useRef<number | null>(null);
  const winkTimer = useRef<number | null>(null);
  const sparkleTimer = useRef<number | null>(null);

  useEffect(() => {
    alive.current = true;
    let timer = 0;
    const loop = () => {
      timer = window.setTimeout(() => {
        if (!alive.current) return;
        setBlink(true);
        window.setTimeout(() => alive.current && setBlink(false), 120);
        loop();
      }, 3600 + Math.random() * 2600);
    };
    loop();
    return () => {
      alive.current = false;
      window.clearTimeout(timer);
      if (pressTimer.current) window.clearTimeout(pressTimer.current);
      if (winkTimer.current) window.clearTimeout(winkTimer.current);
      if (sparkleTimer.current) window.clearTimeout(sparkleTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!speaking) return;
    const timer = window.setInterval(() => setMouthOpen((open) => !open), 130);
    return () => {
      window.clearInterval(timer);
      setMouthOpen(false);
    };
  }, [speaking]);

  const press = () => {
    if (!interactive) return;
    setPressed(true);
    setWink(true);
    setSparkle(true);
    onSay?.();
    if (pressTimer.current) window.clearTimeout(pressTimer.current);
    if (winkTimer.current) window.clearTimeout(winkTimer.current);
    if (sparkleTimer.current) window.clearTimeout(sparkleTimer.current);
    pressTimer.current = window.setTimeout(() => setPressed(false), 340);
    winkTimer.current = window.setTimeout(() => setWink(false), 720);
    sparkleTimer.current = window.setTimeout(() => setSparkle(false), 760);
  };

  const move = (event: React.PointerEvent<HTMLSpanElement>) => {
    if (!interactive) return;
    const box = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * 2 - 1;
    const y = ((event.clientY - box.top) / box.height) * 2 - 1;
    setGaze({ x: Math.max(-1, Math.min(1, x)) * 4, y: Math.max(-1, Math.min(1, y)) * 3 });
  };

  const Tag = interactive ? "button" : "span";
  return (
    <span className={cn("inline-flex shrink-0", className)}>
      <style>{STYLE}</style>
      <Tag
        type={interactive ? "button" : undefined}
        aria-label={interactive ? "和 MengBot 桃子互动" : undefined}
        onClick={interactive ? press : undefined}
        onPointerMove={interactive ? move : undefined}
        onPointerLeave={interactive ? () => setGaze({ x: 0, y: 0 }) : undefined}
        className={cn("group relative block shrink-0 rounded-[22%] outline-none focus-visible:ring-2 focus-visible:ring-accent/70", pressed && "pm-pressed")}
        style={{ width: size, height: size }}
      >
        <svg viewBox="0 0 200 200" width={size} height={size} role="img" aria-hidden={!interactive}>
          <defs>
            <linearGradient id="pm-peach" x1=".18" y1=".05" x2=".82" y2=".95">
              <stop offset="0" stopColor="#FFF0AE" />
              <stop offset=".34" stopColor="#FFB49B" />
              <stop offset=".68" stopColor="#FF8F9E" />
              <stop offset="1" stopColor="#93CF96" />
            </linearGradient>
            {/* 左上柔光：像一个真实水果的受光面 */}
            <radialGradient id="pm-gloss" cx=".32" cy=".22" r=".62">
              <stop offset="0" stopColor="#FFFFFF" stopOpacity=".55" />
              <stop offset=".55" stopColor="#FFFFFF" stopOpacity=".12" />
              <stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
            </radialGradient>
            {/* 脸颊的暖色晕染 */}
            <radialGradient id="pm-blush" cx=".5" cy=".5" r=".5">
              <stop offset="0" stopColor="#FF7E8C" stopOpacity=".55" />
              <stop offset="1" stopColor="#FF7E8C" stopOpacity="0" />
            </radialGradient>
            {/* 眼睛的深色玻璃质感 */}
            <radialGradient id="pm-eye" cx=".38" cy=".3" r=".75">
              <stop offset="0" stopColor="#3A2036" />
              <stop offset="1" stopColor="#1B0F19" />
            </radialGradient>
            <linearGradient id="pm-face" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#FFFDF8" />
              <stop offset="1" stopColor="#F8EDE0" />
            </linearGradient>
            <filter id="pm-shadow" x="-30%" y="-30%" width="160%" height="160%">
              <feDropShadow dx="0" dy="5" stdDeviation="4" floodColor="#120820" floodOpacity=".28" />
            </filter>
          </defs>
          <ellipse cx="100" cy="183" rx="54" ry="7" fill="#120820" opacity=".22" />
          <g className="pm-breathe">
            <path d="M54 61C54 48 64 38 77 38H123C136 38 146 48 146 61V151C146 164 136 174 123 174H77C64 174 54 164 54 151Z" fill="url(#pm-peach)" filter="url(#pm-shadow)" />
            <path d="M68 73C68 64 75 57 84 57H116C125 57 132 64 132 73V146C132 155 125 162 116 162H84C75 162 68 155 68 146Z" fill="url(#pm-face)" />
            {/* 果皮受光：左上柔光 + 右下薄阴影，让圆润感立起来 */}
            <path d="M54 61C54 48 64 38 77 38H123C136 38 146 48 146 61V151C146 164 136 174 123 174H77C64 174 54 164 54 151Z" fill="url(#pm-gloss)" />
            <g className="pm-leaf">
              <path d="M100 46C92 32 77 28 68 33C73 45 86 51 100 46Z" fill="#7EBA62" />
              <path d="M100 46C108 30 123 25 133 30C128 43 114 50 100 46Z" fill="#9BCB76" />
              <path d="M100 46V34" stroke="#5A9A49" strokeWidth="4" strokeLinecap="round" />
              <path d="M100 45C93 37 84 33 74 33" stroke="#5A9A49" strokeWidth="1.6" strokeLinecap="round" opacity=".7" fill="none" />
              <path d="M100 45C107 36 116 32 126 31" stroke="#5A9A49" strokeWidth="1.6" strokeLinecap="round" opacity=".7" fill="none" />
              <ellipse cx="84" cy="37" rx="7" ry="3" fill="#FFFFFF" opacity=".28" transform="rotate(-18 84 37)" />
            </g>
            <g transform={`translate(${gaze.x} ${gaze.y})`}>
              <ellipse cx="84" cy="108" rx="9.2" ry={blink ? 1.5 : 12.2} fill="url(#pm-eye)" />
              {!blink && <ellipse cx="80.8" cy="102.4" rx="2.6" ry="3.4" fill="#fff" opacity=".95" />}
              {!blink && <ellipse cx="87.2" cy="114" rx="1.5" ry="2" fill="#fff" opacity=".55" />}
              {!blink && <path d="M76.5 97.5C78 95.5 80 94.4 82.2 94.2" stroke="#3A2036" strokeWidth="1.6" strokeLinecap="round" fill="none" opacity=".8" />}
              {wink ? (
                <path d="M108 108C112 103 117 103 121 108" fill="none" stroke="#2B1727" strokeWidth="3.6" strokeLinecap="round" />
              ) : (
                <>
                  <ellipse cx="116" cy="108" rx="9.2" ry={blink ? 1.5 : 12.2} fill="url(#pm-eye)" />
                  {!blink && <ellipse cx="112.8" cy="102.4" rx="2.6" ry="3.4" fill="#fff" opacity=".95" />}
                  {!blink && <ellipse cx="119.2" cy="114" rx="1.5" ry="2" fill="#fff" opacity=".55" />}
                  {!blink && <path d="M109 97.5C110.5 95.5 112.5 94.4 114.7 94.2" stroke="#3A2036" strokeWidth="1.6" strokeLinecap="round" fill="none" opacity=".8" />}
                </>
              )}
            </g>
            <ellipse cx="69" cy="124" rx="12" ry="8" fill="url(#pm-blush)" />
            <ellipse cx="131" cy="124" rx="12" ry="8" fill="url(#pm-blush)" />
            <ellipse cx="69" cy="123" rx="4.6" ry="2.4" fill="#FF9AA2" opacity=".5" />
            <ellipse cx="131" cy="123" rx="4.6" ry="2.4" fill="#FF9AA2" opacity=".5" />
            {speaking && mouthOpen ? (
              <ellipse cx="100" cy="138" rx="12" ry="8" fill="#2B1727" />
            ) : (
              <>
                <path d="M87 136.5C93 144.5 107 144.5 113 136.5" fill="none" stroke="#2B1727" strokeWidth="3.6" strokeLinecap="round" />
                <path d="M92 140.5C96 143.2 104 143.2 108 140.5" fill="none" stroke="#FF8B93" strokeWidth="1.8" strokeLinecap="round" opacity=".7" />
              </>
            )}
          </g>
          {sparkle && (
            <g className="pm-sparkle" fill="#FFD86B">
              <path d="M32 62L35 54L38 62L46 65L38 68L35 76L32 68L24 65Z" />
              <path d="M164 132L166 127L168 132L173 134L168 136L166 141L164 136L159 134Z" />
            </g>
          )}
        </svg>
      </Tag>
    </span>
  );
}
