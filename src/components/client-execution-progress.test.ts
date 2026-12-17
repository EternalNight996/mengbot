// @vitest-environment happy-dom
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { setLocale } from "@/lib/i18n";
import { ClientExecutionLine } from "./ClientExecutionMark";

const desktop = { driverKind: "dshDesktop", instanceId: "dshDesktop" } as never;
const own = { driverKind: "deepseekAgent", instanceId: "deepseek" } as never;

afterEach(() => setLocale("en"));

describe("the client execution line carries the task progress bar only while the task runs", () => {
  it("is the plain sentence at rest, and the bar while the client works", () => {
    setLocale("zh");
    const idle = renderToStaticMarkup(createElement(ClientExecutionLine, { instance: desktop }));
    expect(idle).toContain("由 DeepSeek Harness Desktop 执行");
    expect(idle).not.toContain("data-client-task-progress");
    const busy = renderToStaticMarkup(createElement(ClientExecutionLine, { instance: desktop, busy: true }));
    expect(busy).toContain("data-client-task-progress");
    expect(busy).toContain("DeepSeek Harness Desktop 正在执行这个任务");
    expect(busy).toContain("role=\"progressbar\"");
  });

  it("draws nothing for an engine MengBot runs itself, even while busy", () => {
    expect(renderToStaticMarkup(createElement(ClientExecutionLine, { instance: own, busy: true }))).toBe("");
  });
});
