#!/usr/bin/env node
// scripts/search-check.mjs —— 检索参数自测：起一个临时实例（临时端口 + 临时数据目录，不碰 server/data），
// 用真实 HTTP 验证 q=、tag=、model=、limit/offset 与「无参数不变」，跑完删目录退出。
import { spawn } from 'node:child_process';
import { mkdtemp, rm, cp, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const SERVER_DIR = resolve(SCRIPT_DIR, '..');
const SERVER_ENTRY = join(SERVER_DIR, 'server.mjs');
const SEED_DB = join(SERVER_DIR, 'data', 'db.json');

let passed = 0;
const failures = [];

function check(name, ok, detail) {
  if (ok) {
    passed += 1;
    console.log('PASS  ' + name);
  } else {
    failures.push(name + (detail ? ' -> ' + detail : ''));
    console.log('FAIL  ' + name + (detail ? ' -> ' + detail : ''));
  }
}

function freePort() {
  return new Promise(function (done, fail) {
    const probe = createServer();
    probe.unref();
    probe.on('error', fail);
    probe.listen(0, '127.0.0.1', function () {
      const port = probe.address().port;
      probe.close(function () { done(port); });
    });
  });
}

async function waitForHealth(base, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(base + '/api/health', { signal: AbortSignal.timeout(1000) });
      if (response.ok) return true;
    } catch {
      // 还没起来
    }
    await new Promise((done) => setTimeout(done, 120));
  }
  return false;
}

