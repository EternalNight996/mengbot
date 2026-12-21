// Append-only usage rows under <data>/usage/ (0600): bookkeeping never fails the turn, and rows never carry message text.
import { personOf } from "./usage-attribution.ts";
import { isLegacyMediaRow } from "./media-row.ts";
import { readFileSync } from "node:fs";
import { appendFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { TraceParent, TraceStatus, TraceUsageStatus } from "../../shared/usage-trace.ts";
import type { ResolvedSender } from "../../shared/wire.ts";
import type { CostSource } from "../model/model-prices.ts";
import { ledgerCost, ledgerUnitCost } from "../model/model-prices.ts";
import { billableFor, PRICE_UNITS, priceFor, unitBillableFor, unitOf, type PriceList, type PriceUnit } from "../prices.ts";
import type { RequestAuth } from "../request-auth.ts";

/** `helper`: a job the helper model wrote for `botId`, kept apart from `bot` so its cost reads on its own. */
/** `email` on an owner, routine, bot or helper row: the person it was spent for (`usage-attribution.ts`), such as the
 * person whose turn delegated to it. */
export type UsageTrigger =
  | { kind: "user"; email?: string; label?: string }
  | { kind: "owner"; email?: string }
  | { kind: "routine"; routineId?: string; label?: string; runId?: string; email?: string }
  | { kind: "bot"; botId?: string; email?: string }
  | { kind: "helper"; botId?: string; job?: string; email?: string };

export interface UsageRow {
  at: string;
  botId: string;
  botName: string;
  threadId: string;
  instanceId: string;
  driverKind: string;
  model: string;
  input: number;
  output: number;
  cachedInput?: number;
  promptBytes?: { stable: number; volatile: number };
  /** True when no provider reported tokens and this row's input is our own estimate from the prompt we measured. */
  inputEstimated?: boolean;
  /**
   * What this row's quantity is measured in: tokens for a chat model (the default), seconds for a call, characters for
   * speech, pictures for an image, minutes where a vendor bills that way. Absent means tokens.
   */
  unit?: PriceUnit;
  /**
   * The measured quantity in `unit` — the seconds a call stayed open, the characters spoken, the pictures made. A token
   * row keeps its quantity in `input`/`output` instead, so a reader never adds tokens to seconds.
   */
  units?: number;
  costUsd: number | null;
  costSource?: CostSource;
  trigger: UsageTrigger;
  /** The bot's department when the row was booked. */
  section?: string;
  /** Trace fields, on rows booked since traces were recorded: older rows have none and show as untimed. */
  turnId?: string;
  startedAt?: string;
  endedAt?: string;
  /** The turn that delegated, handed off or resumed into this one. */
  parent?: TraceParent;
  outcome?: { status: TraceStatus; reason?: string };
  steps?: number;
  tools?: number;
  toolErrors?: number;
  cacheWrite?: number;
  reasoning?: number;
  contextTokens?: number;
  contextWindow?: number;
  usageStatus?: TraceUsageStatus;
}

export type UsageGroupBy = "bot" | "model" | "user" | "day" | "engine" | "routine" | "department";
export const USAGE_GROUPINGS: readonly UsageGroupBy[] = ["bot", "model", "user", "day", "engine", "routine", "department"];

export interface UsageGroup {
  key: string;
  label: string;
  turns: number;
  input: number;
  output: number;
  cachedInput: number;
  costUsd: number | null;
  estimatedUsd: number | null;
  unpriced: number;
  billableUsd: number | null;
  /**
   * Quantities the rows measured, one entry per billing unit: seconds of calls, characters of speech, pictures made.
   * Token rows keep their counts in `input`/`output` above, so no reader ever adds a token to a second — a call and a
   * chat turn in the same group stay two numbers, not one made-up total.
   */
  units: Partial<Record<PriceUnit, number>>;
  /** The rows' money split by the same meters, so a group can say "12 分 30 秒 · $0.02/秒" instead of one bare total. */
  unitCostUsd: Partial<Record<PriceUnit, number>>;
  /** Which bots and engines (instances) contributed rows to this group, for attribution on a model row. */
  sources: UsageGroupSource[];
  /** Older standalone picture/video rows in this group whose model or quantity was not recorded faithfully. */
  legacyMedia: number;
}

export interface UsageGroupSource {
  botId: string;
  botName: string;
  driverKind: string;
  instanceId: string;
}

export interface UsageSummary {
  groups: UsageGroup[];
  total: UsageGroup;
}

const DIR = "usage";
const MAX_RANGE_DAYS = 366;
const DAY_MS = 24 * 60 * 60_000;
const writeQueues = new Map<string, Promise<void>>();

const clean = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
const finiteOrNull = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
/** A measured quantity: seconds, characters, pictures. Not truncated, since a vendor may bill a fractional minute. */
const cleanUnits = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : 0;
/** A row's meter; anything unrecognized (or missing) is the per-token chat price every row had before units existed. */
const normalizeUnit = (value: unknown): PriceUnit =>
  typeof value === "string" && (PRICE_UNITS as readonly string[]).includes(value) ? (value as PriceUnit) : "token";

const promptBytesOf = (value: unknown): { stable: number; volatile: number } | null => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as { stable?: unknown; volatile?: unknown };
  return typeof record.stable === "number" && typeof record.volatile === "number"
    ? { stable: clean(record.stable), volatile: clean(record.volatile) }
    : null;
};

