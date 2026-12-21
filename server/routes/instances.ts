import { randomUUID } from "node:crypto";
import { providerIconError } from "../../shared/provider-icon.ts";
import {
  assertSeparateClaudeAccount,
  configuredAccountDirectory,
  createClaudeAccountSchema,
  instanceSettingsSchema,
  newClaudeAccount,
} from "../claude/claude-accounts.ts";
import { updateClaudeCli } from "../claude/claude-update.ts";
import { persistableInstanceConfigs, saveConfig, withInstanceCli, type AppConfig } from "../config.ts";
import { addEndpoint, addEndpointSchema, isAddedEndpoint, withEndpointUrls } from "../openai-compat-endpoints.ts";
import type { InstanceConfigMap, ModelSelection, ProviderInstance } from "../contracts.ts";
import { removeAntigravityProfile } from "../drivers/antigravity-acp.ts";
import { BUILT_IN_DRIVERS } from "../drivers/builtIn.ts";
import { findCliCandidates, resetPathCache } from "../env/env-path.ts";
import type { ProviderRegistry } from "../harness/registry.ts";
import { checkEngine, type EngineCheck } from "../engine/engine-check.ts";
import { resolveDshDesktopCli } from "../engine/dsh-desktop.ts";
import { openDesktopApp, startDesktopHost } from "../engine/dsh-desktop-host.ts";
import { listDesktopSessions } from "../engine/dsh-desktop-sessions.ts";
import { DSH_DESKTOP_DRIVER_KIND } from "../drivers/acp/deepseek-desktop.ts";
import { dshHome } from "../drivers/deepseek-credentials.ts";
import { HOSTED_PROVIDER_SETTINGS_ERROR } from "../hosted/hosted-models.ts";
import type { ProviderAuthSessions } from "../provider/provider-auth-sessions.ts";
import { providerIconPatchSchema, withInstanceIcon } from "../provider/provider-icon.ts";
import { availableSelfModelTypes, configuredBaseOfferedModelIds, isChatExecutableModel, retainedTypedModels } from "../self-model-types.ts";
import type { AiSelfModelType } from "../../shared/ai-model-types.ts";
import { isLoopbackHost, isProxied } from "../request-auth.ts";
import type { SessionRegistry } from "../sessions.ts";
import type { Store } from "../store.ts";
import type { BusyFlag, ConfigStatus } from "./config.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface InstanceRouteDeps {
  store: Pick<Store, "bots" | "tasks" | "moveSelections">;
  /** A model a bot can move to when its provider or model is switched off; "" when there is none. */
  fallbackSelection?(excludeInstanceId: string): Promise<ModelSelection>;
  cfg: AppConfig;
  registry: Pick<ProviderRegistry, "get" | "refreshModels" | "installRuntime" | "cliTarget" | "forgetSnapshots">;
  sessions: Pick<SessionRegistry, "isLive">;
  providerAuthSessions: Pick<ProviderAuthSessions, "status" | "start" | "revokeOwner" | "signOut" | "complete" | "cancel">;
  hostedModels: boolean;
  providerConfigBusy: BusyFlag;
  providerInstancesChanging: Pick<Set<string>, "add" | "delete">;
  describeInstances(): Promise<unknown>;
  persistProviderInstance(instanceId: string, instances: InstanceConfigMap): Promise<void>;
  configStatus(): ConfigStatus;
  broadcast(payload: Record<string, unknown>): void;
  testCliBinary(cli: string, driver: (typeof BUILT_IN_DRIVERS)[number] | undefined): Promise<unknown>;
  cliProbeEnvironment(): NodeJS.ProcessEnv;
  threadBusy(botId: string, threadId: string): boolean;
  botForThread(botId: string, threadId: string): Pick<{ modelSelection: ModelSelection }, "modelSelection"> | null;
  activeGroupTurnForBot(botId: string): { threadId: string } | null;
  /** The server's tested-AI record (server/tested-ai.ts): a check there also settles the new-bot default. */
  checkInstance?(instance: ProviderInstance): Promise<EngineCheck>;
}

