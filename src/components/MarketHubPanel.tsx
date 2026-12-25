import { useMemo, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowUpRight, Blocks, Check, Loader2, Plus, RefreshCw, Search, Server, Sparkles, UserRound, Users, Workflow, X } from "lucide-react";
import { MarketIcon } from "./MarketIcon";
import { Select } from "./Select";
import { MarketTemplateCard } from "./MarketTemplateCard";
import { MarketEntryDialog } from "./MarketEntryDialog";
import { MarketSubmitDialog } from "./MarketSubmitDialog";
import { MarketSubmissionsDialog } from "./MarketSubmissionsDialog";
import { WorkbenchMarketPanel } from "./WorkbenchMarketPanel";
import { MarketWorkbenchShelf } from "./MarketWorkbenchShelf";
import { ReadyBotGallery } from "./ReadyBotGallery";
import { openBotSettings } from "./bot-panel/panel-link";
import { api, useStore } from "@/state/store";
import { openExternalLink } from "@/lib/app-links";
import { BUILTIN_APPS } from "@/lib/builtin-apps";
import { t } from "@/lib/i18n";
import { showToast } from "@/lib/toast";
import { closeMarketHub, selectMarketHubSegment, selectMarketHubTab, useMarketHub, type MarketHubTab } from "@/lib/market-hub";
import { addWorkspaceMember } from "@/lib/workspace-preferences";
import {
  installItem,
  installedIds,
  installedVersion,
  isInstalled,
  mcpMarketInstalled,
  templateBotsGone,
  refreshMarketInstalled,
  type InstallResult,
  type MarketItemKind,
} from "@/lib/market-install";
import { loadMarketTemplates, marketTemplateMatches } from "@/lib/template-market";
import {
  MARKET_LIBRARY_KINDS,
  MARKET_URL,
  type MarketLibraryKind,
  type MarketTemplateEntry,
  type MarketTemplateKind,
  type MarketTemplateList,
} from "../../shared/market-templates";
import { mcpInstallManifest, type McpInstallInput, type McpInstallReady } from "../../shared/mcp-install";
import { MCP_INSTALL_CATALOG } from "../../shared/mcp-market-installs";

/** The template kinds the market lists, in the order the templates section shows them: employee templates lead. */
const TEMPLATE_KINDS: readonly MarketTemplateKind[] = ["staff", "teams", "workflows"];

const TEMPLATE_TAB_KEYS: Record<MarketTemplateKind, "templates.kind.teams" | "templates.kind.workflows" | "templates.kind.employee"> = {
  teams: "templates.kind.teams",
  workflows: "templates.kind.workflows",
  staff: "templates.kind.employee",
};

const TAB_LABELS = {
  templates: "marketHub.tab.templates",
  skills: "marketHub.tab.skills",
  plugins: "marketHub.tab.plugins",
  workbenches: "marketHub.tab.workbenches",
} as const;

/** The visible tabs, in order. apps and mcp are one plugins page now; old ids land on its matching segment. */
const HUB_TABS = ["templates", "skills", "plugins", "workbenches"] as const;
const PLUGIN_SEGMENTS = ["all", "apps", "mcp"] as const;

type LibraryState =
  | { phase: "loading" }
  | { phase: "ready"; list: MarketTemplateList }
  | { phase: "unavailable" };

const loadingLibraries = (): Record<MarketLibraryKind, LibraryState> => ({
  teams: { phase: "loading" },
  workflows: { phase: "loading" },
  staff: { phase: "loading" },
  skills: { phase: "loading" },
  apps: { phase: "loading" },
  mcp: { phase: "loading" },
});

/** One market library's glyph: a team, a workflow, an employee, or an app. */
function LibraryGlyph({ kind }: { kind: MarketLibraryKind }) {
  const icon = kind === "workflows" ? <Workflow size={19} aria-hidden="true" />
    : kind === "staff" ? <UserRound size={19} aria-hidden="true" />
    : kind === "apps" ? <Blocks size={19} aria-hidden="true" />
    : kind === "mcp" ? <Server size={19} aria-hidden="true" />
    : kind === "skills" ? <Sparkles size={19} aria-hidden="true" />
    : <Users size={19} aria-hidden="true" />;
  return <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-raised text-ink-secondary">{icon}</span>;
}

/** The market skill package address the skill page installs from: the page is /skills/<name>.html, the package
 * /files/skills/<name>.md. Derived so the card needs no extra request. */
function skillFileUrl(detailUrl: string): string | null {
  try {
    const url = new URL(detailUrl);
    const match = /^\/skills\/([^/]+)\.html$/u.exec(url.pathname);
    return match ? `${url.origin}/files/skills/${match[1]}.md` : null;
  } catch {
    return null;
  }
}

/** The market id a skill's package imports under: the market names it publisher~skill, the library by the skill's name. */
function skillMarketId(entry: MarketTemplateEntry): string {
  const slug = entry.id.split("/").pop() ?? entry.id;
  return slug.replace(/^[^~]*~/u, "") || entry.id;
}

function entryMatches(entry: MarketTemplateEntry, query: string): boolean {
  return marketTemplateMatches(entry, query);
}

/** The market's own community icons for the kinds that publish one. This computer fetches each icon from the market
 * once and caches it, so the card asks this app rather than the market's origin. Other kinds keep the library glyph. */
function communityIconUrls(kind: MarketLibraryKind, id: string): readonly string[] | undefined {
  if (!["apps", "mcp", "workflows", "teams", "staff"].includes(kind)) return undefined;
  return [`/api/market/icon?kind=${kind}&id=${encodeURIComponent(id)}`];
}

