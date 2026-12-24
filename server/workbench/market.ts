// Read-only client for the static, first-party workbench market. The only network endpoints this
// module will contact are derived from the host-configured base URL; clients supply ids/versions,
// never URLs. Index size, shape, paths and downloaded bytes are all checked before anything is stored.
import { sha256Hex, WORKBENCH_RELEASE_MAX_BYTES, WORKBENCH_SHA256_PATTERN } from "./release.ts";
import { parseSemver, WORKBENCH_FORMAT_VERSION, type WorkbenchPackage } from "../../shared/workbench/contract.ts";

export const WORKBENCH_MARKET_FORMAT = "mengbot.workbench.market";
export const WORKBENCH_MARKET_FORMAT_VERSION = 1;
export const WORKBENCH_INDEX_MAX_BYTES = 256 * 1024;
export const WORKBENCH_MARKET_MAX_ITEMS = 128;
export const WORKBENCH_MARKET_MAX_VERSIONS = 64;
export const WORKBENCH_MARKET_INDEX_PATH = "files/workbenches/index.json";
export const WORKBENCH_MARKET_RELEASE_PATH_PREFIX = "/files/workbenches/";
const SLUG = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const KEY_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;

export interface WorkbenchMarketVersion {
  version: string;
  rawSha256: string;
  bytes: number;
  /** Canonical logical path, always /files/workbenches/<id>/<version>/<rawSha256>.json. */
  path: string;
}

export interface WorkbenchMarketItem {
  id: string;
  title: string;
  summary: string;
  versions: WorkbenchMarketVersion[];
}

export interface WorkbenchMarketIndex {
  format: typeof WORKBENCH_MARKET_FORMAT;
  formatVersion: typeof WORKBENCH_MARKET_FORMAT_VERSION;
  items: WorkbenchMarketItem[];
}

export type WorkbenchMarketErrorCode =
  | "market_unavailable"
  | "market_invalid"
  | "release_not_found"
  | "release_invalid";

const MARKET_MESSAGES: Record<WorkbenchMarketErrorCode, string> = {
  market_unavailable: "The workbench market is not available right now.",
  market_invalid: "The workbench market index is invalid.",
  release_not_found: "That workbench release is not listed in the market.",
  release_invalid: "The downloaded workbench release failed verification.",
};

export class WorkbenchMarketError extends Error {
  readonly code: WorkbenchMarketErrorCode;
  readonly status: number;

  constructor(code: WorkbenchMarketErrorCode, status?: number) {
    super(MARKET_MESSAGES[code]);
    this.name = "WorkbenchMarketError";
    this.code = code;
    this.status = status ?? (code === "release_not_found" ? 404 : code === "market_unavailable" ? 503 : code === "market_invalid" ? 502 : 422);
  }
}

/** Canonical artifact path for a release. Never derive it from client-supplied URL text. */
export function workbenchReleasePath(id: string, version: string, rawSha256: string): string {
  return `${WORKBENCH_MARKET_RELEASE_PATH_PREFIX}${id}/${version}/${rawSha256}.json`;
}

/** True only for an https base, or a plain-http loopback base used by local/static development. */
function trustedBaseUrl(raw: string): URL | undefined {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return undefined;
  }
  if (url.username || url.password || url.search || url.hash) return undefined;
  const loopback = url.hostname === "127.0.0.1" || url.hostname === "localhost" || url.hostname === "[::1]";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) return undefined;
  if (!url.pathname.endsWith("/")) url.pathname += "/";
  return url;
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

function plainText(value: unknown, max: number): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > max) return false;
  return !value.includes("\u0000");
}

/**
 * Strictly parses a market index. Unknown fields, duplicate ids/versions/paths, non-canonical paths,
 * invalid semver/hash/size and oversized values reject the whole index.
 */
