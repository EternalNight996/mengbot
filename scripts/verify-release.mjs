#!/usr/bin/env node
// Release gate: a release may only ship from a tag, and only from a tree that is
// the tag's own tree. Every failure mode this repo actually hit is a check here.
//
//   1. HEAD is exactly a vX.Y.Z tag (git describe --tags --exact-match).
//   2. That tag's version equals package.json's version.
//   3. The working tree is clean (no modified, staged or untracked files).
//   4. --artifacts <dir>: every packaged file is named for this version, and the
//      gate prints the SHA-256 and size of each — the numbers that go into the
//      release body and SHA256SUMS.txt.
//
// Usage:
//   node scripts/verify-release.mjs
//   node scripts/verify-release.mjs --artifacts release
//   node scripts/verify-release.mjs --artifacts release --json
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const args = process.argv.slice(2);
const arg = (name, fallback = "") => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? (args[i + 1] ?? "") : fallback;
};
const flag = (name) => args.includes(`--${name}`);
const root = process.cwd();

function fail(message) {
  console.error(`release gate: ${message}`);
  process.exit(1);
}

function git(...argv) {
  return execFileSync("git", argv, { cwd: root, encoding: "utf8" }).trim();
}

let version;
try {
  version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
} catch {
  fail("no readable package.json in the working directory");
}
if (typeof version !== "string" || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
  fail(`package.json version "${version}" is not vX.Y.Z (or vX.Y.Z-<suffix>)`);
}

let tag = "";
try {
  tag = git("describe", "--tags", "--exact-match", "HEAD");
} catch {
  fail(`HEAD is not exactly a release tag — package.json says ${version}, but no tag points at this commit. Tag it first (git tag -a v${version}).`);
}
const tagVersion = tag.replace(/^v/, "");
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(tagVersion)) {
  fail(`tag "${tag}" is not a version tag (expected vX.Y.Z)`);
}
if (tagVersion !== version) {
  fail(`tag ${tag} says ${tagVersion}, package.json says ${version} — bump one or tag the other; never ship the mismatch`);
}

const dirty = git("status", "--porcelain", "--untracked-files=all")
  .split("\n")
  .map((line) => line.trimEnd())
  .filter(Boolean);
if (dirty.length) {
  const shown = dirty.slice(0, 12).map((line) => `  ${line}`).join("\n");
  const more = dirty.length > 12 ? `\n  … and ${dirty.length - 12} more` : "";
  fail(`the tree is not clean, so the build would not be the tag's tree:\n${shown}${more}`);
}

const head = git("rev-parse", "HEAD");
const artifactsDir = arg("artifacts");
const artifacts = [];
if (artifactsDir) {
  const dir = resolve(root, artifactsDir);
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    fail(`--artifacts ${artifactsDir}: no such directory`);
  }
  const files = entries
    .map((name) => join(dir, name))
    .filter((path) => {
      try {
        return statSync(path).isFile();
      } catch {
        return false;
      }
    })
    .sort();
  if (!files.length) fail(`--artifacts ${artifactsDir}: no files to publish`);
  for (const path of files) {
    const name = path.slice(path.lastIndexOf("\\") + 1);
    const size = statSync(path).size;
    const sha256 = createHash("sha256").update(readFileSync(path)).digest("hex");
    artifacts.push({ name, size, sha256 });
  }
  // A package built for another version is the exact mistake this gate exists for.
  const allowUnversioned = /^(latest\.yml|latest-mac\.yml|latest-linux\.yml|SHA256SUMS.*\.txt|\.DS_Store)$/;
  const wrong = artifacts.filter((file) => !allowUnversioned.test(file.name) && !file.name.includes(version));
  if (wrong.length) {
    fail(`these artifacts are not named for ${version}:\n${wrong.map((f) => `  ${f.name}`).join("\n")}`);
  }
}

const summary = { tag, version, head, artifacts };
if (flag("json")) {
  console.log(JSON.stringify(summary, null, 2));
} else {
  console.log(`release gate: ok — ${tag} @ ${head.slice(0, 9)} (version ${version}, clean tree)`);
  for (const file of artifacts) {
    console.log(`  ${file.sha256}  ${String(file.size).padStart(12)}  ${file.name}`);
  }
}
