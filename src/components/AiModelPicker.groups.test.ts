// @vitest-environment happy-dom
// The model dropdown on Settings → AI: one heading per source, no row repeating its source. There is no “run in the
// app” row any more — hosting was removed, and an employee is what runs in the app now. Rendered directly here so the
// Chinese wording is what is asserted.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

let host: HTMLDivElement;
let root: Root;

function open() {
  flushSync(() => root.render(createElement(ModelSelect, {
    capability: "chat", value: "", options, onChange: () => {},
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

  it("lists every call model flat, including unsupported gateway offers, with no 暂不可用 foldout or type group", () => {
    const callOptions: ModelAvailability[] = [
      model({ id: "mb:doubao-seed-duplex-1.2.6.1", capability: "call", label: "Seeduplex", operation: "call" }),
      model({ id: "mb:qwen4-35b-a3b", capability: "call", label: "Qwen4", operation: "call", callSupported: false, note: "not-wired", priceLabel: "¥0.40/M · ¥2.40/M" }),
      model({ id: "mb:qwen-audio-3.1-live", capability: "call", label: "Qwen-Audio-3.1-Live", operation: "call", connected: false, note: "upstream-off", upstreamOff: true, upstreamReason: "当前客户端尚不支持该实时线路协议（qwen-live）" }),
      model({ id: "mb:seed-asr-realtime-2.0", capability: "call", label: "seed-asr-realtime-2.0", operation: "call", connected: false, note: "upstream-off", upstreamOff: true, upstreamReason: "客户端尚未接入该实时模型（网关可执行目录中没有该线路）" }),
    ];
    const onChange = vi.fn();
    flushSync(() => root.render(createElement(ModelSelect, { capability: "call", value: "", options: callOptions, onChange })));
    flushSync(() => host.querySelector<HTMLButtonElement>("[data-ai-aggregate-model=call]")!.click());
    // One source section, flat rows: real relay then merged desktop models then gateway-unsupported offers.
    expect(sections().map((group) => group.dataset.aiOptionSection)).toEqual(["mengbot"]);
    expect(host.querySelector("[data-ai-unavailable-group]")).toBeNull();
    expect(host.querySelector("[data-ai-model-closed]")).toBeNull();
    expect([...host.querySelectorAll<HTMLElement>('[role="listbox"] [data-ai-option]')].map((row) => row.dataset.aiOption)).toEqual([
      "mb:doubao-seed-duplex-1.2.6.1", "mb:qwen4-35b-a3b", "mb:qwen-audio-3.1-live", "mb:seed-asr-realtime-2.0",
    ]);
    // They stay selectable rows so the page can report the concrete reason on pick; they are not disabled placeholders.
    const qwenAudio = host.querySelector<HTMLElement>('[data-ai-option="mb:qwen-audio-3.1-live"]')!;
    expect(qwenAudio.getAttribute("aria-disabled")).toBeNull();
    expect(qwenAudio.textContent).toContain("当前客户端尚不支持该实时线路协议（qwen-live）");
    const seedAsr = host.querySelector<HTMLElement>('[data-ai-option="mb:seed-asr-realtime-2.0"]')!;
    expect(seedAsr.textContent).toContain("客户端尚未接入该实时模型");
    const merged = host.querySelector<HTMLElement>('[data-ai-option="mb:qwen4-35b-a3b"]')!;
    expect(merged.textContent).toContain("这个固定模型还没接入调用。");
    flushSync(() => qwenAudio.click());
    expect(onChange).toHaveBeenCalledWith("mb:qwen-audio-3.1-live");
  });

  it("offers no “run in the app” row at all: the app’s own models are ordinary self-configured models", () => {
    open();
    // Hosting was removed with the switch that carried it: nothing on this picker hands a turn to the desktop app.
    expect(host.querySelector("[data-ai-option-client]")).toBeNull();
    expect(sections().some((group) => group.dataset.aiOptionSection === "client")).toBe(false);
    // The app’s own model is still listed where it always was — as the self-configured model it is.
    const appModel = host.querySelector<HTMLElement>('[data-ai-option="own:dshDesktop/deepseek-official/deepseek-v4-flash"]');
    expect(appModel).toBeTruthy();
    expect(appModel!.closest("[data-ai-option-section]")?.getAttribute("data-ai-option-section")).toBe("own");
  });
});
