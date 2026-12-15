// @vitest-environment happy-dom
// The deer mascot is animated by the real canvas-less SVG engine (requestAnimationFrame + DOM attributes), so these run
// it in a DOM and read the eyes and mouth it actually draws.
import { act, createElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";

import { BotAvatar, MengAvatar } from "./Avatar";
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

const signature = (svg: SVGSVGElement) => {
  const { eyes, mouth } = face(svg);
  return [
    ...eyes.map((path) => `eye:${path.getAttribute("d")}@${path.getAttribute("transform")}`),
    ...mouth.map((path) => `mouth:${path.getAttribute("d")}@${path.getAttribute("transform")}`),
  ].join("|");
};

describe("the default MengBot deer paints real expressions with the shared engine", () => {
  it("draws the orange deer in the legacy chrome-default shape with dark eyes and a mouth, no logo image", async () => {
    const view = await mount(createElement(BotAvatar, { bot: { defaultBot: {}, color: "chrome", name: "MengBot" }, state: "curious", animated: false }));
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
      const view = await mount(createElement(BotAvatar, { bot: { defaultBot: {}, color: "orange", mascotBody: "deer" }, state, animated: false }));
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
});
