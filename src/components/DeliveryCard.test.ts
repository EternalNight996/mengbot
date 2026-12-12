import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { DeliveryCard } from "./DeliveryCard";

const render = (report: { done: string[]; left: string[]; verify: string[]; next: string[] }, onDismiss = vi.fn()) =>
  renderToStaticMarkup(createElement(DeliveryCard, { delivery: { at: 1, report }, onDismiss }));

describe("DeliveryCard", () => {
  it("lists what is done, left, how to verify and what is next, with a dismiss", () => {
    const markup = render({ done: ["a file"], left: ["a test"], verify: ["pnpm test"], next: ["ship it"] });
    // Something is left, so the card says it finished what it could rather than "done".
    expect(markup).toContain("Finished what it could, with what is left");
    for (const text of ["a file", "a test", "pnpm test", "ship it", "Dismiss"]) expect(markup).toContain(text);
  });

  it("says done when nothing is left, and never draws an empty section", () => {
    const markup = render({ done: ["a file"], left: [], verify: [], next: [] });
    expect(markup).toContain("Done and where");
    expect(markup).toContain('data-delivery-section="done"');
    expect(markup).not.toContain('data-delivery-section="left"');
    expect(markup).not.toContain('data-delivery-section="verify"');
    expect(markup).not.toContain('data-delivery-section="next"');
  });

  it("draws nothing at all for an empty report", () => {
    expect(render({ done: [], left: [], verify: [], next: [] })).toBe("");
  });
});
