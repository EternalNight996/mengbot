#!/usr/bin/env node
// MengBot 官网构建：契约 -> data/plans.json -> dist/（零 npm 依赖）
//
// 用法：node apps/www/scripts/build.mjs            全量（会重写 data/plans.json，带时间戳，脏 git）
//       node apps/www/scripts/build.mjs --no-plans 只出 dist，沿用现有 data/plans.json（幂等，pnpm build:web 用这个）
//
// 三件事：
// 1. 从 packages/contracts 读价格与配额（唯一价格来源），写成 data/plans.json；
//    契约的 dist 不存在时给出构建提示，并退回到 src/index.ts 的文本解析，保证构建不中断。
// 2. 把站点文件复制到 apps/www/dist，可直接挂给 Caddy 的 file_server。
// 3. 校验页面引用的本地资源都真实存在（脚本、样式、图标、图片），打印清单。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');                    // apps/www
const repoRoot = path.resolve(root, '..', '..');          // 仓库根
const contractsDir = path.join(repoRoot, 'packages', 'contracts');
const distDir = path.join(root, 'dist');

const SITE_FILES = ['index.html', 'mobile.html', 'business.html', 'contact.html', 'legal.html', '404.html', 'styles.css', 'home.css', 'app.js', 'robots.txt', 'sitemap.xml'];
const SITE_DIRS = ['assets'];
const GENERATED = [path.join('data', 'plans.json')];
// --no-plans：只构建 dist，不重写 data/plans.json（产物已确定化，这个 flag 现在只用于「确保不写盘」，
// 写一次脏一次）。CI / pnpm build:web 用这个模式；改了契约要更新价格时才跑不带参数的那次。
const skipPlans = process.argv.includes('--no-plans');

// 页面里出现这些前缀就不是本站文件，不参与存在性校验：
// 路由（/subscribe、/market/ 这类）由网关反代，外链与 mailto 不归静态站管。
const SKIP_REF = /^(?:[a-z]+:|\/\/|#)/i;

const log = (...args) => console.log(...args);
const sha = (buffer) => createHash('sha1').update(buffer).digest('hex').slice(0, 8);
const kb = (bytes) => (bytes / 1024).toFixed(1) + ' KB';

// --------------------------------------------------------------- 读契约

/** 动态导入契约的 dist；没有 dist 就返回 null，让调用方走文本解析。 */
async function loadContractsModule() {
  const entry = path.join(contractsDir, 'dist', 'index.js');
  if (!fs.existsSync(entry)) return { module: null, entry };
  const module = await import(pathToFileURL(entry).href);
  return { module, entry };
}

/** 把 "…" / null / true / false / 数字 的字段串解析成对象，供文本兜底使用。 */
function parseFields(text) {
  const out = {};
  const re = /(\w+):\s*("(?:[^"\\]|\\.)*"|null|true|false|-?\d+(?:\.\d+)?)/g;
  let m;
  while ((m = re.exec(text))) {
    const raw = m[2];
    if (raw === 'null') out[m[1]] = null;
    else if (raw === 'true') out[m[1]] = true;
    else if (raw === 'false') out[m[1]] = false;
    else if (raw.startsWith('"')) out[m[1]] = JSON.parse(raw);
    else out[m[1]] = Number(raw);
  }
  return out;
}

/** 抽出 index.ts 里某个 export const NAME = { ... } 块的逐条记录。 */
function parseBlock(source, name) {
  const start = source.indexOf('export const ' + name);
  if (start < 0) return [];
  const body = source.slice(start);
  const end = body.indexOf('\n};');
  const block = end < 0 ? body : body.slice(0, end);
  const records = [];
  block.split('\n').forEach((line) => {
    const m = line.match(/^\s*"([\w-]+)":\s*\{(.*)\},?\s*$/);
    if (!m) return;
    records.push(Object.assign({ sku: m[1] }, parseFields(m[2])));
  });
  return records;
}

function plansFromSource() {
  const file = path.join(contractsDir, 'src', 'index.ts');
  if (!fs.existsSync(file)) {
    throw new Error('找不到契约文件：' + file + '（packages/contracts 是否完整？）');
  }
  const source = fs.readFileSync(file, 'utf8');
  const subs = parseBlock(source, 'SUBSCRIPTION_PLANS').map((row) => ({
    sku: row.id || row.sku,
    name: row.name || row.sku,
    priceFen: row.priceFen,
    days: row.days,
    bots: row.bots,
    apps: row.apps,
    cards: row.cards,
    rpm: row.rpm,
    vaults: row.vaults,
    backupDays: row.backupDays,
    dr: row.dr,
    tier: row.tier,
  }));
  const unlocks = parseBlock(source, 'UNLOCK_SKUS').map((row) => ({
    sku: row.sku,
    name: row.label || row.name || row.sku,
    priceFen: row.priceFen,
    bots: row.bots,
    apps: row.apps,
    tasks: row.tasks,
    devices: row.devices,
  }));
  return { plans: subs, unlocks, source: 'src/index.ts（文本解析兜底）' };
}

