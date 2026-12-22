// @vitest-environment happy-dom
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

type PhoneBarItem = { key: string; label?: string; active?: boolean; onSelect: () => void };

const fixture = vi.hoisted(() => ({
  dispatch: vi.fn(),
  state: { activeView: "chat", bots: [], groups: [] } as { activeView: string; bots: unknown[]; groups: unknown[] },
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
  fixture.state = { activeView, bots: [], groups: [] };
  renderToStaticMarkup(createElement(SidebarPhoneBar, { query: "", onQuery: () => {} }));
  return fixture.items;
}

beforeEach(() => {
  fixture.dispatch.mockReset();
  fixture.items = [];
});

describe("the phone's Tools menu", () => {
  it("offers Canvas workflows between Automations and Command center", () => {
    const items = phoneTools();
    const keys = items.map((item) => item.key);
    expect(keys.indexOf("canvas-workflow")).toBeGreaterThan(keys.indexOf("automations"));
    expect(keys.indexOf("canvas-workflow")).toBeLessThan(keys.indexOf("team-map"));
    expect(items.find((item) => item.key === "canvas-workflow")?.label).toBe("Canvas workflows");
  });

  it("opens the canvas workflow through the store and marks its row current while open", () => {
    const row = phoneTools().find((item) => item.key === "canvas-workflow")!;
    expect(row.active).toBe(false);
    row.onSelect();
    expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith({ type: "showCanvasWorkflow" });
    expect(phoneTools("canvas-workflow").find((item) => item.key === "canvas-workflow")?.active).toBe(true);
  });
});
