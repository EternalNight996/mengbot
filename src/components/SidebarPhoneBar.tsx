import { LayoutGrid, Search, X } from "lucide-react";

import { useCloudFilesReady } from "@/lib/cloud-files";
import { t } from "@/lib/i18n";
import { useWebPanels } from "@/lib/web-panel-preferences";
import { useWorkbenchPrefs } from "@/lib/workbench-api";
import { useWorkbenchCatalog } from "@/lib/workbench-catalog";
import { runWorkspaceRow, workspaceAvailability, workspaceRows } from "@/lib/workspace-entries";
import { useWorkspaceMembers } from "@/lib/workspace-preferences";
import { useStore } from "@/state/store";
import { botUnreadCount } from "@/lib/bot-unread";

import { CloudRoomCard } from "./CloudRoomCard";
import { MobileTabBar, type MobileTab } from "@/mobile/MobileTabBar";
import { CloudUsageCard } from "./CloudUsageMeter";
import { useAutomationsNeedYou } from "./SidebarFooterNav";
import { SidebarPopoverMenu, type SidebarMenuItem } from "./SidebarPopoverMenu";
import { UpdateIndicator } from "./UpdateIndicator";
import { WorkspaceIcon } from "./WorkspaceIcon";
import { WorkspaceSwitcher } from "./WorkspaceSwitcher";

/**
 * The phone's bottom bar: a workspace switcher, a menu with the current workspace's tools and a search pill.
 * The menu is derived from the same workspace model as the desktop tools column, so it never keeps a
 * second stale list of the old toolbar; the old phone-only "apps" entry is the "应用与插件" built-in tool.
 */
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
  const members = useWorkspaceMembers();
  const catalog = useWorkbenchCatalog();
  const prefs = useWorkbenchPrefs();
  const rows = workspaceRows({
    members, catalog, prefs, webPanels,
    availability: workspaceAvailability(filesReady),
    activeWorkspaceId: state.activeWorkspaceId,
    activeView: state.activeView,
    workbenchFocus: state.workbenchFocus,
  });
  const items: SidebarMenuItem[] = rows.map((row) => ({
    key: row.navId,
    label: row.label,
    ...(row.subtitle ? { subtitle: row.subtitle } : {}),
    icon: <WorkspaceIcon name={row.icon} size={18} />,
    active: row.active,
    attention: row.attention === true && automationsNeedYou,
    onSelect: () => runWorkspaceRow(row, dispatch),
  }));
  return (
    <div data-sidebar-phone-bar className="px-3 pt-1">
      <CloudRoomCard />
      <CloudUsageCard />
      <div data-sidebar-phone-workspace className="flex min-w-0 items-center pt-2">
        <WorkspaceSwitcher />
      </div>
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
              className="flex size-7 shrink-0 items-center justify-center rounded-full text-ink-secondary hover:bg-raised hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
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
