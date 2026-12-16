// The avatar crop of the 装备守夜 v5 mascot: which of the design's two drawings a size gets, that the shared head is
// never re-formed between them, that the approved hexes are what ships, and that the mark stays decoration unless a
// caller gives it something to say.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  MENG_BOT_MASCOT_AURORA,
  MENG_BOT_MASCOT_CREAM,
  MENG_BOT_MASCOT_INK,
  MENG_BOT_MASCOT_PLATE,
  MENG_BOT_MASCOT_PLATE_DEEP,
  MENG_BOT_MASCOT_SAND,
  MENG_BOT_MASCOT_SIMPLE_MAX,
  MENG_BOT_MASCOT_STATUS_MIN_SIZE,
  MENG_BOT_MASCOT_VIEWBOX,
  MengBotMascotAvatar,
  mengBotMascotDrawing,
  mengBotMascotStatusDot,
  type MengBotMascotAvatarProps,
} from "./MengBotMascot";

const render = (props: MengBotMascotAvatarProps = {}) => renderToStaticMarkup(createElement(MengBotMascotAvatar, props));
const attribute = (html: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(html)?.[1];
const group = (html: string, name: string) => new RegExp(`<g data-mengbot-mascot-group="${name}"[^>]*>(.*?)</g>`).exec(html)?.[1] ?? null;

// The exports' own geometry. The head is written once in the component and both drawings draw it, so these strings
// appear verbatim at every size — the crop is never redrawn, rescaled or given a different face for small slots.
const BODY =
  "M160 86 C247 86 253 132 253 164 C253 236 221 262 160 262 C99 262 67 236 67 164 C67 132 73 86 160 86 Z";
const EAR_LEFT = "M116 92 Q98 60 108 52 Q124 62 144 88 Z";
const EAR_RIGHT = "M204 92 Q222 60 212 52 Q196 62 176 88 Z";
const BEAK = "M160 168 L169 184 L151 184 Z";

describe("the two crops", () => {
  it("draws the simplified crop at 32px and below, the detailed one above it", () => {
    expect(MENG_BOT_MASCOT_SIMPLE_MAX).toBe(32);
    expect(mengBotMascotDrawing("auto", 18)).toBe("simple");
    expect(mengBotMascotDrawing("auto", 28)).toBe("simple");
    expect(mengBotMascotDrawing("auto", 30)).toBe("simple");
    expect(mengBotMascotDrawing("auto", 32)).toBe("simple");
    expect(mengBotMascotDrawing("auto", 33)).toBe("detail");
    expect(mengBotMascotDrawing("auto", 96)).toBe("detail");
    // And the drawn svg says which one it is, so a slot can be asserted without reading paths.
    expect(attribute(render({ size: 28 }), "data-mengbot-mascot")).toBe("simple");
    expect(attribute(render({ size: 34 }), "data-mengbot-mascot")).toBe("detail");
  });

  it("forces a drawing when the caller names one", () => {
    expect(attribute(render({ size: 96, variant: "simple" }), "data-mengbot-mascot")).toBe("simple");
    expect(attribute(render({ size: 18, variant: "detail" }), "data-mengbot-mascot")).toBe("detail");
    // The default is `auto`: no caller has to repeat the threshold.
    expect(attribute(render({ size: 18 }), "data-mengbot-mascot")).toBe(attribute(render({ size: 18, variant: "auto" }), "data-mengbot-mascot"));
  });

  it("draws the same head in both crops — the ears, the plate, the face and the beak never drift", () => {
    for (const size of [18, 28, 32, 33, 96]) {
      const html = render({ size });
      expect(html).toContain(`viewBox="${MENG_BOT_MASCOT_VIEWBOX}"`);
      for (const d of [BODY, EAR_LEFT, EAR_RIGHT, BEAK]) expect(html, `${size}px keeps ${d.slice(0, 12)}`).toContain(`d="${d}"`);
      // Both eyes, both highlights each: the crop is never simplified into one flat mask.
      expect(html).toContain('cx="112" cy="150" rx="16" ry="16.96"');
      expect(html).toContain('cx="208" cy="150" rx="16" ry="16.96"');
      expect(html).toContain('cx="117.76" cy="143.5552" r="5"');
      expect(html).toContain('cx="201.6" cy="157.1232" r="3"');
    }
  });

  it("drops the details that turn to mud at small sizes", () => {
    const simple = render({ size: 28 });
    // No blush under the eyes, no lamp band, no aurora lamp ring: one bead and its glow.
    expect(group(simple, "cheek")).toBeNull();
    const lamp = group(simple, "lamp") ?? "";
    expect(lamp).not.toContain("<rect");
    expect(lamp).not.toContain("stroke");
    expect(lamp).toContain('r="7"');

    const detail = render({ size: 96 });
    const blush = group(detail, "cheek") ?? "";
    expect(blush).toContain('cx="102" cy="168" rx="15" ry="9"');
    expect(blush).toContain('cx="218" cy="168" rx="15" ry="9"');
    const bigLamp = group(detail, "lamp") ?? "";
    expect(bigLamp).toContain('<rect x="133" y="68" width="54" height="15" rx="7.5"');
    expect(bigLamp).toContain('stroke="#6C4CFF"');
    expect(bigLamp).toContain('r="9"');
  });
});

describe("the approved colours", () => {
  it("paints the design tokens as literal hexes, on either skin", () => {
    const html = render({ size: 28 });
    // tokens.json: 盘紫 body, 奶油 face, 暖砂 lamp bead and beak, 墨 eyes, 极光 edge.
    expect(html).toContain(`fill="${MENG_BOT_MASCOT_PLATE}"`);
    expect(html).toContain(`fill="${MENG_BOT_MASCOT_SAND}"`);
    expect(html).toContain(`fill="${MENG_BOT_MASCOT_CREAM}"`);
    expect(html).toContain(`fill="${MENG_BOT_MASCOT_INK}"`);
    expect(html).toContain(`stroke="${MENG_BOT_MASCOT_AURORA}"`);
    // The lamp band is the detailed crop's own colour, and only its colour.
    expect(render({ size: 96 })).toContain(`fill="${MENG_BOT_MASCOT_PLATE_DEEP}"`);
    expect(MENG_BOT_MASCOT_PLATE).toBe("#2B1B56");
    expect(MENG_BOT_MASCOT_SAND).toBe("#E0C8A2");
    expect(MENG_BOT_MASCOT_AURORA).toBe("#6C4CFF");
    expect(MENG_BOT_MASCOT_CREAM).toBe("#F7F4EC");
    expect(MENG_BOT_MASCOT_INK).toBe("#17102E");
    // Never a theme token: the mark is brand, so [data-skin] cannot repaint it.
    expect(html).not.toContain("var(--");
    expect(html).not.toContain("currentColor");
  });

  it("is self-contained: no image, no file, no fetched sprite", () => {
    const html = render({ size: 28 });
    for (const banned of ["<img", "<image", "href=", ".tmp", ".svg", "url("]) expect(html, banned).not.toContain(banned);
  });
});

describe("accessibility", () => {
  it("is decoration unless it is given something to say", () => {
    const quiet = render({ size: 28 });
    expect(quiet).toContain('aria-hidden="true"');
    expect(quiet).not.toContain('role="img"');
    expect(quiet).not.toContain("aria-label");
    const named = render({ size: 28, label: "MengBot account" });
    expect(named).toContain('role="img"');
    expect(named).toContain('aria-label="MengBot account"');
    expect(named).not.toContain('aria-hidden="true"');
  });

  it("keeps the svg out of the tab order", () => {
    for (const props of [{}, { label: "MengBot" }]) expect(render({ size: 28, ...props })).toContain('focusable="false"');
  });
});

describe("the slot", () => {
  it("keeps the caller's own class and size, never growing past it", () => {
    const html = render({ size: 18, className: "ring-1 ring-inset" });
    expect(html).toContain('data-mengbot-avatar="18"');
    expect(html).toContain("ring-1 ring-inset");
    expect(html).toContain('width="18" height="18"');
    expect(html).toContain("width:18px;height:18px");
    // 28 is the default, so a slot that says nothing is the sidebar size.
    expect(render()).toContain('width="28" height="28"');
  });

  it("draws a presence dot only where the head has room for one", () => {
    expect(MENG_BOT_MASCOT_STATUS_MIN_SIZE).toBe(24);
    expect(render({ size: 23, status: "online" })).not.toContain("data-mengbot-mascot-status");
    expect(render({ size: 24, status: "online" })).toContain('data-mengbot-mascot-status="online"');
    expect(render({ size: 28 })).not.toContain("data-mengbot-mascot-status");
    expect(mengBotMascotStatusDot(24)).toBe(6);
    expect(mengBotMascotStatusDot(28)).toBe(8);
    expect(mengBotMascotStatusDot(48)).toBe(10);
  });

  it("wears the app's own presence tints, on the surface it sits on", () => {
    const dot = (status: MengBotMascotAvatarProps["status"], dotRingClassName?: string) =>
      /<span[^>]*data-mengbot-mascot-status[^>]*>/.exec(render({ size: 32, status, dotRingClassName }))?.[0] ?? "";
    expect(dot("online")).toContain("bg-success");
    expect(dot("busy")).toContain("bg-amber-500");
    expect(dot("away")).toContain("bg-amber-400");
    expect(dot("offline")).toContain("bg-ink-tertiary/40");
    // Top-end, where the account dot has always sat, and the separator matches what the avatar sits on.
    expect(dot("online")).toContain("-top-0.5");
    expect(dot("online")).toContain("ring-2 ring-app");
    expect(dot("online", "ring-2 ring-panel")).toContain("ring-2 ring-panel");
    expect(dot("online")).toContain('aria-hidden="true"');
  });
});
