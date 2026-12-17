// @vitest-environment happy-dom
// 一个桌面客户端 = 一个员工, on screen: the type cards (and the install gate), the employee's own face, its two status
// rows, and the AI card that no longer carries a hosting switch even when the old setting is still on disk.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import type { InstanceInfo } from "@/state/store";

const fx = vi.hoisted(() => ({
  state: { config: {} as Record<string, unknown>, instances: [] as unknown[], bots: [] as unknown[] },
  dispatch: vi.fn(),
  api: vi.fn(),
}));

vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: (...args: unknown[]) => fx.api(...args),
  useStore: () => ({ state: fx.state, dispatch: fx.dispatch, refreshInstances: async () => {}, refreshModels: async () => {} }),
}));

import { NewEmployeeDialog, NewEmployeeFlow, suggestedEmployeeFolder } from "./NewEmployeeDialog";
import { ClientEmployeeFacts } from "./ClientEmployeeCard";
import { ClientEmployeeAvatar } from "./ClientEmployeeAvatar";
import { BotAvatar } from "./Avatar";
import { MergedDeepSeekCard } from "./EngineDesktopMerge";
import { deepseekHarnessPair } from "@/lib/engine-merge";
import type { ClientInstall } from "@/lib/client-employee-link";

const installed = (overrides: Partial<InstanceInfo> = {}): InstanceInfo => ({
  instanceId: "dshDesktop",
  driverKind: "dshDesktop",
  displayName: "DeepSeek Harness Desktop",
  access: "custom",
  cli: "C:\\Users\\eternal\\AppData\\Local\\Programs\\DeepSeek Harness\\DeepSeek Harness.exe",
  install: { docsUrl: "https://github.com/deepseek-ai/deepseek-harness" },
  models: { default: "deepseek-official/deepseek-v4-flash", options: [] },
  snapshot: { state: "available", version: "0.3.0-rc.3" },
  ...overrides,
} as unknown as InstanceInfo);

const subscription = (): InstanceInfo => ({
  instanceId: "deepseek",
  driverKind: "deepseekAgent",
  displayName: "DeepSeek Harness",
  access: "subscription",
  models: { default: "deepseek-v4", options: [{ id: "deepseek-v4", label: "DeepSeek V4" }] },
  snapshot: { state: "available", authenticated: true, version: "0.3.0-rc.3" },
} as unknown as InstanceInfo);

const MISSING: ClientInstall = { instance: null, installed: false, version: null, path: null, downloadUrl: "https://github.com/deepseek-ai/deepseek-harness" };

const employee = (overrides: Record<string, unknown> = {}) => ({
  id: "b1", name: "小梦", color: "orange", threadId: "t1", title: "", description: "", notifications: true,
  unread: false, modelSelection: { instanceId: "dshDesktop", model: "m" },
  clientKind: "dshDesktop", clientWorkspace: "C:\\Users\\eternal\\Documents\\DeepSeek Harness\\小梦",
  ...overrides,
});

beforeEach(() => {
  setLocale("en");
  fx.state = { config: {}, instances: [], bots: [] };
  fx.dispatch.mockReset();
  fx.api.mockReset();
});

