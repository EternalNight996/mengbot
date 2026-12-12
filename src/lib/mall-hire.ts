// 商城硬前置的检索内核：把一个岗位名/职责描述，同时对照内置模板与市场目录，分出
// 可直接添加（exact）、近似（approx）、无匹配（none）和商城不可用（offline）四态。
// 这里只有纯函数与一次只读加载，不发任何写请求，便于单测覆盖四态。
import type { BotDerivedFrom, ModelSelection } from "../../shared/wire";
import type { BotSkillTemplate } from "../../shared/new-bot-defaults";
import type { ToolScope } from "../../shared/tool-scope";
import type { MarketLibraryKind, MarketTemplateEntry } from "../../shared/market-templates";
import { localizedEmployeeTemplates, localizedReadyBots, type ReadyBot } from "./ready-bots";
import { localizedTeamTemplates, type TeamTemplate, type TeamTemplateMember } from "./team-templates";
import { loadMarketTemplates } from "./template-market";

export type MallHireState = "exact" | "approx" | "none" | "offline";

/** What the hiring entry searches by default: the three libraries that carry people. */
export const MALL_HIRE_KINDS: readonly MarketLibraryKind[] = ["staff", "teams", "workflows"];

export type MallHireCandidate =
  | {
    key: string;
    install: "builtin-bot";
    kind: "employee";
    name: string;
    title: string;
    description: string;
    /** Empty for a built-in template; the panel shows its own localized label. */
    source: string;
    tags: string[];
    ready: ReadyBot;
    soul: string;
  }
  | {
    key: string;
    install: "builtin-team";
    kind: "teams";
    name: string;
    title: string;
    description: string;
    source: string;
    tags: string[];
    team: TeamTemplate;
  }
  | {
    key: string;
    install: "market-template";
    kind: MarketLibraryKind;
    name: string;
    title: string;
    description: string;
    source: string;
    tags: string[];
    entry: MarketTemplateEntry;
  };

/** The useful fields one candidate can prefill. Only what the template actually carries; nothing is invented. */
export interface MallDerivedFields {
  title?: string;
  description?: string;
  soul?: string;
  skills?: BotSkillTemplate[];
  toolScope?: ToolScope;
  modelSelection?: ModelSelection;
}

export interface MallHireMatch {
  candidate: MallHireCandidate;
  /** 1 = the same role; lower = only related. */
  score: number;
  derived: MallDerivedFields;
}

export interface MallHireResult {
  query: string;
  state: MallHireState;
  exact: MallHireMatch[];
  approx: MallHireMatch[];
  /** Set when the market could not be read at all; built-in matches may still be here. */
  offlineReason?: string;
}

export interface MallHireOptions {
  /** This build's own templates; defaults to the localized ready-made people and teams. */
  builtIn?: () => MallHireCandidate[];
  /** The market's candidates, or null when it cannot be read. */
  market?: () => Promise<MallHireCandidate[] | null>;
}

const EXACT_SCORE = 0.82;
const APPROX_SCORE = 0.3;
const MAX_EACH = 6;

/** Hiring words carry no role meaning; dropping them keeps "招聘一个数据分析师" about 数据分析师. */
const HIRING_WORDS = /(招聘|招募|新建|创建|新增|添加|一个|一位|一名|岗位|职位|角色|员工|同事|机器人|帮我|帮忙|需要|想要|我要|我想|麻烦|请|负责|工作|相关|的|和|与|及|或)/gu;