async function readCatalog() {
  const { module, entry } = await loadContractsModule();
  if (!module) {
    log('[提示] 未找到 ' + path.relative(repoRoot, entry));
    log('[提示] 先在 packages/contracts 里执行 pnpm build 生成 dist；本次改用 src/index.ts 文本解析。');
    return { catalog: plansFromSource(), warnings: ['contracts/dist 缺失，plans.json 来自文本解析兜底'] };
  }

  // dist 是构建产物，可能落后于 src（价格与配额只在 src 里改的时候）。拿 sku 集合对一下：
  // 只要 src 里有 dist 没有的套餐，就以 src 为准，避免官网挂出过期价目。
  const fromSource = plansFromSource();
  const distSkus = new Set(Object.keys(module.SUBSCRIPTION_PLANS || {}));
  const missing = fromSource.plans.filter((plan) => !distSkus.has(plan.sku)).map((plan) => plan.sku);
  if (missing.length) {
    log('[提示] ' + path.relative(repoRoot, entry) + ' 落后于 src（缺 ' + missing.length + ' 个套餐：' + missing.slice(0, 6).join(', ') + '）');
    log('[提示] 在 packages/contracts 里执行 pnpm build 可消除这条提示；本次先按 src 生成。');
    return { catalog: fromSource, warnings: ['contracts/dist 落后于 src，plans.json 来自 src 文本解析'] };
  }

  const plans = Object.values(module.SUBSCRIPTION_PLANS || {}).map((plan) => ({
    sku: plan.id,
    name: plan.name,
    priceFen: plan.priceFen,
    days: plan.days,
    bots: plan.bots,
    apps: plan.apps,
    cards: plan.cards,
    rpm: plan.rpm,
    vaults: plan.vaults,
    backupDays: plan.backupDays,
    dr: plan.dr,
    tier: plan.tier,
  }));
  const unlocks = Object.entries(module.UNLOCK_SKUS || {}).map(([sku, row]) => ({
    sku,
    name: row.label || sku,
    priceFen: row.priceFen,
    bots: row.bots === undefined ? null : row.bots,
    apps: row.apps === undefined ? null : row.apps,
    tasks: row.tasks === undefined ? null : row.tasks,
    devices: row.devices === undefined ? null : row.devices,
  }));
  return { catalog: { plans, unlocks, source: 'contracts/dist 导出' }, warnings: [] };
}

// --------------------------------------------------------------- 写 plans.json

const TIER_ORDER = ['personal', 'pro', 'max', 'merchant', 'merchant_pro', 'memory_basic', 'memory_pro'];
const tierRank = (tier) => {
  const at = TIER_ORDER.indexOf(String(tier || ''));
  return at < 0 ? TIER_ORDER.length : at;
};

/** 纯函数：算出 plans.json 的内容，不碰磁盘。产物确定（无时间戳），同样输入必得同样输出。 */
function plansPayload(catalog) {
  const plans = catalog.plans.slice().sort((a, b) => {
    const byTier = tierRank(a.tier) - tierRank(b.tier);
    if (byTier) return byTier;
    return (a.days || 0) - (b.days || 0);
  });
  return {
    format: 'mengbot.plans',
    version: 1,
    currency: 'CNY',
    // 不写 generatedAt：它每次构建都变，会让进 git 的 plans.json 每次都脏。这个字段零消费者
    // （apps/www/app.js 只读 plans/unlocks），删掉后产物完全确定，--no-plans 也就不再必要。
    source: catalog.source,
    plans,
    unlocks: catalog.unlocks,
  };
}

/** 忽略 generatedAt 的规范化文本，用来判断"契约变了没有"。 */
const plansContent = (payload) => JSON.stringify({ ...payload, generatedAt: undefined });

function writePlansJson(catalog) {
  const payload = plansPayload(catalog);
  const file = path.join(root, 'data', 'plans.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  return { file, payload };
}

// --------------------------------------------------------------- 复制站点

function copyFile(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  return fs.statSync(to).size;
}

function copyDir(from, to) {
  const written = [];
  if (!fs.existsSync(from)) return written;
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, entry.name);
    const dst = path.join(to, entry.name);
    if (entry.isDirectory()) written.push(...copyDir(src, dst));
    else if (entry.isFile()) written.push({ file: dst, size: copyFile(src, dst) });
  }
  return written;
}

// --------------------------------------------------------------- 校验引用

function collectRefs(text) {
  const refs = [];
  const patterns = [
    /<script\b[^>]*\bsrc="([^"]+)"/gi,
    /<link\b[^>]*\bhref="([^"]+)"/gi,
    /<img\b[^>]*\bsrc="([^"]+)"/gi,
    /url\(\s*['"]?([^'")]+)['"]?\s*\)/gi,
  ];
  patterns.forEach((re) => {
    let m;
    while ((m = re.exec(text))) refs.push(m[1].trim());
  });
  return refs;
}

