// 把一次商城检索结果真正落地：exact 直接按模板创建，approx 只取字段；两条路都在 bot 上留下 derivedFrom。
import { api, type Action, type Bot } from "@/state/store";
import type { NewBotDefaults } from "../../shared/new-bot-defaults";
import type { BotDerivedFrom, BotVisibility } from "../../shared/wire";
import { BotCreationDraft } from "./bot-creation-draft";
import { createConfiguredBot } from "./create-configured-bot";
import { readyBotTemplate, localizedReadyBot } from "./ready-bots";
import { teamTemplateManifest } from "./team-templates";
import { startingTemplate, type BotDefaultsAnswer } from "./new-bot";
import { addTemplate } from "./template-add";
import { soulFragment, type MallDerivedFields, type MallHireCandidate, type MallHireMatch } from "./mall-hire";
import { t } from "./i18n";

export interface MallAddResult {
  bots: Bot[];
  warnings: string[];
}

/** 把来源写到 bot 上；失败只作为提示，不推翻已经创建的 bot。 */
export async function stampBotDerivedFrom(botId: string, derived: BotDerivedFrom): Promise<string | null> {
  try {
    await api(`/api/bots/${botId}`, { method: "PATCH", body: JSON.stringify({ derivedFrom: derived }) });
    return null;
  } catch (cause) {
    return cause instanceof Error ? cause.message : String(cause);
  }
}

async function stampAll(bots: readonly Bot[], derived: BotDerivedFrom): Promise<string[]> {
  const warnings: string[] = [];
  for (const bot of bots) {
    const failure = await stampBotDerivedFrom(bot.id, derived);
    if (failure) warnings.push(t("mallHire.stampFailed", { name: bot.name, reason: failure }));
  }
  return warnings;
}

async function patchSection(bots: readonly Bot[], section: string | undefined, dispatch: (action: Action) => void): Promise<Bot[]> {
  if (!section || !bots.length) return [...bots];
  const patched: Bot[] = [];
  for (const bot of bots) {
    try {
      const result = await api<{ bot: Bot }>(`/api/bots/${bot.id}`, { method: "PATCH", body: JSON.stringify({ section }) });
      const next = { ...bot, ...result.bot };
      patched.push(next);
      dispatch({ type: "botPatched", bot: next });
    } catch {
      patched.push(bot);
    }
  }
  return patched;
}

