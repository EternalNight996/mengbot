// The MengBot mark as an avatar: the approved 紫夜 design's geometry (plate 232, deer 0.71 of the box, aurora ring)
// and its two framings — the avatar's crop at 28px and up, the official icon's own framing below that — plus no
// presence dot under 24px.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  MENG_BOT_DEER,
  MENG_BOT_DEER_PAD,
  MENG_BOT_DEER_SCALE,
  MENG_BOT_DEER_TRANSFORM,
  MENG_BOT_PLATE,
  MENG_BOT_PLATE_RADIUS,
  MENG_BOT_RING,
  MENG_BOT_AVATAR_FRAME_MIN,
  MENG_BOT_STATUS_MIN_SIZE,
  MENG_BOT_VIEWBOX,
  MengBotAvatar,
  mengBotDeerTransform,
  mengBotRingWidth,
  mengBotStatusDot,
  type MengBotAvatarProps,
} from "./MengBotAvatar";
import { MENG_BOT_DEER_PATH } from "./mengbot-mark";

const render = (props: MengBotAvatarProps = {}) => renderToStaticMarkup(createElement(MengBotAvatar, props));
/** The shape the shipped app icon draws: the one source this avatar may use. */
const officialPath = () => {
  const svg = readFileSync(fileURLToPath(new URL("../../public/app-icon.svg", import.meta.url)), "utf8");
  const match = /<path[^>]*\sd="([^"]+)"/.exec(svg);
  expect(match, "public/app-icon.svg still draws one path").not.toBeNull();
  return match![1]!;
};
const attribute = (html: string, name: string) =>
  new RegExp(`\\s${name}="([^"]*)"`).exec(html)?.[1];
/** The deer's own <path>, so the ring's attributes can never answer for it. */
const deerTag = (html: string) => /<path[^>]*data-mengbot-deer[^>]*>/.exec(html)?.[0] ?? "";

describe("the mark", () => {
  it("is the official app-icon path, byte for byte — the deer is never redrawn", () => {
    const official = officialPath();
    expect(MENG_BOT_DEER_PATH).toBe(official);
    expect(MENG_BOT_DEER_PATH.startsWith("M437,544c-17.3-17.3-32.2-36.4-51-52.5")).toBe(true);
    // Every size draws that same string: nothing here re-forms a "smaller" deer.
    for (const size of [16, 24, 28, 96]) expect(render({ size })).toContain(`d="${official}"`);
  });

  it("sits on a 1024 grid on the approved plate, with the deer at 0.71 of the box", () => {
    const html = render({ size: 32 });
    expect(html).toContain(`viewBox="0 0 ${MENG_BOT_VIEWBOX} ${MENG_BOT_VIEWBOX}"`);
    expect(html).toContain(`rx="${MENG_BOT_PLATE_RADIUS}"`);
    expect(html).toContain(`fill="${MENG_BOT_PLATE}"`);
    expect(html).toContain(`fill="${MENG_BOT_DEER}"`);
    expect(html).toContain(`transform="${MENG_BOT_DEER_TRANSFORM}"`);
    // 0.71 x 1024 of deer, with the exports' 9.04% padding either side.
    expect(MENG_BOT_DEER_SCALE).toBeCloseTo(1.1185, 4);
    expect(MENG_BOT_DEER_PAD).toBeCloseTo(92.5538, 4);
  });

  it("paints the same approved colours on a light and a dark page (the skin never inverts it)", () => {
    const html = render({ size: 40 });
    // Literal colours, not skin tokens: [data-skin] can only change what a var() reads.
    expect(html).not.toContain("var(--");
    expect(html).toContain(`stroke="${MENG_BOT_RING}"`);
    expect(render({ size: 40 })).toBe(html);
  });

  it("draws the official icon framing below 28px and the avatar crop from 28px up — never a stroke", () => {
    expect(MENG_BOT_AVATAR_FRAME_MIN).toBe(28);
    // Small marks are the shipped icon: the path exactly where public/app-icon.svg puts it, nothing else.
    for (const size of [16, 20, 24]) {
      const tag = deerTag(render({ size }));
      expect(attribute(tag, "transform"), `${size}px keeps the official framing`).toBeUndefined();
      expect(attribute(tag, "data-deer-frame")).toBe("icon");
      expect(attribute(tag, "stroke")).toBeUndefined();
      expect(attribute(tag, "stroke-width")).toBeUndefined();
    }
    // From there the design's crop, still with no stroke: the thickened outline was what turned 16px into a white blob.
    for (const size of [28, 32, 96]) {
      const tag = deerTag(render({ size }));
      expect(attribute(tag, "transform")).toBe(MENG_BOT_DEER_TRANSFORM);
      expect(attribute(tag, "data-deer-frame")).toBe("avatar");
      expect(attribute(tag, "stroke")).toBeUndefined();
    }
    expect(mengBotDeerTransform(24)).toBeNull();
    expect(mengBotDeerTransform(28)).toBe(MENG_BOT_DEER_TRANSFORM);
  });

  it("keeps the aurora ring a 1–2px hairline inside the plate, and can be turned off", () => {
    expect([mengBotRingWidth(16), mengBotRingWidth(24), mengBotRingWidth(28), mengBotRingWidth(64)]).toEqual([1, 1, 1.5, 2]);
    const html = render({ size: 24 });
    const ring = /data-mengbot-ring=""[^>]*>/.exec(html)?.[0];
    expect(ring, "the ring is drawn").toBeTruthy();
    const width = Number(attribute(ring!, "stroke-width"));
    const x = Number(attribute(ring!, "x"));
    // 1px of a 24px avatar is 1024/24 grid units, centred on the plate edge so neither edge shows a seam.
    expect(width).toBeCloseTo(1024 / 24, 6);
    expect(x).toBeCloseTo(width / 2, 6);
    expect(Number(attribute(ring!, "width"))).toBeCloseTo(1024 - width, 6);
    expect(attribute(ring!, "stroke")).toBe(MENG_BOT_RING);
    expect(render({ ring: false })).not.toContain("data-mengbot-ring");
  });
});

