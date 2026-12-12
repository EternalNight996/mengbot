import { rmSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { DATA_DIR } from "./config.ts";
import type { ModelSelection } from "./contracts.ts";
import { Store } from "./store.ts";

const claude = (): ModelSelection => ({ instanceId: "claude", model: "sonnet" });
const kimi = (): ModelSelection => ({ instanceId: "kimi", model: "kimi-k2" });

describe("Store.moveSelections", () => {
  beforeEach(() => { rmSync(DATA_DIR, { recursive: true, force: true }); });

  it("moves a bot's own model and its conversations that pinned one", () => {
    const store = new Store(claude);
    const bot = store.createBot({ name: "Mover" });
    store.patchTask(bot.id, bot.threadId, { modelSelection: { instanceId: "claude", model: "sonnet" } });
    expect(store.moveSelections((selection) => selection.instanceId === "claude", kimi())).toBe(1);
    const moved = store.bot(bot.id)!;
    expect(moved.modelSelection).toEqual(kimi());
    expect(moved.tasks?.[0]?.modelSelection).toEqual(kimi());
  });

  it("moves only what the predicate names, and leaves other providers alone", () => {
    const store = new Store(claude);
    const moved = store.createBot({ name: "Moved", modelSelection: claude() });
    const kept = store.createBot({ name: "Kept", modelSelection: kimi() });
    store.patchTask(moved.id, moved.threadId, { modelSelection: claude() });
    store.patchTask(kept.id, kept.threadId, { modelSelection: { instanceId: "claude", model: "haiku" } });
    // Only the disabled model of the one provider moves; the kept bot's own model is another provider's.
    expect(store.moveSelections((selection) => selection.instanceId === "claude" && selection.model === "sonnet", kimi())).toBe(1);
    expect(store.bot(moved.id)!.modelSelection).toEqual(kimi());
    expect(store.bot(kept.id)!.modelSelection).toEqual(kimi());
    expect(store.bot(kept.id)!.tasks?.[0]?.modelSelection).toEqual({ instanceId: "claude", model: "haiku" });
  });

  it("forgets a fallback that named the provider", () => {
    const store = new Store(claude);
    const bot = store.createBot({ name: "Fallback" });
    store.patchBot(bot.id, { fallback: [claude()] } as never);
    expect(store.moveSelections((selection) => selection.instanceId === "claude", kimi())).toBe(1);
    expect(store.bot(bot.id)!.fallback).toBeUndefined();
  });
});
