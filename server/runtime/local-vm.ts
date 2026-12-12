// server/runtime/local-vm.ts
// 本地虚拟机（LocalVM）生命周期与空闲判定。
import { store, cfg } from "./context.ts";
import { LocalVmLeasePool, LocalVmLease } from "../local/local-vm-lease.ts";
import { type LocalVmTarget, type ContainerComputerStatus, autoLocalVmAttachable, containerComputerStatus, containerComputerAction } from "../container/container-computer.ts";
import { createLocalVmUpdater } from "../desktop/desktop-updates.ts";
import { state } from "./state.ts";
import { localVmPreservesInstalledApps, localVmIdleTimeoutMinutes } from "../config.ts";
import { keepInstalledAppsBeforeRemove } from "../local/local-vm-profiles.ts";
import { ComputerIdleTimer } from "../computer/computer-idle.ts";
import { recordLocalVmIdleStop } from "../local/local-vm-stop-reason.ts";

export const localVmOwnerBusy = (botId: string) => store.bot(botId)?.busy === true;

export const localVmLeases = new LocalVmLeasePool(30 * 60_000);

export const localVmLifecycleBusy = new Set<string>();

export const localVmActiveThreads = new Map<string, string>();

export const localVmSeen = new Set<string>();

export function noteLocalVmSeen(target: LocalVmTarget, status: ContainerComputerStatus | null | undefined): void {
  if (status && (localVmUpdates.observe(target, status) || autoLocalVmAttachable(status))) localVmSeen.add(target.key);
}

export const localVmUpdates = createLocalVmUpdater({
  status: (target) => containerComputerStatus(undefined, undefined, target),
  act: (action, target) => containerComputerAction(action, undefined, undefined, target),
  imageBusy: { get: () => state.localVmImageBusy, set: (busy) => { state.localVmImageBusy = busy; } },
  provisionBusy: { get: () => state.localVmProvisionBusy, set: (busy) => { state.localVmProvisionBusy = busy; } },
  lifecycleBusy: localVmLifecycleBusy,
  inUse: (target) => state.localVmModeChangeBusy || localVmActiveThreads.has(target.key) || Boolean(localVmLeaseFor(target).current(localVmOwnerBusy)),
  updated: (target, status) => { noteLocalVmSeen(target, status); localVmIdleFor(target).touch(); },
  keepApps: async (target, status, stop) => localVmPreservesInstalledApps(cfg)
    ? keepInstalledAppsBeforeRemove(target, status, stop)
    : "none",
  log: (message) => console.warn(message),
});

export const localVmIdleMs = () => localVmIdleTimeoutMinutes(cfg) * 60_000;

export const localVmIdles = new Map<string, ComputerIdleTimer>();

export function localVmLeaseFor(target: LocalVmTarget): LocalVmLease {
  return localVmLeases.forTarget(target.key);
}

export function localVmIdleFor(target: LocalVmTarget): ComputerIdleTimer {
  let idle = localVmIdles.get(target.key);
  if (idle) return idle;
  idle = new ComputerIdleTimer(
    localVmIdleMs(),
    () => state.localVmImageBusy || localVmLifecycleBusy.has(target.key) || localVmActiveThreads.has(target.key),
    async () => {
      localVmLifecycleBusy.add(target.key);
      try {
        const status = await containerComputerStatus(undefined, undefined, target);
        if (status.container === "running" && status.managed) {
          const stopped = await containerComputerAction("stop", undefined, undefined, target);
          recordLocalVmIdleStop(target.key, stopped.stopped_at);
        }
      } finally {
        localVmLifecycleBusy.delete(target.key);
      }
    },
  );
  localVmIdles.set(target.key, idle);
  return idle;
}
