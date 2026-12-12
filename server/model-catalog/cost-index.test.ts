import { describe, expect, it } from "vitest";
import { catalogCostIndex } from "./cost-index.ts";
import type { CatalogProviders } from "./trim.ts";

const model = (input?: number, output?: number) => ({
  id: "x", name: "x", tool_call: true as const, reasoning: false, attachment: false,
  modalities: { input: ["text"] }, ...(input !== undefined ? { cost: { ...(input !== undefined ? { input } : {}), ...(output !== undefined ? { output } : {}) } } : {}),
});

const provider = (id: string, models: Record<string, ReturnType<typeof model>>) => ({ id, name: id, env: [], models });

describe("catalog cost index", () => {
  const providers = {
    openrouter: provider("openrouter", { "gpt-5.5": model(1, 2), "zai/glm-5": model(0.1, 0.2) }),
    openai: provider("openai", { "gpt-5.5": model(5, 30) }),
    "alibaba-cn": provider("alibaba-cn", { "qwen-plus": model(0.4, 1.2) }),
  } as unknown as CatalogProviders;

  it("keeps the vendor's own row over an aggregator's", () => {
    expect(catalogCostIndex(providers, "2026-09-30T05:32:26.000Z").costOf("gpt-5.5")).toEqual({ input: 5, output: 30 });
  });

  it("answers case-insensitively and reports the catalog's day", () => {
    const index = catalogCostIndex(providers, "2026-09-30T05:32:26.000Z");
    expect(index.costOf("GPT-5.5")).toEqual({ input: 5, output: 30 });
    expect(index.asOf).toBe("2026-09-30");
  });

  it("falls back to an aggregator when only it knows the id, and knows nothing of a stranger", () => {
    const index = catalogCostIndex(providers, "2026-09-30");
    expect(index.costOf("zai/glm-5")).toEqual({ input: 0.1, output: 0.2 });
    expect(index.costOf("no-such-model")).toBeUndefined();
  });
});
