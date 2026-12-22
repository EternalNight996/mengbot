import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Archive,
  ArrowDownToLine,
  ArrowLeftRight,
  Check,
  CircleUserRound,
  Cloud,
  Download,
  FolderOpen,
  Gauge,
  Info,
  HelpCircle,
  Keyboard,
  Laptop,
  LifeBuoy,
  Loader2,
  RefreshCw,
  Settings as SettingsIcon,
  Smartphone,
  UserRound,
  UsersRound,
  Workflow,
  Zap,
} from "lucide-react";

import { accountMenuItems, AccountsSheet, cloudRowLabel, cloudSignIn, signOutProblem, signOutSuccessToast, useAccounts } from "./AccountMenu";
import { useMengBotIdentityState } from "@/hooks/use-mengbot-identity";
import { signOutMengBotAccount } from "@/lib/mengbot-signout";
import { ConfirmDialog } from "./ConfirmDialog";
import { AccountMoveStatus, useAccountMove, type AccountMoveKind } from "./AccountMove";
import { InitialsAvatar } from "./Avatar";
import { MengBotMascotAvatar } from "./MengBotMascot";
import { cloudAvatarUrl } from "@/lib/cloud-avatar";
import { DiscordIcon } from "./DiscordIcon";
import { AboutDialog } from "./AboutDialog";
import { FeedbackDialog } from "./FeedbackDialog";
import { PhoneAppDialog } from "./lazy-screens";
import { CloudTile } from "./cloud-buy/parts";
import { usageBridge } from "./CloudUsageMeter";
import { useCloudPlanSnapshot } from "./CloudTrialNotice";
import type { WorkspacePlace } from "./DesktopWorkspaceSwitcher";
import { railShown, usePlaces } from "@/lib/places";
import { useAutomationsNeedYou } from "./SidebarFooterNav";
import { useCloudFilesReady } from "@/lib/cloud-files";
import { SidebarPopoverMenu, type SidebarMenuItem } from "./SidebarPopoverMenu";
import { ShortcutHint } from "./ShortcutHint";
import { useSidebarPhoneStatus } from "./SidebarPhoneButton";
import { api, useStore, type Action } from "@/state/store";
import { serverCheckPhase, serverUpdateRow, type ServerUpdateCheck, type ServerUpdatePhase } from "@/lib/server-update";
import type { CloudAccountBridge, CloudAccountState } from "../../electron/cloud-account.mjs";
import { updateCheckPhase, useUpdateCheck, useUpdaterState, type UpdaterState } from "@/lib/updater";
import { productName } from "../lib/brand";
import { cloudColor } from "@/lib/cloud-look";
import { cn } from "@/lib/cn";
import { meterPercent, resetLine } from "@/lib/usage-meter";
import type { CloudPlanSnapshot } from "../../electron/cloud-account.mjs";
import { activeLocale, t } from "@/lib/i18n";
import { showToast } from "@/lib/toast";
import { HELP_CENTER_URL, PHONE_APP_LINKS_AVAILABLE, appVersion, openExternalLink } from "@/lib/app-links";
import { pinyin } from "pinyin-pro";
import { useOtherServerName } from "@/lib/other-server";
import { profileForSession, readSessionState, type SessionState } from "@/lib/session";
import {
  cloudPhoneDestination,
  connectPhoneEntry,
  currentPhonePairingTarget,
  loadPhonePairingAccess,
  phoneDestinations,
  phonePairingSettingsAction,
  type CloudPhoneDestination,
  type ConnectPhoneEntry,
  type PhoneDestination,
  type PhonePairingAccess,
} from "@/lib/phone-pairing";

const CJK = /[\u3400-\u9fff]/;

/** One letter for a Latin word; up to two pinyin initials for a Chinese one, so 梦游 shows MS. */
function wordInitials(word: string): string {
  if (!CJK.test(word)) return word[0]!.toUpperCase();
  try {
    const letters = pinyin(word, { pattern: "first", type: "array" }) as string[];
    return letters.join("").replace(/[^a-z]/gi, "").slice(0, 2).toUpperCase();
  } catch {
    return word[0]!.toUpperCase();
  }
}

export function profileInitials(profile?: { name?: string; email?: string }): string {
  const name = profile?.name?.trim();
  if (name) {
    return name
      .split(/\s+/)
      .slice(0, 2)
      .map(wordInitials)
      .join("")
      .slice(0, 2);
  }
  const email = profile?.email?.trim();
  return email ? email[0]!.toUpperCase() : "?";
}

export function profileLabel(profile?: { name?: string; email?: string }): string {
  return profile?.name?.trim() || profile?.email?.trim() || t("sidebar.profile.you");
}

/**
 * The account entry's own avatar. A real Cloud photo always wins; with no photo the MengBot mascot stands in, because
 * initials were only ever standing in for a missing picture — and someone with neither a name nor an address ("?") has
 * no identity for a mark to stand for either.
 */
function AccountEntryAvatar({
  size,
  initials,
  avatarUrl,
  fallback,
  fontSize,
  className,
}: {
  size: number;
  initials: string;
  avatarUrl?: string;
  fallback?: ReactNode;
  fontSize?: number;
  className?: string;
}) {
  if (!avatarUrl && initials !== "?") return <MengBotMascotAvatar size={size} />;
  return <InitialsAvatar initials={initials} avatarUrl={avatarUrl} size={size} fallback={fallback} fontSize={fontSize} className={className} />;
}

export type UpdatePhase =
  | UpdaterState["status"]
  | "up-to-date"
  // only a self-hosted server's check reports a release it cannot install itself
  | "available"
  // or that it already runs a newer version than this page
  | "reload";

