// Signed, declarative workbench releases. A release is a plain manifest in a canonical JSON envelope:
// no archive, no executable payload and no host-resolved resource. Ed25519 authenticates the exact
// canonical payload; the envelope's raw bytes are separately content-addressed for static hosting.
import { createHash, createPublicKey, timingSafeEqual, verify, type KeyObject } from "node:crypto";
import { canonicalJson } from "../../shared/package-format.ts";
import {
  validateWorkbenchPackage,
  WORKBENCH_FORMAT,
  WORKBENCH_FORMAT_VERSION,
  type WorkbenchHostFacts,
  type WorkbenchPackage,
} from "../../shared/workbench/contract.ts";

export const WORKBENCH_RELEASE_FORMAT = "mengbot.workbench.release";
export const WORKBENCH_RELEASE_FORMAT_VERSION = 1;
export const WORKBENCH_RELEASE_PUBLISHER = "official";
/** Domain separation: signatures made for another protocol can never be replayed as a workbench release. */
export const WORKBENCH_RELEASE_SIGNING_DOMAIN = "mengbot.workbench.release.v1\n";
export const WORKBENCH_RELEASE_MAX_BYTES = 512 * 1024;
export const WORKBENCH_KEY_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/;
export const WORKBENCH_SHA256_PATTERN = /^[0-9a-f]{64}$/;

export interface WorkbenchReleasePayload {
  format: typeof WORKBENCH_RELEASE_FORMAT;
  formatVersion: typeof WORKBENCH_RELEASE_FORMAT_VERSION;
  publisher: typeof WORKBENCH_RELEASE_PUBLISHER;
  manifest: WorkbenchPackage;
}

export interface WorkbenchReleaseSignature {
  alg: "ed25519";
  keyId: string;
  /** Standard padded base64 of the 64-byte Ed25519 signature. */
  value: string;
}

export interface WorkbenchReleaseEnvelope {
  payload: WorkbenchReleasePayload;
  sha256: string;
  signature: WorkbenchReleaseSignature;
}

export interface VerifiedWorkbenchRelease {
  envelope: WorkbenchReleaseEnvelope;
  manifest: WorkbenchPackage;
  /** SHA-256 of canonicalJson(payload), as a lowercase hex string. */
  digest: string;
  /** SHA-256 of the exact canonical envelope bytes. */
  rawSha256: string;
  keyId: string;
}

export type TrustedWorkbenchKeys = ReadonlyMap<string, KeyObject>;

export type TrustedKeysResult =
  | { ok: true; keys: TrustedWorkbenchKeys }
  | { ok: false; error: "trust_config_invalid" };