describe("创建员工：选类型，没装客户端就不给建", () => {
  it("starts with the client choice: Harness and MengBot are offered, Codex is closed, and nothing can be created before a client is picked", () => {
    fx.state = { config: {}, instances: [installed()], bots: [] };
    const html = renderToStaticMarkup(createElement(NewEmployeeDialog, { onClose: () => {} }));
    expect(html).toContain('data-employee-step-now="client"');
    expect(html).toMatch(/data-employee-step="client"[^>]*data-state="active"/u);
    expect(html).toMatch(/data-employee-client="harness"(?![^>]*data-employee-client-disabled)/u);
    expect(html).toContain('data-employee-client="mengbot"');
    expect(html).toMatch(/data-employee-client="codexDesktop"[^>]*disabled=""/u);
    // The MengBot client card wears MengBot's own app icon, not a letter placeholder.
    expect(html).toContain('data-mengbot-official-icon');
    expect(html).toContain('src="/app-icon.svg"');
    // Installed Harness shows its version and the two ways it can run; no run-mode cards or create button yet.
    expect(html).toContain("Installed, v0.3.0-rc.3");
    expect(html).toContain("2 ways to run");
    expect(html).not.toContain("data-employee-type=");
    expect(html).not.toContain("data-employee-create");
    // Next needs a chosen client first.
    expect(html).toMatch(/data-employee-next[^>]*disabled=""/u);
  });

  it("opens straight on the details step when a client card already named the kind: CLI mode preselected, create offered once installed", () => {
    fx.state = { config: {}, instances: [installed()], bots: [] };
    const html = renderToStaticMarkup(createElement(NewEmployeeDialog, { initialKind: "dshDesktop", onClose: () => {} }));
    expect(html).toContain('data-employee-step-now="details"');
    expect(html).toMatch(/data-employee-step="details"[^>]*data-state="active"/u);
    const cli = /<button[^>]*data-employee-type="dshDesktop"[^>]*>/u.exec(html)?.[0] ?? "";
    const gui = /<button[^>]*data-employee-type="dshGui"[^>]*>/u.exec(html)?.[0] ?? "";
    expect(cli).toContain('aria-checked="true"');
    expect(gui).toContain('aria-checked="false"');
    expect(html).toContain("data-employee-setup");
    expect(html).toContain("Installed, v0.3.0-rc.3");
    expect(html).toContain("data-employee-back");
    const create = /<button[^>]*data-employee-create[^>]*>/u.exec(html)?.[0] ?? "";
    expect(create).toContain("data-employee-create");
    expect(create).not.toContain('disabled=""');
    // No install block is drawn when there is nothing to install.
    expect(html).not.toContain("data-employee-install");
  });

  it("refuses to create one without the app: the mode card is closed, the download and a re-check are offered instead", () => {
    fx.state = { config: {}, instances: [], bots: [] };
    const html = renderToStaticMarkup(createElement(NewEmployeeDialog, { initialKind: "dshDesktop", onClose: () => {} }));
    const cli = /<button[^>]*data-employee-type="dshDesktop"[^>]*>/u.exec(html)?.[0] ?? "";
    // The bundled CLI mode cannot be picked until the app is there.
    expect(cli).toContain('data-employee-type-disabled=""');
    expect(cli).toContain('disabled=""');
    expect(html).toContain("Install the app first: the bundled CLI comes with it.");
    // No create button can be used, and the way forward is the installer plus a re-check.
    expect(html).toMatch(/data-employee-create[^>]*disabled/u);
    expect(html).toContain("data-employee-install");
    expect(html).toContain("data-employee-download");
    expect(html).toContain("data-employee-recheck");
    expect(html).toContain("I installed it — check again");
  });

  it("lists Codex as a client that is not connected, and never lets it be picked", () => {
    const flow = renderToStaticMarkup(createElement(NewEmployeeFlow, {
      install: MISSING, kind: "mengbot", onKind: () => {}, name: "x", onName: () => {}, folder: "",
      onFolder: () => {}, suggestedFolder: "~/Documents/DeepSeek Harness/x", busy: false, error: null,
      onCreate: () => {}, onCheck: () => {}, onMengbot: () => {},
    }));
    const codex = /<button[^>]*data-employee-client="codexDesktop"[^>]*>/u.exec(flow)?.[0] ?? "";
    expect(codex).toContain('disabled=""');
    expect(codex).toContain('data-employee-client-disabled=""');
    expect(flow).toContain("Not connected yet");
    // Without Harness installed the client card is closed too, and the hint says why.
    const harness = /<button[^>]*data-employee-client="harness"[^>]*>/u.exec(flow)?.[0] ?? "";
    expect(harness).toContain('disabled=""');
    expect(flow).toContain("Install it to pick this client.");
  });

  it("suggests a folder per employee, under its client", () => {
    expect(suggestedEmployeeFolder("小梦", "Windows")).toBe("~\\Documents\\DeepSeek Harness\\小梦");
    expect(suggestedEmployeeFolder("小梦", "Macintosh")).toBe("~/Documents/DeepSeek Harness/小梦");
    expect(suggestedEmployeeFolder("a/b", "Linux")).toBe("~/Documents/DeepSeek Harness/a-b");
  });

  it("shows the creation progress bar with its three steps: employee, client workspace, then the test 你好", () => {
    const flow = renderToStaticMarkup(createElement(NewEmployeeFlow, {
      install: { instance: installed(), installed: true, version: "0.3.0-rc.3", path: null, downloadUrl: null },
      kind: "dshDesktop", onKind: () => {}, name: "小梦", onName: () => {}, folder: "", onFolder: () => {},
      suggestedFolder: "~/Documents/DeepSeek Harness/小梦", busy: true, error: null,
      progress: { step: "workspace", percent: 58 },
      onCreate: () => {}, onCheck: () => {}, onMengbot: () => {},
    }));
    expect(flow).toContain('data-employee-progress');
    expect(flow).toMatch(/role="progressbar"[^>]*aria-valuenow="58"/u);
    expect(flow).toMatch(/data-employee-progress-bar[^>]*width:58%/u);
    expect(flow).toMatch(/data-employee-progress-step="create"[^>]*data-state="done"/u);
    expect(flow).toMatch(/data-employee-progress-step="workspace"[^>]*data-state="active"/u);
    expect(flow).toMatch(/data-employee-progress-step="hello"[^>]*data-state="pending"/u);
    expect(flow).toContain("Creating the employee");
    expect(flow).toContain("Creating its workspace in DeepSeek Harness");
    expect(flow).toContain("你好");
    // No bar is drawn when nothing is being created.
    const idle = renderToStaticMarkup(createElement(NewEmployeeFlow, {
      install: MISSING, kind: "mengbot", onKind: () => {}, name: "x", onName: () => {}, folder: "",
      onFolder: () => {}, suggestedFolder: "~/Documents/DeepSeek Harness/x", busy: false, error: null,
      onCreate: () => {}, onCheck: () => {}, onMengbot: () => {},
    }));
    expect(idle).not.toContain("data-employee-progress");
  });
});

