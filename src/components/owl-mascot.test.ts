// @vitest-environment happy-dom
// The owl is drawn by the real SVG engine (requestAnimationFrame + DOM attributes), so these mount it and read the face
// it actually paints, the way deer-mascot.test.ts does for the fawn.
import { act, createElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";

import { BotAvatar, MengAvatar, OFFICIAL_OWL_GRADIENT } from "./Avatar";
import { OWL_CREAM, OWL_INK, OWL_PLATE, OWL_SAND } from "./owl-face";
import { PICKABLE_STATES } from "@/lib/mascot";
import { MASCOT_BODIES, MASCOT_BODY_IDS } from "../../shared/mascot-bodies";
import { DEFAULT_BOT_BODY } from "../../shared/default-bot";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement | null = null;
let root: ReturnType<typeof createRoot> | null = null;

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  host?.remove();
  root = null;
  host = null;
});

async function mount(element: ReactElement): Promise<HTMLDivElement> {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(element));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 90)); });
  return host;
}

const svgOf = (view: HTMLElement) => view.querySelector('[data-meng-mascot="owl"] svg') as SVGSVGElement;
const discsOf = (svg: SVGSVGElement) => [...svg.querySelectorAll('[data-meng-owl-face="discs"] circle')];
const beakOf = (svg: SVGSVGElement) => svg.querySelector('[data-meng-owl-face="beak"]');
const inkEyes = (svg: SVGSVGElement, ink: string) =>
  [...svg.querySelectorAll("path")].filter((path) => (path.getAttribute("fill") ?? "").toLowerCase() === ink.toLowerCase());

