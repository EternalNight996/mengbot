// server/runtime/context.ts
// 12 个根单例 + 云环境常量。所有上层模块都从这里取，而不是从 index.ts 互相引用。
import { BOOT_CLOUD_SECRETS } from "../cloud/cloud-secrets-boot.ts";
import { join } from "node:path";
import { cacheUntilConfigChanges, loadConfig, DATA_DIR } from "../config.ts";
import { BUILT_IN_DRIVERS } from "../drivers/builtIn.ts";
import { ProviderRegistry } from "../harness/registry.ts";
import { cloudHomeConfiguration } from "../cloud/cloud-home.ts";
import { withNewBotEffort } from "../default/default-model-selection.ts";
import type { ModelSelection } from "../contracts.ts";
import { Store } from "../store.ts";
import { hostedWorkspaceConfiguration, hostedWorkspaceConfigured } from "../enterprise.ts";
import { parseAllowList } from "../account-signin.ts";
import { state } from "./state.ts";
import { listPriceFor } from "../model/model-prices.ts";
import {
  selectAutoAssignment, autoAssignEnabled, toModelAssignment, classifyRole, stateHashFor,
} from "./auto-assign.ts";
import type { AutoAssignInput, AutoAssignInstance, AutoAssignOutput } from "./auto-assign.ts";
import { appendAutoAssignDecision } from "../decision-log.ts";
import { modelHealth } from "./model-health.ts";
import type { CapabilityTier, NewBotAssignment } from "../../shared/auto-assign.ts";
import { isChatExecutableModel } from "../self-model-types.ts";

export const signInAllowList = cacheUntilConfigChanges((config) => ({
  admins: parseAllowList(config.signIn?.admins?.join(",")),
  members: parseAllowList(config.signIn?.members?.join(",")),
}));
/** The addresses allowed to reach the sign-in screens; empty means any address. */
export const signInAllowedIps = cacheUntilConfigChanges((config) => config.signIn?.ips ?? []);
export const CLOUD_SECRETS = BOOT_CLOUD_SECRETS;
export const CLOUD_ENV: NodeJS.ProcessEnv = { ...process.env, ...CLOUD_SECRETS };
export const CLOUD_HOME = cloudHomeConfiguration(CLOUD_ENV);
export const appLanguage = (): string | undefined => cfg.language ?? CLOUD_TEAM?.language;
export const HOSTED_WORKSPACE = hostedWorkspaceConfigured();
export { DESKTOP_MANAGED } from "./env.ts";
export const cfg = loadConfig();
export const registry = new ProviderRegistry(BUILT_IN_DRIVERS, { statusFile: join(DATA_DIR, "providers", "engine-status.json") });
export function sharedMembership(): boolean {
  return CLOUD_TEAM !== null || hostedWorkspaceConfiguration()?.portalMembership === true || signInAllowList().members.length > 0;
}
/** 装配自动分配的入参：厂商实例 + 用量分布 + 状态指纹，交给纯函数 selectAutoAssignment 跑 0-4 层。 */
function buildAutoAssignInput(role: string): { input: AutoAssignInput; stateHash: string } {
  const usedByProvider: Record<string, number> = {};
  const usedByModel: Record<string, number> = {};
  for (const bot of store.bots) {
    const sel = bot.modelSelection;
    if (!sel?.instanceId) continue;
    usedByProvider[sel.instanceId] = (usedByProvider[sel.instanceId] ?? 0) + 1;
    usedByModel[`${sel.instanceId}/${sel.model}`] = (usedByModel[`${sel.instanceId}/${sel.model}`] ?? 0) + 1;
  }
  const instances: AutoAssignInstance[] = [];
  for (const instance of registry.instances()) {
    const entry = cfg.instances?.[instance.instanceId];
    const typedInstance = { instanceId: instance.instanceId, driverKind: instance.driverKind, access: entry?.access ?? registry.access(instance.instanceId), modelTypes: entry?.modelTypes };
    // Automatic assignment is for ordinary chat only: realtime-typed / unroutable models never enter candidates or seeds.
    const offered = instance.models.options.filter((model) => !entry?.disabledModels?.includes(model.id) && isChatExecutableModel(typedInstance, model.id)).map((model) => model.id);
    const rawDefault = instance.models.default.trim();
    const defaultModel = rawDefault && offered.includes(rawDefault) ? rawDefault : offered[0] ?? "";
    const seeds = (entry?.config as { seedModels?: unknown } | undefined)?.seedModels;
    const seedModels = Array.isArray(seeds)
      ? seeds.filter((id): id is string => typeof id === "string" && offered.includes(id))
      : [];
    const snapshot = registry.lastSnapshot(instance.instanceId);
    instances.push({
      instanceId: instance.instanceId,
      driverKind: instance.driverKind,
      access: entry?.access ?? registry.access(instance.instanceId),
      state: snapshot?.state ?? "unavailable",
      authenticated: snapshot?.authenticated,
      billing: snapshot?.billing,
      freeFallback: snapshot?.freeFallback,
      enabled: entry?.enabled,
      hidden: entry?.hidden,
      disabledModels: entry?.disabledModels ?? [],
      offered,
      seedModels,
      defaultModel,
    });
  }
  const stateHash = stateHashFor(role, instances, usedByProvider, usedByModel);
  return {
    input: {
      role,
      instances,
      usedByProvider,
      usedByModel,
      health: (instanceId, model) => modelHealth.signal(instanceId, model),
      priceOf: (model) => listPriceFor(model),
    },
    stateHash,
  };
}