export function parseWorkbenchMarketIndex(raw: Uint8Array): WorkbenchMarketIndex | undefined {
  if (raw.byteLength === 0 || raw.byteLength > WORKBENCH_INDEX_MAX_BYTES) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
  } catch {
    return undefined;
  }
  if (!isRecord(parsed) || !onlyKeys(parsed, ["format", "formatVersion", "items"])) return undefined;
  if (parsed.format !== WORKBENCH_MARKET_FORMAT || parsed.formatVersion !== WORKBENCH_MARKET_FORMAT_VERSION) return undefined;
  if (!Array.isArray(parsed.items) || parsed.items.length > WORKBENCH_MARKET_MAX_ITEMS) return undefined;
  const ids = new Set<string>();
  const items: WorkbenchMarketItem[] = [];
  for (const candidate of parsed.items) {
    if (!isRecord(candidate) || !onlyKeys(candidate, ["id", "title", "summary", "versions"])) return undefined;
    if (typeof candidate.id !== "string" || candidate.id.length > 64 || !SLUG.test(candidate.id) || ids.has(candidate.id)) return undefined;
    if (!plainText(candidate.title, 120) || !plainText(candidate.summary, 600)) return undefined;
    if (!Array.isArray(candidate.versions) || candidate.versions.length === 0 || candidate.versions.length > WORKBENCH_MARKET_MAX_VERSIONS) return undefined;
    ids.add(candidate.id);
    const versions: WorkbenchMarketVersion[] = [];
    const seenVersions = new Set<string>();
    for (const entry of candidate.versions) {
      if (!isRecord(entry) || !onlyKeys(entry, ["version", "rawSha256", "bytes", "path"])) return undefined;
      if (typeof entry.version !== "string" || entry.version.length > 32 || !parseSemver(entry.version) || seenVersions.has(entry.version)) return undefined;
      if (typeof entry.rawSha256 !== "string" || !WORKBENCH_SHA256_PATTERN.test(entry.rawSha256)) return undefined;
      if (typeof entry.bytes !== "number" || !Number.isSafeInteger(entry.bytes) || entry.bytes <= 0 || entry.bytes > WORKBENCH_RELEASE_MAX_BYTES) return undefined;
      const expectedPath = workbenchReleasePath(candidate.id, entry.version, entry.rawSha256);
      if (typeof entry.path !== "string" || entry.path !== expectedPath) return undefined;
      seenVersions.add(entry.version);
      versions.push({ version: entry.version, rawSha256: entry.rawSha256, bytes: entry.bytes, path: entry.path });
    }
    items.push({ id: candidate.id, title: candidate.title, summary: candidate.summary, versions });
  }
  return { format: WORKBENCH_MARKET_FORMAT, formatVersion: WORKBENCH_MARKET_FORMAT_VERSION, items };
}