function dispatchBots(bots: readonly Bot[], dispatch: (action: Action) => void): void {
  for (const bot of bots) dispatch({ type: "botAdded", bot });
  const first = bots.find((bot) => !bot.hidden);
  if (first) dispatch({ type: "select", id: first.id });
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

/** The useful fields of one market package (or an older team manifest): role text, SOUL fragment and the skills the
 * role references. Tool permissions and model choices are deliberately stripped from packages, so they are never
 * invented here. */
function manifestDerived(value: unknown, installUrl: string | null): MallDerivedFields | null {
  const manifest = asRecord(value);
  if (!manifest) return null;
  const pkg = asRecord(manifest.package);
  const pkgAgent = pkg && Array.isArray(pkg.agents) ? asRecord(pkg.agents[0]) : null;
  const team = asRecord(manifest.team);
  const person = pkgAgent
    ?? (team && Array.isArray(team.members) ? team.members[0] : undefined)
    ?? (Array.isArray(manifest.agents) ? manifest.agents[0] : undefined)
    ?? (Array.isArray(manifest.members) ? manifest.members[0] : undefined);
  const row = asRecord(person);
  if (!row) return null;
  const derived: MallDerivedFields = {};
  if (typeof row.title === "string" && row.title.trim()) derived.title = row.title;
  if (typeof row.description === "string" && row.description.trim()) derived.description = row.description;
  const soul = typeof row.soul === "string" ? row.soul : typeof row.instructions === "string" ? row.instructions : "";
  if (soul.trim()) derived.soul = soulFragment(soul);
  if (pkgAgent && pkg) {
    const names = Array.isArray(pkgAgent.skills) ? pkgAgent.skills.filter((name): name is string => typeof name === "string") : [];
    const entries = asRecord(pkg.skills)?.entries;
    const rows = Array.isArray(entries) ? entries.map(asRecord).filter(Boolean) : [];
    const skills = names.flatMap((name) => {
      const entry = rows.find((candidate) => candidate?.name === name);
      if (!entry || typeof entry.instructions !== "string") return [];
      return [{
        name,
        description: typeof entry.description === "string" ? entry.description : "",
        source: installUrl ?? "market",
        text: entry.instructions,
        enabled: true,
        warnings: [] as string[],
      }];
    });
    if (skills.length) derived.skills = skills;
  }
  return derived;
}

/** A market detail package, read once for an approximate draft. Failures leave the card's own summary in place. */
export async function mallDerivedForMatch(match: MallHireMatch): Promise<MallDerivedFields> {
  const { candidate } = match;
  if (candidate.install !== "market-template" || !candidate.entry.installUrl) return match.derived;
  try {
    const manifest = await api("/api/team-library/github", {
      method: "POST", body: JSON.stringify({ url: candidate.entry.installUrl }),
    });
    const derived = manifestDerived(manifest, candidate.entry.installUrl);
    return derived ? { ...match.derived, ...derived } : match.derived;
  } catch {
    return match.derived;
  }
}

async function createBuiltInBot(ready: Parameters<typeof readyBotTemplate>[1], dispatch: (action: Action) => void,
  section: string | undefined, visibility?: BotVisibility, reportsTo?: string): Promise<Bot[]> {
  const answer = await api<BotDefaultsAnswer>("/api/bot-defaults");
  const template: NewBotDefaults = readyBotTemplate(startingTemplate(answer, false), ready);
  if (section) template.profile.section = section;
  const draft = new BotCreationDraft(template, () => {});
  try {
    const { bot, warnings } = await createConfiguredBot(draft, undefined, undefined, undefined, visibility, reportsTo);
    dispatchBots([bot], dispatch);
    if (warnings.length) dispatch({ type: "error", message: warnings.join("\n") });
    return [bot];
  } finally {
    draft.dispose();
  }
}

/** 一键添加：exact 的模板原样落地，SOUL/职责/技能/权限都来自模板本身。 */
export async function addMallHireExact(match: MallHireMatch, options: {
  dispatch: (action: Action) => void;
  /** 建部门入口：导入后把成员归到这个部门。 */
  section?: string;
  /** 新建角色对话框里已经选好的可见范围与汇报对象，一键添加时要沿用。 */
  visibility?: BotVisibility;
  reportsTo?: string;
  /** 市场安装计数用的来源页。 */
  source?: string;
}): Promise<MallAddResult> {
  const { candidate } = match;
  const warnings: string[] = [];
  if (candidate.install === "builtin-bot") {
    const bots = await createBuiltInBot(localizedReadyBot(candidate.ready), options.dispatch, options.section,
      options.visibility, options.reportsTo);
    warnings.push(...await stampAll(bots, {
      source: "builtin", id: candidate.ready.id, name: candidate.name, kind: candidate.kind,
      state: "exact", modified: false, at: Date.now(),
    }));
    return { bots, warnings };
  }
  let manifest: unknown;
  let source = options.source;
  if (candidate.install === "builtin-team") {
    manifest = teamTemplateManifest(candidate.team);
  } else {
    if (!candidate.entry.installUrl) throw new Error(t("mallHire.installMissing"));
    manifest = await api("/api/team-library/github", {
      method: "POST", body: JSON.stringify({ url: candidate.entry.installUrl }),
    });
    source = source ?? candidate.entry.installUrl;
  }
  const added = await addTemplate(manifest, options.dispatch, source ? { source } : {});
  const bots = await patchSection(added.bots, options.section, options.dispatch);
  const derived: BotDerivedFrom = candidate.install === "market-template"
    ? { source: "market", id: candidate.entry.id, name: candidate.name, kind: candidate.kind, state: "exact", modified: false,
      ...(candidate.entry.detailUrl ? { detailUrl: candidate.entry.detailUrl } : {}), at: Date.now() }
    : { source: "builtin", id: candidate.team.id, name: candidate.name, kind: candidate.kind, state: "exact", modified: false, at: Date.now() };
  warnings.push(...await stampAll(bots, derived));
  return { bots, warnings };
}

/** 近似提取只改草稿里能用的字段，不覆盖名字：名字是这个人自己的。 */
export function applyMallDerived(draft: BotCreationDraft, derived: MallDerivedFields): void {
  const patch: Record<string, unknown> = {};
  if (derived.title?.trim()) patch.title = derived.title.trim();
  if (derived.description?.trim()) patch.description = derived.description.trim();
  if (derived.soul?.trim()) patch.soul = derived.soul.trim();
  if (derived.skills?.length) {
    const names = new Set(draft.template.skills.map((skill) => skill.name));
    draft.template.skills = [...draft.template.skills, ...derived.skills.filter((skill) => !names.has(skill.name))];
  }
  if (derived.toolScope) patch.toolScope = derived.toolScope;
  if (derived.modelSelection) patch.modelSelection = derived.modelSelection;
  if (Object.keys(patch).length) draft.patch(patch as Parameters<typeof draft.patch>[0]);
  else draft.patch({});
}

export type { MallHireCandidate };
