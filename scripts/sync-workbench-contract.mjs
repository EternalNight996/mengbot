// Rebuilds the market backend's vendored workbench contract + signer from this repo's shared pure modules.
// Usage: node scripts/sync-workbench-contract.mjs [--check]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = process.env.MARKET_WORKBENCH_VENDOR || resolve(root, '../../../../mengbot-market/admin/vendor/workbench-contract.mjs');
const banner = '// GENERATED from mengbot shared/workbench/{contract,release-signing,tool-scope}.ts + agents-tool-names.ts. Do not edit; run scripts/sync-workbench-contract.mjs in the workbench worktree.';
const result = await build({ stdin: { contents: 'export * from "./contract.ts"; export * from "./release-signing.ts";', resolveDir: resolve(root, 'shared/workbench'), loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', target: 'node20', legalComments: 'none', banner: { js: banner }, write: false });
const bytes = result.outputFiles[0].contents;
if (process.argv.includes('--check')) { const same = existsSync(out) && readFileSync(out).equals(Buffer.from(bytes)); if (!same) { console.error('workbench vendor bundle is out of date: ' + out); process.exit(1); } console.log('workbench vendor bundle up to date'); }
else { writeFileSync(out, bytes); console.log('wrote ' + out + ' (' + bytes.length + ' bytes)'); }
