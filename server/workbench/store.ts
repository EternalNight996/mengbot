// Immutable, reverified local storage for signed workbench releases.
//
// Layout under DATA_DIR/workbenches:
//   blobs/<rawSha256>.json  exact canonical signed bytes, content-addressed and never overwritten
//   state.json              per-workbench installed versions and the active installed version
//
// state.json is written last with an atomic rename. An interrupted write leaves the old state and
// all old blobs untouched; temp files are ignored until a new operation replaces them. Every read
// rehashes and re-verifies the signed bytes, including after a restart and before a rollback.
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";
import { writeFileAtomic } from "../atomic.ts";
import {
  compareSemver,
  parseSemver,
  type WorkbenchHostFacts,
  type WorkbenchPackage,
} from "../../shared/workbench/contract.ts";
import {
  parseTrustedWorkbenchKeys,
  verifyWorkbenchRelease,
  WORKBENCH_KEY_ID_PATTERN,
  WORKBENCH_RELEASE_MAX_BYTES,
  WORKBENCH_SHA256_PATTERN,
  type TrustedWorkbenchKeys,
} from "./release.ts";

export const WORKBENCH_STATE_FORMAT = "mengbot.workbench.state";
export const WORKBENCH_STATE_FORMAT_VERSION = 1;
export const WORKBENCH_STATE_MAX_BYTES = 2 * 1024 * 1024;
const STATE_FILE = "state.json";
const BLOBS_DIR = "blobs";
const WORKBENCH_DIR = "workbenches";
const SLUG = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const BLOB_NAME = /^([0-9a-f]{64})\.json$/;
const BLOB_TMP = /^[0-9a-f]{64}\.json\.\d+\.[0-9a-f-]+\.tmp$/;
const STATE_TMP = /^state\.json\.\d+\.[0-9a-f-]+\.tmp$/;
const PENDING_FORMAT = "mengbot.workbench.pending";
const PENDING_NAME = /^([0-9a-f]{64})\.pending\.json$/;
const PENDING_TMP = /^[0-9a-f]{64}\.pending\.json\.\d+\.[0-9a-f-]+\.tmp$/;
const PENDING_MAX_BYTES = 4096;

export type WorkbenchStoreErrorCode =
  | "store_unavailable"
  | "store_invalid"
  | "release_invalid"
  | "version_conflict"
  | "downgrade_not_allowed"
  | "rollback_not_allowed"
  | "version_not_installed";

const STORE_MESSAGES: Record<WorkbenchStoreErrorCode, string> = {
  store_unavailable: "Workbench installation storage is not available right now.",
  store_invalid: "The installed workbench state failed integrity verification.",
  release_invalid: "The workbench release failed verification.",
  version_conflict: "That workbench version conflicts with an already installed or built-in release.",
  downgrade_not_allowed: "Installing an older workbench version is not allowed. Use rollback instead.",
  rollback_not_allowed: "That workbench version cannot be selected by rollback.",
  version_not_installed: "That workbench version is not installed on this host.",
};

const STORE_STATUS: Record<WorkbenchStoreErrorCode, number> = {
  store_unavailable: 503,
  store_invalid: 503,
  release_invalid: 422,
  version_conflict: 409,
  downgrade_not_allowed: 409,
  rollback_not_allowed: 409,
  version_not_installed: 404,
};

export function workbenchStoreStatus(code: WorkbenchStoreErrorCode): number {
  return STORE_STATUS[code];
}

export function workbenchStoreMessage(code: WorkbenchStoreErrorCode): string {
  return STORE_MESSAGES[code];
}

interface InstalledVersionRecord {
  rawSha256: string;
  sha256: string;
  keyId: string;
  installedAt: number;
}

export interface VerifiedInstalledVersion extends InstalledVersionRecord {
  package: WorkbenchPackage;
}

export interface InstalledWorkbench {
  /** Installed version that is active; null means the bundled built-in baseline is active. */
  active: string | null;
  versions: Map<string, VerifiedInstalledVersion>;
}

export interface WorkbenchStoreSnapshot {
  byId: Map<string, InstalledWorkbench>;
}

export type WorkbenchStoreSnapshotResult =
  | { ok: true; snapshot: WorkbenchStoreSnapshot }
  | { ok: false; code: "store_invalid" | "store_unavailable" };

export type WorkbenchStoreMutationResult =
  | { ok: true; id: string; version: string; idempotent: boolean }
  | { ok: false; code: WorkbenchStoreErrorCode; status: number; error: string };