export function normalizeMallHireText(value: string): string {
  return (value ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(HIRING_WORDS, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function compact(value: string): string {
  return value.replace(/\s+/gu, "");
}

function grams(text: string): Set<string> {
  const value = compact(text);
  const out = new Set<string>();
  if (!value) return out;
  if (/[\u3400-\u9fff]/u.test(value)) {
    if (value.length <= 2) out.add(value);
    else for (let index = 0; index < value.length - 1; index += 1) out.add(value.slice(index, index + 2));
  } else {
    for (const word of value.split(/\s+/u)) if (word) out.add(word);
  }
  return out;
}

function dice(left: Set<string>, right: Set<string>): number {
  if (!left.size || !right.size) return 0;
  let shared = 0;
  for (const item of left) if (right.has(item)) shared += 1;
  return (2 * shared) / (left.size + right.size);
}

function characterCoverage(query: string, candidate: string): number {
  const asked = new Set([...compact(query)]);
  if (!asked.size) return 0;
  const found = new Set([...compact(candidate)]);
  let shared = 0;
  for (const character of asked) if (found.has(character)) shared += 1;
  return shared / asked.size;
}

function wordsOf(value: string): string[] {
  return value.split(/\s+/u).filter(Boolean);
}

/** Latin text matches by word, not by shared letters: "welder" is not "delivery". A four-letter prefix counts as the
 * same word so "analyse"/"analysis" still meet. */
function wordOverlap(query: string, candidate: string): number {
  const asked = wordsOf(query);
  const other = wordsOf(candidate);
  if (!asked.length || !other.length) return 0;
  let shared = 0;
  for (const word of asked) {
    if (other.some((candidateWord) => candidateWord === word
      || (word.length >= 4 && candidateWord.length >= 4
        && (candidateWord.startsWith(word) || word.startsWith(candidateWord))))) shared += 1;
  }
  return shared / asked.length;
}

/** How much one candidate's field is about the asked role. 1 means the same words. */
export function mallHireSimilarity(query: string, field: string): number {
  const asked = normalizeMallHireText(query);
  const other = normalizeMallHireText(field);
  if (!asked || !other) return 0;
  if (asked === other) return 1;
  const contains = other.includes(asked) || asked.includes(other)
    ? Math.min(compact(asked).length, compact(other).length) / Math.max(compact(asked).length, compact(other).length)
    : 0;
  if (!/[\u3400-\u9fff]/u.test(asked) && !/[\u3400-\u9fff]/u.test(other)) {
    return Math.max(wordOverlap(asked, other), contains);
  }
  const coverage = characterCoverage(asked, other);
  const pair = dice(grams(asked), grams(other));
  // Chinese has no spaces: character coverage catches near-misses, bigram dice keeps one shared character from scoring.
  return Math.max(coverage * 0.85 + pair * 0.15, pair, contains, coverage * 0.55);
}

/** Exact means the candidate names this role, not merely shares a word with it. */
function namesTheRole(query: string, candidate: MallHireCandidate): boolean {
  const asked = normalizeMallHireText(query);
  const name = normalizeMallHireText(candidate.name);
  const title = normalizeMallHireText(candidate.title);
  if (!asked) return false;
  if (asked === name || asked === title) return true;
  return [name, title].some((field) => {
    if (!field || !field.includes(asked)) return false;
    const extra = compact(field).length - compact(asked).length;
    return compact(asked).length >= 3 || extra <= 1;
  });
}

function tagsOf(candidate: MallHireCandidate): string[] {
  if (candidate.install === "builtin-team") {
    return candidate.team.members.flatMap((member) => [member.name, member.title]);
  }
  return candidate.tags;
}

/** The fields an "approx" result may prefill: the nearest role's own words, a SOUL fragment, never a whole persona. */
export function mallDerivedFields(candidate: MallHireCandidate, query = ""): MallDerivedFields {
  if (candidate.install === "builtin-bot") {
    return { title: candidate.ready.title, description: candidate.ready.description, soul: soulFragment(candidate.ready.soul) };
  }
  if (candidate.install === "builtin-team") {
    const lead = nearestMember(candidate.team.members, query);
    return lead
      ? { title: lead.title, description: lead.description, soul: soulFragment(lead.soul) }
      : { description: candidate.team.description };
  }
  return {
    title: candidate.entry.category || candidate.entry.title,
    description: candidate.entry.summary,
  };
}

function nearestMember(members: TeamTemplateMember[], query: string): TeamTemplateMember | undefined {
  if (!members.length) return undefined;
  return [...members].sort((left, right) =>
    mallHireSimilarity(query, `${right.name} ${right.title}`) - mallHireSimilarity(query, `${left.name} ${left.title}`))[0];
}

/** 800 characters of the template's own standing instructions, cut at a line boundary; nothing is rewritten. */
export function soulFragment(soul: string): string {
  const text = (soul ?? "").trim();
  if (text.length <= 800) return text;
  const sliced = text.slice(0, 800);
  const line = sliced.lastIndexOf("\n");
  return (line > 240 ? sliced.slice(0, line) : sliced).trimEnd();
}

export interface MallHireClassification {
  exact: MallHireMatch[];
  approx: MallHireMatch[];
}

export function classifyMallHire(query: string, candidates: readonly MallHireCandidate[]): MallHireClassification {
  const asked = normalizeMallHireText(query);
  if (!asked) return { exact: [], approx: [] };
  const scored: MallHireMatch[] = [];
  for (const candidate of candidates) {
    const role = Math.max(
      mallHireSimilarity(query, candidate.name),
      mallHireSimilarity(query, candidate.title),
    );
    const context = Math.max(
      mallHireSimilarity(query, candidate.description),
      mallHireSimilarity(query, tagsOf(candidate).join(" ")),
      0,
    );
    const score = Math.max(role, context * 0.7);
    if (score < APPROX_SCORE) continue;
    scored.push({ candidate, score, derived: mallDerivedFields(candidate, query) });
  }
  scored.sort((left, right) => right.score - left.score);
  const exact: MallHireMatch[] = [];
  const approx: MallHireMatch[] = [];
  for (const match of scored) {
    if (match.score >= EXACT_SCORE || namesTheRole(query, match.candidate)) {
      if (exact.length < MAX_EACH) exact.push(match);
    } else if (approx.length < MAX_EACH) approx.push(match);
  }
  return { exact, approx };
}

/** This build's own catalog, in the language on screen. */
export function builtInMallCandidates(): MallHireCandidate[] {
  const people: MallHireCandidate[] = [...localizedReadyBots(), ...localizedEmployeeTemplates()].map((ready) => ({
    key: `builtin:employee:${ready.id}`,
    install: "builtin-bot",
    kind: "employee",
    name: ready.name,
    title: ready.title,
    description: ready.description,
    source: "",
    tags: [ready.category, ...ready.apps],
    ready,
    soul: ready.soul,
  }));
  const teams: MallHireCandidate[] = localizedTeamTemplates().map((team) => ({
    key: `builtin:teams:${team.id}`,
    install: "builtin-team",
    kind: "teams",
    name: team.name,
    title: `${team.members.length}`,
    description: team.description,
    source: "",
    tags: team.members.flatMap((member) => [member.name, member.title]),
    team,
  }));
  return [...people, ...teams];
}

function marketCandidate(entry: MarketTemplateEntry, kind: MarketLibraryKind): MallHireCandidate {
  let host = "";
  try { host = new URL(entry.detailUrl).hostname; } catch { /* the server already validated it */ }
  return {
    key: `market:${kind}:${entry.id}`,
    install: "market-template",
    kind,
    name: entry.title,
    title: entry.category || entry.title,
    description: entry.summary,
    source: entry.author || host,
    tags: entry.tags,
    entry,
  };
}

/** The three people-carrying market libraries, read through the server's cache. Null when none could be read. */
async function loadHireMarket(): Promise<MallHireCandidate[] | null> {
  const lists = await Promise.all(MALL_HIRE_KINDS.map((kind) => loadMarketTemplates(kind)));
  if (lists.every((list) => list === null)) return null;
  return lists.flatMap((list, index) =>
    (list?.items ?? []).map((entry) => marketCandidate(entry, MALL_HIRE_KINDS[index]!)));
}

/** One search. Never throws: an unreachable market is the offline state, not a broken dialog. */
export async function searchMallHire(query: string, options: MallHireOptions = {}): Promise<MallHireResult> {
  const asked = (query ?? "").trim();
  const builtIn = options.builtIn?.() ?? builtInMallCandidates();
  if (!normalizeMallHireText(asked)) {
    return { query: asked, state: "none", exact: [], approx: [] };
  }
  let market: MallHireCandidate[] | null = null;
  let offlineReason: string | undefined;
  try {
    market = await (options.market ?? loadHireMarket)();
    if (market === null) offlineReason = "market-unreachable";
  } catch {
    market = null;
    offlineReason = "market-unreachable";
  }
  if (market === null) {
    const local = classifyMallHire(asked, builtIn);
    return { query: asked, state: "offline", exact: local.exact, approx: local.approx, offlineReason };
  }
  const merged = classifyMallHire(asked, [...builtIn, ...market]);
  const state: MallHireState = merged.exact.length ? "exact" : merged.approx.length ? "approx" : "none";
  return { query: asked, state, exact: merged.exact, approx: merged.approx };
}

/** The provenance record written to a bot once it is created. */
export function derivedFromFor(candidate: MallHireCandidate, state: "exact" | "approx", modified: boolean): BotDerivedFrom {
  return {
    source: candidate.install === "market-template" ? "market" : "builtin",
    id: candidate.install === "market-template" ? candidate.entry.id : candidate.install === "builtin-bot" ? candidate.ready.id : candidate.team.id,
    name: candidate.name,
    kind: candidate.kind,
    state,
    modified,
    ...(candidate.install === "market-template" ? { detailUrl: candidate.entry.detailUrl } : {}),
    at: Date.now(),
  };
}

/** The hard gate, as code: a search must have finished (any of the four states) or the person must have said the
 * marketplace has nothing suitable. Editing the query closes it again. */
export type MallHireGate = "idle" | "searching" | "ready" | "skipped";

export function mallHireAllowsCreate(gate: MallHireGate): boolean {
  return gate === "ready" || gate === "skipped";
}
