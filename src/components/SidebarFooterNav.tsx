import { Cloud } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { useAppTriggers } from "@/lib/app-triggers";
import { automationsFrom, hasUnseenProblemRun } from "@/lib/automations";
import { cn } from "@/lib/cn";
import { useCloudFilesReady } from "@/lib/cloud-files";
import { t } from "@/lib/i18n";
import { useAdvancedMode } from "@/lib/interface-mode";
import { openMarketHub, useMarketHub } from "@/lib/market-hub";
import { useWebPanels } from "@/lib/web-panel-preferences";
import type { SidebarDensity } from "@/lib/sidebar-preferences";
import { useWorkbenchPrefs } from "@/lib/workbench-api";
import { useWorkbenchCatalog } from "@/lib/workbench-catalog";
import {
  WORKSPACE_TONE_CLASS,
  runWorkspaceRow,
  workspaceAvailability,
  workspaceRows,
  type WorkspaceRow,
} from "@/lib/workspace-entries";
import { useWorkspaceMembers } from "@/lib/workspace-preferences";
import { useStore } from "@/state/store";
import type { CloudAccountState } from "../../electron/cloud-account.mjs";

import { MarketIcon } from "./MarketIcon";
import { UpdateIndicator } from "./UpdateIndicator";
import { WorkspaceIcon } from "./WorkspaceIcon";

/** A workspace tool row: its icon sits on a tinted tile, and its label, active state and click all come from the derived row. */
function NavRow({ row, iconsOnly, attention, glyphSize, onClick }: {
  row: WorkspaceRow;
  iconsOnly: boolean;
  attention: boolean;
  glyphSize: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-tour={row.tourId}
      data-sidebar-nav={row.navId}
      data-workspace-row={row.navId}
      onClick={onClick}
      aria-label={iconsOnly ? row.label : undefined}
      title={iconsOnly ? row.label : row.subtitle}
      aria-current={row.active ? "page" : undefined}
      className={cn(
        "relative flex items-center rounded-xl transition-colors",
        iconsOnly ? "mx-auto size-[46px] shrink-0 justify-center" : "w-full min-h-9 gap-3 px-3 py-1.5 text-left",
        row.active ? "bg-raised text-ink" : "text-ink hover:bg-raised/50",
      )}
    >
      <span className={cn(
        "flex size-6 shrink-0 items-center justify-center rounded-[7px] transition-colors",
        WORKSPACE_TONE_CLASS[row.tone],
        row.active && "ring-1 ring-current/30",
      )}>
        <WorkspaceIcon name={row.icon} size={glyphSize} />
      </span>
      {!iconsOnly && <span className="min-w-0 flex-1 truncate text-[14px] font-medium leading-5">{row.label}</span>}
      {attention && (
        <span
          data-testid={row.attention ? "routines-attention" : "cloud-console-attention"}
          className={cn("size-2 shrink-0 rounded-full bg-danger", iconsOnly && "absolute right-2 top-2")}
        />
      )}
    </button>
  );
}

/** The one fixed app market entry: where the Apps button used to sit, so skills, apps and templates are one place and
 * nothing leaves the window. */
export function SidebarMarketButton({ nav = true }: { nav?: boolean } = {}) {
  const { open } = useMarketHub();
  const label = t("sidebar.nav.market");
  return (
    <button
      type="button"
      {...(nav ? { "data-tour": "nav-apps", "data-sidebar-nav": "apps" } : { "data-market-hub-entry": "" })}
      onClick={() => openMarketHub()}
      aria-label={label}
      title={label}
      aria-pressed={open}
      className={cn(
        "flex size-9 shrink-0 items-center justify-center rounded-xl transition-colors",
        open ? "bg-raised" : "hover:bg-raised/50",
      )}
    >
      <span className="flex size-7 items-center justify-center rounded-[9px] bg-fuchsia-500/15 text-fuchsia-500">
        <MarketIcon size={19} />
      </span>
    </button>
  );
}

/** An unseen failed run of an automation the Automations page lists (the same list, so opening it clears the dot), or an app trigger in trouble. */
export function useAutomationsNeedYou(): boolean {
  const { state } = useStore();
  const appTriggers = useAppTriggers();
  const routinesOnly = typeof window !== "undefined" && window.ogb?.remoteClient?.active === true;
  const unseenProblem = useMemo(() => hasUnseenProblemRun(automationsFrom({
    routines: state.routines, webhooks: routinesOnly ? [] : state.webhooks, appTriggers: appTriggers.triggers, runs: state.routineRuns, bots: state.bots,
  })), [state.routines, state.webhooks, appTriggers.triggers, state.routineRuns, state.bots, routinesOnly]);
  return unseenProblem || appTriggers.triggers.some((trigger) => trigger.enabled && trigger.problem);
}

