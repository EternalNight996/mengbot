import { AudioLines, Cloud, FolderOpen, Globe, LayoutGrid, UsersRound, Workflow, Zap } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { useAppTriggers } from "@/lib/app-triggers";
import { automationsFrom, hasUnseenProblemRun } from "@/lib/automations";
import { cn } from "@/lib/cn";
import { useCloudFilesReady } from "@/lib/cloud-files";
import { t } from "@/lib/i18n";
import { useAdvancedMode } from "@/lib/interface-mode";
import { openMarketHub, useMarketHub } from "@/lib/market-hub";
import { MALL_WEB_PANEL } from "@/lib/web-panels";
import { useWebPanels } from "@/lib/web-panel-preferences";
import type { SidebarDensity } from "@/lib/sidebar-preferences";
import { useStore } from "@/state/store";
import type { CloudAccountState } from "../../electron/cloud-account.mjs";

import { MarketIcon } from "./MarketIcon";
import { SidebarSectionHeader } from "./SidebarSectionHeader";
import { UpdateIndicator } from "./UpdateIndicator";


/** A row's icon sits on its own tinted tile: four tools read as four things, not four grey glyphs. */
type NavTone = "amber" | "violet" | "sky" | "teal" | "slate";
const NAV_TONE: Record<NavTone, string> = {
  amber: "bg-amber-500/15 text-amber-500",
  violet: "bg-violet-500/15 text-violet-500",
  sky: "bg-sky-500/15 text-sky-500",
  teal: "bg-teal-500/15 text-teal-500",
  slate: "bg-slate-500/15 text-slate-500",
};

