/** Login goes through pay's Cloud flow, then asks once for authorization before returning to the current page. */
const LOGIN_BASE = 'https://pay.mengbot.com.cn/auth/cloud/start?as=user&return=';

// Static site generator: data/*.json -> dist/<region>/ (no framework, no deps).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

import { applyAppOverrides, applyOverrides, filterTeamCatalog, findOverridesFile, hiddenTemplatePaths, readOverrides } from './overrides.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const dataDir = path.join(root, 'data');
const distRoot = path.join(root, 'dist');
const clientFilesDir = path.join(dataDir, 'client-files');
const REGIONS = ['cn', 'global'];

// The admin console's publish state (下架 / 推荐 / 标题摘要改动). The console writes it for the API; this build reads
// the same file so the storefront pages and the client files it publishes agree with the console in one run.
const overridesFile = findOverridesFile([
  path.join(dataDir, 'market-overrides.json'),
  path.join(dataDir, 'overrides.json'),
  '/data/overrides.json',
  '/data/market-overrides.json',
], process.env.MARKET_OVERRIDES_FILE);
const overrides = readOverrides(overridesFile);
// Admin-approved submissions: the console stores these under "added" in the same overrides file. They are real
// storefront rows, so merge them before applyOverrides instead of leaving them only in the admin API.
let addedOverrides = [];
try {
  const raw = overridesFile ? JSON.parse(fs.readFileSync(overridesFile, 'utf8')) : null;
  addedOverrides = raw && Array.isArray(raw.added) ? raw.added : [];
} catch { addedOverrides = []; }

// Cache-bust every build: hash all shipped assets, not just the CSS.
const assetVersion = createHash('sha1')
  .update(['styles.css', 'list.js', 'search.js', 'stats.js'].map(function (f) {
    return fs.readFileSync(path.join(root, 'assets', f));
  }).reduce(function (a, b) { return Buffer.concat([a, b]); }))
  .digest('hex').slice(0, 8);

// Printed in the footer so a page that came from a stale browser cache is obvious at a glance.
const BUILD_STAMP = (function () {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
})();

const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const readJson = (name) => JSON.parse(fs.readFileSync(path.join(dataDir, name), 'utf8'));
const ads = (() => { try { return readJson('ads.json').slots || []; } catch { return []; } })();
const downloads = (() => { try { return readJson('downloads.json'); } catch { return { platforms: [] }; } })();
const railCfg = (() => { try { return readJson('rail.json'); } catch { return { stats: true, hot: true, ads: true }; } })();

const KIND = {
  skill: { title: '技能', section: 'skills', blurb: '可复用的做事方法，复制进技能库即可用' },
  app:   { title: '应用', section: 'connectors/app', blurb: '第三方 SaaS 连接器，走 OAuth 授权' },
  mcp:   { title: 'MCP', section: 'connectors/mcp', blurb: '协议级工具服务，本地命令或远端地址' },
  team:  { title: '团队模板', section: 'teams', blurb: '一组员工、房间与依赖，一键导入' },
  workflow: { title: '工作流模板', section: 'workflows', blurb: '多角色协作的现成工作流，一键装进 MengBot' },
  staff: { title: '员工模板', section: 'staff', blurb: '单个员工包，一键装进 MengBot' },
};
// Workflows lead everywhere: they are the "ready to run a team" shelf this build prioritizes.
const ORDER = ['workflow', 'team', 'staff', 'app', 'mcp', 'skill'];
const HOME_ORDER = ['workflow', 'team', 'staff', 'app', 'mcp', 'skill'];
let BASE = '';
const withBase = (p) => BASE + p;
const slugOf = (item) => String(item.id).replace(/[/]/g, '~');
const urlOf = (item) => withBase('/' + KIND[item.kind].section + '/' + slugOf(item) + '.html');
const statsKey = (item) => item.kind + ':' + item.id;

const CAT_LABELS = {
  'productivity': '效率', 'files': '文件', 'developer-tools': '开发工具',
  'search': '搜索', 'Search': '搜索', 'finance': '金融', 'browser-automation': '浏览器自动化',
  'location-services': '位置服务', 'entertainment-and-media': '影音娱乐', 'travel-and-transportation': '出行',
  'calendar-management': '日程', 'knowledge-and-memory': '知识记忆', 'other': '其他',
  'Trading': '交易', 'Content': '内容', 'Automation': '自动化', 'Operations': '运营',
  '开发者工具': '开发工具', '搜索与信息检索': '搜索', '腾讯产品MCP': '腾讯官方', '数据库与文件': '数据库与文件', '文档工具': '文档工具',
  'communication': '社交聊天', '社交媒体': '社交聊天', '沟通': '社交聊天', '社交': '社交聊天',
};
const catLabel = (c) => CAT_LABELS[c] || c;

// The asset sections live in the quick-nav pills above the list; the header only carries
// the site-level links (home / community / about) so the same switch is not drawn twice.
const NAV = [
  { href: '/', label: '首页', key: 'home' },
  { href: 'https://www.mengbot.com.cn/', label: '官网', key: 'official', external: true },
  { href: 'https://prompt.mengbot.com.cn/', label: '开箱商城', key: 'prompts', external: true },
  { href: '/sponsor.html', label: '交流群', key: 'sponsor' },
  { href: '/docs/', label: '文档', key: 'docs' },
  { href: '/about.html', label: '关于', key: 'about' },
];

function header(active, region) {
  const links = NAV.map(function (n) {
    const cls = n.key === active ? ' class="on"' : '';
    const href = n.external ? n.href : withBase(n.href);
    const attrs = n.external ? ' target="_blank" rel="noopener"' : '';
    return '<a href="' + href + '"' + cls + attrs + '>' + n.label + '</a>';
  }).join('');
  // The bar spans the window; what is in it lines up with the page's centered content column (.shell).
  return '<header class="site-header"><div class="header-wrap">' +
    '<a class="brand" href="' + withBase('/') + '"><img class="brand-icon" src="/assets/app-icon.svg" alt="MengBot" width="30" height="30" /><span class="brand-name">MengBot <em>资产中枢</em></span></a>' +
    '<nav class="nav">' + links + '</nav>' +
    '<span class="header-note">' + (region === 'cn' ? 'CN · 国内版' : 'GLOBAL · 国际版') + '</span>' +
    // 登录/投稿放顶栏右侧：它们是全站动作，不属于分类导航。
    '<div class="header-act">' +
      '<button class="hbtn theme" type="button" data-theme-toggle aria-label="切换皮肤">皮肤</button>' +
      '<a class="hbtn" data-login href="' + LOGIN_BASE + '" target="_blank" rel="noopener">登录</a>' +
      '<div class="account-menu" data-account-menu hidden>' +
        '<button type="button" class="account-trigger" data-account-toggle aria-haspopup="menu" aria-expanded="false">' +
          '<span class="account-avatar" data-account-avatar></span>' +
          '<span class="account-name" data-account-name></span>' +
          '<span class="account-caret" aria-hidden="true">⌄</span>' +
        '</button>' +
        '<div class="account-pop" data-account-pop role="menu" hidden>' +
          '<div class="account-pop-head"><span class="account-avatar lg" data-account-avatar></span><div class="account-pop-id"><b data-account-name></b><span data-account-email></span></div></div>' +
          '<a class="account-link" href="https://cloud.mengbot.com.cn/account" target="_blank" rel="noopener">账号设置 ↗</a>' +
          '<button class="account-logout" type="button" data-logout>退出登录</button>' +
        '</div>' +
      '</div>' +
      '<a class="hbtn go" href="' + withBase('/submit/') + '">投稿</a>' +
    '</div>' +
    '</div></header>';
}

function footer(region, counts) {
  const n = counts || {};
  return '<footer class="site-footer"><div class="wrap"><div class="rows">' +
    '<span class="mono">MENGBOT MARKET · ' + (region === 'cn' ? 'CN' : 'GLOBAL') + '</span>' +
    '<span class="mono">构建 ' + BUILD_STAMP + '</span>' +
    '<span>技能 ' + (n.skill || 0) + ' · 应用 ' + (n.app || 0) + ' · MCP ' + (n.mcp || 0) + ' · 团队 ' + (n.team || 0) + ' · 工作流 ' + (n.workflow || 0) + ' · 员工 ' + (n.staff || 0) + '</span>' +
    '<a href="' + withBase('/about.html') + '">来源与许可</a>' +
    '<a href="' + withBase('/search.html') + '">搜索</a>' +
    '<a href="' + withBase('/docs/') + '">文档</a>' +
    '<a href="' + withBase('/sponsor.html') + '">赞助与交流群</a>' +
    '<span>只公开摘要；安装物在客户端内经鉴权获取</span>' +
    '</div></div></footer>';
}

