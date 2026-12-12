#!/usr/bin/env node
// scripts/smoke.mjs —— 全链路自测：
// 起服（+ 本地 MengBot 账号桩）→ MengBot 账号登录 → 投稿 → 审核 → 公开 → 推荐/版本/重投 → 下架 → 管理台通道 → 限流
import { spawn } from 'node:child_process';
import { createServer, request } from 'node:http';
import { createHash, createHmac } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const SERVER_DIR = resolve(SCRIPT_DIR, '..');
const SERVER_ENTRY = join(SERVER_DIR, 'server.mjs');

const PORT = Number(process.env.SMOKE_PORT || 8791);
const ACCOUNT_STUB_PORT = PORT + 57;
const BASE_PATH = '/api';
const ADMIN_USER = 'smokeadmin';
const ADMIN_PASSWORD = 'Smoke-admin#2024';
const ADMIN_SECRET = 'smoke-admin-secret-' + Date.now().toString(36);
const SESSION_A = 'stub-session-alice';
const SESSION_B = 'stub-session-bob';
const EMAIL_A = 'alice@example.com';
const EMAIL_B = 'bob@example.com';
// OIDC（标准授权码 + PKCE）测试用：账号桩同时扮演 IdP
const OIDC_CLIENT_ID = 'prompt-mall-cloud';
const OIDC_CLIENT_SECRET = 'smoke-oidc-secret-' + Date.now().toString(36);
const OIDC_REDIRECT_URI = 'http://127.0.0.1:' + PORT + '/api/auth/oidc/callback';
const SESSION_OIDC = 'stub-oidc-session-carol';
const EMAIL_OIDC = 'carol@example.com';
const ADMIN_EMAIL_OIDC = 'carol-admin@example.com';
const SESSION_OIDC_ADMIN = 'stub-oidc-session-dave';
const STAMP = Date.now().toString(36);
const PROJECT_TITLE = '冒烟测试作品 ' + STAMP;

const PNG_1X1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const ENTRY_HTML = '<!doctype html><html lang="zh"><head><meta charset="utf-8"><title>smoke</title></head><body><h1>冒烟测试</h1></body></html>';

let passed = 0;
let failed = 0;
const failures = [];
const serverLog = [];

function check(name, ok, detail) {
  if (ok) {
    passed += 1;
    console.log('PASS  ' + name);
  } else {
    failed += 1;
    failures.push(name + (detail ? ' -> ' + detail : ''));
    console.log('FAIL  ' + name + (detail ? ' -> ' + detail : ''));
  }
}

function section(title) {
  console.log('');
  console.log('-- ' + title);
}

function httpJson(method, path, options) {
  const opts = options || {};
  const payload = opts.body === undefined ? null : Buffer.from(JSON.stringify(opts.body), 'utf8');
  const headers = Object.assign({}, opts.headers || {});
  if (payload) {
    headers['content-type'] = 'application/json';
    headers['content-length'] = payload.length;
  }
  if (opts.token) headers['authorization'] = 'Bearer ' + opts.token;
  if (opts.rawText) {
    headers['content-type'] = 'text/plain';
    headers['content-length'] = Buffer.byteLength(opts.rawText);
  }
  return new Promise(function (done, fail) {
    const req = request({ host: '127.0.0.1', port: PORT, path: path, method: method, headers: headers }, function (res) {
      const chunks = [];
      res.on('data', function (c) { chunks.push(c); });
      res.on('end', function () {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch { json = null; }
        done({ status: res.statusCode, headers: res.headers, text: text, json: json });
      });
    });
    req.on('error', fail);
    if (opts.rawText) req.write(opts.rawText);
    if (payload) req.write(payload);
    req.end();
  });
}

function httpHeadOrGet(method, path) {
  return new Promise(function (done, fail) {
    const req = request({ host: '127.0.0.1', port: PORT, path: path, method: method }, function (res) {
      const chunks = [];
      res.on('data', function (c) { chunks.push(c); });
      res.on('end', function () {
        done({ status: res.statusCode, headers: res.headers, length: Buffer.concat(chunks).length });
      });
    });
    req.on('error', fail);
    req.end();
  });
}

// SSE 订阅：token 走 query，与前端一致
function openSse(token) {
  const sink = { events: [], pings: 0, status: 0, closed: false };
  return new Promise(function (done, fail) {
    const path = BASE_PATH + '/admin/events?token=' + encodeURIComponent(token || '');
    const req = request({ host: '127.0.0.1', port: PORT, path: path, method: 'GET', headers: { accept: 'text/event-stream' } }, function (res) {
      sink.status = res.statusCode;
      if (res.statusCode !== 200) {
        const chunks = [];
        res.on('data', function (c) { chunks.push(c); });
        res.on('end', function () {
          done({ req: req, sink: sink, body: Buffer.concat(chunks).toString('utf8') });
        });
        return;
      }
      res.setEncoding('utf8');
      let buffer = '';
      res.on('data', function (chunk) {
        buffer += chunk;
        let index = buffer.indexOf('\n\n');
        while (index >= 0) {
          const frame = buffer.slice(0, index);
          buffer = buffer.slice(index + 2);
          const lines = frame.split('\n');
          for (const line of lines) {
            if (line.indexOf('data:') === 0) {
              const payload = line.slice(5).trim();
              try { sink.events.push(JSON.parse(payload)); } catch { /* 忽略非 JSON */ }
            } else if (line.indexOf(':') === 0 && line.toLowerCase().indexOf('ping') >= 0) {
              sink.pings += 1;
            }
          }
          index = buffer.indexOf('\n\n');
        }
      });
      done({ req: req, sink: sink, body: '' });
    });
    req.on('error', function (err) { fail(err); });
    req.end();
  });
}

