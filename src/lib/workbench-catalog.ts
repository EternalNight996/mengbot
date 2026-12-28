// Browser-side authoritative list of workbenches that can be opened right now.
//
// `GET /api/workbenches` is the host's snapshot of effective active manifests: bundled built-ins,
// replaced by a verified signed market release when one is active, plus market-only official
// workbenches. The compiled built-ins in workbench-host.ts are NOT this source of truth; they only
// supply optional display translations for the bundled copy.
//
// The snapshot is shared across the gallery, each workbench home and the app market: installing,
// rolling back or activating a release asks this store to reload, and every subscriber re-renders.
import { useEffect, useSyncExternalStore } from "react";
import { api } from "@/state/api";
import type {
  WorkbenchExpert,
  WorkbenchPackage,
  WorkbenchQuickGroup,
  WorkbenchTask,
} from "../../shared/workbench/index.ts";

export type WorkbenchCatalogOrigin = "builtin" | "market" | "local";

/** One effective active workbench as answered by the host. */
export interface WorkbenchCatalogEntry {
  /** Full canonical manifest from the host. Its copy is plain data, never an i18n key. */
  manifest: WorkbenchPackage;
  origin: WorkbenchCatalogOrigin;
  active: true;
  /** Market active only: payload digest. */
  digest?: string;
  /** Market active only: SHA-256 of the signed release bytes. */
  rawSha256?: string;
}

export interface WorkbenchCatalogSnapshot {
  /** `idle`/`loading`: no host answer yet. `ready`: last answer succeeded. `error`: last request failed. */
  status: "idle" | "loading" | "ready" | "error";
  /** Entries of the last successful answer; kept (possibly stale) across a failed refresh. */
  entries: readonly WorkbenchCatalogEntry[];
  /** Last failure, or null. Never an empty gallery disguised as success. */
  error: string | null;
  /** A refresh is in flight while earlier entries are still shown. */
  refreshing: boolean;
}

const IDLE: WorkbenchCatalogSnapshot = { status: "idle", entries: [], error: null, refreshing: false };

let snapshot: WorkbenchCatalogSnapshot = IDLE;
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();

function publish(next: WorkbenchCatalogSnapshot): void {
  snapshot = next;
  for (const listener of [...listeners]) listener();
}

export function workbenchCatalogSnapshot(): WorkbenchCatalogSnapshot {
  return snapshot;
}

export function subscribeWorkbenchCatalog(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Test seam: forget the previous host answer so each case starts from a fresh page. */
export function resetWorkbenchCatalogForTests(): void {
  inflight = null;
  snapshot = IDLE;
  for (const listener of [...listeners]) listener();
}

/**
 * Reads the host's active catalog. Concurrent callers share one request; a ready snapshot is
 * reused unless `force` is set. `force` while a request is in flight waits for it and then reads
 * again, so a refresh requested right after an install never reuses the pre-install answer.
 * The returned promise settles when the snapshot has been updated; load failures are kept in the
 * snapshot instead of rejecting (the UI shows the error and a retry control).
 */
export function loadWorkbenchCatalog(force = false): Promise<void> {
  if (inflight) return force ? inflight.then(() => loadWorkbenchCatalog(true)) : inflight;
  if (snapshot.status === "ready" && !force) return Promise.resolve();
  const retained = snapshot.entries.length > 0;
  publish(retained
    ? { ...snapshot, refreshing: true }
    : { status: "loading", entries: [], error: null, refreshing: false });
  inflight = api<unknown>("/api/workbenches")
    .then((answer) => {
      publish({ status: "ready", entries: parseWorkbenchCatalog(answer), error: null, refreshing: false });
    })
    .catch((error: unknown) => {
      publish({
        status: "error",
        entries: snapshot.entries,
        error: error instanceof Error ? error.message : "request failed",
        refreshing: false,
      });
    })
    .finally(() => { inflight = null; });
  return inflight;
}

/** React binding: starts the shared load once per mount and re-renders on every snapshot change. */
export function useWorkbenchCatalog(): WorkbenchCatalogSnapshot {
  const current = useSyncExternalStore(subscribeWorkbenchCatalog, workbenchCatalogSnapshot, workbenchCatalogSnapshot);
  useEffect(() => { void loadWorkbenchCatalog(); }, []);
  return current;
}

// ---------------------------------------------------------------------------------------------------------------
// Strict parsing of the minimal shape the gallery renders. The host already validates signed manifests; this
// guard makes sure a malformed or unexpected answer fails loudly instead of rendering a half-empty gallery.

function invalid(field: string): never {
  throw new Error(`The host returned an invalid workbench catalog (${field}).`);
}

function record(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) invalid(field);
  return value as Record<string, unknown>;
}

function text(value: unknown, field: string, allowEmpty = false): string {
  if (typeof value !== "string" || (!allowEmpty && value.length === 0)) invalid(field);
  return value;
}

function textList(value: unknown, field: string): string[] {
  if (!Array.isArray(value)) invalid(field);
  return value.map((item, index) => text(item, `${field}[${index}]`));
}

function parseTask(value: unknown, field: string): WorkbenchTask {
  const raw = record(value, field);
  return {
    id: text(raw.id, `${field}.id`),
    title: text(raw.title, `${field}.title`),
    description: text(raw.description, `${field}.description`, true),
    prompt: text(raw.prompt, `${field}.prompt`, true),
    ...(raw.roleId === undefined ? {} : { roleId: text(raw.roleId, `${field}.roleId`) }),
    ...(raw.tools === undefined ? {} : { tools: textList(raw.tools, `${field}.tools`) }),
  };
}

