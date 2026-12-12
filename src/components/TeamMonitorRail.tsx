import { Activity, ArrowUpRight, Bell, BellOff, ChevronRight, Monitor, PanelRightClose, PanelRightOpen, Users } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type { Bot } from "@/state/store";
import { openThread, useStore } from "@/state/store";
import { useShowThreads } from "@/lib/thread-preferences";
import { entriesForFilter, eventsWithin, MONITOR_EVENT_MAX, MONITOR_EVENT_WINDOWS, monitorEventsFrom, pushMonitorEvent, withoutMuted, type MonitorEvent } from "@/lib/monitor-events";
import { failedBotIdsFrom, monitorCounts, monitorEntries, pinFirst, type MonitorEntry, type MonitorState } from "@/lib/monitor-center";
import { setBotMuted, setBotPinned, useMutedBots, usePinnedBots } from "@/lib/monitor-preferences";
import { requestApprovalJump } from "@/lib/approval-jump";
import { entriesAtSample, sampleAt, sampleIfDue, type TimelineSample } from "@/lib/monitor-timeline";
import { useTurnLive } from "@/state/turn-status";
import { turnNowPhrases } from "@/lib/live-activity";
import { computerForBot, type ShownFrame } from "@/lib/map-computers";
import type { MapComputer } from "../../shared/map-computer";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";

