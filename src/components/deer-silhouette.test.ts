import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { MengAvatar } from "./Avatar";
import { DEER_EYE_INK, DEER_SILHOUETTE } from "./deer-silhouette";
import { CHROME_GRADIENT, MENG_COLORS } from "@/lib/mascot";
import { MASCOT_BODIES, MASCOT_BODY_IDS } from "../../shared/mascot-bodies";
import {
  DEFAULT_BOT_BODY,
  DEFAULT_BOT_COLOR,
  effectiveBotColor,
  isLegacyDefaultBotChrome,
  isOfficialDefaultBotLook,
} from "../../shared/default-bot";

const renderDeer = (color: Parameters<typeof MengAvatar>[0]["color"], extra: Record<string, unknown> = {}) =>
  renderToStaticMarkup(createElement(MengAvatar, { color, bodyId: "deer", animated: false, ...extra }));

const stopsOf = (markup: string) => [...markup.matchAll(/stop-color="([^"]+)"/g)].map((match) => match[1]!.toLowerCase());

describe("the deer mascot silhouette", () => {
  it("is a real catalog entry with its own name, second behind the built-in helper's 守夜", () => {
    expect(MASCOT_BODY_IDS[0]).toBe("owl");
    expect(MASCOT_BODY_IDS[1]).toBe("deer");
    expect(MASCOT_BODIES.deer).toEqual(DEER_SILHOUETTE);
    expect(DEER_SILHOUETTE.id).toBe("deer");
    expect(DEER_SILHOUETTE.name).toBe("Deer");
    expect(MASCOT_BODY_IDS).toEqual(["owl", "deer", "cursor", "blob", "circle", "squircle", "capsule", "drop", "shield", "hexagon", "diamond", "star"]);
  });

  it("draws a new chibi deer — branching antlers, leaf ears, a muzzle and rosy cheeks — not the official logo or the peach", () => {
    const { body, clip, fit } = DEER_SILHOUETTE;
    expect(fit).toBe("translate(0 0) scale(1.142705)");
    expect(body).toContain('stroke="{{GRADIENT}}"');
    expect(body).toContain('fill="{{GRADIENT}}"');
    expect(body).toContain("stroke-linecap=\"round\"");
    expect(body).toContain("#FFF6EC");
    expect(body).toContain("#FFD2DC");
    expect((body.match(/stroke="\{\{GRADIENT\}\}"/g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect(body).not.toContain("app-icon");
    expect(body).not.toContain("<img");
    expect(body).not.toContain("<image");
    expect(body).not.toContain("mascot-base");
    // Only the rounded head clips the face; the antlers and ears live outside it and never cut into the eyes.
    expect(clip).toMatch(/^<path d="M100 57 [^"]+"\/>$/);
    expect(clip).not.toContain("fill=");
    expect(clip).not.toContain("stroke=");
    expect(clip).not.toContain("{{GRADIENT}}");
    expect(DEER_EYE_INK).toMatch(/^#[0-9A-F]{6}$/i);
    expect(readFileSync(new URL("../../public/app-icon.svg", import.meta.url), "utf8")).toContain('aria-label="MengBot mark"');
  });

  it("draws the coat, ears and antlers with the bot's gradient, in distinct three-stop gradients for orange, blue, pink, green and chrome", () => {
    const colors = ["orange", "blue", "pink", "green", "chrome"] as const;
    const gradients = new Map<string, string[]>();
    const markups = new Set<string>();
    for (const color of colors) {
      const markup = renderDeer(color);
      markups.add(markup);
      expect(markup).toContain('data-meng-mascot="deer"');
      expect(markup).not.toContain("{{GRADIENT}}");
      expect(markup).not.toContain("<image");
      expect(markup).not.toContain("<img");
      // Antlers are stroked with the gradient and the head/ears/muzzle pieces are filled with it.
      expect(markup).toMatch(/stroke="url\(#[^)]+-grad\)"/);
      expect((markup.match(/fill="url\(#[^)]+-grad\)"/g) ?? []).length).toBeGreaterThanOrEqual(3);
      const stops = stopsOf(markup);
      expect(stops).toHaveLength(3);
      expect(new Set(stops).size, color + " needs a real gradient, not one flat fill").toBe(3);
      if (color === "chrome") expect(stops).toEqual(CHROME_GRADIENT.map((stop) => stop.toLowerCase()));
      else expect(stops[1]).toBe(MENG_COLORS[color].toLowerCase());
      gradients.set(color, stops);
    }
    expect(new Set(markups).size).toBe(colors.length);
    expect(new Set([...gradients.values()].map((stops) => stops.join("|"))).size).toBe(colors.length);
    // A solid warm orange coat, light at the top-right and deep at the bottom-left, is the default.
    expect(gradients.get("orange")).toEqual(["#f4c8a2", "#e78531", "#864d1c"]);
  });

  it("uses warm dark ink by default for the deer's eyes and mouth, while an explicit face colour still wins", () => {
    const natural = renderDeer("orange");
    expect(natural).toContain(`fill="${DEER_EYE_INK}"`);
    expect(natural).toContain(`stroke="${DEER_EYE_INK}"`);
    expect(natural).not.toContain('stroke="#ffffff"');
    const white = renderDeer("orange", { faceColor: "white" });
    expect(white).toContain('fill="#ffffff"');
    expect(white).toContain('stroke="#ffffff"');
  });
});

describe("MengBot's orange owl defaults", () => {
  it("names orange and the owl as the built-in helper's own look", () => {
    expect(DEFAULT_BOT_COLOR).toBe("orange");
    expect(DEFAULT_BOT_BODY).toBe("owl");
    expect(MENG_COLORS[DEFAULT_BOT_COLOR]).toBe("#E78531");
  });

  it("still counts the deer earlier releases shipped as the official look, and never a body the person picked", () => {
    expect(isOfficialDefaultBotLook({ defaultBot: {}, mascotBody: "deer" })).toBe(true);
    expect(isOfficialDefaultBotLook({ defaultBot: {}, mascotBody: "owl" })).toBe(true);
    expect(isOfficialDefaultBotLook({ defaultBot: {}, mascotBody: "hexagon" })).toBe(false);
  });

  it("draws a legacy chrome helper record (no body chosen) as orange, never as chrome or the logo", () => {
    const legacy = { defaultBot: {}, color: "chrome" as const, mascotBody: null };
    expect(isLegacyDefaultBotChrome(legacy)).toBe(true);
    expect(effectiveBotColor(legacy)).toBe("orange");
    expect(isOfficialDefaultBotLook(legacy)).toBe(true);
  });

  it("keeps every colour a person actually chose, including chrome", () => {
    const chosenChrome = { defaultBot: {}, color: "chrome" as const, mascotBody: "deer" as const };
    expect(isLegacyDefaultBotChrome(chosenChrome)).toBe(false);
    expect(effectiveBotColor(chosenChrome)).toBe("chrome");
    const chosenChromeCursor = { defaultBot: {}, color: "chrome" as const, mascotBody: "cursor" as const };
    expect(effectiveBotColor(chosenChromeCursor)).toBe("chrome");
    expect(isLegacyDefaultBotChrome({ defaultBot: {}, color: "blue" as const, mascotBody: null })).toBe(false);
    expect(effectiveBotColor({ defaultBot: {}, color: "pink" as const, mascotBody: "deer" as const })).toBe("pink");
  });

  it("leaves ordinary bots alone: their stored colour is their shown colour and they have no official look", () => {
    const ordinary = { color: "chrome" as const, mascotBody: null };
    expect(isLegacyDefaultBotChrome(ordinary)).toBe(false);
    expect(effectiveBotColor(ordinary)).toBe("chrome");
    expect(isOfficialDefaultBotLook(ordinary)).toBe(false);
    expect(effectiveBotColor({ color: "green" as const })).toBe("green");
  });
});
