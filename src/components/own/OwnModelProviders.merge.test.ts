// @vitest-environment happy-dom
// The self-configured page draws the subscription seat as the merged card too. The Engines page has joined the
// subscription and the desktop app since b8a98c1; this file pins the same block to the seat the person actually
// opens (设置 → AI → 自配模型), as static markup, so 「装上去能看见」 is what the test proves.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { InstanceInfo } from "@/state/store";

const fx = vi.hoisted(() => ({
  config: {} as Record<string, unknown>,
  instances: [] as InstanceInfo[],
  api: vi.fn(),
  dispatch: vi.fn(),
}));

vi.mock("@/state/store", async (original) => {
  const actual = await original<typeof import("@/state/store")>();
  return {
    ...actual,
    api: (...args: unknown[]) => fx.api(...args),
    useStore: () => ({
      state: { ...actual.initialState, config: fx.config, instances: fx.instances, bots: [] },
      dispatch: fx.dispatch,
      refreshInstances: async () => {},
      refreshModels: async () => {},
    }),
  };
});

const { OwnModelProviders } = await import("./OwnModelProviders");

function subscription(patch: Record<string, unknown> = {}): InstanceInfo {
  return {
    instanceId: "deepseek", driverKind: "deepseekAgent", displayName: "DeepSeek Harness",
    access: "subscription", enabled: true, cliDefault: "dsh",
    models: { default: "deepseek-v4", options: [{ id: "deepseek-v4", label: "DeepSeek V4" }] },
    snapshot: { state: "available", authenticated: true, version: "0.3.0-rc.3", account: { method: "login" } },
    authentication: { method: "paste-code", signOut: true },
    ...patch,
  } as unknown as InstanceInfo;
}

function desktopApp(patch: Record<string, unknown> = {}): InstanceInfo {
  return {
    instanceId: "dshDesktop", driverKind: "dshDesktop", displayName: "DeepSeek Harness Desktop",
    access: "custom", enabled: true, cli: "C:\\Apps\\dsh.cmd",
    models: { default: "deepseek-official/deepseek-v4-flash", options: [] },
    snapshot: { state: "available", version: "0.3.0-rc.3" },
    ...patch,
  } as unknown as InstanceInfo;
}

function page(instances: InstanceInfo[], ai: Record<string, unknown> = {}): string {
  fx.instances = instances;
  fx.config = { mengbotAccount: { connected: false }, ai };
  return renderToStaticMarkup(createElement(OwnModelProviders));
}

/** Just the DeepSeek seat: from its own marker to the API layer that follows the seats. */
function deepseekSeat(html: string): string {
  const start = html.indexOf('data-subscription-seat="deepseek"');
  const end = html.indexOf('data-own-layer="api"', start);
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return html.slice(start, end);
}

beforeEach(() => {
  setLocale("en");
  // The desktop shell: the seat cards ask for the platform before drawing installers.
  (window as unknown as { ogb?: Record<string, unknown> }).ogb = { openInstallTerminal: vi.fn(async () => true), platform: "win32" };
  fx.api.mockReset();
  fx.api.mockResolvedValue({});
  fx.dispatch.mockReset();
  fx.instances = [];
  fx.config = {};
});

describe("the DeepSeek seat on the self-configured page", () => {
  it("is the merged card: one card, the employee row, and the app block, in the seat itself", () => {
    const seat = deepseekSeat(page([subscription(), desktopApp()]));
    expect(seat).toContain('data-engine-card="deepseek"');
    expect(seat).toContain("data-desktop-merge-client");
    // The link is an employee now, not a switch: this seat says which one is bound and offers another.
    expect(seat).toContain('data-bound-employee="dshDesktop"');
    expect(seat).toContain("No employee yet");
    expect(seat).toContain("data-new-desktop-employee");
    expect(seat).toContain("New desktop employee");
    // Nothing of the removed hosting row survives here.
    expect(seat).not.toContain("data-desktop-host");
    expect(seat).not.toContain("Let the desktop app host");
  });

  it("stops drawing the app as its own card under Advanced, so the page has one DeepSeek, not two", () => {
    const html = page([subscription(), desktopApp()], { clientHosted: false });
    expect(html).not.toContain('data-engine-card="dshDesktop"');
    expect(html).not.toContain("data-advanced-local");
    expect(html.match(/data-engine-card="deepseek"/gu)).toHaveLength(1);
  });

  it("keeps the subscription, the version and the model list whether or not an employee is bound", () => {
    setLocale("zh");
    const seat = deepseekSeat(page([subscription(), desktopApp()]));
    // What belongs to the AI stays: the sign-in, the version, the models. None of it depends on a connection.
    expect(seat).toContain("订阅凭证");
    expect(seat).toContain("0.3.0-rc.3");
    expect(seat).toContain("data-model-switches");
    expect(seat).toContain("未绑定员工");
    expect(seat).not.toContain("由客户端托管");
    expect(seat).not.toContain("断开托管");
  });

  it("speaks Chinese on the card the person opens: ＋ 新建桌面端员工, and no hosting words", () => {
    setLocale("zh");
    const seat = deepseekSeat(page([subscription(), desktopApp()]));
    expect(seat).toContain('data-engine-card="deepseek"');
    expect(seat).toContain("data-desktop-merge-client");
    expect(seat).toContain("＋ 新建桌面端员工");
    expect(seat).toContain("未绑定员工");
    expect(seat).not.toContain("启动桌面端");
    expect(seat).not.toContain("按下面选的模型逐个执行");
  });

  it("keeps a plain card when the app is not on this computer, and keeps the app's own row when there is no subscription", () => {
    const alone = page([subscription()]);
    const seat = deepseekSeat(alone);
    expect(seat).toContain('data-engine-card="deepseek"');
    expect(seat).not.toContain("data-bound-employee");
    // Nothing disappears the other way round either: an app with no subscription is still its own row.
    const appOnly = page([desktopApp()]);
    expect(appOnly).toContain('data-engine-card="dshDesktop"');
  });
});