export function sha256Hex(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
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

/**
 * Parses the host's trusted public keys from an environment-style map. Invalid entries reject the
 * whole trust configuration (fail closed); no key material is ever included in the error.
 */
export function parseTrustedWorkbenchKeys(input: unknown): TrustedKeysResult {
  if (input === undefined || input === null || input === "") return { ok: true, keys: new Map() };
  let candidate = input;
  if (typeof input === "string") {
    try {
      candidate = JSON.parse(input);
    } catch {
      return { ok: false, error: "trust_config_invalid" };
    }
  }
  if (!isRecord(candidate)) return { ok: false, error: "trust_config_invalid" };
  const keys = new Map<string, KeyObject>();
  for (const [keyId, pem] of Object.entries(candidate)) {
    if (!WORKBENCH_KEY_ID_PATTERN.test(keyId) || typeof pem !== "string" || pem.length === 0 || pem.length > 8192) {
      return { ok: false, error: "trust_config_invalid" };
    }
    try {
      const key = createPublicKey(pem);
      if (key.asymmetricKeyType !== "ed25519") return { ok: false, error: "trust_config_invalid" };
      keys.set(keyId, key);
    } catch {
      return { ok: false, error: "trust_config_invalid" };
    }
  }
  return { ok: true, keys };
}

/** Builds the payload that is signed and digested. The manifest must already be validated by the caller. */
export function createWorkbenchReleasePayload(manifest: WorkbenchPackage): WorkbenchReleasePayload {
  return {
    format: WORKBENCH_RELEASE_FORMAT,
    formatVersion: WORKBENCH_RELEASE_FORMAT_VERSION,
    publisher: WORKBENCH_RELEASE_PUBLISHER,
    manifest,
  };
}

/** The exact bytes covered by the Ed25519 signature. */
export function releaseSigningBytes(digest: string): Buffer {
  return Buffer.from(`${WORKBENCH_RELEASE_SIGNING_DOMAIN}${digest}`, "utf8");
}

/**
 * Verifies raw release bytes end to end. The envelope must be canonical JSON (which also rejects
 * duplicate keys, insignificant whitespace and non-canonical encodings), within the hard size cap,
 * carry the domain-separated Ed25519 signature of a configured key, and contain a manifest valid
 * for this host. Any mismatch fails closed with a stable reason.
 */
export function verifyWorkbenchRelease(
  raw: Uint8Array,
  options: {
    keys: TrustedWorkbenchKeys;
    facts: WorkbenchHostFacts;
    expectedRawSha256?: string;
    expectedBytes?: number;
  },
): { ok: true; release: VerifiedWorkbenchRelease } | { ok: false; reason: string } {
  if (raw.byteLength === 0 || raw.byteLength > WORKBENCH_RELEASE_MAX_BYTES) return { ok: false, reason: "release_size_invalid" };
  if (options.expectedBytes !== undefined && raw.byteLength !== options.expectedBytes) return { ok: false, reason: "release_size_invalid" };
  const rawSha256 = sha256Hex(raw);
  if (options.expectedRawSha256 !== undefined && options.expectedRawSha256 !== rawSha256) return { ok: false, reason: "release_hash_invalid" };

  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
  } catch {
    return { ok: false, reason: "release_json_invalid" };
  }
  if (!Buffer.from(canonicalJson(parsed), "utf8").equals(Buffer.from(raw))) return { ok: false, reason: "release_not_canonical" };
  if (!isRecord(parsed) || !onlyKeys(parsed, ["payload", "sha256", "signature"])) return { ok: false, reason: "release_shape_invalid" };
  const payload = parsed.payload;
  if (!isRecord(payload) || !onlyKeys(payload, ["format", "formatVersion", "publisher", "manifest"])) return { ok: false, reason: "release_shape_invalid" };
  if (payload.format !== WORKBENCH_RELEASE_FORMAT || payload.formatVersion !== WORKBENCH_RELEASE_FORMAT_VERSION
    || payload.publisher !== WORKBENCH_RELEASE_PUBLISHER) return { ok: false, reason: "release_shape_invalid" };
  if (typeof parsed.sha256 !== "string" || !WORKBENCH_SHA256_PATTERN.test(parsed.sha256)) return { ok: false, reason: "release_digest_invalid" };
  const signature = parsed.signature;
  if (!isRecord(signature) || !onlyKeys(signature, ["alg", "keyId", "value"]) || signature.alg !== "ed25519"
    || typeof signature.keyId !== "string" || !WORKBENCH_KEY_ID_PATTERN.test(signature.keyId)
    || typeof signature.value !== "string" || signature.value.length > 256) {
    return { ok: false, reason: "release_signature_invalid" };
  }
  const canonicalPayload = Buffer.from(canonicalJson(payload), "utf8");
  if (canonicalPayload.byteLength > WORKBENCH_RELEASE_MAX_BYTES) return { ok: false, reason: "release_size_invalid" };
  const digest = sha256Hex(canonicalPayload);
  if (!WORKBENCH_SHA256_PATTERN.test(digest) || !timingSafeEqual(Buffer.from(digest, "hex"), Buffer.from(parsed.sha256, "hex"))) {
    return { ok: false, reason: "release_digest_invalid" };
  }
  const key = options.keys.get(signature.keyId);
  if (!key) return { ok: false, reason: "release_key_untrusted" };
  // Standard base64, canonical padding, and exactly one Ed25519 signature (64 bytes).
  if (!/^[A-Za-z0-9+/]{86}==$/.test(signature.value)) return { ok: false, reason: "release_signature_invalid" };
  const signatureBytes = Buffer.from(signature.value, "base64");
  if (signatureBytes.byteLength !== 64 || signatureBytes.toString("base64") !== signature.value) return { ok: false, reason: "release_signature_invalid" };
  let authentic = false;
  try {
    authentic = verify(null, releaseSigningBytes(digest), key, signatureBytes);
  } catch {
    authentic = false;
  }
  if (!authentic) return { ok: false, reason: "release_signature_invalid" };

  const validated = validateWorkbenchPackage(payload.manifest, options.facts);
  if (!validated.ok) return { ok: false, reason: "release_manifest_invalid" };
  const manifest = validated.value;
  if (manifest.format !== WORKBENCH_FORMAT || manifest.formatVersion !== WORKBENCH_FORMAT_VERSION) return { ok: false, reason: "release_manifest_invalid" };
  return {
    ok: true,
    release: {
      envelope: parsed as unknown as WorkbenchReleaseEnvelope,
      manifest,
      digest,
      rawSha256,
      keyId: signature.keyId,
    },
  };
}