function layout(opts) {
  return '<!doctype html><html lang="zh-CN" data-theme="enterprise"><head>' +
    '<script>try{if(localStorage.getItem("mb.market.theme")==="classic")document.documentElement.dataset.theme="classic"}catch(e){}</script>' +
    '<meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />' +
    '<title>' + esc(opts.title) + ' · MengBot 资产中枢</title>' +
    '<meta name="description" content="' + esc(opts.description || '') + '" />' +
    '<link rel="stylesheet" href="' + withBase('/assets/styles.css?v=' + assetVersion) + '" />' +
    '<link rel="icon" type="image/png" sizes="32x32" href="' + withBase('/assets/favicon-32.png') + '" />' +
    '<link rel="icon" type="image/png" sizes="64x64" href="' + withBase('/assets/favicon-64.png') + '" />' +
    '<link rel="apple-touch-icon" sizes="180x180" href="' + withBase('/assets/favicon-180.png') + '" />' +
    '<link rel="alternate" hreflang="zh-CN" href="https://market.mengbot.com.cn/" />' +
    '<link rel="alternate" hreflang="en" href="https://market.mengbot.com.cn/intl/" />' +
    '<link rel="alternate" hreflang="x-default" href="https://market.mengbot.com.cn/" />' +
    '<script defer src="https://analytics.mengbot.com.cn/script.js" data-website-id="3d778cd9-71f2-44c4-a2c8-0fa4fb04d3a3"></script>' +
    '</head><body>' +
    header(opts.active || '', opts.region) +
    // Every page carries these three actions: a page that hides the header (or a narrow window) still has them.
    '<div class="page-actions" aria-label="快捷操作">' +
      '<a class="pa-btn go" href="' + withBase('/submit/') + '">投稿</a>' +
      '<a class="pa-btn" data-login href="' + LOGIN_BASE + '" target="_blank" rel="noopener">登录</a>' +
      '<button class="pa-btn" type="button" data-theme-toggle aria-label="切换皮肤">切换皮肤</button>' +
    '</div>' +
    '<main class="shell' + (opts.noLeft || !opts.left ? ' no-left' : '') + '">' +
    ((opts.left || opts.right) ? '<div class="side">' + (opts.left || '') + (opts.right || '') + '</div>' : '') +
    '<div class="center">' + opts.center + '</div>' +
    '</main>' +
    footer(opts.region, opts.counts) +
    '<script src="' + withBase('/assets/stats.js?v=' + assetVersion) + '"></script>' +
    '<script src="' + withBase('/assets/copy.js?v=' + assetVersion) + '"></script>' +
    '<script src="' + withBase('/assets/app-link.js?v=' + assetVersion) + '"></script>' +
    // 右下角弹窗广告：后台「广告配置 → 商城」开的广告由这一小段拉取并渲染；接口不可用就当没有。
    '<script>(function(){var API=(window.MARKET_API||"https://pay.mengbot.com.cn/api").replace(/\\/$/,"");' +
    'fetch(API+"/public/ads?surface=market",{credentials:"omit"}).then(function(r){return r.ok?r.json():null}).then(function(d){' +
    'var ad=d&&d.ad;if(!ad||!ad.enabled||(!ad.title&&!ad.body))return;if(sessionStorage.getItem("mb.market.ad")==="1")return;' +
    'setTimeout(function(){var b=document.createElement("aside");b.className="corner-ad";b.setAttribute("role","complementary");' +
    'var h=document.createElement("strong");h.className="corner-ad-title";h.textContent=String(ad.title||"");b.appendChild(h);' +
    'var x=document.createElement("button");x.type="button";x.className="corner-ad-close";x.setAttribute("aria-label","关闭");x.textContent="✕";' +
    'x.addEventListener("click",function(){sessionStorage.setItem("mb.market.ad","1");b.remove()});b.appendChild(x);' +
    'if(ad.imageUrl){var i=document.createElement("img");i.className="corner-ad-image";i.src=ad.imageUrl;i.alt="";i.loading="lazy";b.appendChild(i)}' +
    'if(ad.body){var p=document.createElement("p");p.className="corner-ad-body";p.textContent=ad.body;b.appendChild(p)}' +
    'if(ad.linkUrl){var a=document.createElement("a");a.className="corner-ad-link";a.href=ad.linkUrl;a.target="_blank";a.rel="noopener";' +
    'a.textContent=ad.buttonLabel||"去看看";b.appendChild(a)}document.body.appendChild(b)},Math.min(60,Math.max(0,Number(ad.delaySeconds)||0))*1000)' +
    '}).catch(function(){})})();</script>' +
    '<script>(function(){var b=document.querySelector("[data-cat-more]");if(!b)return;var t=b.closest(".cat-tags");b.addEventListener("click",function(){t.classList.toggle("open");var open=t.classList.contains("open");b.textContent=open?"收起":"更多 "+(t.querySelectorAll(".tag.extra").length)+" 个 +";});})();</script>' +
    '<script>(function(){function label(){var classic=document.documentElement.dataset.theme==="classic";document.querySelectorAll("[data-theme-toggle]").forEach(function(b){b.textContent=classic?"企业皮肤":"经典皮肤";b.title=classic?"切换到企业级皮肤":"切换到经典皮肤";});}document.querySelectorAll("[data-theme-toggle]").forEach(function(b){b.addEventListener("click",function(){var next=document.documentElement.dataset.theme==="classic"?"enterprise":"classic";document.documentElement.dataset.theme=next;try{localStorage.setItem("mb.market.theme",next)}catch(e){}label();});});label();})();</script>' +
    '<script>(function(){var base="' + LOGIN_BASE + '";document.querySelectorAll("[data-login]").forEach(function(a){a.href=base+encodeURIComponent(location.href);});})();</script>' +
    '<script>(function(){fetch("/api/auth/me",{credentials:"same-origin",cache:"no-store"}).then(function(r){return r.ok?r.json():null}).then(function(j){' +
      'if(!j||!j.user)return;var u=j.user,name=u.name||u.email.split("@")[0],email=u.email||"";' +
      'function fill(menu){menu.hidden=false;menu.querySelectorAll("[data-account-name]").forEach(function(n){n.textContent=name;});' +
      'menu.querySelectorAll("[data-account-email]").forEach(function(n){n.textContent=email;});' +
      'menu.querySelectorAll("[data-account-avatar]").forEach(function(a){a.textContent="";' +
      'if(u.avatarUrl){var img=document.createElement("img");img.src=u.avatarUrl;img.alt="";img.loading="lazy";a.appendChild(img);}else{a.textContent=(name||"?").slice(0,1).toUpperCase();}});' +
      'var t=menu.querySelector("[data-account-toggle]"),p=menu.querySelector("[data-account-pop]");' +
      'if(t&&p)t.addEventListener("click",function(e){e.stopPropagation();var open=p.hidden;p.hidden=!open;t.setAttribute("aria-expanded",String(open));});}' +
      'document.querySelectorAll("[data-account-menu]").forEach(fill);' +
      'document.querySelectorAll("[data-login]").forEach(function(a){a.remove();});' +
      'document.querySelectorAll("[data-auth-user]").forEach(function(n){n.textContent="当前账号："+email;});' +
      'document.addEventListener("click",function(){document.querySelectorAll("[data-account-pop]").forEach(function(p){p.hidden=true;});document.querySelectorAll("[data-account-toggle]").forEach(function(t){t.setAttribute("aria-expanded","false");});});' +
      'document.addEventListener("keydown",function(e){if(e.key==="Escape")document.querySelectorAll("[data-account-pop]").forEach(function(p){p.hidden=true;});});' +
      'document.querySelectorAll("[data-logout]").forEach(function(b){b.addEventListener("click",function(e){e.stopPropagation();b.disabled=true;fetch("/api/auth/logout",{method:"POST",credentials:"same-origin"}).then(function(){location.reload();}).catch(function(){b.disabled=false;});});});' +
      '}).catch(function(){});})();</script>' +
    '</body></html>';
}

// Only the category filters live in the left rail now: the asset types are the quick-nav
// pills, so the rail is empty (not rendered) when a shelf has no categories yet.
function leftRail(items) {
  const groups = {};
  items.forEach(function (x) {
    const list = (x.categories && x.categories.length ? x.categories : [x.category || '']).filter(Boolean);
    list.forEach(function (c) {
      if (!c || c === KIND[x.kind].title) return;
      const label = catLabel(c);
      if (!groups[label]) groups[label] = { cats: [], n: 0 };
      if (groups[label].cats.indexOf(c) < 0) groups[label].cats.push(c);
      groups[label].n += 1;
    });
  });
  const catList = Object.keys(groups).sort(function (a, b) { return groups[b].n - groups[a].n; }).slice(0, 14);
  const catTags = catList.map(function (label, idx) {
    const extra = idx >= 8 ? ' extra' : '';
    return '<button class="tag orange' + extra + '" type="button" data-cat="' + esc(groups[label].cats.join('|')) + '">' + esc(label) + '</button>';
  }).join('') + (catList.length > 8 ? '<button class="tag cat-more" type="button" data-cat-more>更多 ' + (catList.length - 8) + ' 个 +</button>' : '');
  if (!catTags) return '';
  return '<aside class="rail left">' +
    '<div><h4>分类</h4><div class="tags cat-tags">' + catTags + '</div></div>' +
    '</aside>';
}

// Filled by assets/stats.js from GET /api/v1/market/overview (the cloud API proxies Umami): pageviews for
// all time and for today, plus the visitors active in the last few minutes.
function sitePanel() {
  return '<div class="site-stats">' +
    '<div class="ss-row"><span>历史访问量</span><b data-site="total">—</b></div>' +
    '<div class="ss-row"><span>今日访问量</span><b data-site="today">—</b></div>' +
    '<div class="ss-row"><span><i class="ss-dot" aria-hidden="true"></i>在线人数</span><b data-site="online">—</b></div>' +
    '<div class="ss-note">历史 / 今日为页面浏览量，在线为最近 10 分钟有访问的访客 · 打开页面时读取，刷新即更新</div>' +
    '</div>';
}

function rightRail(items) {
  const hot = items.slice().sort(function (a, b) {
    return ((b.extra && b.extra.views) || 0) - ((a.extra && a.extra.views) || 0);
  }).slice(0, 6);
  const hotList = hot.map(function (x, i) {
    return '<a href="' + urlOf(x) + '"><span class="n">0' + (i + 1) + '</span><span>' + esc(x.title) + '</span></a>';
  }).join('');
  const railAds = ads.filter(function (a) { return a.placement === 'rail' && a.enabled !== false; }).map(function (a, i) {
    return '<a class="ad' + (i === 0 ? ' tall' : '') + '" href="' + esc(a.href || '#') + '">' +
      '<span class="ad-label">AD · ' + esc(a.size || '') + '</span>' +
      (a.image ? '<img class="ad-img" src="' + esc(a.image) + '" alt="" loading="lazy" />' : '') +
      '<strong>' + esc(a.title || '') + '</strong>' +
      '<span>' + (a.body || '') + '</span>' +
      (a.cta ? '<span class="ad-cta">' + esc(a.cta) + '</span>' : '') +
      '</a>';
  }).join('');
  return '<aside class="rail right">' +
    (railCfg.stats !== false ? '<div><h4>站点数据</h4>' + sitePanel() + '</div>' : '') +
    (railCfg.ads !== false ? '<div><h4>广告位</h4><div class="ads">' + railAds + '</div></div>' : '') +
    (railCfg.hot !== false ? '<div><h4>热门</h4><div class="hot">' + hotList + '</div></div>' : '') +
    '</aside>';
}

function bannerAd() {
  const slot = ads.filter(function (a) { return a.placement === 'banner' && a.enabled !== false; })[0];
  if (!slot) return '';
  return '<a class="ad banner" href="' + esc(slot.href || '#') + '">' +
    '<span class="ad-label">AD · ' + esc(slot.size || '') + '</span>' +
    (slot.image ? '<img class="ad-img" src="' + esc(slot.image) + '" alt="" loading="lazy" />' : '') +
    '<div class="ad-copy"><strong>' + esc(slot.title || '') + '</strong><span>' + (slot.body || '') + '</span></div>' +
    (slot.cta ? '<span class="ad-cta">' + esc(slot.cta) + '</span>' : '') +
    '</a>';
}

function avatarsHtml(list, max) {
  const shown = list.slice(0, max || 5);
  const rest = list.length - shown.length;
  return '<span class="team-avatars">' + shown.map(function (m) {
    const inner = m.avatar ? '<img src="' + esc(m.avatar) + '" alt="" loading="lazy" />' : esc(m.emoji || '👤');
    return '<span class="tavatar" style="background:' + esc(m.color || '#6d4aff') + '" title="' + esc(m.name || '') + '">' + inner + '</span>';
  }).join('') + (rest > 0 ? '<span class="tavatar more">+' + rest + '</span>' : '') + '</span>';
}

function iconHtml(item, size) {
  const avatar = item.extra && item.extra.avatar;
  if (avatar) return '<span class="ico ' + (size || '') + ' avatar"><img src="' + esc(avatar) + '" alt="" loading="lazy" /></span>';
  const emoji = item.extra && item.extra.emoji;
  const color = item.extra && item.extra.color;
  if (emoji) return '<span class="ico ' + (size || '') + ' emoji"' + (color ? ' style="background:' + esc(color) + ';border-color:transparent"' : '') + '>' + esc(emoji) + '</span>';
  if (item.icon) return '<span class="ico ' + (size || '') + '"><img src="' + esc(item.icon) + '" alt="" loading="lazy" /></span>';
  const ch = String(item.title || '?').trim().slice(0, 1) || '?';
  return '<span class="ico ' + (size || '') + ' mono">' + esc(ch) + '</span>';
}

function chips(item) {
  const out = [];
  if ((item.kind === 'team' || item.kind === 'workflow') && item.extra) out.push('<span class="chip">' + item.extra.members + ' 人</span>');
  if (item.kind === 'mcp' && item.extra && item.extra.publisher) out.push('<span class="chip">' + esc(item.extra.publisher) + '</span>');
  if (item.kind === 'app' && item.extra && item.extra.status) out.push('<span class="chip soon">' + esc(item.extra.status) + '</span>');
  if (item.extra && item.extra.installUrl) out.push('<span class="chip chip-installable">可一键安装</span>');
  if (item.regions && item.regions.indexOf('cn') >= 0) out.push('<span class="chip chip-cn">国内可用</span>');
  if (item.tags && item.tags.length) out.push('<span class="chip">' + esc(item.tags.slice(0, 1)[0]) + '</span>');
  return out.join('');
}

