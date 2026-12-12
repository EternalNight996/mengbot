// Download mirrors for the assets the Cua desktop image needs.
//
// The list is fetched from a server-side index so a mirror can be added or
// retired without shipping a new app build; the built-in list is the offline
// fallback and the upstream (official) URL is always tried last. A cache keeps
// a previously fetched index when the endpoint is unreachable.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { DATA_DIR } from "../config.ts";

export interface MirrorIndex {
  version: number;
  updatedAt: string;
  /** Base URLs that serve a GitHub repository at a commit, jsDelivr style: <base>/<owner>/<repo>@<ref>/<path>. */
  githubRaw: string[];
  /** Base URLs that mirror a pythonhosted file path: <base>/<path>. */
  pythonHosted: string[];
  /** Container registry mirrors, in preference order. */
  dockerRegistry: string[];
}

export const OFFICIAL_GITHUB_RAW = "https://raw.githubusercontent.com";
export const OFFICIAL_PYTHON_HOSTED = "https://files.pythonhosted.org";
export const OFFICIAL_DOCKER_REGISTRY = "https://registry-1.docker.io";

export const BUILTIN_MIRRORS: MirrorIndex = {
  version: 0,
  updatedAt: "builtin",
  githubRaw: [
    "https://gcore.jsdelivr.net/gh",
    "https://cdn.jsdelivr.net/gh",
  ],
  pythonHosted: [
    "https://mirrors.aliyun.com/pypi",
  ],
  dockerRegistry: [
    "https://docker.1ms.run",
    "https://docker.m.daocloud.io",
    "https://docker.xuanyuan.me",
  ],
};

// mengbot.com.cn is still in ICP filing, so every service currently lives on
// mengbot.com.cn; the host is one constant so the eventual switch is a one-line change.
const DEFAULT_INDEX_URL = "https://mengbot.com.cn/api/download-mirrors.json";
const INDEX_URL = process.env.MB_MIRROR_INDEX_URL || DEFAULT_INDEX_URL;
const CACHE_FILE = process.env.MB_MIRROR_CACHE || `${DATA_DIR}/download-mirrors.json`;
const REFRESH_MS = 6 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 4_000;

let current: { index: MirrorIndex; source: "live" | "cache" | "builtin"; at: number } | null = null;

function valid(value: unknown): value is MirrorIndex {
  const v = value as Partial<MirrorIndex> | null;
  const list = (x: unknown) => Array.isArray(x) && x.every((u) => typeof u === "string" && /^https?:\/\//.test(u));
  return Boolean(v && typeof v.version === "number" && list(v.githubRaw) && list(v.pythonHosted) && list(v.dockerRegistry));
}

function readCache(): MirrorIndex | null {
  try {
    const parsed = JSON.parse(readFileSync(CACHE_FILE, "utf8"));
    return valid(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeCache(index: MirrorIndex): void {
  try {
    mkdirSync(dirname(CACHE_FILE), { recursive: true });
    writeFileSync(CACHE_FILE, JSON.stringify(index), { mode: 0o600 });
  } catch {
    // A read-only profile still builds; the cache is an optimisation.
  }
}

/** The index in memory, from the endpoint when it answers, else the cache, else the built-in list. */
export async function mirrorIndex(options: { force?: boolean; fetchImpl?: typeof fetch } = {}): Promise<{
  index: MirrorIndex;
  source: "live" | "cache" | "builtin";
}> {
  const fresh = current && !options.force && Date.now() - current.at < REFRESH_MS;
  if (fresh) return { index: current!.index, source: current!.source };

  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const res = await fetchImpl(INDEX_URL, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (res.ok) {
      const parsed = await res.json();
      if (valid(parsed)) {
        current = { index: parsed, source: "live", at: Date.now() };
        writeCache(parsed);
        return { index: parsed, source: "live" };
      }
    }
  } catch {
    // Offline or blocked: fall through to the cache.
  }

  const cached = readCache();
  if (cached) {
    current = { index: cached, source: "cache", at: Date.now() };
    return { index: cached, source: "cache" };
  }
  current = { index: BUILTIN_MIRRORS, source: "builtin", at: Date.now() };
  return { index: BUILTIN_MIRRORS, source: "builtin" };
}

/** Drop the memoised index; the next call re-reads the endpoint. */
export function forgetMirrorIndex(): void {
  current = null;
}

/**
 * Candidate URLs for one GitHub asset: every mirror in order, then the official
 * raw URL. jsDelivr uses `owner/repo@ref/path`; raw uses `owner/repo/ref/path`.
 */
export function githubRawCandidates(
  asset: { owner: string; repo: string; ref: string; path: string },
  index: MirrorIndex,
): string[] {
  const mirrorPath = `${asset.owner}/${asset.repo}@${asset.ref}/${asset.path}`;
  const officialPath = `${asset.owner}/${asset.repo}/${asset.ref}/${asset.path}`;
  return [
    ...index.githubRaw.map((base) => `${base.replace(/\/+$/, "")}/${mirrorPath}`),
    `${OFFICIAL_GITHUB_RAW}/${officialPath}`,
  ];
}

/** Candidate URLs for a pythonhosted file: every mirror in order, then the official URL. */
export function pythonHostedCandidates(path: string, index: MirrorIndex): string[] {
  return [
    ...index.pythonHosted.map((base) => `${base.replace(/\/+$/, "")}/${path}`),
    `${OFFICIAL_PYTHON_HOSTED}/${path}`,
  ];
}

export interface FetchAssetOptions {
  urls: string[];
  sha256: string;
  signal?: AbortSignal;
  onProgress?(event: { url: string; received: number; total: number | null }): void;
  fetchImpl?: typeof fetch;
}

/** Downloads the first candidate that answers and matches the pinned digest; returns its bytes and URL. */
export async function fetchAsset(options: FetchAssetOptions): Promise<{ bytes: Buffer; url: string }> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const failures: string[] = [];
  for (const url of options.urls) {
    try {
      const res = await fetchImpl(url, { signal: options.signal ?? AbortSignal.timeout(180_000) });
      if (!res.ok) {
        failures.push(`${url}: HTTP ${res.status}`);
        continue;
      }
      const total = Number(res.headers.get("content-length")) || null;
      const chunks: Uint8Array[] = [];
      let received = 0;
      if (res.body) {
        const reader = res.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            chunks.push(value);
            received += value.length;
            options.onProgress?.({ url, received, total });
          }
        }
      }
      const bytes = Buffer.concat(chunks);
      const digest = createHash("sha256").update(bytes).digest("hex");
      if (digest !== options.sha256) {
        failures.push(`${url}: sha256 ${digest} != ${options.sha256}`);
        continue;
      }
      return { bytes, url };
    } catch (error) {
      failures.push(`${url}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  throw new Error(`no mirror served the asset (${failures.join("; ")})`);
}

/** Docker registry mirrors followed by the official registry, for `docker pull` retries. */
export async function dockerMirrorHosts(): Promise<string[]> {
  const { index } = await mirrorIndex();
  return [...index.dockerRegistry, OFFICIAL_DOCKER_REGISTRY];
}
