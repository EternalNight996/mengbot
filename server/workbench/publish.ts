// Offline publisher for signed, declarative workbench releases and the static market channel.
// The private key is supplied by the caller (CLI: environment or an external file); there is no
// bundled signing key, no network access and no executable/archive content in a release.
import { createPrivateKey, sign, type KeyObject } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { writeFileAtomic } from "../atomic.ts";
import { canonicalJson } from "../../shared/package-format.ts";
import {
  compareSemver,
  parseSemver,
  validateWorkbenchPackage,
  type WorkbenchHostFacts,
  type WorkbenchPackage,
} from "../../shared/workbench/contract.ts";
import {
  createWorkbenchReleasePayload,
  releaseSigningBytes,
  sha256Hex,
  WORKBENCH_KEY_ID_PATTERN,
  WORKBENCH_RELEASE_MAX_BYTES,
  type WorkbenchReleaseEnvelope,
  type WorkbenchReleasePayload,
} from "./release.ts";
import {
  WORKBENCH_MARKET_FORMAT,
  WORKBENCH_MARKET_FORMAT_VERSION,
  WORKBENCH_MARKET_INDEX_PATH,
  workbenchReleasePath,
  type WorkbenchMarketIndex,
} from "./market.ts";

export interface SignedWorkbenchRelease {
  manifest: WorkbenchPackage;
  payload: WorkbenchReleasePayload;
  envelope: WorkbenchReleaseEnvelope;
  /** Exact canonical UTF-8 bytes to host at the release's immutable path. */
  bytes: Uint8Array;
  digest: string;
  rawSha256: string;
  keyId: string;
}

/** Validates a manifest and signs its canonical release payload with an Ed25519 private key. */
export function signWorkbenchRelease(input: {
  manifest: unknown;
  facts: WorkbenchHostFacts;
  privateKey: string | KeyObject;
  keyId: string;
}): SignedWorkbenchRelease {
  if (!WORKBENCH_KEY_ID_PATTERN.test(input.keyId)) throw new Error("keyId must be lower-case letters, digits, dots, underscores or hyphens.");
  const validated = validateWorkbenchPackage(input.manifest, input.facts);
  if (!validated.ok) throw new Error("The manifest is not valid for this host.");
  const manifest = validated.value;
  let key: KeyObject;
  try {
    key = typeof input.privateKey === "string" ? createPrivateKey(input.privateKey) : input.privateKey;
  } catch {
    throw new Error("The signing key could not be read as an Ed25519 private key.");
  }
  if (key.type !== "private" || key.asymmetricKeyType !== "ed25519") {
    throw new Error("The signing key must be an Ed25519 private key.");
  }
  const payload = createWorkbenchReleasePayload(manifest);
  const canonicalPayload = Buffer.from(canonicalJson(payload), "utf8");
  if (canonicalPayload.byteLength > WORKBENCH_RELEASE_MAX_BYTES) throw new Error("The signed payload exceeds the workbench release size limit.");
  const digest = sha256Hex(canonicalPayload);
  const signature = sign(null, releaseSigningBytes(digest), key);
  if (signature.byteLength !== 64) throw new Error("The signing key did not produce an Ed25519 signature.");
  const envelope: WorkbenchReleaseEnvelope = {
    payload,
    sha256: digest,
    signature: { alg: "ed25519", keyId: input.keyId, value: signature.toString("base64") },
  };
  const bytes = Buffer.from(canonicalJson(envelope), "utf8");
  if (bytes.byteLength > WORKBENCH_RELEASE_MAX_BYTES) throw new Error("The signed release exceeds the workbench release size limit.");
  return { manifest, payload, envelope, bytes, digest, rawSha256: sha256Hex(bytes), keyId: input.keyId };
}

/**
 * Builds a complete static market channel (release files plus index) under `outDir`.
 * Output is deterministic for the same manifests/key. Existing immutable files are never
 * overwritten with different bytes.
 */
export function buildWorkbenchMarketChannel(input: {
  outDir: string;
  manifests: readonly unknown[];
  facts: WorkbenchHostFacts;
  privateKey: string | KeyObject;
  keyId: string;
}): { index: WorkbenchMarketIndex; indexBytes: Uint8Array; releases: SignedWorkbenchRelease[] } {
  const releases = input.manifests.map((manifest) => signWorkbenchRelease({
    manifest,
    facts: input.facts,
    privateKey: input.privateKey,
    keyId: input.keyId,
  }));
  const byId = new Map<string, SignedWorkbenchRelease[]>();
  for (const release of releases) {
    const list = byId.get(release.manifest.id) ?? [];
    if (list.some((candidate) => candidate.manifest.version === release.manifest.version)) {
      throw new Error(`Duplicate workbench release ${release.manifest.id}@${release.manifest.version}.`);
    }
    list.push(release);
    byId.set(release.manifest.id, list);
  }
  const items = [...byId.keys()].sort().map((id) => {
    const list = byId.get(id)!;
    list.sort((left, right) => compareSemver(parseSemver(left.manifest.version)!, parseSemver(right.manifest.version)!));
    const latest = list[list.length - 1]!;
    return {
      id,
      // Channel metadata follows the newest release; older versions remain individually signed.
      title: latest.manifest.name,
      summary: latest.manifest.tagline,
      versions: list.map((release) => ({
        version: release.manifest.version,
        rawSha256: release.rawSha256,
        bytes: release.bytes.byteLength,
        path: workbenchReleasePath(release.manifest.id, release.manifest.version, release.rawSha256),
      })),
    };
  });
  const index: WorkbenchMarketIndex = { format: WORKBENCH_MARKET_FORMAT, formatVersion: WORKBENCH_MARKET_FORMAT_VERSION, items };
  const indexBytes = Buffer.from(canonicalJson(index), "utf8");
  for (const release of releases) {
    const file = join(input.outDir, ...workbenchReleasePath(release.manifest.id, release.manifest.version, release.rawSha256).slice(1).split("/"));
    mkdirSync(dirname(file), { recursive: true });
    if (existsSync(file) && !readFileSync(file).equals(Buffer.from(release.bytes))) {
      throw new Error("Refusing to overwrite an immutable release file with different bytes.");
    }
    if (!existsSync(file)) writeFileAtomic(file, release.bytes);
  }
  const indexPath = join(input.outDir, ...WORKBENCH_MARKET_INDEX_PATH.split("/"));
  mkdirSync(dirname(indexPath), { recursive: true });
  writeFileAtomic(indexPath, indexBytes);
  return { index, indexBytes, releases };
}
