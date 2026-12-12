// Minimal static server + likes/views store for local preview.
// The same /api/stats, /api/like, /api/view contract moves to the cloud later.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(here, '..', 'dist');
const dataDir = path.resolve(here, '..', 'data');
const statsFile = path.join(dataDir, 'stats.json');
const port = Number(process.env.PORT || 8090);

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon',
};

function loadStats() {
  try { return JSON.parse(fs.readFileSync(statsFile, 'utf8')); } catch { return {}; }
}
let stats = loadStats();
let saveTimer = null;

// Site-wide numbers for the preview rail. Production reads them from Umami through the cloud API; here they are
// counted in memory (seeded from stats.json when present), so previewing never rewrites the committed seed file.
const site = { total: 0, today: 0, day: '' };
(function seedSite() {
  const seed = stats.__site;
  if (!seed) return;
  site.total = Number(seed.total) || 0;
  site.today = Number(seed.today) || 0;
  site.day = typeof seed.day === 'string' ? seed.day : '';
})();
const ONLINE_WINDOW_MS = 10 * 60_000;
const online = new Map();

function chinaDay(now) {
  return new Date(now + 8 * 3600_000).toISOString().slice(0, 10);
}
function onlineNow(now) {
  online.forEach(function (at, ip) { if (now - at > ONLINE_WINDOW_MS) online.delete(ip); });
  return online.size;
}
function countPageview(ip) {
  const now = Date.now();
  const day = chinaDay(now);
  if (site.day !== day) { site.day = day; site.today = 0; }
  site.total += 1;
  site.today += 1;
  online.set(ip || 'local', now);
  if (online.size > 5000) onlineNow(now);
}
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(function () {
    fs.writeFileSync(statsFile, JSON.stringify(stats, null, 2), 'utf8');
  }, 400);
}
function bumpSite() {
  const site = stats.__site || (stats.__site = { total: 0, days: {} });
  site.total = (site.total || 0) + 1;
  const day = new Date().toISOString().slice(0, 10);
  site.days = site.days || {};
  site.days[day] = (site.days[day] || 0) + 1;
  scheduleSave();
  return site;
}

function siteSummary() {
  const site = stats.__site || { total: 0, days: {} };
  const day = new Date().toISOString().slice(0, 10);
  return { total: site.total || 0, today: (site.days && site.days[day]) || 0 };
}

function bump(key, field) {
  if (!key) return null;
  const row = stats[key] || (stats[key] = { likes: 0, views: 0 });
  row[field] = (row[field] || 0) + 1;
  scheduleSave();
  return row;
}
function sendJson(res, code, value) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify(value));
}
function readBody(req) {
  return new Promise(function (resolve) {
    let data = '';
    req.on('data', function (c) { data += c; if (data.length > 1e6) req.destroy(); });
    req.on('end', function () { try { resolve(JSON.parse(data || '{}')); } catch { resolve({}); } });
  });
}

const server = http.createServer(async function (req, res) {
  const url = new URL(req.url || '/', 'http://local');

  if (url.pathname === '/api/overview' && req.method === 'GET') {
    const now = Date.now();
    return sendJson(res, 200, {
      pageviews: { total: site.total, today: site.today },
      online: onlineNow(now),
      generatedAt: new Date(now).toISOString(),
    });
  }
  if (url.pathname === '/api/stats' && req.method === 'GET') {
    const counts = {};
    Object.keys(stats).forEach(function (k) { if (k !== '__site') counts[k] = stats[k]; });
    return sendJson(res, 200, { counts: counts, site: siteSummary(), generatedAt: new Date().toISOString() });
  }
  if (url.pathname === '/api/visit' && req.method === 'POST') return sendJson(res, 200, { site: bumpSite() });
  if (url.pathname === '/api/like' && req.method === 'POST') {
    const body = await readBody(req);
    return sendJson(res, 200, { row: bump(String(body.key || ''), 'likes') || { likes: 0, views: 0 } });
  }
  if (url.pathname === '/api/view' && req.method === 'POST') {
    const body = await readBody(req);
    return sendJson(res, 200, { row: bump(String(body.key || ''), 'views') || { likes: 0, views: 0 } });
  }

  let pathname = decodeURIComponent(url.pathname);
  if (pathname === '/download' || pathname === '/intl/download') {
    res.writeHead(301, { location: pathname + '/' }).end();
    return;
  }
  let region = 'cn';
  if (pathname === '/intl' || pathname.startsWith('/intl/')) {
    pathname = pathname.replace(/^\/intl/, '') || '/';
    region = 'global';
  } else if (pathname === '/global' || pathname.startsWith('/global/')) {
    res.writeHead(301, { location: pathname.replace(/^\/global/, '/intl') }).end();
    return;
  }
  if (pathname.endsWith('/')) pathname += 'index.html';
  const file = path.join(dist, region, pathname);
  if (!file.startsWith(path.join(dist, region))) { res.writeHead(403).end('forbidden'); return; }
  fs.readFile(file, function (err, buf) {
    if (err) { res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' }).end('<h1>404</h1><p><a href="/">回首页</a></p>'); return; }
    if (pathname.endsWith('.html')) countPageview(req.socket.remoteAddress || '');
    const type = TYPES[path.extname(file)] || 'application/octet-stream';
    res.writeHead(200, { 'content-type': type, 'cache-control': 'no-cache' }).end(buf);
  });
});

server.listen(port, '0.0.0.0', function () {
  console.log('market preview: http://127.0.0.1:' + port + '/  (global: /global/)  API: /api/stats /api/overview /api/like /api/view');
});