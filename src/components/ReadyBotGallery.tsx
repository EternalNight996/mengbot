import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowUpRight, Loader2, Plus, UserRound, Users, Workflow } from "lucide-react";
import { isBotLimitRefusal, showBotLimit, stoppedAtBotLimit } from "@/lib/bot-limit";
import { MengAvatar } from "./Avatar";
import { NewBotDialog } from "./lazy-screens";
import {
  READY_BOT_CATEGORIES,
  localizedEmployeeTemplates,
  localizedReadyBots,
  matchesReadyBot,
  type ReadyBot,
  type ReadyBotCategory,
} from "@/lib/ready-bots";
import { localizedTeamTemplates, matchesTeamTemplate, teamTemplateManifest, type TeamTemplate } from "@/lib/team-templates";
import { addTemplate } from "@/lib/template-add";
import { openMarketHub } from "@/lib/market-hub";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { useStore, type Bot } from "@/state/store";
import { MallHireStep } from "./MallHireStep";
import { type MallHireGate, type MallHireMatch } from "@/lib/mall-hire";
import { addMallHireExact } from "@/lib/mall-hire-add";

const APP_LABELS: Record<string, string> = {
  gmail: "Gmail", github: "GitHub", discord: "Discord", slack: "Slack", googlecalendar: "Google Calendar",
  notion: "Notion", linear: "Linear", figma: "Figma", gong: "Gong", hubspot: "HubSpot", postiz: "Postiz",
};

const CATEGORY_KEYS: Record<ReadyBotCategory, LocaleKey> = {
  everyday: "readyBots.category.everyday", work: "readyBots.category.work", writing: "readyBots.category.writing",
  design: "readyBots.category.design", sales: "readyBots.category.sales", personal: "readyBots.category.personal",
};

/** The three kinds of template the panel offers: ready-made teams, multi-role workflows and digital employees. The
 * market's live lists live in the app market panel; this gallery offers the templates built into the app, and points
 * there for everything the market keeps current. */
export type TemplateKind = "teams" | "workflows" | "employee";

export const TEMPLATE_KINDS: readonly TemplateKind[] = ["teams", "workflows", "employee"];

const KIND_KEYS: Record<TemplateKind, { tab: LocaleKey; title: LocaleKey; subtitle: LocaleKey }> = {
  teams: { tab: "templates.kind.teams", title: "templates.team.title", subtitle: "templates.team.subtitle" },
  workflows: { tab: "templates.kind.workflows", title: "templates.workflows.title", subtitle: "templates.workflows.subtitle" },
  employee: { tab: "templates.kind.employee", title: "templates.employee.title", subtitle: "templates.employee.subtitle" },
};

/** One kind's glyph: a team, a workflow, or one employee. */
function KindGlyph({ kind }: { kind: TemplateKind }) {
  const icon = kind === "workflows" ? <Workflow size={19} aria-hidden="true" />
    : kind === "employee" ? <UserRound size={19} aria-hidden="true" />
    : <Users size={19} aria-hidden="true" />;
  return <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-raised text-ink-secondary">{icon}</span>;
}

