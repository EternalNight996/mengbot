// Offline CLI for the signed workbench market.
//
//   node --experimental-strip-types scripts/workbench-market.ts pack --manifest <file> --out <file> --key-id <id>
//   node --experimental-strip-types scripts/workbench-market.ts build-official --out <dir> --key-id <id>
//   node --experimental-strip-types scripts/workbench-market.ts build --manifest <file> [--manifest ...] --out <dir> --key-id <id>
//
// The Ed25519 private key is read from MB_WORKBENCH_SIGNING_KEY (PEM) or the file named by
// MB_WORKBENCH_SIGNING_KEY_FILE. Key id defaults to MB_WORKBENCH_SIGNING_KEY_ID. Nothing is sent
// over the network and no key is bundled in the repository.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { writeFileAtomic } from "../server/atomic.ts";
import { serverVersion } from "../server/environment.ts";
import { officialWorkbenchCopy } from "../server/workbench/official.ts";
import { buildWorkbenchMarketChannel, signWorkbenchRelease } from "../server/workbench/publish.ts";
import { validateWorkbenchPackage, type WorkbenchHostFacts } from "../shared/workbench/contract.ts";
import { workbenchHostFacts } from "../shared/workbench/host.ts";
import { createOfficialWorkbenchPackages } from "../shared/workbench/official.ts";

const SIGNING_KEY_ENV = "MB_WORKBENCH_SIGNING_KEY";
const SIGNING_KEY_FILE_ENV = "MB_WORKBENCH_SIGNING_KEY_FILE";
const SIGNING_KEY_ID_ENV = "MB_WORKBENCH_SIGNING_KEY_ID";

function usage(): string {
  return [
    "Usage:",
    "  workbench-market pack --manifest <file> --out <file> --key-id <id>",
    "  workbench-market build-official --out <dir> --key-id <id>",
    "  workbench-market build --manifest <file> [--manifest <file> ...] --out <dir> --key-id <id>",
    "",
    "Signing key: MB_WORKBENCH_SIGNING_KEY (PEM) or MB_WORKBENCH_SIGNING_KEY_FILE.",
    "Key id: --key-id or MB_WORKBENCH_SIGNING_KEY_ID.",
  ].join("\n");
}

function parse(argv: readonly string[]): { command: string; out: string; keyId: string | undefined; manifests: string[] } {
  const command = argv[0];
  if (command !== "pack" && command !== "build" && command !== "build-official") throw new Error("Unknown command.");
  let out: string | undefined;
  let keyId: string | undefined = process.env[SIGNING_KEY_ID_ENV];
  const manifests: string[] = [];
  for (let index = 1; index < argv.length; index += 1) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (flag === "--out" && value) {
      out = value;
      index += 1;
    } else if (flag === "--key-id" && value) {
      keyId = value;
      index += 1;
    } else if (flag === "--manifest" && value) {
      manifests.push(value);
      index += 1;
    } else {
      throw new Error("Unsupported or incomplete option.");
    }
  }
  if (!out) throw new Error("--out is required.");
  return { command, out, keyId, manifests };
}

function signingKey(): string {
  const inline = process.env[SIGNING_KEY_ENV];
  if (inline?.trim()) return inline;
  const file = process.env[SIGNING_KEY_FILE_ENV];
  if (file?.trim()) return readFileSync(resolve(file), "utf8");
  throw new Error(`No signing key configured. Set ${SIGNING_KEY_ENV} or ${SIGNING_KEY_FILE_ENV}.`);
}

function readManifest(path: string): unknown {
  return JSON.parse(readFileSync(resolve(path), "utf8"));
}

function officialManifests(facts: WorkbenchHostFacts): unknown[] {
  return createOfficialWorkbenchPackages(officialWorkbenchCopy).map((candidate) => {
    const checked = validateWorkbenchPackage(candidate, facts);
    if (!checked.ok) throw new Error("The bundled official manifest failed validation.");
    return checked.value;
  });
}

function main(): void {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv[0] === "--help" || argv[0] === "-h") {
    console.log(usage());
    return;
  }
  const args = parse(argv);
  const keyId = args.keyId;
  if (!keyId) throw new Error("A key id is required (--key-id or MB_WORKBENCH_SIGNING_KEY_ID).");
  const facts = workbenchHostFacts(serverVersion());
  const key = signingKey();
  if (args.command === "pack") {
    if (args.manifests.length !== 1) throw new Error("pack needs exactly one --manifest.");
    const signed = signWorkbenchRelease({ manifest: readManifest(args.manifests[0]!), facts, privateKey: key, keyId });
    const out = resolve(args.out);
    mkdirSync(dirname(out), { recursive: true });
    if (existsSync(out) && !readFileSync(out).equals(Buffer.from(signed.bytes))) {
      throw new Error("Refusing to overwrite an existing output file with different bytes.");
    }
    if (!existsSync(out)) writeFileAtomic(out, signed.bytes);
    console.log(JSON.stringify({
      id: signed.manifest.id,
      version: signed.manifest.version,
      keyId: signed.keyId,
      digest: signed.digest,
      rawSha256: signed.rawSha256,
      bytes: signed.bytes.byteLength,
      out,
    }, null, 2));
    return;
  }
  let manifests: unknown[];
  if (args.command === "build-official") {
    if (args.manifests.length !== 0) throw new Error("build-official does not take --manifest.");
    manifests = officialManifests(facts);
  } else {
    manifests = args.manifests.map(readManifest);
  }
  if (manifests.length === 0) throw new Error("At least one --manifest is required.");
  const built = buildWorkbenchMarketChannel({ outDir: resolve(args.out), manifests, facts, privateKey: key, keyId });
  console.log(JSON.stringify({
    out: resolve(args.out),
    index: built.index,
    releases: built.releases.map((release) => ({
      id: release.manifest.id,
      version: release.manifest.version,
      keyId: release.keyId,
      digest: release.digest,
      rawSha256: release.rawSha256,
      bytes: release.bytes.byteLength,
    })),
  }, null, 2));
}

try {
  main();
} catch (error) {
  console.error(`workbench-market: ${error instanceof Error ? error.message : "failed"}`);
  console.error(usage());
  process.exitCode = 1;
}