async function readLimited(response: Response, maxBytes: number, oversizeCode: "market_invalid" | "release_invalid"): Promise<Uint8Array> {
  const declared = response.headers.get("content-length");
  if (declared !== null) {
    if (!/^\d+$/.test(declared) || Number(declared) > maxBytes) throw new WorkbenchMarketError(oversizeCode);
  }
  if (!response.body) throw new WorkbenchMarketError("market_unavailable");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) throw new WorkbenchMarketError(oversizeCode);
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof WorkbenchMarketError) throw error;
    // A reset/aborted stream is an upstream availability failure, not a malformed document.
    throw new WorkbenchMarketError("market_unavailable");
  } finally {
    try {
      await reader.cancel();
    } catch {
      // The stream may already be closed or aborted.
    }
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export interface WorkbenchMarketChannel {
  /** The validated configured base. Never surfaced in API error bodies. */
  readonly base: URL;
  index(): Promise<WorkbenchMarketIndex>;
  /** Fetch the exact artifact for an index entry and enforce its declared raw hash and byte length. */
  artifact(entry: WorkbenchMarketVersion): Promise<Uint8Array>;
  release(id: string, version: string): Promise<Uint8Array>;
}

/**
 * Creates a static-market client. `configured` is false when the base URL is absent or unsafe; the
 * returned value then never performs a request and `market()` reports a stable unavailable error.
 */
export function createWorkbenchMarketChannel(input: {
  baseUrl: string | undefined;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxIndexBytes?: number;
  maxArtifactBytes?: number;
}): WorkbenchMarketChannel | undefined {
  if (!input.baseUrl?.trim()) return undefined;
  const base = trustedBaseUrl(input.baseUrl.trim());
  if (!base) return undefined;
  const trustedBase: URL = base;
  const fetchImpl = input.fetchImpl ?? globalThis.fetch;
  const timeoutMs = input.timeoutMs ?? 8_000;
  const maxIndexBytes = input.maxIndexBytes ?? WORKBENCH_INDEX_MAX_BYTES;
  const maxArtifactBytes = input.maxArtifactBytes ?? WORKBENCH_RELEASE_MAX_BYTES;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || maxIndexBytes <= 0 || maxArtifactBytes <= 0) return undefined;

  async function get(relativePath: string, maxBytes: number, invalidCode: "market_invalid" | "release_invalid"): Promise<Uint8Array> {
    // `relativePath` is always one of our canonical constants or a path already proven equal to one.
    const url = new URL(relativePath, trustedBase);
    if (url.origin !== trustedBase.origin || !url.pathname.startsWith(trustedBase.pathname)) throw new WorkbenchMarketError(invalidCode);
    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: "GET",
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
        headers: { accept: "application/json" },
      });
    } catch {
      throw new WorkbenchMarketError("market_unavailable");
    }
    if (!response.ok) {
      try {
        await response.body?.cancel();
      } catch {
        // Nothing to release.
      }
      if (response.status === 404 && invalidCode === "release_invalid") throw new WorkbenchMarketError("release_not_found");
      throw new WorkbenchMarketError("market_unavailable");
    }
    return readLimited(response, maxBytes, invalidCode);
  }

  async function index(): Promise<WorkbenchMarketIndex> {
    const raw = await get(WORKBENCH_MARKET_INDEX_PATH, maxIndexBytes, "market_invalid");
    const parsed = parseWorkbenchMarketIndex(raw);
    if (!parsed) throw new WorkbenchMarketError("market_invalid");
    return parsed;
  }

  async function artifact(entry: WorkbenchMarketVersion): Promise<Uint8Array> {
    if (entry.path !== workbenchReleasePath(entry.path.split("/")[3] ?? "", entry.path.split("/")[4] ?? "", entry.rawSha256)
      || !WORKBENCH_SHA256_PATTERN.test(entry.rawSha256) || entry.bytes <= 0 || entry.bytes > maxArtifactBytes) {
      throw new WorkbenchMarketError("release_invalid");
    }
    const raw = await get(entry.path.slice(1), maxArtifactBytes, "release_invalid");
    if (raw.byteLength !== entry.bytes || sha256Hex(raw) !== entry.rawSha256) throw new WorkbenchMarketError("release_invalid");
    return raw;
  }

  async function release(id: string, version: string): Promise<Uint8Array> {
    if (id.length > 64 || !SLUG.test(id) || version.length > 32 || !parseSemver(version)) throw new WorkbenchMarketError("release_not_found");
    const catalog = await index();
    const item = catalog.items.find((candidate) => candidate.id === id);
    const entry = item?.versions.find((candidate) => candidate.version === version);
    if (!entry) throw new WorkbenchMarketError("release_not_found");
    return artifact(entry);
  }

  return { base: trustedBase, index, artifact, release };
}

/** Kept here so packers and the host use the same key-id grammar without importing the store. */
export function isWorkbenchKeyId(value: string): boolean {
  return KEY_ID.test(value);
}

/** The index item matching a signed manifest (metadata may be marketing copy, identity/version may not). */
export function marketItemMatchesManifest(item: Pick<WorkbenchMarketItem, "id" | "versions">, manifest: WorkbenchPackage): boolean {
  return item.id === manifest.id && WORKBENCH_FORMAT_VERSION === manifest.formatVersion
    && item.versions.some((entry) => entry.version === manifest.version);
}
