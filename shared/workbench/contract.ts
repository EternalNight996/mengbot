// The workbench contract: one declarative package format that the built-in official workbenches and any future
// first-party workbench register through. Pure data + validation only — no React, no storage, no host imports — so the
// same rules run in the desktop app and in unit tests.
import { parseToolScope } from "../tool-scope.ts";

/** Marker that tells a workbench package apart from any other JSON document. */
export const WORKBENCH_FORMAT = "mengbot.workbench";
/** Version of the package shape this host understands. */
export const WORKBENCH_FORMAT_VERSION = 1;
/** v2: authored community manifests (still declarative data, no scripts). Official built-ins stay on v1. */
export const WORKBENCH_FORMAT_VERSION_COMMUNITY = 2;
export const WORKBENCH_FORMAT_VERSIONS = [WORKBENCH_FORMAT_VERSION, WORKBENCH_FORMAT_VERSION_COMMUNITY] as const;
export const WORKBENCH_AUTHOR_NAME_MAX = 40;
export const WORKBENCH_AUTHOR_URL_MAX = 300;
/** Raw community manifest JSON size cap; the signed release envelope keeps its own 512 KiB cap. */
export const WORKBENCH_MANIFEST_V2_MAX_BYTES = 64 * 1024;

export function isWorkbenchFormatVersion(value: unknown): value is (typeof WORKBENCH_FORMAT_VERSIONS)[number] {
  return value === WORKBENCH_FORMAT_VERSION || value === WORKBENCH_FORMAT_VERSION_COMMUNITY;
}

/** Chat-side permissions a manifest can ask for. Anything not in the host's supported list is refused. */
export const WORKBENCH_PERMISSION_CHAT_CONTEXT = "chat.context";
export const WORKBENCH_PERMISSION_CHAT_PREFILL = "chat.prefill";

/** Standard project view the host can render for a workbench. */
export const WORKBENCH_PROJECT_VIEW_LIST = "project.list";

export interface WorkbenchSource {
  /** official = platform-built v1; community = reviewed, platform-countersigned v2 user data. */
  kind: "official" | "community";
}

export interface WorkbenchAuthor {
  name: string;
  /** Optional public homepage, https only; display-only, never fetched by the host. */
  url?: string;
}

export interface WorkbenchHero {
  title: string;
  subtitle: string;
}

export interface WorkbenchTask {
  id: string;
  title: string;
  description: string;
  /** The message pre-filled into the composer when the card is picked. Visible and editable on purpose. */
  prompt: string;
  /** Expert role that guides the assistant for this task; must name one of the workbench's experts. */
  roleId?: string;
  /**
   * Assistant tool selectors this task may guide the assistant to use, e.g. `mcp:agents:generate_image`.
   * Must be a subset of the package `tools`. Omitted = inherit the package tools; `[]` = no tools needed.
   */
  tools?: string[];
}

export interface WorkbenchQuickGroup {
  id: string;
  title: string;
  description?: string;
  icon?: string;
  tasks: WorkbenchTask[];
}

export interface WorkbenchExpert {
  id: string;
  name: string;
  title: string;
  description: string;
  /** Role guidance carried into the chat context when the expert or one of its tasks is used. */
  instructions: string;
}

export interface WorkbenchHome {
  hero: WorkbenchHero;
  quickGroups: WorkbenchQuickGroup[];
  experts: WorkbenchExpert[];
}

export interface WorkbenchPackage {
  format: typeof WORKBENCH_FORMAT;
  formatVersion: (typeof WORKBENCH_FORMAT_VERSIONS)[number];
  /** Stable host-wide id, lower-kebab-case. */
  id: string;
  name: string;
  tagline: string;
  /** Host icon key; the host renders the matching glyph. */
  icon: string;
  /** Strict x.y.z version of the workbench package itself. */
  version: string;
  /** Host app version range this workbench supports, e.g. `>=0.1.36 <1.0.0`. */
  host: string;
  source: WorkbenchSource;
  /** Present only for v2 community manifests: the human author shown on cards. */
  author?: WorkbenchAuthor;
  /** Declarative permissions the workbench needs; must be supported by the host. */
  permissions: string[];
  /** Capabilities the workbench advertises; must exist in the host capability catalog and be backed by real tools. */
  capabilities: string[];
  /** Assistant tool selectors the workbench may guide the assistant to use; must exist in the host tool catalog. */
  tools: string[];
  projectView?: string;
  home: WorkbenchHome;
}