function NavRow({
  id,
  label,
  icon,
  tone,
  active = false,
  attention = false,
  iconsOnly,
  rail = false,
  tourId,
  ariaLabel,
  onClick,
}: {
  id: string;
  label: string;
  active?: boolean;
  attention?: boolean;
  icon: (active: boolean) => ReactNode;
  tone?: NavTone;
  iconsOnly: boolean;
  rail?: boolean;
  tourId?: string;
  /** A label a screen reader always hears, even where the row shows its words (the Market's fixed entry). */
  ariaLabel?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-tour={tourId}
      data-sidebar-nav={id}
      onClick={onClick}
      aria-label={ariaLabel ?? (iconsOnly ? label : undefined)}
      title={ariaLabel ?? (iconsOnly ? label : undefined)}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative flex items-center rounded-xl transition-colors",
        rail ? "size-9 shrink-0 justify-center" : iconsOnly ? "mx-auto size-[46px] shrink-0 justify-center" : "w-full min-h-9 gap-3 px-3 py-1.5 text-left",
        active ? "bg-raised text-ink" : "text-ink hover:bg-raised/50",
      )}
    >
      <span className={cn(
        "flex size-6 shrink-0 items-center justify-center rounded-[7px] transition-colors",
        tone ? NAV_TONE[tone] : "text-ink-secondary",
        active && "ring-1 ring-current/30",
      )}>{icon(active)}</span>
      {!iconsOnly && <span className="flex-1 truncate text-[14px] font-medium leading-5">{label}</span>}
      {attention && (
        <span
          data-testid="routines-attention"
          className={cn("size-2 shrink-0 rounded-full bg-danger", iconsOnly && (rail ? "absolute right-1 top-1" : "absolute right-2 top-2"))}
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

export function SidebarFooterNav({
  density,
  rail = false,
  collapsed = false,
  onToggleCollapsed,
}: {
  density: SidebarDensity;
  rail?: boolean;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
}) {
  const { state, dispatch } = useStore();
  const webPanels = useWebPanels();
  const iconsOnly = density === "icons";
  // 工具栏常驻：不再跟「高级模式」绑定，也不因为侧栏折叠而消失——这是产品要求"一直在"的那条。
  const glyphSize = iconsOnly && !rail ? 17 : 15;
  const automationsNeedYou = useAutomationsNeedYou();
  const cloudAttention = useCloudAttention();
  const automationsRow = <NavRow
    id="automations"
    label={t("sidebar.nav.automations")}
    tourId="nav-automations"
    iconsOnly={iconsOnly}
    active={state.activeView === "routines"}
    attention={automationsNeedYou}
    icon={() => <Zap size={glyphSize} />}
    tone="amber"
    onClick={() => dispatch({ type: "showRoutines", view: "list" })}
  />;
  const canvasWorkflowRow = <NavRow
    id="canvas-workflow"
    label={t("sidebar.nav.canvasWorkflow")}
    iconsOnly={iconsOnly}
    active={state.activeView === "canvas-workflow"}
    icon={() => <Workflow size={glyphSize} />}
    tone="sky"
    onClick={() => dispatch({ type: "showCanvasWorkflow" })}
  />;
  const filesRow = useCloudFilesReady() && <NavRow
    id="files"
    label={t("sidebar.nav.files")}
    iconsOnly={iconsOnly}
    rail={rail}
    active={state.activeView === "files"}
    icon={() => <FolderOpen size={glyphSize} />}
    tone="sky"
    onClick={() => dispatch({ type: "showFiles" })}
  />;
  // Only a desktop that talks to Cloud has a console to open; a remote page has no account bridge here.
  const cloudConsoleRow = !rail && !window.ogb?.remoteClient?.active && window.ogb?.cloudAccount && <NavRow
    id="cloud-console"
    label={t("sidebar.nav.cloudConsole")}
    iconsOnly={iconsOnly}
    active={state.activeView === "cloud-console"}
    attention={cloudAttention}
    icon={() => <Cloud size={glyphSize} />}
    tone="teal"
    onClick={() => dispatch({ type: "showCloudConsole" })}
  />;
  // The Tools column is always here; Simple mode merely starts it folded (lib/sidebar-defaults).
  if (rail) return null;

  // The mall this build ships for: the first place in Tools, above the person's own pinned pages, and never
  // removable — it is the one page every window has without setting anything up.
  const mallRow = <NavRow
    id={`web-panel-${MALL_WEB_PANEL.id}`}
    label={MALL_WEB_PANEL.name}
    iconsOnly={iconsOnly}
    active={state.activeView === "web-panel" && state.webPanelId === MALL_WEB_PANEL.id}
    icon={() => <Globe size={glyphSize} />}
    tone="slate"
    onClick={() => dispatch({ type: "showWebPanel", id: MALL_WEB_PANEL.id })}
  />;

  const rows = (
    <>
      <NavRow
        id="ai-voice"
        label={t("sidebar.nav.aiVoice")}
        tourId="nav-ai-voice"
        iconsOnly={iconsOnly}
        active={state.activeView === "ai-voice"}
        icon={() => <AudioLines size={glyphSize} />}
        tone="sky"
        onClick={() => dispatch({ type: "showAiVoice" })}
      />
      <NavRow
        id="workbenches"
        label={t("sidebar.nav.workbenches")}
        iconsOnly={iconsOnly}
        active={state.activeView === "workbench"}
        icon={() => <LayoutGrid size={glyphSize} />}
        tone="violet"
        onClick={() => dispatch({ type: "showWorkbenches" })}
      />
      {mallRow}
      {automationsRow}
      {canvasWorkflowRow}
      {(
        <NavRow
          id="team-map"
          label={t("sidebar.nav.teamMap")}
          tourId="team-tools"
          iconsOnly={iconsOnly}
          active={state.activeView === "team-map"}
          icon={() => <UsersRound size={glyphSize} />}
          tone="violet"
          onClick={() => dispatch({ type: "showTeamMap" })}
        />
      )}
      {filesRow}
      {cloudConsoleRow}
      {/* The market is a storefront, not a setting: one row here, and the panel it opens carries its own tools. */}
      <NavRow
        id="market"
        label={t("sidebar.nav.market")}
        iconsOnly={iconsOnly}
        active={false}
        icon={() => <MarketIcon size={glyphSize} />}
        tone="amber"
        onClick={() => openMarketHub("templates")}
      />
      {webPanels.map((panel) => (
        <NavRow
          key={panel.id}
          id={`web-panel-${panel.id}`}
          label={panel.name}
          iconsOnly={iconsOnly}
          active={state.activeView === "web-panel" && state.webPanelId === panel.id}
          icon={() => <Globe size={glyphSize} />}
          tone="slate"
          onClick={() => dispatch({ type: "showWebPanel", id: panel.id })}
        />
      ))}
    </>
  );

  if (iconsOnly) {
    return <nav data-tour="tools" aria-label={t("sidebar.tools")} className="flex flex-col items-center gap-1">{rows}</nav>;
  }
  return (
    <div data-tour="tools">
      <SidebarSectionHeader
        name={t("sidebar.tools")}
        collapsed={collapsed}
        alert={collapsed && automationsNeedYou}
        onToggle={onToggleCollapsed}
        reorderable={false}
        dragging={false}
      />
      {!collapsed && <nav aria-label={t("sidebar.tools")} data-tools-layout="rows" className="flex flex-col gap-0.5">{rows}</nav>}
    </div>
  );
}
