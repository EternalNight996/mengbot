import { describe, expect, it } from "vitest";

import { displayedCapabilityModel } from "./ai-capability-display";
import type { ModelAvailability, ResolvedAiSelection } from "./ai-capabilities";

const model = (id: string, connected: boolean, overrides: Partial<ModelAvailability> = {}): ModelAvailability => ({
  id,
  capability: "image",
  label: id,
  source: id.startsWith("mb:") ? "mengbot" : "own",
  kind: "image",
  provider: id.startsWith("mb:") ? "MengBot" : "own",
  priority: 0,
  connected,
  ...overrides,
});

const pinnedButOffline: ModelAvailability = model("own:gpt-image-2", false);
const aggregate: ModelAvailability = model("mb:image-fast", true);

describe("what a capability row prints", () => {
  it("never names a pinned model that cannot answer, and says the pin is the reason", () => {
    const selection: ResolvedAiSelection = { status: "unavailable", reason: "fixed-unavailable", fixedId: "own:gpt-image-2", model: pinnedButOffline };
    const shown = displayedCapabilityModel({ selection, models: [aggregate, pinnedButOffline], takeover: false });
    expect(shown.model).toBeUndefined();
    expect(shown.assigned).toBe(false);
    expect(shown.pinnedUnavailable).toBe(true);
  });

  it("names nothing when no model is connected at all", () => {
    const selection: ResolvedAiSelection = { status: "none", reason: "none" };
    expect(displayedCapabilityModel({ selection, models: [pinnedButOffline], takeover: false }))
      .toEqual({ assigned: false, pinnedUnavailable: false, usableCount: 0, state: "none" });
  });

  it("names the real model when one answers", () => {
    const selection: ResolvedAiSelection = { status: "auto", reason: "auto-mengbot", model: aggregate };
    const shown = displayedCapabilityModel({ selection, models: [aggregate], takeover: false });
    expect(shown.model?.id).toBe("mb:image-fast");
    expect(shown.assigned).toBe(false);
    expect(shown.state).toBe("available");
  });

  it("shows the assigned aggregate model under takeover, as an automatic pick", () => {
    // The person's old pin is still in caps, but the takeover assigned this capability a MengBot model.
    const selection: ResolvedAiSelection = { status: "fixed", reason: "fixed", model: pinnedButOffline, fixedId: "own:gpt-image-2" };
    const shown = displayedCapabilityModel({ selection, models: [aggregate, pinnedButOffline], takeover: true, assignedId: "mb:image-fast" });
    expect(shown.model?.id).toBe("mb:image-fast");
    expect(shown.assigned).toBe(true);
  });

  it("ignores an assignment the catalogue does not carry, or one that is not connected", () => {
    const offline: ModelAvailability = model("mb:image-gone", false);
    const selection: ResolvedAiSelection = { status: "auto", reason: "auto-own", model: pinnedButOffline };
    expect(displayedCapabilityModel({ selection, models: [offline], takeover: true, assignedId: "mb:image-gone" }).model?.id)
      .toBe("own:gpt-image-2");
    expect(displayedCapabilityModel({ selection, models: [aggregate], takeover: true, assignedId: "mb:not-listed" }).model?.id)
      .toBe("own:gpt-image-2");
  });

  it("keeps the person's own pin when takeover is off", () => {
    const selection: ResolvedAiSelection = { status: "fixed", reason: "fixed", model: pinnedButOffline };
    expect(displayedCapabilityModel({ selection, models: [aggregate, pinnedButOffline], takeover: false, assignedId: "mb:image-fast" }).model?.id)
      .toBe("own:gpt-image-2");
  });
});

// The screenshot that started this: Pictures said “no model available” while its picker listed three
// usable MengBot picture models. “The pin is off” and “nothing here works” are different sentences.
describe("a capability that has usable models beside a pin that cannot answer", () => {
  const pictureOne = model("mb:doubao-seedream-5-5-261028", true);
  const pictureTwo = model("mb:moss-image-prompt-enhancer", true);
  const pinOfline: ResolvedAiSelection = { status: "unavailable", reason: "fixed-unavailable", fixedId: "own:gpt-image-2", model: pinnedButOffline };

  it("reports the pin, not an empty capability, and counts the models the picker offers", () => {
    const shown = displayedCapabilityModel({ selection: pinOfline, models: [pictureOne, pictureTwo, pinnedButOffline], takeover: false });
    expect(shown.state).toBe("pinned-unavailable");
    expect(shown.usableCount).toBe(2);
    expect(shown.pinnedUnavailable).toBe(true);
    expect(shown.model).toBeUndefined();
  });

  it("still reports an empty capability when nothing at all can answer", () => {
    const shown = displayedCapabilityModel({ selection: pinOfline, models: [pinnedButOffline], takeover: false });
    expect(shown.state).toBe("none");
    expect(shown.usableCount).toBe(0);
  });

  it("counts the same rows a picker would: a model whose upstream is closed is not a choice", () => {
    const closed = model("mb:seedance-upstream-off", false, { note: "upstream-off" });
    const shown = displayedCapabilityModel({ selection: pinOfline, models: [pictureOne, closed, pinnedButOffline], takeover: false });
    expect(shown.usableCount).toBe(1);
    expect(shown.state).toBe("pinned-unavailable");
  });

  it("treats a takeover assignment that answers as the answer, whatever the pin says", () => {
    const shown = displayedCapabilityModel({ selection: pinOfline, models: [pictureOne, pinnedButOffline], takeover: true, assignedId: "mb:doubao-seedream-5-5-261028" });
    expect(shown.state).toBe("available");
    expect(shown.usableCount).toBe(1);
  });
});