export function ReadyBotGallery({ search, onDialog, onAdded }: {
  search: string;
  /** The New bot dialog is open over Templates, so Templates must leave its keys alone. */
  onDialog: (open: boolean) => void;
  onAdded: (bot: Bot) => void;
}) {
  const [kind, setKind] = useState<TemplateKind>("teams");
  const [category, setCategory] = useState<ReadyBotCategory | null>(null);
  const { state, dispatch } = useStore();
  const [adding, setAdding] = useState<string | null>(null);
  const [teamAdding, setTeamAdding] = useState<string | null>(null);
  const [teamError, setTeamError] = useState("");
  const [teamAdded, setTeamAdded] = useState("");
  const [mallQuery, setMallQuery] = useState(search);
  const [mallTouched, setMallTouched] = useState(false);
  const [mallGate, setMallGate] = useState<MallHireGate>("idle");
  const [mallSeed, setMallSeed] = useState<string | null>(null);
  useEffect(() => { if (!mallTouched) setMallQuery(search); }, [search, mallTouched]);
  const addExactFromMall = async (match: MallHireMatch) => {
    const added = await addMallHireExact(match, { dispatch });
    if (added.warnings.length) setTeamError(added.warnings.join("\n"));
    const first = added.bots.find((bot) => !bot.hidden);
    if (first) onAdded(first);
  };
  const open = (id: string | null) => {
    if (id !== null && stoppedAtBotLimit(state)) return;
    // A paired device may not read the host's New bot defaults that the review is filled from.
    if (id !== null && window.ogb?.remoteClient?.active) { dispatch({ type: "newBot", onCreated: onAdded }); return; }
    setAdding(id); onDialog(id !== null);
  };
  // 加模板入口的硬门槛在打开后的新建角色对话框里：它按模板名先检索商城，检索完成前不能创建。
  const openCard = (bot: ReadyBot) => {
    setMallTouched(true);
    setMallQuery(`${bot.name} ${bot.title}`.trim());
    setMallGate("ready");
    open(bot.id);
  };
  const addTeam = async (template: TeamTemplate) => {
    if (teamAdding || stoppedAtBotLimit(state)) return;
    setTeamError("");
    setTeamAdded("");
    setTeamAdding(template.id);
    try {
      const result = await addTemplate(teamTemplateManifest(template), dispatch);
      const name = result.first?.name ?? template.name;
      setTeamAdded(t("templates.team.added", { name, count: result.bots.length }));
      if (result.first) onAdded(result.first);
    } catch (cause) {
      if (isBotLimitRefusal(cause)) return void showBotLimit();
      setTeamError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setTeamAdding(null);
    }
  };
  const nativeBots = localizedReadyBots();
  const employees = localizedEmployeeTemplates();
  const teams = localizedTeamTemplates();
  const visible = nativeBots.filter((bot) => (!category || bot.category === category) && matchesReadyBot(bot, search));
  const visibleEmployees = employees.filter((bot) => matchesReadyBot(bot, search));
  const visibleTeams = teams.filter((template) => matchesTeamTemplate(template, search));
  // The built-in templates the panel offers: one set per kind, searched together.
  const counts: Record<TemplateKind, number> = {
    teams: (category ? visible : nativeBots.filter((bot) => matchesReadyBot(bot, search))).length,
    workflows: visibleTeams.length,
    employee: visibleEmployees.length,
  };
  // A search that matched another kind moves to it, so typing "customer" never lands on an empty tab.
  useEffect(() => {
    if (!search.trim() || counts[kind] > 0) return;
    const next = TEMPLATE_KINDS.find((candidate) => counts[candidate] > 0);
    if (next) setKind(next);
    // The kind is only redirected when the search itself changes, never over a tab the person chose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);
  // A search that matches nothing anywhere leaves the section out of Templates, as one gallery of templates.
  if (search.trim() && visibleTeams.length === 0 && visibleEmployees.length === 0 && nativeBots.filter((bot) => matchesReadyBot(bot, search)).length === 0) return null;
  const copy = KIND_KEYS[kind];
  const shown = kind === "teams" ? visible : kind === "workflows" ? visibleTeams : visibleEmployees;
  const employeeCard = (bot: ReadyBot) => <article key={bot.id} data-employee-template={bot.id} className="flex flex-col rounded-2xl border border-hairline/40 bg-card p-4">
    <div className="flex items-center gap-3">
      <MengAvatar color={bot.look.color} bodyId={bot.look.mascotBody} size={40} animated={false} label={bot.name} />
      <div className="min-w-0 flex-1">
        <h4 className="truncate text-[14px] font-medium text-ink">{bot.name}</h4>
        <p className="truncate text-[12px] text-ink-secondary">{bot.title}</p>
      </div>
      <button type="button" onClick={() => void openCard(bot)} aria-label={t("readyBots.addAria", { name: bot.name, title: bot.title })}
        className="flex h-8 shrink-0 items-center gap-1 rounded-full bg-raised px-3 text-[13px] font-medium text-ink hover:bg-raised-hover focus-visible:outline-2 focus-visible:outline-accent">
        <Plus size={14} aria-hidden="true" />{t("readyBots.add")}
      </button>
    </div>
    <p className="mt-3 text-[13px] leading-[1.45] text-ink-secondary">{bot.description}</p>
    <p className="mt-2 text-[12px] italic text-ink-tertiary">{t("readyBots.try", { prompt: bot.tryAsking[0]! })}</p>
  </article>;
  const teamCard = (template: TeamTemplate) => <article key={template.id} data-team-template={template.id} className="flex flex-col rounded-2xl border border-hairline/40 bg-card p-4">
    <div className="flex items-center gap-3">
      <KindGlyph kind="workflows" />
      <div className="min-w-0 flex-1">
        <h4 className="truncate text-[14px] font-medium text-ink">{template.name}</h4>
        <p className="truncate text-[12px] text-ink-secondary">{t("templates.botCount", { count: template.members.length })}</p>
      </div>
      <button type="button" onClick={() => void addTeam(template)} disabled={teamAdding !== null}
        aria-label={t("templates.addTeamAria", { name: template.name })}
        className="flex h-8 shrink-0 items-center gap-1 rounded-full bg-accent px-3 text-[13px] font-medium text-white hover:brightness-110 disabled:opacity-60">
        {teamAdding === template.id ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />}
        {teamAdding === template.id ? t("templates.importing") : t("templates.addTeam")}
      </button>
    </div>
    <p className="mt-3 text-[13px] leading-[1.45] text-ink-secondary">{template.description}</p>
    <p className="mt-2 text-[12px] text-ink-tertiary">{template.members.map((member) => `${member.name} · ${member.title}`).join("，")}</p>
  </article>;
  return <section className="mb-8" aria-labelledby="ready-bots-title" data-mall-gate={mallGate}>
    <div className="mb-3">
      <MallHireStep compact query={mallQuery} onQueryChange={(value) => { setMallTouched(true); setMallQuery(value); setMallGate("idle"); }}
        onGate={setMallGate} onExact={addExactFromMall}
        onApprox={(match) => setMallSeed([match.candidate.name, match.candidate.title].filter(Boolean).join(" "))}
        onSelfBuild={() => setMallSeed("")} />
    </div>
    <div className="mb-3 mt-1 flex w-fit rounded-xl bg-raised/70 p-1" role="tablist" aria-label={t("templates.kinds")}>
      {TEMPLATE_KINDS.map((value) => <button key={value} type="button" role="tab" aria-selected={kind === value}
        data-template-kind={value} onClick={() => setKind(value)}
        className={cn("rounded-lg px-3.5 py-1.5 text-[13px] transition-colors",
          kind === value ? "bg-card text-ink shadow-sm" : "text-ink-secondary hover:text-ink")}>
        {t(KIND_KEYS[value].tab)}
      </button>)}
    </div>
    <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
      <div className="min-w-0">
        <h3 id="ready-bots-title" className="text-[12px] font-medium text-ink-secondary">{t(copy.title)}</h3>
        <p className="text-[12px] text-ink-tertiary">{t(copy.subtitle)}</p>
      </div>
      <button type="button" data-open-market-hub onClick={() => openMarketHub("templates")}
        aria-label={t("marketHub.openMarketHub")}
        className="flex shrink-0 items-center gap-1 text-[12px] font-medium text-accent-text hover:underline">
        {t("marketHub.openMarketHub")}<ArrowUpRight size={13} aria-hidden="true" />
      </button>
    </div>
    {kind === "teams" && <>
      <div className="mb-3 mt-2 flex flex-wrap gap-1.5" role="group" aria-label={t("readyBots.categories")}>
        {[null, ...READY_BOT_CATEGORIES].map((value) => <button key={value ?? "all"} type="button" aria-pressed={category === value}
          onClick={() => setCategory(value)}
          className={cn("rounded-full px-3 py-1 text-[13px] transition-colors",
            category === value ? "bg-ink text-panel" : "bg-raised/70 text-ink-secondary hover:text-ink")}>
          {value ? t(CATEGORY_KEYS[value]) : t("readyBots.all")}
        </button>)}
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
        {visible.map((bot) => <article key={bot.id} data-ready-bot={bot.id} className="flex flex-col rounded-2xl border border-hairline/40 bg-card p-4">
          <div className="flex items-center gap-3">
            <MengAvatar color={bot.look.color} bodyId={bot.look.mascotBody} size={40} animated={false} label={bot.name} />
            <div className="min-w-0 flex-1">
              <h4 className="truncate text-[14px] font-medium text-ink">{bot.name}</h4>
              <p className="truncate text-[12px] text-ink-secondary">{bot.title} · {t(CATEGORY_KEYS[bot.category])}</p>
            </div>
            <button type="button" onClick={() => void openCard(bot)} aria-label={t("readyBots.addAria", { name: bot.name, title: bot.title })}
              className="flex h-8 shrink-0 items-center gap-1 rounded-full bg-raised px-3 text-[13px] font-medium text-ink hover:bg-raised-hover focus-visible:outline-2 focus-visible:outline-accent">
              <Plus size={14} aria-hidden="true" />{t("readyBots.add")}
            </button>
          </div>
          <p className="mt-3 text-[13px] leading-[1.45] text-ink-secondary">{bot.description}</p>
          <p className="mt-2 text-[12px] italic text-ink-tertiary">{t("readyBots.try", { prompt: bot.tryAsking[0]! })}</p>
          {(bot.apps.length > 0 || bot.routines?.length) && <p className="mt-auto pt-2 text-[12px] text-ink-tertiary">
            {[bot.apps.length > 0 && t("readyBots.worksWith", { apps: bot.apps.map((app) => APP_LABELS[app] ?? app).join(", ") }),
              bot.routines?.length && t("readyBots.pausedRoutine")].filter(Boolean).join(" · ")}
          </p>}
        </article>)}
      </div>
    </>}
    {kind === "employee" && <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
      {visibleEmployees.map(employeeCard)}
    </div>}
    {kind === "workflows" && <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
      {visibleTeams.map(teamCard)}
    </div>}
    {teamError && <div role="alert" className="mt-3 rounded-lg bg-danger/10 px-3 py-2 text-[13px] text-danger">{teamError}</div>}
    {teamAdded && <div role="status" className="mt-3 rounded-lg bg-raised/70 px-3 py-2 text-[13px] text-ink-secondary">{teamAdded}</div>}
    {shown.length === 0 && <p className="mt-3 text-[13px] text-ink-secondary">{t("templates.noneFound")}</p>}
    {adding && createPortal(<NewBotDialog readyBotId={adding} onClose={() => open(null)} onCreated={(bot) => { onDialog(false); onAdded(bot); }} />, document.body)}
    {mallSeed !== null && createPortal(<NewBotDialog initialMallQuery={mallSeed} onClose={() => setMallSeed(null)} onCreated={(bot) => { setMallSeed(null); onAdded(bot); }} />, document.body)}
  </section>;
}
