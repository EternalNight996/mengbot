import type { InstanceInfo } from "@/state/store";
import { CLIENT_INSTALL_PAGE, clientDriverKind, type ClientEmployeeKind } from "../../shared/client-employee";

/** The engine row a client’s employee is bound to: the desktop app’s own record on this computer. */
export function clientInstance(instances: readonly InstanceInfo[], kind: ClientEmployeeKind): InstanceInfo | undefined {
  const driverKind = clientDriverKind(kind);
  return instances.find((instance) => instance.driverKind === driverKind || instance.instanceId === driverKind);
}

export interface ClientInstall {
  instance: InstanceInfo | null;
  /** The app is on this computer. No app, no employee: creation is closed until it is installed. */
  installed: boolean;
  /** The version its own bundle reports, when it reports one. */
  version: string | null;
  /** Where its command-line tool is, when the person or its installer named a path. */
  path: string | null;
  /** The installer page the AI settings already link to, when the engine declares one. */
  downloadUrl: string | null;
}

/** A version out of whatever the app’s own output contains, e.g. `dsh 0.3.0-rc.3`. */
const VERSION = /\d+\.\d+(?:\.\d+)?(?:[-+][\w.-]+)?/;

/**
 * Installed or not, from the engine list the app already read: an available desktop record, a reported version, or a
 * resolvable command-line tool. A record that exists but is unavailable still counts only when it names one of those.
 */
export function clientInstall(instances: readonly InstanceInfo[], kind: ClientEmployeeKind): ClientInstall {
  const instance = clientInstance(instances, kind) ?? null;
  // The installer page is offered even before its row exists: “install it first” needs somewhere to point.
  if (!instance) return { instance: null, installed: false, version: null, path: null, downloadUrl: CLIENT_INSTALL_PAGE[kind] };
  const raw = instance.snapshot.version ?? "";
  const version = raw.match(VERSION)?.[0] ?? null;
  const path = instance.cli?.trim() || null;
  const downloadUrl = instance.install?.docsUrl ?? CLIENT_INSTALL_PAGE[kind];
  const installed = instance.snapshot.state === "available" || Boolean(version) || Boolean(path);
  return { instance, installed, version, path, downloadUrl };
}

/** The probe a new employee’s connection is built on, as the app’s own routes answer it. */
export interface ClientProbeAnswer {
  ok?: boolean;
  code?: "connected" | "notInstalled" | "launchFailed" | "timeout";
  reason?: string;
  sessions?: number;
  lastActiveAt?: number | null;
}

/** Which sentence a failed probe earns; the keys are the ones the engine card already uses. */
export function probeFailureKey(code: string | undefined): "employee.error.notInstalled" | "employee.error.launchFailed" | "employee.error.timeout" {
  return code === "notInstalled" ? "employee.error.notInstalled"
    : code === "timeout" ? "employee.error.timeout"
      : "employee.error.launchFailed";
}
