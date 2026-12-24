// The host's dynamic workbench catalog. Active resolution (new tasks, gallery snapshots) prefers a
// verified installed release over the bundled built-in; bound resolution returns the exact frozen
// version of an existing task, so upgrades and rollbacks never rebind old conversations.
import type { WorkbenchPackage } from "../../shared/workbench/contract.ts";
import type { WorkbenchRegistry, WorkbenchResolveResult } from "../../shared/workbench/registry.ts";
import type { WorkbenchStore, WorkbenchStoreSnapshot } from "./store.ts";

export interface WorkbenchCatalogEntry {
  manifest: WorkbenchPackage;
  origin: "builtin" | "market";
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

const CATALOG_UNAVAILABLE = "The installed workbench state failed integrity verification.";

export class WorkbenchCatalog implements WorkbenchCatalogPort {
  private readonly builtins: WorkbenchRegistry;
  private readonly store: WorkbenchStore;

  constructor(input: { builtins: WorkbenchRegistry; store: WorkbenchStore }) {
    this.builtins = input.builtins;
    this.store = input.store;
  }

  snapshot(): WorkbenchCatalogSnapshotResult {
    const loaded = this.store.snapshot();
    if (!loaded.ok) return { ok: false, code: loaded.code, error: CATALOG_UNAVAILABLE };
    return { ok: true, workbenches: this.entries(loaded.snapshot.byId) };
  }

  private entries(installed: WorkbenchStoreSnapshot["byId"]): WorkbenchCatalogEntry[] {
    const entries: WorkbenchCatalogEntry[] = [];
    const builtinIds = new Set<string>();
    for (const builtin of this.builtins.list()) {
      builtinIds.add(builtin.id);
      const record = installed.get(builtin.id);
      const active = record?.active ? record.versions.get(record.active) : undefined;
      if (active) {
        entries.push({
          manifest: active.package,
          origin: "market",
          active: true,
          digest: active.sha256,
          rawSha256: active.rawSha256,
        });
      } else {
        entries.push({ manifest: builtin, origin: "builtin", active: true });
      }
    }
    for (const id of [...installed.keys()].sort()) {
      if (builtinIds.has(id)) continue;
      const record = installed.get(id)!;
      if (!record.active) continue;
      const active = record.versions.get(record.active);
      if (!active) continue;
      entries.push({
        manifest: active.package,
        origin: "market",
        active: true,
        digest: active.sha256,
        rawSha256: active.rawSha256,
      });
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
    const loaded = this.store.snapshot();
    if (!loaded.ok) return { ok: false, error: CATALOG_UNAVAILABLE };
    const installed = loaded.snapshot.byId.get(id)?.versions.get(version);
    if (installed) return { ok: true, workbench: installed.package };
    return this.builtins.resolveBound(id, version);
  }

  has(id: string): boolean {
    return this.resolve(id).ok;
  }

  /** Active installed workbenches in snapshot order; an invalid store yields no usable entries. */
  list(): readonly WorkbenchPackage[] {
    const current = this.snapshot();
    return current.ok ? current.workbenches.map((entry) => entry.manifest) : [];
  }
}
