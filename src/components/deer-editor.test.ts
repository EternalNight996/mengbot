// @vitest-environment happy-dom
// Stateful clicks on the real advanced avatar card: the patch it emits is applied to the bot and the card re-renders.
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";

import { StoreProvider, type Bot } from "@/state/store";
import { BotProfileAvatarCard } from "./BotProfileAvatarCard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const initial = (overrides: Partial<Bot> = {}): Bot => ({
  id: "meng",
  threadId: "thread-meng",
  name: "MengBot",
  title: "",
  description: "",
  notifications: true,
  color: "chrome",
  unread: false,
  modelSelection: { instanceId: "local", model: "test-model" },
  messages: [],
  defaultBot: {},
  mascotBody: null,
  ...overrides,
});

let host: HTMLDivElement | null = null;
let root: ReturnType<typeof createRoot> | null = null;

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  host?.remove();
  root = null;
  host = null;
});

async function mountCard(bot: Bot, patches: Array<Record<string, unknown>>) {
  function Harness() {
    const [current, setCurrent] = useState(bot);
    return createElement(
      StoreProvider,
      null,
      createElement(BotProfileAvatarCard, {
        bot: current,
        activeState: "idle",
        mascotMotion: null,
        onPatch: (patch: Record<string, unknown>) => {
          patches.push(patch);
          setCurrent((previous) => ({ ...previous, ...patch }) as Bot);
        },
      }),
    );
  }
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(createElement(Harness)));
  return host;
}

const button = (view: HTMLElement, label: string) => {
  const found = [...view.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.getAttribute("aria-label") === label);
  if (!found) throw new Error("missing button " + label);
  return found;
};

async function press(view: HTMLElement, label: string) {
  await act(async () => button(view, label).click());
}

const pressed = (view: HTMLElement, label: string) => button(view, label).getAttribute("aria-pressed") === "true";
const swatches = (view: HTMLElement) => [...view.querySelectorAll<HTMLElement>("svg stop")].map((stop) => stop.getAttribute("stop-color")!.toLowerCase());
/** The large preview is the first mascot in document order. */
const mainBody = (view: HTMLElement) => view.querySelector("[data-meng-mascot]")!.getAttribute("data-meng-mascot");

describe("clicking through MengBot's owl controls", () => {
  it("switches from 守夜 to another body and back, materialising the shown orange for an old chrome helper", async () => {
    const patches: Array<Record<string, unknown>> = [];
    const view = await mountCard(initial(), patches);
    expect(mainBody(view)).toBe("owl");
    expect(pressed(view, "Use the 守夜 body")).toBe(true);

    await press(view, "Use the Hexagon body");
    expect(patches[0]).toEqual({ mascotBody: "hexagon", color: "orange" });
    expect(mainBody(view)).toBe("hexagon");
    expect(pressed(view, "Use the Hexagon body")).toBe(true);
    expect(pressed(view, "Use the 守夜 body")).toBe(false);
    expect(swatches(view)).toContain("#e78531");
    expect(swatches(view)).not.toContain("#66717e");
    // The ten expression tiles follow the body the person just clicked: hexagon here, not the owl they left.
    expect(view.querySelectorAll('[data-meng-mascot="hexagon"]')).toHaveLength(12); // preview + ten tiles + its own tile
    expect(view.querySelectorAll('[data-meng-mascot="owl"]')).toHaveLength(1); // only the 守夜 body tile

    await press(view, "Use the 守夜 body");
    expect(patches[1]).toEqual({ mascotBody: "owl" });
    expect(mainBody(view)).toBe("owl");
    expect(pressed(view, "Use the 守夜 body")).toBe(true);
    expect(pressed(view, "Use the Hexagon body")).toBe(false);
    expect(view.querySelector('[data-meng-mascot="owl"]')).not.toBeNull();
    expect(view.querySelectorAll('[data-meng-mascot="owl"]')).toHaveLength(12); // preview + ten tiles + its own tile
  });

  it("recolours the owl live for blue, turns chrome into an explicit chrome owl, and keeps chrome while visiting another body", async () => {
    const patches: Array<Record<string, unknown>> = [];
    const view = await mountCard(initial(), patches);
    expect(swatches(view)).toContain("#e78531");
    // Nothing has been chosen yet: the helper is drawn in the design's own 盘紫 plate, so no palette chip — the default
    // orange least of all — may claim to be the selected colour.
    expect(pressed(view, "Use orange mascot color")).toBe(false);

    await press(view, "Use blue mascot color");
    expect(patches[0]).toEqual({ color: "blue" });
    expect(mainBody(view)).toBe("owl");
    expect(pressed(view, "Use blue mascot color")).toBe(true);
    expect(pressed(view, "Use orange mascot color")).toBe(false);
    expect(swatches(view)).toContain("#377fe6");
    expect(swatches(view)).not.toContain("#e78531");

    await press(view, "Use chrome mascot color");
    expect(patches[1]).toEqual({ color: "chrome", mascotBody: "owl" });
    expect(mainBody(view)).toBe("owl");
    expect(pressed(view, "Use chrome mascot color")).toBe(true);
    expect(pressed(view, "Use the 守夜 body")).toBe(true);
    expect(swatches(view)).toContain("#aeb8c3");
    expect(swatches(view)).not.toContain("#e78531");
    expect(swatches(view)).not.toContain("#377fe6");

    await press(view, "Use the Hexagon body");
    expect(patches[2]).toEqual({ mascotBody: "hexagon" });
    expect(mainBody(view)).toBe("hexagon");
    expect(pressed(view, "Use the Hexagon body")).toBe(true);
    expect(pressed(view, "Use chrome mascot color")).toBe(true);
    expect(swatches(view)).toContain("#aeb8c3");

    await press(view, "Use the 守夜 body");
    expect(patches[3]).toEqual({ mascotBody: "owl" });
    expect(mainBody(view)).toBe("owl");
    expect(pressed(view, "Use chrome mascot color")).toBe(true);
  });
});
