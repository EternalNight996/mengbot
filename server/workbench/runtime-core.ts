// Injectable construction of the dynamic workbench runtime. Production wiring lives in runtime.ts;
// tests call this with a temporary DATA_DIR and an in-process static HTTP server.
import { workbenchHostFacts } from "../../shared/workbench/host.ts";
import { createOfficialWorkbenchRegistry, type WorkbenchRegistry } from "../../shared/workbench/registry.ts";
import { officialWorkbenchCopy } from "./official.ts";
import { isRetiredWorkbenchId } from "../../shared/workbench/retired.ts";
import { WorkbenchCatalog } from "./catalog.ts";
import { createWorkbenchMarketChannel } from "./market.ts";
import { parseTrustedWorkbenchKeys } from "./release.ts";
import { createWorkbenchMarketService, type WorkbenchMarketService } from "./service.ts";
import { createWorkbenchStore, type WorkbenchStore } from "./store.ts";
import { WorkbenchDraftsStore } from "./drafts.ts";

export const WORKBENCH_MARKET_URL_ENV = "MB_WORKBENCH_MARKET_URL";
export const WORKBENCH_TRUSTED_KEYS_ENV = "MB_WORKBENCH_TRUSTED_KEYS";

export interface WorkbenchRuntime {
  facts: ReturnType<typeof workbenchHostFacts>;
  builtins: WorkbenchRegistry;
  store: WorkbenchStore;
  drafts: WorkbenchDraftsStore;
  catalog: WorkbenchCatalog;
  market: WorkbenchMarketService;
  marketConfigured: boolean;
}

export function createWorkbenchRuntime(input: {
  dataDir: string;
  appVersion: string;
  env?: Readonly<Record<string, string | undefined>>;
  builtins?: WorkbenchRegistry;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  now?: () => number;
}): WorkbenchRuntime {
  const env = input.env ?? {};
  const facts = workbenchHostFacts(input.appVersion);
  const builtins = input.builtins ?? createOfficialWorkbenchRegistry(facts, officialWorkbenchCopy);
  const trustedInput = env[WORKBENCH_TRUSTED_KEYS_ENV];
  const parsedTrust = parseTrustedWorkbenchKeys(trustedInput);
  const store = createWorkbenchStore({
    dataDir: input.dataDir,
    facts,
    builtins: new Map(builtins.list().map((workbench) => [workbench.id, workbench])),
    trustedKeys: trustedInput,
    ...(input.now ? { now: input.now } : {}),
  });
  // A market is usable only with an explicit trusted base and at least one explicitly trusted key.
  // Empty or invalid trust configuration never falls back to a built-in/test key.
  const channel = parsedTrust.ok && parsedTrust.keys.size > 0
    ? createWorkbenchMarketChannel({
      baseUrl: env[WORKBENCH_MARKET_URL_ENV],
      ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
      ...(input.timeoutMs !== undefined ? { timeoutMs: input.timeoutMs } : {}),
    })
    : undefined;
  const drafts = new WorkbenchDraftsStore({
    dataDir: input.dataDir,
    facts,
    reserved: (id) => isRetiredWorkbenchId(id) || builtins.has(id) || (() => { const snap = store.snapshot(); return snap.ok && snap.snapshot.byId.has(id); })(),
    ...(input.now ? { now: input.now } : {}),
  });
  const catalog = new WorkbenchCatalog({ builtins, store, drafts });
  const market = createWorkbenchMarketService({ channel, store, builtins });
  return { facts, builtins, store, drafts, catalog, market, marketConfigured: channel !== undefined };
}