function parseGroup(value: unknown, field: string): WorkbenchQuickGroup {
  const raw = record(value, field);
  if (!Array.isArray(raw.tasks)) invalid(`${field}.tasks`);
  return {
    id: text(raw.id, `${field}.id`),
    title: text(raw.title, `${field}.title`),
    ...(raw.description === undefined ? {} : { description: text(raw.description, `${field}.description`, true) }),
    ...(raw.icon === undefined ? {} : { icon: text(raw.icon, `${field}.icon`) }),
    tasks: raw.tasks.map((task, index) => parseTask(task, `${field}.tasks[${index}]`)),
  };
}

function parseExpert(value: unknown, field: string): WorkbenchExpert {
  const raw = record(value, field);
  return {
    id: text(raw.id, `${field}.id`),
    name: text(raw.name, `${field}.name`),
    title: text(raw.title, `${field}.title`, true),
    description: text(raw.description, `${field}.description`, true),
    instructions: text(raw.instructions, `${field}.instructions`, true),
  };
}

function parseManifest(value: unknown, field: string): WorkbenchPackage {
  const raw = record(value, field);
  const formatVersion = raw.formatVersion;
  if (raw.format !== "mengbot.workbench" || (formatVersion !== 1 && formatVersion !== 2)) invalid(`${field}.format`);
  const source = record(raw.source, `${field}.source`);
  if (formatVersion === 2 && source.kind === "official") invalid(`${field}.format`);
  if (formatVersion === 1 && source.kind === "community") invalid(`${field}.source.kind`);
  const official = formatVersion === 1 && source.kind === "official";
  const community = formatVersion === 2 && source.kind === "community";
  if (!official && !community) invalid(`${field}.source.kind`);
  let author: { name: string; url?: string } | undefined;
  if (community) {
    const rawAuthor = record(raw.author, `${field}.author`);
    const name = text(rawAuthor.name, `${field}.author.name`);
    if (name.length > 40) invalid(`${field}.author.name`);
    let url: string | undefined;
    if (rawAuthor.url !== undefined) {
      url = text(rawAuthor.url, `${field}.author.url`);
      if (!url.startsWith("https://")) invalid(`${field}.author.url`);
      try { const parsed = new URL(url); if (parsed.username || parsed.password) invalid(`${field}.author.url`); if (url.length > 300) invalid(`${field}.author.url`); } catch { invalid(`${field}.author.url`); }
    }
    author = { name, ...(url ? { url } : {}) };
  }
  const home = record(raw.home, `${field}.home`);
  const hero = record(home.hero, `${field}.home.hero`);
  if (!Array.isArray(home.quickGroups)) invalid(`${field}.home.quickGroups`);
  if (!Array.isArray(home.experts)) invalid(`${field}.home.experts`);
  return {
    format: "mengbot.workbench",
    formatVersion: formatVersion as 1 | 2,
    id: text(raw.id, `${field}.id`),
    name: text(raw.name, `${field}.name`),
    tagline: text(raw.tagline, `${field}.tagline`, true),
    icon: text(raw.icon, `${field}.icon`),
    version: text(raw.version, `${field}.version`),
    host: text(raw.host, `${field}.host`, true),
    source: { kind: source.kind as "official" | "community" },
    ...(author ? { author } : {}),
    permissions: textList(raw.permissions, `${field}.permissions`),
    capabilities: textList(raw.capabilities, `${field}.capabilities`),
    tools: textList(raw.tools, `${field}.tools`),
    ...(raw.projectView === undefined ? {} : { projectView: text(raw.projectView, `${field}.projectView`) }),
    home: {
      hero: {
        title: text(hero.title, `${field}.home.hero.title`),
        subtitle: text(hero.subtitle, `${field}.home.hero.subtitle`, true),
      },
      quickGroups: home.quickGroups.map((group, index) => parseGroup(group, `${field}.home.quickGroups[${index}]`)),
      experts: home.experts.map((expert, index) => parseExpert(expert, `${field}.home.experts[${index}]`)),
    },
  };
}

function parseEntry(value: unknown, index: number): WorkbenchCatalogEntry {
  const field = `workbenches[${index}]`;
  const raw = record(value, field);
  if (raw.origin !== "builtin" && raw.origin !== "market" && raw.origin !== "local") invalid(`${field}.origin`);
  if (raw.active !== true) invalid(`${field}.active`);
  if (raw.digest !== undefined && typeof raw.digest !== "string") invalid(`${field}.digest`);
  if (raw.rawSha256 !== undefined && typeof raw.rawSha256 !== "string") invalid(`${field}.rawSha256`);
  return {
    manifest: parseManifest(raw.manifest, `${field}.manifest`),
    origin: raw.origin,
    active: true,
    ...(raw.digest === undefined ? {} : { digest: raw.digest }),
    ...(raw.rawSha256 === undefined ? {} : { rawSha256: raw.rawSha256 }),
  };
}

/** Strictly parses `{workbenches:[{manifest,origin,active,digest?,rawSha256?}]}`. Throws on any other shape. */
export function parseWorkbenchCatalog(answer: unknown): WorkbenchCatalogEntry[] {
  const root = record(answer, "response");
  if (!Array.isArray(root.workbenches)) invalid("workbenches");
  const entries = root.workbenches.map(parseEntry);
  const seen = new Set<string>();
  for (const entry of entries) {
    if (seen.has(entry.manifest.id)) invalid("duplicate workbench id");
    seen.add(entry.manifest.id);
  }
  return entries;
}