describe("presence", () => {
  it("draws the status dot only where the mark has room for one", () => {
    expect(MENG_BOT_STATUS_MIN_SIZE).toBe(24);
    expect(render({ size: 23, status: "online" })).not.toContain("data-mengbot-status");
    expect(render({ size: 24, status: "online" })).toContain('data-mengbot-status="online"');
    expect(render({ size: 32 })).not.toContain("data-mengbot-status");
    expect(mengBotStatusDot(24)).toBe(6);
    expect(mengBotStatusDot(32)).toBe(8);
    expect(mengBotStatusDot(48)).toBe(10);
  });

  it("wears the app's own presence tints, on the surface it sits on", () => {
    const dot = (status: MengBotAvatarProps["status"], dotRingClassName?: string) =>
      /<span[^>]*data-mengbot-status[^>]*>/.exec(render({ size: 32, status, dotRingClassName }))?.[0] ?? "";
    expect(dot("online")).toContain("bg-success");
    expect(dot("busy")).toContain("bg-amber-500");
    expect(dot("away")).toContain("bg-amber-400");
    expect(dot("offline")).toContain("bg-ink-tertiary/40");
    // Top-end, where the app has always put this dot.
    expect(dot("online")).toContain("-top-0.5");
    // The separator matches what the avatar sits on, like the app's other dots.
    expect(dot("online")).toContain("ring-2 ring-app");
    expect(dot("online", "ring-2 ring-panel")).toContain("ring-2 ring-panel");
    expect(dot("online")).toContain('aria-hidden="true"');
  });
});

describe("accessibility", () => {
  it("is decoration unless it is given something to say", () => {
    const quiet = render({ size: 28 });
    expect(quiet).toContain('aria-hidden="true"');
    expect(quiet).not.toContain('role="img"');
    const named = render({ size: 28, label: "MengBot account" });
    expect(named).toContain('role="img"');
    expect(named).toContain('aria-label="MengBot account"');
    expect(named).not.toContain('aria-hidden="true"');
  });

  it("keeps the caller's own class and size on the box", () => {
    const html = render({ size: 34, className: "ring-1 ring-inset" });
    expect(html).toContain('data-mengbot-avatar="34"');
    expect(html).toContain("ring-1 ring-inset");
    expect(html).toContain('width="34" height="34"');
  });
});