function checkAssets() {
  const problems = [];
  const checked = [];
  const htmlFiles = SITE_FILES.filter((f) => f.endsWith('.html'));

  htmlFiles.forEach((name) => {
    const file = path.join(distDir, name);
    if (!fs.existsSync(file)) return;
    collectRefs(fs.readFileSync(file, 'utf8')).forEach((ref) => {
      if (SKIP_REF.test(ref)) return;
      if (ref.startsWith('/')) return; // 根路径由网关决定，静态站不校验
      const local = ref.split(/[?#]/)[0];
      const target = path.resolve(distDir, local);
      const inDist = target.startsWith(distDir);
      if (!inDist || !fs.existsSync(target)) problems.push(name + ' 引用的本地资源缺失：' + ref);
      else checked.push(ref);
    });
  });

  const cssFile = path.join(distDir, 'styles.css');
  if (fs.existsSync(cssFile)) {
    collectRefs(fs.readFileSync(cssFile, 'utf8')).forEach((ref) => {
      if (SKIP_REF.test(ref) || ref.startsWith('/')) return;
      const target = path.resolve(distDir, ref);
      if (!fs.existsSync(target)) problems.push('styles.css 引用的资源缺失：' + ref);
      else checked.push(ref);
    });
  }
  return { problems, checked: Array.from(new Set(checked)) };
}

// --------------------------------------------------------------- 主流程

async function main() {
  log('MengBot 官网构建 · ' + new Date().toISOString().slice(0, 19).replace('T', ' '));

  const { catalog, warnings } = await readCatalog();
  if (!catalog.plans.length) throw new Error('契约里没有读到任何套餐，构建中止');

  let plansFile;
  let payload;
  if (skipPlans) {
    plansFile = path.join(root, 'data', 'plans.json');
    if (!fs.existsSync(plansFile)) {
      throw new Error('data/plans.json 不存在：先跑 node apps/www/scripts/build.mjs（不带 --no-plans）生成一次');
    }
    payload = JSON.parse(fs.readFileSync(plansFile, 'utf8'));
    if (plansContent(payload) !== plansContent(plansPayload(catalog))) {
      warnings.push('data/plans.json 与契约已经不一致（价格/套餐变过）：跑 pnpm build:web:www:plans 重新生成');
    }
    log('价格：' + payload.plans.length + ' 个套餐、' + payload.unlocks.length + ' 个买断档（沿用 data/plans.json，未重写）');
  } else {
    ({ file: plansFile, payload } = writePlansJson(catalog));
    log('价格：' + catalog.plans.length + ' 个套餐、' + catalog.unlocks.length + ' 个买断档（来源：' + catalog.source + '）');
    log('生成：' + path.relative(root, plansFile) + '（' + kb(fs.statSync(plansFile).size) + '）');
  }

  fs.rmSync(distDir, { recursive: true, force: true });
  fs.mkdirSync(distDir, { recursive: true });

  const written = [];
  SITE_FILES.forEach((name) => {
    const from = path.join(root, name);
    if (!fs.existsSync(from)) { warnings.push('缺少站点文件：' + name); return; }
    written.push({ file: path.join(distDir, name), size: copyFile(from, path.join(distDir, name)) });
  });
  SITE_DIRS.forEach((name) => written.push(...copyDir(path.join(root, name), path.join(distDir, name))));
  GENERATED.forEach((rel) => {
    const from = path.join(root, rel);
    const to = path.join(distDir, rel);
    written.push({ file: to, size: copyFile(from, to) });
  });

  const { problems, checked } = checkAssets();

  log('');
  log('产物清单（' + path.relative(repoRoot, distDir) + '）：');
  written
    .sort((a, b) => a.file.localeCompare(b.file))
    .forEach((row) => {
      log('  ' + path.relative(distDir, row.file).replace(/\\/g, '/') + '  ' + kb(row.size) + '  #' + sha(fs.readFileSync(row.file)));
    });

  log('');
  log('引用校验：' + checked.length + ' 个本地资源引用，' + (problems.length ? problems.length + ' 个问题' : '全部存在'));
  problems.forEach((p) => log('  ✗ ' + p));
  if (warnings.length) {
    log('');
    warnings.forEach((w) => log('[警告] ' + w));
  }

  const periodOf = (days) => (days <= 31 ? '月' : days >= 300 ? '年' : '半年');
  const tiers = payload.plans.filter((p) => ['personal', 'pro', 'max'].includes(p.tier));
  log('');
  log('首页价格档位：' + tiers.map((p) => p.name + ' ' + (p.priceFen / 100) + '元/' + periodOf(p.days || 30)).join(' · '));

  if (problems.length) {
    log('');
    log('构建未通过引用校验：先补齐缺失资源再部署。');
    process.exitCode = 1;
  } else {
    log('构建完成。');
  }
}

main().catch((error) => {
  console.error('构建失败：' + (error && error.message ? error.message : String(error)));
  process.exitCode = 1;
});