export interface WorkbenchStore {
  readonly directory: string;
  snapshot(): WorkbenchStoreSnapshotResult;
  /** Verify and persist a signed release, then activate it. Serialized against other mutations. */
  install(raw: Uint8Array, expected: { id: string; version: string }): Promise<WorkbenchStoreMutationResult>;
  /** Switch to a still-verified older installed version, or to the built-in baseline. */
  rollback(id: string, version: string): Promise<WorkbenchStoreMutationResult>;
}

interface StoredState {
  byId: Map<string, { active: string | null; versions: Map<string, InstalledVersionRecord> }>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function onlyKeys(record: Record<string, unknown>, allowed: readonly string[]): boolean {
  const keys = Object.keys(record);
  return keys.length === allowed.length && keys.every((key) => allowed.includes(key));
}

function failure(code: WorkbenchStoreErrorCode): { ok: false; code: WorkbenchStoreErrorCode; status: number; error: string } {
  return { ok: false, code, status: STORE_STATUS[code], error: STORE_MESSAGES[code] };
}

function parseStoredState(raw: Uint8Array, builtins: ReadonlyMap<string, WorkbenchPackage>): StoredState | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
  } catch {
    return undefined;
  }
  if (!isRecord(parsed) || !onlyKeys(parsed, ["format", "formatVersion", "workbenches"])) return undefined;
  if (parsed.format !== WORKBENCH_STATE_FORMAT || parsed.formatVersion !== WORKBENCH_STATE_FORMAT_VERSION) return undefined;
  if (!isRecord(parsed.workbenches)) return undefined;
  const byId = new Map<string, { active: string | null; versions: Map<string, InstalledVersionRecord> }>();
  for (const [id, value] of Object.entries(parsed.workbenches)) {
    if (id.length > 64 || !SLUG.test(id) || !isRecord(value) || !onlyKeys(value, ["active", "versions"])) return undefined;
    if (value.active !== null && (typeof value.active !== "string" || !parseSemver(value.active))) return undefined;
    if (!isRecord(value.versions)) return undefined;
    const versions = new Map<string, InstalledVersionRecord>();
    for (const [version, record] of Object.entries(value.versions)) {
      if (version.length > 32 || !parseSemver(version) || !isRecord(record)
        || !onlyKeys(record, ["rawSha256", "sha256", "keyId", "installedAt"])) return undefined;
      if (typeof record.rawSha256 !== "string" || !WORKBENCH_SHA256_PATTERN.test(record.rawSha256)
        || typeof record.sha256 !== "string" || !WORKBENCH_SHA256_PATTERN.test(record.sha256)
        || typeof record.keyId !== "string" || !WORKBENCH_KEY_ID_PATTERN.test(record.keyId)
        || typeof record.installedAt !== "number" || !Number.isSafeInteger(record.installedAt) || record.installedAt < 0) return undefined;
      versions.set(version, { rawSha256: record.rawSha256, sha256: record.sha256, keyId: record.keyId, installedAt: record.installedAt });
    }
    if (versions.size === 0) return undefined;
    if (value.active !== null && !versions.has(value.active)) return undefined;
    const builtin = builtins.get(id);
    const parsedVersions = [...versions.keys()].map((version) => ({ version, semver: parseSemver(version)! }));
    if (builtin) {
      const base = parseSemver(builtin.version);
      if (!base) return undefined;
      // A market release may update a built-in only with a strictly higher semver. The built-in
      // itself is never stored, so it can never be overwritten by a same-version blob.
      if (!parsedVersions.every(({ semver }) => compareSemver(semver, base) > 0)) return undefined;
      if (value.active === builtin.version) return undefined;
    } else if (value.active === null) {
      // A market-only workbench has no bundled fallback to be active.
      return undefined;
    }
    byId.set(id, { active: value.active, versions });
  }
  return { byId };
}

function serializeState(snapshot: WorkbenchStoreSnapshot): string {
  const workbenches: Record<string, unknown> = Object.create(null);
  for (const id of [...snapshot.byId.keys()].sort()) {
    const record = snapshot.byId.get(id)!;
    const versions: Record<string, unknown> = Object.create(null);
    for (const version of [...record.versions.keys()].sort()) {
      const entry = record.versions.get(version)!;
      versions[version] = {
        rawSha256: entry.rawSha256,
        sha256: entry.sha256,
        keyId: entry.keyId,
        installedAt: entry.installedAt,
      };
    }
    workbenches[id] = { active: record.active, versions };
  }
  return `${JSON.stringify({ format: WORKBENCH_STATE_FORMAT, formatVersion: WORKBENCH_STATE_FORMAT_VERSION, workbenches }, null, 2)}\n`;
}