export interface WorkbenchIssue {
  /** Dotted path to the offending field; empty for the package itself. */
  path: string;
  code: WorkbenchIssueCode;
  message: string;
}

export type WorkbenchIssueCode =
  | "type"
  | "required"
  | "format"
  | "value"
  | "limit"
  | "unknown_field"
  | "duplicate"
  | "unknown_ref"
  | "unsupported"
  | "compatibility";

export type WorkbenchValidationResult =
  | { ok: true; value: WorkbenchPackage }
  | { ok: false; issues: WorkbenchIssue[] };

export interface WorkbenchLimits {
  maxQuickGroups: number;
  maxTasksPerGroup: number;
  maxExperts: number;
  maxNameChars: number;
  maxTaglineChars: number;
  maxDescriptionChars: number;
  maxPromptChars: number;
  maxInstructionsChars: number;
}

export const DEFAULT_WORKBENCH_LIMITS: Readonly<WorkbenchLimits> = {
  maxQuickGroups: 12,
  maxTasksPerGroup: 16,
  maxExperts: 12,
  maxNameChars: 120,
  maxTaglineChars: 300,
  maxDescriptionChars: 400,
  maxPromptChars: 8000,
  maxInstructionsChars: 6000,
};

/**
 * What this host can actually do, as seen by validation. A manifest can only reference entries listed here, so a
 * workbench cannot advertise a capability or tool the assistant does not have.
 */
export interface WorkbenchHostFacts {
  /** Host app version as strict x.y.z. */
  appVersion: string;
  capabilities: readonly string[];
  /** Exact assistant tool selectors the host can run, e.g. `mcp:agents:generate_image`. */
  tools: readonly string[];
  permissions: readonly string[];
  projectViews: readonly string[];
  icons: readonly string[];
  limits?: Partial<WorkbenchLimits>;
}

export interface Semver {
  major: number;
  minor: number;
  patch: number;
}

export interface SemverComparator {
  operator: ">=" | "<=" | ">" | "<" | "=";
  version: Semver;
}

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
/** The host's own app version may carry a prerelease suffix (e.g. 0.1.95-beta.1); the core x.y.z is what ranges mean. */
const HOST_SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/;
const SLUG = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const SLUG_MAX = 64;

/** Parses a strict `major.minor.patch` version; undefined for anything else (ranges, prefixes, suffixes). */
export function parseSemver(text: string): Semver | undefined {
  const match = SEMVER.exec(text);
  if (!match) return undefined;
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) };
}

function parseHostVersion(text: string): Semver | undefined {
  const match = HOST_SEMVER.exec(text);
  if (!match) return undefined;
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) };
}

export function compareSemver(left: Semver, right: Semver): number {
  return left.major - right.major || left.minor - right.minor || left.patch - right.patch;
}

/**
 * Parses a simple comparator range: whitespace-separated clauses, each an optional `>=`, `<=`, `>`, `<` or `=` followed
 * by a strict x.y.z version. No caret, tilde, union or wildcard forms. Returns undefined when any clause is malformed.
 */
export function parseSemverRange(range: string): SemverComparator[] | undefined {
  const clauses = range.trim().split(/\s+/).filter(Boolean);
  if (!clauses.length) return undefined;
  const comparators: SemverComparator[] = [];
  for (const clause of clauses) {
    const match = /^(>=|<=|>|<|=)?(.+)$/.exec(clause);
    if (!match) return undefined;
    const version = parseSemver(match[2]!);
    if (!version) return undefined;
    comparators.push({ operator: (match[1] ?? "=") as SemverComparator["operator"], version });
  }
  return comparators;
}