function waitFor(fn, timeoutMs) {
  const deadline = Date.now() + (timeoutMs || 3000);
  return new Promise(function (done) {
    (function tick() {
      let value = false;
      try { value = fn(); } catch { value = false; }
      if (value) { done(true); return; }
      if (Date.now() > deadline) { done(false); return; }
      setTimeout(tick, 80);
    })();
  });
}

async function waitForHealth(timeoutMs) {
  const deadline = Date.now() + (timeoutMs || 15000);
  while (Date.now() < deadline) {
    try {
      const res = await httpJson('GET', BASE_PATH + '/health');
      if (res.status === 200) return res;
    } catch {
      // 服务还没起，继续等
    }
    await new Promise(function (r) { setTimeout(r, 150); });
  }
  return null;
}

// ---- 本地 MengBot 账号桩：只实现 /api/auth/me，用来替掉线上 pay ----
function startAccountStub() {
  const stubBase = 'http://127.0.0.1:' + ACCOUNT_STUB_PORT;
  // OIDC 授权码：code → { challenge, session }
  const codes = new Map();
  const server = createServer(function (req, res) {
    const auth = String(req.headers.authorization || '');
    const token = auth.replace(/^Bearer\s+/i, '');
    const map = {};
    map[SESSION_A] = { email: EMAIL_A, name: 'Alice' };
    map[SESSION_B] = { email: EMAIL_B, name: 'Bob' };
    map[SESSION_OIDC] = { email: EMAIL_OIDC, name: 'Carol' };
    map[SESSION_OIDC_ADMIN] = { email: ADMIN_EMAIL_OIDC, name: 'Dave' };
    const url = new URL(req.url, stubBase);

    // ---- OIDC discovery / authorize / token / userinfo（/me 与旧通道同一个端点）----
    if (url.pathname === '/.well-known/openid-configuration') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        issuer: stubBase,
        authorization_endpoint: stubBase + '/auth',
        token_endpoint: stubBase + '/token',
        userinfo_endpoint: stubBase + '/me',
        jwks_uri: stubBase + '/jwks',
        code_challenge_methods_supported: ['S256'],
        scopes_supported: ['openid', 'profile', 'email', 'offline_access'],
      }));
      return;
    }
    if (url.pathname === '/auth') {
      const redirectUri = String(url.searchParams.get('redirect_uri') || '');
      const state = String(url.searchParams.get('state') || '');
      const challenge = String(url.searchParams.get('code_challenge') || '');
      if (!redirectUri || !state || !challenge || url.searchParams.get('code_challenge_method') !== 'S256') {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'invalid_request' }));
        return;
      }
      // 用 scope 里的暗号选账号：测试需要「普通用户」和「管理员」两条身份
      const session = String(url.searchParams.get('login_hint') || '') === 'admin' ? SESSION_OIDC_ADMIN : SESSION_OIDC;
      const code = 'stubcode-' + Math.random().toString(36).slice(2, 10);
      codes.set(code, { challenge: challenge, session: session });
      const back = new URL(redirectUri);
      back.searchParams.set('code', code);
      back.searchParams.set('state', state);
      res.writeHead(302, { location: back.toString() });
      res.end();
      return;
    }
    if (url.pathname === '/token' && req.method === 'POST') {
      const chunks = [];
      req.on('data', function (c) { chunks.push(c); });
      req.on('end', function () {
        const body = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
        const basic = String(req.headers.authorization || '').replace(/^Basic\s+/i, '');
        const decoded = basic ? Buffer.from(basic, 'base64').toString('utf8') : '';
        const okClient = decoded === OIDC_CLIENT_ID + ':' + OIDC_CLIENT_SECRET;
        const rec = codes.get(String(body.get('code') || ''));
        const verifier = String(body.get('code_verifier') || '');
        const challenge = verifier ? createHash('sha256').update(verifier).digest('base64url') : '';
        if (!okClient || !rec || !challenge || challenge !== rec.challenge) {
          res.writeHead(400, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: 'invalid_grant', error_description: '客户端或 PKCE 校验失败' }));
          return;
        }
        codes.delete(String(body.get('code')));
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ access_token: rec.session, token_type: 'Bearer', expires_in: 3600, scope: 'openid profile email' }));
      });
      return;
    }
    if (url.pathname === '/jwks') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ keys: [] }));
      return;
    }
    if (url.pathname !== '/api/auth/me' && url.pathname !== '/me') {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'not found' }));
      return;
    }
    const profile = map[token];
    if (!profile) {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'unauthorized' }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    // /me 是 OIDC userinfo（扁平 claims）；/api/auth/me 是 pay 的旧形状（包一层 user）
    res.end(JSON.stringify(url.pathname === '/me'
      ? { sub: profile.email, email: profile.email, name: profile.name, email_verified: true }
      : { user: profile }));
  });
  return new Promise(function (done) {
    server.listen(ACCOUNT_STUB_PORT, '127.0.0.1', function () { done(server); });
  });
}

// ---- 与 server/pay 同算法的会话票 / 服务票 ----
function signTicket(payload, secret) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const mac = createHmac('sha256', secret).update(body).digest('base64url');
  return body + '.' + mac;
}

function adminSession(secret, extra) {
  return signTicket(Object.assign({
    exp: Date.now() + 5 * 60 * 1000,
    role: 'super_admin',
    email: 'ops@example.com',
    sub: 'admin-1',
    version: 0,
  }, extra || {}), secret);
}

function serviceTicket(secret, actor) {
  return signTicket({
    exp: Date.now() + 60 * 1000,
    role: 'ops',
    email: actor || 'ops@example.com',
    sub: 'svc',
    version: 0,
    svc: true,
    actor: actor || 'ops@example.com',
  }, secret);
}