/**
 * Creates a store rooted at `dataDir/workbenches`. Trust is injected: an empty key map is valid for
 * a fresh store but any installed blob then fails verification (so no bundled/test key is implied).
 */
export function createWorkbenchStore(input: {
  dataDir: string;
  facts: WorkbenchHostFacts;
  builtins: ReadonlyMap<string, WorkbenchPackage>;
  trustedKeys?: unknown;
  now?: () => number;
}): WorkbenchStore {
  const directory = join(input.dataDir, WORKBENCH_DIR);
  const statePath = join(directory, STATE_FILE);
  const blobsDir = join(directory, BLOBS_DIR);
  const now = input.now ?? (() => Date.now());
  const parsedTrust = parseTrustedWorkbenchKeys(input.trustedKeys);
  const keys: TrustedWorkbenchKeys = parsedTrust.ok ? parsedTrust.keys : new Map();
  let tail: Promise<void> = Promise.resolve();

  function exclusive<T>(work: () => Promise<T> | T): Promise<T> {
    const previous = tail;
    let release!: () => void;
    tail = new Promise<void>((resolve) => { release = resolve; });
    return previous.then(work).finally(release);
  }

  function snapshot(): WorkbenchStoreSnapshotResult {
    try {
      if (!existsSync(directory)) return { ok: true, snapshot: { byId: new Map() } };
      const rootStat = lstatSync(directory);
      if (!rootStat.isDirectory()) return { ok: false, code: "store_invalid" };
      let stateRaw: Uint8Array | undefined;
      if (existsSync(statePath)) {
        const stateStat = lstatSync(statePath);
        if (!stateStat.isFile() || stateStat.size <= 0 || stateStat.size > WORKBENCH_STATE_MAX_BYTES) return { ok: false, code: "store_invalid" };
        stateRaw = readFileSync(statePath);
      }
      const state: StoredState = stateRaw === undefined
        ? { byId: new Map() }
        : parseStoredState(stateRaw, input.builtins) ?? (() => { throw new Error("invalid state"); })();
      const referenced = new Set<string>();
      for (const record of state.byId.values()) {
        for (const version of record.versions.values()) referenced.add(version.rawSha256);
      }
      // Inspect every entry of the managed root, including orphans and non-file path swaps.
      const pendingFiles: Array<{ hash: string; path: string }> = [];
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        if (entry.name === BLOBS_DIR || entry.name === STATE_FILE) {
          if (!entry.isDirectory() && entry.name === BLOBS_DIR) return { ok: false, code: "store_invalid" };
          if (!entry.isFile() && entry.name === STATE_FILE) return { ok: false, code: "store_invalid" };
          continue;
        }
        if ((STATE_TMP.test(entry.name) || PENDING_TMP.test(entry.name)) && entry.isFile()) continue;
        const pendingMatch = PENDING_NAME.exec(entry.name);
        if (pendingMatch && entry.isFile()) {
          pendingFiles.push({ hash: pendingMatch[1]!, path: join(directory, entry.name) });
          continue;
        }
        return { ok: false, code: "store_invalid" };
      }
      // An unreferenced final blob is normally abnormal. The one exception is a crash between the
      // blob rename and the atomic state rename: an explicit pending intent for that exact hash
      // explains it. Such bytes are never adopted or activated; the previous state keeps working.
      const uncommitted = new Set<string>();
      for (const pending of pendingFiles) {
        const stat = lstatSync(pending.path);
        if (!stat.isFile() || stat.size <= 0 || stat.size > PENDING_MAX_BYTES) return { ok: false, code: "store_invalid" };
        let parsed: unknown;
        try {
          parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(pending.path)));
        } catch {
          return { ok: false, code: "store_invalid" };
        }
        if (!isRecord(parsed) || !onlyKeys(parsed, ["format", "formatVersion", "id", "version", "rawSha256"])
          || parsed.format !== PENDING_FORMAT || parsed.formatVersion !== 1
          || typeof parsed.id !== "string" || parsed.id.length > 64 || !SLUG.test(parsed.id)
          || typeof parsed.version !== "string" || parsed.version.length > 32 || !parseSemver(parsed.version)
          || parsed.rawSha256 !== pending.hash) return { ok: false, code: "store_invalid" };
        const committed = state.byId.get(parsed.id)?.versions.get(parsed.version);
        if (committed) {
          if (committed.rawSha256 !== pending.hash) return { ok: false, code: "store_invalid" };
          continue;
        }
        if (referenced.has(pending.hash)) return { ok: false, code: "store_invalid" };
        uncommitted.add(pending.hash);
      }
      const diskBlobs = new Set<string>();
      if (existsSync(blobsDir)) {
        const blobsStat = lstatSync(blobsDir);
        if (!blobsStat.isDirectory()) return { ok: false, code: "store_invalid" };
        for (const entry of readdirSync(blobsDir, { withFileTypes: true })) {
          if (BLOB_TMP.test(entry.name) && entry.isFile()) continue;
          const match = BLOB_NAME.exec(entry.name);
          if (!match || !entry.isFile()) return { ok: false, code: "store_invalid" };
          diskBlobs.add(match[1]!);
        }
      }
      for (const hash of referenced) {
        if (!diskBlobs.has(hash)) return { ok: false, code: "store_invalid" };
      }
      // An unreferenced final blob without an interrupted-write intent is an abnormal store.
      for (const hash of diskBlobs) {
        if (!referenced.has(hash) && !uncommitted.has(hash)) return { ok: false, code: "store_invalid" };
      }
      if (!parsedTrust.ok) {
        return referenced.size > 0 ? { ok: false, code: "store_invalid" } : { ok: true, snapshot: { byId: new Map() } };
      }

      const verified: WorkbenchStoreSnapshot = { byId: new Map() };
      for (const [id, record] of state.byId) {
        const versions = new Map<string, VerifiedInstalledVersion>();
        for (const [version, stored] of record.versions) {
          const path = join(blobsDir, `${stored.rawSha256}.json`);
          const stat = lstatSync(path);
          if (!stat.isFile() || stat.size <= 0 || stat.size > WORKBENCH_RELEASE_MAX_BYTES) return { ok: false, code: "store_invalid" };
          const raw = readFileSync(path);
          const checked = verifyWorkbenchRelease(raw, {
            keys,
            facts: input.facts,
            expectedRawSha256: stored.rawSha256,
          });
          if (!checked.ok) return { ok: false, code: "store_invalid" };
          const release = checked.release;
          if (release.manifest.id !== id || release.manifest.version !== version
            || release.digest !== stored.sha256 || release.keyId !== stored.keyId) return { ok: false, code: "store_invalid" };
          versions.set(version, { ...stored, package: release.manifest });
        }
        verified.byId.set(id, { active: record.active, versions });
      }
      return { ok: true, snapshot: verified };
    } catch {
      return { ok: false, code: "store_invalid" };
    }
  }

  function writeState(snapshotValue: WorkbenchStoreSnapshot): void {
    mkdirSync(directory, { recursive: true });
    writeFileAtomic(statePath, serializeState(snapshotValue));
  }

  function install(raw: Uint8Array, expected: { id: string; version: string }): Promise<WorkbenchStoreMutationResult> {
    return exclusive(() => {
      if (!SLUG.test(expected.id) || expected.id.length > 64 || expected.version.length > 32 || !parseSemver(expected.version)) {
        return failure("release_invalid");
      }
      if (raw.byteLength === 0 || raw.byteLength > WORKBENCH_RELEASE_MAX_BYTES) return failure("release_invalid");
      const current = snapshot();
      if (!current.ok) return failure(current.code);
      const checked = verifyWorkbenchRelease(raw, { keys, facts: input.facts });
      if (!checked.ok) return failure("release_invalid");
      const release = checked.release;
      if (release.manifest.id !== expected.id || release.manifest.version !== expected.version) return failure("release_invalid");

      const builtin = input.builtins.get(expected.id);
      if (builtin) {
        const base = parseSemver(builtin.version);
        const candidate = parseSemver(expected.version);
        if (!base || !candidate || compareSemver(candidate, base) <= 0) return failure("version_conflict");
      }
      const installed = current.snapshot.byId.get(expected.id);
      const active = installed?.active ?? null;
      const existing = installed?.versions.get(expected.version);
      const candidateSemver = parseSemver(expected.version)!;
      if (active !== null) {
        const activeSemver = parseSemver(active)!;
        const order = compareSemver(candidateSemver, activeSemver);
        if (order < 0) return failure("downgrade_not_allowed");
        if (order === 0) {
          if (!existing) return failure("version_conflict");
          if (existing.sha256 !== release.digest) return failure("version_conflict");
          return { ok: true, id: expected.id, version: expected.version, idempotent: true };
        }
      }
      if (existing && existing.sha256 !== release.digest) return failure("version_conflict");

      // An already-installed version is reactivated only after snapshot() reverified its blob.
      if (!existing) {
        const blobPath = join(blobsDir, `${release.rawSha256}.json`);
        const pendingPath = join(directory, `${release.rawSha256}.pending.json`);
        // A prior crash may have left this exact blob explained by its pending intent. It was
        // never activated; remove the remnants before starting a clean transaction for it.
        if (existsSync(blobPath)) {
          if (!existsSync(pendingPath)) return failure("store_invalid");
          try {
            if (!lstatSync(blobPath).isFile() || !lstatSync(pendingPath).isFile()) return failure("store_invalid");
            unlinkSync(blobPath);
            unlinkSync(pendingPath);
          } catch {
            return failure("store_unavailable");
          }
        }
        const next: WorkbenchStoreSnapshot = { byId: new Map() };
        for (const [id, record] of current.snapshot.byId) {
          next.byId.set(id, { active: record.active, versions: new Map(record.versions) });
        }
        const target = next.byId.get(expected.id) ?? { active: null, versions: new Map() };
        target.active = expected.version;
        target.versions.set(expected.version, {
          rawSha256: release.rawSha256,
          sha256: release.digest,
          keyId: release.keyId,
          installedAt: now(),
          package: release.manifest,
        });
        next.byId.set(expected.id, target);
        // Record the intent before the blob becomes a final directory entry. If the process dies
        // before state.json is atomically replaced, the next snapshot sees an uncommitted pending
        // transaction and keeps the previous active pointer untouched instead of treating the
        // half-finished blob as corruption or adopting it.
        try {
          mkdirSync(directory, { recursive: true });
          writeFileAtomic(pendingPath, `${JSON.stringify({
            format: PENDING_FORMAT,
            formatVersion: 1,
            id: expected.id,
            version: expected.version,
            rawSha256: release.rawSha256,
          }, null, 2)}\n`);
          mkdirSync(blobsDir, { recursive: true });
          writeFileAtomic(blobPath, raw);
        } catch {
          try { unlinkSync(pendingPath); } catch { /* Harmless intent without a final blob. */ }
          return failure("store_unavailable");
        }
        try {
          writeState(next);
        } catch {
          // The old state was never replaced. Best-effort cleanup removes both transaction files;
          // if removal fails, the pending intent still explains the blob and old active keeps working.
          try {
            if (lstatSync(blobPath).isFile()) unlinkSync(blobPath);
          } catch {
            // The pending file below keeps the store recoverable and the blob non-active.
          }
          try { unlinkSync(pendingPath); } catch { /* Stale pending intent is harmless. */ }
          return failure("store_unavailable");
        }
        try { unlinkSync(pendingPath); } catch { /* A committed stale intent is validated and ignored. */ }
        return { ok: true, id: expected.id, version: expected.version, idempotent: false };
      }

      // Same digest at a higher version that is already installed: only the active pointer changes.
      const next: WorkbenchStoreSnapshot = { byId: new Map() };
      for (const [id, record] of current.snapshot.byId) {
        next.byId.set(id, { active: record.active, versions: new Map(record.versions) });
      }
      next.byId.get(expected.id)!.active = expected.version;
      try {
        writeState(next);
      } catch {
        return failure("store_unavailable");
      }
      return { ok: true, id: expected.id, version: expected.version, idempotent: false };
    });
  }

  function rollback(id: string, version: string): Promise<WorkbenchStoreMutationResult> {
    return exclusive(() => {
      if (id.length > 64 || !SLUG.test(id) || version.length > 32 || !parseSemver(version)) return failure("version_not_installed");
      const current = snapshot();
      if (!current.ok) return failure(current.code);
      const installed = current.snapshot.byId.get(id);
      const builtin = input.builtins.get(id);
      const baseline = builtin?.version === version;
      const target = installed?.versions.get(version);
      if (!baseline && !target) return failure("version_not_installed");
      const active = installed?.active ?? null;
      if (active === null) {
        return baseline ? { ok: true, id, version, idempotent: true } : failure("rollback_not_allowed");
      }
      if (active === version) return { ok: true, id, version, idempotent: true };
      if (compareSemver(parseSemver(version)!, parseSemver(active)!) >= 0) return failure("rollback_not_allowed");
      if (!baseline && !target) return failure("version_not_installed");

      const next: WorkbenchStoreSnapshot = { byId: new Map() };
      for (const [workbenchId, record] of current.snapshot.byId) {
        next.byId.set(workbenchId, { active: record.active, versions: new Map(record.versions) });
      }
      next.byId.get(id)!.active = baseline ? null : version;
      try {
        writeState(next);
      } catch {
        return failure("store_unavailable");
      }
      return { ok: true, id, version, idempotent: false };
    });
  }

  return { directory, snapshot, install, rollback };
}

/** Exposed only so tests can independently compute the raw content address. */
export function workbenchBytesSha256(raw: Uint8Array): string {
  return createHash("sha256").update(raw).digest("hex");
}
