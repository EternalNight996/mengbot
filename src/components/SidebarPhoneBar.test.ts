// @vitest-environment happy-dom
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

type PhoneBarItem = { key: string; label?: string; active?: boolean; onSelect: () => void };

const fixture = vi.hoisted(() => ({
  dispatch: vi.fn(),
  state: { activeView: "chat", activeWorkspaceId: "mengbot", workbenchFocus: { view: "gallery" }, bots: [], groups: [] } as {
    activeView: string; activeWorkspaceId?: string; workbenchFocus?: { view: string }; bots: unknown[]; groups: unknown[];
  },
  items: [] as PhoneBarItem[],
}));
vi.mock("@/state/store", () => ({ useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch }) }));
vi.mock("@/lib/market-hub", () => ({ openMarketHub: vi.fn() }));
vi.mock("@/lib/web-panel-preferences", () => ({ useWebPanels: () => [] }));
vi.mock("@/lib/cloud-files", () => ({ useCloudFilesReady: () => false }));
vi.mock("./SidebarFooterNav", () => ({ useAutomationsNeedYou: () => false }));
vi.mock("./CloudRoomCard", () => ({ CloudRoomCard: () => null }));
vi.mock("./CloudUsageMeter", () => ({ CloudUsageCard: () => null }));
vi.mock("./UpdateIndicator", () => ({ UpdateIndicator: () => null }));
vi.mock("@/mobile/MobileTabBar", () => ({ MobileTabBar: () => null }));
vi.mock("./SidebarPopoverMenu", () => ({
  SidebarPopoverMenu: (props: { items: PhoneBarItem[] }) => {
    fixture.items = props.items;
    return null;
  },
}));

import { SidebarPhoneBar } from "./SidebarPhoneBar";

function phoneTools(activeView = "chat") {
  fixture.state = { activeView, activeWorkspaceId: "mengbot", workbenchFocus: { view: "gallery" }, bots: [], groups: [] };
  renderToStaticMarkup(createElement(SidebarPhoneBar, { query: "", onQuery: () => {} }));
  return fixture.items;
}

beforeEach(() => {
  fixture.dispatch.mockReset();
  fixture.items = [];
});

describe("the phone's workspace menu", () => {
  it("derives the default workspace's three entries from the shared model, not the old toolbar", () => {
    const items = phoneTools();
    expect(items.map((item) => item.key)).toEqual(["mengbot", "automations", "workspace-hub"]);
    expect(items.map((item) => item.label)).toEqual(["MengBot", "Automations", "Workbench hub"]);
    for (const old of ["mall", "ai-voice", "workbenches", "canvas-workflow", "team-map", "files", "apps", "market"]) {
      expect(items.map((item) => item.key)).not.toContain(old);
    }
  });

  it("opens Automations through the existing action and marks its row current there", () => {
    const row = phoneTools().find((item) => item.key === "automations")!;
    expect(row.active).toBe(false);
    row.onSelect();
    expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith({ type: "showRoutines", view: "list" });
    expect(phoneTools("routines").find((item) => item.key === "automations")?.active).toBe(true);
  });

  it("opens the workspace hub from the phone and marks it current on its page", () => {
    const row = phoneTools().find((item) => item.key === "workspace-hub")!;
    row.onSelect();
    expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith({ type: "showWorkbenches" });
    expect(phoneTools("workbench").find((item) => item.key === "workspace-hub")?.active).toBe(true);
  });

  it("returns to the default MengBot workspace from its first row", () => {
    phoneTools().find((item) => item.key === "mengbot")!.onSelect();
    expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith({ type: "selectWorkspace", id: "mengbot" });
  });
});