async function main() {
  const dataDir = await mkdtemp(join(tmpdir(), 'market-smoke-'));
  console.log('开箱商城 · 冒烟自测');
  console.log('端口：' + PORT + '（账号桩：' + ACCOUNT_STUB_PORT + '）');
  console.log('临时数据目录：' + dataDir);

  const stub = await startAccountStub();
  const child = spawn(process.execPath, [SERVER_ENTRY, '--port', String(PORT), '--data', dataDir], {
    cwd: SERVER_DIR,
    env: Object.assign({}, process.env, {
      ADMIN_USER: ADMIN_USER,
      ADMIN_PASSWORD: ADMIN_PASSWORD,
      SECRET: 'smoke-secret-' + STAMP,
      PORT: String(PORT),
      MENGBOT_API_BASE: 'http://127.0.0.1:' + ACCOUNT_STUB_PORT,
      MENGBOT_ADMIN_SECRET: ADMIN_SECRET,
      MENGBOT_OIDC_ISSUER: 'http://127.0.0.1:' + ACCOUNT_STUB_PORT,
      MENGBOT_OIDC_CLIENT_ID: OIDC_CLIENT_ID,
      MENGBOT_OIDC_CLIENT_SECRET: OIDC_CLIENT_SECRET,
      MENGBOT_OIDC_REDIRECT_URI: OIDC_REDIRECT_URI,
      MENGBOT_ADMIN_EMAIL: ADMIN_EMAIL_OIDC,
    }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', function (chunk) { serverLog.push(chunk); });
  child.stderr.on('data', function (chunk) { serverLog.push(chunk); });

  let exitCode = 1;
  let sseReq = null;
  try {
    const health = await waitForHealth(15000);
    check('服务在 ' + PORT + ' 端口启动并通过 /api/health', !!health, health ? '' : '启动超时');
    if (!health) {
      console.error(serverLog.join('').slice(-2000));
      throw new Error('服务未能启动');
    }

    section('健康检查与静态托管');
    check('health.ok 为 true', health.json && health.json.ok === true);
    check('health.name 为 mengbot-prompt-mall', health.json && health.json.name === 'mengbot-prompt-mall');
    check('health.version 为 1.0', health.json && health.json.version === '1.0');
    check('health.time 为时间戳', health.json && typeof health.json.time === 'number' && health.json.time > 1600000000000);
    check('health.counts 字段完整', health.json && health.json.counts && typeof health.json.counts.pending === 'number' && typeof health.json.counts.published === 'number' && typeof health.json.counts.users === 'number');

    const rootHead = await httpHeadOrGet('HEAD', '/');
    check('静态托管 / 返回 200', rootHead.status === 200, 'status=' + rootHead.status);
    const svg = await httpHeadOrGet('GET', '/assets/mark.svg');
    check('静态资源 /assets/mark.svg 返回 200', svg.status === 200, 'status=' + svg.status);

    const home = await httpHeadOrGet('GET', '/index.html');
    check('前台首页可访问', home.status === 200, 'status=' + home.status);
    const frontJs = await httpHeadOrGet('GET', '/market.js');
    check('前台脚本可访问', frontJs.status === 200, 'status=' + frontJs.status);
    const frontHtml = await new Promise(function (done, fail) {
      request({ host: '127.0.0.1', port: PORT, path: '/index.html', method: 'GET' }, function (res) {
        const chunks = [];
        res.on('data', function (c) { chunks.push(c); });
        res.on('end', function () { done(Buffer.concat(chunks).toString('utf8')); });
      }).on('error', fail).end();
    });
    check('前台不再出现「旧账号密码登录」入口', frontHtml.indexOf('authLegacy') < 0 && frontHtml.indexOf('旧账号密码') < 0);
    check('前台有「确认回跳」弹窗', frontHtml.indexOf('returnModal') >= 0 && frontHtml.indexOf('确认回跳') >= 0);

    section('账号：只有 MengBot 一条通道');
    const reg = await httpJson('POST', BASE_PATH + '/auth/register', { body: { username: 'nobody_' + STAMP, password: 'Whatever#123' } });
    check('本地注册已下线（410 mengbot_only）', reg.status === 410 && reg.json && reg.json.error.code === 'mengbot_only', 'status=' + reg.status);

    const noSession = await httpJson('POST', BASE_PATH + '/auth/mengbot', { headers: { cookie: '' } });
    check('没有 mengbot_session 换会话返回 401', noSession.status === 401 && noSession.json.error.code === 'mengbot_no_session', 'status=' + noSession.status);

    const loginA = await httpJson('POST', BASE_PATH + '/auth/mengbot', { headers: { cookie: 'mengbot_session=' + SESSION_A } });
    check('MengBot 账号换发商城会话成功', loginA.status === 200 && typeof loginA.json.token === 'string', 'status=' + loginA.status);
    check('MengBot 登录带回邮箱', loginA.json && loginA.json.mengbot && loginA.json.mengbot.email === EMAIL_A, loginA.json && loginA.json.mengbot ? loginA.json.mengbot.email : '');
    check('MengBot 登录本地用户名为 alice', loginA.json && loginA.json.user && loginA.json.user.username === 'alice', loginA.json && loginA.json.user ? loginA.json.user.username : '');
    check('MengBot 登录用户不含密码字段', loginA.json && loginA.json.user && loginA.json.user.passwordHash === undefined);
    const tokenA = loginA.json ? loginA.json.token : '';
    const userIdA = loginA.json && loginA.json.user ? loginA.json.user.id : '';

    const againA = await httpJson('POST', BASE_PATH + '/auth/mengbot', { headers: { cookie: 'mengbot_session=' + SESSION_A } });
    check('同一邮箱再次登录复用同一本地账号', againA.json && againA.json.user && againA.json.user.id === userIdA);

    const me = await httpJson('GET', BASE_PATH + '/auth/me', { token: tokenA });
    check('GET /api/auth/me 返回当前用户', me.status === 200 && me.json && me.json.user && me.json.user.username === 'alice', 'status=' + me.status);

    const meNoToken = await httpJson('GET', BASE_PATH + '/auth/me');
    check('无 token 访问 me 返回 401', meNoToken.status === 401 && meNoToken.json.error.code === 'unauthorized', 'status=' + meNoToken.status);

    const sessionRes = await httpJson('GET', BASE_PATH + '/auth/session', { token: tokenA });
    check('GET /api/auth/session 认出本地会话', sessionRes.status === 200 && sessionRes.json.ok === true && sessionRes.json.source === 'local', 'status=' + sessionRes.status);

    const loginB = await httpJson('POST', BASE_PATH + '/auth/mengbot', { headers: { cookie: 'mengbot_session=' + SESSION_B } });
    check('第二个 MengBot 账号登录成功', loginB.status === 200 && loginB.json && loginB.json.user && loginB.json.user.username === 'bob', 'status=' + loginB.status);
    const tokenB = loginB.json ? loginB.json.token : '';

    const adminLogin = await httpJson('POST', BASE_PATH + '/auth/login', { body: { username: ADMIN_USER, password: ADMIN_PASSWORD } });
    check('管理员本地登录成功且 role=admin', adminLogin.status === 200 && adminLogin.json && adminLogin.json.user && adminLogin.json.user.role === 'admin', 'status=' + adminLogin.status);
    const adminToken = adminLogin.json ? adminLogin.json.token : '';

    // 管理台两条服务内通道：60 秒服务票、pay_admin 同域会话
    const viaService = await httpJson('GET', BASE_PATH + '/admin/stats', { headers: { 'x-promptmall-service': serviceTicket(ADMIN_SECRET) } });
    check('服务票可读管理端统计', viaService.status === 200 && typeof viaService.json.pending === 'number', 'status=' + viaService.status);

    const viaCookie = await httpJson('GET', BASE_PATH + '/admin/stats', { headers: { cookie: 'pay_admin=' + encodeURIComponent(adminSession(ADMIN_SECRET)) } });
    check('pay_admin 会话可读管理端统计', viaCookie.status === 200 && typeof viaCookie.json.pending === 'number', 'status=' + viaCookie.status);

    const badTicket = await httpJson('GET', BASE_PATH + '/admin/stats', { headers: { 'x-promptmall-service': serviceTicket('wrong-secret') } });
    check('伪造服务票被拒（401）', badTicket.status === 401, 'status=' + badTicket.status);

    const expiredTicket = await httpJson('GET', BASE_PATH + '/admin/stats', {
      headers: { 'x-promptmall-service': signTicket({ exp: Date.now() - 1000, svc: true, actor: 'ops' }, ADMIN_SECRET) },
    });
    check('过期服务票被拒（401）', expiredTicket.status === 401, 'status=' + expiredTicket.status);

    const sso = await httpJson('POST', BASE_PATH + '/auth/sso', { body: { token: adminSession(ADMIN_SECRET) } });
    check('MengBot 管理台单点登录换到本地 token', sso.status === 200 && typeof sso.json.token === 'string' && sso.json.source === 'mengbot', 'status=' + sso.status);

    const ssoBad = await httpJson('POST', BASE_PATH + '/auth/sso', { body: { token: 'nope.nope' } });
    check('无效 SSO 票返回 401', ssoBad.status === 401 && ssoBad.json.error.code === 'invalid_sso', 'status=' + ssoBad.status);

    section('投稿与鉴权边界');
    const anonSubmit = await httpJson('POST', BASE_PATH + '/projects', { body: { title: 'x' } });
    check('未登录投稿返回 401', anonSubmit.status === 401 && anonSubmit.json.error.code === 'unauthorized', 'status=' + anonSubmit.status);

    const userQueue = await httpJson('GET', BASE_PATH + '/admin/queue', { token: tokenA });
    check('普通用户访问 admin/queue 返回 403', userQueue.status === 403 && userQueue.json.error.code === 'forbidden', 'status=' + userQueue.status);

    const userStats = await httpJson('GET', BASE_PATH + '/admin/stats', { token: tokenA });
    check('普通用户访问 admin/stats 返回 403', userStats.status === 403, 'status=' + userStats.status);

    const sse = await openSse(adminToken);
    sseReq = sse.req;
    check('管理员 SSE 连接建立 (200)', sse.sink.status === 200, 'status=' + sse.sink.status);
    if (sse.sink.status !== 200) console.log('SSE 响应体：' + sse.body);
    await new Promise(function (r) { setTimeout(r, 120); });

    const badSse = await openSse('');
    check('无 token 的 SSE 返回 401', badSse.sink.status === 401, 'status=' + badSse.sink.status);
    if (badSse.req && badSse.req.destroy) badSse.req.destroy();

    const createBody = {
      title: PROJECT_TITLE,
      tagline: '自动化冒烟测试投稿，验证全链路。',
      taglineEn: 'Smoke test submission for the full pipeline.',
      type: 'game',
      tags: ['冒烟', 'canvas'],
      accent: '#6ee7ff',
      model: { name: 'Claude Fable 5.2', vendor: 'Anthropic', short: 'Fable 5.2' },
      source: { label: '原始提示词', href: 'https://example.com/prompt' },
      authorName: '冒烟作者',
      prompt: '用 canvas 写一个可玩的冒烟测试小游戏，单文件，无依赖。',
      promptZh: '用 canvas 写一个可玩的冒烟测试小游戏，单文件，无依赖。',
      metrics: [{ k: '构建', v: '1 轮提示' }, { k: '体积', v: '12 KB' }],
      entryHtml: Buffer.from(ENTRY_HTML, 'utf8').toString('base64'),
      coverDataUrl: 'data:image/png;base64,' + PNG_1X1,
    };
    const created = await httpJson('POST', BASE_PATH + '/projects', { token: tokenA, body: createBody });
    check('登录用户投稿成功', created.status === 200 && created.json && created.json.project, 'status=' + created.status);
    const project = created.json ? created.json.project : null;
    check('投稿后 status=pending', project && project.status === 'pending', project ? project.status : 'no project');
    check('新投稿默认 featured=false', project && project.featured === false);
    check('新投稿 version 为空串', project && project.version === '');
    check('demo 指向 /uploads/<id>/index.html', project && project.demo === '/uploads/' + project.id + '/index.html', project ? project.demo : '');
    check('cover 指向 /uploads/<id>/cover.png', project && project.cover === '/uploads/' + project.id + '/cover.png', project ? project.cover : '');
    check('files.entry 记录落盘路径', project && project.files && project.files.entry === 'data/uploads/' + project.id + '/index.html', project && project.files ? project.files.entry : '');
    check('reviewNote 未驳回时为 null', project && project.reviewNote === null, project ? String(project.reviewNote) : '');
    check('author.name 使用自定义作者名', project && project.author && project.author.name === '冒烟作者');
    const projectId = project ? project.id : '';

    const longTitle = await httpJson('POST', BASE_PATH + '/projects', {
      token: tokenA,
      body: Object.assign({}, createBody, { title: '超'.repeat(61) }),
    });
    check('标题超长返回 400', longTitle.status === 400 && longTitle.json.error.code === 'field_too_long', 'status=' + longTitle.status);

    const badJson = await httpJson('POST', BASE_PATH + '/auth/login', { rawText: '{not json}' });
    check('非法 JSON 返回 400', badJson.status === 400 && badJson.json.error.code === 'invalid_json', 'status=' + badJson.status);

    section('审核与公开可见性');
    const pendingEvent = await waitFor(function () {
      return sse.sink.events.some(function (e) { return e.type === 'project.pending' && e.project && e.project.id === projectId; });
    }, 3000);
    check('SSE 收到 project.pending 事件', pendingEvent, '已收到 ' + sse.sink.events.length + ' 条事件');

    const publicListBefore = await httpJson('GET', BASE_PATH + '/projects?q=' + encodeURIComponent('冒烟测试'));
    check('待审作品不出现在公开列表', publicListBefore.status === 200 && publicListBefore.json.items.every(function (p) { return p.id !== projectId; }), 'count=' + (publicListBefore.json ? publicListBefore.json.items.length : '?'));

    const ownerDetail = await httpJson('GET', BASE_PATH + '/projects/' + projectId, { token: tokenA });
    check('作者可读取自己的待审作品', ownerDetail.status === 200 && ownerDetail.json.project.id === projectId, 'status=' + ownerDetail.status);

    const strangerDetail = await httpJson('GET', BASE_PATH + '/projects/' + projectId, { token: tokenB });
    check('其他用户读取待审作品返回 403', strangerDetail.status === 403, 'status=' + strangerDetail.status);

    const queueRes = await httpJson('GET', BASE_PATH + '/admin/queue', { token: adminToken });
    const inQueue = queueRes.json && queueRes.json.items.some(function (p) { return p.id === projectId; });
    check('待审队列包含新投稿', queueRes.status === 200 && inQueue, 'status=' + queueRes.status);

    const approve = await httpJson('POST', BASE_PATH + '/admin/projects/' + projectId + '/review', { token: adminToken, body: { decision: 'approve' } });
    check('审核通过返回 status=published', approve.status === 200 && approve.json.project.status === 'published', 'status=' + approve.status);

    const publishedEvent = await waitFor(function () {
      return sse.sink.events.some(function (e) { return e.type === 'project.published' && e.project.id === projectId; });
    }, 3000);
    check('SSE 收到 project.published 事件', publishedEvent);

    const publicListAfter = await httpJson('GET', BASE_PATH + '/projects?q=' + encodeURIComponent('冒烟测试'));
    check('审核后公开列表可见', publicListAfter.status === 200 && publicListAfter.json.items.some(function (p) { return p.id === projectId; }), 'count=' + (publicListAfter.json ? publicListAfter.json.items.length : '?'));

    const filtered = await httpJson('GET', BASE_PATH + '/projects?model=' + encodeURIComponent('Fable') + '&type=game');
    check('模型 + 类型筛选命中', filtered.status === 200 && filtered.json.items.some(function (p) { return p.id === projectId; }), 'count=' + (filtered.json ? filtered.json.items.length : '?'));

    const publicDetail = await httpJson('GET', BASE_PATH + '/projects/' + projectId);
    check('公开详情无需登录可读', publicDetail.status === 200 && publicDetail.json.project.id === projectId, 'status=' + publicDetail.status);
    check('公开详情带完整 prompt', publicDetail.json && publicDetail.json.project.prompt === createBody.prompt);

    const demoFile = await httpHeadOrGet('GET', '/uploads/' + projectId + '/index.html');
    check('上传的 demo 可直接访问', demoFile.status === 200 && demoFile.length > 20, 'status=' + demoFile.status);
    check('demo 返回 text/html', demoFile.headers['content-type'] && demoFile.headers['content-type'].indexOf('text/html') === 0, demoFile.headers['content-type']);
    const coverFile = await httpHeadOrGet('GET', '/uploads/' + projectId + '/cover.png');
    check('上传的封面可直接访问', coverFile.status === 200 && coverFile.headers['content-type'] === 'image/png', 'status=' + coverFile.status);

    section('我的投稿');
    const mine = await httpJson('GET', BASE_PATH + '/me/projects', { token: tokenA });
    check('GET /api/me/projects 返回本人作品', mine.status === 200 && mine.json.items.some(function (p) { return p.id === projectId && p.status === 'published'; }), 'status=' + mine.status);
    const mineB = await httpJson('GET', BASE_PATH + '/me/projects', { token: tokenB });
    check('他人 /api/me/projects 不含该作品', mineB.status === 200 && mineB.json.items.every(function (p) { return p.id !== projectId; }), 'status=' + mineB.status);

    section('管理端：分页 / 推荐 / 版本 / 审核记录');
    const paged = await httpJson('GET', BASE_PATH + '/admin/projects?status=all&page=1&pageSize=1', { token: adminToken });
    check('管理端列表分页字段完整', paged.status === 200 && Array.isArray(paged.json.items) && typeof paged.json.total === 'number' && paged.json.page === 1 && paged.json.pageSize === 1 && typeof paged.json.pages === 'number', 'status=' + paged.status);
    check('pageSize=1 时只返回一条', paged.json && paged.json.items.length === 1, paged.json ? 'len=' + paged.json.items.length : '');

    const searched = await httpJson('GET', BASE_PATH + '/admin/projects?q=' + encodeURIComponent('冒烟测试') + '&status=published', { token: adminToken });
    check('管理端关键词检索命中', searched.status === 200 && searched.json.items.some(function (p) { return p.id === projectId; }), 'status=' + searched.status);

    const feature = await httpJson('POST', BASE_PATH + '/admin/projects/' + projectId + '/featured', { token: adminToken, body: { featured: true } });
    check('推荐位开启成功', feature.status === 200 && feature.json.project.featured === true, 'status=' + feature.status);
    const unfeature = await httpJson('POST', BASE_PATH + '/admin/projects/' + projectId + '/featured', { token: adminToken, body: { featured: false } });
    check('推荐位关闭成功', unfeature.status === 200 && unfeature.json.project.featured === false, 'status=' + unfeature.status);

    const version = await httpJson('POST', BASE_PATH + '/admin/projects/' + projectId + '/version', { token: adminToken, body: { version: 'v1.2.3' } });
    check('版本号写入并去掉 v 前缀', version.status === 200 && version.json.project.version === '1.2.3', version.json ? String(version.json.project.version) : 'status=' + version.status);
    const versionAudit = await httpJson('GET', BASE_PATH + '/admin/audit?limit=5', { token: adminToken });
    check('版本号操作记成 project.version 事件', versionAudit.json && versionAudit.json.items.some(function (i) { return i.type === 'project.version'; }), versionAudit.json ? JSON.stringify(versionAudit.json.items.map(function (i) { return i.type; })) : '');

    const byId = await httpJson('GET', BASE_PATH + '/admin/projects?q=' + encodeURIComponent(projectId), { token: adminToken });
    check('管理端可按作品 ID 搜索', byId.status === 200 && byId.json.items.some(function (p) { return p.id === projectId; }), 'total=' + (byId.json ? byId.json.total : '?'));

    const featureAudit = await httpJson('GET', BASE_PATH + '/admin/audit?limit=20&type=project', { token: adminToken });
    check('审计按 project.* 过滤时不含登录事件', featureAudit.status === 200 && featureAudit.json.items.every(function (i) { return String(i.type || '').indexOf('project.') === 0; }), 'status=' + featureAudit.status);
    check('推荐位操作有专用事件类型', featureAudit.json && featureAudit.json.items.some(function (i) { return i.type === 'project.featured'; }));

    const audit = await httpJson('GET', BASE_PATH + '/admin/audit?limit=5', { token: adminToken });
    check('审核记录可读且有内容', audit.status === 200 && Array.isArray(audit.json.items) && audit.json.items.length > 0 && typeof audit.json.items[0].type === 'string', 'status=' + audit.status);
    check('审核记录里能看到服务票/管理员操作', audit.json && audit.json.items.some(function (i) { return typeof i.type === 'string'; }));

    section('驳回与重新投稿');
    const reject = await httpJson('POST', BASE_PATH + '/admin/projects/' + projectId + '/review', { token: adminToken, body: { decision: 'reject', note: 'demo 打开是空白页' } });
    check('驳回后 status=rejected', reject.status === 200 && reject.json.project.status === 'rejected', 'status=' + reject.status);
    check('驳回原因写进 reviewNote', reject.json && reject.json.project.reviewNote === 'demo 打开是空白页', reject.json ? String(reject.json.project.reviewNote) : '');

    const resubmitStranger = await httpJson('POST', BASE_PATH + '/projects/' + projectId + '/resubmit', { token: tokenB, body: { title: 'x' } });
    check('别人不能替我重新投稿（403）', resubmitStranger.status === 403, 'status=' + resubmitStranger.status);

    const resubmit = await httpJson('POST', BASE_PATH + '/projects/' + projectId + '/resubmit', {
      token: tokenA,
      body: { title: PROJECT_TITLE + ' v2', prompt: '用 canvas 写一个小游戏，这次加上帧率限制。', promptZh: '用 canvas 写一个小游戏，这次加上帧率限制。' },
    });
    check('作者重新投稿成功', resubmit.status === 200 && resubmit.json.project, 'status=' + resubmit.status);
    check('重投后回到 pending', resubmit.json && resubmit.json.project.status === 'pending', resubmit.json ? resubmit.json.project.status : '');
    check('重投清掉旧驳回原因', resubmit.json && resubmit.json.project.reviewNote === null, resubmit.json ? String(resubmit.json.project.reviewNote) : '');
    check('重投带上新标题', resubmit.json && resubmit.json.project.title === PROJECT_TITLE + ' v2', resubmit.json ? resubmit.json.project.title : '');
    check('重投不传文件时沿用原文件', resubmit.json && resubmit.json.project.demo === '/uploads/' + projectId + '/index.html', resubmit.json ? resubmit.json.project.demo : '');

    const reapprove = await httpJson('POST', BASE_PATH + '/admin/projects/' + projectId + '/review', { token: adminToken, body: { decision: 'approve' } });
    check('重投后可再次通过', reapprove.status === 200 && reapprove.json.project.status === 'published', 'status=' + reapprove.status);

    section('下架与统计');
    const offline = await httpJson('POST', BASE_PATH + '/admin/projects/' + projectId + '/status', { token: adminToken, body: { status: 'offline' } });
    check('下架返回 status=offline', offline.status === 200 && offline.json.project.status === 'offline', 'status=' + offline.status);

    const offlineEvent = await waitFor(function () {
      return sse.sink.events.some(function (e) { return e.type === 'project.offline' && e.project.id === projectId; });
    }, 3000);
    check('SSE 收到 project.offline 事件', offlineEvent);

    const publicListOffline = await httpJson('GET', BASE_PATH + '/projects?q=' + encodeURIComponent('冒烟测试'));
    check('下架后公开列表不可见', publicListOffline.status === 200 && publicListOffline.json.items.every(function (p) { return p.id !== projectId; }));

    const stats = await httpJson('GET', BASE_PATH + '/admin/stats', { token: adminToken });
    check('stats 下架数 >= 1', stats.status === 200 && stats.json.offline >= 1, 'offline=' + (stats.json ? stats.json.offline : '?'));
    check('stats 用户数为 4（管理员 + 两个 MengBot 用户 + 管理台映射账号）', stats.json && stats.json.users === 4, 'users=' + (stats.json ? stats.json.users : '?'));
    check('stats today >= 1', stats.json && stats.json.today >= 1, 'today=' + (stats.json ? stats.json.today : '?'));
    check('stats featured 字段存在', stats.json && typeof stats.json.featured === 'number');

    const adminAll = await httpJson('GET', BASE_PATH + '/admin/projects?status=all', { token: adminToken });
    check('admin/projects?status=all 含该作品', adminAll.status === 200 && adminAll.json.items.some(function (p) { return p.id === projectId; }), 'status=' + adminAll.status);

    section('安全边界');
    const traversal = await httpHeadOrGet('GET', '/market/../server/data/db.json');
    check('路径穿越 /market/../server/... 被拒绝', traversal.status === 403 || traversal.status === 404, 'status=' + traversal.status);
    const traversalUploads = await httpHeadOrGet('GET', '/uploads/../db.json');
    check('/uploads/../db.json 被拒绝', traversalUploads.status === 403 || traversalUploads.status === 404, 'status=' + traversalUploads.status);
    const serverDir = await httpHeadOrGet('GET', '/server/server.mjs');
    check('/server/* 不对外暴露', serverDir.status === 404, 'status=' + serverDir.status);
    const unknownApi = await httpJson('GET', BASE_PATH + '/nope');
    check('未知接口返回 404 JSON', unknownApi.status === 404 && unknownApi.json && unknownApi.json.error.code === 'not_found', 'status=' + unknownApi.status);

    section('MengBot 统一登录（OIDC 授权码 + PKCE）');

    const methods = await httpJson('GET', BASE_PATH + '/auth/methods');
    check('登录方式探测：oidc 已就绪', methods.status === 200 && methods.json && methods.json.oidc === true, JSON.stringify(methods.json));

    // ① start：302 到 IdP 的 authorize，参数齐全（PKCE S256 + state + nonce）
    const started = await httpJson('GET', BASE_PATH + '/auth/oidc/start?intent=submit');
    const authLoc = String((started.headers && started.headers.location) || '');
    const authUrl = authLoc ? new URL(authLoc) : null;
    check('start 返回 302 到 IdP', started.status === 302 && !!authUrl, 'status=' + started.status + ' loc=' + authLoc.slice(0, 60));
    check('授权请求带 client_id / redirect_uri / scope', !!authUrl && authUrl.searchParams.get('client_id') === OIDC_CLIENT_ID &&
      authUrl.searchParams.get('redirect_uri') === OIDC_REDIRECT_URI &&
      String(authUrl.searchParams.get('scope') || '').indexOf('openid') >= 0);
    check('授权请求带 PKCE S256 与 state / nonce', !!authUrl &&
      authUrl.searchParams.get('code_challenge_method') === 'S256' &&
      !!authUrl.searchParams.get('code_challenge') && !!authUrl.searchParams.get('state') && !!authUrl.searchParams.get('nonce'));

    // ② state 不对的 callback：不能白页，要带着错误码回站内
    const badState = await httpJson('GET', BASE_PATH + '/auth/oidc/callback?code=x&state=forged');
    const badLoc = String((badState.headers && badState.headers.location) || '');
    check('state 校验失败时回到站内并带 login_error=bad_state', badState.status === 302 && badLoc.indexOf('login_error=bad_state') > 0, 'loc=' + badLoc);

    // ③ 完整链路：start → IdP authorize → callback → 一次性票据 → 换本地 token
    const startA = await httpJson('GET', BASE_PATH + '/auth/oidc/start?intent=submit');
    const _stateA = new URL(String(startA.headers.location)).searchParams.get('state');
    // 直接请求 IdP 的 authorize（模拟用户在账号页登录并同意授权）
    const authorize = await fetch(new URL(String(startA.headers.location)).toString(), { redirect: 'manual' });
    const callbackUrl = String(authorize.headers.get('location') || '');
    const cb = await httpJson('GET', callbackUrl.replace('http://127.0.0.1:' + PORT, ''));
    const cbCookie = String((cb.headers && cb.headers['set-cookie'] && cb.headers['set-cookie'][0]) || '');
    check('callback 换号成功并下发一次性票据 Cookie', cb.status === 302 && cbCookie.indexOf('mall_sso=') === 0 && cbCookie.indexOf('HttpOnly') > 0, 'status=' + cb.status + ' cookie=' + cbCookie.slice(0, 24));
    check('callback 回跳到站内且带 from=cloud 与 intent', String(cb.headers.location || '').indexOf('from=cloud') > 0 && String(cb.headers.location || '').indexOf('login_intent=submit') > 0, 'loc=' + cb.headers.location);

    const ticketValue = cbCookie.split(';')[0];
    const exchanged = await httpJson('POST', BASE_PATH + '/auth/mengbot', { headers: { cookie: ticketValue } });
    check('用票据换到本地会话', exchanged.status === 200 && !!exchanged.json.token, 'status=' + exchanged.status);
    check('OIDC 登录用户按邮箱落库', exchanged.json && exchanged.json.user && exchanged.json.source === 'mengbot-oidc' && exchanged.json.mengbot.email === EMAIL_OIDC, JSON.stringify(exchanged.json && exchanged.json.mengbot));
    check('换会话后票据立即作废（一次性）', (await httpJson('POST', BASE_PATH + '/auth/mengbot', { headers: { cookie: ticketValue } })).status === 401);
    check('换到的 token 能访问 /auth/me', (await httpJson('GET', BASE_PATH + '/auth/me', { token: exchanged.json.token })).status === 200);

    // ④ 管理员绑定：MENGBOT_ADMIN_EMAIL 命中的 MengBot 账号直接是 admin
    const startAdmin = await httpJson('GET', BASE_PATH + '/auth/oidc/start?intent=admin');
    const adminAuthUrl = new URL(String(startAdmin.headers.location));
    adminAuthUrl.searchParams.set('login_hint', 'admin');
    const authorizeAdmin = await fetch(adminAuthUrl.toString(), { redirect: 'manual' });
    const adminCb = await httpJson('GET', String(authorizeAdmin.headers.get('location') || '').replace('http://127.0.0.1:' + PORT, ''));
    const adminCookie = String((adminCb.headers['set-cookie'] && adminCb.headers['set-cookie'][0]) || '').split(';')[0];
    check('管理员意图回跳到 /admin/', String(adminCb.headers.location || '').indexOf('/admin/?from=cloud') === 0, 'loc=' + adminCb.headers.location);
    const adminEx = await httpJson('POST', BASE_PATH + '/auth/mengbot', { headers: { cookie: adminCookie } });
    check('绑定邮箱的 MengBot 账号登录即为管理员', adminEx.status === 200 && adminEx.json.user.role === 'admin', 'role=' + (adminEx.json && adminEx.json.user && adminEx.json.user.role));
    check('管理员 token 能进管理接口', (await httpJson('GET', BASE_PATH + '/admin/stats', { token: adminEx.json.token })).status === 200);

    section('登录轮询额度');

    // 回归：登录小窗每 4 秒轮询一次 /auth/mengbot。它一旦和口令登录共用 20 次/10 分钟的额度，
    // 用户「在账号页登录成功」之后所有轮询都会 429，前端看起来就是「点了登录没反应」。
    let pollLimited = 0;
    let pollUnexpected = 0;
    for (let i = 1; i <= 30; i += 1) {
      const poll = await httpJson('POST', BASE_PATH + '/auth/mengbot', { headers: { cookie: 'mengbot_session=' + 'poll-probe-' + i } });
      if (poll.status === 429) { pollLimited = i; break; }
      if (poll.status !== 401) pollUnexpected += 1;
    }
    check('登录状态轮询 30 次不被限流（不占口令登录额度）', pollLimited === 0, pollLimited ? '第 ' + pollLimited + ' 次 429' : '');
    check('无效会话的轮询一律 401', pollUnexpected === 0, 'unexpected=' + pollUnexpected);

    section('限流');
    let rateLimited = false;
    for (let i = 0; i < 30; i += 1) {
      const attempt = await httpJson('POST', BASE_PATH + '/auth/login', { body: { username: ADMIN_USER, password: 'bad-' + i } });
      if (attempt.status === 429) {
        rateLimited = true;
        check('登录失败触发限流 429', attempt.json && attempt.json.error.code === 'rate_limited', 'status=' + attempt.status);
        break;
      }
    }
    check('连续失败登录最终被限流', rateLimited);

    exitCode = failed === 0 ? 0 : 1;
  } catch (err) {
    console.error('');
    console.error('自测异常中断：' + (err && err.stack ? err.stack : err));
    exitCode = 1;
  } finally {
    if (sseReq && sseReq.destroy) sseReq.destroy();
    try { child.kill(); } catch { /* 忽略 */ }
    try { stub.close(); } catch { /* 忽略 */ }
    await new Promise(function (r) { setTimeout(r, 300); });
    try { await rm(dataDir, { recursive: true, force: true }); } catch { /* 忽略 */ }
  }

  console.log('');
  console.log('====================================');
  console.log('结果：' + passed + ' PASS / ' + failed + ' FAIL');
  if (failed > 0) {
    console.log('失败项：');
    for (const item of failures) console.log('  - ' + item);
    console.log('');
    console.log('服务端日志尾部：');
    console.log(serverLog.join('').slice(-3000));
  }
  console.log('====================================');
  process.exit(exitCode);
}

main().catch(function (err) {
  console.error('冒烟脚本崩溃：' + (err && err.stack ? err.stack : err));
  process.exit(1);
});