describe("守夜 as a mascot body", () => {
  it("is the first body in the catalog, named 守夜, and the built-in helper's own", () => {
    expect(MASCOT_BODY_IDS[0]).toBe("owl");
    expect(MASCOT_BODIES.owl.name).toBe("守夜");
    expect(DEFAULT_BOT_BODY).toBe("owl");
    expect(MASCOT_BODIES.owl.body).toContain('fill="{{GRADIENT}}"');
    expect(MASCOT_BODIES.owl.body).toContain(`fill="${OWL_SAND}"`);
  });

  it("draws its own face: two cream face discs, ink eyes and the sand beak", async () => {
    const view = await mount(createElement(MengAvatar, { color: "orange", bodyId: "owl", state: "idle", animated: false, size: 96 }));
    const svg = svgOf(view);
    expect(svg).not.toBeNull();
    const discs = discsOf(svg);
    expect(discs).toHaveLength(2);
    for (const disc of discs) expect(disc.getAttribute("fill")).toBe(OWL_CREAM);
    expect(inkEyes(svg, OWL_INK)).toHaveLength(2);
    expect(beakOf(svg)?.getAttribute("fill")).toBe(OWL_SAND);
    expect(view.querySelector("img")).toBeNull();
    expect(view.innerHTML).not.toContain("app-icon.svg");
  });

  it("paints every expression differently, from its own table rather than the shared cursor shapes", async () => {
    const signatures = new Map<string, string>();
    for (const state of PICKABLE_STATES) {
      const view = await mount(createElement(MengAvatar, { color: "orange", bodyId: "owl", state, animated: false, size: 96 }));
      const svg = svgOf(view);
      const eyes = inkEyes(svg, OWL_INK);
      expect(eyes, state).toHaveLength(2);
      for (const eye of eyes) expect((eye.getAttribute("d") ?? "").length, state).toBeGreaterThan(40);
      const mouth = [...svg.querySelectorAll("path")].find((path) => path.getAttribute("stroke") !== null && path.getAttribute("fill") === "none");
      signatures.set(state, eyes.map((eye) => eye.getAttribute("d")).join("|") + "#" + (mouth?.getAttribute("d") ?? ""));
      await act(async () => root!.unmount());
      host!.remove();
      root = null;
      host = null;
    }
    expect(signatures.size).toBe(PICKABLE_STATES.length);
    // Ten tiles, at least eight visibly different drawings (eight designed faces, two shared between neighbours).
    expect(new Set(signatures.values()).size).toBeGreaterThanOrEqual(8);
    expect(signatures.get("sleeping")).not.toBe(signatures.get("happy"));
    expect(signatures.get("thinking")).not.toBe(signatures.get("idle"));
  });

  it("takes the bot's own colour as a three-stop gradient, exactly as the deer does", async () => {
    const palettes = new Map<string, string>();
    for (const color of ["orange", "blue", "pink", "green"] as const) {
      const view = await mount(createElement(MengAvatar, { color, bodyId: "owl", state: "idle", animated: false, size: 64 }));
      const svg = svgOf(view);
      const stops = [...svg.querySelectorAll("stop")].map((stop) => stop.getAttribute("stop-color")!.toLowerCase()).join(",");
      palettes.set(color, stops);
      await act(async () => root!.unmount());
      host!.remove();
      root = null;
      host = null;
    }
    expect(new Set(palettes.values()).size).toBe(4);
    expect(palettes.get("blue")).toBe("#a5c5f4,#377fe6,#204a85");
    // The materials never follow it: the discs stay cream and the beak sand in every colour.
    for (const color of ["orange", "blue"] as const) {
      const view = await mount(createElement(MengAvatar, { color, bodyId: "owl", state: "idle", animated: false, size: 64 }));
      const svg = svgOf(view);
      expect(discsOf(svg).map((disc) => disc.getAttribute("fill"))).toEqual([OWL_CREAM, OWL_CREAM]);
      expect(beakOf(svg)?.getAttribute("fill")).toBe(OWL_SAND);
      await act(async () => root!.unmount());
      host!.remove();
      root = null;
      host = null;
    }
  });

  it("takes the chosen face feature: a white disc with ink eyes, or a dark disc with cream eyes", async () => {
    const read = async (faceColor: "white" | "black") => {
      const view = await mount(createElement(MengAvatar, { color: "orange", bodyId: "owl", faceColor, state: "idle", animated: false, size: 64 }));
      const svg = svgOf(view);
      const result = {
        discs: discsOf(svg).map((disc) => disc.getAttribute("fill")),
        ink: inkEyes(svg, OWL_INK).length,
        creamEyes: inkEyes(svg, OWL_CREAM).length,
      };
      await act(async () => root!.unmount());
      host!.remove();
      root = null;
      host = null;
      return result;
    };
    const white = await read("white");
    expect(white.discs).toEqual(["#FFFFFF", "#FFFFFF"]);
    expect(white.ink).toBeGreaterThanOrEqual(2);
    expect(white.creamEyes).toBe(0);

    const black = await read("black");
    expect(black.discs).toEqual([OWL_INK, OWL_INK]);
    expect(black.ink).toBe(0);
    expect(black.creamEyes).toBeGreaterThanOrEqual(2);
  });

  it("is what the built-in helper's own avatar draws, and keeps the design's flat crop under 32px", async () => {
    const large = await mount(createElement(BotAvatar, { bot: { name: "小梦", color: "orange", defaultBot: {} }, size: 112, animated: false }));
    expect(large.querySelector('[data-meng-mascot="owl"]')).not.toBeNull();
    expect(large.querySelector('[data-default-mascot]')).toBeNull();
    expect(discsOf(svgOf(large))).toHaveLength(2);
    await act(async () => root!.unmount());
    host!.remove();
    root = null;
    host = null;

    const small = await mount(createElement(BotAvatar, { bot: { name: "小梦", color: "orange", defaultBot: {} }, size: 28, animated: false }));
    expect(small.querySelector('[data-default-mascot="owl"]')).not.toBeNull();
    expect(small.querySelector('[data-meng-mascot]')).toBeNull();
    expect(small.innerHTML).not.toContain("app-icon.svg");
  });

  it("wears the design's 盘紫 plate while the helper still looks as it shipped, and the palette only after a colour is chosen", async () => {
    const stopsOf = async (element: ReactElement) => {
      const view = await mount(element);
      const stops = [...svgOf(view).querySelectorAll("stop")].map((stop) => stop.getAttribute("stop-color")!.toLowerCase());
      await act(async () => root!.unmount());
      host!.remove();
      root = null;
      host = null;
      return stops;
    };
    const plate = OFFICIAL_OWL_GRADIENT.map((stop) => stop.toLowerCase());
    expect(plate[1]).toBe(OWL_PLATE.toLowerCase());

    // The untouched helper is the purple night watch of the exports, on its stored default colour and on an old chrome
    // record alike (both read as "no colour was ever chosen").
    for (const color of ["orange", "chrome"] as const) {
      const stops = await stopsOf(createElement(BotAvatar, { bot: { name: "小梦", color, defaultBot: {} }, size: 112, animated: false }));
      expect(stops, color).toEqual(plate);
      expect(stops, color).not.toContain("#e78531");
    }
    // The same for a slot that passes the helper's own look straight to MengAvatar (About, ChiefIntro).
    const direct = await stopsOf(createElement(MengAvatar, { color: "orange", bodyId: "owl", defaultMascot: true, size: 76, animated: false }));
    expect(direct).toEqual(plate);

    // Once a colour is picked, the palette paints the owl like any other body.
    for (const [color, middle] of [["blue", "#377fe6"], ["pink", "#d84f8b"], ["green", "#009957"]] as const) {
      const stops = await stopsOf(createElement(BotAvatar, { bot: { name: "小梦", color, defaultBot: {} }, size: 112, animated: false }));
      expect(stops[1], color).toBe(middle);
    }
    // An ordinary bot's orange owl is the ordinary orange palette: the plate is only the built-in helper's own look.
    const ordinary = await stopsOf(createElement(BotAvatar, { bot: { name: "Scout", color: "orange", mascotBody: "owl" }, size: 112, animated: false }));
    expect(ordinary).not.toEqual(plate);
    expect(ordinary[1]).toBe("#e78531");
  });
});
