// Host registry: the single place a workbench manifest (official or future first-party) is validated and resolved.
import { validateWorkbenchPackage, type WorkbenchHostFacts, type WorkbenchIssue, type WorkbenchPackage } from "./contract.ts";
import { createOfficialWorkbenchPackages, type WorkbenchCopyTranslator } from "./official.ts";

export type WorkbenchRegisterResult =
  | { ok: true; workbench: WorkbenchPackage }
  | { ok: false; issues: WorkbenchIssue[] };

export type WorkbenchResolveResult =
  | { ok: true; workbench: WorkbenchPackage }
  | { ok: false; error: string };

/** Formats validation issues as one readable, human-facing error string. */
export function formatWorkbenchIssues(issues: readonly WorkbenchIssue[]): string {
  return issues.map((issue) => (issue.path ? `${issue.path}: ${issue.message}` : issue.message)).join("\n");
}

/**
 * In-memory registry of installed workbenches, bound to one host's facts.
 *
 * Registration runs the full contract validation and then rejects duplicate ids, so official and future first-party
 * packages cannot bypass the rules.
 */
export class WorkbenchRegistry {
  private readonly packages = new Map<string, WorkbenchPackage>();

  readonly host: WorkbenchHostFacts;

  constructor(host: WorkbenchHostFacts) {
    this.host = host;
  }

  /**
   * Validates and registers a manifest.
   * @returns the registered package, or the list of readable issues (nothing is registered on failure)
   */
  register(candidate: unknown): WorkbenchRegisterResult {
    const result = validateWorkbenchPackage(candidate, this.host);
    if (!result.ok) return result;
    const workbench = result.value;
    if (this.packages.has(workbench.id)) {
      return {
        ok: false,
        issues: [{ path: "id", code: "duplicate", message: `Workbench id "${workbench.id}" is already registered.` }],
      };
    }
    this.packages.set(workbench.id, workbench);
    return { ok: true, workbench };
  }

  /** Registers a manifest or throws — for bundled packages whose validity is covered by tests. */
  registerOrThrow(candidate: unknown): WorkbenchPackage {
    const result = this.register(candidate);
    if (!result.ok) throw new Error(`Invalid workbench package:\n${formatWorkbenchIssues(result.issues)}`);
    return result.workbench;
  }

  has(id: string): boolean {
    return this.packages.has(id);
  }

  /**
   * Resolves a workbench id to its validated package.
   * @returns `{ok: true, workbench}` or `{ok: false, error}` when no such workbench is installed
   */
  resolve(id: string): WorkbenchResolveResult {
    const workbench = this.packages.get(id);
    if (!workbench) return { ok: false, error: `Workbench "${id}" is not installed on this host.` };
    return { ok: true, workbench };
  }

  /**
   * Resolves the exact package version a task was bound to. A static registry only has its
   * bundled version; the host's dynamic catalog additionally keeps every verified installed version.
   */
  resolveBound(id: string, version: string): WorkbenchResolveResult {
    const workbench = this.packages.get(id);
    if (!workbench || workbench.version !== version) {
      return { ok: false, error: `Workbench "${id}"@${version} is not installed on this host.` };
    }
    return { ok: true, workbench };
  }

  /** Installed workbenches in registration order. */
  list(): readonly WorkbenchPackage[] {
    return [...this.packages.values()];
  }
}

/** Creates an empty registry bound to the given host facts. */
export function createWorkbenchRegistry(facts: WorkbenchHostFacts): WorkbenchRegistry {
  return new WorkbenchRegistry(facts);
}

/**
 * Builds the registry of built-in official workbenches by registering their manifests through the normal path.
 * @param facts host facts (app version, capability/tool/permission/icon catalog)
 * @param translate resolves a copy key to visible text in the active locale
 * @throws when a bundled manifest fails validation — a broken built-in must fail loudly in tests, not silently vanish
 */
export function createOfficialWorkbenchRegistry(facts: WorkbenchHostFacts, translate: WorkbenchCopyTranslator): WorkbenchRegistry {
  const registry = new WorkbenchRegistry(facts);
  for (const candidate of createOfficialWorkbenchPackages(translate)) registry.registerOrThrow(candidate);
  return registry;
}
