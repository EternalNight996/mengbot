// @vitest-environment happy-dom
// The deer mascot is animated by the real canvas-less SVG engine (requestAnimationFrame + DOM attributes), so these run
// it in a DOM and read the eyes and mouth it actually draws.
import { act, createElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";

import { BotAvatar, MengAvatar, type MengAvatarHandle } from "./Avatar";
import { DEER_EYE_INK } from "./deer-silhouette";
import { PICKABLE_STATES } from "@/lib/mascot";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement | null = null;
let root: ReturnType<typeof createRoot> | null = null;

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  host?.remove();
  root = null;
  host = null;
});

/** Mounts, gives the mascot clock a couple of frames to paint the face, and returns the live host. */
async function mount(element: ReactElement): Promise<HTMLDivElement> {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(element));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 90)); });
  return host;
}

const ink = DEER_EYE_INK.toLowerCase();

function face(svg: SVGSVGElement) {
  const paths = [...svg.querySelectorAll("path")];
  const eyes = paths.filter((path) => path.getAttribute("fill")?.toLowerCase() === ink);
  const mouth = paths.filter((path) => path.getAttribute("stroke")?.toLowerCase() === ink && path.getAttribute("fill") === "none");
  return { eyes, mouth };
}

const GLINT = "#fffdf6";

/** The deer's warm-white catchlights, in DOM order: main left, main right, small dot left, small dot right. */
function catchlights(svg: SVGSVGElement) {
  return [...svg.querySelectorAll("circle")]
    .filter((circle) => circle.getAttribute("fill")?.toLowerCase() === GLINT)
    .map((circle) => ({
      opacity: Number.parseFloat(circle.style.opacity || circle.getAttribute("opacity") || "0"),
      radius: Number.parseFloat(circle.getAttribute("r") ?? "0"),
      cx: Number.parseFloat(circle.getAttribute("cx") ?? "0"),
      cy: Number.parseFloat(circle.getAttribute("cy") ?? "0"),
      transform: circle.getAttribute("transform") ?? "",
    }));
}

const signature = (svg: SVGSVGElement) => {
  const { eyes, mouth } = face(svg);
  return [
    ...eyes.map((path) => `eye:${path.getAttribute("d")}@${path.getAttribute("transform")}`),
    ...mouth.map((path) => `mouth:${path.getAttribute("d")}@${path.getAttribute("transform")}`),
  ].join("|");
};