/** Kept for callers that only know "is this up to date": the mapping itself lives in lib/updater.ts. */
export function updatePhase(state: UpdaterState | null, upToDate: boolean): UpdatePhase {
  return updateCheckPhase(state, upToDate ? "up-to-date" : "none");
}

export function updateLabel(phase: UpdatePhase, state: UpdaterState | null): string {
  switch (phase) {
    case "downloading":
      return state?.percent == null
        ? t("sidebar.update.startingDownload")
        : t("sidebar.update.downloading", { percent: Math.round(state.percent) });
    case "preparing":
      return t("sidebar.update.preparing");
    case "downloaded":
      return (
        state?.installMode === "handoff"
          ? t("sidebar.update.readyInstall", { app: productName(), version: state?.version ?? "" })
          : t("sidebar.update.ready", { app: productName(), version: state?.version ?? "" })
      ).replace("  ", " ");
    case "installing":
      return (
        state?.message ||
        (state?.installMode === "handoff"
          ? t("sidebar.update.openingTerminal")
          : t("sidebar.update.installing"))
      );
    case "checking":
      return t("sidebar.update.checking");
    case "handed-off":
      return t("sidebar.update.handedOff");
    case "error":
      return state?.message?.trim() || t("sidebar.update.failed");
    case "up-to-date":
      return t("sidebar.update.upToDate");
    default:
      return t("sidebar.update.check");
  }
}

export function updateBusy(phase: UpdatePhase, pending = false): boolean {
  return pending || phase === "checking" || phase === "downloading" || phase === "preparing" || phase === "installing";
}

function UpdateIcon({ phase, pending, size = 18 }: { phase: UpdatePhase; pending: boolean; size?: number }) {
  if (updateBusy(phase, pending)) return <Loader2 size={size} className="animate-spin" />;
  if (phase === "up-to-date") return <Check size={size} />;
  if (phase === "downloaded") return <ArrowDownToLine size={size} />;
  return <RefreshCw size={size} />;
}

export function updateHasButton(phase: UpdatePhase): boolean {
  return phase === "downloading" || phase === "preparing" || phase === "downloaded" || phase === "installing";
}

export function updateNoteworthy(phase: UpdatePhase, pending = false): boolean {
  return pending || (phase !== "idle" && phase !== "up-to-date" && phase !== "checking");
}

interface UpdateEntry {
  item: SidebarMenuItem;
  phase: UpdatePhase;
  pending: boolean;
  label: string;
  source?: "desktop" | "server";
  installMode?: string;
}

/** The update a Simple account menu raises to its top row: one waiting to be installed, or one that failed. */
export function simpleUpdateTop(entry: Pick<UpdateEntry, "phase" | "source" | "installMode"> | null): { label: string; action: string } | null {
  const ready = () => t("sidebar.update.readyShort");
  if (entry?.source === "desktop") {
    if (entry.phase === "downloaded") return { label: ready(), action: t(entry.installMode === "handoff" ? "sidebar.update.installAction" : "sidebar.update.restartAction") };
    if (entry.phase === "error") return { label: t("sidebar.update.failedShort"), action: t("sidebar.update.retryAction") };
  }
  if (entry?.source === "server") {
    if (entry.phase === "available") return { label: ready(), action: t("sidebar.update.installAction") };
    if (entry.phase === "reload") return { label: ready(), action: t("sidebar.update.restartAction") };
  }
  return null;
}

/** The desktop app's own update row. It shares one state machine with the Settings row (lib/updater.ts), so a click
 * reads as checking at once and the result it ends with — up to date, a version to restart into, or a failure with a
 * retry — stays put instead of vanishing after a moment. */
// One quiet check per app session: the account menu should open already saying "you're up to date", not offer a
// button that has to be clicked first.
let updateAutoChecked = false;

export function useUpdateItem(): UpdateEntry | null {
  const update = useUpdateCheck(useUpdaterState());
  const autoPhase = update?.phase ?? "idle";
  useEffect(() => {
    if (updateAutoChecked || !update || autoPhase !== "idle") return;
    updateAutoChecked = true;
    update.check();
  }, [update, autoPhase]);
  if (!update) return null;
  const { state, phase: shared } = update;
  const phase: UpdatePhase = shared;
  const label = phase === "error"
    ? update.failure?.trim() || t("sidebar.update.failed")
    : updateLabel(phase, state);
  const pending = update.waiting;
  return {
    phase,
    pending,
    label,
    source: "desktop",
    installMode: state.installMode,
    item: {
      key: "update",
      label,
      // A finished check names the build it is current with, so the row answers "already latest?" without a click.
      ...(phase === "up-to-date" && appVersion() ? { subtitle: "v" + appVersion() } : {}),
      icon: <UpdateIcon phase={phase} pending={pending} />,
      disabled: updateBusy(phase, pending) || !update.canRetry,
      keepOpen: true,
      attention: phase === "downloaded" || phase === "error",
      attentionTone: phase === "error" ? "danger" : "accent",
      onSelect: () => {
        if (phase === "downloaded") return update.install();
        if (update.canRetry) update.check();
      },
    },
  };
}