export function createInstanceRoutes(deps: InstanceRouteDeps): RouteHandler {
  const {
    store, cfg, registry, sessions, providerAuthSessions, hostedModels, providerConfigBusy, providerInstancesChanging,
    persistProviderInstance, configStatus, broadcast, testCliBinary, cliProbeEnvironment, threadBusy,
    botForThread, activeGroupTurnForBot,
  } = deps;
  const describeInstances = async () => hostedModels ? deps.describeInstances() : withEndpointUrls(await deps.describeInstances(), cfg.instances ?? {});
  /** Bots, their backups and threads, the new-bot default, or a turn running on it: a provider in use can't go away. */
  const providerInUse = (instanceId: string): boolean => cfg.defaultModelSelection?.instanceId === instanceId || store.bots.some((bot) =>
    bot.modelSelection.instanceId === instanceId || bot.fallback?.some(candidate => candidate.instanceId === instanceId) || store.tasks(bot.id).some((task) => task.modelSelection?.instanceId === instanceId)) ||
    busyProviderSelections().some((selection) => selection.instanceId === instanceId);
  const busyProviderSelections = () => store.bots.flatMap((bot) => {
    const busyTasks = store.tasks(bot.id).filter((task) => threadBusy(bot.id, task.threadId));
    const selections = busyTasks.map((task) => botForThread(bot.id, task.threadId)!.modelSelection);
    if (activeGroupTurnForBot(bot.id) || (bot.busy && busyTasks.length === 0)) selections.push(bot.modelSelection);
    return selections;
  });
  /** After the app installed its own copy of an engine whose CLI found a copy that does not start: point the engine at the
   * app's copy, as Set CLI would. Not while provider settings are changing or a bot is using the engine. */
  const useAppCopy = async (instanceId: string, cli: string): Promise<boolean> => {
    if (providerConfigBusy.get() || busyProviderSelections().some((selection) => selection.instanceId === instanceId)) return false;
    providerConfigBusy.set(true);
    providerInstancesChanging.add(instanceId);
    try {
      const result = withInstanceCli(cfg, instanceId, cli);
      const instances = persistableInstanceConfigs(result.config);
      if (!result.ok || !Object.hasOwn(instances, instanceId)) return false;
      await persistProviderInstance(instanceId, instances);
      return true;
    } finally {
      providerInstancesChanging.delete(instanceId);
      providerConfigBusy.set(false);
    }
  };
  // One updater per executable: Claude instances can share an install, and two self-updates would race its files.
  const claudeUpdatesInFlight = new Set<string>();
  return async ({ req, res, url, path, method, auth, json, readBody }) => {
    if (method === "GET" && path === "/api/instances/hidden") {
      const hidden = Object.entries(persistableInstanceConfigs(cfg)).filter(([, entry]) => entry.hidden === true);
      return json(res, 200, { instances: hidden.map(([instanceId, entry]) => ({ instanceId, driverKind: entry.driver, displayName: entry.displayName ?? BUILT_IN_DRIVERS.find((driver) => driver.driverKind === entry.driver)?.metadata.displayName ?? instanceId })) });
    }
    if (method === "GET" && path === "/api/instances") {
      // Rescan PATH: Windows never pushes PATH changes into a live process, so a CLI installed since launch stays invisible.
      resetPathCache();
      if (url.searchParams.get("fresh") === "1") registry.forgetSnapshots();
      return json(res, 200, { instances: await describeInstances() });
    }
    // GET /api/instances/:id/desktop-sessions — the sessions a desktop app has on this computer, read only: nothing is
    // resumed, opened or written, so listing twice leaves the app exactly as it was.
    const desktopSessions = /^\/api\/instances\/([\w.-]+)\/desktop-sessions$/.exec(path);
    if (method === "GET" && desktopSessions) {
      const instanceId = desktopSessions[1]!;
      const target = registry.cliTarget(instanceId);
      if (!target) return json(res, 404, { error: `unknown instance "${instanceId}"` });
      if (target.driverKind !== DSH_DESKTOP_DRIVER_KIND) {
        return json(res, 404, { error: `${instanceId} is not a DeepSeek Harness Desktop engine` });
      }
      const env: Record<string, string | undefined> = { ...process.env, ...cfg.instances?.[instanceId]?.environment };
      const cli = target.cli?.trim() || resolveDshDesktopCli({ env });
      // A heartbeat may ask often, so `diskOnly=1` reads the app's journal folders and never spawns its CLI.
      const diskOnly = url.searchParams.get("diskOnly") === "1";
      const listed = await listDesktopSessions({ cli, env, home: dshHome(env), diskOnly });
      return json(res, 200, { cli, ...listed });
    }
    // POST /api/instances/:id/desktop-host — start the desktop app's execution channel: one call through the app's own
    // CLI (the same spawn path the session list uses), and the one honest answer: connected, not installed, failed, or
    // did not answer in time. No window is started here.
    const desktopHost = /^\/api\/instances\/([\w.-]+)\/desktop-host$/.exec(path);
    if (method === "POST" && desktopHost) {
      const instanceId = desktopHost[1]!;
      const target = registry.cliTarget(instanceId);
      if (!target) return json(res, 404, { error: `unknown instance "${instanceId}"` });
      if (target.driverKind !== DSH_DESKTOP_DRIVER_KIND) {
        return json(res, 404, { error: `${instanceId} is not a DeepSeek Harness Desktop engine` });
      }
      const env: Record<string, string | undefined> = { ...process.env, ...cfg.instances?.[instanceId]?.environment };
      const cli = target.cli?.trim() || resolveDshDesktopCli({ env });
      return json(res, 200, await startDesktopHost({ cli, env, home: dshHome(env) }));
    }
    // POST /api/instances/:id/desktop-open — show the app's window. The only route that starts one, and only on request.
    const desktopOpen = /^\/api\/instances\/([\w.-]+)\/desktop-open$/.exec(path);
    if (method === "POST" && desktopOpen) {
      const instanceId = desktopOpen[1]!;
      const target = registry.cliTarget(instanceId);
      if (!target) return json(res, 404, { error: `unknown instance "${instanceId}"` });
      if (target.driverKind !== DSH_DESKTOP_DRIVER_KIND) {
        return json(res, 404, { error: `${instanceId} is not a DeepSeek Harness Desktop engine` });
      }
      const env: Record<string, string | undefined> = { ...process.env, ...cfg.instances?.[instanceId]?.environment };
      const cli = target.cli?.trim() || resolveDshDesktopCli({ env });
      return json(res, 200, openDesktopApp({ cli }));
    }
    const companyMutation = /^\/api\/instances\/(company\.[\w.-]+)(?:\/|$)/.exec(path);
    if (hostedModels && path.startsWith("/api/instances/") && method !== "GET") return json(res, 403, { error: HOSTED_PROVIDER_SETTINGS_ERROR });
    if (companyMutation && method !== "GET") return json(res, 403, { error: "Company accounts are read-only here. Manage this connection in desktop Settings." });

    const instanceIconPatch = /^\/api\/instances\/([\w.-]+)\/icon$/.exec(path);
    if (method === "PATCH" && instanceIconPatch) {
      if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
        return json(res, 415, { error: "content-type must be application/json" });
      }
      const parsed = providerIconPatchSchema.safeParse(await readBody(req, 192 * 1024));
      if (!parsed.success) {
        const detail = parsed.error.issues[0]?.message;
        return json(res, 400, { error: detail && detail !== "Invalid input" ? detail : "Choose a built-in icon or upload a PNG, JPEG, or WebP image up to 128 KB." });
      }
      if (parsed.data.icon) {
        const invalid = providerIconError(parsed.data.icon);
        if (invalid) return json(res, 400, { error: invalid });
      }
      if (providerConfigBusy.get()) return json(res, 409, { error: "provider settings are already being updated" });
      providerConfigBusy.set(true);
      try {
        const changed = withInstanceIcon(cfg, instanceIconPatch[1], parsed.data.icon);
        if (!changed.ok) return json(res, 404, { error: `unknown instance "${instanceIconPatch[1]}"` });
        saveConfig({ instances: changed.instances }, { replaceInstances: true });
        cfg.instances = changed.instances;
        broadcast({ kind: "config", ...configStatus() });
        return json(res, 200, { instances: await describeInstances() });
      } finally { providerConfigBusy.set(false); }
    }

    if (method === "POST" && path === "/api/instances/chatgpt-accounts") {
      if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) return json(res, 415, { error: "content-type must be application/json" });
      const parsed = createClaudeAccountSchema.pick({ displayName: true }).safeParse(await readBody(req, 8192));
      if (!parsed.success) return json(res, 400, { error: "Enter an account name (up to 80 characters)." });
      if (providerConfigBusy.get()) return json(res, 409, { error: "provider settings are already being updated" });
      providerConfigBusy.set(true);
      try {
        const instances = persistableInstanceConfigs(cfg);
        const instanceId = `chatgpt-${randomUUID()}`;
        // Reuse the selected executable, never another account's environment.
        const cli = (instances.chatgpt?.config as { cli?: unknown } | undefined)?.cli
          ?? (instances.codex?.config as { cli?: unknown } | undefined)?.cli;
        instances[instanceId] = { driver: "codex", displayName: parsed.data.displayName,
          config: { authMode: "chatgpt-plan", ...(typeof cli === "string" && cli ? { cli } : {}) } };
        await persistProviderInstance(instanceId, instances);
        return json(res, 201, { instanceId, instances: await describeInstances() });
      } finally { providerConfigBusy.set(false); }
    }

    if (method === "POST" && path === "/api/instances/openai-compat") {
      if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) return json(res, 415, { error: "content-type must be application/json" });
      const parsed = addEndpointSchema.safeParse(await readBody(req, 8192));
      if (!parsed.success) return json(res, 400, { error: "Enter a display name (up to 80 characters), a base URL and an API key." });
      if (providerConfigBusy.get()) return json(res, 409, { error: "provider settings are already being updated" });
      providerConfigBusy.set(true);
      try {
        const instances = persistableInstanceConfigs(cfg);
        const added = addEndpoint(instances, parsed.data);
        if ("error" in added) return json(res, 400, { error: added.error });
        await persistProviderInstance(added.instanceId, instances);
        return json(res, 201, { instanceId: added.instanceId, instances: await describeInstances() });
      } finally { providerConfigBusy.set(false); }
    }

    if (method === "POST" && path === "/api/instances/claude-accounts") {
      if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
        return json(res, 415, { error: "content-type must be application/json" });
      }
      const parsed = createClaudeAccountSchema.safeParse(await readBody(req, 8192));
      if (!parsed.success) return json(res, 400, { error: "Enter an account name (up to 80 characters) and an optional configuration directory." });
      if (providerConfigBusy.get()) return json(res, 409, { error: "provider settings are already being updated" });
      providerConfigBusy.set(true);
      try {
        const { instanceId, instances } = newClaudeAccount(cfg, parsed.data);
        await persistProviderInstance(instanceId, instances);
        return json(res, 201, { instanceId, instances: await describeInstances() });
      } finally { providerConfigBusy.set(false); }
    }

    const authStatus = /^\/api\/instances\/([\w.-]+)\/auth\/status$/.exec(path);
    if (method === "GET" && authStatus) {
      res.setHeader("cache-control", "no-store");
      const state = await providerAuthSessions.status(authStatus[1], auth.kind === "session" ? auth.session.id : "loopback", url.searchParams.get("flowId") ?? "");
      // A finished device sign-in changed what the engine reports; the page reads the engines next.
      if (state.phase !== "waiting") registry.forgetSnapshots();
      return json(res, 200, { auth: state });
    }
    const instanceAction = /^\/api\/instances\/([\w.-]+)\/(refresh-models|install|check|auth\/start|auth\/complete|auth\/cancel|auth\/sign-out)$/.exec(path);
    if (method === "POST" && instanceAction) {
      if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
        return json(res, 415, { error: "content-type must be application/json" });
      }
      const instanceId = instanceAction[1];
      const action = instanceAction[2];
      const owner = auth.kind === "session" ? auth.session.id : "loopback";
      if (action.startsWith("auth/")) res.setHeader("cache-control", "no-store");
      try {
        if (action === "check") {
          const instance = registry.get(instanceId);
          if (!instance) return json(res, 404, { error: "unknown instance" });
          res.setHeader("cache-control", "no-store");
          return json(res, 200, await (deps.checkInstance ?? checkEngine)(instance));
        }
        if (action === "refresh-models") {
          if (!(await registry.refreshModels(instanceId))) return json(res, 404, { error: "unknown instance" });
          // Registry-discovered models live only in the live catalog. After a refresh, drop any typedModels snapshot the
          // catalog no longer offers so call listing and pinned dialing stop immediately; explicit config extras/defaults
          // are ordinary configured offers and remain untouched.
          const refreshed = registry.get(instanceId);
          const current = cfg.instances?.[instanceId];
          if (refreshed && current?.typedModels?.length) {
            const offered = new Set([refreshed.models.default, ...refreshed.models.options.map((model) => model.id)].map((id) => id.trim()).filter(Boolean));
            const retained = retainedTypedModels(current.modelTypes, current.typedModels, offered);
            if (retained.length !== current.typedModels.length || retained.some((id, index) => id !== current.typedModels![index])) {
              const nextEntry = { ...current };
              if (retained.length) nextEntry.typedModels = retained; else delete nextEntry.typedModels;
              await persistProviderInstance(instanceId, { ...(cfg.instances ?? {}), [instanceId]: nextEntry });
            }
          }
          return json(res, 200, { instances: await describeInstances() });
        }
        if (action === "install") {
          const installed = await registry.installRuntime(instanceId);
          if (!installed) return json(res, 404, { error: "Installing this engine from Settings is not available on this server. Use the install command on the machine running MengBot." });
          const usingAppCopy = installed !== true && await useAppCopy(instanceId, installed.useCli);
          return json(res, 200, { instances: await describeInstances(), ...(usingAppCopy ? { usingAppCopy: true } : {}) });
        }
        if (action === "auth/start") {
          const instance = registry.get(instanceId);
          if (!instance) return json(res, 404, { error: "unknown instance" });
          // The official local OAuth callback terminates on this machine, not a phone or a remote browser.
          if (instance.authenticationMethod === "browser-pkce" && (isProxied(req) || !isLoopbackHost(req.socket.remoteAddress))) {
            return json(res, 403, { error: "Continue with ChatGPT on the computer running MengBot. Hosted Pro sign-in requires OpenAI's hosted-app approval." });
          }
          const started = await providerAuthSessions.start(instance, owner);
          if (started.phase === "succeeded") registry.forgetSnapshots();
          // Revocation can arrive while the CLI is obtaining a device code.
          if (auth.kind === "session" && !sessions.isLive(auth.session.id)) {
            providerAuthSessions.revokeOwner(owner);
            return json(res, 401, { error: "Your session ended. Start a new sign-in." });
          }
          return json(res, 200, { auth: started });
        }
        if (action === "auth/sign-out") {
          const instance = registry.get(instanceId);
          if (!instance) return json(res, 404, { error: "unknown instance" });
          await providerAuthSessions.signOut(instance, owner);
          registry.forgetSnapshots();
          return json(res, 200, { instances: await describeInstances() });
        }
        if (action === "auth/complete") {
          const body = await readBody(req);
          const flowId = typeof body?.flowId === "string" ? body.flowId : "";
          // `code` for a pasted sign-in code (Claude), `callbackUrl` for a browser callback
          const callbackUrl = typeof body?.callbackUrl === "string" ? body.callbackUrl : typeof body?.code === "string" ? body.code : "";
          if (!flowId || !callbackUrl) return json(res, 400, { error: "flowId and a code or callbackUrl are required" });
          await providerAuthSessions.complete(instanceId, owner, flowId, callbackUrl);
          registry.forgetSnapshots();
          return json(res, 200, { ok: true });
        }
        const body = await readBody(req, 4096);
        await providerAuthSessions.cancel(instanceId, owner, typeof body?.flowId === "string" ? body.flowId : "");
        return json(res, 200, { ok: true });
      } catch (error) {
        const requestedStatus = error && typeof error === "object" ? (error as { status?: unknown }).status : undefined;
        const status = typeof requestedStatus === "number" && [400, 401, 404, 409, 413, 415].includes(requestedStatus) ? requestedStatus : 500;
        return json(res, status, { error: error instanceof Error ? error.message : String(error) });
      }
    }

    // ?name=claude → every `claude` on the augmented PATH, in PATH order (first = what a bare name runs).
    if (method === "GET" && path === "/api/cli-candidates") {
      const name = url.searchParams.get("name") ?? "";
      resetPathCache();
      return json(res, 200, { candidates: findCliCandidates(name) });
    }

    // POST {cli, driver} → spawn `<cli> --version` with the PATH a turn would use.
    if (method === "POST" && path === "/api/cli-test") {
      // JSON-only: this executes a local binary, so a hostile page must not send it as a simple cross-origin request.
      if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
        return json(res, 415, { error: "content-type must be application/json" });
      }
      const body = await readBody(req);
      const cli = typeof body?.cli === "string" ? body.cli.trim() : "";
      if (!cli || /[\n\r]/.test(cli)) return json(res, 400, { error: "cli must be a non-empty path" });
      const driver = typeof body?.driver === "string" ? BUILT_IN_DRIVERS.find((d) => d.driverKind === body.driver) : undefined;
      // testCliBinary uses a credential-redacted environment, so wrapper arguments cannot read inherited secrets.
      const probe = await testCliBinary(cli, driver);
      return json(res, 200, probe);
    }

    // No command or path comes from the request: the registry supplies this instance's executable. JSON-only.
    const claudeUpdate = /^\/api\/instances\/([\w.-]+)\/claude-update$/.exec(path);
    if (method === "POST" && claudeUpdate) {
      if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
        return json(res, 415, { error: "content-type must be application/json" });
      }
      await readBody(req);
      const target = registry.cliTarget(claudeUpdate[1]);
      if (!target) return json(res, 404, { error: "no such provider instance" });
      if (target.driverKind !== "claudeAgent") {
        return json(res, 400, { error: "only Claude Code instances can be updated here" });
      }
      if (!target.cli) return json(res, 409, { error: "this Claude instance has no configured executable" });
      if (claudeUpdatesInFlight.has(target.cli)) {
        return json(res, 409, { error: "this Claude installation is already updating" });
      }
      const active = busyProviderSelections().some((selection) => registry.cliTarget(selection.instanceId)?.cli === target.cli);
      if (active) {
        return json(res, 409, { error: "wait for running Claude tasks to finish before updating" });
      }

      claudeUpdatesInFlight.add(target.cli);
      try {
        const result = await updateClaudeCli(target.cli, cliProbeEnvironment());
        resetPathCache();
        return json(res, 200, { ok: true, version: result.version });
      } catch (error) {
        return json(res, 500, { error: error instanceof Error ? error.message : String(error) });
      } finally {
        claudeUpdatesInFlight.delete(target.cli);
        // Even a failed update may have replaced the executable.
        registry.forgetSnapshots();
      }
    }

    // PATCH /api/instances/:id {cli: "/path/to/cli" | ""}: "" reverts to the driver default.
    const instancePatch = /^\/api\/instances\/([\w.-]+)$/.exec(path);
    if (method === "PATCH" && instancePatch) {
      // JSON-only, so a hostile page cannot send it as a simple request.
      if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
        return json(res, 415, { error: "content-type must be application/json" });
      }
      const parsed = instanceSettingsSchema.safeParse(await readBody(req, 16384));
      if (!parsed.success) return json(res, 400, { error: "Supply a valid CLI path, account name, configuration directory, boolean tools setting or a reply wait of 1 to 60 minutes." });
      const body = parsed.data;
      const instanceId = instancePatch[1];
      if (providerConfigBusy.get()) return json(res, 409, { error: "provider settings are already being updated" });
      if (busyProviderSelections().some((selection) => selection.instanceId === instanceId)) {
        return json(res, 409, { error: "Wait for bots using this account to finish before changing its settings." });
      }
      providerConfigBusy.set(true);
      providerInstancesChanging.add(instanceId);
      try {
        const result = body.cli === undefined ? { ok: true, config: cfg } : withInstanceCli(cfg, instanceId, body.cli);
        const instances = persistableInstanceConfigs(result.config);
        if (!result.ok || !Object.hasOwn(instances, instanceId)) return json(res, 404, { error: `unknown instance "${instanceId}"` });
        const entry = instances[instanceId];
        if ((body.configDir !== undefined && entry.driver !== "claudeAgent") || (body.displayName !== undefined && !["claudeAgent", "codex"].includes(entry.driver))) {
          return json(res, 400, { error: "Account settings are available for Claude and ChatGPT accounts only." });
        }
        // Validate the modelTypes patch and its relationship to the final model set BEFORE any store/config side effect
        // (hidden/enabled/disabledModels/reassign all run below). A bad request must change nothing, not half-apply.
        const typedInstance = { instanceId, driverKind: entry.driver, access: entry.access };
        const requestedExtra = body.extraModels !== undefined
          ? [...new Set(body.extraModels.map((id) => id.trim()).filter(Boolean))]
          : [...(entry.extraModels ?? [])];
        const removedExtra = body.extraModels !== undefined ? (entry.extraModels ?? []).filter((id) => !requestedExtra.includes(id)) : [];
        // undefined = legacy instance that never had type governance; any existing map (even {}) stays an object marker.
        let plannedModelTypes: Record<string, AiSelfModelType> | undefined = entry.modelTypes === undefined ? undefined : { ...entry.modelTypes };
        if (removedExtra.length && plannedModelTypes) for (const id of removedExtra) delete plannedModelTypes[id];
        // The live registry offer is checked NOW; the saved base configuration (default/fixed lists/final extras) is the
        // other source of legitimate models. An old typedModels snapshot never authorises a new ghost edit by itself.
        const target = registry.get(instanceId);
        const registryOffered = new Set<string>([
          ...(target?.models.default ? [target.models.default] : []),
          ...((target?.models.options ?? []).map((model) => model.id)),
        ].map((id) => id.trim()).filter(Boolean));
        const configBaseFinal = configuredBaseOfferedModelIds({ ...entry, extraModels: requestedExtra });
        if (body.modelTypes !== undefined) {
          if (body.modelTypes === null) {
            // Clearing never returns a governed instance to legacy undefined semantics.
            if (entry.modelTypes !== undefined) plannedModelTypes = {};
          } else {
            const available = availableSelfModelTypes(typedInstance);
            const finalModels = new Set<string>([...registryOffered, ...configBaseFinal]);
            for (const [rawId, value] of Object.entries(body.modelTypes)) {
              const id = rawId.trim();
              if (!id) return json(res, 400, { error: "Model ids must not be empty." });
              // Ghost keys are rejected, including on removal: the allowed set is the registry's current offer plus the
              // default/manual extras in the final configuration (so extraModels and its type may arrive together).
              if (!finalModels.has(id)) return json(res, 400, { error: `Model "${id}" is not offered by this provider.` });
              if (value === "auto" || value === null) {
                if (plannedModelTypes !== undefined) delete plannedModelTypes[id];
                continue;
              }
              if (!available.includes(value)) return json(res, 400, { error: `Model type "${value}" is not available for this provider.` });
              plannedModelTypes ??= {};
              plannedModelTypes[id] = value;
            }
          }
        }
        // Persist only explicit declarations for registry-discovered models that are not already ordinary configured
        // offers (default/fixed lists/extras). This lets ownRealtimeRows/pinnedCallTarget recognise them without changing
        // default/config.model or adding them to extraModels (so they are never mislabelled manual/unassociated).
        const plannedTypedModels = retainedTypedModels(
          plannedModelTypes,
          [...(entry.typedModels ?? []), ...Object.keys(plannedModelTypes ?? {})],
          registryOffered.size ? registryOffered : undefined,
        ).filter((id) => !configBaseFinal.has(id));
        if (body.hidden === true && providerInUse(instanceId)) {
          return json(res, 409, { error: "Choose another model for the bots and default model using this provider before hiding it." });
        }
        if (body.hidden !== undefined) {
          if (body.hidden) entry.hidden = true;
          else delete entry.hidden;
        }
        if (body.enabled !== undefined) {
          // Off is not gone: the key and its settings stay, the provider just stops being offered. A provider in use
          // moves its bots and defaults to another model only when the caller asked for that (reassign).
          if (!body.enabled && providerInUse(instanceId)) {
            const fallback = body.reassign && deps.fallbackSelection ? await deps.fallbackSelection(instanceId) : null;
            if (!fallback || !fallback.instanceId || !fallback.model) {
              return json(res, 409, {
                error: body.reassign
                  ? "No other model is ready yet. Add and switch on another model provider before switching this one off."
                  : "Bots or the default model still use this provider. Move them to another model, or switch it off and move them automatically.",
                inUse: true,
                canReassign: Boolean(deps.fallbackSelection),
              });
            }
            store.moveSelections((selection) => selection.instanceId === instanceId, fallback);
            if (cfg.defaultModelSelection?.instanceId === instanceId) cfg.defaultModelSelection = structuredClone(fallback);
            const recovery = cfg.automaticRecovery;
            if (recovery && recovery.backup?.instanceId === instanceId) {
              cfg.automaticRecovery = { enabled: recovery.enabled, backup: structuredClone(fallback) };
            }
            const defaults = cfg.newBotDefaults;
            if (defaults?.profile.modelSelection?.instanceId === instanceId) {
              cfg.newBotDefaults = { ...defaults, profile: { ...defaults.profile, modelSelection: structuredClone(fallback) } };
            }
            saveConfig({
              ...(cfg.defaultModelSelection ? { defaultModelSelection: cfg.defaultModelSelection } : {}),
              ...(cfg.automaticRecovery ? { automaticRecovery: cfg.automaticRecovery } : {}),
              ...(cfg.newBotDefaults ? { newBotDefaults: cfg.newBotDefaults } : {}),
            });
          }
          // An explicit on is kept as written: without one a provider follows whether it has a key or an account.
          // Turning a vendor on also turns all of its models on; each model can be switched off again afterwards.
          entry.enabled = body.enabled === true;
          if (body.enabled) {
            // A vendor preset names its recommended few (seedModels). Turning a 100-model vendor on must not put all
            // 100 into every picker: recommend those, list the rest under All models, and keep any explicit choice.
            const offered = registry.get(instanceId)?.models.options.map((model) => model.id) ?? [];
            const seeds = (entry.config as { seedModels?: unknown } | undefined)?.seedModels;
            const recommended = Array.isArray(seeds)
              ? seeds.filter((id): id is string => typeof id === "string" && offered.includes(id))
              : [];
            if (recommended.length && offered.length > recommended.length) {
              entry.disabledModels = offered.filter((id) => !recommended.includes(id));
            } else {
              delete entry.disabledModels;
            }
          }
        }
        if (body.disabledModels !== undefined) {
          const target = registry.get(instanceId);
          // One provider can keep some of its models on. A model switched off here also leaves every bot and default
          // that named it, moving to a model of the same provider that is still on.
          const offered = [...new Set([target?.models.default, ...(target?.models.options ?? []).map((model) => model.id)]
            .filter((id): id is string => Boolean(id?.trim())))];
          const next = [...new Set(body.disabledModels)];
          const unknown = next.filter((id) => !offered.includes(id));
          if (unknown.length) return json(res, 400, { error: `Model "${unknown[0]}" is not offered by this provider.` });
          if (offered.length && next.length >= offered.length) return json(res, 409, { error: "Keep at least one model switched on for this provider." });
          const previous = entry.disabledModels ?? [];
          const newlyOff = next.filter((id) => !previous.includes(id));
          if (newlyOff.length) {
            // A model left on must still be executable ordinary chat: never move bots/defaults onto a realtime-typed or unroutable row.
            const keep = offered.find((id) => !next.includes(id) && isChatExecutableModel({ ...typedInstance, modelTypes: plannedModelTypes }, id));
            if (!keep) return json(res, 409, { error: "Keep at least one chat-capable model switched on for this provider." });
            const replacement = { instanceId, model: keep };
            store.moveSelections((selection) => selection.instanceId === instanceId && newlyOff.includes(selection.model), replacement);
            // The workspace default, the recovery backup and the new-bot template must not keep naming a model that is
            // off, or the next employee a Chief creates inherits it.
            const namesOff = (selection: ModelSelection | undefined) =>
              Boolean(selection && selection.instanceId === instanceId && newlyOff.includes(selection.model));
            let moved = false;
            if (namesOff(cfg.defaultModelSelection)) { cfg.defaultModelSelection = { ...replacement }; moved = true; }
            if (namesOff(cfg.automaticRecovery?.backup)) {
              const recovery = cfg.automaticRecovery!;
              cfg.automaticRecovery = { enabled: recovery.enabled, backup: { ...replacement } };
              moved = true;
            }
            const defaults = cfg.newBotDefaults;
            if (defaults && namesOff(defaults.profile.modelSelection)) {
              cfg.newBotDefaults = { ...defaults, profile: { ...defaults.profile, modelSelection: { ...replacement } } } as NonNullable<AppConfig["newBotDefaults"]>;
              moved = true;
            }
            if (moved) saveConfig({
              ...(cfg.defaultModelSelection ? { defaultModelSelection: cfg.defaultModelSelection } : {}),
              ...(cfg.automaticRecovery ? { automaticRecovery: cfg.automaticRecovery } : {}),
              ...(cfg.newBotDefaults ? { newBotDefaults: cfg.newBotDefaults } : {}),
            });
          }
          if (next.length) entry.disabledModels = next; else delete entry.disabledModels;
        }
        if (body.extraModels !== undefined) {
          // Models typed by hand are theirs alone: they belong to no vendor, so a vendor switch never turns them off.
          const next = [...new Set(body.extraModels.map((id) => id.trim()).filter(Boolean))];
          const previous = entry.extraModels ?? [];
          const removed = previous.filter((id) => !next.includes(id));
          if (removed.length) {
            const target = registry.get(instanceId);
            const offered = [...new Set([target?.models.default, ...(target?.models.options ?? []).map((model) => model.id), ...next]
              .filter((id): id is string => Boolean(id?.trim())))];
            const keep = offered.find((id) => !removed.includes(id) && isChatExecutableModel({ ...typedInstance, modelTypes: plannedModelTypes }, id));
            if (!keep) return json(res, 409, { error: "Keep at least one chat-capable model for this provider." });
            store.moveSelections((selection) => selection.instanceId === instanceId && removed.includes(selection.model), { instanceId, model: keep });
          }
          if (next.length) entry.extraModels = next; else delete entry.extraModels;
        }
        // Apply the pre-validated map only after all checks succeeded. Empty {} is preserved for governed instances so
        // deleting the last override does not silently restore legacy permissive realtime pinning.
        if (plannedModelTypes !== undefined) entry.modelTypes = plannedModelTypes; else delete entry.modelTypes;
        if (plannedTypedModels.length) entry.typedModels = plannedTypedModels; else delete entry.typedModels;
        if (body.apiKey !== undefined || body.clearApiKey === true) {
          if (!isAddedEndpoint(instanceId, entry)) {
            return json(res, 400, { error: "This provider's key is managed elsewhere." });
          }
          if (body.apiKey !== undefined && /^https?:\/\//i.test(body.apiKey)) {
            return json(res, 400, { error: "That API key looks like a URL. Paste the secret key itself, not a web address." });
          }
          const config = { ...(entry.config as Record<string, unknown>) };
          if (body.clearApiKey === true) delete config.key;
          else if (body.apiKey !== undefined) config.key = body.apiKey;
          entry.config = config;
        }
        if (body.tools !== undefined) {
          if (!["openai-compat", "grok", "minimax", "mistral", "cerebras", "groq", "greenference", "meta"].includes(entry.driver)) {
            return json(res, 400, { error: "The tools setting is available for OpenAI-compatible, Grok API, MiniMax API, Mistral API, Cerebras API, Groq API, Greenference API and Meta API instances only." });
          }
          entry.config = { ...entry.config as Record<string, unknown>, tools: body.tools };
        }
        if (body.replyWaitMinutes !== undefined) {
          if (entry.driver !== "openai-compat") return json(res, 400, { error: "The reply wait is available for OpenAI-compatible servers only." });
          const { replyWaitMinutes: _previous, ...rest } = (entry.config ?? {}) as Record<string, unknown>;
          entry.config = body.replyWaitMinutes === null ? rest : { ...rest, replyWaitMinutes: body.replyWaitMinutes };
        }
        if (body.displayName !== undefined) entry.displayName = body.displayName;
        if (body.configDir !== undefined) {
          let previousDir: string | undefined;
          try { previousDir = configuredAccountDirectory(entry); } catch { }
          entry.config = { ...entry.config as Record<string, unknown>, configDir: body.configDir };
          if (previousDir !== configuredAccountDirectory(entry)) {
            const used = store.bots.some((bot) => bot.modelSelection.instanceId === instanceId || bot.fallback?.some(candidate => candidate.instanceId === instanceId) || store.tasks(bot.id).some((task) =>
              task.modelSelection?.instanceId === instanceId || task.resumeCursors[instanceId] || task.lastInstanceId === instanceId));
            if (used) return json(res, 409, { error: "This account is used by bots or conversation history. Add another account and select it for the bot instead." });
            assertSeparateClaudeAccount(instances, instanceId, entry);
          }
        }
        await persistProviderInstance(instanceId, instances);
        return json(res, 200, { instances: await describeInstances() });
      } finally {
        providerInstancesChanging.delete(instanceId);
        providerConfigBusy.set(false);
      }
    }

    if (method === "DELETE" && instancePatch) {
      const instanceId = instancePatch[1];
      if (providerConfigBusy.get()) return json(res, 409, { error: "provider settings are already being updated" });
      const instances = persistableInstanceConfigs(cfg);
      if (!Object.hasOwn(instances, instanceId)) return json(res, 404, { error: "unknown instance" });
      const addedChatgpt = instances[instanceId].driver === "codex" && instanceId.startsWith("chatgpt-");
      const addedAntigravity = instances[instanceId].driver === "antigravityAgent" && instanceId.startsWith("antigravity-");
      if (!addedChatgpt && !addedAntigravity && !isAddedEndpoint(instanceId, instances[instanceId]) && (instances[instanceId].driver !== "claudeAgent" || instanceId === "claude")) {
        return json(res, 400, { error: "Only added Claude, ChatGPT, and Antigravity accounts and OpenAI-compatible endpoints can be removed here." });
      }
      if (providerInUse(instanceId)) {
        return json(res, 409, { error: "Choose another account for the bots and default model using this account before removing it." });
      }
      // MengBot keeps a ChatGPT account's sign-in in its own data folder: removing the account clears it.
      const live = addedChatgpt ? registry.get(instanceId) : undefined;
      if (live?.signOut) {
        try { await providerAuthSessions.signOut(live, auth.kind === "session" ? auth.session.id : "loopback"); }
        catch (error) {
          if ((error as { code?: unknown }).code !== "chatgpt_revocation_unconfirmed") {
            return json(res, 409, { error: error instanceof Error ? error.message : String(error) });
          }
        }
      }
      providerConfigBusy.set(true);
      providerInstancesChanging.add(instanceId);
      try {
        delete instances[instanceId];
        await persistProviderInstance(instanceId, instances);
        // An added Antigravity account's Google sign-in lives in MengBot's data folder too: removing the account deletes it.
        if (addedAntigravity) await removeAntigravityProfile(instanceId);
        return json(res, 200, { instances: await describeInstances() });
      } finally {
        providerInstancesChanging.delete(instanceId);
        providerConfigBusy.set(false);
      }
    }
    return PASS;
  };
}
