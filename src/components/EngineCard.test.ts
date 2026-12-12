// @vitest-environment happy-dom
// Regression: the disabled switch once read the engine list inside `||`, so flipping it changed how many Hooks the
// card called and React threw "Rendered fewer hooks than expected" — the whole engine list fell over.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { InstanceInfo } from "@/state/store";

const api = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => ({})));
vi.mock("@/state/store", () => ({ api: (path: string, init?: unknown) => api(path, init) }));
vi.mock("./ProviderIcons", () => ({ InstanceProviderMark: () => null }));

const { EngineCard } = await import("./EngineLibrary");
const { resetDisabledEnginesForTests, setEngineDisabled } = await import("@/lib/engine-disable");

const claude = (enabled: boolean): InstanceInfo => ({
  instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", access: "subscription", enabled,
  snapshot: { state: "available", version: "2.1.300", authenticated: true },
  models: { default: "claude-sonnet-5", options: [{ id: "claude-sonnet-5", label: "Claude Sonnet 5" }] },
});

let host: HTMLDivElement;
let root: Root;
const render = (instance: InstanceInfo) => act(() => {
  root.render(createElement(EngineCard, { instance, children: createElement("span", null, "body") }));
});
const card = () => host.querySelector<HTMLElement>("[data-engine-card=claude]")!;
const switchCtl = () => card().querySelector<HTMLElement>("[role=switch]")!;

beforeEach(() => {
  resetDisabledEnginesForTests();
  localStorage.clear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  resetDisabledEnginesForTests();
});

describe("the engine card's switch", () => {
  it("survives the server reporting the engine disabled after the switch was used", () => {
    render(claude(true));
    expect(switchCtl().getAttribute("aria-checked")).toBe("true");

    act(() => switchCtl().click());

    // The local list already hides it; the refresh then brings enabled:false back from the server.
    expect(switchCtl().getAttribute("aria-checked")).toBe("false");
    render(claude(false));
    expect(switchCtl().getAttribute("aria-checked")).toBe("false");

    // And back on again, which is where the Hook count used to change the other way.
    render(claude(true));
    expect(switchCtl().getAttribute("aria-checked")).toBe("false");
    act(() => setEngineDisabled("claude", false));
    expect(switchCtl().getAttribute("aria-checked")).toBe("true");
  });

  it("sends the server the opposite of what the card now shows", () => {
    render(claude(true));
    act(() => switchCtl().click());
    expect(api).toHaveBeenCalledWith("/api/instances/claude", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ enabled: false }) }));
  });
});