describe("员工头像 = 客户端官方图标", () => {
  it("draws the client’s own mark with the executed-by badge, not the mascot", () => {
    const html = renderToStaticMarkup(createElement(BotAvatar, { bot: { name: "小梦", color: "orange", clientKind: "dshDesktop" }, animated: false }));
    expect(html).toContain('data-client-employee-avatar="dshDesktop"');
    expect(html).toContain("data-client-employee-badge");
    // The DeepSeek whale’s own blue, from the shared provider icon set.
    expect(html).toContain("#5786FE");
  });

  it("leaves a MengBot employee on the night-watch mascot", () => {
    const html = renderToStaticMarkup(createElement(BotAvatar, { bot: { name: "阿岩", color: "orange" }, animated: false }));
    expect(html).not.toContain("data-client-employee-avatar");
    // The mascot plate the owl is drawn on, instead of a client mark.
    expect(html).toContain("data-meng-mascot");
  });

  it("carries the same mark on the employee’s own card", () => {
    const html = renderToStaticMarkup(createElement(ClientEmployeeAvatar, { kind: "dshDesktop", size: 40, label: "小梦" }));
    expect(html).toContain('data-client-employee-avatar="dshDesktop"');
    expect(html).toContain("Run by the app");
  });
});

describe("员工资料卡：状态行两态", () => {
  const facts = (link: { state: "connected" | "disconnected"; version: string | null; sessions: number | null; lastActiveAt: number | null }) =>
    renderToStaticMarkup(createElement(ClientEmployeeFacts, {
      name: "小梦", kind: "dshDesktop", path: "C:\\Apps\\dsh.exe", link,
      workspace: "C:\\Users\\eternal\\Documents\\DeepSeek Harness\\小梦",
      onReconnect: () => {}, onSaveWorkspace: () => {},
    }));

  it("says 已连接 with the version and the session count, and never offers a model to pick", () => {
    const html = facts({ state: "connected", version: "0.3.0-rc.3", sessions: 3, lastActiveAt: null });
    expect(html).toContain('data-employee-status="connected"');
    expect(html).toContain("Connected");
    expect(html).toContain("0.3.0-rc.3");
    expect(html).toContain("3 sessions");
    // The model line is the client’s own answer, never a choice.
    expect(html).toContain("The model is chosen by DeepSeek Harness (not reported)");
    expect(html).not.toContain("data-employee-reconnect");
  });

  it("says 已断开 with a way back, and keeps the folder editable", () => {
    const html = facts({ state: "disconnected", version: null, sessions: null, lastActiveAt: null });
    expect(html).toContain('data-employee-status="disconnected"');
    expect(html).toContain("Disconnected");
    expect(html).toContain("data-employee-reconnect");
    expect(html).toContain("Reconnect");
    // The folder is the one field a person edits here, and it shows the employee’s own.
    expect(html).toContain("data-employee-folder-input");
    expect(html).toContain("C:\\Users\\eternal\\Documents\\DeepSeek Harness\\小梦");
    expect(html).toContain("data-employee-folder-save");
  });
});

describe("引擎卡不再有托管", () => {
  it("draws no hosting switch, even while the old setting is still on disk", () => {
    // A stored clientHosted: true is what the migration turns into an employee; the card must not read it.
    fx.state = { config: { ai: { clientHosted: true, revision: 2 } }, instances: [subscription(), installed()], bots: [employee()] };
    const pair = deepseekHarnessPair(fx.state.instances as unknown as InstanceInfo[])!;
    const html = renderToStaticMarkup(createElement(MergedDeepSeekCard, { pair, instances: fx.state.instances as unknown as InstanceInfo[] }));
    expect(html).not.toContain("data-desktop-host");
    expect(html).not.toContain("Let the desktop app host");
    expect(html).not.toContain("Start the app");
    expect(html).not.toContain("Stop hosting");
    expect(html).toContain("data-bound-employee=\"dshDesktop\"");
    expect(html).toContain("小梦 (desktop)");
  });
});

describe("the words that were removed are gone from the packs too", () => {
  it("no language pack still says 由客户端托管, 启动桌面端 or their English counterparts", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const packs = ["en", "zh", "zh-tw"] as const;
    return Promise.all(packs.map(async (code) => {
      const pack = (await import(`../locales/${code}.json`)).default as Record<string, string>;
      const text = Object.values(pack).join("\n");
      expect(text).not.toContain("由客户端托管");
      expect(text).not.toContain("由用戶端託管");
      expect(text).not.toContain("Let the desktop app host");
      expect(text).not.toContain("断开托管");
      expect(text).not.toContain("启动桌面端");
      expect(text).not.toContain("Start the app's engine");
    }));
  });
});
