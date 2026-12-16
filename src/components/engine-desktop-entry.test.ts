// The desktop-app engine entry as the client sees it: one card, its own readiness rule, and one sentence shared by the
// chat status line, a thread row and a notification.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// The card's "check again" button reads the store; nothing here talks to a server.
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  useStore: () => ({ state: { instances: [] }, refreshInstances: async () => {}, refreshModels: async () => {} }),
}));

import { engineReady, providerName } from "./EngineLibrary";
import { ClientExecutionChip, ClientExecutionLine } from "./ClientExecutionMark";
import { DshDesktopEngine, sameExecutableEngine } from "./EngineDesktopApp";
import { executedInClientText } from "@/lib/client-execution";
import type { InstanceInfo } from "@/state/store";

const desktop = (overrides: Partial<InstanceInfo> = {}): InstanceInfo => ({
  instanceId: "dshDesktop",
  driverKind: "dshDesktop",
  displayName: "DeepSeek Harness Desktop",
  access: "custom",
  models: { default: "deepseek-official/deepseek-v4-flash", options: [] },
  snapshot: { state: "available", version: "0.3.0-rc.3" },
  ...overrides,
});

describe("the desktop app's card", () => {
  it("is ready only when its executable is there and answered --version", () => {
    expect(engineReady(desktop())).toBe(true);
    // A path with no version is a card that cannot run a turn.
    expect(engineReady(desktop({ snapshot: { state: "available", version: null } }))).toBe(false);
    expect(engineReady(desktop({ snapshot: { state: "available", version: "  " } }))).toBe(false);
    // A version with no executable to run it is the same nothing.
    expect(engineReady(desktop({ snapshot: { state: "unavailable", version: "0.3.0-rc.3", reason: "missing" } }))).toBe(false);
  });

  it("is listed as a DeepSeek engine beside the CLI card", () => {
    expect(providerName(desktop())).toBe("DeepSeek");
  });

  it("names the other card when both point at one executable", () => {
    const cli = "C:\\Apps\\DeepSeek Harness\\resources\\runtime\\cli\\bin\\dsh.cmd";
    const cliCard = {
      instanceId: "deepseek", driverKind: "deepseekAgent", displayName: "DeepSeek Harness",
      models: { default: "", options: [] }, snapshot: { state: "available" }, cliCandidates: [cli],
    } as InstanceInfo;
    expect(sameExecutableEngine(desktop({ cli: cli.toUpperCase() }), [desktop(), cliCard])?.instanceId).toBe("deepseek");
    expect(sameExecutableEngine(desktop({ cli: "D:\\other\\dsh.cmd" }), [cliCard])).toBeNull();
    expect(sameExecutableEngine(desktop({ cli: undefined }), [cliCard])).toBeNull();
  });

  it("offers the download page when it is not installed, and the sessions when it is", () => {
    const missing = renderToStaticMarkup(createElement(DshDesktopEngine, {
      instance: desktop({ snapshot: { state: "unavailable", reason: "no CLI" }, cliDefault: undefined, install: { docsUrl: "https://github.com/deepseek-ai/deepseek-harness" } }),
      instances: [],
    }));
    expect(missing).toContain("Download DeepSeek Harness");
    expect(missing).toContain("installed on this computer, or");
    // Nothing to list while there is no executable to ask.
    expect(missing).not.toContain("Sessions in the desktop app");

    const ready = renderToStaticMarkup(createElement(DshDesktopEngine, {
      instance: desktop({ cliDefault: "C:\\Apps\\dsh.cmd" }),
      instances: [],
    }));
    expect(ready).toContain("Sessions in the desktop app");
    expect(ready).toContain("Read only");
    expect(ready).toContain("C:\\Apps\\dsh.cmd");
  });
});

describe("the sentence every surface shows", () => {
  it("names the client that runs the turn, and nothing for an engine MengBot runs itself", () => {
    expect(executedInClientText(desktop())).toBe("Executed by DeepSeek Harness Desktop");
    expect(executedInClientText(undefined)).toBeNull();
    expect(executedInClientText({ ...desktop(), driverKind: "deepseekAgent" })).toBeNull();
  });

  it("is on the chat status line", () => {
    const markup = renderToStaticMarkup(createElement(ClientExecutionLine, { instance: desktop() }));
    expect(markup).toContain("Executed by DeepSeek Harness Desktop");
    expect(markup).toContain("data-client-execution");
    expect(renderToStaticMarkup(createElement(ClientExecutionLine, { instance: null }))).toBe("");
  });

  it("is a light mark on the thread row, with the whole sentence on hover", () => {
    const markup = renderToStaticMarkup(createElement(ClientExecutionChip, { instance: desktop() }));
    expect(markup).toContain("Desktop app");
    expect(markup).toContain("Executed by DeepSeek Harness Desktop");
    expect(renderToStaticMarkup(createElement(ClientExecutionChip, { instance: undefined }))).toBe("");
  });
});