/** Without the packaged app's updater the server cannot replace itself, so the row says whether a newer release exists and how to install it. */
export function useServerUpdateItem(enabled: boolean): UpdateEntry | null {
  const [phase, setPhase] = useState<ServerUpdatePhase>("idle");
  const [check, setCheck] = useState<ServerUpdateCheck | null>(null);
  const otherServer = useOtherServerName(enabled);

  useEffect(() => {
    if (phase !== "up-to-date") return;
    const timer = setTimeout(() => setPhase("idle"), 3000);
    return () => clearTimeout(timer);
  }, [phase]);

  if (!enabled) return null;
  const row = serverUpdateRow(phase, check, appVersion(), otherServer);
  return {
    phase,
    pending: false,
    label: row.label,
    source: "server",
    item: {
      key: "update",
      label: row.label,
      subtitle: row.subtitle,
      icon: <UpdateIcon phase={phase} pending={false} />,
      disabled: phase === "checking",
      keepOpen: true,
      attention: phase === "available" || phase === "reload" || phase === "error",
      attentionTone: phase === "error" ? "danger" : "accent",
      onSelect: () => {
        if (phase === "available" && check?.releaseUrl) return void openExternalLink(check.releaseUrl);
        if (phase === "reload") return window.location.reload();
        setPhase("checking");
        void api<ServerUpdateCheck>("/api/updates/check", { timeoutMs: 20_000 })
          .then((next) => {
            setCheck(next);
            setPhase(serverCheckPhase(next));
          })
          .catch(() => setPhase("error"));
      },
    },
  };
}

function useConnectPhoneEntry(cloudHome: boolean): ConnectPhoneEntry | null {
  const target = currentPhonePairingTarget(cloudHome);
  const [access, setAccess] = useState<PhonePairingAccess | null>(null);
  useEffect(() => {
    if (target === "computer") return;
    let alive = true;
    void loadPhonePairingAccess().then((next) => {
      if (alive) setAccess(next);
    });
    return () => {
      alive = false;
    };
  }, [target]);
  return connectPhoneEntry(target, access);
}

export function useCloudPhoneDestination(enabled: boolean): { cloud: CloudPhoneDestination; bridge?: CloudAccountBridge } {
  const bridge = enabled && !window.ogb?.remoteClient?.active ? window.ogb?.cloudAccount : undefined;
  const [account, setAccount] = useState<CloudAccountState | null>(null);
  useEffect(() => {
    if (!bridge) return;
    let active = true, updated = false;
    const unsubscribe = bridge.onState((next) => { updated = true; if (active) setAccount(next); });
    void bridge.state().then((next) => { if (active && !updated) setAccount(next); }).catch(() => {});
    return () => { active = false; unsubscribe(); };
  }, [bridge]);
  return bridge ? { cloud: cloudPhoneDestination(account), bridge } : { cloud: null };
}

export function selectPhoneDestination(destination: PhoneDestination, { bridge, dispatch }: { bridge?: Pick<CloudAccountBridge, "connectHomeForPhone">; dispatch: (action: Action) => void }): void {
  if (destination.id !== "cloud" || !bridge) {
    dispatch(phonePairingSettingsAction());
    return;
  }
  void bridge.connectHomeForPhone().catch(() => dispatch({ type: "toggleAppSettings", open: true, section: "cloudAccount" }));
}

export function phoneMenuItems({
  destinations,
  connected,
  onConnect,
  onGetApp,
  appsAvailable = PHONE_APP_LINKS_AVAILABLE,
}: {
  destinations: PhoneDestination[];
  connected: boolean;
  onConnect: (destination: PhoneDestination) => void;
  onGetApp: () => void;
  /** A configured store link or APK; without one the row would open an empty sheet, so it stays out. */
  appsAvailable?: boolean;
}): SidebarMenuItem[] {
  return [
    ...destinations.map((destination) => ({
      key: destination.id === "cloud" ? "connect-phone-cloud" : "connect-phone",
      label: t("sidebar.menu.connectPhone"),
      subtitle: destination.team ? t("sidebar.menu.connectPhone.team", { team: destination.team }) : t(destination.subtitleKey),
      ...(destination.noteKey ? { note: t(destination.noteKey) } : {}),
      icon: <Smartphone size={18} />,
      trailing:
        destination.id === "here" && destination.target === "computer" && connected ? (
          <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-success" />
        ) : undefined,
      onSelect: () => onConnect(destination),
    } satisfies SidebarMenuItem)),
    ...(appsAvailable ? [{
      key: "phone-app",
      label: t("sidebar.menu.getPhoneApp"),
      icon: <Download size={18} />,
      onSelect: onGetApp,
    }] : []),
  ];
}

export function toolMenuItems({ activeView, automationsNeedYou, onAutomations, onCanvasWorkflow, onTeamMap, onFiles, archived }: {
  activeView: string;
  automationsNeedYou: boolean;
  onAutomations: () => void;
  onCanvasWorkflow: () => void;
  onTeamMap: () => void;
  /** set once My Cloud's files are ready to open */
  onFiles?: () => void;
  archived?: ArchivedBots;
}): SidebarMenuItem[] {
  return [
    { key: "automations", label: t("sidebar.nav.automations"), icon: <Zap size={16} />, active: activeView === "routines", attention: automationsNeedYou, onSelect: onAutomations },
    { key: "canvas-workflow", label: t("sidebar.nav.canvasWorkflow"), icon: <Workflow size={16} />, active: activeView === "canvas-workflow", onSelect: onCanvasWorkflow },
    { key: "team-map", label: t("sidebar.nav.teamMap"), icon: <UsersRound size={16} />, active: activeView === "team-map", onSelect: onTeamMap },
    ...(onFiles ? [{ key: "files", label: t("sidebar.nav.files"), icon: <FolderOpen size={16} />, active: activeView === "files", onSelect: onFiles }] : []),
    ...(archived?.count ? [{ key: "archived", label: t("sidebar.archived.title"), icon: <Archive size={16} />, value: String(archived.count), onSelect: archived.open }] : []),
  ];
}

/** The account button's name: the person, then whatever its dot is raised for, then the move to My Cloud while it goes.
 * A failing move and automations that need the person share one segment. */