function card(item) {
  const search = (item.title + ' ' + item.summary + ' ' + (item.tags || []).join(' ')).toLowerCase().replace(/"/g, '&quot;');
  return '<a class="card" href="' + urlOf(item) + '" data-kind="' + item.kind + '" data-cat="' + esc((item.categories && item.categories.length ? item.categories : [item.category || '']).filter(Boolean).join('|')) + '" data-published="' + esc(item.published || '') + '" data-search="' + search + '" data-stats-key="' + esc(statsKey(item)) + '">' +
    ((item.kind === 'team' || item.kind === 'workflow') && item.extra && item.extra.membersList && item.extra.membersList.length
      ? '<div class="card-avatars">' + avatarsHtml(item.extra.membersList) + '</div><h3>' + esc(item.title) + '</h3>'
      : '<div class="card-head">' + iconHtml(item) + '<h3>' + esc(item.title) + '</h3></div>') +
    '<p>' + esc(item.summary) + '</p>' +
    '<div class="by">' + esc((item.author && item.author.name) || '匿名') + '</div>' +
    '<div class="meta">' + chips(item) + '</div>' +
    '<div class="stats-line"><span class="st"><i>👍</i><b data-stat="likes">0</b></span><span class="st"><i>👁</i><b data-stat="views">0</b></span><span class="st pub"><i>📅</i>' + esc(item.published || '') + '</span></div>' +
    '</a>';
}

const PAGER_SCRIPT = '<script src="' + withBase('/assets/list.js?v=' + assetVersion) + '"></script>';

// The type switch carries the counts so the storefront's size is visible without opening each shelf.
function quickNav(active, counts) {
  const n = counts || {};
  const tabs = [
    ['全部', '/browse/', 'browse', n.total],
    ['工作流模板', '/workflows/', 'workflows', n.workflow],
    ['团队模板', '/teams/', 'teams', n.team],
    ['员工模板', '/staff/', 'staff', n.staff],
    ['应用', '/connectors/app/', 'app', n.app],
    ['MCP', '/connectors/mcp/', 'mcp', n.mcp],
    ['技能', '/skills/', 'skills', n.skill],
  ];
  return '<nav class="quicknav" aria-label="资产分类">' + tabs.map(function (tab) {
    const num = typeof tab[3] === 'number' ? '<b>' + tab[3] + '</b>' : '';
    return '<a class="qn' + (tab[2] === active ? ' on' : '') + '" href="' + withBase(tab[1]) + '">' + tab[0] + num + '</a>';
  }).join('') + '</nav>';
}


// 投稿：作者在这里提交条目，管理端审核通过后才上架。
// 表单直接 POST 到 /api/market/submit（market 的 Caddy 把 /api/* 反代到 pay），不引入框架。
function submitPage(region, counts) {
  const kinds = [
    ['skills', '技能'], ['apps', '应用'], ['mcp', 'MCP'],
    ['teams', '团队模板'], ['workflows', '工作流模板'], ['staff', '员工模板'],
  ];
  const center = quickNav('', {}) +
    '<div class="page-head"><h1>投稿</h1><p>投稿必须登录 MengBot 账号。不同类型填写不同必填项，审核通过后才会出现在商城里。</p>' +
      '<p style="font-size:13px;color:var(--ink-3)">Agent / 脚本投稿走 API：<a href="' + withBase('/docs/') + '">看接口文档与可粘贴的提示词</a>。</p></div>' +
    '<div class="sub-gate" id="subGate" hidden><span class="sub-gate-kicker">SIGN IN REQUIRED</span><h2>投稿需要登录</h2>' +
      '<p>登录后提交会自动带上你的账号，审核结果也能在账号里看到。</p>' +
      '<a class="btn" id="subLogin" href="' + LOGIN_BASE + '" target="_blank" rel="noopener">登录后投稿</a></div>' +
    '<form id="subForm" class="subform" autocomplete="off" hidden>' +
      '<div class="sf-grid">' +
        '<label class="sf-field"><span>类型 *</span><select id="sfType" required>' +
          kinds.map(function (k) { return '<option value="' + k[0] + '">' + k[1] + '</option>'; }).join('') +
        '</select></label>' +
        '<label class="sf-field"><span>条目 ID *</span><input id="sfId" required maxlength="80" pattern="[A-Za-z0-9][A-Za-z0-9._-]*" placeholder="例如：daily-standup（上架唯一标识）" /></label>' +
      '</div>' +
      '<label class="sf-field"><span>标题 *</span><input id="sfTitle" required minlength="2" maxlength="120" placeholder="例如：老子 / 每日站会汇总" /></label>' +
      '<p class="sf-dup" id="sfDup" role="status"></p>' +
      '<div class="sf-grid">' +
        '<label class="sf-field"><span>分类 *</span><input id="sfCategory" required maxlength="40" placeholder="例如：运营 / 开发工具" /></label>' +
        '<label class="sf-field"><span>标签</span><input id="sfTags" maxlength="120" placeholder="逗号分隔，最多 12 个" /></label>' +
      '</div>' +
      '<label class="sf-field"><span>一句话摘要 *</span><textarea id="sfSummary" required minlength="10" maxlength="600" rows="3" placeholder="它会替人做什么？至少 10 个字。"></textarea></label>' +
      '<label class="sf-field"><span>详细说明 *</span><textarea id="sfDetail" required minlength="20" maxlength="4000" rows="5" placeholder="安装方式、适用场景、依赖、注意事项，至少 20 个字。"></textarea></label>' +
      '<div class="sf-when" data-when="skills"><label class="sf-field"><span>技能入口 / 文件路径 *</span><input id="sfEntry" maxlength="300" placeholder="例如：skills/daily-standup/SKILL.md 或入口命令" /></label></div>' +
      '<div class="sf-when" data-when="apps"><label class="sf-field"><span>官网 / 应用主页 *</span><input id="sfHomepage" maxlength="300" placeholder="https://..." /></label></div>' +
      '<div class="sf-when" data-when="mcp"><label class="sf-field"><span>MCP 服务地址或启动命令 *</span><input id="sfEndpoint" maxlength="300" placeholder="例如：npx -y @scope/server 或 https://..." /></label></div>' +
      '<div class="sf-when" data-when="teams"><label class="sf-field"><span>成员 / 角色 *</span><input id="sfMembers" maxlength="500" placeholder="逗号分隔，至少 2 个，例如：负责人, 研究员, 写手" /></label></div>' +
      '<div class="sf-when" data-when="workflows"><label class="sf-field"><span>工作流步骤 *</span><textarea id="sfSteps" maxlength="2000" rows="4" placeholder="每行一步，至少 2 步。"></textarea></label></div>' +
      '<div class="sf-when" data-when="staff">' +
        '<label class="sf-field"><span>岗位定位 *</span><input id="sfPosition" maxlength="200" placeholder="例如：系统与减法顾问" /></label>' +
        '<label class="sf-field"><span>提示词正文 *</span><textarea id="sfPrompt" maxlength="60000" rows="8" placeholder="这个员工的工作方法、判断框架与输出要求。可直接粘贴来源 SKILL.md 正文。"></textarea></label>' +
        '<div class="sf-grid">' +
          '<label class="sf-field"><span>来源仓库 *</span><input id="sfRepo" maxlength="200" placeholder="例如：nuwa-skills/laozi-skill" /></label>' +
          '<label class="sf-field"><span>质量标注</span><select id="sfQuality"><option value="unscored">未评分</option><option value="A">A级</option></select></label>' +
          '<label class="sf-field"><span>评分 / 备注（可选）</span><input id="sfQualityNote" maxlength="40" placeholder="如 A级 96；留空按所选标注" /></label>' +
        '</div>' +
      '</div>' +
      '<label class="sf-field"><span>来源 / 安装链接</span><input id="sfUrl" type="url" maxlength="300" placeholder="可选，https://..." /></label>' +
      '<label class="sf-field"><span>资产文件（可选，≤4 MB；员工模板不传也会用提示词正文生成安装包）</span><input id="sfFile" type="file" accept=".md,.zip,.json,.yaml,.yml,.txt,.png,.jpg,.jpeg,.webp,.svg" /></label>' +
      '<p id="sfMsg" class="sf-msg" role="status"></p>' +
      '<button class="sf-go" type="submit">提交审核</button>' +
      '<button class="sf-go" type="button" id="sfDraft" style="margin-left:10px;background:#2a3342">保存草稿</button>' +
    '</form>' +
    '<p class="sf-note">登录后提交会自动带上你的账号；审核通过后才会出现在商城里。<b data-auth-user></b></p>' +
    '<script>(function(){' +
      'var base="' + LOGIN_BASE + '",login=document.getElementById("subLogin");if(login)login.href=base+encodeURIComponent(location.href);' +
      'var form=document.getElementById("subForm"),gate=document.getElementById("subGate"),msg=document.getElementById("sfMsg"),dup=document.getElementById("sfDup"),type=document.getElementById("sfType");' +
      'function v(id){var e=document.getElementById(id);return e?String(e.value||"").trim():"";}' +
      'function fresh(){var t=type.value;document.querySelectorAll("[data-when]").forEach(function(b){var on=b.getAttribute("data-when")===t;b.hidden=!on;b.querySelectorAll("input,textarea").forEach(function(i){i.required=on;});});}' +
      'type.addEventListener("change",fresh);fresh();' +
      'function setMsg(text,ok){msg.textContent=text;msg.className="sf-msg"+(ok?" ok":text?" bad":"");}' +
      'function checkTitle(){var t=v("sfTitle");if(t.length<2){dup.textContent="";dup.className="sf-dup";return Promise.resolve(false);}return fetch("/api/market/submissions/check?title="+encodeURIComponent(t)).then(function(r){return r.json()}).then(function(j){if(j&&j.taken){dup.textContent="标题已被使用，请换一个："+(j.matches||[]).slice(0,2).join(" / ");dup.className="sf-dup bad";return true;}dup.textContent="标题可用";dup.className="sf-dup ok";return false;}).catch(function(){return false;});}' +
      'document.getElementById("sfTitle").addEventListener("blur",checkTitle);' +
      'fetch("/api/auth/me",{credentials:"same-origin",cache:"no-store"}).then(function(r){return r.ok?r.json():null}).then(function(j){if(!j||!j.user){gate.hidden=false;form.hidden=true;return;}gate.hidden=true;form.hidden=false;document.querySelectorAll("[data-auth-user]").forEach(function(n){n.textContent="当前账号："+j.user.email;});}).catch(function(){gate.hidden=false;form.hidden=true;});' +
      'function buildPayload(t){var payload={id:v("sfId"),category:v("sfCategory"),detail:v("sfDetail"),tags:v("sfTags").split(/[,，]/).map(function(x){return x.trim()}).filter(Boolean).slice(0,12)};' +
        'if(t==="skills")payload.path=v("sfEntry");if(t==="apps")payload.homepage=v("sfHomepage");if(t==="mcp")payload.endpoint=v("sfEndpoint");' +
        'if(t==="teams")payload.members=v("sfMembers").split(/[,，、]/).map(function(x){return x.trim()}).filter(Boolean);' +
        'if(t==="workflows")payload.steps=v("sfSteps").split(/\\n+/).map(function(x){return x.trim()}).filter(Boolean);' +
        'if(t==="staff"){payload.role=v("sfPosition");payload.position=v("sfPosition");payload.prompt=v("sfPrompt");payload.sourceRepo=v("sfRepo");payload.sourceKey=v("sfRepo");var q=v("sfQuality")==="A"?"A":"unscored";payload.quality=q;payload.qualityNote=v("sfQualityNote")||(q==="A"?"A级":"未评分");}' +
        'if(v("sfUrl"))payload.sourceUrl=v("sfUrl");return payload;}' +
      'function draftProblem(){if(v("sfTitle").length<2)return "标题至少 2 个字。";if(!v("sfId"))return "请填写条目 ID。";if(!v("sfCategory"))return "请填写分类。";return "";}' +
      'async function send(status){var t=type.value;if(status==="pending"){if(!form.reportValidity())return;var taken=await checkTitle();if(taken)return;}else{var problem=draftProblem();if(problem)return setMsg(problem,false);}' +
        'var payload=buildPayload(t);if(!payload.id||!payload.category)return setMsg("请填写条目 ID 和分类。",false);' +
        'var file=document.getElementById("sfFile").files[0],files;' +
        'if(file){if(file.size>4*1024*1024)return setMsg("单个文件不能超过 4 MB。",false);var data=await new Promise(function(resolve,reject){var fr=new FileReader();fr.onload=function(){resolve(String(fr.result||""))};fr.onerror=function(){reject(new Error("读取文件失败"))};fr.readAsDataURL(file)}).catch(function(){return ""});if(!data)return setMsg("读取文件失败。",false);files=[{name:file.name,type:file.type||"application/octet-stream",data:data}];}' +
        'setMsg(status==="draft"?"保存中…":"提交中…",true);' +
        'try{var r=await fetch("/api/market/submit",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({type:t,title:v("sfTitle"),summary:v("sfSummary"),status:status,payload:payload,files:files})});var j=await r.json();' +
          'if(r.status===401){gate.hidden=false;form.hidden=true;return setMsg("请先登录后再投稿。",false);}if(!r.ok)throw new Error(j.error||("HTTP "+r.status));' +
          'if(j.duplicate){setMsg("同来源已有投稿，编号 "+j.id+"（"+j.status+"），未重复创建。",true);return;}' +
          'setMsg((status==="draft"?"草稿已保存":"已提交审核")+"，编号 "+j.id+"。",true);' +
          'if(status==="pending"){form.reset();fresh();dup.textContent="";}' +
        '}catch(err){setMsg("提交失败："+err.message,false);}}' +
      'form.addEventListener("submit",function(e){e.preventDefault();send("pending");});' +
      'document.getElementById("sfDraft").addEventListener("click",function(){send("draft");});' +
    '})();</script>';
  return layout({
    title: '投稿', description: '向 MengBot 商城提交你的条目', region: region,
    center: center, active: '', noLeft: true, right: '', counts: counts || {},
  });
}

// 给 Agent 直接粘贴/拉取的投稿提示词。文档页展示同一份，另存成 /docs/agent-prompt.md 供脚本读取。
function agentSubmitPrompt() {
  return [
    '你是「商城接入 Agent」。目标：把给定的条目按 MengBot 商城的投稿 API 提交审核，并逐条回报结果。你只投稿，不审核、不上架。',
    '',
    '【环境】',
    '- 商城 API：https://market.mengbot.com.cn',
    '- 令牌：从环境变量 MB_MARKET_TOKEN 读取（mbt_ 开头）。不要打印、不要写入文件或日志、不要发到聊天。',
    '- 每个请求带：Authorization: Bearer $MB_MARKET_TOKEN 和 Content-Type: application/json。',
    '',
    '【先读文档】',
    'https://market.mengbot.com.cn/docs/',
    '',
    '【接口】',
    '1. 标题查重：GET /api/market/submissions/check?title=<标题>',
    '2. 投稿：POST /api/market/submit',
    '3. 改稿：PATCH /api/market/submissions/<id>',
    '4. 草稿送审：POST /api/market/submissions/<id>/submit',
    '5. 我的投稿：GET /api/market/my-submissions',
    '',
    '【每条必填】',
    'type, title, summary（≥10 字）, payload.id, payload.category, payload.detail（≥20 字）。',
    '按类型补充：skills→payload.path；apps→payload.homepage；mcp→payload.endpoint；',
    'teams→payload.members（≥2 个）；workflows→payload.steps（≥2 步）；',
    'staff→payload.role + payload.prompt（≤80000 字）。',
    '员工模板另填 payload.sourceRepo 或 payload.sourceKey 作为幂等键；',
    'payload.quality 只能是 "A"（来源有可核对评分时）或 "unscored"，不得虚标。',
    '',
    '【流程】',
    '1. 读输入清单。每条包含：type / title / summary / category / 岗位定位 / 提示词正文 / 来源仓库 / 标签 / 质量标注。',
    '2. 逐条校验必填项。缺字段就跳过并记录原因，不要编内容、不要空占位。',
    '3. 调标题查重。taken=true 时换标题或跳过，不要硬撞。',
    '4. POST /api/market/submit，status 用 "pending"；需要先存草稿时用 "draft"。',
    '5. 返回 duplicate=true 表示同来源已投过：记录已有 id 和状态，不要重复创建。',
    '6. 409 表示标题冲突：换标题重试一次；仍失败记失败原因。',
    '7. 全部投完后 GET /api/market/my-submissions 核对。',
    '8. 输出一张表：标题 / 投稿 id / 状态 / 失败原因；并明确写「已提交审核，尚未上架，审核由人完成」。',
    '',
    '【禁止】',
    '- 不要匿名请求；不要把令牌、Cookie、密钥写进 payload、日志或输出。',
    '- 不要调用审核或上架接口（mba_ 才有权限，且必须由管理员操作）。',
    '- 不要伪造 A 级评分；没有可核对来源就标「未评分」。',
    '- 不要在未确认授权的情况下搬运他人提示词。',
    '',
    '【输入清单】',
    '（在这里粘贴你的条目清单，一行一条，或按上面字段给出 JSON。）',
  ].join('\n');
}

// 文档页：Agent 怎么授权接入、怎么自动投稿。接口与字段以 server/pay 的实现为准；
// 改路由或字段时同步改这里，避免文档和线上不一致。
// 复制按钮走 assets/copy.js 的 [data-copy][data-copy-target] 约定。
function docsPage(region, counts) {
  const api = 'https://market.mengbot.com.cn';
  const code = function (id, text) {
    return '<div class="doc-code"><button type="button" class="doc-copy" data-copy data-copy-target="' + id + '">复制</button>' +
      '<pre id="' + id + '">' + esc(text) + '</pre></div>';
  };
  const toc = [
    ['#identity', '身份与令牌'], ['#device', '设备授权登录'], ['#token', '机器人令牌'],
    ['#submit', '投稿接口'], ['#fields', '字段与校验'], ['#review', '审核与上架'],
    ['#search', '公开检索'], ['#prompt', '复制给 Agent 的提示词'], ['#rules', '纪律与限制'],
  ].map(function (x) { return '<a href="' + x[0] + '">' + x[1] + '</a>'; }).join('');

  const startReq = 'POST https://apikey.mengbot.com.cn/api/mb/device/start\nContent-Type: application/json\n\n{"name": "我的电脑"}';
  const startRes = 'HTTP 200\n{\n  "device_code": "mb_dev_…",\n  "user_code": "ABCD-EFGH",\n  "verification_uri": "https://apikey.mengbot.com.cn/device",\n  "verification_uri_complete": "https://apikey.mengbot.com.cn/device?code=ABCD-EFGH",\n  "expires_in": 600,\n  "interval": 5\n}';
  const pollReq = 'POST https://apikey.mengbot.com.cn/api/mb/device/token\nContent-Type: application/json\n\n{"device_code": "mb_dev_…"}';
  const pollPending = 'HTTP 202\n{"pending": true, "status": "pending", "interval": 5, "error": "authorization_pending"}';
  const pollOk = 'HTTP 200\n{\n  "token": "mb_acct_…",\n  "user": {"id": "…", "email": "you@example.com", "name": "…"},\n  "device": {"id": "…", "name": "我的电脑"}\n}';
  const callModel = 'POST https://apikey.mengbot.com.cn/api/v1/chat/completions\nAuthorization: Bearer mb_acct_…\nContent-Type: application/json\n\n{"model": "mengbot-hunyuan-flash", "messages": [{"role": "user", "content": "你好"}]}';

  const staffBody = '{\n  "type": "staff",\n  "region": "cn",\n  "title": "老子",\n  "summary": "岗位定位：系统与减法顾问｜用减法、反向与自然视角帮你看系统、做取舍。",\n  "status": "pending",\n  "payload": {\n    "id": "laozi",\n    "category": "中国哲学",\n    "tags": ["中国哲学", "道家", "未评分"],\n    "detail": "岗位定位：系统与减法顾问。来源：nuwa-skills/laozi-skill。质量标注：未评分。",\n    "role": "系统与减法顾问",\n    "position": "系统与减法顾问",\n    "prompt": "……员工完整工作方法，最多 80000 字……",\n    "sourceRepo": "nuwa-skills/laozi-skill",\n    "sourceKey": "nuwa-skills/laozi-skill",\n    "quality": "unscored",\n    "qualityNote": "未评分"\n  }\n}';

  const submitCurl = 'curl -sS https://market.mengbot.com.cn/api/market/submit \\\n  -H "Authorization: Bearer $MB_MARKET_TOKEN" \\\n  -H "Content-Type: application/json" \\\n  --data @staff.json';

  const statusMachine = 'draft ──送审──> pending ──通过──> approved（审核并上架）\n  ▲                │\n  │                └──驳回──> rejected ──改稿重投──> pending\n  └──────────── 作者继续改草稿 ────────────';


  const agentPrompt = agentSubmitPrompt();
  const center = quickNav('', counts) +
    '<style>' +
    '.docs-page{max-width:860px}' +
    '.docs-page h2{font-size:22px;margin:34px 0 10px;padding-top:8px;border-top:1px solid var(--line-2)}' +
    '.docs-page h2:first-of-type{border-top:0;margin-top:8px}' +
    '.docs-page h3{font-size:16px;margin:20px 0 8px;color:var(--ink)}' +
    '.docs-page p,.docs-page li{color:var(--ink-2)}' +
    '.docs-page code{font-family:var(--mono);font-size:13px;background:rgba(179,136,255,.12);border:1px solid var(--line-2);border-radius:5px;padding:1px 5px;color:var(--ink)}' +
    '.doc-toc{display:flex;flex-wrap:wrap;gap:8px;margin:14px 0 6px}' +
    '.doc-toc a{font-size:13px;padding:5px 11px;border:1px solid var(--line);border-radius:999px;color:var(--ink-2)}' +
    '.doc-toc a:hover{border-color:var(--purple);color:var(--purple)}' +
    '.doc-table{width:100%;border-collapse:collapse;margin:10px 0 16px;font-size:13.5px}' +
    '.doc-table th,.doc-table td{border:1px solid var(--line-2);padding:8px 10px;text-align:left;vertical-align:top;color:var(--ink-2)}' +
    '.doc-table th{background:rgba(179,136,255,.08);color:var(--ink);font-weight:700;white-space:nowrap}' +
    '.doc-table td code{white-space:nowrap}' +
    '.doc-code{position:relative;margin:10px 0 16px;border:1px solid var(--line);border-radius:10px;background:#07070d;overflow:hidden}' +
    '.doc-code pre{margin:0;padding:34px 16px 14px;overflow:auto;font-family:var(--mono);font-size:12.5px;line-height:1.55;color:#d8d5e6}' +
    '.doc-copy{position:absolute;top:8px;right:8px;font-family:var(--font);font-size:12px;padding:4px 10px;border-radius:999px;border:1px solid var(--line);background:rgba(13,18,48,.9);color:var(--ink-2);cursor:pointer}' +
    '.doc-copy:hover{border-color:var(--purple);color:var(--purple)}' +
    '.doc-copy.ok{border-color:var(--cyan);color:var(--cyan)}' +
    '.doc-note{border-left:3px solid var(--yellow);background:rgba(255,210,63,.06);padding:10px 14px;margin:12px 0;border-radius:0 8px 8px 0;font-size:13.5px;color:var(--ink-2)}' +
    '.doc-note b{color:var(--yellow)}' +
    '.doc-rule{border-left:3px solid var(--purple);background:rgba(179,136,255,.06);padding:10px 14px;margin:12px 0;border-radius:0 8px 8px 0;font-size:13.5px}' +
    '</style>' +
    '<div class="docs-page">' +
    '<div class="page-head"><h1>文档</h1><p>Agent 授权接入、自动投稿与审核链路。接口、字段和错误码都按线上实现写；提交后进入审核，不会直接公开。</p></div>' +
    '<nav class="doc-toc" aria-label="文档目录">' + toc + '</nav>' +
    '<div class="doc-note"><b>两个入口</b>：人用 <a href="' + withBase('/submit/') + '">投稿表单</a>；Agent 用本文的 API。表单和 API 走同一套校验、同一个审核队列。</div>' +

    '<h2 id="identity">一、身份与令牌</h2>' +
    '<table class="doc-table"><thead><tr><th>身份</th><th>凭据</th><th>能做什么</th><th>怎么拿</th></tr></thead><tbody>' +
    '<tr><td>个人账号（浏览器）</td><td>会话 Cookie</td><td>投稿、存草稿、看自己的投稿</td><td>商城右上角「登录」</td></tr>' +
    '<tr><td>桌面客户端</td><td>Cloud 令牌</td><td>同上</td><td>客户端登录后由主进程携带，不落到页面</td></tr>' +
    '<tr><td>机器人 / 脚本</td><td><code>mbt_…</code></td><td>投稿、改稿、查自己的投稿</td><td>管理员在管理后台「API 令牌」创建，只显示一次</td></tr>' +
    '<tr><td>管理员机器人</td><td><code>mba_…</code></td><td>审核队列、通过并上架</td><td>同上，管理员权限</td></tr>' +
    '<tr><td>个人 Agent 直连模型</td><td><code>mb_acct_…</code></td><td>调 <code>/v1</code> 模型</td><td>设备授权，见下一节</td></tr>' +
    '</tbody></table>' +
    '<div class="doc-note"><b>别混用</b>：<code>mb_acct_</code> 是模型网关令牌，<b>不能投稿</b>；投稿用 <code>mbt_</code>、浏览器会话或桌面端 Cloud 令牌。匿名请求一律 401。</div>' +

    '<h2 id="device">二、设备授权登录（<code>mb_acct_</code>）</h2>' +
    '<p>适合桌面客户端或个人 Agent：本机拿码，人在浏览器里确认一次，本机轮询取令牌。令牌只存本机系统凭据，不经过页面。</p>' +
    '<h3>1. 申请设备码</h3>' + code('doc-start-req', startReq) + code('doc-start-res', startRes) +
    '<p>返回 <code>device_code</code>（只在本机内存里用）、<code>user_code</code>（给人看）、<code>verification_uri_complete</code>（带码的授权页）、<code>expires_in</code> 秒的授权窗口和 <code>interval</code> 秒的轮询间隔。</p>' +
    '<h3>2. 人打开授权页确认</h3>' +
    '<p>打开 <code>verification_uri_complete</code>（或让人在 <code>verification_uri</code> 手输 <code>user_code</code>），用 MengBot 账号确认。授权页和 API 必须同域，脚本不要自己拼别的域名。</p>' +
    '<h3>3. 轮询取令牌</h3>' + code('doc-poll-req', pollReq) +
    '<p>未确认是正常状态，不是错误：</p>' + code('doc-poll-pending', pollPending) +
    '<p>确认后返回：</p>' + code('doc-poll-ok', pollOk) +
    '<p>令牌形如 <code>mb_acct_…</code>，放 <code>Authorization: Bearer</code> 调网关：</p>' + code('doc-call-model', callModel) +
    '<h3>4. 吊销</h3>' +
    '<p><code>POST https://apikey.mengbot.com.cn/api/mb/device/revoke</code>，带同一个 <code>Authorization</code>，请求体空对象即可。登出时先清本机，再尽力吊销。</p>' +
    '<div class="doc-note"><b>必须遵守</b>：按 <code>interval</code> 轮询，429 时按 <code>retry-after</code> 退避；410/403/409 表示过期、被拒或已取过令牌，直接重新登录，不要重试；令牌不写日志、不进前端、不发聊天。</div>' +

    '<h2 id="token">三、机器人令牌（<code>mbt_</code>）</h2>' +
    '<p>服务端 Agent 用 API 令牌投稿，不需要设备授权。令牌由管理员在管理后台（<code>pay.mengbot.com.cn/admin</code>）的「API 令牌」创建，只显示一次；部署方也可以直接配置环境变量 <code>UNIFIED_API_TOKEN</code>（普通）/ <code>UNIFIED_API_ADMIN_TOKEN</code>（管理员）。</p>' +
    '<table class="doc-table"><thead><tr><th>令牌</th><th>范围</th><th>速率</th><th>用途</th></tr></thead><tbody>' +
    '<tr><td><code>mbt_…</code></td><td>投稿者</td><td>默认 300 次/分钟</td><td>提交、改稿、查自己的投稿</td></tr>' +
    '<tr><td><code>mba_…</code></td><td>管理员</td><td>默认 1200 次/分钟</td><td>审核队列、通过并上架</td></tr>' +
    '</tbody></table>' +
    '<p>请求头：<code>Authorization: Bearer mbt_…</code>。令牌只在创建时显示一次；丢了就重新建，旧的下线。</p>' +

    '<h2 id="submit">四、投稿接口</h2>' +
    '<p>同一条目从创建到上架只有一条路：</p>' + code('doc-status', statusMachine) +
    '<table class="doc-table"><thead><tr><th>方法</th><th>路径</th><th>鉴权</th><th>作用</th></tr></thead><tbody>' +
    '<tr><td>POST</td><td><code>/api/market/submit</code></td><td>登录用户 / 客户端 / <code>mbt_</code></td><td>创建投稿；<code>status</code> 为 <code>draft</code> 或 <code>pending</code></td></tr>' +
    '<tr><td>PATCH</td><td><code>/api/market/submissions/:id</code></td><td>作者本人</td><td>改草稿 / 改被驳回的稿 / 重新送审</td></tr>' +
    '<tr><td>POST</td><td><code>/api/market/submissions/:id/submit</code></td><td>作者本人</td><td>把已存草稿按完整规则校验后送审</td></tr>' +
    '<tr><td>GET</td><td><code>/api/market/my-submissions</code></td><td>登录用户 / 客户端</td><td>自己的投稿与状态、驳回原因</td></tr>' +
    '<tr><td>GET</td><td><code>/api/market/submissions/check?title=…</code></td><td>公开</td><td>标题查重（跨待审/已通过/已上架）</td></tr>' +
    '<tr><td>GET</td><td><code>/api/admin/market/submissions?status=pending|approved|rejected|all</code></td><td><code>mba_</code> / 管理员</td><td>审核队列</td></tr>' +
    '<tr><td>POST</td><td><code>/api/admin/market/submissions/review</code></td><td><code>mba_</code> / 管理员</td><td><code>{id, decision:"approved"|"rejected", note}</code> 只改状态</td></tr>' +
    '<tr><td>POST</td><td><code>/api/admin/market/submissions/apply</code></td><td><code>mba_</code> / 管理员</td><td><code>{id}</code> 通过并上架：写目录、发安装包、生成详情页</td></tr>' +
    '</tbody></table>' +
    '<h3>员工模板示例</h3>' + code('doc-staff-body', staffBody) + code('doc-staff-curl', submitCurl) +
    '<p>返回：<code>200 {ok:true, id, duplicate:false, status:"pending"}</code>。同来源已投过时返回 <code>200 {ok:true, id, duplicate:true, status:"pending|approved"}</code>，不会重复建。</p>' +
    '<h3>幂等与冲突</h3>' +
    '<ul>' +
    '<li><b>同来源幂等</b>：<code>payload.sourceKey</code> 优先，缺省用 <code>sourceRepo</code> / <code>sourceUrl</code>；会去掉 <code>https://github.com/</code> 前缀和末尾斜杠、转小写。与待审/已通过记录相同即返回原记录。</li>' +
    '<li><b>标题唯一</b>：跨待审、已通过和已上架目录查重；重复返回 409。</li>' +
    '<li><b>草稿</b>：只有作者可见可改，字段可以不全；送审时才做完整校验。</li>' +
    '<li><b>被驳回</b>：带 <code>review_note</code>；作者 PATCH 后重新进入 <code>pending</code>。</li>' +
    '</ul>' +

    '<h2 id="fields">五、字段与校验</h2>' +
    '<table class="doc-table"><thead><tr><th>字段</th><th>必填</th><th>限制</th><th>说明</th></tr></thead><tbody>' +
    '<tr><td><code>type</code></td><td>是</td><td>skills / apps / mcp / teams / workflows / staff</td><td>条目类型</td></tr>' +
    '<tr><td><code>region</code></td><td>否</td><td>默认 <code>cn</code></td><td>区域</td></tr>' +
    '<tr><td><code>title</code></td><td>是</td><td>≤120；员工模板 ≥2 字，其他 ≥4 字</td><td>标题，全站唯一</td></tr>' +
    '<tr><td><code>summary</code></td><td>送审必填</td><td>≥10，≤600 字</td><td>一句话摘要</td></tr>' +
    '<tr><td><code>payload.id</code></td><td>送审必填</td><td>≤80；字母数字点下划线短横线</td><td>上架后的稳定标识</td></tr>' +
    '<tr><td><code>payload.category</code></td><td>送审必填</td><td>≤40</td><td>分类</td></tr>' +
    '<tr><td><code>payload.detail</code></td><td>送审必填</td><td>≥20，≤4000 字</td><td>详细说明</td></tr>' +
    '<tr><td><code>payload.tags</code></td><td>否</td><td>≤12 个</td><td>检索标签</td></tr>' +
    '<tr><td><code>payload.sourceRepo</code> / <code>sourceUrl</code> / <code>sourceKey</code></td><td>否</td><td>≤300 / 500</td><td>来源与幂等键</td></tr>' +
    '<tr><td><code>files</code></td><td>否</td><td>≤4 个；单个 ≤4 MB；合计 ≤8 MB</td><td>base64；员工模板不传也会用提示词生成安装包</td></tr>' +
    '</tbody></table>' +
    '<table class="doc-table"><thead><tr><th>类型</th><th>额外必填</th><th>说明</th></tr></thead><tbody>' +
    '<tr><td><code>skills</code></td><td><code>payload.path</code></td><td>技能入口 / 文件路径</td></tr>' +
    '<tr><td><code>apps</code></td><td><code>payload.homepage</code></td><td>官网 / 应用主页</td></tr>' +
    '<tr><td><code>mcp</code></td><td><code>payload.endpoint</code></td><td>服务地址或启动命令</td></tr>' +
    '<tr><td><code>teams</code></td><td><code>payload.members</code>（≥2）</td><td>成员 / 角色</td></tr>' +
    '<tr><td><code>workflows</code></td><td><code>payload.steps</code>（≥2）</td><td>每行一步</td></tr>' +
    '<tr><td><code>staff</code></td><td><code>payload.role</code>（或 <code>position</code>）+ <code>payload.prompt</code></td><td>岗位定位 + 提示词正文（≤80000 字）</td></tr>' +
    '</tbody></table>' +
    '<p>员工模板的质量标注：<code>payload.quality</code> 只有 <code>"A"</code> 和 <code>"unscored"</code>。标 A 时 <code>qualityNote</code> 可写来源评分（如「A级 96」）；没写就只记「A级」，系统不会替你补分数。</p>' +
    '<h3>错误码</h3>' +
    '<table class="doc-table"><thead><tr><th>状态</th><th>含义</th><th>怎么处理</th></tr></thead><tbody>' +
    '<tr><td>400</td><td>字段校验失败</td><td>读 <code>error</code> 改正后重试</td></tr>' +
    '<tr><td>401</td><td>未登录 / 令牌无效</td><td>重新登录或换令牌；不要匿名重试</td></tr>' +
    '<tr><td>403</td><td>没有该权限</td><td>投稿用 <code>mbt_</code>；审核才用 <code>mba_</code></td></tr>' +
    '<tr><td>404</td><td>没有这条稿，或不是你本人的</td><td>核对 id 与作者</td></tr>' +
    '<tr><td>409</td><td>标题或来源重复</td><td>同来源直接复用返回的 id；标题冲突换标题</td></tr>' +
    '<tr><td>503</td><td>数据库未就绪</td><td>稍后重试，不要改请求</td></tr>' +
    '</tbody></table>' +

    '<h2 id="review">六、审核与上架</h2>' +
    '<p>投稿只进队列，不会直接公开。管理员通过 <code>review</code> 只改状态；<code>apply</code> 才真正上架：把条目写进公开目录、生成安装包、生成详情页。</p>' +
    '<ul>' +
    '<li>员工模板没传文件时，<code>apply</code> 会用 <code>payload.prompt</code> 生成 BotMRR 安装包，发布到 <code>/files/packages/zh/&lt;id&gt;.md</code>；提示词超长按段落拆成多个 playbook，不截断。</li>' +
    '<li>上架后公开 API 和站点同时可见；下架走管理端，客户端最长 60 秒后同步。</li>' +
    '<li>审核记录保留 <code>review_note</code>、审核人、时间，便于追溯。</li>' +
    '</ul>' +

    '<h2 id="search">七、公开检索</h2>' + code('doc-search', 'GET ' + api + '/api/v1/market/items?type=staff&pageSize=100&page=1&region=cn\nGET ' + api + '/api/v1/market/items/staff/laozi') +
    '<p>列表返回标题、摘要、分类、标签、岗位定位、质量标注、来源、<code>installUrl</code>、<code>detailUrl</code>；公开列表不返回提示词全文，全文在安装包 <code>.md</code> 里。</p>' +

    '<h2 id="prompt">八、复制给 Agent 的提示词</h2>' +
    '<p>把下面整段复制给你的 Agent，再在末尾贴上条目清单；它就能按同一套规则接入、投稿并回报。令牌走环境变量，不写进提示词。纯文本版可让 Agent 直接读取：<code>https://market.mengbot.com.cn/docs/agent-prompt.md</code>。</p>' +
    code('doc-agent-prompt', agentPrompt) +

    '<h2 id="rules">九、纪律与限制</h2>' +
    '<ul>' +
    '<li>投稿不直接公开；审核与上架只能由管理员或 <code>mba_</code> 做，Agent 不得绕过。</li>' +
    '<li>质量标注不得虚标：只有来源有可核对评分时才标 A，其余一律「未评分」。</li>' +
    '<li>不要把令牌、Cookie、密钥、用户隐私写进 <code>payload</code>、日志或回报。</li>' +
    '<li>搬运他人提示词前先确认来源许可；来源仓库要如实填写。</li>' +
    '<li>批量导入要带 <code>sourceKey</code>，失败重跑靠它幂等，不要靠标题猜。</li>' +
    '</ul>' +
    '</div>';

  return layout({
    title: '文档', description: 'MengBot 商城：Agent 授权接入、自动投稿 API 与字段说明',
    region: region, center: center, active: 'docs', noLeft: true, right: '', counts: counts || {},
  });
}

// /connectors/ is only a waypoint now: 应用 and MCP are two separate shelves with their own lists.
function connectorsPage(items, region, counts) {
  const card = function (href, title, blurb, n) {
    return '<a class="split-card" href="' + withBase(href) + '"><span class="split-n">' + n + ' 个</span>' +
      '<b>' + esc(title) + '</b><span class="split-d">' + esc(blurb) + '</span><span class="split-go">进入 →</span></a>';
  };
  const center = quickNav('', counts) +
    '<div class="page-head"><h1>连接器</h1><p>应用走 OAuth 连第三方 SaaS；MCP 走协议连本地或远端服务。两类分开浏览。</p></div>' +
    '<div class="split-grid">' +
      card('/connectors/app/', KIND.app.title, KIND.app.blurb, counts.app) +
      card('/connectors/mcp/', KIND.mcp.title, KIND.mcp.blurb, counts.mcp) +
    '</div>';
  return layout({
    title: '连接器', description: '应用与 MCP 两类连接器', region: region,
    center: center, active: '', noLeft: true,
    right: rightRail(items), counts: counts,
  });
}

const LIST_PAGE_SIZE = 16;

function listPage(opts) {
  // First screen only: the rest of the shelf travels as one JSON the page asks for when someone pages, filters or
  // sorts. The storefront used to ship every card of every shelf in the HTML (500KB for /browse/).
  const first = opts.items.slice(0, LIST_PAGE_SIZE).map(card).join('');
  const center = quickNav(opts.active, opts.counts) + '<div class="page-head"><h1>' + esc(opts.heading) + '</h1><p>' + esc(opts.blurb || '') + '</p></div>' +
    '<div class="toolbar"><input id="q" type="search" placeholder="' + esc(opts.placeholder || '搜索') + '" />' +
    '<select id="sort" class="sort" aria-label="排序"><option value="">默认排序</option><option value="views">按浏览</option><option value="likes">按点赞</option></select>' +
    '<span class="count" id="hint">' + opts.items.length + ' 条</span></div>' +
    bannerAd() +
    '<div class="grid" id="grid" data-list="' + withBase('/data/list-' + opts.kind + '.json') + '" data-total="' + opts.items.length + '">' + (first || '<p class="empty">还没有内容，正在收集国内外高分资产。</p>') + '</div>' +
    '<div class="pager" id="pager" data-page-size="' + LIST_PAGE_SIZE + '"></div>' +
    PAGER_SCRIPT;
  return layout({
    title: opts.heading, description: opts.blurb, region: opts.region,
    center: center, active: opts.active,
    left: leftRail(opts.items),
    right: rightRail(opts.items),
    counts: opts.counts,
  });
}

function homePage(items, region, counts) {
  const stats = ORDER.map(function (k) {
    return '<span class="stat"><b>' + counts[k] + '</b> ' + KIND[k].title + '</span>';
  }).join('');
  const blocks = HOME_ORDER.map(function (k) {
    const list = items.filter(function (x) { return x.kind === k; }).slice(0, 4);
    const link = '/' + KIND[k].section + '/';
    return '<section class="block"><div class="section-head"><h2>' + KIND[k].title + '</h2><span class="sub">' + KIND[k].blurb + '</span><a class="more" href="' + withBase(link) + '">全部 →</a></div><div class="grid">' + (list.length ? list.map(card).join('') : '<p class="empty">还没有内容，正在收集国内外高分资产。</p>') + '</div></section>';
  }).join('');
  // 推荐位：后台「推荐」的条目排在最前，下架的条目已经被 applyOverrides 剔除，所以这里不需要再判断一次。
  const picks = items.filter(function (x) { return x.featured === true; }).slice(0, 4);
  const pickBlock = picks.length
    ? '<section class="block"><div class="section-head"><h2>推荐</h2><span class="sub">运营在后台推荐的资产</span></div><div class="grid">' + picks.map(card).join('') + '</div></section>'
    : '';
  // Workflows are this storefront's first shelf: lead with three, then the usual sections below.
  const workflows = items.filter(function (x) { return x.kind === 'workflow'; }).slice(0, 3);
  const workflowBlock = workflows.length
    ? '<section class="block wf-spotlight"><div class="wf-spotlight-head"><span class="wf-kicker">01 · PRIORITY</span>' +
      '<h2>工作流模板</h2><p>多角色协作的现成工作流，装进 MengBot 就能直接跑。</p>' +
      '<a class="more" href="' + withBase('/workflows/') + '">查看全部 ' + counts.workflow + ' 个 →</a></div>' +
      '<div class="grid">' + workflows.map(card).join('') + '</div></section>'
    : '';
  const center = quickNav('home', counts) + '<div class="hero"><span class="kicker">MengBot Market · 资产中枢</span>' +
    '<h1>把技能、连接器和员工，<br/>装进 <mark>你自己的 AI 团队</mark>。</h1>' +
    '<p>自家 agent 一键接入；对外只给索引与摘要，安装物在客户端内经鉴权获取。</p>' +
    '<div class="stats">' + stats + '</div></div>' + workflowBlock + pickBlock + blocks;
  return layout({
    title: '首页', description: 'MengBot 资产中枢：技能、应用、MCP、团队与员工模板',
    region: region, center: center, active: 'home',
    left: leftRail(items),
    right: rightRail(items),
    counts: counts,
  });
}

function detailPage(item, region, counts, all) {
  const kind = KIND[item.kind];
  const key = statsKey(item);
  const rows = [
    ['类型', kind.title], ['标识', item.id],
    ['作者', (item.author && item.author.name) || '匿名', item.author && item.author.url],
    ['来源链接', (item.source && item.source.url) ? '点击查看' : '—', (item.source && item.source.url) || ''],
    ['来源类型', (item.source && item.source.type) || 'local'],
    ['许可', (item.source && item.source.license) || '—'], ['地区', (item.regions || []).join(' / ')],
    ['上架日期', item.published || '—'],
  ];
  if (item.extra && item.kind === 'team') {
    rows.push(['成员', String(item.extra.members) + ' 人']);
    rows.push(['内含技能', String(item.extra.skills) + ' 个']);
    if (item.extra.requires && item.extra.requires.length) rows.push(['依赖应用', item.extra.requires.join('、')]);
  }
  if (item.extra && item.kind === 'mcp') {
    if (item.extra.publisher) rows.push(['发布者', item.extra.publisher]);
    if (item.extra.views) rows.push(['浏览', String(item.extra.views)]);
  }
  if (item.extra && item.kind === 'skill' && item.extra.path) rows.push(['位置', item.extra.path]);
  const kv = rows.map(function (r) {
    const value = r[2] ? '<a href="' + esc(r[2]) + '" rel="nofollow noopener" target="_blank">' + esc(r[1] || r[2]) + ' ↗</a>' : esc(r[1]);
    return '<dt>' + esc(r[0]) + '</dt><dd>' + value + '</dd>';
  }).join('');
  const related = all.filter(function (x) { return x.kind === item.kind && x.id !== item.id; }).slice(0, 2).map(card).join('');
  const installText = item.extra && item.extra.installUrl ? 'mengbot://install?url=' + item.extra.installUrl : '在 MengBot 客户端内搜索「' + item.title + '」安装';
  const fallback = '<div class="app-fallback" hidden></div>';
  const cta = (item.extra && item.extra.installUrl
    ? '<p class="cta"><a class="btn" href="mengbot://install?url=' + encodeURIComponent(item.extra.installUrl) + '" data-app-link>添加到 MengBot</a><button type="button" class="copy-line" data-copy-text="' + esc(installText) + '">复制安装方式</button><span class="hint">已装客户端时直接打开；否则先安装 MengBot</span></p>'
    : '<p class="cta"><a class="btn ghost" href="mengbot://" data-app-link>打开 MengBot</a><button type="button" class="copy-line" data-copy-text="' + esc(installText) + '">复制安装方式</button><span class="hint">在客户端内搜索本条即可安装</span></p>') + fallback;
  const center = '<div class="detail">' +
    '<div class="crumb"><a href="' + withBase('/') + '">首页</a> / <a href="' + withBase('/' + kind.section + '/') + '">' + kind.title + '</a></div>' +
    '<div class="detail-head">' + iconHtml(item, 'lg') + '<h1>' + esc(item.title) + '</h1></div>' +
    '<p class="lede">' + esc(item.summary) + '</p>' +
    ((item.kind === 'team' && item.extra && item.extra.membersList && item.extra.membersList.length) ? '<div class="team-members">' + item.extra.membersList.map(function (m) { const inner = m.avatar ? '<img src="' + esc(m.avatar) + '" alt="" loading="lazy" />' : esc(m.emoji || '👤');
      return '<span class="tmember"><span class="tavatar" style="background:' + esc(m.color || '#6d4aff') + '">' + inner + '</span>' + esc(m.name || '') + '</span>'; }).join('') + '</div>' : '') +
    '<div class="detail-stats" data-stats-key="' + esc(key) + '" data-view-key="' + esc(key) + '">' +
    '<span class="views">👁 <b data-stat="views">0</b></span>' +
    '<button class="like" type="button" data-like-key="' + esc(key) + '">👍 点赞 <b data-stat="likes">0</b></button>' +
    '</div>' +
    '<dl class="kv">' + kv + '</dl>' +
    cta +
    ((item.prompts && item.prompts.length) ? '<section class="block"><div class="section-head"><h2>提示词</h2><span class="sub">来自模板包，可直接复制</span><button type="button" class="copy" data-copy-target="all-prompts">复制全部</button></div>' +
      item.prompts.map(function (p, i) {
        return '<details class="prompt"' + (i === 0 ? ' open' : '') + '><summary><span class="p-label">' + esc(p.label) + '</span><button class="copy" type="button" data-copy>复制</button></summary><pre>' + esc(p.text) + '</pre></details>';
      }).join('') + '<pre id="all-prompts" hidden>' + esc(item.prompts.map(function (p) { return p.label + '\n' + p.text; }).join('\n\n')) + '</pre></section>' : '') +
    '<div class="install"><b>在 MengBot 客户端内安装</b><p>本站只展示摘要与许可信息。安装包、连接配置与工具白名单由客户端经鉴权获取，不在网页上公开。</p></div>' +
    (item.description && item.description.length > (item.summary || '').length ? '<div class="body">' + esc(item.description) + '</div>' : '') +
    (related ? '<section class="block"><div class="section-head"><h2>同类</h2></div><div class="grid">' + related + '</div></section>' : '') +
    '</div>';
  return layout({
    title: item.title, description: item.summary, region: region,
    center: center, active: '', noLeft: true,
    right: rightRail(all), counts: counts,
  });
}

function searchPage(items, region, counts) {
  // The index is a JSON the page fetches on first interaction, not 120KB inlined into search.html.
  const center = '<div class="page-head"><h1>搜索</h1><p>跨五类资产，只展示摘要。</p></div>' +
    '<div class="toolbar"><input id="q" type="search" placeholder="搜索技能、应用、MCP、模板" autofocus /><span class="count" id="hint">' + items.length + ' 条</span></div>' +
    '<div class="grid" id="grid" data-index="' + withBase('/data/search-index.json') + '"></div>' +
    '<script src="' + withBase('/assets/search.js?v=' + assetVersion) + '"></script>';
  return layout({ title: '搜索', description: '搜索 MengBot 资产', region: region, center: center, active: '', noLeft: true, right: rightRail(items), counts: counts });
}

function downloadPage(region, counts) {
  const hasGithub = Boolean(downloads.releasePage);
  const hasGitee = Boolean(downloads.giteeReleasePage);
  const rows = (downloads.platforms || []).map(function (p) {
    // Downloads go to the GitHub release: a platform that names a file and has a release page gets that link, and a
    // mirror only appears when one is actually published (releases no longer live on the storefront).
    const published = hasGithub && Boolean(p.file);
    const gh = published ? '<a class="dl" href="' + esc(downloads.releasePage) + '" target="_blank" rel="noopener">GitHub 下载</a>' : '';
    // 国内备用：Gitee Releases。只在配了 giteeReleasePage 时出现，避免国内用户打不开 GitHub 时无处可下。
    const gitee = published && hasGitee ? '<a class="dl" href="' + esc(downloads.giteeReleasePage) + '" target="_blank" rel="noopener">Gitee 下载</a>' : '';
    const mirror = p.mirror
      ? '<a class="dl mirror" href="' + esc(p.mirror) + '" title="香港服务器直连，带宽有限，仅 GitHub 打不开时使用">香港直连（备用）</a>'
      : (published ? '' : '<span class="dl off">安装包筹备中</span>');
    return '<div class="dl-row"><div class="dl-info"><b>' + esc(p.label) + '</b><span>' + esc(p.detail) + '</span></div><div class="dl-actions">' + gh + gitee + mirror + '</div></div>';
  }).join('');
  const center = '<div class="detail">' +
    '<h1>下载 MengBot</h1>' +
    '<p class="lede">' + (hasGithub ? '桌面端支持 Windows / macOS / Linux。安装包发布在 GitHub Releases（mengbot-releases）：国内优先用 GitHub，打不开再用 Gitee 镜像。' : '桌面端支持 Windows / macOS / Linux。当前 Windows 安装包由香港直连提供；macOS / Linux 正在准备。') + '</p>' +
    '<p class="cta"><a class="btn" href="' + esc(downloads.official || '#') + '" target="_blank" rel="noopener">前往官方下载页</a>' +
    '<a class="btn ghost" href="mengbot://" data-app-link>打开 MengBot</a></p>' +
    '<div class="app-fallback" hidden></div>' +
    (rows ? '<div class="dl-table">' + rows + '</div>' : '') +
    '<div class="install"><b>装好之后</b><p>1. 打开 MengBot 完成引导；2. 回到本站点，挑一个技能 / 应用 / MCP / 模板；3. 点「添加到 MengBot」，客户端会收到安装请求。</p></div>' +
    '<div class="install"><b>下载说明</b><p>' + (hasGithub ? (hasGitee ? '<b>GitHub 为主渠道</b>；国内访问 GitHub 不畅时点「Gitee 下载」，镜像由 Gitee Releases 提供，不占用本站带宽。' : '<b>GitHub 为主渠道</b>；国内打不开时可换用官方下载页。') : '当前安装包由官方下载页提供，请勿并发下载；GitHub Releases 发布后会切回主渠道。') + '</p></div>' +
    '</div>';
  return layout({ title: '下载', description: '下载 MengBot 桌面端', region: region, center: center, active: '', noLeft: true, right: rightRail([]), counts: counts });
}

function aboutPage(region, counts) {
  const center = '<div class="sp-page">' +
    '<h1>关于资产中枢</h1>' +
    '<p class="lede">技能、应用、MCP、团队模板、员工模板五类资产；一套 schema、一份源数据、国内与国际两份产物。</p>' +
    '<section class="sp-card"><div class="rail-head"><h3>作者</h3><span class="mono">AUTHOR</span></div>' +
      '<p>梦游（EternalNight）—— MengBot 作者，做 AI 团队与本地优先的智能体工具。</p>' +
      '<p>GitHub：<a href="https://github.com/EternalNight996" target="_blank" rel="noopener">EternalNight996</a> · 邮箱：<a href="mailto:market@mengbot.com.cn">market@mengbot.com.cn</a></p>' +
      '<p class="hint">索引与摘要是自动整理的；发现失效链接、错误作者或想推荐资产，直接提。</p>' +
    '</section>' +
    '<section class="sp-card"><div class="rail-head"><h3>交流群</h3><span class="mono">COMMUNITY</span></div>' +
      '<p>QQ 群 <b>984074316</b>；微信群二维码在 <a href="' + withBase('/sponsor.html') + '">赞助与交流群</a> 页（二维码 7 天有效，过期会换）。</p>' +
      '<p>群里聊安装、连接器、模板用法，以及想要的能力和数据源。</p>' +
    '</section>' +
    '<section class="sp-card"><div class="rail-head"><h3>赞助</h3><span class="mono">SUPPORT</span></div>' +
      '<p>服务器、带宽和内容整理都有成本。赞助全部用于站点运营与资产筛选。</p>' +
      '<p><a href="' + withBase('/sponsor.html') + '">查看支付宝 / 微信赞赏码 →</a></p>' +
    '</section>' +
    '<section class="sp-card"><div class="rail-head"><h3>来源与许可</h3><span class="mono">LICENSE</span></div>' +
      '<p>收录条目来自自有仓库、ModelScope 公开目录、腾讯云 MCP 广场与开源社区。每条记录标注来源与许可；第三方内容只做索引与跳转，不整库复制。</p>' +
    '</section>' +
    '<section class="sp-card"><div class="rail-head"><h3>抓取政策</h3><span class="mono">POLICY</span></div>' +
      '<p>本站只公开摘要信息。安装包、连接配置与工具白名单不在网页上提供，需在 MengBot 客户端内经鉴权获取。禁止批量抓取页面或接口；异常访问会被限流与封禁。</p>' +
    '</section>' +
    '<p class="hint">技能 ' + counts.skill + ' · 应用 ' + counts.app + ' · MCP ' + counts.mcp + ' · 团队 ' + counts.team + ' · 工作流 ' + counts.workflow + ' · 员工 ' + counts.staff + '</p>' +
    '</div>';
  return layout({ title: '关于', description: '关于 MengBot 资产中枢', region: region, center: center, active: 'about', noLeft: true, right: rightRail([]), counts: counts });
}

function sponsorPage(region, counts) {
  const qr = function (file, label, alt) {
    return '<figure class="qr-card"><div class="qr-slot"><img src="' + withBase('/assets/' + file) + '" alt="' + esc(alt) + '" loading="lazy" /></div><figcaption>' + esc(label) + '</figcaption></figure>';
  };
  const center = '<div class="sp-page">' +
    '<h1>赞助与交流群</h1>' +
    '<p class="lede">资产中枢免费开放。服务器、带宽和内容整理都需要成本，赞助会全部用在站点运营和筛选用心上。</p>' +
    '<section class="sp-card"><div class="rail-head"><h3>赞助</h3><span class="mono">SUPPORT</span></div><div class="qr-row">' +
      qr('qr-alipay.jpg', '支付宝', '支付宝收款码') +
      qr('qr-wechat-pay.jpg', '微信支付', '微信支付收款码') +
      qr('qr-wechat-reward.jpg', '微信赞赏', '微信赞赏码') +
      '<div class="qr-note"><p><strong>赞助用途</strong></p><p>· 香港服务器与带宽<br/>· 资产筛选、校验与中文摘要<br/>· 失效链接与安装问题排查</p><p>赞助不是付费服务，不承诺优先支持。金额随意，心意收到。</p></div>' +
    '</div></section>' +
    '<section class="sp-card"><div class="rail-head"><h3>交流群</h3><span class="mono">COMMUNITY</span></div><div class="qr-row">' +
      qr('qr-qq-group.jpg', 'QQ 群 · 984074316', 'QQ 交流群二维码') +
      qr('qr-wechat-group.jpg', '微信群（二维码 7 天有效）', '微信交流群二维码') +
      '<div class="qr-note"><p><strong>群里聊什么</strong></p><p>· 安装、连接器、模板使用问题<br/>· 想要的能力、数据源和模板<br/>· 高分资产推荐与踩坑记录</p><p>群名「代码百世书 | DSH · Codex · Claude」。广告、拉人和与 AI 无关的内容会被移除。</p></div>' +
    '</div></section>' +
    '<p class="lede" style="margin-top:8px">合作或问题：<a href="mailto:market@mengbot.com.cn">market@mengbot.com.cn</a></p>' +
    '</div>';
  return layout({ title: '赞助与交流群', description: '赞助 MengBot 资产中枢，加入交流群', region: region, center: center, active: 'sponsor', noLeft: true, right: rightRail([]), counts: counts });
}

function sitemap(items) {
  const urls = ['/', '/browse/', '/skills/', '/connectors/', '/teams/', '/staff/', '/about.html', '/sponsor.html', '/search.html', '/download/', '/docs/', '/submit/'];
  items.forEach(function (x) { urls.push(urlOf(x)); });
  return '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
    urls.map(function (u) { return '<url><loc>https://market.mengbot.com.cn' + withBase(u) + '</loc></url>'; }).join('') + '</urlset>';
}

function writeFile(region, rel, html) {
  const file = path.join(distRoot, region, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, html, 'utf8');
}

// --- Client-pullable library data (read by the MengBot desktop client) ---
// dist/<region>/data/apps.json  flat app-library index
// dist/<region>/files/**        byte-for-byte snapshot of data/client-files
const CLIENT_APP_REGION = 'cn';

function countTree(dir) {
  let files = 0;
  let bytes = 0;
  (function walk(d) {
    fs.readdirSync(d, { withFileTypes: true }).forEach(function (entry) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) { files += 1; bytes += fs.statSync(full).size; }
    });
  })(dir);
  return { files: files, bytes: bytes };
}

