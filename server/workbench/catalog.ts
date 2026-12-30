// The host's dynamic workbench catalog. Active resolution (new tasks, gallery snapshots) prefers a
// verified installed release over the bundled built-in; bound resolution returns the exact frozen
// version of an existing task, so upgrades and rollbacks never rebind old conversations.
import type { WorkbenchPackage } from "../../shared/workbench/contract.ts";
import type { WorkbenchRegistry, WorkbenchResolveResult } from "../../shared/workbench/registry.ts";
import { canonicalJson } from "../../shared/package-format.ts";
import { effectiveInstalledActive, type WorkbenchStore, type WorkbenchStoreSnapshot } from "./store.ts";
import type { WorkbenchDraftsStore } from "./drafts.ts";
import { isRetiredWorkbenchId } from "../../shared/workbench/retired.ts";

export interface WorkbenchCatalogEntry {
  manifest: WorkbenchPackage;
  origin: "builtin" | "market" | "local";
  active: true;
  /** Present for market-installed releases: the signed payload digest. */
  digest?: string;
  /** Present for market-installed releases: SHA-256 of the exact release bytes. */
  rawSha256?: string;
}

export type WorkbenchCatalogSnapshotResult =
  | { ok: true; workbenches: WorkbenchCatalogEntry[] }
  | { ok: false; code: "store_invalid" | "store_unavailable"; error: string };

/** Structural surface shared by the static test registry and the dynamic host catalog. */
export interface WorkbenchCatalogPort {
  has(id: string): boolean;
  resolve(id: string): WorkbenchResolveResult;
  resolveBound(id: string, version: string): WorkbenchResolveResult;
  list(): readonly WorkbenchPackage[];
  snapshot?(): WorkbenchCatalogSnapshotResult;
}

export class WorkbenchCatalog implements WorkbenchCatalogPort {
  private readonly builtins: WorkbenchRegistry;
  private readonly store: WorkbenchStore;
  private readonly drafts: WorkbenchDraftsStore | undefined;

  constructor(input: { builtins: WorkbenchRegistry; store: WorkbenchStore; drafts?: WorkbenchDraftsStore }) {
    this.builtins = input.builtins;
    this.store = input.store;
    this.drafts = input.drafts;
  }

  snapshot(): WorkbenchCatalogSnapshotResult {
    const loaded = this.store.snapshot();
    // The bundled catalog is independent of installed storage. Structural corruption of the
    // optional installed store never makes built-ins disappear or become inactive.
    if (!loaded.ok) return { ok: true, workbenches: this.entries(new Map()) };
    return { ok: true, workbenches: this.entries(loaded.snapshot.byId) };
  }

  private entries(installed: WorkbenchStoreSnapshot["byId"]): WorkbenchCatalogEntry[] {
    const entries: WorkbenchCatalogEntry[] = [];
    const builtinIds = new Set<string>();
    for (const builtin of this.builtins.list()) {
      builtinIds.add(builtin.id);
      const record = installed.get(builtin.id);
      // Invalid, missing-key, host-incompatible, or <= baseline installed records are ignored here.
      const active = effectiveInstalledActive(record, builtin);
      if (active) {
        entries.push({
          manifest: active.installed.package,
          origin: "market",
          active: true,
          digest: active.installed.sha256,
          rawSha256: active.installed.rawSha256,
        });
      } else {
        entries.push({ manifest: builtin, origin: "builtin", active: true });
      }
    }
    for (const id of [...installed.keys()].sort()) {
      if (builtinIds.has(id) || isRetiredWorkbenchId(id)) continue;
      const record = installed.get(id)!;
      const active = effectiveInstalledActive(record, undefined);
      if (!active) continue;
      entries.push({
        manifest: active.installed.package,
        origin: "market",
        active: true,
        digest: active.installed.sha256,
        rawSha256: active.installed.rawSha256,
      });
    }
    // Locally authored community drafts: only where no built-in or installed market record already owns the id.
    for (const local of this.drafts?.active() ?? []) {
      if (builtinIds.has(local.id) || installed.has(local.id) || isRetiredWorkbenchId(local.id)) continue;
      entries.push({ manifest: local.manifest, origin: "local", active: true });
    }
    return entries;
  }

  resolve(id: string): WorkbenchResolveResult {
    const current = this.snapshot();
    if (!current.ok) return { ok: false, error: current.error };
    const active = current.workbenches.find((entry) => entry.manifest.id === id);
    if (active) return { ok: true, workbench: active.manifest };
    return { ok: false, error: `Workbench "${id}" is not installed on this host.` };
  }

  resolveBound(id: string, version: string): WorkbenchResolveResult {
    if (isRetiredWorkbenchId(id) && !this.builtins.has(id)) return { ok: false, error: `Workbench "${id}" has been retired and can no longer run.` };
    const loaded = this.store.snapshot();
    // With structurally unreadable installed state, only the bundled catalog can be trusted. The
    // installed bytes remain quarantined for administrator recovery; they are never executed.
    if (!loaded.ok) return this.builtins.resolveBound(id, version);
    const installed = loaded.snapshot.byId.get(id)?.versions.get(version);
    const bundled = this.builtins.resolveBound(id, version);
    if (!installed) {
      const local = this.drafts?.active().find((entry) => entry.id === id && entry.manifest.version === version);
      return local ? { ok: true, workbench: local.manifest } : bundled;
    }
    if (installed.status !== "valid") {
      return {
        ok: false,
        error: `The workbench release bound to this task (${id}@${version}) is installed but failed verification or host compatibility, so this conversation cannot run it.`,
      };
    }
    if (bundled.ok) {
      // Bindings freeze id+version only. If an installed signed release and a new bundled baseline
      // share that version, never guess: identical content is safe, different content fails closed
      // instead of silently swapping the old task to the bundled manifest (or a new task to the old).
      if (canonicalJson(installed.package) !== canonicalJson(bundled.workbench)) {
        return {
          ok: false,
          error: `The workbench version bound to this task (${id}@${version}) exists as both an installed signed release and a different bundled baseline, so its content is ambiguous and cannot be used.`,
        };
      }
      return bundled;
    }
    // Verified old installed versions below a newer baseline remain available only for frozen
    // bindings. New tasks use the bundled baseline through resolve().
    return { ok: true, workbench: installed.package };
  }

  has(id: string): boolean {
    return this.resolve(id).ok;
  }

  /** Effective active workbenches in snapshot order; built-ins remain present if installed storage is invalid. */
  list(): readonly WorkbenchPackage[] {
    const current = this.snapshot();
    return current.ok ? current.workbenches.map((entry) => entry.manifest) : [];
  }
}
