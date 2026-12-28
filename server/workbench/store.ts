// Immutable, reverified local storage for signed workbench releases.
//
// Layout under DATA_DIR/workbenches:
//   blobs/<rawSha256>.json  exact canonical signed bytes, content-addressed and never overwritten
//   state.json              per-workbench installed versions and the last chosen installed version
//
// Structural state corruption fails the installed store closed, but never disables the separate
// built-in catalog. Each installed record is verified independently: a missing/corrupt blob, an
// untrusted/rotated-away key, or a release incompatible with current host facts invalidates only
// that version. Other verified versions remain usable and old records are preserved byte-for-byte.
import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";
import { renameWithRetry, writeFileAtomic } from "../atomic.ts";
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
  | "installed_version_invalid"
  | "version_conflict"
  | "downgrade_not_allowed"
  | "rollback_not_allowed"
  | "version_not_installed";

const STORE_MESSAGES: Record<WorkbenchStoreErrorCode, string> = {
  store_unavailable: "Workbench installation storage is not available right now.",
  store_invalid: "The installed workbench state failed structural integrity verification.",
  release_invalid: "The workbench release failed verification.",
  installed_version_invalid: "That installed workbench version failed integrity or host-compatibility verification.",
  version_conflict: "That workbench version conflicts with an already installed or built-in release.",
  downgrade_not_allowed: "Installing an older workbench version is not allowed. Use rollback instead.",
  rollback_not_allowed: "That workbench version cannot be selected by rollback.",
  version_not_installed: "That workbench version is not installed on this host.",
};

