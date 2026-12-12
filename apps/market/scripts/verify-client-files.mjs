// Self-check for the client-pullable data shipped by scripts/build.mjs.
//
// Verifies, for every region in dist/ that has a files/ tree:
//   1. data/apps.json parses as an array and every row has {slug,label,blurb,categories,region}
//   2. files/catalog.json parses and format === 'mengbot.catalog'
//   3. every team.package / team.manifest / team.readme / team.skills[] path resolves
//      to a real file under files/
//   4. reports row counts, file counts and total bytes
//
// Exits non-zero on the first failed assertion. Zero deps, offline.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const distRoot = path.resolve(here, '..', 'dist');
const REGIONS = ['cn', 'global'];
const APP_FIELDS = ['slug', 'label', 'blurb', 'categories', 'region'];

let failures = 0;
function check(ok, label) {
  if (ok) { console.log('  ok   ' + label); }
  else { failures += 1; console.error('  FAIL ' + label); }
}

function countTree(dir) {
  let files = 0;
  let bytes = 0;
  (function walk(d) {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) { files += 1; bytes += fs.statSync(full).size; }
    }
  })(dir);
  return { files, bytes };
}

function verifyRegion(region) {
  console.log('== ' + region + ' ==');
  const regionDir = path.join(distRoot, region);
  const appsPath = path.join(regionDir, 'data', 'apps.json');
  const filesDir = path.join(regionDir, 'files');
  const catalogPath = path.join(filesDir, 'catalog.json');

  check(fs.existsSync(appsPath), 'dist/' + region + '/data/apps.json exists');
  check(fs.existsSync(catalogPath), 'dist/' + region + '/files/catalog.json exists');
  if (!fs.existsSync(appsPath) || !fs.existsSync(catalogPath)) return;

  // 1) apps.json
  const apps = JSON.parse(fs.readFileSync(appsPath, 'utf8'));
  check(Array.isArray(apps), 'apps.json is an array');
  let badFields = 0;
  for (const row of apps) {
    if (APP_FIELDS.some(function (f) { return row[f] === undefined; })) badFields += 1;
  }
  check(badFields === 0, 'all ' + apps.length + ' app rows carry ' + APP_FIELDS.join('/'));
  check(apps.every(function (r) { return r.region === 'cn'; }), "every app row has region='cn'");
  check(apps.every(function (r) { return Array.isArray(r.categories); }), 'every app row has categories[]');
  check(new Set(apps.map(function (r) { return r.slug; })).size === apps.length, 'app slugs are unique');

  // 2) catalog.json
  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  check(catalog.format === 'mengbot.catalog', "catalog.format === 'mengbot.catalog' (got " + JSON.stringify(catalog.format) + ')');
  check(Array.isArray(catalog.teams) && catalog.teams.length > 0, 'catalog.teams is a non-empty array (' + (catalog.teams || []).length + ')');

  // 3) every referenced file must exist under files/
  let missing = [];
  for (const team of catalog.teams) {
    const refs = [team.package, team.manifest, team.readme].concat(team.skills || []);
    for (const ref of refs) {
      if (!ref) { missing.push((team.slug || '?') + ' -> <empty ref>'); continue; }
      if (!fs.existsSync(path.join(filesDir, ref))) missing.push((team.slug || '?') + ' -> ' + ref);
    }
  }
  check(missing.length === 0, 'all catalog package/manifest/readme/skills refs exist' + (missing.length ? ' (missing: ' + missing.join(', ') + ')' : ''));

  // 4) install links in data/market.json must resolve under files/ (path kept from the
  //    old teams host: /files/packages/zh/<id>.md)
  const marketPath = path.join(here, '..', 'data', 'market.json');
  const installItems = fs.existsSync(marketPath)
    ? JSON.parse(fs.readFileSync(marketPath, 'utf8')).items.filter(function (x) { return x.extra && x.extra.installUrl; })
    : [];
  let oldHost = 0;
  let unresolved = [];
  for (const item of installItems) {
    const url = item.extra.installUrl;
    if (url.indexOf('teams.mengbot.com.cn') >= 0) oldHost += 1;
    if (url.indexOf('market.mengbot.com.cn') < 0) unresolved.push(item.id + ' -> wrong host ' + url);
    const marker = '/files/';
    const at = url.indexOf(marker);
    const rel = at >= 0 ? url.slice(at + marker.length) : null;
    if (!rel || !fs.existsSync(path.join(filesDir, rel))) unresolved.push(item.id + ' -> ' + (rel || url));
  }
  check(oldHost === 0, 'no installUrl still points at teams.mengbot.com.cn (' + installItems.length + ' checked)');
  check(unresolved.length === 0, 'every installUrl resolves under files/' + (unresolved.length ? ' (missing: ' + unresolved.slice(0, 5).join(', ') + ')' : ''));

  // 5) no stale host anywhere in the rendered region
  const textHits = countTextHits(regionDir, 'teams.mengbot.com.cn');
  check(textHits === 0, 'no "teams.mengbot.com.cn" left in dist/' + region + ' (' + textHits + ' hits)');

  // 6) totals
  const tree = countTree(filesDir);
  const packages = (catalog.teams || []).filter(function (t) { return fs.existsSync(path.join(filesDir, t.package || '')); }).length;
  console.log('  apps: ' + apps.length + ' rows');
  console.log('  templates: ' + (catalog.teams || []).length + ' teams (' + packages + ' packages resolved)');
  console.log('  install links: ' + installItems.length + ' items, ' + installItems.length + ' resolved');
  console.log('  files/: ' + tree.files + ' files, ' + tree.bytes + ' bytes');
}

// Count literal text hits across the html/json/txt/xml files of a region.
function countTextHits(dir, needle) {
  let hits = 0;
  (function walk(d) {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) { walk(full); continue; }
      if (!entry.isFile() || !/\.(html|json|txt|xml|js|css)$/.test(entry.name)) continue;
      const text = fs.readFileSync(full, 'utf8');
      hits += text.split(needle).length - 1;
    }
  })(dir);
  return hits;
}

for (const region of REGIONS) verifyRegion(region);

if (failures) {
  console.error('\n' + failures + ' check(s) failed');
  process.exit(1);
}
console.log('\nall checks passed');