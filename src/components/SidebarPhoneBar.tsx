import { AudioLines, Cloud, FolderOpen, Globe, LayoutGrid, Puzzle, Search, Store, UsersRound, Workflow, X, Zap } from "lucide-react";
import { openMarketHub } from "@/lib/market-hub";
import { MALL_WEB_PANEL } from "@/lib/web-panels";
import { useWebPanels } from "@/lib/web-panel-preferences";

import { useCloudFilesReady } from "@/lib/cloud-files";
import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import { botUnreadCount } from "@/lib/bot-unread";

import { CloudRoomCard } from "./CloudRoomCard";
import { MobileTabBar, type MobileTab } from "@/mobile/MobileTabBar";
import { CloudUsageCard } from "./CloudUsageMeter";
import { useAutomationsNeedYou } from "./SidebarFooterNav";
import { SidebarPopoverMenu, type SidebarMenuItem } from "./SidebarPopoverMenu";
import { UpdateIndicator } from "./UpdateIndicator";

/** The phone's bottom bar: a round button for the tools that are rows in the desktop sidebar, and a search pill. */
export function SidebarPhoneBar({ query, onQuery, onClose }: {
  query: string;
  onQuery: (query: string) => void;
  /** 点底部 tab 切换一级页时收起抽屉。 */
  onClose?: () => void;
}) {
  const { state, dispatch } = useStore();
  const unread =
    state.bots.filter((bot) => !bot.hidden).reduce((sum, bot) => sum + botUnreadCount(bot), 0) +
    state.groups.filter((group) => group.unread).length;
  const waiting = state.bots.filter((bot) => !bot.hidden && bot.activity === "waiting-on-you").length;
  const tab: MobileTab = state.appSettingsOpen ? "me" : state.activityOpen ? "activity" : "chats";
  const selectTab = (next: MobileTab) => {
    if (next === tab) {
      onClose?.();
      return;
    }
    onClose?.();
    if (next === "activity") dispatch({ type: "toggleActivity", open: true });
    else if (next === "me") dispatch({ type: "toggleAppSettings", open: true });
  };
  const automationsNeedYou = useAutomationsNeedYou();
  const filesReady = useCloudFilesReady();
  const webPanels = useWebPanels();
  const cloudConsole = Boolean(window.ogb?.cloudAccount) && window.ogb?.remoteClient?.active !== true;
  const items: SidebarMenuItem[] = [
    {
      key: "mall",
      label: MALL_WEB_PANEL.name,
      icon: <Store size={18} />,
      active: state.activeView === "web-panel" && state.webPanelId === MALL_WEB_PANEL.id,
      onSelect: () => dispatch({ type: "showWebPanel", id: MALL_WEB_PANEL.id }),
    },
    {
      key: "automations",
      label: t("sidebar.nav.automations"),
      icon: <Zap size={18} />,
      active: state.activeView === "routines",
      attention: automationsNeedYou,
      onSelect: () => dispatch({ type: "showRoutines", view: "list" }),
    },
    {
      key: "ai-voice",
      label: t("sidebar.nav.aiVoice"),
      icon: <AudioLines size={18} />,
      active: state.activeView === "ai-voice",
      onSelect: () => dispatch({ type: "showAiVoice" }),
    },
    {
      key: "workbenches",
      label: t("sidebar.nav.workbenches"),
      icon: <LayoutGrid size={18} />,
      active: state.activeView === "workbench",
      onSelect: () => dispatch({ type: "showWorkbenches" }),
    },
    {
      key: "canvas-workflow",
      label: t("sidebar.nav.canvasWorkflow"),
      icon: <Workflow size={18} />,
      active: state.activeView === "canvas-workflow",
      onSelect: () => dispatch({ type: "showCanvasWorkflow" }),
    },
    {
      key: "team-map",
      label: t("sidebar.nav.teamMap"),
      icon: <UsersRound size={18} />,
      active: state.activeView === "team-map",
      onSelect: () => dispatch({ type: "showTeamMap" }),
    },
    ...(filesReady ? [{
      key: "files",
      label: t("sidebar.nav.files"),
      icon: <FolderOpen size={18} />,
      active: state.activeView === "files",
      onSelect: () => dispatch({ type: "showFiles" }),
    }] : []),
    {
      key: "apps",
      label: t("sidebar.nav.apps"),
      icon: <Puzzle size={18} />,
      active: state.pluginsOpen,
      onSelect: () => dispatch({ type: "togglePlugins", open: true }),
    },
    {
      key: "market",
      label: t("sidebar.nav.market"),
      icon: <Store size={18} />,
      active: false,
      onSelect: () => openMarketHub("templates"),
    },
    ...webPanels.map((panel) => ({
      key: "web-panel-" + panel.id,
      label: panel.name,
      icon: <Globe size={18} />,
      active: state.activeView === "web-panel" && state.webPanelId === panel.id,
      onSelect: () => dispatch({ type: "showWebPanel", id: panel.id }),
    })),
    ...(cloudConsole ? [{
      key: "cloud-console",
      label: t("sidebar.nav.cloudConsole"),
      icon: <Cloud size={18} />,
      active: state.activeView === "cloud-console",
      onSelect: () => dispatch({ type: "showCloudConsole" }),
    }] : []),
  ];
  return (
    <div data-sidebar-phone-bar className="px-3 pt-1">
      <CloudRoomCard />
      <CloudUsageCard />
      <div className="flex items-center gap-2 not-first:mt-2">
        <SidebarPopoverMenu
          items={items}
          ariaLabel={t("sidebar.tools")}
          triggerClassName="shrink-0 rounded-full"
          triggerTitle={t("sidebar.tools")}
          renderTrigger={({ open }) => (
            <span className={`relative flex size-11 items-center justify-center rounded-full border border-hairline text-ink ${open ? "bg-raised" : "bg-card"}`}>
              <LayoutGrid size={19} aria-hidden="true" />
              {automationsNeedYou && <span aria-hidden className="absolute right-1 top-1 size-2.5 rounded-full bg-danger ring-2 ring-app" />}
            </span>
          )}
        />
        <div className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full border border-hairline bg-card pl-3.5 pr-1.5 text-ink-secondary focus-within:border-focus">
          <Search size={17} aria-hidden="true" className="shrink-0" />
          <input
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            onKeyDown={(event) => event.key === "Escape" && onQuery("")}
            placeholder={t("sidebar.search")}
            aria-label={t("sidebar.searchAria")}
            enterKeyHint="search"
            className="min-w-0 flex-1 bg-transparent text-[15px] text-ink placeholder:text-ink-secondary focus:outline-none"
          />
          {query !== "" && (
            <button
              type="button"
              onClick={() => onQuery("")}
              aria-label={t("sidebar.searchClose")}
              className="flex size-7 shrink-0 items-center justify-center rounded-full text-ink-secondary hover:bg-raised hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
            >
              <X size={15} aria-hidden="true" />
            </button>
          )}
          <UpdateIndicator />
        </div>
        </div>
      <MobileTabBar className="-mx-3" active={tab} unread={unread} waiting={waiting} onSelect={selectTab} />
    </div>
  );
}
