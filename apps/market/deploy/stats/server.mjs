import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const FILE = process.env.DATA_FILE || './data/stats.json';
let state = { counts: {}, site: { today: 0, total: 0, day: '' } };
try { state = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}
if (!state.counts) state.counts = {};
if (!state.site) state.site = { today: 0, total: 0, day: '' };

const day = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
const rollover = () => { const d = day(); if (state.site.day !== d) { state.site.day = d; state.site.today = 0; } };
let timer = null;
const save = () => { if (timer) return; timer = setTimeout(() => { timer = null; try { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(state)); } catch (e) { console.error('save', e.message); } }, 400); };
const row = (k) => (state.counts[k] = state.counts[k] || { likes: 0, views: 0 });

http.createServer((req, res) => {
  const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(obj)); };
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'GET' && url.pathname === '/api/stats') {
    rollover(); return send(200, { counts: state.counts, site: { today: state.site.today, total: state.site.total } });
  }
  if (req.method === 'POST' && url.pathname === '/api/visit') {
    rollover(); state.site.today += 1; state.site.total += 1; save(); return send(200, { ok: true, site: state.site });
  }
  if (req.method === 'POST' && (url.pathname === '/api/view' || url.pathname === '/api/like')) {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 10000) req.destroy(); });
    req.on('end', () => {
      let key = '';
      try { key = String((JSON.parse(body || '{}') || {}).key || ''); } catch {}
      if (!key) return send(400, { error: 'key required' });
      const r = row(key);
      if (url.pathname === '/api/like') r.likes += 1; else r.views += 1;
      save(); return send(200, { ok: true, row: r, site: state.site });
    });
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/health') return send(200, { ok: true });
  send(404, { error: 'not found' });
}).listen(8080, '0.0.0.0', () => console.log('stats api listening on 8080'));