/** 一个选型是否仍合法：instanceId/model 非空、实例未 disabled、模型未被 disabledModels 移除。 */
function selectionAllowed(candidate: ModelSelection): boolean {
  const entry = cfg.instances?.[candidate.instanceId];
  if (!(candidate.instanceId && candidate.model) || entry?.enabled === false || entry?.disabledModels?.includes(candidate.model)) return false;
  return isChatExecutableModel({ instanceId: candidate.instanceId, driverKind: entry?.driver ?? registry.get(candidate.instanceId)?.driverKind, access: entry?.access ?? registry.access(candidate.instanceId), modelTypes: entry?.modelTypes }, candidate.model);
}

/** 模板/兜底路径：给定一个具体选择（模板模型或 bootSelection），校验并加 effort。用户手动改过的模型永不自动改回——只有新建时走这里。 */
function newBotSelection(selection: ModelSelection, _role?: string): ModelSelection {
  const finish = (chosen: ModelSelection) =>
    withNewBotEffort(chosen, cfg.newBots?.effort, registry.get(chosen.instanceId)?.adapter.capabilities.effortLevels);
  const boot = selectionAllowed(state.bootSelection) ? state.bootSelection : { instanceId: "", model: "" };
  return finish(selectionAllowed(selection) ? selection : boot);
}

/** 回退到 bootSelection（经 newBotSelection 校验），落一条决策日志并写 fallbackReason；绝不抛异常、绝不阻塞建员工。 */
function autoAssignFallback(role: string, roleTier: CapabilityTier, startedAt: number, stateHash: string,
  result: AutoAssignOutput, reason: "exception" | "invalid-selection" | "no-available-target"): NewBotAssignment {
  appendAutoAssignDecision(DATA_DIR, {
    stateHash, roleTier, latencyMs: Date.now() - startedAt,
    selection: result.selection, noAvailableTarget: result.noAvailableTarget, fallbackReason: reason,
    candidates: result.candidates, excluded: result.excluded,
  });
  return {
    selection: newBotSelection(state.bootSelection, role),
    assignment: { ...toModelAssignment(result), fallbackReason: reason },
  };
}

/** 自动分配路径：无模板模型时按 0-4 层选一个。整段包 try/catch + 结果校验，任何异常 / 非法结果 / 全排除都回退
 * bootSelection（经 newBotSelection 校验）并写 fallbackReason（exception / invalid-selection / no-available-target），
 * 绝不抛异常、绝不阻塞建员工。每次新建都落一条决策日志（不含对话内容）。 */
function autoNewBotAssignment(role?: string): NewBotAssignment | null {
  if (!autoAssignEnabled(cfg.newBots?.autoAssign)) return null;
  const roleText = role ?? "";
  const roleTier = classifyRole(roleText).capabilityFloor;
  const startedAt = Date.now();

  const empty: AutoAssignOutput = { candidates: [], excluded: [], selection: null, assignmentReason: [], noAvailableTarget: false };
  let stateHash = "";
  let result: AutoAssignOutput;
  try {
    const built = buildAutoAssignInput(roleText);
    stateHash = built.stateHash;
    result = selectAutoAssignment(built.input);
  } catch {
    return autoAssignFallback(roleText, roleTier, startedAt, stateHash, empty, "exception");
  }

  // 结果校验：选出的目标必须仍合法（实例 enabled、模型未被 disabledModels 移除），否则按非法答案回退。
  if (result.selection && !selectionAllowed(result.selection)) {
    return autoAssignFallback(roleText, roleTier, startedAt, stateHash, result, "invalid-selection");
  }
  if (!result.selection) {
    return autoAssignFallback(roleText, roleTier, startedAt, stateHash, result, "no-available-target");
  }

  appendAutoAssignDecision(DATA_DIR, {
    stateHash, roleTier, latencyMs: Date.now() - startedAt,
    selection: result.selection, noAvailableTarget: false,
    candidates: result.candidates, excluded: result.excluded,
  });
  return {
    selection: withNewBotEffort(result.selection, cfg.newBots?.effort,
      registry.get(result.selection.instanceId)?.adapter.capabilities.effortLevels),
    assignment: toModelAssignment(result),
  };
}

export const store = new Store(
  () => state.bootSelection,
  newBotSelection,
  (instanceId) => registry.cliTarget(instanceId)?.driverKind,
  () => appLanguage() ?? Intl.DateTimeFormat().resolvedOptions().locale,
  () => sharedMembership() ? undefined : cfg.profile?.name,
  autoNewBotAssignment,
);

export const CLOUD_TEAM = CLOUD_HOME?.team ?? null;
export const CLOUD_PERSONAL = CLOUD_HOME !== null && CLOUD_TEAM === null;
