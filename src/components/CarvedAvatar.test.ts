import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { CarvedAvatar, REST_POSE, carvedFills, carvedGeometry, dreamyFills } from "./CarvedAvatar";
import { MengAvatar } from "./Avatar";
import { HALLOWEEN_BODIES, HALLOWEEN_BODY_IDS } from "../../shared/halloween-bodies";
import { DREAMY_BODIES, DREAMY_BODY_IDS } from "../../shared/dreamy-bodies";
import { MENG_COLORS } from "@/lib/mascot";

const render = (body: (typeof HALLOWEEN_BODY_IDS)[number], color: "orange" | "purple" = "orange") =>
  renderToStaticMarkup(createElement(CarvedAvatar, { body, color, animated: false, label: body }));

const renderDreamy = (body: (typeof DREAMY_BODY_IDS)[number], color: "orange" | "purple" = "purple") =>
  renderToStaticMarkup(createElement(CarvedAvatar, { body, color, animated: false, label: body }));

describe("CarvedAvatar", () => {
  it("draws every part, two eyes, and a smile unless the drawing has its own mouth", () => {
    for (const id of HALLOWEEN_BODY_IDS) {
      const markup = render(id);
      const body = HALLOWEEN_BODIES[id];
      expect(markup).toContain(`data-carved-body="${id}"`);
      expect(markup.match(/<rect /g)?.length, id).toBe(2);
      expect(markup.match(/<path /g)?.length, id).toBe(body.parts.length + 1 + (body.eyes.mouth ? 1 : 0));
      expect(markup.includes("<ellipse"), id).toBe(body.eyes.mouth);
    }
  });

  it("is what MengAvatar wears for a Halloween body", () => {
    const markup = renderToStaticMarkup(createElement(MengAvatar, { color: "orange", bodyId: "pumpkin", animated: false }));
    expect(markup).toContain('data-carved-body="pumpkin"');
    expect(markup).not.toContain("linearGradient");
  });

  it("fills flat with the bot's colour, pale for the ghost, bone for the skull", () => {
    expect(render("pumpkin")).not.toContain("linearGradient");
    expect(carvedFills(HALLOWEEN_BODIES.pumpkin, "orange").body).not.toBe(MENG_COLORS.orange);
    expect(carvedFills(HALLOWEEN_BODIES.ghost, "purple").body).toMatch(/^#[e-f]/);
    expect(carvedFills(HALLOWEEN_BODIES.skull, "purple").body).toBe(HALLOWEEN_BODIES.skull.bone);
  });

  it("opens round eyes and an open mouth when startled", () => {
    const body = HALLOWEEN_BODIES.pumpkin;
    const rest = carvedGeometry(body, REST_POSE);
    const wide = carvedGeometry(body, { ...REST_POSE, wide: 1 });
    expect(rest.eyes[0].height).toBeGreaterThan(rest.eyes[0].width * 1.5);
    expect(Math.abs(wide.eyes[0].height - wide.eyes[0].width)).toBeLessThan(body.eyes.round * 0.1);
    expect(rest.smile.opacity).toBe(1);
    expect(wide.smile.opacity).toBe(0);
    expect(wide.open.opacity).toBe(1);
  });

  it("closes the eyes and follows the gaze", () => {
    const body = HALLOWEEN_BODIES.cat;
    const shut = carvedGeometry(body, { ...REST_POSE, shut: 1 });
    expect(shut.eyes[0].height).toBeLessThan(body.eyes.h * 0.15);
    const left = carvedGeometry(body, { ...REST_POSE, gx: -1 });
    const rest = carvedGeometry(body, REST_POSE);
    expect(left.eyes[0].x).toBeLessThan(rest.eyes[0].x);
    expect(left.body).toContain("rotate(9)");
  });

  it("draws every Dreamy body from its clip, with a ramp and two eyes", () => {
    for (const id of DREAMY_BODY_IDS) {
      const markup = renderDreamy(id);
      const body = DREAMY_BODIES[id];
      expect(markup, id).toContain(`data-dreamy-body="${id}"`);
      expect(markup, id).toContain("linearGradient");
      expect(markup.match(/<rect /g)?.length, id).toBe(2);
      expect(markup.match(/<path /g)?.length, id).toBe(2 + body.parts.length + (body.eyes.mouth ? 1 : 0));
      expect(markup.includes("<ellipse"), id).toBe(body.eyes.mouth);
    }
  });

  it("keeps the black hole pure black with a soft halo and a light face", () => {
    const markup = renderDreamy("blackhole");
    expect(markup).toContain('fill="#000000"');
    expect(markup).not.toContain('stroke="#FFFFFF"');
    expect(markup).toContain('opacity="0.055"');
    expect(markup).toContain('fill="#f8f5ff"');
    expect(markup).not.toContain('fill="#241b3f"');
  });

  it("applies the body opacity and each part's own opacity", () => {
    expect(renderDreamy("fog")).toContain('fill-opacity="0.72"');
    expect(renderDreamy("water")).toContain('fill-opacity="0.86"');
    expect(renderDreamy("fog")).toContain('opacity="0.07"');
  });

  it("lets a pinned tint override the bot colour, and uses the bot colour otherwise", () => {
    expect(dreamyFills(DREAMY_BODIES.water, "purple").base).toBe("#6FC4EC");
    expect(dreamyFills(DREAMY_BODIES.blackhole, "orange").base).toBe("#000000");
    expect(dreamyFills(DREAMY_BODIES.cloud, "purple").base).toBe(MENG_COLORS.purple);
  });
});
