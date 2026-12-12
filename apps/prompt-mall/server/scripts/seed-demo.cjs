/* 首次部署用：把 web/data/projects.js 里的内置作品灌进数据库并直接上架。
   用法：node server/scripts/seed-demo.cjs   （需先起服务，默认 http://127.0.0.1:8790）
   依赖环境变量 ADMIN_USER / ADMIN_PASSWORD / API_BASE。可重复执行，已存在的标题会跳过。 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const API = (process.env.API_BASE || 'http://127.0.0.1:8790') + '/api';
const ADMIN_USER = process.env.ADMIN_USER || 'admin';
const ADMIN_PASS = process.env.ADMIN_PASSWORD || '';
const b64 = (buf) => Buffer.from(buf).toString('base64');
async function call(p, opts) {
  const res = await fetch(API + p, opts);
  const text = await res.text();
  let d = null; try { d = text ? JSON.parse(text) : null; } catch {}
  if (!res.ok) throw new Error(p + ' ' + res.status + ' ' + text.slice(0, 200));
  return d;
}
const GAME = 'https://eternalnight996.github.io/saltline-fable-5.2/';
const SHELL = '<!doctype html><meta charset="utf-8"><title>盐线 SALTLINE</title>' +
  '<style>html,body{margin:0;height:100%;background:#0b0d0f}iframe{border:0;width:100%;height:100%;display:block}</style>' +
  '<iframe src="' + GAME + '" allow="autoplay; fullscreen; pointer-lock"></iframe>';
global.window = {};
require(path.join(ROOT, 'web/data/projects.js'));
const STATIC = window.MARKET_PROJECTS;
const covers = {
  saltline: { file: path.join(ROOT, 'web/assets/covers/saltline.webp'), mime: 'image/webp' },
  'ember-run': { file: path.join(ROOT, 'web/assets/covers/ember-run.jpg'), mime: 'image/jpeg' },
  'lumen-drift': { file: path.join(ROOT, 'web/assets/covers/lumen-drift.jpg'), mime: 'image/jpeg' },
  stackline: { file: path.join(ROOT, 'web/assets/covers/stackline.jpg'), mime: 'image/jpeg' }
};
(async () => {
  if (!ADMIN_PASS) { console.error('缺 ADMIN_PASSWORD'); process.exit(1); }
  const login = await call('/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: ADMIN_USER, password: ADMIN_PASS }) });
  const H = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + login.token };
  const have = new Set(((await call('/projects', { headers: H })).items || []).map((p) => p.title));
  for (const src of STATIC) {
    if (have.has(src.title)) { console.log('跳过已存在：' + src.title); continue; }
    const isSalt = src.id === 'saltline';
    const demoPath = path.join(ROOT, 'web/demos', src.id, 'index.html');
    const entryHtml = isSalt ? b64(SHELL) : b64(fs.readFileSync(demoPath));
    const cover = covers[src.id];
    const body = {
      title: src.title, tagline: src.tagline, taglineEn: src.taglineEn, type: src.type, tags: src.tags,
      accent: src.accent, model: src.model, authorName: (src.author && src.author.name) || 'MengBot',
      source: src.source, prompt: src.prompt || src.promptZh, promptZh: src.promptZh || src.prompt,
      metrics: src.metrics || [], entryHtml: entryHtml
    };
    if (cover && fs.existsSync(cover.file)) body.coverDataUrl = 'data:' + cover.mime + ';base64,' + b64(fs.readFileSync(cover.file));
    const created = await call('/projects', { method: 'POST', headers: H, body: JSON.stringify(body) });
    await call('/admin/projects/' + created.project.id + '/review', { method: 'POST', headers: H, body: JSON.stringify({ decision: 'approve' }) });
    console.log('已上架：' + src.title + ' (' + created.project.id + ')');
  }
  const list = await call('/projects', { headers: H });
  console.log('公开作品数：' + list.total);
})().catch((e) => { console.error('失败：' + e.message); process.exit(1); });