// @vitest-environment happy-dom
// The model dropdown on Settings → AI: one heading per source, no row repeating its source, and the “run in the
// app” row only while the desktop app is hosting. Rendered directly here so the Chinese wording is what is asserted.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { ModelAvailability } from "@/lib/ai-capabilities";
import { ModelSelect } from "./AiSettingsPage";

const model = (patch: Partial<ModelAvailability> & { id: string }): ModelAvailability => ({
  capability: "chat", label: patch.id, kind: "model", provider: "MengBot", priority: 1, connected: true, source: "mengbot",
  ...patch,
} as ModelAvailability);

const options: ModelAvailability[] = [
  model({ id: "mb:mengbot-deepseek-flash", label: "DeepSeek Flash", vendor: "deepseek", priceLabel: "¥0.20/次" }),
  model({ id: "own:deepseek/deepseek-v4", label: "DeepSeek V4", source: "subscription", provider: "DeepSeek", vendor: "deepseek" }),
  model({ id: "own:ownkey/gpt-4o", label: "GPT-4o", source: "own", provider: "My gateway", vendor: "openai", priceLabel: "¥0.10/次" }),
  model({ id: "own:dshDesktop/deepseek-official/deepseek-v4-flash", label: "DeepSeek V4 Flash", source: "own", provider: "DeepSeek Harness Desktop" }),
];

const client = { modelId: "own:dshDesktop/deepseek-official/deepseek-v4-flash", label: "DeepSeek Harness Desktop · 由客户端决定模型" };

let host: HTMLDivElement;
let root: Root;

function open(state: { client?: { modelId: string; label: string } | null } = {}) {
  flushSync(() => root.render(createElement(ModelSelect, {
    capability: "chat", value: "", options, onChange: () => {}, client: state.client ?? null,
  })));
  flushSync(() => host.querySelector<HTMLButtonElement>("[data-ai-aggregate-model=chat]")!.click());
}

const sections = () => [...host.querySelectorAll<HTMLElement>("[data-ai-option-section]")];

beforeEach(() => {
  setLocale("zh");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
});

describe("the model dropdown", () => {
  it("groups by source, with the source named in the heading and nowhere on the row", () => {
    open();
    const groups = sections();
    expect(groups.map((group) => group.dataset.aiOptionSection)).toEqual(["mengbot", "subscription", "own"]);
    expect(groups[0]!.textContent).toContain("MengBot 聚合");
    expect(groups[1]!.textContent).toContain("DeepSeek Harness 订阅");
    expect(groups[2]!.textContent).toContain("自配模型");
    // 按量计费 is said once, beside the self-configured heading, not printed on every row under it.
    expect(groups[2]!.textContent).toContain("按量计费");
    const ownRow = host.querySelector<HTMLElement>('[data-ai-option="own:ownkey/gpt-4o"]')!;
    expect(ownRow.textContent).toContain("GPT-4o");
    expect(ownRow.textContent).toContain("¥0.10/次");
    expect(ownRow.textContent).not.toContain("自配模型");
    const subscriptionRow = host.querySelector<HTMLElement>('[data-ai-option="own:deepseek/deepseek-v4"]')!;
    expect(subscriptionRow.textContent).not.toContain("DeepSeek Harness 订阅");
  });

  it("offers “客户端执行” only while hosting, and stops offering the app’s own model beside it", () => {
    open();
    expect(host.querySelector("[data-ai-option-client]")).toBeNull();
    expect(sections().some((group) => group.dataset.aiOptionSection === "client")).toBe(false);
    expect(host.querySelector('[data-ai-option="own:dshDesktop/deepseek-official/deepseek-v4-flash"]')).toBeTruthy();
    flushSync(() => root.unmount());
    host.remove();
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    open({ client });
    const groups = sections();
    expect(groups[0]!.dataset.aiOptionSection).toBe("client");
    expect(groups[0]!.textContent).toContain("客户端执行");
    const row = host.querySelector<HTMLElement>("[data-ai-option-client]")!;
    expect(row.dataset.aiOptionClient).toBe(client.modelId);
    expect(row.textContent).toContain("由客户端决定模型");
    expect(row.textContent).toContain("这个 bot 的回合在桌面端里执行");
    expect(row.textContent).not.toContain("按量计费");
    expect(host.querySelector('[data-ai-option="own:dshDesktop/deepseek-official/deepseek-v4-flash"]')).toBeNull();
    expect(host.querySelector('[data-ai-option="own:deepseek/deepseek-v4"]')).toBeTruthy();
  });
});
