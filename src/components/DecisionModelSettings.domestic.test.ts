import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { ConfigStatus } from "@/state/store";

const fixture = vi.hoisted(() => ({ config: null as ConfigStatus | null, api: vi.fn(), dispatch: vi.fn() }));
vi.mock("@/state/store", async (original) => {
  const actual = await original<typeof import("@/state/store")>();
  return { ...actual, api: fixture.api, useStore: () => ({ state: { ...actual.initialState, config: fixture.config }, dispatch: fixture.dispatch }) };
});

const { DecisionModelSettings, deciderFailureText, helpersStatusLine } = await import("./DecisionModelSettings");

const render = () => renderToStaticMarkup(createElement(DecisionModelSettings));
const openrouter = (patch: Partial<NonNullable<ConfigStatus["decider"]>>) => ({
  decider: { provider: "openrouter", configured: true, enabled: true, jobs: { roomRouting: true }, ...patch },
} as ConfigStatus);

beforeEach(() => {
  setLocale("en");
  fixture.api.mockReset();
  fixture.dispatch.mockReset();
});

describe("a China-hosted decision gateway", () => {
  it("names the vendor in the select, the card, the status line and the key link instead of LingDT-Decision", () => {
    fixture.config = openrouter({ model: "deepseek-flash" });
    expect(helpersStatusLine(fixture.config)).toContain("Decisions: Custom gateway (DeepSeek)");
    const html = render();
    expect(html).toContain('value="domestic"');
    expect(html).toContain("Custom gateway · DeepSeek");
    expect(html).toContain("Current gateway: DeepSeek (deepseek-flash)");
    expect(html).toContain('aria-label="DeepSeek"');
    expect(html).not.toContain(">LingDT-Decision<");
    expect(html).toContain('href="https://platform.deepseek.com/api_keys"');
  });

  it("names Tencent Hunyuan and Xiaomi MiMo by vendor, not by their model ids", () => {
    fixture.config = openrouter({ model: "hy4-flash" });
    expect(helpersStatusLine(fixture.config)).toContain("Decisions: Custom gateway (Tencent Hunyuan)");
    fixture.config = openrouter({ model: "mimo-v2.6-flash" });
    expect(helpersStatusLine(fixture.config)).toContain("Decisions: Custom gateway (Xiaomi MiMo)");
  });

  it("keeps LingDT-Decision for LingDT's own model", () => {
    fixture.config = openrouter({ model: "lingdt-decision-1.0" });
    expect(helpersStatusLine(fixture.config)).toContain("Decisions: LingDT-Decision");
    const html = render();
    expect(html).not.toContain('value="domestic"');
    expect(html).toContain(">LingDT-Decision<");
    expect(html).toContain('href="https://maas.antdigital.com"');
  });

  it("still names a gateway it has no preset for, without inventing a vendor link", () => {
    fixture.config = openrouter({ model: "acme/gateway-model" });
    expect(helpersStatusLine(fixture.config)).toContain("Decisions: Custom gateway (acme/gateway-model)");
    const html = render();
    expect(html).toContain("Custom gateway · acme/gateway-model");
    expect(html).not.toContain('href="https://maas.antdigital.com"');
  });

  it("names the gateway, never OpenRouter, in its failure sentences", () => {
    expect(deciderFailureText({ reason: "rejected" }, false, "domestic")).toBe("The gateway rejected this key. Check it in the provider's console.");
    expect(deciderFailureText({ reason: "http_error", status: 503 }, false, "domestic")).toBe("The gateway sent back an error (503). Try again in a moment.");
    expect(deciderFailureText({ reason: "timeout" }, false, "domestic")).toBe("The gateway did not answer in time. Try again.");
  });
});
