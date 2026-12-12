// server/runtime/state.ts
// 从 server/index.ts 抽出的模块级可变状态（第一批）。约定：只通过 state.<name> 读写。

import { type WorkspaceRestoreResult } from "../workspace/workspace-backup.ts";
import { type CloudOwnership } from "../cloud/cloud-owner.ts";

import { type WorkspaceAccess } from ".././enterprise.ts";
import { OrgLibrary } from "../org/org-library.ts";
import { type CloudPower } from "../cloud/cloud-power.ts";
import { RoutineManager } from ".././routines.ts";
import { CalendarCallManager } from ".././calendar-calls.ts";
import { type WebhookIngress } from "../webhook/webhook-ingress.ts";
import { createServer } from "node:http";

import { type KeepWarmStatus } from ".././cache-keepwarm.ts";
import { type ModelPricing } from "../model-catalog-view.ts";

import { DESKTOP_MANAGED } from "./env.ts";

import { settleCloudHome } from "../cloud/cloud-home-settle.ts";

export const state = {
  dataDirLeaseReleaseAttempted: false,
  customDomainRevision: 0,
  openCodeOrganisationManaged: (): boolean => false,
  providerFleetReloading: false,
  dataUnavailableLogged: false,
  bootSelection: { instanceId: "", model: "" },
  followupsReady: false,
  browserCleanupReferencesReconciled: true,
  threadsAwaitingTeammates: (): ReadonlySet<string> => new Set<string>(),
  audienceChangedAt: 0,
  lastSeq: 0,
  localVmImageBusy: false,
  localVmProvisionBusy: false,
  localVmModeChangeBusy: false,
  drainingQueuedSends: false,
  queuedSendsDrainOwed: false,
  runtimePrunedAt: 0,
  drainingQueuedChannelSends: false,
  queuedChannelSendsDrainOwed: false,
  companyShutdown: false,
  providerConfigBusy: false,
  mcpConfigBusy: false,
  restartRequested: false,
  workspaceRestore: { restored: false } as WorkspaceRestoreResult,
  restoredAtStart: undefined as unknown as string | undefined,
  cliOwnerToken: undefined as unknown as string | undefined,
  cloudEarlierOwners: { adopted: new Set(), proven: new Set() } as Pick<CloudOwnership, "adopted" | "proven">,
  routineWriterInFlight: undefined as unknown as string | undefined,
  companyRuntimeReady: undefined as unknown as () => void,
  pendingOrgLibraryRelay: null as { library: unknown } | null,
  browserEngineInstall: null as Promise<void> | null,
  browserEngineInstallError: null as string | null,
  computerEngineMoveRunning: null as Promise<void> | null,
  enginesRead: null as Promise<void> | null,
  webhookIngressError: null as string | null,
  workspaceAccess: null as WorkspaceAccess | null,
  orgLibrary: null as OrgLibrary | null,
  cloudPower: null as CloudPower | null,
  bootFollowups: undefined as unknown as Map<string, "dispatched" | "pending"> | undefined,
  routines: null as RoutineManager | null,
  calendarCalls: null as CalendarCallManager | null,
  webhookIngress: null as WebhookIngress | null,
  tunnelListener: null as ReturnType<typeof createServer> | null,
  cacheKeepWarmStatus: (_threadId: string): KeepWarmStatus | undefined => undefined,
  desktopMutationToken: (DESKTOP_MANAGED ? "" : undefined) as string | undefined,
  companionMutationToken: (DESKTOP_MANAGED ? "" : undefined) as string | undefined,
  // 模型价格视图：按 models.dev 目录版本缓存，目录刷新后重建（index.ts 的 modelPricing()）
  modelPricingMemo: null as { key: string; pricing: ModelPricing } | null,
  // 云归属快照：由 chat-cloud.ts 的 setCloudHome() 写入
  cloudHome: null as ReturnType<typeof settleCloudHome> | null,
  // OpenCode 最近一次"是否允许读 provider key"的判定结果
  openCodeKeysLastAllowed: false,
};
