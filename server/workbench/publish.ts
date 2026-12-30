// Offline publisher for signed, declarative workbench releases and the static market channel.
// The private key is supplied by the caller (CLI: environment or an external file); there is no
// bundled signing key, no network access and no executable/archive content in a release.
import type { KeyObject } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { writeFileAtomic } from "../atomic.ts";
import { canonicalJson } from "../../shared/package-format.ts";
import {
  compareSemver,
  parseSemver,
  type WorkbenchHostFacts,
} from "../../shared/workbench/contract.ts";
import {
  signWorkbenchRelease,
  type SignedWorkbenchRelease,
} from "../../shared/workbench/release-signing.ts";
export { signWorkbenchRelease, type SignedWorkbenchRelease } from "../../shared/workbench/release-signing.ts";
import {
  WORKBENCH_MARKET_FORMAT,
  WORKBENCH_MARKET_FORMAT_VERSION,
  WORKBENCH_MARKET_INDEX_PATH,
  workbenchReleasePath,
  type WorkbenchMarketIndex,
} from "./market.ts";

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