/** A rough token count for a prompt measured in bytes: four bytes to a token is the usual English/Chinese blend. */
export function estimatePromptTokens(promptBytes: { stable: number; volatile: number } | null | undefined): number | null {
  if (!promptBytes) return null;
  const bytes = (Number(promptBytes.stable) || 0) + (Number(promptBytes.volatile) || 0);
  return bytes > 0 ? Math.ceil(bytes / 4) : null;
}

/** What an agent reported about a turn when it named no token counts: its context readings, and the reply text it wrote. */
export interface ContextSpend {
  /** The context the turn started from, when a previous turn's reading names it. */
  baseline?: number | null;
  /** One reading per model call, in order, as the agent reported the context it then held. */
  samples: readonly number[];
  /** UTF-8 bytes of the assistant and reasoning text the turn streamed, for the output estimate. */
  outputBytes?: number;
}

/**
 * An ACP agent such as DeepSeek or Kimi reports only how much of its window it holds (`usage_update`), never the token
 * counts of a call. It still paid for them: every call of the turn re-sent the context the previous call left behind, and
 * the text the turn wrote is its output. Reading the samples that way books the turn instead of a row of zeros, and
 * `costSource` stays `estimated`, so no reader mistakes it for a vendor's own figure.
 */
export function estimateContextSpend(spend: ContextSpend): { input: number; output: number; cachedInput: number } | null {
  const samples = (spend.samples ?? []).filter((value) => typeof value === "number" && Number.isFinite(value) && value > 0);
  if (!samples.length) return null;
  const baseline = clean(spend.baseline);
  let sent = baseline > 0 ? baseline : samples[0]!;
  let input = 0;
  let firstCall = 0;
  for (const [index, sample] of samples.entries()) {
    if (index === 0) firstCall = sent;
    input += sent;
    sent = clean(sample);
  }
  // 只有第一次调用是「全新前缀」，后面每一次重发的都是从第二次起就存在的前缀：厂商的上下文缓存命中就是这部分。
  // 按原价给全部重发计价会把成本算高（DeepSeek 的缓存命中价约为原价十分之一），所以单独记成 cachedInput。
  const cachedInput = Math.max(0, input - firstCall);
  return input > 0 ? { input, output: Math.ceil(clean(spend.outputBytes) / 4), cachedInput } : null;
}