export function accountLabel(name: string, { automationsNeedYou, update, move = null }: { automationsNeedYou: boolean; update: string | null; move?: AccountMoveKind | null }): string {
  const needsYou = move === "failed"
    ? t(automationsNeedYou ? "sidebar.account.moveAndAutomationsNeedYou" : "sidebar.account.moveNeedsYou")
    : automationsNeedYou ? t("sidebar.account.automationsNeedYou") : "";
  return [name, needsYou, move === "sending" ? t("sidebar.account.moving") : "", update ?? ""].filter(Boolean).join(" · ");
}

export type AccountDot = "danger" | "accent";
const DOT_COLOR: Record<AccountDot, string> = { danger: "bg-danger", accent: "bg-accent" };

/** The avatar's dot: red while automations, a failed update or the failing move to My Cloud need the person, the accent
 * for an update; none for the move on its way or done (what it brought waits in the menu). */
export function accountDot({ automationsNeedYou, update, move }: { automationsNeedYou: boolean; update: "failed" | "news" | null; move: AccountMoveKind | null }): AccountDot | null {
  if (automationsNeedYou || update === "failed" || move === "failed") return "danger";
  return update ? "accent" : null;
}

/** `besideRail`: the window's rail of places stands beside the page and switches places, so Switch to… isn't offered twice. */
export function placeMenuItems(place: Pick<WorkspacePlace, "bridge" | "current" | "cloudHome" | "onLine" | "openMenu" | "switchable">, { owner, name, onCloudSettings, besideRail = false }: {
  owner: string | null;
  /** A team's name on a team's Cloud. */
  name?: string;
  onCloudSettings: () => void;
  besideRail?: boolean;
}): SidebarMenuItem[] {
  const here = <Check size={15} aria-hidden="true" className="shrink-0 text-ink-secondary" />;
  if (!place.switchable) {
    if (!place.cloudHome && !place.current?.home) return [];
    const subtitle = [place.onLine, owner ? t("sidebar.cloudOwner", { email: owner }) : ""].filter(Boolean).join(" · ");
    return [{ key: "place", label: name || t("cloudSetup.myCloud"), ...(subtitle ? { subtitle } : {}), icon: <Cloud size={16} />, trailing: here, onSelect: onCloudSettings }];
  }
  const current = place.current;
  const icon = cloudColor(current?.color) ? <CloudTile color={current?.color} size={16} />
    : current?.local === false || (place.cloudHome && !current) ? <Cloud size={16} /> : <Laptop size={16} />;
  // This computer's row carries the build it runs, so "which version am I on" needs no second click.
  const localSubtitle = [current?.local && appVersion() ? "v" + appVersion() : "", place.cloudHome && place.onLine ? place.onLine : ""].filter(Boolean).join(" · ");
  return [
    ...(current ? [{ key: "place", label: current.local ? t("rail.thisComputer") : current.name, ...(localSubtitle ? { subtitle: localSubtitle } : {}), icon, trailing: here, onSelect: place.openMenu }] : []),
    ...(besideRail ? [] : [{ key: "switch-place", label: t("sidebar.menu.switchTo"), icon: <ArrowLeftRight size={16} />, onSelect: place.openMenu }]),
  ];
}

export function simplePhoneItems({ connected, onGetApp, appsAvailable = PHONE_APP_LINKS_AVAILABLE }: { connected: boolean; onGetApp: () => void; appsAvailable?: boolean }): SidebarMenuItem[] {
  if (!appsAvailable) return [];
  return [{
    key: "phone-app",
    label: t("sidebar.menu.getPhoneApp"),
    icon: <Smartphone size={18} />,
    trailing: connected ? <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-success" /> : undefined,
    onSelect: onGetApp,
  }];
}

type PlanWindowUse = { available: boolean; usedPercent: number | null; resetsAt: string | null };
export type PlanUsageWindows = { providers: Array<{ ok: boolean; plan: string | null; weekly: PlanWindowUse; fiveHour: PlanWindowUse; extra?: Array<{ label: string; usedPercent: number }> }> };

export interface UsageSummary {
  value: string;
  weekly?: boolean;
  resets?: string;
}

export function resetsIn(at: number | null, now: number): string | undefined {
  if (at === null || !Number.isFinite(at) || at <= now) return undefined;
  const hours = (at - now) / 3_600_000;
  const format = new Intl.RelativeTimeFormat(activeLocale(), { numeric: "auto" });
  return t("sidebar.menu.resets", { when: hours < 24 ? format.format(Math.max(1, Math.round(hours)), "hour") : format.format(Math.round(hours / 24), "day") });
}

export function planUsageSummary(report: PlanUsageWindows | null, now = Date.now()): UsageSummary | null {
  const signedIn = report?.providers.filter((provider) => provider.ok) ?? [];
  for (const window of ["weekly", "fiveHour"] as const) {
    const known = signedIn.map((provider) => provider[window]).filter((entry) => entry.available && entry.usedPercent !== null);
    if (known.length === 0) continue;
    const tightest = known.reduce((most, entry) => (entry.usedPercent! > most.usedPercent! ? entry : most));
    const resets = resetsIn(tightest.resetsAt ? Date.parse(tightest.resetsAt) : null, now);
    return { value: t("sidebar.menu.usageUsed", { percent: Math.round(tightest.usedPercent!) }), weekly: window === "weekly", ...(resets ? { resets } : {}) };
  }
  const budgets = signedIn.flatMap((provider) => provider.extra?.filter((extra) => extra.label === "Monthly spend") ?? []);
  return budgets.length ? { value: t("sidebar.menu.usageUsed", { percent: Math.round(Math.max(...budgets.map((budget) => budget.usedPercent))) }) } : null;
}

export function cloudUsageSummary(plan: CloudPlanSnapshot | null): UsageSummary | null {
  if (plan?.status !== "paid") return null;
  const usage = plan.usage;
  if (usage?.meters.length) return { value: t("sidebar.menu.usageUsed", { percent: Math.max(...usage.meters.map(meterPercent)) }), resets: resetLine(usage) };
  return null;
}