/** True when `version` meets every clause of `range`; undefined when the range is malformed. */
export function satisfiesSemverRange(version: Semver, range: string): boolean | undefined {
  const comparators = parseSemverRange(range);
  if (!comparators) return undefined;
  return comparators.every(({ operator, version: bound }) => {
    const order = compareSemver(version, bound);
    switch (operator) {
      case ">=": return order >= 0;
      case "<=": return order <= 0;
      case ">": return order > 0;
      case "<": return order < 0;
      case "=": return order === 0;
    }
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Validates an untrusted workbench package against the host's facts.
 *
 * Collects every readable issue it can instead of stopping at the first: wrong types, missing fields, empty text,
 * malformed ids/versions/ranges, unknown fields, duplicate ids (workbenches are checked by the registry), unknown
 * capability/tool/icon/role references, unsupported permissions or project views, and host-version incompatibility.
 *
 * @param input parsed JSON of unknown shape
 * @param facts what the host can render and run
 * @returns `{ok: true, value}` with the validated package, or `{ok: false, issues}` with a path, code and message per issue
 */
export function validateWorkbenchPackage(input: unknown, facts: WorkbenchHostFacts): WorkbenchValidationResult {
  const issues: WorkbenchIssue[] = [];
  const add = (path: string, code: WorkbenchIssueCode, message: string) => {
    issues.push({ path, code, message });
  };
  if (!isRecord(input)) {
    add("", "type", `Workbench package must be an object, got ${describe(input)}.`);
    return { ok: false, issues };
  }
  const limits: WorkbenchLimits = { ...DEFAULT_WORKBENCH_LIMITS, ...facts.limits };
  const label = (path: string, fallback: string) => path || fallback;

  const onlyKeys = (value: Record<string, unknown>, allowed: readonly string[], path: string) => {
    for (const key of Object.keys(value)) {
      if (!allowed.includes(key)) add(path ? `${path}.${key}` : key, "unknown_field", `${path ? `${path}.` : ""}${key} is not a field of a workbench package.`);
    }
  };

  const readText = (record: Record<string, unknown>, key: string, path: string, max: number): string | undefined => {
    const value = record[key];
    if (value === undefined || value === null) {
      add(path, "required", `${label(path, key)} is required.`);
      return undefined;
    }
    if (typeof value !== "string") {
      add(path, "type", `${label(path, key)} must be a string, got ${describe(value)}.`);
      return undefined;
    }
    if (!value.trim()) {
      add(path, "value", `${label(path, key)} must not be empty.`);
      return undefined;
    }
    if (value.length > max) {
      add(path, "limit", `${label(path, key)} must be at most ${max} characters, got ${value.length}.`);
      return undefined;
    }
    return value;
  };

  const readSlug = (record: Record<string, unknown>, key: string, path: string): string | undefined => {
    const value = readText(record, key, path, SLUG_MAX);
    if (value === undefined) return undefined;
    if (!SLUG.test(value)) {
      add(path, "format", `${label(path, key)} must be lower-kebab-case (letters and digits, starting with a letter, separated by single hyphens).`);
      return undefined;
    }
    return value;
  };

  const readRecord = (record: Record<string, unknown>, key: string, path: string): Record<string, unknown> | undefined => {
    const value = record[key];
    if (value === undefined || value === null) {
      add(path, "required", `${label(path, key)} is required.`);
      return undefined;
    }
    if (!isRecord(value)) {
      add(path, "type", `${label(path, key)} must be an object, got ${describe(value)}.`);
      return undefined;
    }
    return value;
  };

  const readArray = (record: Record<string, unknown>, key: string, path: string): unknown[] | undefined => {
    const value = record[key];
    if (value === undefined || value === null) {
      add(path, "required", `${label(path, key)} is required.`);
      return undefined;
    }
    if (!Array.isArray(value)) {
      add(path, "type", `${label(path, key)} must be an array, got ${describe(value)}.`);
      return undefined;
    }
    return value;
  };

  const readIcon = (record: Record<string, unknown>, key: string, path: string): string | undefined => {
    const value = readText(record, key, path, 64);
    if (value === undefined) return undefined;
    if (!facts.icons.includes(value)) {
      add(path, "unknown_ref", `${label(path, key)} "${value}" is not an icon this host provides. Known icons: ${facts.icons.join(", ") || "(none)"}.`);
      return undefined;
    }
    return value;
  };

  /** Validates a tool selector list; `declared` additionally requires every selector to be in that set. */
  const readTools = (record: Record<string, unknown>, key: string, path: string, required: boolean, declared?: ReadonlySet<string>): string[] | undefined => {
    if (!required && record[key] === undefined) return undefined;
    const items = readArray(record, key, path);
    if (!items) return undefined;
    const seen = new Set<string>();
    const tools: string[] = [];
    items.forEach((item, index) => {
      const itemPath = `${path}[${index}]`;
      if (typeof item !== "string") {
        add(itemPath, "type", `${itemPath} must be a string tool selector, got ${describe(item)}.`);
        return;
      }
      if (!item.trim()) {
        add(itemPath, "value", `${itemPath} must not be empty.`);
        return;
      }
      if (seen.has(item)) {
        add(itemPath, "duplicate", `Tool "${item}" is listed more than once.`);
        return;
      }
      seen.add(item);
      if (item.includes("*")) {
        add(itemPath, "format", `Tool "${item}" uses a wildcard; list concrete assistant tool selectors instead.`);
        return;
      }
      const parsed = parseToolScope({ allow: [item] });
      if (!parsed.ok) {
        add(itemPath, "format", `Tool "${item}" is not a valid tool selector: ${parsed.error}`);
        return;
      }
      if (!facts.tools.includes(item)) {
        add(itemPath, "unknown_ref", `Tool "${item}" is not available in this host's assistant catalog. Known tools: ${facts.tools.join(", ") || "(none)"}.`);
        return;
      }
      if (declared && !declared.has(item)) {
        add(itemPath, "unknown_ref", `Tool "${item}" is not declared by the workbench's own tools list; narrow the workbench tools first.`);
        return;
      }
      tools.push(item);
    });
    return tools;
  };

  onlyKeys(input, ["format", "formatVersion", "id", "name", "tagline", "icon", "version", "host", "source", "author", "permissions", "capabilities", "tools", "projectView", "home"], "");

  // --- identity, format, version and host compatibility ---------------------------------------------------------
  if (input.format !== WORKBENCH_FORMAT) {
    add("format", "unsupported", `format must be "${WORKBENCH_FORMAT}", got ${describe(input.format)}.`);
  }
  const formatVersion = input.formatVersion;
  if (formatVersion !== WORKBENCH_FORMAT_VERSION && formatVersion !== WORKBENCH_FORMAT_VERSION_COMMUNITY) {
    add("formatVersion", "unsupported", `formatVersion must be ${WORKBENCH_FORMAT_VERSION} or ${WORKBENCH_FORMAT_VERSION_COMMUNITY}, got ${describe(formatVersion)}.`);
  }
  readSlug(input, "id", "id");
  readText(input, "name", "name", limits.maxNameChars);
  readText(input, "tagline", "tagline", limits.maxTaglineChars);
  readIcon(input, "icon", "icon");

  const packageVersion = readText(input, "version", "version", 32);
  if (packageVersion !== undefined && !parseSemver(packageVersion)) {
    add("version", "format", `version "${packageVersion}" must be a strict major.minor.patch version such as 1.0.0.`);
  }

  const hostRange = readText(input, "host", "host", 120);
  if (hostRange !== undefined) {
    const comparators = parseSemverRange(hostRange);
    if (!comparators) {
      add("host", "format", `host "${hostRange}" must be a comparator range such as >=0.1.36 <1.0.0.`);
    } else {
      const hostVersion = parseHostVersion(facts.appVersion);
      if (!hostVersion) {
        add("host", "compatibility", `This host reports version "${facts.appVersion}", which is not a major.minor.patch version (an optional prerelease suffix is allowed), so host compatibility cannot be checked.`);
      } else if (!satisfiesSemverRange(hostVersion, hostRange)) {
        add("host", "compatibility", `Workbench requires host ${hostRange}, but this host is ${facts.appVersion}.`);
      }
    }
  }

  const source = readRecord(input, "source", "source");
  let sourceKind: "official" | "community" | undefined;
  if (source) {
    onlyKeys(source, ["kind"], "source");
    if (source.kind !== "official" && source.kind !== "community") {
      add("source.kind", "unsupported", `source.kind must be "official" or "community", got ${describe(source.kind)}.`);
    } else {
      sourceKind = source.kind;
      if (source.kind === "official" && formatVersion === WORKBENCH_FORMAT_VERSION_COMMUNITY) {
        add("formatVersion", "unsupported", "formatVersion 2 is reserved for community workbenches; official packages use formatVersion 1.");
      }
      if (source.kind === "community" && formatVersion === WORKBENCH_FORMAT_VERSION) {
        add("source.kind", "unsupported", "Community workbenches must use formatVersion 2.");
      }
      if (source.kind === "community" && typeof input.id === "string" && input.id.startsWith("official-")) {
        add("id", "value", "Community workbench ids must not start with the reserved prefix \"official-\".");
      }
    }
  }
  // Author belongs to community v2 only: name is required, url optional https display link, URL never fetched by host.
  if (sourceKind === "community") {
    const author = readRecord(input, "author", "author");
    if (author) {
      onlyKeys(author, ["name", "url"], "author");
      readText(author, "name", "author.name", WORKBENCH_AUTHOR_NAME_MAX);
      if (author.url !== undefined) {
        const url = readText(author, "url", "author.url", WORKBENCH_AUTHOR_URL_MAX);
        if (url !== undefined) {
          let ok = false;
          try { const parsed = new URL(url); ok = parsed.protocol === "https:" && !parsed.username && !parsed.password; } catch { ok = false; }
          if (!ok) add("author.url", "format", "author.url must be an https URL without embedded credentials.");
        }
      }
    }
  } else if (input.author !== undefined) {
    add("author", "unsupported", "author is only allowed on v2 community workbenches.");
  }

  // --- declarative permissions ------------------------------------------------------------------------------------
  const permissions = readArray(input, "permissions", "permissions");
  if (permissions) {
    const seen = new Set<string>();
    permissions.forEach((permission, index) => {
      const path = `permissions[${index}]`;
      if (typeof permission !== "string") {
        add(path, "type", `${path} must be a string permission name, got ${describe(permission)}.`);
        return;
      }
      if (seen.has(permission)) {
        add(path, "duplicate", `Permission "${permission}" is listed more than once.`);
        return;
      }
      seen.add(permission);
      if (!facts.permissions.includes(permission)) {
        add(path, "unsupported", `Permission "${permission}" is not supported by this host. Supported permissions: ${facts.permissions.join(", ") || "(none)"}.`);
      }
    });
  }

  // --- declared capabilities --------------------------------------------------------------------------------------
  const capabilities = readArray(input, "capabilities", "capabilities");
  if (capabilities) {
    if (capabilities.length === 0) add("capabilities", "value", "capabilities must list at least one capability.");
    const seen = new Set<string>();
    capabilities.forEach((capability, index) => {
      const path = `capabilities[${index}]`;
      if (typeof capability !== "string") {
        add(path, "type", `${path} must be a string capability id, got ${describe(capability)}.`);
        return;
      }
      if (!capability.trim()) {
        add(path, "value", `${path} must not be empty.`);
        return;
      }
      if (seen.has(capability)) {
        add(path, "duplicate", `Capability "${capability}" is listed more than once.`);
        return;
      }
      seen.add(capability);
      if (!facts.capabilities.includes(capability)) {
        add(path, "unknown_ref", `Capability "${capability}" is not provided by this host. Known capabilities: ${facts.capabilities.join(", ") || "(none)"}.`);
      }
    });
  }

  // --- declared assistant tools -----------------------------------------------------------------------------------
  const tools = readTools(input, "tools", "tools", true);
  const declaredTools = new Set(tools ?? []);

  if (input.projectView !== undefined) {
    if (typeof input.projectView !== "string") {
      add("projectView", "type", `projectView must be a string, got ${describe(input.projectView)}.`);
    } else if (!facts.projectViews.includes(input.projectView)) {
      add("projectView", "unsupported", `projectView "${input.projectView}" is not supported by this host. Supported views: ${facts.projectViews.join(", ") || "(none)"}.`);
    }
  }

  // --- home: hero, quick groups with task cards, experts ---------------------------------------------------------
  const home = readRecord(input, "home", "home");
  if (home) {
    onlyKeys(home, ["hero", "quickGroups", "experts"], "home");
    const hero = readRecord(home, "hero", "home.hero");
    if (hero) {
      onlyKeys(hero, ["title", "subtitle"], "home.hero");
      readText(hero, "title", "home.hero.title", limits.maxNameChars);
      readText(hero, "subtitle", "home.hero.subtitle", limits.maxTaglineChars);
    }

    // Experts first so tasks can be checked against their ids.
    const expertIds = new Set<string>();
    const experts = readArray(home, "experts", "home.experts");
    if (experts) {
      if (experts.length > limits.maxExperts) add("home.experts", "limit", `home.experts may list at most ${limits.maxExperts} experts, got ${experts.length}.`);
      experts.forEach((expert, index) => {
        const path = `home.experts[${index}]`;
        if (!isRecord(expert)) {
          add(path, "type", `${path} must be an object, got ${describe(expert)}.`);
          return;
        }
        onlyKeys(expert, ["id", "name", "title", "description", "instructions"], path);
        const id = readSlug(expert, "id", `${path}.id`);
        if (id !== undefined) {
          if (expertIds.has(id)) add(`${path}.id`, "duplicate", `Expert id "${id}" is used more than once.`);
          expertIds.add(id);
        }
        readText(expert, "name", `${path}.name`, limits.maxNameChars);
        readText(expert, "title", `${path}.title`, limits.maxNameChars);
        readText(expert, "description", `${path}.description`, limits.maxDescriptionChars);
        readText(expert, "instructions", `${path}.instructions`, limits.maxInstructionsChars);
      });
    }

    const taskIds = new Set<string>();
    const groups = readArray(home, "quickGroups", "home.quickGroups");
    if (groups) {
      if (groups.length === 0) add("home.quickGroups", "value", "home.quickGroups must list at least one quick group.");
      if (groups.length > limits.maxQuickGroups) add("home.quickGroups", "limit", `home.quickGroups may list at most ${limits.maxQuickGroups} groups, got ${groups.length}.`);
      const groupIds = new Set<string>();
      groups.forEach((group, groupIndex) => {
        const groupPath = `home.quickGroups[${groupIndex}]`;
        if (!isRecord(group)) {
          add(groupPath, "type", `${groupPath} must be an object, got ${describe(group)}.`);
          return;
        }
        onlyKeys(group, ["id", "title", "description", "icon", "tasks"], groupPath);
        const groupId = readSlug(group, "id", `${groupPath}.id`);
        if (groupId !== undefined) {
          if (groupIds.has(groupId)) add(`${groupPath}.id`, "duplicate", `Quick group id "${groupId}" is used more than once.`);
          groupIds.add(groupId);
        }
        readText(group, "title", `${groupPath}.title`, limits.maxNameChars);
        if (group.description !== undefined) readText(group, "description", `${groupPath}.description`, limits.maxTaglineChars);
        if (group.icon !== undefined) readIcon(group, "icon", `${groupPath}.icon`);

        const tasks = readArray(group, "tasks", `${groupPath}.tasks`);
        if (!tasks) return;
        if (tasks.length === 0) add(`${groupPath}.tasks`, "value", `${groupPath}.tasks must list at least one task card.`);
        if (tasks.length > limits.maxTasksPerGroup) add(`${groupPath}.tasks`, "limit", `${groupPath}.tasks may list at most ${limits.maxTasksPerGroup} task cards, got ${tasks.length}.`);
        tasks.forEach((task, taskIndex) => {
          const taskPath = `${groupPath}.tasks[${taskIndex}]`;
          if (!isRecord(task)) {
            add(taskPath, "type", `${taskPath} must be an object, got ${describe(task)}.`);
            return;
          }
          onlyKeys(task, ["id", "title", "description", "prompt", "roleId", "tools"], taskPath);
          // Task ids are unique across the whole workbench: a launched task is identified by its id alone.
          const taskId = readSlug(task, "id", `${taskPath}.id`);
          if (taskId !== undefined) {
            if (taskIds.has(taskId)) add(`${taskPath}.id`, "duplicate", `Task id "${taskId}" is used more than once in this workbench.`);
            taskIds.add(taskId);
          }
          readText(task, "title", `${taskPath}.title`, limits.maxNameChars);
          readText(task, "description", `${taskPath}.description`, limits.maxTaglineChars);
          readText(task, "prompt", `${taskPath}.prompt`, limits.maxPromptChars);
          if (task.roleId !== undefined) {
            const roleId = readText(task, "roleId", `${taskPath}.roleId`, SLUG_MAX);
            if (roleId !== undefined && !expertIds.has(roleId)) {
              add(`${taskPath}.roleId`, "unknown_ref", `roleId "${roleId}" does not name an expert of this workbench. Known experts: ${[...expertIds].join(", ") || "(none)"}.`);
            }
          }
          readTools(task, "tools", `${taskPath}.tools`, false, declaredTools);
        });
      });
    }
  }

  if (issues.length) return { ok: false, issues };
  return { ok: true, value: input as unknown as WorkbenchPackage };
}

function describe(value: unknown): string {
  if (value === undefined) return "nothing";
  if (value === null) return "null";
  if (Array.isArray(value)) return "an array";
  switch (typeof value) {
    case "string": return `the string ${JSON.stringify(value.length > 40 ? `${value.slice(0, 40)}…` : value)}`;
    case "number": case "boolean": return `${typeof value} ${String(value)}`;
    case "object": return "an object";
    default: return typeof value;
  }
}