const STORE_STATUS: Record<WorkbenchStoreErrorCode, number> = {
  store_unavailable: 503,
  store_invalid: 503,
  release_invalid: 422,
  installed_version_invalid: 422,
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

export type InstalledVersionIssue =
  | "blob_missing"
  | "blob_invalid"
  | "key_untrusted"
  | "signature_invalid"
  | "manifest_invalid"
  | "state_mismatch";

export interface VerifiedInstalledVersion extends InstalledVersionRecord {
  status: "valid";
  package: WorkbenchPackage;
}

export interface InvalidInstalledVersion extends InstalledVersionRecord {
  status: "invalid";
  reason: InstalledVersionIssue;
}

export type InstalledVersion = VerifiedInstalledVersion | InvalidInstalledVersion;

export interface InstalledWorkbench {
  /** Last chosen installed version; null means no installed choice. Evaluated against current built-ins separately. */
  active: string | null;
  /** Every structurally valid state record, including records currently isolated as invalid. */
  versions: Map<string, InstalledVersion>;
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

export type WorkbenchStoreResetResult =
  | { ok: true; reset: boolean; backupCreated: boolean }
  | { ok: false; code: "store_unavailable"; status: number; error: string };

/** Test-only fault injection for the storage transaction boundary. Production callers omit it. */
export interface WorkbenchStoreFaults {
  /** Called immediately before the atomic state rename; throwing simulates a failed write. */
  beforeStateWrite?: () => void;
  /** Replacement for unlink used by transaction cleanup; throwing simulates a failed removal. */
  unlink?: (path: string) => void;
}

export interface WorkbenchStore {
  readonly directory: string;
  snapshot(): WorkbenchStoreSnapshotResult;
  /** Verify one market release in memory with the host's trusted keys/facts; never installs or writes. */
  verifyRelease(raw: Uint8Array, expected: { id: string; version: string; rawSha256: string; bytes?: number }): { ok: true; manifest: WorkbenchPackage } | { ok: false; reason: string };
  /** Verify and persist a signed release, then activate it. Serialized against other mutations. */
  install(raw: Uint8Array, expected: { id: string; version: string }): Promise<WorkbenchStoreMutationResult>;
  /** Switch to a still-verified older installed version, or to the built-in baseline. */
  rollback(id: string, version: string): Promise<WorkbenchStoreMutationResult>;
  /** Offline activation of an already verified installed version higher than the effective active. */
  activate(id: string, version: string): Promise<WorkbenchStoreMutationResult>;
  /**
   * Administrator recovery for a structurally invalid installed store. Atomically renames only
   * DATA_DIR/workbenches to a same-parent quarantine backup; never deletes data or touches bots,
   * messages, projects, preferences or attachments. The current runtime sees an empty store at once.
   */
  resetInstalled(): Promise<WorkbenchStoreResetResult>;
}

interface StoredState {
  byId: Map<string, { active: string | null; versions: Map<string, InstalledVersionRecord> }>;
}

export function isVerifiedInstalledVersion(version: InstalledVersion | undefined): version is VerifiedInstalledVersion {
  return version?.status === "valid";
}

/**
 * Effective active installed version for new tasks and gallery snapshots. Invalid, missing or
 * key-untrusted records never activate. A built-in id also ignores any installed record whose
 * version is lower than or equal to the current built-in baseline (the bundled version wins).
 * An installed old version below the baseline can still serve its frozen bound conversations.
 */
export function effectiveInstalledActive(
  installed: Pick<InstalledWorkbench, "active" | "versions"> | undefined,
  builtin: WorkbenchPackage | undefined,
): { version: string; installed: VerifiedInstalledVersion } | undefined {
  const active = installed?.active;
  if (!active) return undefined;
  const candidate = installed?.versions.get(active);
  if (!isVerifiedInstalledVersion(candidate)) return undefined;
  const semver = parseSemver(active);
  if (!semver) return undefined;
  if (builtin) {
    const base = parseSemver(builtin.version);
    if (!base || compareSemver(semver, base) <= 0) return undefined;
  }
  return { version: active, installed: candidate };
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

/**
 * Structural state parsing is independent of the current built-in baseline. Baseline upgrades can
 * leave old installed versions lower than/equal to the new bundled version without corrupting the
 * rest of the state; effective-active selection handles those records instead.
 */
function parseStoredState(raw: Uint8Array): StoredState | undefined {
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
    if (value.active !== null && (typeof value.active !== "string" || value.active.length > 32 || !parseSemver(value.active))) return undefined;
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
    // A dangling active pointer is a per-workbench active failure (fall back to built-in), not a
    // structural corruption of every other record.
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

function cloneSnapshot(snapshot: WorkbenchStoreSnapshot): WorkbenchStoreSnapshot {
  const next: WorkbenchStoreSnapshot = { byId: new Map() };
  for (const [id, record] of snapshot.byId) {
    next.byId.set(id, { active: record.active, versions: new Map(record.versions) });
  }
  return next;
}

function referencedHashes(snapshot: WorkbenchStoreSnapshot): Set<string> {
  const hashes = new Set<string>();
  for (const record of snapshot.byId.values()) {
    for (const version of record.versions.values()) hashes.add(version.rawSha256);
  }
  return hashes;
}

function parsePending(raw: Uint8Array, hash: string): { id: string; version: string; rawSha256: string } | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
  } catch {
    return undefined;
  }
  if (!isRecord(parsed) || !onlyKeys(parsed, ["format", "formatVersion", "id", "version", "rawSha256"])
    || parsed.format !== PENDING_FORMAT || parsed.formatVersion !== 1
    || typeof parsed.id !== "string" || parsed.id.length > 64 || !SLUG.test(parsed.id)
    || typeof parsed.version !== "string" || parsed.version.length > 32 || !parseSemver(parsed.version)
    || parsed.rawSha256 !== hash) return undefined;
  return { id: parsed.id, version: parsed.version, rawSha256: parsed.rawSha256 };
}

function issueForVerification(reason: string): InstalledVersionIssue {
  if (reason === "release_key_untrusted") return "key_untrusted";
  if (reason === "release_signature_invalid") return "signature_invalid";
  if (reason === "release_manifest_invalid") return "manifest_invalid";
  return "blob_invalid";
}

function isMissing(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === "ENOENT";
}

/**
 * Creates a store rooted at `dataDir/workbenches`. Trust is injected: an empty key map is valid for
 * a fresh store; installed blobs then cannot be verified and are individually isolated, but the
 * bytes stay on disk so restoring the trusted key makes them usable again.
 */
export function createWorkbenchStore(input: {
  dataDir: string;
  facts: WorkbenchHostFacts;
  builtins: ReadonlyMap<string, WorkbenchPackage>;
  trustedKeys?: unknown;
  now?: () => number;
  faults?: WorkbenchStoreFaults;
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

  function removeFile(path: string): void {
    if (input.faults?.unlink) input.faults.unlink(path);
    else unlinkSync(path);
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
        : parseStoredState(stateRaw) ?? (() => { throw new Error("invalid state"); })();
      const referenced = new Set<string>();
      for (const record of state.byId.values()) {
        for (const version of record.versions.values()) referenced.add(version.rawSha256);
      }
      // Inspect every entry of the managed root, including non-file path swaps.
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
      // Pending intents explain bytes from an interrupted install. A committed current intent is
      // harmless. An intent for the same (id,version) whose record was later committed from a
      // different signature is stale/superseded: ignore it (never adopt it) so old residue cannot
      // poison the whole store. A pending intent with no matching record remains uncommitted and
      // also explains its final blob without making it usable.
      const uncommitted = new Set<string>();
      const stale = new Set<string>();
      for (const pending of pendingFiles) {
        const stat = lstatSync(pending.path);
        if (!stat.isFile() || stat.size <= 0 || stat.size > PENDING_MAX_BYTES) return { ok: false, code: "store_invalid" };
        let parsed: ReturnType<typeof parsePending>;
        try {
          parsed = parsePending(readFileSync(pending.path), pending.hash);
        } catch {
          return { ok: false, code: "store_invalid" };
        }
        if (!parsed) return { ok: false, code: "store_invalid" };
        const committed = state.byId.get(parsed.id)?.versions.get(parsed.version);
        if (committed) {
          if (committed.rawSha256 !== pending.hash) stale.add(pending.hash);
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
      // A referenced blob may be missing: only that installed version is invalid. An unreferenced
      // final blob is abnormal unless an explicit pending intent explains it.
      for (const hash of diskBlobs) {
        if (!referenced.has(hash) && !uncommitted.has(hash) && !stale.has(hash)) return { ok: false, code: "store_invalid" };
      }

      const verified: WorkbenchStoreSnapshot = { byId: new Map() };
      for (const [id, record] of state.byId) {
        const versions = new Map<string, InstalledVersion>();
        for (const [version, stored] of record.versions) {
          const invalid = (reason: InstalledVersionIssue): InvalidInstalledVersion => ({ ...stored, status: "invalid", reason });
          if (!diskBlobs.has(stored.rawSha256)) {
            versions.set(version, invalid("blob_missing"));
            continue;
          }
          let raw: Uint8Array;
          try {
            const path = join(blobsDir, `${stored.rawSha256}.json`);
            const stat = lstatSync(path);
            if (!stat.isFile() || stat.size <= 0 || stat.size > WORKBENCH_RELEASE_MAX_BYTES) {
              versions.set(version, invalid("blob_invalid"));
              continue;
            }
            raw = readFileSync(path);
          } catch {
            versions.set(version, invalid("blob_invalid"));
            continue;
          }
          const checked = verifyWorkbenchRelease(raw, {
            keys,
            facts: input.facts,
            expectedRawSha256: stored.rawSha256,
          });
          if (!checked.ok) {
            versions.set(version, invalid(issueForVerification(checked.reason)));
            continue;
          }
          const release = checked.release;
          if (release.manifest.id !== id || release.manifest.version !== version
            || release.digest !== stored.sha256 || release.keyId !== stored.keyId) {
            versions.set(version, invalid("state_mismatch"));
            continue;
          }
          versions.set(version, { ...stored, status: "valid", package: release.manifest });
        }
        verified.byId.set(id, { active: record.active, versions });
      }
      return { ok: true, snapshot: verified };
    } catch {
      return { ok: false, code: "store_invalid" };
    }
  }

  function writeState(snapshotValue: WorkbenchStoreSnapshot): void {
    input.faults?.beforeStateWrite?.();
    mkdirSync(directory, { recursive: true });
    writeFileAtomic(statePath, serializeState(snapshotValue));
  }

  /**
   * A failed transaction may leave the pending intent and final blob together (the intent explains
   * the blob) or remove both. It must never remove the pending intent while its final blob remains.
   */
  function cleanupFailedTransaction(blobPath: string, pendingPath: string): void {
    let blobGone = !existsSync(blobPath);
    if (!blobGone) {
      try {
        if (lstatSync(blobPath).isFile()) removeFile(blobPath);
      } catch {
        // Keep the pending intent below when the blob could not be removed.
      }
      blobGone = !existsSync(blobPath);
    }
    if (!blobGone) return;
    try { removeFile(pendingPath); } catch { /* A pending intent without a blob is harmless. */ }
  }

  /**
   * After a committed install, remove stale pending intents for the same (id,version), including
   * an older re-signed attempt. Its unreferenced final blob is removed only when it is not used by
   * the committed state; if removal fails both files stay and snapshot treats the intent as stale.
   */
  function cleanupPendingFor(state: WorkbenchStoreSnapshot, id: string, version: string): void {
    const referenced = referencedHashes(state);
    let entries: string[];
    try {
      entries = readdirSync(directory);
    } catch {
      return;
    }
    for (const name of entries) {
      const match = PENDING_NAME.exec(name);
      if (!match) continue;
      const pendingPath = join(directory, name);
      try {
        const parsed = parsePending(readFileSync(pendingPath), match[1]!);
        if (!parsed || parsed.id !== id || parsed.version !== version) continue;
        const committed = state.byId.get(id)?.versions.get(version);
        if (committed?.rawSha256 === match[1]!) {
          removeFile(pendingPath);
          continue;
        }
        const oldBlob = join(blobsDir, `${match[1]!}.json`);
        if (!referenced.has(match[1]!) && existsSync(oldBlob)) {
          if (!lstatSync(oldBlob).isFile()) continue;
          removeFile(oldBlob);
        }
        if (!existsSync(oldBlob)) removeFile(pendingPath);
      } catch {
        // Cleanup is best effort; a leftover stale intent is ignored by snapshot, never adopted.
      }
    }
  }

  function writePending(pendingPath: string, id: string, version: string, rawSha256: string): void {
    mkdirSync(directory, { recursive: true });
    writeFileAtomic(pendingPath, `${JSON.stringify({
      format: PENDING_FORMAT,
      formatVersion: 1,
      id,
      version,
      rawSha256,
    }, null, 2)}\n`);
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
      const candidateSemver = parseSemver(expected.version)!;
      if (builtin) {
        const base = parseSemver(builtin.version);
        // A built-in baseline always wins its own version or a newer one; never shadow it.
        if (!base || compareSemver(candidateSemver, base) <= 0) return failure("version_conflict");
      }
      const installed = current.snapshot.byId.get(expected.id);
      const existing = installed?.versions.get(expected.version);
      // Same version + different payload digest is always a conflict, including against a damaged
      // old record: a re-signed different release can never silently replace the recorded one.
      if (existing && existing.sha256 !== release.digest) return failure("version_conflict");

      const effective = effectiveInstalledActive(installed, builtin);
      if (effective) {
        const order = compareSemver(candidateSemver, parseSemver(effective.version)!);
        if (order < 0) return failure("downgrade_not_allowed");
        if (order === 0) {
          // Effective active is already a verified record of this exact version+digest.
          if (!existing || existing.status !== "valid" || existing.sha256 !== release.digest) return failure("version_conflict");
          return { ok: true, id: expected.id, version: expected.version, idempotent: true };
        }
      }

      // An already-installed, currently valid release: verify passed in snapshot, only switch active.
      if (existing && existing.status === "valid") {
        const next = cloneSnapshot(current.snapshot);
        next.byId.get(expected.id)!.active = expected.version;
        try {
          writeState(next);
        } catch {
          return failure("store_unavailable");
        }
        cleanupPendingFor(next, expected.id, expected.version);
        return { ok: true, id: expected.id, version: expected.version, idempotent: false };
      }

      const blobPath = join(blobsDir, `${release.rawSha256}.json`);
      const pendingPath = join(directory, `${release.rawSha256}.pending.json`);
      const next = cloneSnapshot(current.snapshot);
      const target = next.byId.get(expected.id) ?? { active: null, versions: new Map() };
      target.active = expected.version;
      target.versions.set(expected.version, {
        rawSha256: release.rawSha256,
        sha256: release.digest,
        keyId: release.keyId,
        installedAt: existing?.installedAt ?? now(),
        status: "valid",
        package: release.manifest,
      });
      next.byId.set(expected.id, target);

      if (existing) {
        // Repair a damaged/missing blob only for the exact raw bytes and digest already recorded.
        // A different canonical envelope (raw hash) for the same digest is not silently swapped.
        if (existing.rawSha256 !== release.rawSha256) return failure("version_conflict");
      } else if (existsSync(blobPath)) {
        // A previous interrupted attempt may have left this exact unreferenced blob, explained by
        // its pending intent. Remove both remnants before a clean commit; the blob was never active.
        if (!existsSync(pendingPath) || referencedHashes(current.snapshot).has(release.rawSha256)) return failure("store_invalid");
        try {
          if (!lstatSync(blobPath).isFile() || !lstatSync(pendingPath).isFile()) return failure("store_invalid");
          removeFile(blobPath);
          removeFile(pendingPath);
        } catch {
          return failure("store_unavailable");
        }
      }

      // Intent first, then the immutable blob, then the atomic state commit.
      try {
        writePending(pendingPath, expected.id, expected.version, release.rawSha256);
        mkdirSync(blobsDir, { recursive: true });
        writeFileAtomic(blobPath, raw);
      } catch {
        cleanupFailedTransaction(blobPath, pendingPath);
        return failure("store_unavailable");
      }
      try {
        writeState(next);
      } catch {
        cleanupFailedTransaction(blobPath, pendingPath);
        return failure("store_unavailable");
      }
      try { removeFile(pendingPath); } catch { /* Committed stale intent is harmless. */ }
      cleanupPendingFor(next, expected.id, expected.version);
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
      const effective = effectiveInstalledActive(installed, builtin);
      const baseline = builtin?.version === version;
      const target = installed?.versions.get(version);
      if (!baseline) {
        if (!target) return failure("version_not_installed");
        if (target.status !== "valid") return failure("installed_version_invalid");
        if (builtin && compareSemver(parseSemver(version)!, parseSemver(builtin.version)!) <= 0) return failure("rollback_not_allowed");
      }
      if (!effective) {
        return baseline ? { ok: true, id, version, idempotent: true } : failure("rollback_not_allowed");
      }
      if (effective.version === version) return { ok: true, id, version, idempotent: true };
      if (!baseline && compareSemver(parseSemver(version)!, parseSemver(effective.version)!) >= 0) return failure("rollback_not_allowed");
      const next = cloneSnapshot(current.snapshot);
      next.byId.get(id)!.active = baseline ? null : version;
      try {
        writeState(next);
      } catch {
        return failure("store_unavailable");
      }
      cleanupPendingFor(next, id, version);
      return { ok: true, id, version, idempotent: false };
    });
  }

  function activate(id: string, version: string): Promise<WorkbenchStoreMutationResult> {
    return exclusive(() => {
      if (id.length > 64 || !SLUG.test(id) || version.length > 32 || !parseSemver(version)) return failure("version_not_installed");
      const current = snapshot();
      if (!current.ok) return failure(current.code);
      const installed = current.snapshot.byId.get(id);
      const builtin = input.builtins.get(id);
      const target = installed?.versions.get(version);
      if (!target) return failure("version_not_installed");
      if (target.status !== "valid") return failure("installed_version_invalid");
      if (builtin && compareSemver(parseSemver(version)!, parseSemver(builtin.version)!) <= 0) return failure("version_conflict");
      const effective = effectiveInstalledActive(installed, builtin);
      if (effective?.version === version) return { ok: true, id, version, idempotent: true };
      if (effective && compareSemver(parseSemver(version)!, parseSemver(effective.version)!) < 0) return failure("rollback_not_allowed");
      const next = cloneSnapshot(current.snapshot);
      // Installed map is present because the verified target came from it.
      next.byId.get(id)!.active = version;
      try {
        writeState(next);
      } catch {
        return failure("store_unavailable");
      }
      cleanupPendingFor(next, id, version);
      return { ok: true, id, version, idempotent: false };
    });
  }

  function resetInstalled(): Promise<WorkbenchStoreResetResult> {
    return exclusive(() => {
      try {
        lstatSync(directory);
      } catch (error) {
        if (isMissing(error)) return { ok: true, reset: false, backupCreated: false };
        return { ok: false, code: "store_unavailable", status: STORE_STATUS.store_unavailable, error: STORE_MESSAGES.store_unavailable };
      }
      const backup = `${directory}.quarantine-${Date.now()}-${randomUUID().slice(0, 8)}`;
      try {
        renameWithRetry(directory, backup);
      } catch {
        // Never fall back to recursive deletion when atomic isolation fails.
        return { ok: false, code: "store_unavailable", status: STORE_STATUS.store_unavailable, error: STORE_MESSAGES.store_unavailable };
      }
      return { ok: true, reset: true, backupCreated: true };
    });
  }

  function verifyRelease(raw: Uint8Array, expected: { id: string; version: string; rawSha256: string; bytes?: number }): { ok: true; manifest: WorkbenchPackage } | { ok: false; reason: string } {
    const checked = verifyWorkbenchRelease(raw, { keys, facts: input.facts, expectedRawSha256: expected.rawSha256, ...(expected.bytes !== undefined ? { expectedBytes: expected.bytes } : {}) });
    if (!checked.ok) return { ok: false, reason: checked.reason };
    if (checked.release.manifest.id !== expected.id || checked.release.manifest.version !== expected.version) return { ok: false, reason: "release_target_mismatch" };
    return { ok: true, manifest: checked.release.manifest };
  }

  return { directory, snapshot, verifyRelease, install, rollback, activate, resetInstalled };
}

/** Exposed only so tests can independently compute the raw content address. */
export function workbenchBytesSha256(raw: Uint8Array): string {
  return createHash("sha256").update(raw).digest("hex");
}