async function main() {
  const seeded = await stat(SEED_DB).then(function (info) { return info.isFile(); }, function () { return false; });
  const dataDir = await mkdtemp(join(tmpdir(), 'prompt-mall-search-'));
  if (seeded) await cp(SEED_DB, join(dataDir, 'db.json'));
  const port = await freePort();
  const base = 'http://127.0.0.1:' + port;

  const child = spawn(process.execPath, [SERVER_ENTRY, '--data', dataDir, '--port', String(port), '--host', '127.0.0.1'], {
    env: { ...process.env, ADMIN_PASSWORD: 'Search-check#2024' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const log = [];
  child.stdout.on('data', function (chunk) { log.push(String(chunk)); });
  child.stderr.on('data', function (chunk) { log.push(String(chunk)); });

  try {
    const up = await waitForHealth(base, 15_000);
    check('临时实例启动', up, up ? '' : log.join('').slice(-800));
    if (!up) return;

    async function get(query) {
      const response = await fetch(base + '/api/projects' + (query ? '?' + query : ''), { signal: AbortSignal.timeout(5000) });
      const body = await response.json();
      return { status: response.status, body: body };
    }

    const all = await get('');
    check('无参数返回 {items}', all.status === 200 && Array.isArray(all.body.items), JSON.stringify(all.body).slice(0, 200));
    check('无参数 total === items.length（与旧行为一致）', all.body.total === all.body.items.length, String(all.body.total) + ' vs ' + all.body.items.length);
    check('item 稳定字段齐全', all.body.items.every(function (item) {
      return ['id', 'title', 'tagline', 'type', 'tags', 'accent', 'author', 'model', 'promptZh', 'promptEn', 'demoUrl', 'createdAt']
        .every(function (key) { return item[key] !== undefined; });
    }), JSON.stringify(Object.keys(all.body.items[0] || {})));
    check('item.tags 是数组、item.author 是对象', Array.isArray(all.body.items[0].tags) && all.body.items[0].author && typeof all.body.items[0].author === 'object');
    if (all.body.items.length < 2) {
      console.log('SKIP  过滤断言需要至少 2 条 published 作品（当前 ' + all.body.items.length + ' 条）');
      return;
    }

    const title = all.body.items[0].title;
    const tag = all.body.items[0].tags[0];
    const modelName = all.body.items[0].model.name;

    const byQ = await get('q=' + encodeURIComponent(title.slice(0, 2)));
    check('q= 命中且只命中含该词的作品', byQ.status === 200 && byQ.body.items.length >= 1
      && byQ.body.items.every(function (item) {
        return [item.title, item.tagline, (item.tags || []).join(' '), item.author.name, item.model.name].join(' ').indexOf(title.slice(0, 2)) >= 0;
      }), JSON.stringify(byQ.body.items.map(function (item) { return item.title; })));

    const byQMiss = await get('q=' + encodeURIComponent('不可能存在的检索词-zzz'));
    check('q= 无命中返回空 items、total=0', byQMiss.status === 200 && byQMiss.body.items.length === 0 && byQMiss.body.total === 0);

    const byTag = await get('tag=' + encodeURIComponent(tag));
    check('tag= 精确过滤', byTag.status === 200 && byTag.body.items.length >= 1
      && byTag.body.items.every(function (item) { return (item.tags || []).indexOf(tag) >= 0; }),
      tag + ' -> ' + JSON.stringify(byTag.body.items.map(function (item) { return item.title; })));

    const byTagMiss = await get('tag=' + encodeURIComponent('不存在的标签'));
    check('tag= 无命中返回空 items', byTagMiss.status === 200 && byTagMiss.body.items.length === 0);

    const byModel = await get('model=' + encodeURIComponent(modelName));
    check('model= 过滤', byModel.status === 200 && byModel.body.items.length >= 1
      && byModel.body.items.every(function (item) { return item.model.name.toLowerCase() === modelName.toLowerCase(); }),
      modelName + ' -> ' + JSON.stringify(byModel.body.items.map(function (item) { return item.title; })));

    const limited = await get('q=&limit=1');
    check('limit=1 只回 1 条，total 仍是全量', limited.status === 200 && limited.body.items.length === 1 && limited.body.total === all.body.total,
      JSON.stringify({ items: limited.body.items.length, total: limited.body.total }));

    const paged = await get('q=&limit=1&offset=1');
    check('offset 翻页拿到不同的那一条', paged.status === 200 && paged.body.items.length >= 1
      && paged.body.items[0].id === all.body.items[1].id, JSON.stringify(paged.body.items.map(function (item) { return item.id; })));

    const tooBig = await get('q=&limit=9999');
    const tooSmall = await get('q=&limit=-5');
    const badOffset = await get('q=&offset=-3');
    const badLimit = await get('q=&limit=abc');
    check('limit 越界收敛到 50 / 1，offset 收敛到 0，垃圾值回默认',
      tooBig.status === 200 && tooBig.body.items.length === Math.min(50, all.body.total)
      && tooSmall.status === 200 && tooSmall.body.items.length === 1
      && badOffset.status === 200 && badOffset.body.items.length === Math.min(20, all.body.total)
      && badLimit.status === 200 && badLimit.body.items.length === Math.min(20, all.body.total),
      JSON.stringify({ big: tooBig.body.items.length, small: tooSmall.body.items.length, off: badOffset.body.items.length, bad: badLimit.body.items.length }));

    const combined = await get('type=' + encodeURIComponent(all.body.items[0].type) + '&limit=50');
    check('type= 仍按老字段过滤', combined.status === 200
      && combined.body.items.every(function (item) { return item.type === all.body.items[0].type; }));

    const detail = await fetch(base + '/api/projects/' + encodeURIComponent(all.body.items[0].id), { signal: AbortSignal.timeout(5000) });
    const detailBody = await detail.json();
    check('详情接口仍可用且带 demoUrl/promptEn', detail.status === 200
      && detailBody.project && detailBody.project.demoUrl !== undefined && detailBody.project.promptEn !== undefined);
  } finally {
    child.kill();
    await new Promise(function (done) { child.on('exit', done); setTimeout(done, 1500); });
    await rm(dataDir, { recursive: true, force: true });
  }

  console.log('');
  console.log('检索自测：' + passed + ' 通过，' + failures.length + ' 失败');
  if (failures.length) {
    for (const item of failures) console.log('  - ' + item);
    process.exitCode = 1;
  }
}

main().catch(function (error) {
  console.error(error);
  process.exitCode = 1;
});