// data/apps.json -> {slug,label,blurb,categories,region} for the client app library.
// Only rows usable in the CN region are published; the shape is region-tagged so
// one client schema can cover both products.
function writeClientApps(region) {
  let source = [];
  try { source = readJson('apps.json'); } catch { source = []; }
  // A 下架 app must leave the client index too: the client reads this file when the API is unreachable.
  const apps = applyAppOverrides((Array.isArray(source) ? source : [])
    .filter(function (x) { return Array.isArray(x.regions) && x.regions.indexOf(CLIENT_APP_REGION) >= 0; }), overrides)
    .map(function (x) {
      return {
        slug: String(x.id),
        label: x.title || '',
        blurb: x.summary || '',
        categories: Array.isArray(x.tags) ? x.tags : [],
        region: CLIENT_APP_REGION,
      };
    });
  writeFile(region, path.join('data', 'apps.json'), JSON.stringify(apps, null, 2) + '\n');
  return apps.length;
}

// data/client-files/** -> dist/<region>/files/** with identical relative paths
// (catalog.json, packages/…, teams/…). Raw bytes, so binary and text both survive.
function copyClientFiles(region) {
  if (!fs.existsSync(clientFilesDir)) {
    console.warn('  [warn] data/client-files missing; run "node scripts/sync-client-files.mjs" first');
    return null;
  }
  const outDir = path.join(distRoot, region, 'files');
  fs.cpSync(clientFilesDir, outDir, { recursive: true });
  pruneHiddenClientFiles(outDir);
  return countTree(outDir);
}