export function monthKey(at: Date): string {
  return `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function usageFileFor(dataDir: string, at: Date): string {
  return join(dataDir, DIR, `${monthKey(at)}.jsonl`);
}

export function usageRowKey(row: Pick<UsageRow, "at" | "threadId" | "botId">): string {
  return `${row.at}|${row.threadId}|${row.botId}`;
}

/**
 * Books one row. `estimate` (Settings → Experimental) lets an engine that named no tokens be booked from the prompt we
 * measured; `prices` is the operator's own price list, used to price a call, a piece of speech or a picture from the
 * quantity it measured. With no rate in it the row stays unpriced, which is not the same as free.
 */
export function appendUsage(
  dataDir: string,
  row: Omit<UsageRow, "at"> & { at?: string },
  options: { estimate?: boolean; prices?: PriceList | null } = {},
): Promise<boolean> {
  const { promptBytes: rawPromptBytes, ...rest } = row;
  const promptBytes = promptBytesOf(rawPromptBytes);
  const unit = normalizeUnit(row.unit);
  const record: UsageRow = {
    ...rest,
    at: row.at ?? new Date().toISOString(),
    input: clean(row.input),
    output: clean(row.output),
    ...(typeof row.cachedInput === "number" ? { cachedInput: clean(row.cachedInput) } : {}),
    ...(promptBytes ? { promptBytes } : {}),
    costUsd: finiteOrNull(row.costUsd),
  };
  // The meter and the quantity travel together, and neither is guessed: a row written without them is a token row.
  delete record.unit;
  delete record.units;
  if (unit !== "token") {
    record.unit = unit;
    record.units = cleanUnits(row.units);
  }
  if (record.costUsd === null) delete record.costSource;
  else record.costSource = row.costSource === "estimated" ? "estimated" : "reported";
  // A writer that priced a call from tokens books 0 and calls it reported. The quantity is the only honest basis there:
  // arriving at zero with no tokens counted means the figure came from the wrong meter, so it is priced from units.
  if (unit !== "token" && record.costUsd === 0 && record.input === 0 && record.output === 0) {
    record.costUsd = null;
    delete record.costSource;
  }
  // A call, a piece of speech, a picture: priced from the quantity it measured and the per-unit rate, never from tokens.
  // With no rate known the row stays unpriced — a quantity times a guessed figure would read as a real bill.
  if (record.costUsd === null && unit !== "token") {
    const priced = ledgerUnitCost({ driverKind: record.driverKind, model: record.model, units: record.units ?? 0, costUsd: null }, options.prices ?? null);
    if (priced.costUsd !== null) {
      record.costUsd = priced.costUsd;
      record.costSource = priced.costSource ?? "estimated";
    }
  }
  // A turn whose engine named no tokens still spent them: book the prompt MengBot measured, and say on the row that the
  // figure is ours, so the usage page marks it as an estimate instead of reading the row as a measured zero.
  // Experimental switch: an engine that names no tokens is booked from the prompt we measured, unless the person
  // turned that estimate off in Settings → Experimental.
  if (options.estimate !== false && unit === "token" && record.input === 0 && record.output === 0) {
    const estimated = estimatePromptTokens(promptBytes);
    if (estimated !== null) {
      record.input = estimated;
      record.inputEstimated = true;
      // A price that multiplied zero tokens is not this turn's price: price the estimate from the list instead.
      const repriced = ledgerCost({ ...record, costUsd: null }, null);
      if (repriced.costUsd === null) {
        record.costUsd = null;
        delete record.costSource;
      } else {
        record.costUsd = repriced.costUsd;
        record.costSource = "estimated";
      }
    }
  }
  const previous = writeQueues.get(dataDir) ?? Promise.resolve();
  const attempt = previous.then(() => write(dataDir, record));
  const queued = attempt.then(
    () => undefined,
    () => {
    },
  );
  writeQueues.set(dataDir, queued);
  void queued.finally(() => {
    if (writeQueues.get(dataDir) === queued) writeQueues.delete(dataDir);
  });
  return attempt.then(() => true, () => false);
}

async function write(dataDir: string, record: UsageRow): Promise<void> {
  await mkdir(join(dataDir, DIR), { recursive: true, mode: 0o700 });
  await appendFile(usageFileFor(dataDir, new Date(record.at)), JSON.stringify(record) + "\n", { mode: 0o600 });
}

export async function flushUsageLedger(dataDir: string): Promise<void> {
  await writeQueues.get(dataDir);
}

const isTrigger = (value: unknown): value is UsageTrigger =>
  typeof value === "object" && value !== null && typeof (value as UsageTrigger).kind === "string";

export const isUsageRow = (value: unknown): value is UsageRow =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as UsageRow).at === "string" &&
  typeof (value as UsageRow).botId === "string" &&
  typeof (value as UsageRow).model === "string" &&
  typeof (value as UsageRow).input === "number" &&
  typeof (value as UsageRow).output === "number" &&
  isTrigger((value as UsageRow).trigger);

export function monthsBetween(from: Date, to: Date): string[] {
  const keys: string[] = [];
  const cursor = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1));
  while (cursor.getTime() <= to.getTime()) {
    keys.push(monthKey(cursor));
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return keys;
}

export function readUsage(dataDir: string, range: { from: Date; to: Date }): UsageRow[] {
  const rows: UsageRow[] = [];
  const from = range.from.getTime();
  const to = range.to.getTime();
  for (const key of monthsBetween(range.from, range.to)) {
    let text: string;
    try {
      text = readFileSync(join(dataDir, DIR, `${key}.jsonl`), "utf8");
    } catch {
      continue;
    }
    for (const line of text.split("\n")) {
      if (!line) continue;
      try {
        const value: unknown = JSON.parse(line);
        if (!isUsageRow(value)) continue;
        const at = Date.parse(value.at);
        if (at >= from && at <= to) rows.push(value);
      } catch {
      }
    }
  }
  return rows;
}

export function parseUsageRange(from: string | null | undefined, to: string | null | undefined, now = new Date()): { from: Date; to: Date } | null {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/;
  const parse = (value: string, endOfDay: boolean): Date | null => {
    const match = day.exec(value);
    if (!match) return null;
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), endOfDay ? 23 : 0, endOfDay ? 59 : 0, endOfDay ? 59 : 0, endOfDay ? 999 : 0));
    // Reject 2026-02-31 style rollovers.
    return date.getUTCMonth() === Number(match[2]) - 1 && date.getUTCDate() === Number(match[3]) ? date : null;
  };
  const start = from ? parse(from, false) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = to ? parse(to, true) : now;
  if (!start || !end || start.getTime() > end.getTime()) return null;
  if (end.getTime() - start.getTime() > MAX_RANGE_DAYS * DAY_MS) return null;
  return { from: start, to: end };
}

export function usageTriggerFor(auth: RequestAuth): UsageTrigger {
  return auth.kind === "session"
    ? { kind: "user", ...(auth.session.email ? { email: auth.session.email } : {}), label: auth.session.label }
    : { kind: "owner" };
}

export function queuedTurnTrigger(item: { trigger?: UsageTrigger; sender?: ResolvedSender; peerAsk?: unknown }): UsageTrigger | undefined {
  if (item.trigger) return item.trigger;
  if (item.peerAsk) return undefined;
  return item.sender ? { kind: "user", label: item.sender.name } : { kind: "owner" };
}

export function triggerKey(trigger: UsageTrigger): string {
  switch (trigger.kind) {
    case "user":
      return `user:${(trigger.email ?? trigger.label ?? "").toLowerCase() || "unknown"}`;
    case "owner":
      return "owner";
    case "routine":
      return `routine:${trigger.routineId ?? trigger.label ?? "unknown"}`;
    case "helper":
      return "helper";
    default:
      return "bot";
  }
}

export function triggerLabel(trigger: UsageTrigger): string {
  switch (trigger.kind) {
    case "user":
      return trigger.email ?? trigger.label ?? "Signed-in user";
    case "owner":
      return "This computer";
    case "routine":
      return `Routine: ${trigger.label ?? trigger.routineId ?? "unknown"}`;
    case "helper":
      return "Helper model";
    default:
      return "Bot to bot";
  }
}

function groupOf(row: UsageRow, groupBy: UsageGroupBy): { key: string; label: string } {
  switch (groupBy) {
    case "bot":
      return { key: `bot:${row.botId}`, label: row.botName || row.botId };
    case "model":
      return { key: `model:${row.driverKind}/${row.model}`, label: row.model };
    case "user": {
      // A routine's or a teammate's work for a known person counts as theirs.
      const email = personOf(row.trigger);
      return email ? { key: `user:${email.toLowerCase()}`, label: email } : { key: triggerKey(row.trigger), label: triggerLabel(row.trigger) };
    }
    case "day":
      return { key: `day:${row.at.slice(0, 10)}`, label: row.at.slice(0, 10) };
    case "routine":
      return row.trigger.kind === "routine"
        ? { key: triggerKey(row.trigger), label: row.trigger.label ?? row.trigger.routineId ?? "unknown" }
        : { key: "manual", label: "Not from a routine" };
    case "department":
      return { key: `department:${row.section ?? ""}`, label: row.section ?? "" };

    default:
      return { key: `engine:${row.driverKind}`, label: row.driverKind };
  }
}

function emptyGroup(key: string, label: string): UsageGroup {
  return { key, label, turns: 0, input: 0, output: 0, cachedInput: 0, costUsd: null, estimatedUsd: null, unpriced: 0, billableUsd: null, units: {}, unitCostUsd: {}, sources: [], legacyMedia: 0 };
}

export function costSourceOf(row: Pick<UsageRow, "costUsd" | "costSource">): CostSource | null {
  if (finiteOrNull(row.costUsd) === null) return null;
  return row.costSource === "estimated" ? "estimated" : "reported";
}

function add(group: UsageGroup, row: UsageRow, prices: PriceList | null): void {
  group.turns += 1;
  const botName = row.botName || row.botId;
  const instanceId = row.instanceId || row.driverKind;
  if (!group.sources.some((source) => source.botId === row.botId && source.driverKind === row.driverKind && source.instanceId === instanceId)) {
    group.sources.push({ botId: row.botId, botName, driverKind: row.driverKind, instanceId });
  }
  if (isLegacyMediaRow(row)) group.legacyMedia += 1;
  // Tokens and seconds never share a counter: a group holding both keeps two figures, each in its own column.
  const meter = unitOf(row);
  const quantity = cleanUnits(row.units);
  if (meter === "token") {
    group.input += clean(row.input);
    group.output += clean(row.output);
    group.cachedInput += clean(row.cachedInput);
  } else {
    group.units[meter] = (group.units[meter] ?? 0) + quantity;
  }
  const cost = finiteOrNull(row.costUsd);
  if (cost === null) group.unpriced += 1;
  else {
    group.costUsd = (group.costUsd ?? 0) + cost;
    group.unitCostUsd[meter] = (group.unitCostUsd[meter] ?? 0) + cost;
    if (costSourceOf(row) === "estimated") group.estimatedUsd = (group.estimatedUsd ?? 0) + cost;
  }
  // What the operator's list would charge for it: per million tokens for a chat model, per unit for the voice and picture
  // models it has a unit price for. A model it prices neither way adds nothing rather than a zero. 分时价按这笔账发生的
  // 时间选档，否则一个月里跨高峰/空闲的同一模型会被按今天的档位统一估价。
  const at = new Date(row.at);
  const billable = !prices ? null
    : meter === "token" ? billableFor(row, prices, Number.isNaN(at.getTime()) ? new Date() : at)
      : unitBillableFor(quantity, priceFor(row, prices));
  if (billable !== null) group.billableUsd = (group.billableUsd ?? 0) + billable;
}

export function summarizeUsage(rows: UsageRow[], groupBy: UsageGroupBy, prices: PriceList | null = null): UsageSummary {
  const groups = new Map<string, UsageGroup>();
  const total = emptyGroup("total", "total");
  for (const row of rows) {
    const { key, label } = groupOf(row, groupBy);
    let group = groups.get(key);
    if (!group) {
      group = emptyGroup(key, label);
      groups.set(key, group);
    }
    add(group, row, prices);
    add(total, row, prices);
  }
  const ordered = [...groups.values()];
  if (groupBy === "day") ordered.sort((a, b) => a.key.localeCompare(b.key));
  else {
    ordered.sort((a, b) => {
      const costA = a.costUsd ?? Number.NEGATIVE_INFINITY;
      const costB = b.costUsd ?? Number.NEGATIVE_INFINITY;
      return costB - costA || b.input + b.output - (a.input + a.output);
    });
  }
  return { groups: ordered, total };
}

export function csvCell(value: string | number | null): string {
  if (value === null) return "";
  const text = String(value);
  // A leading formula character is neutralised, so a spreadsheet never executes a bot name or an email.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/**
 * The meter a row's quantity is in, the quantity itself, and the per-unit rate its money works out to.
 *
 * A token row leaves the quantity empty — its counts are already in the token columns — so a spreadsheet never adds a
 * token to a second. The extra columns appear only in a file that books a call, a piece of speech or a picture, so an
 * export of chat turns alone keeps the shape it has always had.
 */
function unitCells(row: UsageRow): Array<string | number | null> {
  const meter = unitOf(row);
  if (meter === "token") return ["token", null, null];
  const quantity = cleanUnits(row.units);
  const cost = finiteOrNull(row.costUsd);
  const rate = cost !== null && quantity > 0 ? Math.round((cost / quantity) * 1e6) / 1e6 : null;
  return [meter, quantity, rate];
}

export function usageCsv(rows: UsageRow[], prices: PriceList | null = null): string {
  const withUnits = rows.some((row) => unitOf(row) !== "token");
  const header = ["time", "bot", "model", "engine", "triggered_by", "input_tokens", "output_tokens", "cached_input_tokens", "cost_usd", "cost_source", ...(prices ? ["billable_usd"] : []), "thread", "department", "person", ...(withUnits ? ["unit", "units", "unit_rate_usd"] : [])];
  const lines = [header.join(",")];
  for (const row of rows) {
    lines.push([
      row.at,
      row.botName || row.botId,
      row.model,
      row.driverKind,
      triggerLabel(row.trigger),
      clean(row.input),
      clean(row.output),
      clean(row.cachedInput),
      finiteOrNull(row.costUsd),
      costSourceOf(row),
      ...(prices ? [billableFor(row, prices)] : []),
      row.threadId,
      row.section ?? "",
      personOf(row.trigger) ?? "",
      ...(withUnits ? unitCells(row) : []),
    ].map(csvCell).join(","));
  }
  return lines.join("\n") + "\n";
}