describe("the deer body paints real expressions with the shared engine", () => {
  it("draws the orange deer with dark eyes and a mouth, no logo image", async () => {
    // The helper's own look is the owl mark (see Avatar.test.ts); the deer engine is reached by a bot that chose the deer.
    const view = await mount(createElement(BotAvatar, { bot: { color: "orange", mascotBody: "deer", name: "MengBot" }, state: "curious", animated: false }));
    expect(view.querySelector("img")).toBeNull();
    const wrap = view.querySelector('[data-meng-mascot="deer"]');
    expect(wrap).not.toBeNull();
    const svg = wrap!.querySelector("svg")!;
    expect(svg.getAttribute("viewBox")).toBe("-15 -15 258.541 258.541");
    const stops = [...svg.querySelectorAll("stop")].map((stop) => stop.getAttribute("stop-color")!.toLowerCase());
    expect(stops).toEqual(["#f4c8a2", "#e78531", "#864d1c"]);
    // The live body markup carries the coat, antlers and ears all painted from the instance gradient.
    const painted = [...svg.querySelectorAll("path")].map((path) => `${path.getAttribute("fill") ?? ""}|${path.getAttribute("stroke") ?? ""}`);
    expect(painted.filter((paint) => paint.includes("-grad)")).length).toBeGreaterThanOrEqual(5);
    const { eyes, mouth } = face(svg);
    expect(eyes).toHaveLength(2);
    for (const eye of eyes) expect(eye.getAttribute("d")?.length ?? 0).toBeGreaterThan(40);
    expect(mouth).toHaveLength(1);
    expect(mouth[0]!.getAttribute("d")).toMatch(/^M[\d.]+ [\d.]+ Q/);
  });

  it("changes the drawn eye shapes, placements and mouth across pickable expressions instead of only relabelling", async () => {
    const states = ["idle", "happy", "sleeping", "thinking", "curious", "proud"] as const;
    for (const state of states) expect(PICKABLE_STATES).toContain(state);
    const signatures = new Map<string, string>();
    for (const state of states) {
      const view = await mount(createElement(BotAvatar, { bot: { color: "orange", mascotBody: "deer" }, state, animated: false }));
      const svg = view.querySelector('[data-meng-mascot="deer"] svg') as SVGSVGElement;
      const { eyes, mouth } = face(svg);
      expect(eyes, state).toHaveLength(2);
      expect(mouth, state).toHaveLength(1);
      expect(eyes.every((eye) => (eye.getAttribute("d")?.length ?? 0) > 20), state).toBe(true);
      expect(mouth[0]!.getAttribute("d")?.length ?? 0, state).toBeGreaterThan(10);
      signatures.set(state, signature(svg));
      await act(async () => root!.unmount());
      host!.remove();
      root = null;
      host = null;
    }
    expect(signatures.size).toBe(states.length);
    expect(new Set(signatures.values()).size, "every state draws a visibly different face").toBe(states.length);
    expect(signatures.get("sleeping")).not.toBe(signatures.get("happy"));
    expect(signatures.get("thinking")).not.toBe(signatures.get("idle"));
  });

  it("recolors the same live deer with each chosen colour instead of leaving a fixed orange or a logo", async () => {
    const palettes = new Map<string, string>();
    for (const color of ["orange", "blue", "pink", "green", "chrome"] as const) {
      const view = await mount(createElement(MengAvatar, { color, bodyId: "deer", state: "curious", animated: false, size: 64 }));
      const svg = view.querySelector('[data-meng-mascot="deer"] svg') as SVGSVGElement;
      const stops = [...svg.querySelectorAll("stop")].map((stop) => stop.getAttribute("stop-color")!.toLowerCase()).join(",");
      expect(svg.getAttribute("width")).toBe("64px");
      palettes.set(color, stops);
      await act(async () => root!.unmount());
      host!.remove();
      root = null;
      host = null;
    }
    expect(new Set(palettes.values()).size).toBe(5);
    expect(palettes.get("blue")).toBe("#a5c5f4,#377fe6,#204a85");
    expect(palettes.get("orange")).toBe("#f4c8a2,#e78531,#864d1c");
  });

  it("gives every open deer eye a warm main catchlight and a small secondary glint that ride the eye's own transform", async () => {
    const view = await mount(createElement(MengAvatar, { color: "orange", bodyId: "deer", state: "idle", animated: false, size: 96 }));
    const svg = view.querySelector('[data-meng-mascot="deer"] svg') as SVGSVGElement;
    const { eyes } = face(svg);
    const glints = catchlights(svg);
    expect(eyes).toHaveLength(2);
    expect(glints).toHaveLength(4);
    const [mainLeft, mainRight, dotLeft, dotRight] = glints;
    // Two layers per eye: a bright main catchlight up and to the left, a quieter tiny one down and to the right.
    expect(mainLeft!.opacity).toBeGreaterThan(0.9);
    expect(mainRight!.opacity).toBeGreaterThan(0.9);
    expect(dotLeft!.opacity).toBeGreaterThan(0.5);
    expect(dotLeft!.opacity).toBeLessThan(mainLeft!.opacity);
    expect(dotRight!.opacity).toBeGreaterThan(0.5);
    expect(mainLeft!.radius).toBeGreaterThan(4);
    expect(mainLeft!.radius).toBeCloseTo(mainRight!.radius, 5);
    expect(dotLeft!.radius).toBeCloseTo(mainLeft!.radius * 0.42, 1);
    expect(dotRight!.radius).toBeCloseTo(dotLeft!.radius, 5);
    // Left glints sit up-left of the left eye centre; the tiny dot sits down-right inside the same eye.
    expect(mainLeft!.cx).toBeLessThan(dotLeft!.cx);
    expect(mainLeft!.cy).toBeLessThan(dotLeft!.cy);
    expect(mainRight!.cx).toBeLessThan(dotRight!.cx);
    expect(mainRight!.cy).toBeLessThan(dotRight!.cy);
    // Each glint inherits exactly the transform the engine computed for its eye, so gaze/turn/spin carry it along.
    expect(mainLeft!.transform).toBe(eyes[0]!.getAttribute("transform"));
    expect(dotLeft!.transform).toBe(eyes[0]!.getAttribute("transform"));
    expect(mainRight!.transform).toBe(eyes[1]!.getAttribute("transform"));
    expect(dotRight!.transform).toBe(eyes[1]!.getAttribute("transform"));
  });

  it("hides catchlights completely on sleeping and happy closed lids, and keeps only a faint glimmer on drowsy eyes", async () => {
    const read = async (state: "idle" | "happy" | "sleeping" | "drowsy") => {
      const view = await mount(createElement(MengAvatar, { color: "orange", bodyId: "deer", state, animated: false, size: 96 }));
      const svg = view.querySelector('[data-meng-mascot="deer"] svg') as SVGSVGElement;
      const glints = catchlights(svg);
      const result = { glints, eyes: face(svg).eyes.map((eye) => eye.getAttribute("d") ?? "") };
      await act(async () => root!.unmount());
      host!.remove();
      root = null;
      host = null;
      return result;
    };
    const idle = await read("idle");
    expect(idle.glints).toHaveLength(4);
    for (const closed of ["happy", "sleeping"] as const) {
      const view = await read(closed);
      expect(view.eyes, closed).toHaveLength(2);
      expect(view.eyes.every((d) => d.length > 40), closed).toBe(true);
      expect(view.glints, closed).toHaveLength(4);
      for (const glint of view.glints) expect(glint.opacity, `${closed} wears no catchlight`).toBe(0);
    }
    const drowsy = await read("drowsy");
    expect(drowsy.glints).toHaveLength(4);
    // Half-lidded eyes are still open: they keep a dim glimmer, clearly weaker than the wide-awake idle eyes.
    expect(drowsy.glints[0]!.opacity).toBeGreaterThan(0.4);
    expect(drowsy.glints[0]!.opacity).toBeLessThan(idle.glints[0]!.opacity * 0.65);
    expect(drowsy.glints[2]!.opacity).toBeGreaterThan(0.2);
    expect(drowsy.glints[2]!.opacity).toBeLessThan(idle.glints[2]!.opacity * 0.65);
  });

  it("fades the real catchlights to zero while the same deer blinks, then brings them back when the eyes reopen", async () => {
    const handle: { current: MengAvatarHandle | null } = { current: null };
    const view = await mount(createElement(MengAvatar, { ref: handle, color: "orange", bodyId: "deer", state: "idle", animated: true, size: 96 }));
    const svg = view.querySelector('[data-meng-mascot="deer"] svg') as SVGSVGElement;
    expect(catchlights(svg)[0]!.opacity).toBeGreaterThan(0.9);
    expect(handle.current).not.toBeNull();
    await act(async () => { handle.current!.blink(); });
    let darkest = Infinity;
    let reopened = false;
    for (let sample = 0; sample < 46; sample++) {
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
      const glints = catchlights(svg);
      const opacity = glints[0]!.opacity;
      darkest = Math.min(darkest, opacity);
      if (darkest === 0 && opacity > 0.9) { reopened = true; break; }
    }
    // At the narrowest point of a real blink the eyes are down to a sliver: every catchlight is fully off.
    expect(darkest).toBe(0);
    // When the lids open again the highlights come back with them.
    expect(reopened).toBe(true);
  });

  it("does not add deer catchlights to any other mascot", async () => {
    for (const bodyId of ["cursor", "squircle", "hexagon"] as const) {
      const view = await mount(createElement(MengAvatar, { color: "green", bodyId, state: "idle", animated: false, size: 64 }));
      const svg = view.querySelector("svg") as SVGSVGElement;
      expect(svg, bodyId).not.toBeNull();
      expect(catchlights(svg), bodyId).toHaveLength(0);
      expect(svg.querySelectorAll("circle"), bodyId).toHaveLength(0);
      await act(async () => root!.unmount());
      host!.remove();
      root = null;
      host = null;
    }
  });

});