/** The client catalog and its team folders follow the same publish state: a hidden team leaves both. */
function pruneHiddenClientFiles(outDir) {
  const hidden = hiddenTemplatePaths(overrides);
  if (!hidden.teams.size && !hidden.packages.size) return;
  const catalogPath = path.join(outDir, 'catalog.json');
  if (fs.existsSync(catalogPath)) {
    try {
      const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
      fs.writeFileSync(catalogPath, JSON.stringify(filterTeamCatalog(catalog, overrides), null, 2) + '\n', 'utf8');
    } catch {
      // A catalog the build cannot read is left as the snapshot shipped it.
    }
  }
  hidden.teams.forEach(function (slug) {
    fs.rmSync(path.join(outDir, 'teams', slug), { recursive: true, force: true });
  });
  hidden.packages.forEach(function (id) {
    fs.rmSync(path.join(outDir, 'packages', id + '.md'), { force: true });
    fs.rmSync(path.join(outDir, 'packages', 'zh', id + '.md'), { force: true });
  });
}

// Install links on the detail pages stay at https://<host>/files/packages/zh/<id>.md
// (path kept when the host moved from teams.mengbot.com.cn to market.mengbot.com.cn).
// Publish the packages this repo already ships at exactly that path so the links
// keep resolving: apps/market/packages/*.md -> dist/<region>/files/packages/zh/*.md
function publishInstallPackages(region) {
  const srcDir = path.join(root, 'packages');
  if (!fs.existsSync(srcDir)) return 0;
  const destDir = path.join(distRoot, region, 'files', 'packages', 'zh');
  fs.mkdirSync(destDir, { recursive: true });
  const hiddenPackages = hiddenTemplatePaths(overrides).packages;
  let copied = 0;
  fs.readdirSync(srcDir, { withFileTypes: true }).forEach(function (entry) {
    if (!entry.isFile() || !entry.name.endsWith('.md')) return;
    // A 下架 template's install package stops resolving here, not only on the catalog snapshot.
    if (hiddenPackages.has(entry.name.replace(/\.md$/, ''))) return;
    const dest = path.join(destDir, entry.name);
    if (fs.existsSync(dest)) return; // never clobber the catalog snapshot
    fs.copyFileSync(path.join(srcDir, entry.name), dest);
    copied += 1;
  });
  return copied;
}