export function MarketHubPanel() {
  const { dispatch, state } = useStore();
  // 模板导入的 bot 名字：用来判断「已安装」是不是真的还在左侧。
  const botNames = useMemo(() => state.bots.map((bot) => bot.name), [state.bots]);
  // 完整内容看的是市场自己的包：entry.installUrl 指向的 .md（带 frontmatter 与正文）。
  const [docEntry, setDocEntry] = useState<{ entry: MarketTemplateEntry; add?: () => void } | null>(null);
  const hub = useMarketHub();
  const [source, setSource] = useState<"market" | "local">("market");
  const [search, setSearch] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [libraries, setLibraries] = useState<Record<MarketLibraryKind, LibraryState>>(loadingLibraries);
  const [installedTick, setInstalledTick] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  /** Synchronous guard beside the busy state: two clicks in one tick must never start two installs. */
  const busyRef = useRef<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  /** The lightweight form that collects required env/header values (API keys included) before an MCP plugin installs. */
  const [mcpForm, setMcpForm] = useState<{ entry: MarketTemplateEntry; manifest: McpInstallReady; fields: McpInstallInput[]; values: Record<string, string>; error?: string } | null>(null);
  /** The templates section shows one kind at a time; workflows lead. */
  const [templateKind, setTemplateKind] = useState<MarketTemplateKind>("staff");
  /** The market shelf's own filters: one category, and newest first unless the person picks a name order. */
  const [templateCategory, setTemplateCategory] = useState("");
  const [templateSort, setTemplateSort] = useState<"newest" | "name">("newest");
  /** The templates tab has two libraries: the market's packs, or the bots built into this app. */
  const [templateSource, setTemplateSource] = useState<"market" | "builtin">("market");
  const [localTemplateKind, setLocalTemplateKind] = useState<MarketTemplateKind>("staff");
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  /** The built-in gallery's New bot review is open over this panel, so the panel's Escape must not close underneath it. */
  const [nestedDialog, setNestedDialog] = useState(false);
  const [submitBusy, setSubmitBusy] = useState(false);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [submissionsOpen, setSubmissionsOpen] = useState(false);
  const [resubmit, setResubmit] = useState<Record<string, unknown> | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  /** The app whose browser authorization is open, so coming back can say it went through. */
  const pendingAuthorization = useRef<{ kind: MarketItemKind; id: string; name: string } | null>(null);
  const tab = hub.tab;
  const segment = hub.tab === "plugins" ? hub.segment : "all";
  const openSubmit = async () => {
    if (submitBusy) return;
    const bridge = window.ogb?.cloudAccount;
    const fallback = () => { void openExternalLink(`${MARKET_URL}submit/`); };
    if (bridge?.submitMarketItem) { setResubmit(null); setSubmitOpen(true); return; }
    if (!bridge?.marketSubmit) return fallback();
    let email = "";
    try {
      const account = await bridge.state();
      if (account.status !== "connected") return fallback();
      email = account.account?.email ?? "";
    } catch { return fallback(); }
    if (email && !window.confirm(t("marketHub.submitConfirm", { email }))) return;
    setSubmitBusy(true);
    try {
      const result = await bridge.marketSubmit();
      if (result.outcome !== "opened") fallback();
    } catch { fallback(); }
    finally { setSubmitBusy(false); }
  };
  const isExpanded = (key: string) => expanded.has(key);
  // A category belongs to one kind (员工 and 工作流 share few), so switching kind starts from all of them again.
  useEffect(() => { setTemplateCategory(""); }, [templateKind]);
  const toggleExpanded = (key: string) => setExpanded((current) => {
    const next = new Set(current);
    if (!next.delete(key)) next.add(key);
    return next;
  });

  // Every library the market lists — templates, skills and apps — read from the cloud API, each independently so one
  // failure does not hide the others.
  useEffect(() => {
    let showing = true;
    setLibraries(loadingLibraries());
    for (const kind of MARKET_LIBRARY_KINDS) {
      void loadMarketTemplates(kind, { force: refresh > 0 }).then((list) => {
        if (!showing) return;
        setLibraries((current) => ({ ...current, [kind]: list ? { phase: "ready", list } : { phase: "unavailable" } }));
      });
    }
    return () => { showing = false; };
  }, [refresh]);

  // What is installed, read once for the local side; a failed read leaves the last snapshot and says nothing on screen.
  useEffect(() => {
    let showing = true;
    void refreshMarketInstalled()
      .then(() => { if (showing) setInstalledTick((value) => value + 1); })
      .catch(() => {});
    return () => { showing = false; };
  }, [refresh]);

  // The person finishes an app's sign-in in the browser and comes back: read the installed snapshot again then, so the
  // app flips to "Installed" without reopening the panel.
  useEffect(() => {
    const onFocus = () => {
      const pending = pendingAuthorization.current;
      // The connector can take a moment after the browser hands control back: look again once before giving up.
      const settle = (attempt: number) => {
        void refreshMarketInstalled().then(() => {
          setInstalledTick((value) => value + 1);
          if (!pending || pendingAuthorization.current !== pending) return;
          if (isInstalled(pending.kind, pending.id)) {
            pendingAuthorization.current = null;
            setNotice({ tone: "ok", text: t("marketHub.authorized", { name: pending.name }) });
          } else if (attempt < 1) {
            window.setTimeout(() => settle(attempt + 1), 1_500);
          }
        }).catch(() => {});
      };
      settle(0);
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  useEffect(() => {
    dialogRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || nestedDialog) return;
      event.preventDefault();
      event.stopPropagation();
      if (mcpForm) { setMcpForm(null); return; }
      closeMarketHub();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [nestedDialog, mcpForm]);

  const installedSkills = installedIds("skills");
  const installedApps = installedIds("apps");
  const installedTemplates = installedIds("templates");
  const query = search.trim().toLowerCase();
  const searching = query !== "";

  const libraryItems = (kind: MarketLibraryKind): MarketTemplateEntry[] => {
    const current = libraries[kind];
    return current.phase === "ready" ? current.list.items : [];
  };
  const libraryMatches = (kind: MarketLibraryKind): MarketTemplateEntry[] => libraryItems(kind).filter((entry) => entryMatches(entry, query));
  const hasMatches = (kind: MarketLibraryKind): boolean => libraryMatches(kind).length > 0;
  const builtinApps = BUILTIN_APPS.filter((app) => !query || `${app.title} ${app.detail}`.toLowerCase().includes(query));
  const installedTemplateRows = installedTemplates
    .map((id) => {
      for (const kind of TEMPLATE_KINDS) {
        const entry = libraryItems(kind).find((candidate) => candidate.id === id);
        if (entry) return { id, title: entry.title, detail: entry.category ?? "", kind };
      }
      return { id, title: id, detail: "", kind: "workflows" as MarketTemplateKind };
    })
    .filter((row) => !query || `${row.id} ${row.title}`.toLowerCase().includes(query));
  const installedSkillRows = installedSkills
    .map((name) => ({ id: name, title: skillEntryTitle(name), detail: "" }))
    .filter((row) => !query || `${row.id} ${row.title}`.toLowerCase().includes(query));
  const installedAppRows = installedApps
    .map((slug) => ({ id: slug, title: libraryItems("apps").find((entry) => entry.id === slug)?.title ?? slug, detail: "" }))
    .filter((row) => !query || `${row.id} ${row.title}`.toLowerCase().includes(query));
  const installedMcpRows = installedIds("mcp")
    .map((name) => ({ id: name, title: name, detail: "" }))
    .filter((row) => !query || row.title.toLowerCase().includes(query));

  const tabCount = (value: MarketHubTab): number | null => {
    if (value === "templates") {
      // Three kinds share one tab, so the count is all three together — one number for "templates".
      const kinds: readonly MarketTemplateKind[] = TEMPLATE_KINDS;
      if (kinds.some((kind) => libraries[kind].phase !== "ready")) return null;
      return kinds.reduce((sum, kind) => sum + (libraries[kind].phase === "ready" ? libraries[kind].list.total : 0), 0);
    }
    // Official workbenches are a separate host-owned shelf: their count is not part of the community market libraries.
    if (value === "workbenches") return null;
    // One plugins badge counts both libraries (apps + MCP) and the apps this build ships above the market's own.
    if (value === "plugins") {
      const apps = libraries.apps;
      const mcp = libraries.mcp;
      if (apps.phase !== "ready" && mcp.phase !== "ready") return null;
      return BUILTIN_APPS.length + (apps.phase === "ready" ? apps.list.total : 0) + (mcp.phase === "ready" ? mcp.list.total : 0);
    }
    const current = libraries[value];
    return current.phase === "ready" ? current.list.total : null;
  };
  // A market MCP entry's id names its publisher then the server; the local registry names only the server.
  const mcpKey = (id: string) => (id.split("/").pop() ?? id).toLowerCase();
  const installedMcp = new Set(installedIds("mcp").map(mcpKey));
  // The categories the current shelf actually has, counted from the market's own list: no hard-coded taxonomy that
  // drifts when a publisher adds one. "全部" stays first and carries the shelf's total.
  const templateShelf = libraries[templateKind];
  const templateShelfItems = templateShelf.phase === "ready" ? templateShelf.list.items : [];
  const templateCategoryCounts = new Map<string, number>();
  for (const entry of templateShelfItems) {
    const name = entry.category.trim();
    if (name) templateCategoryCounts.set(name, (templateCategoryCounts.get(name) ?? 0) + 1);
  }
  const templateCategories = [...templateCategoryCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "zh-Hans-CN"));

  return createPortal(
    <div data-market-hub="" className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 sm:p-6"
      onMouseDown={(event) => event.target === event.currentTarget && closeMarketHub()}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="market-hub-title" data-tour="apps-panel" tabIndex={-1}
        data-hub-installed-version={installedTick}
        className="animate-pop-in flex h-[min(820px,calc(100dvh-2rem))] w-full max-w-[1180px] flex-col overflow-hidden rounded-2xl border border-hairline/50 bg-panel shadow-2xl shadow-black/50 outline-none">
        <header className="flex flex-col gap-3 px-4 pb-3 pt-4 sm:flex-row sm:items-start sm:justify-between sm:gap-4 sm:px-8 sm:pt-7">
          <div className="flex min-w-0 items-center gap-3">
            <MarketIcon size={38} />
            <div className="min-w-0">
              <h2 id="market-hub-title" className="truncate text-[20px] font-semibold tracking-[-0.01em] text-ink">{t("marketHub.title")}</h2>
              <p className="mt-0.5 text-[12px] leading-snug text-ink-secondary sm:text-[13px]">{t("marketHub.subtitle")}</p>
            </div>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:shrink-0 sm:justify-end">
            {/* Workbenches are official-only and distributed by the host: no community submission or repository entry here. */}
            {tab !== "workbenches" && <>
              <button type="button" data-hub-my-submissions onClick={() => setSubmissionsOpen(true)}
                className="flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[12px] text-ink-secondary hover:bg-raised hover:text-ink">
                {t("marketHub.mySubmissions")}
              </button>
              <button type="button" data-hub-submit disabled={submitBusy} onClick={() => void openSubmit()}
                className="flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[12px] text-ink-secondary hover:bg-raised hover:text-ink disabled:opacity-50">
                {submitBusy ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} aria-hidden="true" />}
                {t("marketHub.submit")}
              </button>
              <button type="button" data-hub-community-repo onClick={() => void openExternalLink(MARKET_URL)}
                aria-label={t("marketHub.communityRepositoryAria")}
                className="flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[12px] text-ink-secondary hover:bg-raised hover:text-ink">
                {t("marketHub.communityRepository")}<ArrowUpRight size={12} aria-hidden="true" />
              </button>
            </>}
            <div className="flex rounded-xl bg-raised/70 p-0.5" role="group" aria-label={t("marketHub.sourceAria")}>
              <button type="button" data-hub-source="market" aria-pressed={source === "market"} onClick={() => setSource("market")}
                className={source === "market" ? "rounded-[10px] bg-card px-3 py-1 text-[12px] font-medium text-ink shadow-sm" : "rounded-[10px] px-3 py-1 text-[12px] text-ink-secondary hover:text-ink"}>
                {t("marketHub.source.market")}
              </button>
              <button type="button" data-hub-source="local" aria-pressed={source === "local"} onClick={() => setSource("local")}
                className={source === "local" ? "rounded-[10px] bg-card px-3 py-1 text-[12px] font-medium text-ink shadow-sm" : "rounded-[10px] px-3 py-1 text-[12px] text-ink-secondary hover:text-ink"}>
                {t("marketHub.source.local")}
              </button>
            </div>
            <button type="button" onClick={closeMarketHub} aria-label={t("marketHub.close")}
              className="rounded-lg p-2 text-ink-secondary hover:bg-raised hover:text-ink"><X size={20} /></button>
          </div>
        </header>

        <div className="flex flex-wrap items-center gap-3 px-4 sm:px-8">
          <div className="flex w-full max-w-full overflow-x-auto rounded-xl bg-raised/70 p-1 sm:w-fit" role="tablist" aria-label={t("marketHub.tabsAria")}>
            {HUB_TABS.map((value) => {
              const count = tabCount(value);
              return <button key={value} type="button" role="tab" aria-selected={tab === value} data-hub-tab={value}
                onClick={() => selectMarketHubTab(value)}
                className={tab === value ? "rounded-lg bg-card px-3.5 py-1.5 text-[13px] text-ink shadow-sm" : "rounded-lg px-3.5 py-1.5 text-[13px] text-ink-secondary hover:text-ink"}>
                {t(TAB_LABELS[value])}
                {source === "market" && count !== null && <span data-hub-count className="ms-1.5 text-[12px] text-ink-tertiary tabular-nums">{count}</span>}
              </button>;
            })}
          </div>
          <label className="flex h-10 min-w-[200px] flex-1 items-center gap-2.5 rounded-xl bg-raised/70 px-3.5">
            <Search size={15} className="shrink-0 text-ink-secondary" aria-hidden="true" />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("marketHub.searchAll")}
              aria-label={t("marketHub.searchAll")}
              className="min-w-0 flex-1 bg-transparent text-[13px] text-ink placeholder:text-ink-secondary focus:outline-none" />
          </label>
        </div>

        {notice && <div role="status" data-hub-notice={notice.tone}
          className={notice.tone === "error" ? "mx-6 mt-3 rounded-lg bg-danger/10 px-3 py-2 text-[13px] text-danger sm:mx-8" : "mx-6 mt-3 flex items-center gap-2 rounded-lg bg-success/10 px-3 py-2 text-[13px] font-medium text-success sm:mx-8"}>
          {notice.tone === "ok" && <Check size={14} aria-hidden="true" />}
          {notice.text}
        </div>}

        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-7 pt-4 sm:px-8">
          {/* The default page (Templates, market side, no search) leads with the real workbench shelf, so official
              workbenches are visible on open without hunting for a tab. It keeps its own host-backed loading,
              error and empty states; the community template shelves below are unchanged. */}
          {source === "market" && tab === "templates" && !searching && <MarketWorkbenchShelf onOpenWorkbench={openWorkbench} />}
          {/* The Workbenches tab is a self-contained screen: neither the community libraries nor their
              cross-tab global search, counts, empty states or local sections take part while it is open.
              Its own search filters only the host-backed workbench list. */}
          {tab === "workbenches" ? (
            <WorkbenchMarketPanel query={search} source={source} />
          ) : <>
          {source === "market" && searching && (
            <p data-hub-global-search className="mb-4 text-[12px] text-ink-secondary">{t("marketHub.globalSearchHint")}</p>
          )}
          {source === "market" && (searching ? hasMatches("skills") : tab === "skills") && <MarketLibrary
            kind="skills" state={libraries.skills} query={search} busy={busy}
            installed={(entry) => isInstalled("skills", skillMarketId(entry))}
            busyKey={(entry) => `skills:${skillMarketId(entry)}`}
            isExpanded={isExpanded}
            onToggle={toggleExpanded}
            onRetry={() => setRefresh((value) => value + 1)}
            onAdd={(entry) => void addSkill(entry)}
            onDetails={(entry) => setDocEntry({ entry, add: () => void addSkill(entry) })} />}

          {source === "market" && tab === "plugins" && !searching && <div role="tablist" aria-label={t("marketHub.pluginFilterAria")} data-hub-plugin-segments className="mb-4 flex w-fit max-w-full flex-wrap gap-1 rounded-xl bg-raised/70 p-1">
            {PLUGIN_SEGMENTS.map((value) => (
              <button key={value} type="button" role="tab" data-hub-plugin-segment={value} aria-selected={segment === value}
                onClick={() => selectMarketHubSegment(value)}
                className={segment === value
                  ? "rounded-lg bg-panel px-3 py-1.5 text-[13px] font-medium text-ink shadow-sm"
                  : "rounded-lg px-3 py-1.5 text-[13px] font-medium text-ink-secondary hover:text-ink"}>
                {t(value === "all" ? "marketHub.pluginFilter.all" : value === "apps" ? "marketHub.tab.apps" : "marketHub.tab.mcp")}
              </button>
            ))}
          </div>}

          {source === "market" && (searching ? builtinApps.length > 0 || hasMatches("apps") : tab === "plugins" && (segment === "all" || segment === "apps")) && <>
            {/* The apps this build already carries: the same card as the market's, opened rather than installed. */}
            {(!searching || builtinApps.length > 0) && <LocalSection id="builtin-apps" kind="apps" title={t("marketHub.builtinApps")}
              rows={builtinApps.map((app) => ({ id: app.id, title: app.title, detail: app.detail }))}
              actionLabel={t("marketHub.open")}
              onAction={() => openBuiltinApp(BUILTIN_APPS[0]!.panelId)} />}
            {(!searching || hasMatches("apps")) && <>
              <h3 className="mb-2 text-[13px] font-medium text-ink-secondary">{t("marketHub.marketApps")}</h3>
              <MarketLibrary kind="apps" state={libraries.apps} query={search} busy={busy}
                installed={(entry) => isInstalled("apps", entry.id)}
                busyKey={(entry) => `apps:${entry.id}`}
                isExpanded={isExpanded}
                onToggle={toggleExpanded}
                onRetry={() => setRefresh((value) => value + 1)}
                onAdd={(entry) => void addApp(entry)}
                onDetails={(entry) => setDocEntry({ entry, add: () => void addApp(entry) })}
                onOpenMcpSettings={() => openMcpSettings()}
                onMcpManual={(mcp) => openMcpManual(mcp)} />
            </>}
          </>}

          {source === "market" && (searching ? TEMPLATE_KINDS.some((kind) => hasMatches(kind)) : tab === "templates") && <>
            {!searching && <div role="tablist" aria-label={t("marketHub.templateSourceAria")} data-hub-template-sources className="mb-4 flex w-fit rounded-xl bg-raised/70 p-1">
              {(["market", "builtin"] as const).map((value) => (
                <button key={value} type="button" role="tab" data-hub-template-source={value} aria-selected={templateSource === value}
                  onClick={() => setTemplateSource(value)}
                  className={templateSource === value
                    ? "rounded-lg bg-panel px-3 py-1.5 text-[13px] font-medium text-ink shadow-sm"
                    : "rounded-lg px-3 py-1.5 text-[13px] font-medium text-ink-secondary hover:text-ink"}>
                  {t(value === "market" ? "marketHub.marketTemplates" : "marketHub.builtinTemplates")}
                </button>
              ))}
            </div>}
            {(searching || templateSource === "market") && <>
            {!searching && (
              <div role="tablist" aria-label={t("marketHub.templateKindsAria")} data-hub-template-kinds className="mb-4 flex w-fit max-w-full flex-wrap gap-1 rounded-xl bg-raised/70 p-1">
                {TEMPLATE_KINDS.map((kind) => (
                  <button key={kind} type="button" role="tab" data-hub-template-kind-tab={kind} aria-selected={templateKind === kind}
                    onClick={() => setTemplateKind(kind)}
                    className={templateKind === kind
                      ? "rounded-lg bg-panel px-3 py-1.5 text-[13px] font-medium text-ink shadow-sm"
                      : "rounded-lg px-3 py-1.5 text-[13px] font-medium text-ink-secondary hover:text-ink"}>
                    {t(TEMPLATE_TAB_KEYS[kind])}
                  </button>
                ))}
              </div>
            )}
            {!searching && (
              <div data-hub-template-filters className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div role="group" aria-label={t("marketHub.categoryAria")} className="flex max-w-full gap-1 overflow-x-auto pb-0.5">
                  {[{ name: "", label: t("marketHub.allCategories"), count: templateShelfItems.length },
                    ...templateCategories.map(([name, count]) => ({ name, label: name, count }))].map((option) => (
                    <button key={option.name || "all"} type="button" data-hub-template-category={option.name}
                      aria-pressed={templateCategory === option.name}
                      onClick={() => setTemplateCategory(option.name)}
                      className={templateCategory === option.name
                        ? "shrink-0 whitespace-nowrap rounded-lg bg-card px-2.5 py-1 text-[12px] font-medium text-ink shadow-sm"
                        : "shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1 text-[12px] text-ink-secondary hover:text-ink"}>
                      {option.label}<span className="ms-1 text-ink-tertiary tabular-nums">{option.count}</span>
                    </button>
                  ))}
                </div>
                <label className="flex shrink-0 items-center gap-1.5 text-[12px] text-ink-secondary">
                  {t("marketHub.sortLabel")}
                  <Select value={templateSort} onChange={(event) => setTemplateSort(event.target.value === "name" ? "name" : "newest")}
                    data-hub-template-sort aria-label={t("marketHub.sortAria")} variant="quiet" size="sm">
                    <option value="newest">{t("marketHub.sort.newest")}</option>
                    <option value="name">{t("marketHub.sort.name")}</option>
                  </Select>
                </label>
              </div>
            )}
            {(searching ? TEMPLATE_KINDS.filter((kind) => hasMatches(kind)) : [templateKind]).map((kind) => (
              <TemplateLibrary key={kind} kind={kind} state={libraries[kind]} query={search} busy={busy}
                category={searching ? "" : templateCategory} sort={templateSort}
                onRetry={() => setRefresh((value) => value + 1)}
                installed={(id) => isInstalled("templates", id) && !templateBotsGone(id, botNames)}
                isExpanded={isExpanded}
                onToggle={toggleExpanded}
                onAdd={(entry) => void addTemplate(entry)}
                onDetails={(entry) => setDocEntry({ entry, add: () => void addTemplate(entry) })} />
            ))}
            </>}
            {!searching && templateSource === "builtin" && <section data-hub-builtin className="mt-2">
              <h3 className="mb-1 text-[13px] font-medium text-ink-secondary">{t("marketHub.builtinTemplates")}</h3>
              <ReadyBotGallery search={search} onDialog={setNestedDialog}
                onAdded={(bot) => setNotice({ tone: "ok", text: t("marketHub.builtinAdded", { name: bot.name }) })} />
            </section>}
          </>}

          {source === "market" && (searching ? hasMatches("mcp") : tab === "plugins" && (segment === "all" || segment === "mcp")) && <>
            <h3 className="mb-2 text-[13px] font-medium text-ink-secondary">{t("marketHub.marketMcp")}</h3>
            <MarketLibrary kind="mcp" state={libraries.mcp} query={search} busy={busy}
              installed={(entry) => installedMcp.has(mcpKey(entry.id)) || mcpMarketInstalled(entry.id)}
              busyKey={(entry) => `mcp:${entry.id}`}
              isExpanded={isExpanded}
              onToggle={toggleExpanded}
              onRetry={() => setRefresh((value) => value + 1)}
              onAdd={(entry) => void addMcp(entry)}
              onDetails={(entry) => { const official = mcpInstallManifest(MCP_INSTALL_CATALOG, entry.id); setDocEntry(official?.status === "ready" ? { entry, add: () => void addMcp(entry) } : { entry }); }}
              onOpenMcpSettings={() => openMcpSettings()}
              onMcpManual={(mcp) => openMcpManual(mcp)} />
          </>}

          {source === "local" && tab === "skills" && <LocalSection
            id="skills" kind="skills" title={t("marketHub.tab.skills")} rows={installedSkillRows}
            actionLabel={t("marketHub.openSkills")} onAction={() => openLocalSkills()} />}
          {source === "local" && tab === "plugins" && segment !== "mcp" && <LocalSection
            id="apps" kind="apps" title={t("marketHub.tab.apps")} rows={installedAppRows}
            actionLabel={t("marketHub.openApps")} onAction={() => { closeMarketHub(); dispatch({ type: "togglePlugins", open: true, surface: "apps" }); }} />}
          {source === "local" && tab === "templates" && <>
            <div role="tablist" aria-label={t("marketHub.templateKindsAria")} data-hub-local-template-kinds className="mb-3 flex w-fit max-w-full flex-wrap gap-1 rounded-xl bg-raised/70 p-1">
              {TEMPLATE_KINDS.map((kind) => {
                const count = installedTemplateRows.filter((row) => row.kind === kind).length;
                return <button key={kind} type="button" role="tab" data-hub-local-template-kind={kind} aria-selected={localTemplateKind === kind}
                  onClick={() => setLocalTemplateKind(kind)}
                  className={localTemplateKind === kind
                    ? "rounded-lg bg-panel px-3 py-1.5 text-[13px] font-medium text-ink shadow-sm"
                    : "rounded-lg px-3 py-1.5 text-[13px] font-medium text-ink-secondary hover:text-ink"}>
                  {t(TEMPLATE_TAB_KEYS[kind])}<span className="ms-1.5 text-[11px] text-ink-tertiary tabular-nums">{count}</span>
                </button>;
              })}
            </div>
            <LocalSection id="templates" kind={localTemplateKind} title={t(TEMPLATE_TAB_KEYS[localTemplateKind])}
              rows={installedTemplateRows.filter((row) => row.kind === localTemplateKind)}
              actionLabel={t("marketHub.openTemplates")} onAction={() => { closeMarketHub(); window.dispatchEvent(new Event("mengbot:open-team-library")); }} />
          </>}
          {source === "local" && tab === "plugins" && segment !== "apps" && <LocalSection
            id="mcp" kind="mcp" title={t("marketHub.tab.mcp")} rows={installedMcpRows}
            actionLabel={t("marketHub.openMcp")} onAction={() => { closeMarketHub(); dispatch({ type: "togglePlugins", open: true, surface: "mcp" }); }} />}
          </>}
        </div>
      </div>
      <MarketSubmitDialog open={submitOpen} initial={resubmit} onClose={() => { setSubmitOpen(false); setResubmit(null); }} />
      <MarketSubmissionsDialog open={submissionsOpen} onClose={() => setSubmissionsOpen(false)}
        onResubmit={(item) => { setSubmissionsOpen(false); setResubmit(item); setSubmitOpen(true); }} />
      {docEntry && <MarketEntryDialog
        entry={docEntry.entry}
        onClose={() => setDocEntry(null)}
        onAdd={docEntry.add ? () => { setDocEntry(null); docEntry.add?.(); } : undefined} />}
      {mcpForm && <div data-mcp-config-form className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4"
        onMouseDown={(event) => event.target === event.currentTarget && busyRef.current === null && setMcpForm(null)}>
        <form role="dialog" aria-modal="true" aria-labelledby="mcp-config-title" onSubmit={(event) => { event.preventDefault(); void submitMcpForm(); }}
          className="animate-pop-in max-h-full w-full max-w-md overflow-y-auto rounded-2xl border border-hairline/50 bg-panel p-5 shadow-2xl">
          <h3 id="mcp-config-title" className="text-[16px] font-semibold text-ink">{t("marketHub.mcpConfigTitle", { name: mcpForm.entry.title })}</h3>
          <p className="mt-1 text-[12px] leading-relaxed text-ink-secondary">{t("marketHub.mcpConfigIntro")}</p>
          <div className="mt-4 space-y-3">
            {mcpForm.fields.map((field) => (
              <label key={field.key} className="block text-[13px] text-ink">
                <span className="mb-1 flex flex-wrap items-center gap-2 font-medium">
                  {field.label || field.key}
                  {field.required && <span aria-hidden="true" className="text-danger">*</span>}
                  {field.secret && <span data-mcp-secret className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-600">{t("marketHub.mcpNeedsKey")}</span>}
                  <code className="text-[11px] font-normal text-ink-tertiary">{field.key}</code>
                </span>
                {field.description && <span className="mb-1 block text-[12px] leading-snug text-ink-secondary">{field.description}</span>}
                <input data-mcp-field={field.key} data-mcp-required={field.required ? "true" : "false"} type={field.secret ? "password" : "text"} autoComplete="off" spellCheck={false}
                  aria-label={field.label || field.key} placeholder={field.placeholder ?? field.default ?? undefined} value={mcpForm.values[field.key] ?? ""}
                  onChange={(event) => setMcpForm((current) => current ? { ...current, values: { ...current.values, [field.key]: event.target.value }, error: undefined } : current)}
                  className="mt-1 w-full rounded-lg bg-raised px-3 py-2 text-[13px] text-ink placeholder:text-ink-secondary focus:outline-none focus:ring-2 focus:ring-accent/40" />
              </label>
            ))}
          </div>
          {mcpForm.error && <p data-mcp-config-error role="alert" className="mt-3 rounded-lg bg-danger/10 px-3 py-2 text-[12px] text-danger">{mcpForm.error}</p>}
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" data-mcp-config-cancel disabled={busy !== null} onClick={() => setMcpForm(null)}
              className="rounded-full px-3.5 py-1.5 text-[12px] font-medium text-ink-secondary hover:bg-raised hover:text-ink disabled:opacity-50">{t("marketHub.mcpConfigCancel")}</button>
            <button type="submit" data-mcp-config-submit disabled={busy !== null}
              className="flex items-center gap-1.5 rounded-full bg-accent px-3.5 py-1.5 text-[12px] font-medium text-white hover:brightness-110 disabled:opacity-60">
              {busy !== null && <Loader2 size={12} className="animate-spin" aria-hidden="true" />}
              {busy !== null ? t("marketHub.mcpInstalling") : t("marketHub.mcpConfigSubmit")}
            </button>
          </div>
        </form>
      </div>}
    </div>,
    document.body,
  );

  /** An app this build ships: the market closes and the window shows its page, so nothing leaves the app. */
  function openBuiltinApp(panelId: string): void {
    closeMarketHub();
    dispatch({ type: "showWebPanel", id: panelId });
  }

  /** A workbench the host confirms as active: the market closes and its home opens through the same navigation
   * the workbench gallery uses. Joining is the same idempotent workspace side effect as entering from the gallery. */
  function openWorkbench(id: string): void {
    addWorkspaceMember(id);
    closeMarketHub();
    dispatch({ type: "showWorkbench", id });
  }

  function skillEntryTitle(name: string): string {
    return libraryItems("skills").find((entry) => skillMarketId(entry) === name || entry.id === name)?.title ?? name;
  }

  function openLocalSkills(): void {
    const botId = state.selectedId && state.bots.some((bot) => bot.id === state.selectedId) ? state.selectedId : state.bots.find((bot) => !bot.hidden)?.id;
    closeMarketHub();
    openBotSettings(dispatch, "skills", botId ? { botId } : {});
  }

  async function runInstall(kind: MarketItemKind, id: string, name: string, prepare: () => Promise<Record<string, unknown> | null>, options: { version?: string; force?: boolean } = {}): Promise<void> {
    if (busyRef.current) return;
    busyRef.current = `${kind}:${id}`;
    setBusy(`${kind}:${id}`);
    setNotice(null);
    try {
      const extra = await prepare();
      if (extra === null) { setNotice({ tone: "error", text: t("marketHub.notInstallable") }); return; }
      const item = { id, name, ...(options.version ? { version: options.version } : {}), ...extra };
      const result: InstallResult = await installItem(kind, item, { dispatch, force: options.force });
      if (result.ok) {
        setInstalledTick((value) => value + 1);
        setNotice({
          tone: "ok",
          text: kind === "skills" ? t("marketHub.skillsInstalled", { name }) : t("marketHub.installNotice", { name }),
        });
        if (result.status === "authorizing") {
          pendingAuthorization.current = { kind, id, name };
          if (!result.authorizationUrl) setNotice({ tone: "ok", text: t("marketHub.authorizing", { name }) });
        }
      } else if (result.code === "already-installed") {
        setInstalledTick((value) => value + 1);
        setNotice({ tone: "ok", text: result.reason });
      } else if (result.code === "authorization-required" && result.authorizationUrl) {
        setNotice({ tone: "ok", text: t("marketHub.authorizationNeeded", { name }) });
      } else {
        setNotice({ tone: "error", text: result.reason });
      }
    } catch (error) {
      setNotice({ tone: "error", text: t("marketHub.failed", { reason: error instanceof Error ? error.message : String(error) }) });
    } finally {
      busyRef.current = null;
      setBusy(null);
    }
  }

  async function addSkill(entry: MarketTemplateEntry, force = false): Promise<void> {
    const url = skillFileUrl(entry.detailUrl);
    // A different build than the one installed here is an update: re-import instead of answering "already installed".
    const installed = installedVersion("skills", skillMarketId(entry));
    const changing = force || Boolean(installed && entry.version && installed !== entry.version);
    await runInstall("skills", skillMarketId(entry), entry.title, async () => (url ? { url } : null), { version: entry.version, force: changing });
  }

  async function addApp(entry: MarketTemplateEntry): Promise<void> {
    // The market's app ids are the connector slugs the Apps panel connects, so the card maps one-to-one.
    await runInstall("apps", entry.id, entry.title, async () => ({ connector: entry.id }), { version: entry.version });
  }

  /** Open the MCP section of the Plugins page (installed plugins, or the manual fallback). */
  function openMcpSettings(): void {
    closeMarketHub();
    dispatch({ type: "togglePlugins", open: true, surface: "mcp" });
  }

  /** The manual path, kept only for entries the bundled official manifest table does not cover. Never pretends to install. */
  function openMcpManual(entry: MarketTemplateEntry): void {
    closeMarketHub();
    dispatch({ type: "togglePlugins", open: true, surface: "mcp" });
    showToast(t("marketHub.mcpManualHint", { name: entry.title }), { tone: "info" });
  }

  async function addMcp(entry: MarketTemplateEntry): Promise<void> {
    // The bundled official table is the only source for an MCP install; the market list itself does not carry a recipe.
    const manifest = mcpInstallManifest(MCP_INSTALL_CATALOG, entry.id);
    if (!manifest) { openMcpManual(entry); return; }
    if (manifest.status !== "ready") return;
    if (busyRef.current) return;
    if (manifest.inputs.length) {
      // Ask for the manifest's inputs first (required ones and secrets included); nothing is saved or logged until submit.
      const values: Record<string, string> = {};
      for (const input of manifest.inputs) if (typeof input.default === "string") values[input.key] = input.default;
      setNotice(null);
      setMcpForm({ entry, manifest, fields: manifest.inputs, values });
      return;
    }
    await installMcpPlugin(entry, {});
  }

  async function submitMcpForm(): Promise<void> {
    const form = mcpForm;
    if (!form || busyRef.current) return;
    const missing = form.fields.filter((field) => field.required && !(form.values[field.key] ?? field.default ?? "").trim()).map((field) => field.key);
    if (missing.length) {
      setMcpForm({ ...form, error: t("marketHub.mcpConfigMissing", { fields: missing.join(", ") }) });
      return;
    }
    await installMcpPlugin(form.entry, form.values);
  }

  async function installMcpPlugin(entry: MarketTemplateEntry, inputs: Record<string, string>): Promise<void> {
    const key = `mcp:${entry.id}`;
    if (busyRef.current) return;
    busyRef.current = key;
    setBusy(key);
    setNotice(null);
    try {
      const result: InstallResult = await installItem("mcp", {
        id: entry.id, name: entry.title, inputs, ...(entry.version ? { version: entry.version } : {}),
      });
      if (result.ok) {
        setMcpForm(null);
        setInstalledTick((value) => value + 1);
        void refreshMarketInstalled("mcp").then(() => setInstalledTick((value) => value + 1)).catch(() => {});
        setNotice({ tone: "ok", text: t("marketHub.mcpInstalled", { name: entry.title }) });
      } else if (result.code === "already-installed") {
        setMcpForm(null);
        setInstalledTick((value) => value + 1);
        setNotice({ tone: "ok", text: result.reason });
      } else {
        setMcpForm((current) => current && current.entry.id === entry.id ? { ...current, error: result.reason } : current);
        setNotice({ tone: "error", text: t("marketHub.mcpFailed", { reason: result.reason }) });
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      setMcpForm((current) => current && current.entry.id === entry.id ? { ...current, error: reason } : current);
      setNotice({ tone: "error", text: t("marketHub.mcpFailed", { reason }) });
    } finally {
      busyRef.current = null;
      setBusy(null);
    }
  }

  async function addTemplate(entry: MarketTemplateEntry): Promise<void> {
    await runInstall("templates", entry.id, entry.title, async () => {
      if (!entry.installUrl) return null;
      const manifest = await api("/api/team-library/github", { method: "POST", body: JSON.stringify({ url: entry.installUrl }) });
      return { manifest, source: entry.installUrl };
    }, { version: entry.version, force: true });
  }
}

/** One market library (skills or apps): its installed state, its count, and one action per card. */
function MarketLibrary({ kind, state, query, busy, installed, busyKey, onRetry, onAdd, onDetails, isExpanded, onToggle, onOpenMcpSettings, onMcpManual }: {
  kind: "skills" | "apps" | "mcp";
  state: LibraryState;
  query: string;
  busy: string | null;
  installed: (entry: MarketTemplateEntry) => boolean;
  busyKey: (entry: MarketTemplateEntry) => string;
  onRetry: () => void;
  onAdd: (entry: MarketTemplateEntry) => void;
  onDetails: (entry: MarketTemplateEntry) => void;
  isExpanded: (key: string) => boolean;
  onToggle: (key: string) => void;
  onOpenMcpSettings?: () => void;
  onMcpManual?: (entry: MarketTemplateEntry) => void;
}) {
  if (state.phase === "loading") return <Loading label={t("marketHub.loading")} />;
  if (state.phase === "unavailable") return <Unavailable onRetry={onRetry} />;
  const visible = state.list.items.filter((entry) => entryMatches(entry, query));
  return <>
    <SectionTitle count={state.list.total} />
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
      {visible.map((entry) => {
        const localId = kind === "skills" ? skillMarketId(entry) : entry.id;
        const localVersion = installedVersion(kind === "skills" ? "skills" : kind === "apps" ? "apps" : "mcp", localId);
        const updatable = Boolean(localVersion && entry.version && localVersion !== entry.version);
        const isMcp = kind === "mcp";
        const official = isMcp ? mcpInstallManifest(MCP_INSTALL_CATALOG, entry.id) : undefined;
        const note = kind === "apps" ? t("marketHub.connector", { slug: entry.id })
          : isMcp ? (!official ? t("marketHub.mcpNoOfficialManifest")
            : official.status === "unavailable" ? official.reason
            : official.inputs.length ? t("marketHub.mcpNeedsInputNote", { fields: official.inputs.map((field) => field.label || field.key).join(", ") })
            : official.runtime.kind !== "remote" ? t("marketHub.mcpRequiresRuntime", { runtime: official.runtime.label })
            : t("marketHub.mcpReadyNote"))
          : undefined;
        const isInstalled = installed(entry);
        const busyNow = busy === busyKey(entry);
        let action;
        if (isMcp && isInstalled) {
          action = <span className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
            <span data-hub-installed className="flex h-8 shrink-0 items-center gap-1 rounded-full bg-raised px-3 text-[12px] font-medium text-ink-secondary">
              <Check size={12} aria-hidden="true" />{t("marketHub.installed")}
            </span>
            <button type="button" data-hub-mcp-open-settings onClick={() => onOpenMcpSettings?.()}
              className="flex h-8 shrink-0 items-center gap-1 rounded-full border border-hairline/50 px-3 text-[12px] font-medium text-ink hover:bg-raised">
              {t("marketHub.mcpOpenSettings")}
            </button>
          </span>;
        } else if (isMcp && official?.status === "unavailable") {
          // The official table says this entry cannot be installed reliably: show why, never an install button.
          action = <button type="button" data-hub-mcp-unavailable disabled title={official.reason}
            className="flex h-8 shrink-0 cursor-not-allowed items-center gap-1 rounded-full bg-raised px-3 text-[12px] font-medium text-ink-secondary opacity-70">
            {t("marketHub.mcpUnavailable")}
          </button>;
        } else if (isMcp && !official) {
          // No official manifest: never fake an install; keep only the manual route to MCP settings.
          action = <span className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
            <button type="button" data-hub-mcp-no-manifest disabled
              className="flex h-8 shrink-0 cursor-not-allowed items-center gap-1 rounded-full bg-raised px-3 text-[12px] font-medium text-ink-secondary opacity-70">
              {t("marketHub.mcpNoOfficialManifest")}
            </button>
            <button type="button" data-hub-mcp-manual onClick={() => onMcpManual?.(entry)}
              className="flex h-8 shrink-0 items-center gap-1 rounded-full border border-hairline/50 px-3 text-[12px] font-medium text-ink hover:bg-raised">
              {t("marketHub.mcpManual")}
            </button>
          </span>;
        } else if (isMcp) {
          action = <InstallButton installed={false} busy={busyNow} onInstall={() => onAdd(entry)}
            idleLabel={t("marketHub.mcpInstall")} busyLabel={t("marketHub.mcpInstalling")} />;
        } else {
          action = <InstallButton installed={isInstalled} updatable={updatable} busy={busyNow} onInstall={() => onAdd(entry)} />;
        }
        return <MarketTemplateCard key={entry.id} library={kind} entry={entry} glyph={<LibraryGlyph kind={kind} />}
          iconUrls={communityIconUrls(kind, entry.id)}
          members={entry.members}
          marketVersion={entry.version}
          installedVersion={localVersion}
          expanded={isExpanded(`${kind}:${entry.id}`)}
          onToggle={() => onToggle(`${kind}:${entry.id}`)}
          note={note}
          action={action}
          onDetails={() => onDetails(entry)} />;
      })}
    </div>
    {visible.length === 0 && <Empty />}
  </>;
}

/** The day a card carries: the market's version is a date for catalog entries (2026-11-24); anything else sorts as
 * undated instead of being mistaken for a 1.0.0 release from year one. */
function entryDay(entry: MarketTemplateEntry): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(entry.version);
  return match ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : 0;
}

/** Newest first is the shelf's default; ties and undated entries keep a stable name order. */
function sortTemplateEntries(items: MarketTemplateEntry[], sort: "newest" | "name"): MarketTemplateEntry[] {
  const byName = (a: MarketTemplateEntry, b: MarketTemplateEntry) => a.title.localeCompare(b.title, "zh-Hans-CN");
  return [...items].sort((a, b) => (sort === "name" ? byName(a, b) : entryDay(b) - entryDay(a) || byName(a, b)));
}

/** One template library on the market. */
function TemplateLibrary({ kind, state, query, category, sort, busy, onRetry, installed, onAdd, onDetails, isExpanded, onToggle }: {
  kind: MarketTemplateKind;
  state: LibraryState;
  query: string;
  category: string;
  sort: "newest" | "name";
  busy: string | null;
  onRetry: () => void;
  installed: (id: string) => boolean;
  onAdd: (entry: MarketTemplateEntry) => void;
  onDetails: (entry: MarketTemplateEntry) => void;
  isExpanded: (key: string) => boolean;
  onToggle: (key: string) => void;
}) {
  const title = t(TEMPLATE_TAB_KEYS[kind]);
  if (state.phase === "loading") return <div className="mb-6"><h3 className="mb-2 text-[13px] font-medium text-ink-secondary">{title}</h3><Loading label={t("marketHub.loading")} /></div>;
  if (state.phase === "unavailable") return <div className="mb-6"><h3 className="mb-2 text-[13px] font-medium text-ink-secondary">{title}</h3><Unavailable onRetry={onRetry} /></div>;
  const visible = sortTemplateEntries(
    state.list.items.filter((entry) => entryMatches(entry, query) && (!category || entry.category === category)),
    sort,
  );
  return <section className="mb-7" data-hub-template-kind={kind}>
    <div className="mb-2 flex items-baseline gap-2">
      <h4 className="text-[13px] font-medium text-ink-secondary">{title}</h4>
      <span className="text-[12px] text-ink-tertiary">{t("marketHub.countInMarket", { count: state.list.total })}</span>
    </div>
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
      {visible.map((entry) => {
        const localVersion = installedVersion("templates", entry.id);
        return <MarketTemplateCard key={entry.id} library={kind} entry={entry} glyph={<LibraryGlyph kind={kind} />}
          iconUrls={communityIconUrls(kind, entry.id)}
          members={entry.members}
          marketVersion={entry.version}
          installedVersion={localVersion}
          expanded={isExpanded(`${kind}:${entry.id}`)}
          onToggle={() => onToggle(`${kind}:${entry.id}`)}
          note={kind === "staff" ? t("marketHub.fullPromptNote") : undefined}
          action={<InstallButton installed={installed(entry.id)} busy={busy === `templates:${entry.id}`} onInstall={() => onAdd(entry)} />}
          onDetails={() => onDetails(entry)} />;
      })}
    </div>
    {visible.length === 0 && <Empty />}
  </section>;
}

/** The local side: what is already installed, and where each kind is used. */
function LocalSection({ id, kind, title, rows, actionLabel, onAction }: {
  id: string;
  /** The market kind the local rows came from: the same glyph and icon rules as the market's own cards. */
  kind: MarketLibraryKind;
  title: string;
  rows: Array<{ id: string; title: string; detail: string }>;
  actionLabel: string;
  onAction: () => void;
}) {
  const entryOf = (row: { id: string; title: string; detail: string }): MarketTemplateEntry => ({
    id: row.id, title: row.title, summary: "", category: row.detail, tags: [], author: "",
    detailUrl: "", installUrl: null, featured: false, members: [], version: "",
  });
  return <section data-hub-local={id} className="mb-7">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-[13px] font-medium text-ink-secondary">{title}</h3>
      <button type="button" data-hub-local-action={id} onClick={onAction}
        className="flex items-center gap-1 rounded-full bg-raised px-3 py-1.5 text-[12px] font-medium text-ink hover:bg-raised-hover">
        {actionLabel}<ArrowUpRight size={12} aria-hidden="true" />
      </button>
    </div>
    {rows.length === 0 ? <p className="rounded-xl bg-raised/50 px-4 py-6 text-center text-[13px] text-ink-secondary">{t("marketHub.localEmpty")}</p> : <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
      {rows.map((row) => <div key={row.id} data-hub-installed-row={row.id} data-local-row={id}>
        {/* The same card as the market's, so installed items read the same way; only the action differs. */}
        <MarketTemplateCard library={`local:${id}`} entry={entryOf(row)} glyph={<LibraryGlyph kind={kind} />}
          iconUrls={communityIconUrls(kind, row.id)}
          action={<span data-hub-installed className="flex h-8 shrink-0 items-center gap-1 rounded-full bg-raised px-3 text-[12px] font-medium text-ink-secondary"><Check size={12} aria-hidden="true" />{t("marketHub.installed")}</span>}
          onOpen={onAction} />
      </div>)}
    </div>}
  </section>;
}

function SectionTitle({ count }: { count: number }) {
  return <p className="mb-2 text-[12px] text-ink-tertiary">{t("marketHub.countInMarket", { count })}</p>;
}

function Loading({ label }: { label: string }) {
  return <div role="status" data-hub-loading className="flex items-center justify-center gap-2 py-16 text-[13px] text-ink-secondary">
    <Loader2 size={16} className="animate-spin" aria-hidden="true" />{label}
  </div>;
}

function Unavailable({ onRetry }: { onRetry: () => void }) {
  return <div role="status" data-hub-unavailable className="flex flex-wrap items-center gap-3 rounded-xl bg-raised/70 px-4 py-3 text-[13px] text-ink-secondary">
    {t("marketHub.unavailable")}
    <button type="button" data-hub-retry onClick={onRetry} className="flex items-center gap-1 font-medium text-accent-text hover:underline">
      <RefreshCw size={13} aria-hidden="true" />{t("marketHub.retry")}
    </button>
  </div>;
}

function Empty() {
  return <p className="py-12 text-center text-[13px] text-ink-secondary">{t("marketHub.marketEmpty")}</p>;
}

/** Add to MengBot, or the installed badge once it is. */
function InstallButton({ installed, updatable = false, busy, onInstall, idleLabel, busyLabel }: { installed: boolean; updatable?: boolean; busy: boolean; onInstall: () => void; idleLabel?: string; busyLabel?: string }) {
  if (installed && !updatable) return <span data-hub-installed className="flex h-8 shrink-0 items-center gap-1 rounded-full bg-raised px-3 text-[12px] font-medium text-ink-secondary">
    <Check size={12} aria-hidden="true" />{t("marketHub.installed")}
  </span>;
  if (installed && updatable) return <button type="button" data-hub-update disabled={busy} onClick={onInstall}
    className="flex h-8 shrink-0 items-center gap-1 rounded-full bg-amber-500 px-3 text-[12px] font-medium text-white hover:brightness-110 disabled:opacity-60">
    {busy ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={12} aria-hidden="true" />}
    {busy ? t("marketHub.installing") : t("sidebar.update.check")}
  </button>;
  return <button type="button" data-hub-install disabled={busy} onClick={onInstall}
    className="flex h-8 shrink-0 items-center gap-1 rounded-full bg-accent px-3 text-[12px] font-medium text-white hover:brightness-110 disabled:opacity-60">
    {busy ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <Plus size={12} aria-hidden="true" />}
    {busy ? (busyLabel ?? t("marketHub.installing")) : (idleLabel ?? t("marketHub.add"))}
  </button>;
}