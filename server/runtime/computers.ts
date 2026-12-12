// server/runtime/computers.ts
// 计算机/引擎选择与共享电脑归属。
import { loadEnvironmentId } from "../environment.ts";
import { DATA_DIR, instanceConfigs } from "../config.ts";
import { SessionRegistry } from "../sessions.ts";
import { join } from "node:path";
import { signInAllowList, cfg, store, registry } from "./context.ts";
import { allowedScopes } from "../account-signin.ts";
import { hostedWorkspaceConfiguration } from "../enterprise.ts";
import { DeviceLinks } from "../device-links.ts";
import { SharedComputers, LentComputers } from "../shared/shared-computers.ts";
import { lentCopies } from "../routes/cloud-sync.ts";
import { hostedModelPolicy } from "../hosted/hosted-models.ts";
import { holdUntilFirstEngineRead } from "../first/first-engine-read.ts";
import { type Message, type BotRecord } from "../store.ts";
import { type DataContext } from "../data/data-context.ts";
import { type Surface } from "../surface.ts";
import { TurnResources, type TurnOwner } from "../turn/turn-resources.ts";
import { SharedComputerControl } from "../shared/shared-computer-control.ts";
import { type ApprovalMode, modelSwitchNeedsAsk } from "../../shared/approval-mode.ts";
import { type ModelSelection } from "../contracts.ts";
import { type ThreadEngine } from "../thread/thread-model.ts";
import { TeamComputers, type TeamComputerRecord, teamComputerOwner } from "../team/team-computers.ts";
import { CONTROL_WAIT_MS, CONTROL_ACT_WITHIN_MS } from "../control-client.ts";
import { createComputerPreviews } from "../computer/computer-previews.ts";
import { type RemoteComputerProvider } from "./pollers.ts";
import { type CloudEngine } from "../../shared/cloud-computer.ts";

export const ENVIRONMENT_ID = loadEnvironmentId(DATA_DIR);

export const sessions = new SessionRegistry({
  file: join(DATA_DIR, "sessions.json"),
  emailScopesSnapshot: () => {
    const membership = signInAllowList();
    return (email) => allowedScopes(email, membership);
  },
  portalMembership: hostedWorkspaceConfiguration()?.portalMembership === true, recheckMs: 1_000,
});

export const deviceLinks = new DeviceLinks();

export const sharedComputers = new SharedComputers(id => sessions.isLive(id), new LentComputers(join(DATA_DIR, "lent-computers.json")), deviceLinks, lentCopies);

export const hostedModels = hostedModelPolicy(DATA_DIR);

export const providerConfigs = () => hostedModels ? hostedModels.configs() : instanceConfigs(cfg);

export const firstEngineRead = holdUntilFirstEngineRead();

export const computerSelectionTurns = new Map<string, {
  generation: string;
  botId: string;
  source: Message;
  text: string;
  dataContext?: DataContext;
  mounted?: Surface;
  selected?: Surface;
  previousSurface?: Surface;
}>();

export class ComputerWaitParked extends Error {
  readonly resource: string;
  readonly generation: string;
  constructor(message: string, resource: string, generation: string) {
    super(message);
    this.resource = resource;
    this.generation = generation;
  }
}

export const computerParks = new Map<string, string>();

export const COMPUTER_FREE_NOTE = "MengBot computer update: the computer this conversation waited for is free again. Continue the task that parked waiting for it.";

export const directTurnBots = new Map<string, BotRecord>();

export const turnResources = new TurnResources();

export const sharedComputerControl = new SharedComputerControl(turnResources, (owner) => store.botByThread(owner.threadId)?.name);

export const turnComputerResources = new Map<string, { owner: TurnOwner; resource: string }>();

export const teamComputerTurns = new Map<string, { owner: TurnOwner; computerId: string; botId: string }>();

export function releaseTurnComputer(owner: TurnOwner): void {
  turnResources.release(owner);
  if (turnComputerResources.get(owner.threadId)?.owner.generation === owner.generation) turnComputerResources.delete(owner.threadId);
  if (teamComputerTurns.get(owner.threadId)?.owner.generation === owner.generation) teamComputerTurns.delete(owner.threadId);
}

export function botForThread(botId: string, threadId: string): BotRecord | null {
  return directTurnBots.get(threadId) ?? store.projectBotForTask(botId, threadId) ?? store.bot(botId);
}

export const computerControlRevision = new Map<string, number>();

