// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setLocale } from "@/lib/i18n";
import { EngineCheckLine } from "./EngineLiveCheck";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const DSH_MISSING_KEY = "DeepSeek Harness couldn't answer: DeepSeek Harness background Internal error: turn failed: llm-deepseek: no API key for provider route \"deepseek-official\"; store DEEPSEEK_API_KEY through the credentials service (the web models page writes it), or export DEEPSEEK_API_KEY in the environment.";
let host: HTMLDivElement, root: Root;
const show = async (name: string, error: string) => {
  await act(async () => { root.render(createElement(EngineCheckLine, { name, check: { state: "failed", error }, onRetry: () => {} })); });
};
const alertText = () => host.querySelector("[role=alert]")?.textContent ?? "";

beforeEach(() => {
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  setLocale("en");
});

describe("the connection check line after an AI is connected", () => {
  it("shows a Chinese reason without the raw English diagnostics on a Chinese screen", async () => {
    setLocale("zh");
    await show("DeepSeek Harness", DSH_MISSING_KEY);
    expect(alertText()).toContain("DeepSeek Harness 缺少可用的 API Key，请先配置密钥，或换用其他 AI。");
    expect(alertText()).toContain("DeepSeek Harness 已连接，但没有回复测试消息。");
    expect(alertText()).not.toMatch(/no api key|DEEPSEEK_API_KEY|Internal error|provider route|credentials service/i);
  });

  it("localizes a plain timeout reason too", async () => {
    setLocale("zh");
    await show("Claude", "Claude didn't answer within 90 seconds.");
    expect(alertText()).toContain("Claude 在 90 秒内没有回应。请过一分钟再检查一次。");
    expect(alertText()).not.toContain("didn't answer within");
  });

  it("keeps the server's English reason word for word on an English screen", async () => {
    await show("DeepSeek Harness", DSH_MISSING_KEY);
    expect(alertText()).toContain(DSH_MISSING_KEY);
    expect(alertText()).toContain("DeepSeek Harness is connected but didn't answer a test message.");
  });
});
