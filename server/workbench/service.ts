// Host-side orchestration for the workbench market API: browse the configured static index,
// annotate it with verified local install state, and install only an indexed, signed release.
import { compareSemver, parseSemver } from "../../shared/workbench/contract.ts";
import type { WorkbenchRegistry } from "../../shared/workbench/registry.ts";
import { WorkbenchMarketError, type WorkbenchMarketChannel } from "./market.ts";
import { effectiveInstalledActive, workbenchStoreMessage, workbenchStoreStatus, type WorkbenchStore } from "./store.ts";

export interface WorkbenchMarketVersionView {
  version: string;
  rawSha256: string;
  bytes: number;
  installed: boolean;
  active: boolean;
  builtin: boolean;
  /** True when this version can actually be active: a verified installed record, or the bundled version. */
  usable: boolean;
}

export interface WorkbenchMarketItemView {
  id: string;
  title: string;
  summary: string;
  versions: WorkbenchMarketVersionView[];
  /** True when at least one market-published version is installed locally. */
  installed: boolean;
  /** True when some version (install or bundled baseline) is active. */
  active: boolean;
  activeVersion: string | null;
  activeSource: "builtin" | "market" | null;
  builtinVersion: string | null;
  latestVersion: string;
  updateAvailable: boolean;
}

export interface WorkbenchMarketView {
  available: true;
  workbenches: WorkbenchMarketItemView[];
}

export type WorkbenchMarketBrowseResult =
  | { ok: true; market: WorkbenchMarketView }
  | { ok: false; status: number; code: string; error: string };

export type WorkbenchInstallResult =
  | { ok: true; id: string; version: string; idempotent: boolean }
  | { ok: false; status: number; code: string; error: string };

export interface WorkbenchMarketService {
  browse(): Promise<WorkbenchMarketBrowseResult>;
  install(id: string, version: string): Promise<WorkbenchInstallResult>;
}

function marketFailure(error: unknown): { ok: false; status: number; code: string; error: string } {
  if (error instanceof WorkbenchMarketError) return { ok: false, status: error.status, code: error.code, error: error.message };
  return { ok: false, status: 503, code: "market_unavailable", error: "The workbench market is not available right now." };
}

const UNAVAILABLE = { ok: false as const, status: 503, code: "market_unavailable", error: "The workbench market is not available right now." };

export function createWorkbenchMarketService(input: {
  channel: WorkbenchMarketChannel | undefined;
  store: WorkbenchStore;
  builtins: WorkbenchRegistry;
}): WorkbenchMarketService {
  const { channel, store, builtins } = input;

  return {
    async browse() {
      if (!channel) return UNAVAILABLE;
      const local = store.snapshot();
      if (!local.ok) {
        return { ok: false, status: workbenchStoreStatus(local.code), code: local.code, error: workbenchStoreMessage(local.code) };
      }
      let index;
      try {
        index = await channel.index();
      } catch (error) {
        return marketFailure(error);
      }
      const workbenches = index.items.map((item): WorkbenchMarketItemView => {
        const record = local.snapshot.byId.get(item.id);
        const bundled = builtins.resolve(item.id);
        const builtin = bundled.ok ? bundled.workbench : undefined;
        const builtinVersion = builtin?.version ?? null;
        const effective = effectiveInstalledActive(record, builtin);
        const activeInstalled = effective?.version ?? null;
        const activeVersion = activeInstalled ?? builtinVersion;
        const activeSource: "builtin" | "market" | null = activeInstalled ? "market" : builtinVersion ? "builtin" : null;
        let latest = item.versions[0]!;
        for (const candidate of item.versions) {
          if (compareSemver(parseSemver(candidate.version)!, parseSemver(latest.version)!) > 0) latest = candidate;
        }
        return {
          id: item.id,
          title: item.title,
          summary: item.summary,
          versions: item.versions.map((entry) => {
            const installedRecord = record?.versions.get(entry.version);
            return {
              version: entry.version,
              rawSha256: entry.rawSha256,
              bytes: entry.bytes,
              installed: installedRecord !== undefined,
              active: entry.version === activeVersion,
              builtin: entry.version === builtinVersion,
              usable: installedRecord ? installedRecord.status === "valid" : entry.version === builtinVersion,
            };
          }),
          installed: (record?.versions.size ?? 0) > 0,
          active: activeVersion !== null,
          activeVersion,
          activeSource,
          builtinVersion,
          latestVersion: latest.version,
          updateAvailable: activeVersion !== null
            && compareSemver(parseSemver(latest.version)!, parseSemver(activeVersion)!) > 0,
        };
      });
      return { ok: true, market: { available: true, workbenches } };
    },

    async install(id, version) {
      if (!channel) return UNAVAILABLE;
      let raw: Uint8Array;
      try {
        raw = await channel.release(id, version);
      } catch (error) {
        return marketFailure(error);
      }
      const stored = await store.install(raw, { id, version });
      if (!stored.ok) return { ok: false, status: stored.status, code: stored.code, error: stored.error };
      return { ok: true, id: stored.id, version: stored.version, idempotent: stored.idempotent };
    },
  };
}
