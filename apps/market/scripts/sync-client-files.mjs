// Snapshot the client-pullable files of the template library (mengbot-teams repo).
//
// Copies catalog.json + packages/ + teams/ into data/client-files/ so that the
// static build (scripts/build.mjs) can ship an exact offline copy under
// dist/<region>/files/ for the desktop client to pull.
//
// Idempotent: data/client-files is rebuilt from scratch on every run, so deleted
// or renamed templates never linger in the snapshot. No network, no deps.
//
// Usage:
//   node scripts/sync-client-files.mjs               # auto-detect the source repo
//   node scripts/sync-client-files.mjs <source-dir>  # explicit source
//   MENGBOT_TEAMS_DIR=<source-dir> node scripts/sync-client-files.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const destRoot = path.join(root, 'data', 'client-files');

// Everything the client needs to read the template library; keep in sync with
// the paths referenced from catalog.json.
const SOURCE_ITEMS = ['catalog.json', 'packages', 'teams'];

function isDir(p) {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
}
function isFile(p) {
  try { return fs.statSync(p).isFile(); } catch { return false; }
}

// The mengbot-teams repo is normally the sibling checkout of this repo. Probe a
// few candidates so the script works from a plain clone and from a worktree.
function resolveSource() {
  const candidates = [
    process.env.MENGBOT_TEAMS_DIR,
    process.argv[2],
    path.resolve(here, '../../../..', 'mengbot-teams'),
    path.resolve(here, '../../..', 'mengbot-teams'),
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const dir = path.resolve(candidate);
    if (isFile(path.join(dir, 'catalog.json')) && isDir(path.join(dir, 'packages')) && isDir(path.join(dir, 'teams'))) {
      return dir;
    }
  }
  return null;
}

function walk(dir, base, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, base, out);
    } else if (entry.isFile()) {
      out.push({ rel: path.relative(base, full).split(path.sep).join('/'), size: fs.statSync(full).size });
    }
  }
  return out;
}

const source = resolveSource();
if (!source) {
  console.error('[sync-client-files] cannot find the mengbot-teams source repo.');
  console.error('  looked for catalog.json + packages/ + teams/ in:');
  console.error('    MENGBOT_TEAMS_DIR (env)');
  console.error('    ' + path.resolve(here, '../../../..', 'mengbot-teams'));
  console.error('    ' + path.resolve(here, '../../..', 'mengbot-teams'));
  console.error('  pass the path explicitly: node scripts/sync-client-files.mjs <source-dir>');
  process.exit(1);
}

// Rebuild the snapshot from scratch: idempotent, no stale files.
fs.rmSync(destRoot, { recursive: true, force: true });
fs.mkdirSync(destRoot, { recursive: true });

const missing = [];
for (const item of SOURCE_ITEMS) {
  const src = path.join(source, item);
  if (!fs.existsSync(src)) { missing.push(item); continue; }
  fs.cpSync(src, path.join(destRoot, item), { recursive: true });
}

const files = walk(destRoot, destRoot, []);
const bytes = files.reduce(function (sum, f) { return sum + f.size; }, 0);

if (missing.length) {
  console.warn('[sync-client-files] missing in source: ' + missing.join(', '));
}
console.log('[sync-client-files] source: ' + source);
console.log('[sync-client-files] copied ' + files.length + ' files (' + bytes + ' bytes) -> ' + path.relative(process.cwd(), destRoot).split(path.sep).join('/'));