export function engineSwitchNeedsAsk(mode: ApprovalMode, from: ModelSelection, to: ModelSelection): boolean {
  return modelSwitchNeedsAsk(mode, registry.cliTarget(from.instanceId)?.driverKind, registry.cliTarget(to.instanceId)?.driverKind);
}

export function threadEngine(instanceId: string): ThreadEngine | undefined {
  const live = registry.get(instanceId);
  if (!live) return undefined;
  return {
    instanceId, driverKind: live.driverKind, enabled: live.enabled, models: live.models,
    capabilities: { modelVariants: live.adapter.capabilities.modelVariants === true },
    snapshot: registry.lastSnapshot(instanceId) ?? { state: "available" },
    access: providerConfigs()[instanceId]?.access ?? registry.access(instanceId),
  };
}

export const teamComputers = new TeamComputers(join(DATA_DIR, "team-computers.json"), ENVIRONMENT_ID);

export const COMPUTER_WAIT_MAX_MS = Math.max(1_000, Number(process.env.MB_COMPUTER_WAIT_MAX_MS) || 30 * 60_000);

export const COMPUTER_CALL_WAIT_MS = Math.min(CONTROL_WAIT_MS, Math.max(500, Number(process.env.MB_COMPUTER_CALL_WAIT_MS) || CONTROL_WAIT_MS));

export const COMPUTER_CALL_ACT_WITHIN_MS = Math.min(CONTROL_ACT_WITHIN_MS, Math.max(100, Number(process.env.MB_COMPUTER_CALL_ACT_WITHIN_MS) || CONTROL_ACT_WITHIN_MS));

export const COMPUTER_CALL_POLL_MS = 250;

export const boatLifecycleBusyBots = new Set<string>();

export const computerPreviews = createComputerPreviews();

export const computerProviderConfigTransitions = new Set<RemoteComputerProvider>();

export function inheritedTeamComputer(bot: Pick<BotRecord, "section" | "computer" | "cloudBackend">): TeamComputerRecord | undefined {
  return teamComputers.forBot(bot);
}

export function teamComputerPrompt(computer: TeamComputerRecord | undefined): string {
  return computer ? `Your team shares the cloud computer ${JSON.stringify(computer.name)}. Its desktop files and desktop browser logins are shared with other Auto bots in your team; only one turn may drive it at a time. The separate built-in Browser is not this desktop and does not automatically share its logins.` : "";
}

export function botComputerControlKey(bot: BotRecord): string {
  const computer = inheritedTeamComputer(bot);
  return computer ? teamComputerOwner(computer.id) : bot.id;
}

export function cloudEngine(instance: ReturnType<typeof registry.get>, model?: string): CloudEngine & { name: string } {
  return {
    computerMcp: instance?.adapter.capabilities.computerMcp,
    name: model?.trim() || instance?.displayName || instance?.driverKind || "This model",
  };
}

export function computerPreviewBot(botId: string, url: URL): BotRecord | null {
  const threadId = url.searchParams.get("threadId");
  if (!threadId) return store.bot(botId);
  const bot = store.projectBotForTask(botId, threadId);
  if (!bot) throw Object.assign(new Error("no such task"), { status: 404 });
  return directTurnBots.get(threadId) ?? bot;
}

export const runningTurnEngines = new Map<string, NonNullable<ReturnType<typeof registry.get>>>();

export function runningTurnInstance(bot: BotRecord | null | undefined, threadId: string): ReturnType<typeof registry.get> {
  return runningTurnEngines.get(threadId) ?? (bot ? registry.get(bot.modelSelection.instanceId) : null);
}

export function engineSteersImages(instance: ReturnType<typeof registry.get> | undefined): boolean {
  const capabilities = instance?.adapter.capabilities;
  return Boolean(capabilities?.queueing && capabilities.steerImages && capabilities.nativeImageInput && instance?.adapter.steer);
}

export function claimBotComputerLifecycle(botId: string, allowPreview = false): () => void {
  if (boatLifecycleBusyBots.has(botId)) {
    throw Object.assign(new Error("this bot's cloud computer is being changed — wait for it to finish"), { status: 409 });
  }
  if (!allowPreview && computerPreviews.has(botId)) {
    throw Object.assign(new Error("a screen preview is still refreshing — wait before changing this computer"), { status: 409 });
  }
  boatLifecycleBusyBots.add(botId);
  return () => boatLifecycleBusyBots.delete(botId);
}

export const loopingEngine = (threadId: string, bot = store.botByThread(threadId)) => bot ? runningTurnInstance(botForThread(bot.id, threadId), threadId)?.adapter : undefined;

export const SCREEN_POLL_MS = 6000;
