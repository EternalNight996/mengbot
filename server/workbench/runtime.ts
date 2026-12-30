// Process-wide dynamic workbench runtime. The host's DATA_DIR holds installed release blobs and
// state; trust keys and the static market base come only from explicit host configuration.
import { DATA_DIR } from "../config.ts";
import { serverVersion } from "../environment.ts";
import { createWorkbenchRegistry } from "../../shared/workbench/registry.ts";
import { workbenchHostFacts } from "../../shared/workbench/host.ts";
import { createWorkbenchRuntime } from "./runtime-core.ts";

const appVersion = serverVersion();
// No official workbench packages ship anymore: the built-in short-video workbench was retired.
export const workbenchRuntime = createWorkbenchRuntime({
  dataDir: DATA_DIR,
  appVersion,
  env: process.env,
  builtins: createWorkbenchRegistry(workbenchHostFacts(appVersion)),
});

/** The dynamic catalog used by routes and chat (kept under the old name for those call sites). */
export const workbenchRegistry = workbenchRuntime.catalog;
export const workbenchMarket = workbenchRuntime.market;