/** One delegated agent: the state the board sorted it by, what it says it is doing, and how long that has held. */
function MonitorRow({ bot, entry, computers, frames, muted, pinned, waitingOn, onOpenThread, onToggleMute, onMenu, focused, onFocus, onOpenChat }: {
  bot: Bot;
  entry: MonitorEntry;
  computers: readonly MapComputer[];
  frames: Readonly<Record<string, ShownFrame>>;
  muted: boolean;
  pinned: boolean;
  /** Every thread this agent is waiting on the person for; the first one shows, the rest fold behind +N. */
  waitingOn?: Array<{ threadId: string; title: string; unread: boolean }>;
  onOpenThread?: (threadId: string) => void;
  onToggleMute: () => void;
  onMenu: (x: number, y: number) => void;
  focused: boolean;
  onFocus: () => void;
  onOpenChat: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const live = useTurnLive(bot.threadId);
  const phrase = turnNowPhrases(live.status)?.phrases?.[0] ?? "";
  const running = Boolean(live.status) && !live.ended;
  const finished = Boolean(live.turnId) && live.ended;
  const computer = computerForBot(computers, bot.id);
  const frame = computer ? frames[computer.id] : undefined;
  const held = heldLabel(entry.heldMs);
  const tone = entry.state === "failed" ? "text-danger"
    : entry.state === "waiting" ? "text-amber-600"
      : entry.state === "busy" ? "text-success"
        : "text-ink-tertiary";
  return <button
    type="button"
    onClick={() => { if (waitingOn && waitingOn.length > 1) { setExpanded((value) => !value); return; } onFocus(); }}
    onContextMenu={(event) => { event.preventDefault(); onMenu(event.clientX, event.clientY); }}
    data-monitor-bot={bot.id}
    data-monitor-pinned={pinned ? "on" : undefined}
    data-monitor-state={entry.state}
    aria-pressed={focused}
    className={cn(
      "group w-full rounded-xl border p-2.5 text-left transition-colors",
      focused ? "border-accent/50 bg-accent/5" : "border-hairline/50 bg-panel hover:bg-control/60",
    )}
  >
    <div className="flex items-center gap-2">
      <span className="relative flex size-7 shrink-0 items-center justify-center rounded-full bg-raised text-[12px] font-medium text-ink" style={bot.avatarUrl ? undefined : { background: bot.color }}>
        {bot.avatarUrl ? <img src={bot.avatarUrl} alt="" className="size-7 rounded-full object-cover" /> : bot.name.slice(0, 1)}
        <span aria-hidden data-monitor-dot className={cn("absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-2 border-panel", stateTone(entry.state))} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-1.5">
          <span className="truncate text-[12.5px] font-medium text-ink">{bot.name}</span>
          <span className={cn("shrink-0 text-[10.5px]", tone)}>{stateLabel(entry.state)}</span>
          {held && <span data-monitor-held className="shrink-0 text-[10px] tabular-nums text-ink-tertiary">{held}</span>}
        </span>
        {waitingOn && waitingOn.length > 0
          ? <span className="mt-0.5 flex items-center gap-1 text-[11px] text-amber-600">
            {waitingOn[0]!.unread && <i aria-hidden className="size-1.5 shrink-0 rounded-full bg-accent" />}
            <span className="shrink-0">{t("monitor.waiting")}</span>
            <span data-monitor-waiting-on className="truncate text-ink-secondary">{waitingOn[0]!.title}</span>
            {waitingOn.length > 1 && <span data-monitor-more className="shrink-0 rounded bg-amber-500/15 px-1 text-[10px] font-medium">+{waitingOn.length - 1}</span>}
          </span>
          : <span className="mt-0.5 block truncate text-[11px] text-ink-secondary">{phrase || (running ? t("canvas.edge.running") : finished ? t("notifications.status.done") : t("botPanel.screen.idle"))}</span>}
        {expanded && waitingOn && waitingOn.length > 1 && (
          <span data-monitor-waiting-more className="mt-1 block space-y-0.5 border-l border-amber-500/40 ps-2">
            {waitingOn.slice(1, 5).map((task) => (
              <span key={task.threadId} role="button" tabIndex={-1} data-monitor-thread={task.threadId}
                onClick={(event) => { event.stopPropagation(); onOpenThread?.(task.threadId); }}
                className="flex items-center gap-1 truncate rounded px-1 text-[10.5px] text-ink-secondary hover:bg-raised">
                {task.unread && <i aria-hidden className="size-1.5 shrink-0 rounded-full bg-accent" />}
                <span className="truncate">{task.title}</span>
              </span>
            ))}
          </span>
        )}
      </span>
      {frame
        ? <img src={frame.url} alt="" className="h-9 w-16 shrink-0 rounded-md border border-hairline/40 object-cover" />
        : computer ? <span className="flex h-9 w-16 shrink-0 items-center justify-center rounded-md border border-hairline/40 text-ink-tertiary"><Monitor size={13} /></span> : null}
      <span
        role="button"
        tabIndex={-1}
        data-monitor-mute={muted ? "on" : "off"}
        aria-label={t(muted ? "monitor.unmute" : "monitor.mute", { name: bot.name })}
        title={t(muted ? "monitor.unmute" : "monitor.mute", { name: bot.name })}
        onClick={(event) => { event.stopPropagation(); onToggleMute(); }}
        className={cn("flex size-6 shrink-0 items-center justify-center rounded-md hover:bg-raised hover:text-ink",
          muted ? "text-amber-600" : "text-ink-tertiary")}
      >{muted ? <BellOff size={12} /> : <Bell size={12} />}</span>
      <span
        role="button"
        tabIndex={-1}
        data-monitor-open-chat=""
        aria-label={t("canvas.openBotChat", { name: bot.name })}
        title={t("canvas.openBotChat", { name: bot.name })}
        onClick={(event) => { event.stopPropagation(); onOpenChat(); }}
        className="flex size-6 shrink-0 items-center justify-center rounded-md text-ink-tertiary hover:bg-raised hover:text-ink"
      ><ArrowUpRight size={12} /></span>
    </div>
  </button>;
}


const menuItem = "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-ink hover:bg-menu-hover";

/** How long a state has held, short enough for a row: 4m12s, 2h05m. */
function heldLabel(ms: number): string {
  if (!ms) return "";
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "<1m";
  if (minutes < 60) return minutes + "m";
  const hours = Math.floor(minutes / 60);
  return hours + "h" + String(minutes % 60).padStart(2, "0") + "m";
}

function stateLabel(state: MonitorState): string {
  return t(state === "busy" ? "canvas.edge.running" : (`monitor.${state}` as Parameters<typeof t>[0]));
}

function stateTone(state: MonitorState): string {
  if (state === "failed") return "bg-danger";
  if (state === "waiting") return "bg-amber-500";
  if (state === "busy") return "bg-success animate-pulse";
  if (state === "stalled") return "bg-amber-400";
  if (state === "offline") return "bg-ink-tertiary/40";
  return "bg-ink-tertiary/50";
}

/** The three blocks of the monitoring board: the counts, whoever is waiting on a person, then everyone else. */
export function TeamMonitorRail({ open, botIds, bots, computers, frames, onOpen, onClose, onFocus, onOpenChat }: {
  open: boolean;
  /** The agents the last message went to; empty until something was sent. */
  botIds: readonly string[];
  bots: readonly Bot[];
  computers: readonly MapComputer[];
  frames: Readonly<Record<string, ShownFrame>>;
  onOpen: () => void;
  onClose: () => void;
  onFocus: (botId: string) => void;
  /** Where a row's arrow goes: the agent's own conversation. */
  onOpenChat: (bot: Bot) => void;
}) {
  const { state, dispatch } = useStore();
  const showThreads = useShowThreads();
  const agents = botIds.map((id) => bots.find((bot) => bot.id === id)).filter((bot): bot is Bot => Boolean(bot));
  const rows = agents.length > 0 ? agents : bots;
  const muted = useMutedBots();
  const pinned = usePinnedBots();
  const [menu, setMenu] = useState<{ botId: string; x: number; y: number } | null>(null);
  const [filter, setFilter] = useState<MonitorState | "all">("all");
  const [windowMs, setWindowMs] = useState<number>(MONITOR_EVENT_WINDOWS[1]);
  const [events, setEvents] = useState<MonitorEvent[]>([]);
  const [timeline, setTimeline] = useState<TimelineSample[]>([]);
  const [scrubAt, setScrubAt] = useState<number | null>(null);
  const seen = useRef(new Map<string, MonitorEntry>());
  const seq = useRef(0);
  const failedBotIds = failedBotIdsFrom(state.routineRuns ?? [], [...(state.routines ?? []), ...(state.webhooks ?? [])]);
  const allEntries = monitorEntries({ bots: rows, failedBotIds });
  // Muted agents stay out of the counts, the list and the badge; clearing the mute brings them back.
  const entries = pinFirst(withoutMuted(allEntries, muted), pinned);
  // Dragging back through the history shows the board as it stood then; the event list stays live.
  const scrubbed = scrubAt === null ? null : sampleAt(timeline, scrubAt);
  const board = scrubbed ? entriesAtSample(entries, scrubbed) : entries;
  const counts = monitorCounts(board);
  const running = counts.busy + counts.stalled;
  const shown = entriesForFilter(board, filter);
  const waiting = shown.filter((entry) => entry.state === "waiting" || entry.state === "failed");
  const others = shown.filter((entry) => entry.state !== "waiting" && entry.state !== "failed");
  const attention = waiting.length;

  // The event list is what changed between two readings of the board: bounded, so a long session cannot grow.
  useEffect(() => {
    const before = seen.current;
    const next = new Map(allEntries.map((entry) => [entry.botId, entry]));
    const fresh = monitorEventsFrom(before, allEntries, Date.now(), () => "ev" + (seq.current += 1));
    seen.current = next;
    if (fresh.length) setEvents((previous) => fresh.reduce(pushMonitorEvent, previous).slice(-MONITOR_EVENT_MAX));
  }, [allEntries]);

  // One sample per half minute: the rail calls this on every render, the buffer decides whether it is due.
  useEffect(() => {
    setTimeline((previous) => sampleIfDue(previous, allEntries, Date.now()));
  }, [allEntries]);

  const recent = eventsWithin(events, Date.now(), windowMs).slice(0, 8);
  const rowOf = (entry: MonitorEntry) => {
    const bot = rows.find((candidate) => candidate.id === entry.botId);
    if (!bot) return null;
    // A row that needs a person says every thread it is waiting in, and goes straight to that thread.
    const needsYou = entry.state === "waiting";
    const waitingTasks = (bot.tasks ?? [])
      .filter((task) => task.activity === "waiting-on-you" && !task.archivedAt)
      .map((task) => ({ threadId: task.threadId, title: task.title, unread: task.unread === true }));
    const openAt = (threadId: string) => {
      openThread(dispatch, { botId: bot.id, threadId }, state, showThreads);
      requestApprovalJump(threadId);
    };
    return <MonitorRow key={entry.botId} bot={bot} entry={entry} computers={computers} frames={frames}
      muted={muted.has(bot.id)} pinned={pinned.has(bot.id)} onToggleMute={() => setBotMuted(bot.id, !muted.has(bot.id))}
      onMenu={(x, y) => setMenu({ botId: bot.id, x, y })}
      focused={botIds.includes(bot.id)}
      waitingOn={needsYou ? waitingTasks : undefined}
      onOpenThread={openAt}
      onFocus={() => {
        if (needsYou) openAt(waitingTasks[0]?.threadId ?? bot.threadId);
        else onFocus(bot.id);
      }}
      onOpenChat={() => onOpenChat(bot)} />;
  };

  if (!open) {
    return <div className="flex w-11 shrink-0 flex-col items-center gap-2 border-l border-hairline/40 bg-panel/80 py-3">
      <button type="button" onClick={onOpen} aria-label={t("monitor.title")} title={t("monitor.title")}
        className="relative flex size-8 items-center justify-center rounded-lg text-ink-secondary hover:bg-control hover:text-ink">
        <PanelRightOpen size={16} />
        {attention > 0
          ? <span data-monitor-attention className="absolute -right-0.5 -top-0.5 flex size-4 items-center justify-center rounded-full bg-amber-500 text-[9px] font-semibold text-white">{attention}</span>
          : running > 0 && <span className="absolute -right-0.5 -top-0.5 flex size-4 items-center justify-center rounded-full bg-success text-[9px] font-semibold text-white">{running}</span>}
      </button>
      <span aria-hidden className="text-[10px] text-ink-tertiary">{t("trace.live")}</span>
    </div>;
  }

  return <aside data-team-monitor className="flex w-[318px] shrink-0 flex-col border-l border-hairline/40 bg-panel/80">
    <header className="flex items-center gap-2 border-b border-hairline/40 px-3 py-2.5">
      <Activity size={15} className="text-accent" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-1.5">
          <span className="text-[12.5px] font-semibold text-ink">{t("monitor.title")}</span>
          <span className="text-[10.5px] text-ink-tertiary">{t("canvas.title")}</span>
        </span>
        <span className="mt-0.5 flex items-center gap-1 text-[10.5px] text-ink-secondary">
          <Users size={11} aria-hidden="true" />{rows.length}
          <span aria-hidden>·</span>
          <span data-monitor-running className={running > 0 ? "text-success" : ""}>{running} {t("canvas.edge.running")}</span>
        </span>
      </span>
      <button type="button" onClick={onClose} aria-label={t("common.close")} title={t("common.close")}
        className="rounded-md p-1 text-ink-tertiary hover:bg-control hover:text-ink"><PanelRightClose size={15} /></button>
    </header>

    {/* 1. The counts: one glance answers "is anything wrong". */}
    <div data-monitor-counts className="flex flex-wrap items-center gap-1.5 border-b border-hairline/40 px-3 py-2">
      <button type="button" data-monitor-count="all" aria-pressed={filter === "all"} onClick={() => setFilter("all")}
        className={cn("rounded-full px-2 py-0.5 text-[10.5px] font-medium", filter === "all" ? "bg-control text-ink" : "text-ink-secondary hover:bg-raised")}>
        {t("monitor.filterAll")}
      </button>
      {(["busy", "waiting", "failed", "stalled", "idle", "offline"] as const).map((state) => counts[state] === 0 ? null : (
        <button key={state} type="button" data-monitor-count={state} aria-pressed={filter === state}
          onClick={() => setFilter(filter === state ? "all" : state)}
          className={cn("flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium",
            filter === state && "ring-1 ring-current/40",
            state === "failed" ? "bg-danger/15 text-danger"
              : state === "waiting" ? "bg-amber-500/15 text-amber-600"
                : state === "busy" ? "bg-success/15 text-success"
                  : "bg-raised text-ink-secondary")}>
          <i aria-hidden className={cn("size-1.5 rounded-full", stateTone(state))} />
          {counts[state]} {stateLabel(state)}
        </button>
      ))}
    </div>

    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-2">
      {/* 2. Whoever needs a person: the only block that moves on its own. */}
      {waiting.length > 0 && <section data-monitor-needs-you>
        <h4 className="mb-1 flex items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-wide text-amber-600">
          {t("monitor.needsYou")} · {waiting.length}
        </h4>
        <div className="space-y-1.5">{waiting.map(rowOf)}</div>
      </section>}

      {/* 3. Everyone else, in the board's order. */}
      <section data-monitor-people>
        <h4 className="mb-1 px-1 text-[11px] font-medium text-ink-tertiary">{t("monitor.people")} · {others.length}</h4>
        {others.length === 0
          ? <p className="px-2 py-4 text-center text-[11.5px] text-ink-tertiary">{filter === "all" ? t("monitor.allIdle") : t("monitor.noneInFilter")}</p>
          : <div className="space-y-1.5">{others.map(rowOf)}</div>}
      </section>
    </div>

    {timeline.length > 1 && <section data-monitor-timeline className="border-t border-hairline/40 px-3 py-2">
      <div className="mb-1 flex items-center gap-2">
        <h4 className="flex-1 text-[11px] font-medium text-ink-tertiary">{t("monitor.timeline")}</h4>
        <span data-monitor-timeline-at className="text-[10px] tabular-nums text-ink-secondary">
          {scrubbed ? new Date(scrubbed.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : t("monitor.timelineNow")}
        </span>
        {scrubbed && <button type="button" data-monitor-now onClick={() => setScrubAt(null)}
          className="rounded px-1.5 py-0.5 text-[10px] text-accent hover:bg-raised">{t("monitor.backToNow")}</button>}
      </div>
      <input
        type="range"
        aria-label={t("monitor.timeline")}
        data-monitor-scrub={scrubbed ? "past" : "now"}
        min={timeline[0]!.at}
        max={timeline[timeline.length - 1]!.at}
        value={scrubbed ? scrubbed.at : timeline[timeline.length - 1]!.at}
        onChange={(event) => {
          const at = Number(event.target.value);
          setScrubAt(at >= timeline[timeline.length - 1]!.at ? null : at);
        }}
        className="w-full accent-current"
      />
    </section>}

    <section data-monitor-events className="border-t border-hairline/40 px-3 py-2">
      <div className="mb-1 flex items-center gap-1">
        <h4 className="flex-1 text-[11px] font-medium text-ink-tertiary">{t("monitor.events")}</h4>
        {MONITOR_EVENT_WINDOWS.map((value) => (
          <button key={value} type="button" data-monitor-window={value} aria-pressed={windowMs === value}
            onClick={() => setWindowMs(value)}
            className={cn("rounded px-1.5 py-0.5 text-[10px] tabular-nums",
              windowMs === value ? "bg-control text-ink" : "text-ink-tertiary hover:bg-raised")}>
            {value >= 3_600_000 ? "1h" : value / 60_000 + "m"}
          </button>
        ))}
      </div>
      {recent.length === 0
        ? <p className="px-1 py-1 text-[10.5px] text-ink-tertiary">{t("monitor.eventsIdle")}</p>
        : <ul className="space-y-0.5">
          {recent.map((event) => {
            const bot = rows.find((candidate) => candidate.id === event.botId);
            return (
              <li key={event.id}>
                <button type="button" data-monitor-event={event.kind} disabled={!bot}
                  onClick={() => {
                    if (!bot) return;
                    // Where the work is, not just the bot: an agent waiting on a person opens that thread, the way
                    // an inbox line opens the conversation it came from.
                    const waiting = (bot.tasks ?? []).find((task) => task.activity === "waiting-on-you" && !task.archivedAt);
                    if (waiting) {
                      openThread(dispatch, { botId: bot.id, threadId: waiting.threadId }, state, showThreads);
                      requestApprovalJump(waiting.threadId);
                    } else onOpenChat(bot);
                  }}
                  className="flex w-full items-baseline gap-1.5 rounded px-1 py-0.5 text-left text-[10.5px] text-ink-secondary hover:bg-raised disabled:hover:bg-transparent">
                  <span className="shrink-0 tabular-nums text-ink-tertiary">{new Date(event.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                  <span className="truncate"><b className="font-medium text-ink">{event.name}</b> {t(("monitor.event." + event.kind) as Parameters<typeof t>[0])}</span>
                </button>
              </li>
            );
          })}
        </ul>}
    </section>

    {menu && (() => {
      const row = rows.find((candidate) => candidate.id === menu.botId);
      const isPinned = pinned.has(menu.botId);
      const isMuted = muted.has(menu.botId);
      return <>
        <div className="fixed inset-0 z-40" aria-hidden onClick={() => setMenu(null)} onContextMenu={(event) => { event.preventDefault(); setMenu(null); }} />
        <div role="menu" data-monitor-menu className="fixed z-50 min-w-[168px] overflow-hidden rounded-xl border border-hairline/50 bg-menu p-1 shadow-xl"
          style={{ left: menu.x, top: menu.y }}>
          <button type="button" role="menuitem" data-monitor-menu-action="open" className={menuItem} onClick={() => { setMenu(null); if (row) onOpenChat(row); }}>
            {t("monitor.openChat")}
          </button>
          <button type="button" role="menuitem" data-monitor-menu-action="pin" className={menuItem} onClick={() => { setMenu(null); setBotPinned(menu.botId, !isPinned); }}>
            {t(isPinned ? "monitor.unpin" : "monitor.pin")}
          </button>
          <button type="button" role="menuitem" data-monitor-menu-action="mute" className={menuItem} onClick={() => { setMenu(null); setBotMuted(menu.botId, !isMuted); }}>
            {t(isMuted ? "monitor.unmute" : "monitor.mute", { name: row?.name ?? "" })}
          </button>
        </div>
      </>;
    })()}

    <footer className="flex items-center gap-1 border-t border-hairline/40 px-3 py-2 text-[10.5px] text-ink-tertiary">
      <ChevronRight size={11} aria-hidden="true" />
      {t("canvas.showComputersHint")}
    </footer>
  </aside>;
}