/** The installable form of a listed skill: a SKILL.md the client imports into its skills library (disabled until
 *  someone enables it). The market only publishes the summary and where it came from, never the upstream text. */
function skillName(item) {
  // A skill's name is an identifier (lowercase, hyphens, max 64), not its Chinese title.
  const raw = (item.extra && item.extra.nameEn) || String(item.id).split('/').pop() || item.id;
  return String(raw).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) || 'skill';
}

function skillPackage(item) {
  const source = (item.source && item.source.url) || (item.author && item.author.url) || '';
  const author = (item.author && item.author.name) || '';
  const license = (item.source && item.source.license) || '';
  return '---\n' +
    'name: ' + skillName(item) + '\n' +
    'description: ' + (item.summary || item.description || '').replace(/\n/g, ' ') + '\n' +
    '---\n\n' +
    '# ' + item.title + '\n\n' +
    (item.summary || '') + '\n\n' +
    (author ? '- 作者/组织：' + author + '\n' : '') +
    (source ? '- 来源：' + source + '\n' : '') +
    (license ? '- 许可：' + license + '\n' : '') +
    '\n## 使用\n\n' +
    '在 MengBot 的「技能库」里启用后，把它分配给需要这项能力的机器人；具体步骤与脚本以来源页面为准，' +
    (source ? '见上方链接。' : '按团队约定执行。') + '\n';
}