/** Simple mode has no Tools column, so the Cloud console sits beside the market entry; Advanced already has its row. */
export function SidebarCloudButton() {
  const { dispatch } = useStore();
  const advanced = useAdvancedMode();
  if (advanced || !window.ogb?.cloudAccount) return null;
  const label = t("sidebar.nav.cloudConsole");
  return <button type="button" data-sidebar-cloud-console onClick={() => dispatch({ type: "showCloudConsole" })}
    aria-label={label} title={label} className="flex size-9 shrink-0 items-center justify-center rounded-xl text-ink-secondary transition-colors hover:bg-raised/50">
    <span className="flex size-7 items-center justify-center rounded-[9px] bg-teal-500/15 text-teal-600">
      <Cloud size={17} aria-hidden="true" />
    </span>
  </button>;
}

/** Beside the profile: the Cloud console when Simple mode has no Tools column, and the update badge. The app market
 * lives in the + menu now, so no second entry sits here. */
export function SidebarBottomButtons() {
  return (
    <div data-sidebar-bottom-buttons="" className="flex shrink-0 items-center gap-0.5">
      <SidebarCloudButton />
      <UpdateIndicator />
    </div>
  );
}

/** A Cloud that wants its owner: the sign-in ended, or a Cloud is short of payment. */
function useCloudAttention(): boolean {
  const [attention, setAttention] = useState(false);
  useEffect(() => {
    const bridge = window.ogb?.cloudAccount;
    // A window that has an account but no subscription bridge (older main, tests) simply has nothing to watch.
    if (!bridge || typeof bridge.onState !== "function") return;
    const read = (next: CloudAccountState) => setAttention(
      next.status === "reauth-required" ||
      next.machine?.status === "payment-problem" || next.machine?.status === "failed" ||
      (next.clouds ?? []).some((cloud) => cloud.status === "payment_problem" || cloud.status === "ended"),
    );
    const off = bridge.onState(read);
    void bridge.state().then(read).catch(() => {});
    return off;
  }, []);
  return attention;
}

/**
 * The tools column, derived from the selected workspace:
 * - the default MengBot workspace lists exactly [MengBot, 自动化, 工作空间];
 * - a real workbench lists its home plus its manifest's task cards;
 * - a built-in tool or pinned page lists only itself.
 * The old hard-coded toolbar (AI语音/工作台/开箱商城/画布工作流/指挥中心/云端管理台/商城/files/pinned pages)
 * no longer lives here: those tools are built-in entries of the workspace hub and appear here only once joined.
 * The rows are always visible (no folded "Tools" header) so the default workspace really shows its three entries.
 */
export function SidebarFooterNav({
  density,
  rail = false,
}: {
  density: SidebarDensity;
  /** Kept for callers: the rail has its own footer and switches workspaces through the compact top switcher. */
  rail?: boolean;
  /** Legacy folding props are accepted but ignored: the workspace rows stay visible. */
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
}) {
  const { state, dispatch } = useStore();
  const webPanels = useWebPanels();
  const members = useWorkspaceMembers();
  const catalog = useWorkbenchCatalog();
  const prefs = useWorkbenchPrefs();
  const filesReady = useCloudFilesReady();
  const iconsOnly = density === "icons";
  const glyphSize = iconsOnly ? 17 : 15;
  const automationsNeedYou = useAutomationsNeedYou();
  const cloudAttention = useCloudAttention();
  const rows = workspaceRows({
    members, catalog, prefs, webPanels,
    availability: workspaceAvailability(filesReady),
    activeWorkspaceId: state.activeWorkspaceId,
    activeView: state.activeView,
    workbenchFocus: state.workbenchFocus,
  });
  if (rail) return null;
  const rendered = rows.map((row) => (
    <NavRow
      key={row.navId}
      row={row}
      iconsOnly={iconsOnly}
      glyphSize={glyphSize}
      attention={(row.attention === true && automationsNeedYou) || (row.navId === "tool:cloud-console" && cloudAttention)}
      onClick={() => runWorkspaceRow(row, dispatch)}
    />
  ));
  if (iconsOnly) {
    return <nav data-tour="tools" aria-label={t("sidebar.tools")} className="flex flex-col items-center gap-1">{rendered}</nav>;
  }
  return (
    <div data-tour="tools">
      <nav aria-label={t("sidebar.tools")} data-tools-layout="rows" className="flex flex-col gap-0.5">{rendered}</nav>
    </div>
  );
}