function usePlanUsageSummary(enabled: boolean): UsageSummary | null {
  const [summary, setSummary] = useState<UsageSummary | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void api<PlanUsageWindows>("/api/plan-usage", { background: true })
      .then((report) => { if (alive) setSummary(planUsageSummary(report)); })
      .catch(() => {});
    return () => { alive = false; };
  }, [enabled]);
  return summary;
}

export function profileMenuItems({
  phone,
  usage,
  usageSummary = null,
  update,
  updateTop = null,
  move = [],
  account,
  accounts = [],
  simple,
  onUsage,
  onSettings,
  onShortcuts,
  onAbout,
  onHelp,
  onFeedback,
  onAccount,
}: {
  phone: SidebarMenuItem[];
  usage: boolean;
  usageSummary?: UsageSummary | null;
  update: SidebarMenuItem | null;
  updateTop?: { label: string; action: string } | null;
  /** the move to My Cloud's own rows, first of all (AccountMove) */
  move?: SidebarMenuItem[];
  account: string | null;
  /** who is signed in on this device: the last rows, next to where the menu opens */
  accounts?: SidebarMenuItem[];
  simple?: { tools: SidebarMenuItem[]; places: SidebarMenuItem[] };
  onUsage: () => void;
  onSettings: () => void;
  onShortcuts: () => void;
  onAbout: () => void;
  onHelp: () => void;
  onFeedback: () => void;
  onAccount: () => void;
}): SidebarMenuItem[] {
  const help: SidebarMenuItem[] = [
    ...(HELP_CENTER_URL ? [{ key: "help", label: t("sidebar.menu.help"), icon: <HelpCircle size={18} />, onSelect: onHelp }] : []),
    { key: "feedback", label: t("sidebar.menu.feedback"), icon: <DiscordIcon size={17} />, onSelect: onFeedback },
    {
      key: "shortcuts",
      label: t("sidebar.menu.shortcuts"),
      icon: <Keyboard size={18} />,
      ...(simple ? {} : { trailing: <ShortcutHint id="shortcuts-cheat-sheet" /> }),
      onSelect: onShortcuts,
    },
    { key: "about", label: t("sidebar.menu.about"), icon: <Info size={18} />, separatorBefore: true, onSelect: onAbout },
  ];
  const usageItem: SidebarMenuItem | null = usage ? {
    key: "usage",
    label: usageSummary?.weekly ? t("sidebar.menu.weeklyUsage") : t("settings.section.usage"),
    ...(usageSummary ? { value: usageSummary.value } : {}),
    ...(usageSummary?.resets ? { subtitle: usageSummary.resets } : {}),
    ...(simple ? { chevron: true } : {}),
    icon: <Gauge size={18} />,
    onSelect: onUsage,
  } : null;
  const support: SidebarMenuItem = { key: "support", label: t("sidebar.menu.support"), icon: <LifeBuoy size={18} />, submenu: help, onSelect: () => {} };
  const settings: SidebarMenuItem = { key: "settings", label: t("sidebar.menu.settings"), icon: <SettingsIcon size={18} />, onSelect: onSettings };
  const accountItem: SidebarMenuItem | null = account ? { key: "account", label: account, icon: <CircleUserRound size={18} />, onSelect: onAccount } : null;
  const present = (...items: Array<SidebarMenuItem | null | false>) => items.filter((item): item is SidebarMenuItem => Boolean(item));
  if (!simple) {
    const rest = [...present(usageItem), ...phone, support, settings, ...present(update), ...(accountItem ? [{ ...accountItem, separatorBefore: true }] : []), ...accounts.map((item, index) => (index === 0 ? { ...item, separatorBefore: true } : item))];
    return [...move, ...rest.map((item, index) => (move.length && index === 0 ? { ...item, separatorBefore: true } : item))];
  }
  const raised: SidebarMenuItem | null = update && updateTop ? {
    ...update,
    label: updateTop.label,
    subtitle: undefined,
    attention: false,
    trailing: <span className="flex h-6 shrink-0 items-center rounded-full bg-ink px-2.5 text-[12px] font-medium text-app">{updateTop.action}</span>,
  } : null;
  const groups = [
    move,
    present(raised),
    [...present(usageItem), ...phone, { ...support, submenu: raised ? help : [...help, ...present(update)] }, settings],
    simple.tools,
    [...simple.places, ...present(accountItem)],
    accounts,
  ].filter((group) => group.length > 0);
  return groups.flatMap((group, at) => group.map((item, index) => (at > 0 && index === 0 ? { ...item, separatorBefore: true } : item)));
}

export interface ArchivedBots {
  count: number;
  open: () => void;
}

export interface SimpleAccount {
  place: WorkspacePlace;
  owner: string | null;
  automationsNeedYou: boolean;
  archived?: ArchivedBots;
}

export function useSimpleAccount(place: WorkspacePlace, owner: string | null, archived?: ArchivedBots): SimpleAccount {
  return { place, owner, automationsNeedYou: useAutomationsNeedYou(), archived };
}