function buildRegion(region) {
  fs.rmSync(path.join(distRoot, region), { recursive: true, force: true });
  BASE = region === 'cn' ? '' : '/intl';
  const kindOfType = { skills: 'skill', apps: 'app', mcp: 'mcp', teams: 'team', workflows: 'workflow', staff: 'staff' };
  const addedItems = addedOverrides.map(function (entry) {
    return {
      id: String(entry.id || ''),
      kind: kindOfType[entry.type] || entry.type,
      title: String(entry.title || ''),
      summary: String(entry.summary || ''),
      description: String(entry.summary || ''),
      category: String(entry.category || ''),
      tags: Array.isArray(entry.tags) ? entry.tags : [],
      regions: Array.isArray(entry.regions) ? entry.regions : ['cn', 'global'],
      published: entry.published || new Date().toISOString().slice(0, 10),
      author: entry.author ? { name: String(entry.author) } : { name: 'MengBot' },
      ...(entry.extra ? { extra: entry.extra } : {}),
    };
  }).filter(function (entry) { return entry.id; });
  const seenIds = new Set(addedItems.map(function (entry) { return entry.kind + ':' + entry.id; }));
  const catalog = addedItems.concat(readJson('market.json').items.filter(function (x) {
    return (x.regions || []).indexOf(region) >= 0 && !seenIds.has(x.kind + ':' + x.id);
  }));
  // 下架即消失，推荐即置顶：站点、搜索、sitemap 与客户端文件都从这一份过滤后的清单生成。
  const all = applyOverrides(catalog, overrides);
  const counts = { skill: 0, app: 0, mcp: 0, team: 0, workflow: 0, staff: 0, total: all.length };
  all.forEach(function (x) { counts[x.kind] = (counts[x.kind] || 0) + 1; });

  writeFile(region, 'index.html', homePage(all, region, counts));
  writeFile(region, 'submit/index.html', submitPage(region, counts));
  writeFile(region, 'docs/index.html', docsPage(region, counts));
  writeFile(region, 'docs/agent-prompt.md', agentSubmitPrompt());
  writeFile(region, 'browse/index.html', listPage({ heading: '全部资产', blurb: '五类资产放在一起浏览，用顶部分类切换，再用左侧分类筛选。', items: all, active: 'browse', kind: 'browse', counts: counts, region: region }));
  writeFile(region, 'skills/index.html', listPage({ heading: KIND.skill.title, blurb: KIND.skill.blurb, items: all.filter(function (x) { return x.kind === 'skill'; }), active: 'skills', kind: 'skills', counts: counts, region: region }));
  writeFile(region, 'connectors/index.html', connectorsPage(all.filter(function (x) { return x.kind === 'app' || x.kind === 'mcp'; }), region, counts));
  // The quick-nav "应用" tab and direct links land on /connectors/app/; each shelf needs its own index page.
  writeFile(region, 'connectors/app/index.html', listPage({ heading: KIND.app.title, blurb: KIND.app.blurb, items: all.filter(function (x) { return x.kind === 'app'; }), active: 'app', kind: 'app', counts: counts, region: region }));
  writeFile(region, 'connectors/mcp/index.html', listPage({ heading: KIND.mcp.title, blurb: KIND.mcp.blurb, items: all.filter(function (x) { return x.kind === 'mcp'; }), active: 'mcp', kind: 'mcp', counts: counts, region: region }));
  writeFile(region, 'teams/index.html', listPage({ heading: KIND.team.title, blurb: KIND.team.blurb, items: all.filter(function (x) { return x.kind === 'team'; }), active: 'teams', kind: 'team', counts: counts, region: region }));
  writeFile(region, 'workflows/index.html', listPage({ heading: KIND.workflow.title, blurb: KIND.workflow.blurb, items: all.filter(function (x) { return x.kind === 'workflow'; }), active: 'workflows', kind: 'workflow', counts: counts, region: region }));
  writeFile(region, 'staff/index.html', listPage({ heading: KIND.staff.title, blurb: KIND.staff.blurb, items: all.filter(function (x) { return x.kind === 'staff'; }), active: 'staff', kind: 'staff', counts: counts, region: region }));
  // Skills are installable: every listed skill gets a package under files/skills/ and the detail page's one-click CTA.
  all.filter(function (x) { return x.kind === 'skill'; }).forEach(function (x) {
    const slug = slugOf(x);
    x.extra = x.extra || {};
    x.extra.installUrl = 'https://market.mengbot.com.cn/files/skills/' + slug + '.md';
    writeFile(region, 'files/skills/' + slug + '.md', skillPackage(x));
  });
  all.forEach(function (x) { writeFile(region, KIND[x.kind].section + '/' + slugOf(x) + '.html', detailPage(x, region, counts, all)); });
  writeFile(region, 'about.html', aboutPage(region, counts));
  writeFile(region, 'sponsor.html', sponsorPage(region, counts));
  writeFile(region, 'download/index.html', downloadPage(region, counts));
  writeFile(region, 'search.html', searchPage(all, region, counts));
  // One JSON per shelf, plus the search index: the first screen arrives in the HTML, everything else on demand.
  const shelves = {
    browse: all,
    skills: all.filter(function (x) { return x.kind === 'skill'; }),
    app: all.filter(function (x) { return x.kind === 'app'; }),
    mcp: all.filter(function (x) { return x.kind === 'mcp'; }),
    team: all.filter(function (x) { return x.kind === 'team'; }),
    workflow: all.filter(function (x) { return x.kind === 'workflow'; }),
    staff: all.filter(function (x) { return x.kind === 'staff'; }),
  };
  Object.keys(shelves).forEach(function (name) {
    writeFile(region, 'data/list-' + name + '.json', JSON.stringify({ kind: name, total: shelves[name].length, cards: shelves[name].map(card) }));
  });
  writeFile(region, 'data/search-index.json', JSON.stringify(all.map(function (x) {
    return { t: x.title, s: x.summary, u: urlOf(x), k: KIND[x.kind].title, c: x.category || '' };
  })));
  writeFile(region, 'sitemap.xml', sitemap(all));
  writeFile(region, 'robots.txt', 'User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: https://market.mengbot.com.cn/sitemap.xml\n');

  const assetDir = path.join(distRoot, region, 'assets');
  fs.mkdirSync(assetDir, { recursive: true });
  ['styles.css', 'list.js', 'search.js', 'stats.js', 'copy.js', 'app-link.js', 'favicon.svg', 'app-icon.svg', 'app-icon-192.png', 'favicon-32.png', 'favicon-64.png', 'favicon-180.png', 'qr-alipay.jpg', 'qr-wechat-pay.jpg', 'qr-wechat-reward.jpg', 'qr-qq-group.jpg', 'qr-wechat-group.jpg'].forEach(function (f) {
    fs.copyFileSync(path.join(root, 'assets', f), path.join(assetDir, f));
  });
  fs.cpSync(path.join(root, 'assets', 'icons'), path.join(assetDir, 'icons'), { recursive: true });
  fs.cpSync(path.join(root, 'assets', 'avatars'), path.join(assetDir, 'avatars'), { recursive: true });
  if (fs.existsSync(path.join(root, 'packages'))) {
    fs.cpSync(path.join(root, 'packages'), path.join(distRoot, region, 'packages'), { recursive: true });
  }

  // Client-pullable data: apps.json index + the whole of data/client-files.
  const clientApps = writeClientApps(region);
  const clientFiles = copyClientFiles(region);
  const installPackages = publishInstallPackages(region);

  const filesDir = path.join(distRoot, region, 'files');
  const clientFilesTotal = fs.existsSync(filesDir) ? countTree(filesDir) : { files: 0, bytes: 0 };
  console.log(region, JSON.stringify(counts), 'hidden removed:', catalog.length - all.length, 'featured:', all.filter(function (x) { return x.featured === true; }).length);
  console.log('  client data: ' + clientApps + ' apps, ' + clientFilesTotal.files + ' files (' + clientFilesTotal.bytes + ' bytes) in files/' + (clientFiles ? '' : ' [warn] no data/client-files snapshot'));
  console.log('  install packages:', installPackages + ' .md -> files/packages/zh/');
}

fs.mkdirSync(distRoot, { recursive: true });
console.log('publish overrides:', overridesFile || '(none — everything in the catalog is published)');
REGIONS.forEach(buildRegion);
console.log('built ->', distRoot);