/** `circle` is the phone's round avatar button at the top of the bot list. */
export function SidebarProfileMenu({ iconOnly = false, rail = false, circle = false, simple: account }: {
  iconOnly?: boolean; rail?: boolean; circle?: boolean; simple?: SimpleAccount;
} = {}) {
  const { state, dispatch } = useStore();
  const simple = account !== undefined;
  const [menuOpen, setMenuOpen] = useState(false);
  const cloudUsage = cloudUsageSummary(useCloudPlanSnapshot(simple ? usageBridge(state.config?.cloudHome === true) : undefined));
  const engineUsage = usePlanUsageSummary(simple && menuOpen && cloudUsage === null && window.ogb?.remoteClient?.active !== true);
  const phone = useSidebarPhoneStatus();
  const connectPhone = useConnectPhoneEntry(state.config?.cloudHome === true);
  const cloudPhone = useCloudPhoneDestination(connectPhone?.target === "computer");
  const destinations = phoneDestinations(connectPhone, cloudPhone.cloud);
  const desktopUpdate = useUpdateItem();
  const serverUpdate = useServerUpdateItem(!window.ogb?.updater);
  const update = desktopUpdate ?? serverUpdate;
  const [aboutOpen, setAboutOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [phoneAppOpen, setPhoneAppOpen] = useState(false);
  const [mengbotSignOutOpen, setMengbotSignOutOpen] = useState(false);
  const [mengbotSigningOut, setMengbotSigningOut] = useState(false);
  const [mengbotSignOutError, setMengbotSignOutError] = useState<string | null>(null);
  // Frozen when the confirmation opens: main may publish signed-out while the last revocation is still in flight.
  const [mengbotSignOutCopy, setMengbotSignOutCopy] = useState({ unified: false, email: "" });
  const [session, setSession] = useState<SessionState | null>(null);
  const triggerRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let active = true;
    void readSessionState().then((state) => {
      if (active) setSession(state);
    });
    return () => { active = false; };
  }, []);

  const profile = profileForSession(state.config?.profile, session);
  const name = profileLabel(profile);
  // The avatar is the Cloud account's: after a sign-in it is drawn from the account address and saved once.
  useEffect(() => {
    const bridge = window.ogb?.cloudAccount;
    if (!bridge?.state) return;
    let active = true;
    const apply = (account: { status?: string; message?: string; account?: { email?: string } } | null | undefined) => {
      if (!active) return;
      const current = state.config?.profile?.avatarUrl ?? "";
      const ours = current.startsWith("data:image/svg+xml");
      const email = account?.status === "connected" ? account.account?.email : undefined;
      const cloudPicture = account?.status === "connected" ? (account.account as { avatarUrl?: string } | undefined)?.avatarUrl : undefined;
      if (account?.status === "signed-out" && account.message !== "restoring") {
        if (!ours) return;
        void fetch("/api/config", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ profile: { avatarUrl: "" } }) })
          .then((response) => response.ok ? response.json() : null)
          .then((config: { profile?: { avatarUrl?: string } } | null) => {
            if (active) dispatch({ type: "profileSaved", profile: { avatarUrl: config?.profile?.avatarUrl ?? "" } });
          })
          .catch(() => {});
        return;
      }
      if (!email) return;
      const url = cloudPicture || cloudAvatarUrl(email);
      if (current === url) return;
      void fetch("/api/config", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ profile: { avatarUrl: url } }) })
        .then((response) => response.ok ? response.json() : null)
        .then((config: { profile?: { avatarUrl?: string } } | null) => {
          if (active) dispatch({ type: "profileSaved", profile: { avatarUrl: config?.profile?.avatarUrl ?? url } });
        })
        .catch(() => {});
    };
    void bridge.state().then(apply).catch(() => {});
    const off = bridge.onState?.(apply);
    return () => { active = false; if (typeof off === "function") off(); };
  }, [state.config?.profile?.avatarUrl, dispatch]);
  const connectTo = (destination: PhoneDestination) => selectPhoneDestination(destination, { bridge: cloudPhone.bridge, dispatch });
  const remote = window.ogb?.remoteClient?.active === true;
  const besideRail = railShown(usePlaces());
  const filesReady = useCloudFilesReady();
  const cloudAccount = !remote && Boolean(window.ogb?.cloudAccount || (window.ogb?.cloudPlan && state.config?.cloudHome === true));
  const openCloudAccount = () => dispatch({ type: "toggleAppSettings", open: true, section: "cloudAccount" });
  const move = useAccountMove(state.config?.cloudHome === true, { onOpen: openCloudAccount, onPairPhone: () => dispatch(phonePairingSettingsAction()) });
  const accounts = useAccounts();
  // One visible MengBot account: the API authorization is the person's identity unless a Cloud device account is active.
  // Cloud's list stays the only source for Cloud switching; the API state stays the only source for API identity.
  const mengbotState = useMengBotIdentityState();
  const unifiedAccount = !remote && mengbotState.available && window.ogb?.app?.ownPage !== false;
  // Any other place's page or older environment keeps the original Cloud-only presentation even if a bridge exists.
  const api = unifiedAccount ? mengbotState.identity : null;
  const cloudActive = accounts.view?.active ?? null;
  const apiPrimary = api !== null && accounts.loaded && cloudActive === null;
  // Signed out on a local page that has the MengBot account bridge, the one main login starts MengBot authorization.
  const canonicalLogin = unifiedAccount && api === null && mengbotState.confirmed && accounts.loaded && cloudActive === null;
  const loginChecking = unifiedAccount && api === null && !mengbotState.loaded && accounts.loaded && cloudActive === null;
  // Older environments without that bridge keep the original Cloud row: Cloud's direct sign-in while signed out, else settings.
  const accountRow = accounts.view && !accounts.view.active
    ? () => void cloudSignIn({ begin: window.ogb?.cloudAccount?.begin, openExternal: openExternalLink })
    : openCloudAccount;
  const startMengbotSignIn = () => {
    const bridge = window.ogb?.mengbotAccount;
    if (!unifiedAccount || typeof bridge?.connect !== "function") return;
    void Promise.resolve().then(() => bridge.connect()).then((result) => {
      if (result?.status !== "error") return;
      const said = result.code === "keyring_unavailable" ? t("mengbotAccount.keyring") : result.message || t("mengbotAccount.errorBody");
      showToast(said, { tone: "info" });
    }).catch(() => showToast(t("accounts.failed"), { tone: "info" }));
  };
  const requestMengbotSignOut = () => {
    setMengbotSignOutCopy({ unified: api !== null, email: cloudActive?.email ?? "" });
    setMengbotSignOutError(null);
    setMengbotSignOutOpen(true);
  };
  const cancelMengbotSignOut = () => { if (!mengbotSigningOut) { setMengbotSignOutOpen(false); setMengbotSignOutError(null); } };
  // Both grants are asked to sign out independently: a Cloud refusal/rejection cannot skip the API sign-out, and a
  // rejected API sign-out keeps the failure visible instead of closing as if it succeeded.
  const confirmMengbotSignOut = async () => {
    if (mengbotSigningOut) return;
    setMengbotSigningOut(true);
    setMengbotSignOutError(null);
    const activeId = accounts.view?.active?.id;
    const cloudBridge = window.ogb?.accounts;
    const outcome = await signOutMengBotAccount({
      api: window.ogb?.mengbotAccount,
      ...(activeId && cloudBridge ? { cloud: () => cloudBridge.signOut(activeId) } : {}),
    });
    setMengbotSigningOut(false);
    if (outcome.cloud.result) accounts.syncView(outcome.cloud.result.view);
    const problem = signOutProblem(outcome);
    if (problem) { setMengbotSignOutError(problem); return; }
    setMengbotSignOutOpen(false);
    showToast(signOutSuccessToast(outcome));
  };
  const authItems = accountMenuItems({
    ...accounts,
    mengbot: api,
    onMengbot: openCloudAccount,
    ...(unifiedAccount ? { onSignOutMengbot: requestMengbotSignOut } : {}),
  });
  // A connected API account never shows a second Cloud sign-in. Without it, a canonical local login is named for
  // MengBot; while its bridge is still being read no login row is shown rather than falling back to the Cloud browser.
  const accountEntry = canonicalLogin
    ? t("mengbotAccount.signIn")
    : apiPrimary || loginChecking || (api !== null && !accounts.loaded)
      ? null
      : cloudAccount ? cloudRowLabel(accounts.view) : null;
  const items = profileMenuItems({
    phone: simple
      ? simplePhoneItems({ connected: phone.kind === "connected", onGetApp: () => setPhoneAppOpen(true) })
      : phoneMenuItems({
        destinations,
        connected: phone.kind === "connected",
        onConnect: connectTo,
        onGetApp: () => setPhoneAppOpen(true),
      }),
    usage: !remote,
    usageSummary: cloudUsage ?? engineUsage,
    update: update?.item ?? null,
    updateTop: simple ? simpleUpdateTop(update) : null,
    move: move.items,
    account: accountEntry,
    accounts: authItems,
    ...(account ? { simple: {
      tools: toolMenuItems({
        activeView: state.activeView,
        automationsNeedYou: account.automationsNeedYou,
        onAutomations: () => dispatch({ type: "showRoutines", view: "list" }),
        onCanvasWorkflow: () => dispatch({ type: "showCanvasWorkflow" }),
        onTeamMap: () => dispatch({ type: "showTeamMap" }),
        onFiles: filesReady ? () => dispatch({ type: "showFiles" }) : undefined,
        archived: account.archived,
      }),
      places: placeMenuItems(account.place, { owner: account.owner, name: state.config?.team?.name, besideRail, onCloudSettings: openCloudAccount }),
    } } : {}),
    onUsage: () => dispatch({ type: "toggleAppSettings", open: true, section: "usage" }),
    onSettings: () => dispatch({ type: "toggleAppSettings" }),
    onShortcuts: () => {
      triggerRef.current?.closest("button")?.focus();
      dispatch({ type: "toggleShortcuts", open: true });
    },
    onAbout: () => setAboutOpen(true),
    onHelp: () => void openExternalLink(HELP_CENTER_URL),
    onFeedback: () => setFeedbackOpen(true),
    onAccount: canonicalLogin ? startMengbotSignIn : accountRow,
  });
  // A check in flight is not news: the row says "Checking…" where it is open, and the dot is for a result to act on.
  const noteworthy = update && updateNoteworthy(update.phase) && !updateHasButton(update.phase);
  const needsYou = account?.automationsNeedYou === true;
  // The API account has its own email and no Cloud profile picture: use the email's initial rather than borrowing a
  // local or previous Cloud person's name/avatar. Once Cloud is active, or API disconnects, the old display returns.
  const showingApi = api !== null && apiPrimary;
  const displayName = showingApi ? (api.email ?? t("mengbotAccount.title")) : name;
  const avatarUrl = showingApi ? undefined : profile?.avatarUrl;
  const initials = profileInitials(showingApi ? (api.email ? { email: api.email } : { name: t("mengbotAccount.title") }) : profile);
  const nameless = simple && initials === "?" ? <UserRound size={18} strokeWidth={1.75} aria-hidden /> : undefined;
  const label = accountLabel(showingApi ? `${displayName} · ${t("accounts.mengbotConnected")}` : name, { automationsNeedYou: needsYou, update: simple && noteworthy && update ? update.label : null, move: move.kind });
  const dot = accountDot({ automationsNeedYou: needsYou, update: noteworthy ? (update.phase === "error" ? "failed" : "news") : null, move: move.kind });
  // Advanced's full row has its own update badge: its avatar's dot is the move's alone.
  const moveDot = accountDot({ automationsNeedYou: false, update: null, move: move.kind });

  return (
    <>
      <SidebarPopoverMenu
        items={items}
        ariaLabel={showingApi ? label : name}
        onOpenChange={simple ? setMenuOpen : undefined}
        triggerClassName={iconOnly ? cn("shrink-0", circle ? "rounded-full" : "rounded-xl") : "w-full"}
        triggerTitle={iconOnly || simple ? label : undefined}
        triggerLabel={label}
        triggerTour={account?.place.switchable ? "server-switcher" : undefined}
        renderTrigger={({ open }) => simple ? (
          // One full-width row: avatar, then the person's name — a big target wherever the thumb lands.
          <span
            ref={triggerRef}
            data-sidebar-account=""
            data-account-identity={showingApi ? "mengbot-api" : "default"}
            className={cn(
              "flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-2 text-left transition-colors",
              open ? "bg-raised" : "hover:bg-raised/50",
            )}
          >
            <span className="relative flex shrink-0 items-center justify-center">
              <AccountEntryAvatar initials={initials} avatarUrl={avatarUrl} size={30} fallback={nameless} fontSize={13} className="ring-1 ring-inset ring-ink/[0.04]" />
              {dot && <span aria-hidden data-account-dot={dot} className={cn("absolute -right-0.5 -top-0.5 size-2.5 rounded-full ring-2 ring-panel", DOT_COLOR[dot])} />}
            </span>
            {showingApi ? (
              <span className="flex min-w-0 flex-1 flex-col text-left">
                <span className="truncate text-[13px] font-medium leading-[18px] text-ink">{displayName}</span>
                <span data-account-status="mengbot-api" className="truncate text-[11px] leading-4 text-success">{t("accounts.mengbotConnected")}</span>
              </span>
            ) : (
              <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">{name}</span>
            )}
          </span>
        ) : iconOnly ? (
          <span
            ref={triggerRef}
            data-account-identity={showingApi ? "mengbot-api" : "default"}
            className={cn(
              "relative flex items-center justify-center rounded-xl transition-colors",
              rail ? "size-10" : "size-[46px]",
              circle && "size-10 rounded-full border border-hairline bg-card",
              open ? "bg-raised" : "hover:bg-raised/50",
            )}
          >
            <AccountEntryAvatar initials={initials} avatarUrl={avatarUrl} size={rail ? 30 : circle ? 26 : 28} />
            {showingApi && <span aria-hidden="true" data-account-status="mengbot-api" className="absolute -bottom-0.5 -end-0.5 grid size-3.5 place-items-center rounded-full bg-success text-app ring-2 ring-app"><Check size={9} strokeWidth={3} /></span>}
            {dot && <span aria-hidden data-account-dot={dot} className={cn("absolute end-1 top-1 size-2.5 rounded-full ring-2 ring-app", DOT_COLOR[dot])} />}
          </span>
        ) : (
          <span
            ref={triggerRef}
            data-account-identity={showingApi ? "mengbot-api" : "default"}
            className={cn(
              "flex min-h-[46px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors",
              open ? "bg-raised" : "hover:bg-raised/50",
            )}
          >
            <span className="relative flex shrink-0">
              <AccountEntryAvatar initials={initials} avatarUrl={avatarUrl} size={28} />
              {moveDot && <span aria-hidden data-account-dot={moveDot} className={cn("absolute -right-0.5 -top-0.5 size-2 rounded-full ring-2 ring-app", DOT_COLOR[moveDot])} />}
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-[14px] font-medium leading-5 text-ink">{displayName}</span>
              {showingApi && <span data-account-status="mengbot-api" className="truncate text-[12px] leading-4 text-success">{t("accounts.mengbotConnected")}</span>}
              <AccountMoveStatus kind={move.kind} place={move.place} />
            </span>
            {noteworthy && (
              <span
                title={update.label}
                aria-label={update.label}
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center rounded-full",
                  update.phase === "error" ? "bg-danger/15 text-danger" : "bg-accent/15 text-accent",
                )}
              >
                <UpdateIcon phase={update.phase} pending={update.pending} size={14} />
              </span>
            )}
          </span>
        )}
      />
      <AboutDialog open={aboutOpen} onClose={() => setAboutOpen(false)} />
      <FeedbackDialog open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
      {accounts.sheet && <AccountsSheet adding={accounts.sheet.email} note={accounts.sheet.note} onClose={accounts.closeSheet} />}
      <ConfirmDialog
        open={accounts.pendingSignOut !== null}
        title={t("accounts.signOutTitle")}
        body={t("accounts.signOutBody", { email: accounts.pendingSignOut?.email ?? "" })}
        confirmLabel={t("accounts.signOutConfirm")}
        cancelLabel={t("common.cancel")}
        onCancel={accounts.cancelSignOut}
        onConfirm={accounts.confirmSignOut}
      />
      <ConfirmDialog
        open={mengbotSignOutOpen}
        title={mengbotSignOutCopy.unified ? t("accounts.signOutMengbotTitle") : t("accounts.signOutTitle", { name: mengbotSignOutCopy.email })}
        body={<>
          {mengbotSignOutCopy.unified ? t("accounts.signOutMengbotBody") : t("accounts.signOutBody", { email: mengbotSignOutCopy.email })}
          {mengbotSignOutError && <span role="alert" data-account-signout-error className="mt-2 block font-medium text-danger">{mengbotSignOutError}</span>}
        </>}
        confirmLabel={t("accounts.signOutConfirm")}
        cancelLabel={t("common.cancel")}
        pending={mengbotSigningOut}
        onCancel={cancelMengbotSignOut}
        onConfirm={() => void confirmMengbotSignOut()}
      />
      {phoneAppOpen && <PhoneAppDialog
        open
        onClose={() => setPhoneAppOpen(false)}
        connect={destinations.map((destination) => ({
          key: destination.id,
          subtitle: destination.team ? t("sidebar.menu.connectPhone.team", { team: destination.team }) : t(destination.subtitleKey),
          onSelect: () => connectTo(destination),
        }))}
      />}
    </>
  );
}
