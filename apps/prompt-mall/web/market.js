/* market.js — 开箱商城前台（国内版）。
   数据源：优先云端 API（/api），失败自动回退静态清单 data/projects.js，保证纯静态托管也能看。
   功能：筛选/搜索、详情抽屉、复制提示词（中文优先）、云端登录、投稿、我的投稿。 */
(function () {
  'use strict';

  var API = (window.MARKET_API || '/api').replace(/\/$/, '');
  // 被嵌进 MengBot 客户端面板时，demo 在同一帧里打开（点开就能玩、"← 开箱商城" 原路返回）；
// 独立浏览器里仍然新标签打开，方便保留列表位置。
var IN_FRAME = (function () { try { return window.self !== window.top; } catch { return true; } })();
var DEMO_TARGET = IN_FRAME ? '_self' : '_blank';
var TOKEN_KEY = 'sl.market.token';
  var META = window.MARKET_META || {};
  var STATIC = Array.isArray(window.MARKET_PROJECTS) ? window.MARKET_PROJECTS.slice() : [];

  var state = {
    mode: 'static',
    items: STATIC.slice(),
    user: null,
    token: null,
    q: '',
    model: 'all',
    type: 'all',
    promptLang: 'zh',
    drawerId: null,
    lastFocus: null,
    // 投稿状态：resubmitId 有值 = 在改一份被驳回 / 已下架的作品
    resubmitId: '',
    returnIntent: '',
    // 服务端支持的登录方式：{oidc, cookie, accountUrl}；oidc 为真时走 MengBot 统一登录（整页跳）
    methods: null,
    mineItems: {}
  };

  var TYPE_LABEL = { game: '游戏', tool: '工具', project: '项目' };
  var STATUS_LABEL = { pending: '审核中', published: '已上架', rejected: '已驳回', offline: '已下架' };

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var norm = function (s) { return String(s || '').toLowerCase(); };
  var words = function (s) { return String(s || '').trim() ? String(s).trim().split(/\s+/).length : 0; };
  var modelKey = function (p) {
    var m = p.model || {};
    return (m.short || m.name || '未知模型').toString();
  };
  var typeOf = function (p) { return p.type || 'project'; };
  var typeLabel = function (t) { return TYPE_LABEL[t] || t; };
  var promptOf = function (p, lang) {
    if (lang === 'en') return p.prompt || p.promptZh || '';
    return p.promptZh || p.prompt || '';
  };
  var authorName = function (p) {
    if (p.author && p.author.name) return p.author.name;
    if (typeof p.author === 'string') return p.author;
    return '匿名';
  };

  /* ---------- 提示 ---------- */
  function toast(msg) {
    var t = $('#toast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove('on'); }, 2100);
  }

  /* ---------- API ---------- */
  function api(path, opts) {
    opts = opts || {};
    var headers = opts.headers || {};
    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(opts.body);
    }
    if (state.token) headers.Authorization = 'Bearer ' + state.token;
    return fetch(API + path, {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body,
      // same-origin：换发会话要带上浏览器里的 mengbot_session；跨域请求仍旧不带凭据
      credentials: 'same-origin'
    }).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch { data = null; }
        if (!res.ok) {
          var msg = (data && data.error && data.error.message) || ('请求失败（' + res.status + '）');
          var err = new Error(msg);
          err.status = res.status;
          err.code = data && data.error ? data.error.code : '';
          throw err;
        }
        return data;
      });
    });
  }

  /* ---------- 右下角弹窗广告（后台「广告配置」控制） ---------- */
  // 拿不到配置就当没有广告：商城的正文永远比一张广告重要。
  function initCornerAd() {
    api('/public/ads?surface=mall').then(function (data) {
      var ad = data && data.ad;
      if (!ad || !ad.enabled) return;
      if (!ad.title && !ad.body) return;
      if (sessionStorage.getItem('sl.mall.ad') === '1') return;
      var wait = Math.min(60, Math.max(0, Number(ad.delaySeconds) || 0)) * 1000;
      setTimeout(function () { showCornerAd(ad); }, wait);
    }).catch(function () { /* 静态托管下没有这个接口 */ });
  }

  function showCornerAd(ad) {
    if (document.getElementById('corner-ad')) return;
    var box = document.createElement('aside');
    box.id = 'corner-ad';
    box.className = 'corner-ad';
    box.setAttribute('role', 'complementary');
    box.setAttribute('aria-label', '推荐');
    var title = document.createElement('strong');
    title.className = 'corner-ad-title';
    title.textContent = String(ad.title || '');
    var close = document.createElement('button');
    close.type = 'button';
    close.className = 'corner-ad-close';
    close.setAttribute('aria-label', '关闭');
    close.textContent = '✕';
    close.addEventListener('click', function () {
      sessionStorage.setItem('sl.mall.ad', '1');
      box.remove();
    });
    box.appendChild(title);
    box.appendChild(close);
    if (ad.imageUrl) {
      var img = document.createElement('img');
      img.className = 'corner-ad-image';
      img.src = ad.imageUrl;
      img.alt = '';
      img.loading = 'lazy';
      box.appendChild(img);
    }
    if (ad.body) {
      var body = document.createElement('p');
      body.className = 'corner-ad-body';
      body.textContent = ad.body;
      box.appendChild(body);
    }
    if (ad.linkUrl) {
      var link = document.createElement('a');
      link.className = 'corner-ad-link';
      link.href = ad.linkUrl;
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = ad.buttonLabel || '去看看';
      box.appendChild(link);
    }
    document.body.appendChild(box);
  }

  function boot() {
    state.token = localStorage.getItem(TOKEN_KEY) || null;
    renderShell();
    initCornerAd();
    loadMethods();
    api('/health').then(function (_h) {
      state.mode = 'cloud';
      renderShell();
      return loadCloud();
    }).catch(function () {
      state.mode = 'static';
      state.items = STATIC.slice();
      renderShell();
      renderChips();
      renderGrid();
    }).then(function () {
      // 先确认本地 token 还有效，再判断是不是从 MengBot 登录页跳回来的：
      // 否则「确认回跳」弹窗里拿不到用户名，看起来像没登录成功。
      var ready = state.token ? refreshMe().catch(function () {}) : Promise.resolve();
      return ready.then(function () {
        // 回调失败优先展示（别让 handleCloudReturn 的换会话把失败原因盖掉）
        if (handleLoginError()) return;
        // 从 MengBot 账号整页跳回来：先换会话，再弹「确认回跳」
        if (handleCloudReturn()) return;
        if (state.token) return;
        // 没有本地 token：静默用 MengBot 账号会话换一个（没登录就安静地什么都不做）
        return exchangeMengbot().then(function (data) {
          cloudChecked = true;
          if (!applySession(data)) return;
          loadCloud().catch(function () {});
          toast('已用 MengBot 账号登录：' + state.user.username);
        }).catch(function () { cloudChecked = true; });
      });
    });
    bind();
    var deep = /^#\/(.+)$/.exec(location.hash);
    if (deep) openDrawer(decodeURIComponent(deep[1]), false);
  }

  function loadCloud() {
    return api('/projects').then(function (data) {
      var list = (data && data.items) || [];
      if (!list.length && STATIC.length) {
        state.items = STATIC.slice();
        state.mode = 'static-fallback';
      } else {
        // 云端是数据权威；静态清单只补展示层字段（编号、主色、精选位、署名补充）
        state.items = list.map(function (p) {
          var st = null;
          for (var i = 0; i < STATIC.length; i++) {
            if (STATIC[i].id === p.id || STATIC[i].title === p.title) { st = STATIC[i]; break; }
          }
          if (!st) return p;
          var merged = Object.assign({}, p);
          merged.no = p.no || st.no;
          merged.featured = st.featured === true;
          merged.accent = p.accent || st.accent;
          merged.shot = p.shot || st.shot;
          merged.credits = p.credits || st.credits;
          merged.promptNote = p.promptNote || st.promptNote;
          return merged;
        }).sort(function (a, b) { return (b.featured ? 1 : 0) - (a.featured ? 1 : 0); });
      }
      renderShell();
      renderChips();
      renderGrid();
    });
  }

  function refreshMe() {
    return api('/auth/me').then(function (data) {
      state.user = data && data.user;
      renderShell();
    }).catch(function () {
      state.user = null;
      state.token = null;
      localStorage.removeItem(TOKEN_KEY);
      renderShell();
    });
  }

  /* ---------- 顶栏 / 清单 ---------- */
  /* 头栏的「登录」按钮：被移除过就补回来（登录态失效后必须有入口） */
  function ensureLoginBtn() {
    if ($('#btnLogin')) return;
    var bar = $('.tb-r');
    if (!bar) return;
    var b = document.createElement('button');
    b.className = 'tb-link ghost';
    b.id = 'btnLogin';
    b.type = 'button';
    b.textContent = '登录';
    bar.insertBefore(b, $('#btnSubmit'));
  }

  function renderShell() {
    var badge = $('#srcBadge');
    if (badge) {
      var online = state.mode === 'cloud' || state.mode === 'static-fallback';
      badge.textContent = state.mode === 'cloud' ? '云端已连接' : (state.mode === 'static-fallback' ? '云端为空 · 静态清单' : '静态清单');
      badge.classList.toggle('online', online && state.mode === 'cloud');
    }
    var tb = $('#tbStat');
    if (tb) {
      var demos = state.items.filter(function (p) { return p.demo; }).length;
      tb.innerHTML = '作品 <b>' + state.items.length + '</b><br>可试玩 <b>' + demos + '</b>';
    }
    var right = $('.tb-r');
    if (right) {
      var loginBtn = $('#btnLogin');
      if (state.user) {
        if (loginBtn) loginBtn.remove();
        if (!$('#btnMine')) {
          var wrap = document.createElement('div');
          wrap.className = 'tb-user';
          wrap.innerHTML = '<span class="avatar" title="' + esc(state.user.username) + '">' + esc((state.user.username || '?').slice(0, 1)) + '</span>' +
            '<button class="tb-link ghost" id="btnMine" type="button">我的投稿</button>' +
            '<button class="tb-link ghost" id="btnLogout" type="button">退出</button>';
          right.insertBefore(wrap, $('#btnSubmit'));
        }
      } else {
        var mine = $('#btnMine');
        var holder = mine && mine.parentNode;
        if (holder && holder.classList.contains('tb-user') && holder.parentNode) holder.parentNode.removeChild(holder);
        else if (holder) holder.removeChild(mine);
        // token 过期 / 退出登录后，头栏必须重新长出「登录」按钮，否则整站没有登录入口
        ensureLoginBtn();
      }
    }
    var manifest = $('#manifest');
    if (manifest) {
      var models = {};
      state.items.forEach(function (p) { models[modelKey(p)] = 1; });
      var rows = [
        ['作品', String(state.items.length), '件'],
        ['模型', String(Object.keys(models).length), '个'],
        ['可试玩', String(state.items.filter(function (p) { return p.demo; }).length), '个'],
        ['数据源', state.mode === 'cloud' ? '云端' : '静态', META.version || 'v2.0']
      ];
      manifest.innerHTML = rows.map(function (r) {
        return '<div><dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '<small>' + esc(r[2]) + '</small></dd></div>';
      }).join('');
    }
    var fv = $('#footVer');
    if (fv) fv.textContent = '开箱商城 ' + (META.version || 'v2.0') + ' · ' + (META.updated || '');
  }

  /* ---------- 筛选 ---------- */
  function chip(label, value, count, group, active) {
    return '<button class="chip" type="button" data-group="' + group + '" data-value="' + esc(value) +
      '" aria-pressed="' + (active ? 'true' : 'false') + '">' + esc(label) +
      (count != null ? '<u>' + count + '</u>' : '') + '</button>';
  }

  function renderChips() {
    var byModel = {}, byType = {};
    state.items.forEach(function (p) {
      byModel[modelKey(p)] = (byModel[modelKey(p)] || 0) + 1;
      byType[typeOf(p)] = (byType[typeOf(p)] || 0) + 1;
    });
    var m = chip('全部模型', 'all', state.items.length, 'model', state.model === 'all');
    Object.keys(byModel).sort().forEach(function (k) { m += chip(k, k, byModel[k], 'model', state.model === k); });
    $('#chipsModel').innerHTML = m;

    var t = chip('全部类型', 'all', state.items.length, 'type', state.type === 'all');
    Object.keys(byType).sort().forEach(function (k) { t += chip(typeLabel(k), k, byType[k], 'type', state.type === k); });
    $('#chipsType').innerHTML = t;
  }

  /* ---------- 网格 ---------- */
  function matches(p) {
    if (state.model !== 'all' && modelKey(p) !== state.model) return false;
    if (state.type !== 'all' && typeOf(p) !== state.type) return false;
    if (!state.q) return true;
    var hay = [p.title, p.tagline, p.taglineEn, p.promptZh, p.prompt, authorName(p),
      (p.tags || []).join(' '), modelKey(p), (p.model && p.model.vendor) || '', typeLabel(typeOf(p))].join(' ');
    return norm(hay).indexOf(state.q) !== -1;
  }

  function card(p) {
    var accent = p.accent || '#ffb347';
    var demo = p.demo && p.status !== 'pending' && p.status !== 'rejected';
    var zh = p.promptZh || p.prompt || '';
    var en = p.prompt && p.promptZh ? p.prompt : '';
    return '<article class="card' + (p.featured ? ' featured' : '') + '" data-id="' + esc(p.id) + '" style="--accent:' + esc(accent) + '">' +
      '<div class="card-shot">' +
        '<span class="plate">编号 <b>' + esc(p.no || '—') + '</b></span>' +
        '<span class="model-badge"><i></i>' + esc(modelKey(p)) + '</span>' +
        (p.cover ? '<img src="' + esc(p.cover) + '" alt="' + esc(p.title) + ' 封面" loading="eager" decoding="async">' : '') +
        '<div class="shot-title">' +
          '<h3>' + esc(p.title) + '</h3>' +
          (p.taglineEn ? '<p>' + esc(p.taglineEn) + '</p>' : '') +
        '</div>' +
      '</div>' +
      '<div class="card-body">' +
        '<p class="card-tag">' + esc(p.tagline) + '</p>' +
        '<div class="card-author">作者 <b>' + esc(authorName(p)) + '</b>' +
          (p.source && p.source.href ? ' · <a href="' + esc(p.source.href) + '" target="_blank" rel="noopener">' + esc(p.source.label || '来源') + '</a>' : '') +
        '</div>' +
        '<div class="tags">' + (p.tags || []).map(function (t) { return '<span>' + esc(t) + '</span>'; }).join('') + '</div>' +
        '<div class="card-meta">' +
          '<span>提示词 ' + (zh ? '中文 ' + words(zh) + ' 词' : '待补') + '</span>' +
          (en ? '<span>原文 ' + words(en) + ' 词</span>' : '') +
          '<span>' + (demo ? '在线试玩' : '暂不可玩') + '</span>' +
        '</div>' +
        '<div class="card-foot">' +
          '<button class="btn solid" type="button" data-copy="' + esc(p.id) + '">复制提示词</button>' +
          (demo
            ? '<a class="btn ghost" href="' + esc(p.demo) + '" target="' + DEMO_TARGET + '" rel="noopener">在线试玩 <span aria-hidden="true">↗</span></a>'
            : '<span class="btn ghost" aria-disabled="true">暂不可玩</span>') +
          '<button class="btn ghost" type="button" data-open="' + esc(p.id) + '">详情</button>' +
        '</div>' +
      '</div>' +
    '</article>';
  }

  function renderGrid() {
    var list = state.items.filter(matches);
    var grid = $('#grid');
    if (!list.length) {
      grid.innerHTML = '<div class="grid-empty"><b>没有匹配的作品</b>换个模型或清空搜索关键词再试。</div>';
      return;
    }
    grid.innerHTML = list.map(card).join('') +
      '<article class="card cta"><div class="cta-in">' +
        '<span class="cta-k">下一个位置 · PM-05</span>' +
        '<h3>你的作品</h3>' +
        '<p>一条提示词就够了。登录后上传一个单文件 <code>index.html</code>，填上提示词、模型与署名，提交后进入审核队列，通过即上架。</p>' +
        '<button class="btn solid" type="button" data-act="submit">我要投稿 <span aria-hidden="true">↗</span></button>' +
      '</div></article>';
    $$('.card-shot img', grid).forEach(function (img) {
      img.addEventListener('error', function () {
        img.style.display = 'none';
        img.parentNode.style.background = 'linear-gradient(135deg,#12161a,#0a0c0e 60%),#0a0c0e';
      });
    });
  }

  /* ---------- 抽屉 ---------- */
  function byId(id) {
    for (var i = 0; i < state.items.length; i++) if (state.items[i].id === id) return state.items[i];
    return null;
  }

  function drawerHTML(p) {
    var m = p.model || {};
    var _zh = p.promptZh || p.prompt || '';
    var en = p.prompt && p.promptZh ? p.prompt : '';
    var shown = promptOf(p, en ? state.promptLang : 'zh');
    var metrics = (p.metrics || []).map(function (x) {
      return '<div><dt>' + esc(x.k) + '</dt><dd>' + esc(x.v) + '</dd></div>';
    }).join('');
    var demo = p.demo;
    return '<div class="d-hero">' + (p.cover ? '<img src="' + esc(p.cover) + '" alt="">' : '') +
        '<h2 id="dTitle">' + esc(p.title) + '</h2></div>' +
      '<p class="d-tag">' + esc(p.tagline) + '</p>' +
      '<ul class="d-where">' +
        '<li>模型 <b>' + esc(m.name || modelKey(p)) + (m.vendor ? ' · ' + esc(m.vendor) : '') + '</b></li>' +
        '<li>作者 <b>' + esc(authorName(p)) + '</b></li>' +
        '<li>类型 <b>' + esc(typeLabel(typeOf(p))) + '</b></li>' +
        (p.source && p.source.href ? '<li>来源 <b><a href="' + esc(p.source.href) + '" target="_blank" rel="noopener">' + esc(p.source.label || '链接') + '</a></b></li>' : '') +
        (p.createdAt ? '<li>提交 <b>' + esc(new Date(p.createdAt).toLocaleDateString('zh-CN')) + '</b></li>' : '') +
      '</ul>' +
      '<div class="d-sec">提示词' + (en ? '' : '（中文）') + '</div>' +
      (en
        ? '<div class="prompt-tabs">' +
            '<button class="chip" type="button" data-plang="zh" aria-pressed="' + (state.promptLang !== 'en') + '">中文</button>' +
            '<button class="chip" type="button" data-plang="en" aria-pressed="' + (state.promptLang === 'en') + '">原文</button>' +
          '</div>'
        : '') +
      '<div class="prompt-box"><pre id="dPrompt">' + esc(shown) + '</pre></div>' +
      (p.promptNote ? '<p class="p-note">' + esc(p.promptNote) + '</p>' : '') +
      '<div class="d-actions">' +
        '<button class="btn solid" type="button" data-copy="' + esc(p.id) + '">复制提示词</button>' +
        (demo ? '<a class="btn" href="' + esc(demo) + '" target="' + DEMO_TARGET + '" rel="noopener">打开 demo <span aria-hidden="true">↗</span></a>' : '') +
        (p.source && p.source.href ? '<a class="btn ghost" href="' + esc(p.source.href) + '" target="_blank" rel="noopener">查看来源</a>' : '') +
      '</div>' +
      (metrics ? '<div class="d-sec">制作信息</div><dl class="d-metrics">' + metrics + '</dl>' : '') +
      '<div class="d-sec">标签</div><div class="tags" style="margin-bottom:16px">' +
        (p.tags || []).map(function (t) { return '<span>' + esc(t) + '</span>'; }).join('') + '</div>' +
      '<p class="d-credits">' + esc(p.credits || ('作品与提示词署名：' + authorName(p) + '。')) + '</p>';
  }

  function openDrawer(id, push) {
    var p = byId(id);
    if (!p) return;
    state.drawerId = id;
    state.promptLang = 'zh';
    var d = $('#drawer');
    state.lastFocus = document.activeElement;
    $('#dNo').textContent = p.no || '—';
    d.style.setProperty('--accent', p.accent || '#ffb347');
    $('#dBody').innerHTML = drawerHTML(p);
    $('#dBody').scrollTop = 0;
    d.classList.add('on');
    d.setAttribute('aria-hidden', 'false');
    $('#veil').classList.add('on');
    document.body.style.overflow = 'hidden';
    if (push !== false && history.replaceState) history.replaceState(null, '', '#/' + p.id);
  }

  function closeDrawer() {
    var d = $('#drawer');
    if (!d.classList.contains('on')) return;
    d.classList.remove('on');
    d.setAttribute('aria-hidden', 'true');
    $('#veil').classList.remove('on');
    document.body.style.overflow = '';
    state.drawerId = null;
    if (history.replaceState) history.replaceState(null, '', location.pathname + location.search);
    if (state.lastFocus && state.lastFocus.focus) state.lastFocus.focus();
  }

  /* ---------- 弹窗 ---------- */
  function openModal(id) {
    var m = document.getElementById(id);
    if (!m) return;
    m.classList.add('on');
    m.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    var first = m.querySelector('input, textarea, button');
    if (first) setTimeout(function () { first.focus(); }, 50);
  }

  function closeModal(id) {
    var m = document.getElementById(id);
    if (!m) return;
    m.classList.remove('on');
    m.setAttribute('aria-hidden', 'true');
    if (!$('.modal.on')) document.body.style.overflow = '';
  }

  function closeAll() {
    closeDrawer();
    $$('.modal.on').forEach(function (m) { closeModal(m.id); });
    $('#veil').classList.remove('on');
  }

  /* ---------- 复制 ---------- */
  function legacyCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:-9999px;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }

  function copyPrompt(id) {
    var p = byId(id);
    if (!p) return;
    var text = promptOf(p, p.promptZh || !p.prompt ? 'zh' : 'zh');
    if (state.drawerId === id && p.prompt && p.promptZh) text = promptOf(p, state.promptLang);
    if (!text) { toast('这条作品的提示词还没填'); return; }
    var done = function () { toast('已复制提示词 · ' + text.length + ' 字'); };
    var fail = function () { toast(legacyCopy(text) ? '已复制提示词 · ' + text.length + ' 字' : '复制失败，请手动选择文本'); };
    if (navigator.clipboard && navigator.clipboard.writeText && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(done, fail);
    } else {
      fail();
    }
  }

  /* ---------- 登录：只有 MengBot 账号一条通道 ---------- */
  // 身份由 MengBot 账号提供（cloud.mengbot.com.cn，Cookie 域 .mengbot.com.cn）：
  // 浏览器带着 mengbot_session 打开本站 → 服务端 POST /api/auth/mengbot 换成商城本地 token。
  // 商城不新建账号体系、不设密码；旧的账号密码入口已下线，服务端也只给管理员留了本地登录。
  //
  // 三条铁律（登录不能「点了没反应」）：
  //  1) 每次点击先改弹窗里的文字，给出反馈再去问接口；
  //  2) 轮询遇到限流 / 网络失败要停下来，把「我已完成登录，重新检测」交到用户手里，而不是静默吞掉；
  //  3) 不赌浏览器允许弹窗：被拦就给一条真链接。
  var CLOUD_ACCOUNT = 'https://cloud.mengbot.com.cn/account';
  var CLOUD_HINT = '同一个账号进商城、控制面板与云桌面：不新建账号、不设密码。';
  var CLOUD_MISSING = '还没检测到 MengBot 登录。点上面的按钮去登录（或下面的链接），登录完回来点「我已完成登录，重新检测」。';
  var INTENT_KEY = 'sl.market.intent';
  var RETURN_PARAM = 'from=cloud';
  // 本次页面生命周期是否已经问过一次会话，避免每次开弹窗都打接口
  var cloudChecked = false;
  var loginPoll = null;
  var pollFails = 0;
  var POLL_MS = 4000;      // 登录小窗开着时的自动确认间隔
  var POLL_MAX = 90;       // 约 6 分钟，跟登录窗口陪跑够用了
  var awaitingLogin = false;   // 打开过登录窗口、还没拿到会话
  var lastFocusCheck = 0;      // 切回本页重检的节流时间戳

  function cloudLoginUrl() {
    // 回跳地址带 from=cloud：回来时前端据此弹「确认回跳」，而不是静默刷新一屏
    return CLOUD_ACCOUNT + '?next=' + encodeURIComponent(location.origin + location.pathname + '?' + RETURN_PARAM);
  }

  function setIntent(intent) {
    try { sessionStorage.setItem(INTENT_KEY, intent || 'home'); } catch { /* 隐私模式：不强求 */ }
  }

  function takeIntent() {
    try {
      var value = sessionStorage.getItem(INTENT_KEY) || '';
      sessionStorage.removeItem(INTENT_KEY);
      return value;
    } catch {
      return '';
    }
  }

  function readIntent() {
    try { return sessionStorage.getItem(INTENT_KEY) || ''; } catch { return ''; }
  }

  // 回调解回来的错误码 → 人话（绝不把「登录失败」变成白页）
  var LOGIN_ERROR_TEXT = {
    bad_state: '登录请求已过期或不是这一次发起的（state 校验没过），请重新点一次登录',
    missing_code: 'MengBot 没有把授权码带回来，请重新点一次登录',
    oidc_unreachable: '暂时连不上 MengBot 账号服务，稍后再试',
    oidc_failed: 'MengBot 账号校验没通过',
    oidc_not_configured: '商城还没配好 MengBot 统一登录，请联系管理员',
    access_denied: '你在 MengBot 账号页取消了授权',
  };

  function loadMethods() {
    return api('/auth/methods').then(function (data) {
      state.methods = data || null;
    }).catch(function () { state.methods = null; });
  }

  function oidcAvailable() {
    return !!(state.methods && state.methods.oidc);
  }

  function oidcStartUrl(intent) {
    return API + '/auth/oidc/start?intent=' + encodeURIComponent(intent || 'home');
  }

  /** 从 OIDC 回调带着 login_error 回来：把原因摆到弹窗里，并清掉地址栏上的临时参数 */
  function handleLoginError() {
    var m = /[?&]login_error=([^&]*)/.exec(location.search);
    if (!m) return false;
    var code = decodeURIComponent(m[1] || '');
    var t = /[?&]login_error_text=([^&]*)/.exec(location.search);
    var detail = t ? decodeURIComponent(t[1] || '') : '';
    var text = LOGIN_ERROR_TEXT[code] || ('MengBot 登录没成功（' + code + '）');
    if (detail) text += '：' + detail;
    openModal('authModal');
    cloudStateText(text + '。可以再点一次「用 MengBot 账号登录」。');
    showRecheck(!oidcAvailable());
    setCloudLabel('用 MengBot 账号登录');
    if (history.replaceState) {
      var search = location.search.replace(/^\?/, '').split('&').filter(function (part) {
        return part && part.indexOf('login_error=') !== 0 && part.indexOf('login_error_text=') !== 0;
      }).join('&');
      history.replaceState(null, '', location.pathname + (search ? '?' + search : '') + location.hash);
    }
    return true;
  }

  function cloudStateText(msg) {
    var el = $('#authCloudState');
    if (el) el.textContent = msg || CLOUD_HINT;
  }

  function setCloudLabel(label) {
    var b = $('#authCloud');
    if (!b) return;
    b.innerHTML = esc(label) + ' <span aria-hidden="true">↗</span>';
  }

  function showRecheck(show) {
    var b = $('#authRecheck');
    if (b) b.hidden = !show;
  }

  function syncOpenLink() {
    var a = $('#authOpenLink');
    if (!a) return;
    a.href = oidcAvailable() ? oidcStartUrl(readIntent() || 'home') : cloudLoginUrl();
  }

  function stopPoll() {
    if (loginPoll) clearInterval(loginPoll);
    loginPoll = null;
    pollFails = 0;
  }

  function applySession(data) {
    if (!data || !data.token) return false;
    state.token = data.token;
    state.user = data.user || null;
    localStorage.setItem(TOKEN_KEY, data.token);
    renderShell();
    return true;
  }

  /** 用浏览器里的 mengbot_session 换本地 token；401（没登录）安静返回 null */
  function exchangeMengbot() {
    return api('/auth/mengbot', { method: 'POST' }).catch(function (err) {
      if (err && err.status === 401) return null;
      throw err;
    });
  }

  function signedInText() {
    if (!state.user) return CLOUD_HINT;
    return '已用 MengBot 账号登录：' + state.user.username +
      (state.user.mengbotEmail ? '（' + state.user.mengbotEmail + '）' : '');
  }

  // 失败原因要翻成人话：限流、账号服务不可达、会话过期，三种情况用户要做的事完全不一样
  function authErrorText(err) {
    var status = err && err.status;
    var detail = (err && err.message) ? err.message : '';
    if (status === 429) return '登录状态检查太频繁，被限流了。等一会儿点「我已完成登录，重新检测」，或者直接刷新页面（已登录会自动进站）。';
    if (status === 503) return '暂时连不上 MengBot 账号服务' + (detail ? '（' + detail + '）' : '') + '，稍后点「我已完成登录，重新检测」。';
    if (status === 401) return CLOUD_MISSING;
    return (detail || '登录状态检查失败') + '。点「我已完成登录，重新检测」再试一次。';
  }

  /* 登录完成后统一在站内弹一次确认框：说明是谁登录了、确认回跳去哪里。
     跳转式登录（popup 被拦或用户主动整页跳）与轮询式登录都收敛到这一个弹窗。 */
  function showReturnConfirm(intent) {
    var who = $('#returnWho');
    var hint = $('#returnHint');
    if (who) who.textContent = signedInText();
    if (hint) {
      hint.textContent = intent === 'submit'
        ? '确认后回到投稿表单，接着填你的作品。'
        : intent === 'mine'
          ? '确认后回到「我的投稿」，查看审核状态与驳回原因。'
          : '确认后回到刚才的位置继续；返回时不需要再登录一次。';
    }
    state.returnIntent = intent || 'home';
    openModal('returnModal');
    cloudStateText(signedInText());
  }

  function finishReturn() {
    var intent = state.returnIntent || 'home';
    state.returnIntent = '';
    closeModal('returnModal');
    if (intent === 'submit') { openUpload(); return; }
    if (intent === 'mine') { openMine(); return; }
    toast('已回到开箱商城');
  }

  // 换到了 token：收拾界面（关弹窗、复位按钮、刷新列表、弹确认回跳）
  function loginSucceeded(data, popup) {
    stopPoll();
    try { if (popup && !popup.closed) popup.close(); } catch { /* 用户可能已手动关掉 */ }
    applySession(data);
    cloudChecked = true;
    awaitingLogin = false;
    closeModal('authModal');
    showRecheck(false);
    setCloudLabel('用 MengBot 账号登录');
    loadCloud().catch(function () {});
    showReturnConfirm(takeIntent() || 'home');
  }

  /* 问一次「浏览器里有没有可用的 MengBot 会话」，并把结果直接落到弹窗文字上 */
  function tryExchange(opts) {
    opts = opts || {};
    return exchangeMengbot().then(function (data) {
      cloudChecked = true;
      if (!data || !data.token) {
        cloudStateText(CLOUD_MISSING);
        showRecheck(true);
        setCloudLabel('用 MengBot 账号登录');
        return null;
      }
      loginSucceeded(data, opts.popup);
      return data;
    }).catch(function (err) {
      cloudChecked = true;
      cloudStateText(authErrorText(err));
      showRecheck(true);
      setCloudLabel('用 MengBot 账号登录');
      return null;
    });
  }

  function openAuthModal() {
    openModal('authModal');
    syncOpenLink();
    showRecheck(false);
    if (state.user) { cloudStateText(signedInText()); setCloudLabel('已登录，继续'); return; }
    if (state.mode === 'static') {
      cloudStateText('云端服务没连上（当前是静态清单模式），登录暂时用不了。请确认站点的 /api 可用，或点下面的链接先登录 MengBot 账号，再刷新页面。');
      return;
    }
    if (oidcAvailable()) {
      // 统一登录：整页跳过去，回来由回调下发的一次性票据自动换会话——不用轮询、不用手动重检
      cloudStateText('点上面的按钮会跳到 MengBot 统一登录页（同一个账号进商城、控制面板与云桌面）；登录完自动回到这里，不用再点第二次。');
      showRecheck(false);
      return;
    }
    if (cloudChecked) { cloudStateText(CLOUD_MISSING); showRecheck(true); return; }
    cloudStateText('正在检查 MengBot 登录状态…');
    setCloudLabel('正在检查登录状态…');
    tryExchange({});
  }

  // 已登录时直接续上刚才要做的动作（投稿 / 我的投稿）
  function resumeIntent(intent) {
    if (!state.user) return;
    if (intent === 'submit') { openUpload(); return; }
    if (intent === 'mine') { openMine(); }
  }

  /* 手动重检：任何「没反应」的现场，用户点一下都能立刻拿到新结论 */
  function manualRecheck() {
    if (state.user) { closeModal('authModal'); showReturnConfirm(readIntent() || 'home'); return; }
    stopPoll();
    cloudChecked = false;
    showRecheck(false);
    cloudStateText('正在重新检测登录状态…');
    setCloudLabel('正在检查登录状态…');
    tryExchange({});
  }

  /* 去 MengBot 登录：优先开小窗（页面不离开，回来只需确认），被拦就整页跳或给真链接。 */
  function startCloudLogin(intent) {
    setIntent(intent || readIntent() || 'home');
    syncOpenLink();
    if (state.user) { closeModal('authModal'); showReturnConfirm(takeIntent() || 'home'); return; }
    if (oidcAvailable()) {
      // 标准 OIDC：整页跳到 MengBot 统一登录，回调带一次性票据回来换会话。
      // 不走弹窗、不轮询、不依赖跨站 Cookie —— 这三样正是以前「点了没反应」的根源。
      awaitingLogin = true;
      cloudStateText('正在跳转到 MengBot 统一登录…');
      setCloudLabel('正在跳转…');
      location.href = oidcStartUrl(intent || readIntent() || 'home');
      return;
    }
    stopPoll();
    awaitingLogin = true;
    var url = cloudLoginUrl();
    cloudStateText('正在打开 MengBot 登录窗口…');
    setCloudLabel('正在打开登录窗口…');
    var popup = null;
    try { popup = window.open(url, 'mengbot-login', 'width=520,height=760'); } catch { popup = null; }
    if (!popup) {
      // 独立页面：整页跳过去，回来时走 ?from=cloud 的确认回跳
      if (!IN_FRAME) {
        cloudStateText('正在跳转到 MengBot 登录页…登录完会自动回到这里。');
        location.href = url;
        return;
      }
      // 嵌在 MengBot 面板里：别把面板导航成账号页，给真链接 + 手动重检
      cloudStateText('登录小窗被浏览器拦住了。点下面「在新窗口打开 MengBot 登录页」完成登录，回来点「我已完成登录，重新检测」。');
      showRecheck(true);
      setCloudLabel('重试打开登录窗口');
      return;
    }
    cloudStateText('已打开 MengBot 登录窗口：登录完成后这里会自动确认回跳，不用手动刷新。');
    showRecheck(true);
    setCloudLabel('重新打开登录窗口');
    startPolling(popup);
  }

  /* 从账号页切回本页（或小窗关掉后回到标签页）：立刻重检一次。
     没带 ?from=cloud 的回头路也要能进站——不能只认 URL 上的那个参数。 */
  function onBackToPage() {
    if (!awaitingLogin || state.user) return;
    var now = Date.now();
    if (now - lastFocusCheck < 5000) return; // 切屏频繁时别刷接口
    lastFocusCheck = now;
    exchangeMengbot().then(function (data) {
      if (data && data.token) { loginSucceeded(data, null); return; }
      cloudStateText(CLOUD_MISSING);
      showRecheck(true);
      setCloudLabel('用 MengBot 账号登录');
    }).catch(function (err) {
      // 限流 / 账号服务不可达：轮询那边已经在提示了，别每次切屏都刷一遍红字
      if (err && (err.status === 429 || err.status === 503)) return;
      cloudStateText(authErrorText(err));
      showRecheck(true);
    });
  }

  /* 登录小窗开着时：每 POLL_MS 问一次会话；失败要停手并交回控制权，不能一直空转 */
  function startPolling(popup) {
    stopPoll();
    var tries = 0;
    loginPoll = setInterval(function () {
      tries += 1;
      if (tries > POLL_MAX) {
        stopPoll();
        cloudStateText('等了太久还没拿到登录状态。如果已经登录成功，点「我已完成登录，重新检测」；没成功就点上面的按钮重开登录窗口。');
        showRecheck(true);
        setCloudLabel('用 MengBot 账号登录');
        return;
      }
      exchangeMengbot().then(function (data) {
        pollFails = 0;
        if (!data || !data.token) {
          // 小窗被关掉：再问最后一次，登录成功过就照常弹「确认回跳」
          if (popup && popup.closed) {
            stopPoll();
            exchangeMengbot().then(function (late) {
              if (late && late.token) { loginSucceeded(late, null); return; }
              cloudStateText(CLOUD_MISSING);
              showRecheck(true);
              setCloudLabel('用 MengBot 账号登录');
            }).catch(function (err) {
              cloudStateText(authErrorText(err));
              showRecheck(true);
              setCloudLabel('用 MengBot 账号登录');
            });
          }
          return;
        }
        loginSucceeded(data, popup);
      }).catch(function (err) {
        pollFails += 1;
        // 限流或连续失败：停掉轮询，把「重新检测」交给用户，别继续烧额度
        if ((err && err.status === 429) || pollFails >= 3) {
          stopPoll();
          cloudStateText(authErrorText(err));
          showRecheck(true);
          setCloudLabel('用 MengBot 账号登录');
        }
      });
    }, POLL_MS);
  }

  /* 整页跳回来时（?from=cloud）：换会话 → 弹「确认回跳」→ 清掉 URL 上的临时参数 */
  function handleCloudReturn() {
    if (location.search.indexOf(RETURN_PARAM) < 0) return false;
    var intent = takeIntent() || 'home';
    cleanReturnUrl();
    if (state.user) { showReturnConfirm(intent); return true; }
    cloudStateText('正在用 MengBot 账号换商城会话…');
    tryExchange({}).then(function (data) {
      if (!data) return; // tryExchange 已经把原因写到弹窗上了
      cloudStateText('已用 MengBot 账号登录：' + state.user.username);
    });
    return true;
  }

  function cleanReturnUrl() {
    if (!history.replaceState) return;
    var search = location.search
      .replace(/^\?/, '')
      .split('&')
      .filter(function (part) { return part && part !== RETURN_PARAM && part.indexOf('from=cloud') !== 0; })
      .join('&');
    history.replaceState(null, '', location.pathname + (search ? '?' + search : '') + location.hash);
  }

  /* 「要投稿 / 看我的投稿」的统一入口：没登录先登录，登录回来由确认弹窗接着做。 */
  function ensureLoginThen(intent) {
    if (state.user) { resumeIntent(intent); return; }
    setIntent(intent);
    openAuthModal();
    toast(intent === 'submit' ? '先登录再投稿：点「用 MengBot 账号登录」' : '先登录再看我的投稿：点「用 MengBot 账号登录」');
  }

  function logout() {
    state.user = null;
    state.token = null;
    state.returnIntent = '';
    localStorage.removeItem(TOKEN_KEY);
    var w = $('.tb-user');
    if (w && w.parentNode) w.parentNode.removeChild(w);
    ensureLoginBtn();
    cloudChecked = false;
    awaitingLogin = false;
    renderShell();
    cloudStateText();
    toast('已退出登录');
  }
  /* ---------- 投稿：能选就别让人打字 ---------- */
  // 模型清单按厂商分组：下拉里直接分组显示，选模型自动带厂商，作者不用记「谁家的」
  // 第三项是 16 字以内的短名（卡片上展示用），长名字也不至于被截成 "Claude Sonnet 4."
  var MODEL_GROUPS = [
    ['Anthropic', [
      ['Claude Fable 5.2', 'Fable 5.2'],
      ['Claude Opus 4.1', 'Opus 4.1'],
      ['Claude Sonnet 4.5', 'Sonnet 4.5'],
      ['Claude Haiku 4.5', 'Haiku 4.5']
    ]],
    ['OpenAI', [
      ['GPT-5', 'GPT-5'],
      ['GPT-5 mini', 'GPT-5 mini'],
      ['GPT-4.1', 'GPT-4.1'],
      ['o3', 'o3'],
      ['o4-mini', 'o4-mini']
    ]],
    ['Google', [
      ['Gemini 2.5 Pro', 'Gemini 2.5 Pro'],
      ['Gemini 2.5 Flash', 'Gemini 2.5 Flash'],
      ['Imagen 4', 'Imagen 4']
    ]],
    ['xAI', [['Grok 4', 'Grok 4']]],
    ['Meta', [['Llama 4 Maverick', 'Llama 4'], ['Llama 3.3 70B', 'Llama 3.3']]],
    ['Mistral', [['Mistral Large 2', 'Mistral Large']]],
    ['DeepSeek', [['DeepSeek V3.2', 'DeepSeek V3.2'], ['DeepSeek R1', 'DeepSeek R1']]],
    ['阿里云', [['Qwen3-Max', 'Qwen3-Max'], ['Qwen3-Coder', 'Qwen3-Coder'], ['Qwen2.5-VL', 'Qwen2.5-VL']]],
    ['月之暗面', [['Kimi K2', 'Kimi K2']]],
    ['智谱', [['GLM-4.6', 'GLM-4.6'], ['GLM-4.5-Air', 'GLM-4.5-Air']]],
    ['腾讯', [['混元 Turbo S', '混元 Turbo S']]],
    ['字节跳动', [['豆包 1.6', '豆包 1.6'], ['Seedream 4.0', 'Seedream 4.0']]],
    ['MiniMax', [['MiniMax M2', 'MiniMax M2']]],
    ['阶跃星辰', [['Step-2', 'Step-2']]],
    ['零一万物', [['Yi-Lightning', 'Yi-Lightning']]],
    ['百度', [['ERNIE 4.5', 'ERNIE 4.5']]],
    ['商汤', [['日日新 6.0', '日日新 6.0']]]
  ];
  // 标签候选分三组：点一下就有，不用手敲（后端上限 12 个/24 字）
  var TAG_GROUPS = [
    ['玩法', ['街机', '解谜', '音游', '跑酷', '塔防', '射击', '消除', '模拟经营', '卡牌', '文字冒险', '双人', '单人', '挂机']],
    ['技术', ['canvas 2D', 'WebGL', 'three.js', '程序化资源', '单文件', '纯 CSS', '像素', '音效合成', 'AI 生成素材']],
    ['风格', ['霓虹', '复古', '极简', '国风', '赛博', '手绘', '低多边形', '像素风']]
  ];

  /** 模型下拉：内置分组 + 云端已有作品的模型（追加到对应厂商组，别重复） */
  function modelChoices() {
    var groups = [];
    var seen = {};
    MODEL_GROUPS.forEach(function (g) {
      var models = [];
      g[1].forEach(function (m) {
        if (seen[m[0]]) return;
        seen[m[0]] = 1;
        models.push({ name: m[0], short: m[1] || m[0].slice(0, 16) });
      });
      if (models.length) groups.push({ vendor: g[0], models: models });
    });
    state.items.forEach(function (p) {
      var m = p.model || {};
      var name = m.name || m.short || '';
      if (!name || seen[name]) return;
      seen[name] = 1;
      var vendor = m.vendor || '其他';
      var group = null;
      for (var i = 0; i < groups.length; i++) if (groups[i].vendor === vendor) { group = groups[i]; break; }
      if (!group) { group = { vendor: vendor, models: [] }; groups.push(group); }
      group.models.push({ name: name, short: (m.short || name).slice(0, 16) });
    });
    return groups;
  }

  /** 厂商补全清单（datalist 用）：内置厂商 + 云端作品里出现过的厂商 */
  function vendorChoices() {
    var seen = {};
    var list = [];
    MODEL_GROUPS.forEach(function (g) { if (!seen[g[0]]) { seen[g[0]] = 1; list.push(g[0]); } });
    state.items.forEach(function (p) {
      var v = (p.model && p.model.vendor) || '';
      if (v && !seen[v] && v.length <= 24) { seen[v] = 1; list.push(v); }
    });
    return list;
  }

  function tagChoices() {
    var groups = TAG_GROUPS.map(function (g) { return { label: g[0], tags: g[1].slice() }; });
    var seen = {};
    groups.forEach(function (g) { g.tags.forEach(function (t) { seen[t] = 1; }); });
    var freq = {};
    state.items.forEach(function (p) {
      (p.tags || []).forEach(function (t) { if (t) freq[t] = (freq[t] || 0) + 1; });
    });
    var extra = Object.keys(freq).sort(function (a, b) { return freq[b] - freq[a]; })
      .filter(function (t) { return !seen[t]; })
      .slice(0, 10);
    if (extra.length) groups.push({ label: '本站热门', tags: extra });
    return groups;
  }

  function fillUploadChoices() {
    var sel = $('#upModelSelect');
    if (sel) {
      var keep = sel.value;
      var html = '<option value="">未选模型（或选最下面的「其他」手动填）</option>';
      modelChoices().forEach(function (g) {
        html += '<optgroup label="' + esc(g.vendor) + '">' + g.models.map(function (m) {
          return '<option value="' + esc(m.name) + '" data-vendor="' + esc(g.vendor) + '" data-short="' + esc(m.short) + '">' +
            esc(m.name) + '</option>';
        }).join('') + '</optgroup>';
      });
      html += '<option value="__custom">其他（手动填名称）</option>';
      sel.innerHTML = html;
      if (keep) sel.value = keep;
    }
    var vendorList = $('#upVendorOptions');
    if (vendorList) {
      vendorList.innerHTML = vendorChoices().map(function (v) {
        return '<option value="' + esc(v) + '"></option>';
      }).join('');
    }
    var chips = $('#upTagChips');
    if (chips) {
      chips.innerHTML = tagChoices().map(function (g) {
        return '<div class="up-chip-row"><span class="up-chip-label">' + esc(g.label) + '</span>' +
          g.tags.map(function (t) {
            return '<button class="chip" type="button" aria-pressed="false" data-tag="' + esc(t) + '">' + esc(t) + '</button>';
          }).join('') + '</div>';
      }).join('');
    }
    syncModelFields();
    syncSourceFields();
  }

  function toggleTagChip(btn) {
    if (!btn) return;
    btn.setAttribute('aria-pressed', btn.getAttribute('aria-pressed') === 'true' ? 'false' : 'true');
  }

  /** 提交用的标签：点选的 + 手填的，去重，最多 12 个（与服务端上限一致） */
  function pickedTags() {
    var out = [];
    $$('#upTagChips .chip[aria-pressed="true"]').forEach(function (b) {
      var t = b.getAttribute('data-tag');
      if (t && out.indexOf(t) < 0) out.push(t);
    });
    String($('#upTags').value || '').split(/[,，]/).forEach(function (raw) {
      var t = raw.trim();
      if (t && out.indexOf(t) < 0) out.push(t);
    });
    return out.slice(0, 12);
  }

  /** 重新投稿时回填标签：能对上的点亮，对不上的落到手填框里 */
  function setPickedTags(list) {
    var chips = $$('#upTagChips .chip');
    var tags = Array.isArray(list) ? list : [];
    chips.forEach(function (b) {
      b.setAttribute('aria-pressed', tags.indexOf(b.getAttribute('data-tag')) >= 0 ? 'true' : 'false');
    });
    var rest = tags.filter(function (t) {
      return !chips.some(function (b) { return b.getAttribute('data-tag') === t; });
    });
    var input = $('#upTags');
    if (input) input.value = rest.join(', ');
  }

  /** 选了预设模型就自动带厂商；选「其他」才露出名称输入框 */
  function syncModelFields() {
    var sel = $('#upModelSelect');
    if (!sel) return;
    var custom = $('#upModelCustomWrap');
    var isCustom = !sel.value || sel.value === '__custom';
    if (custom) custom.hidden = !isCustom;
    var vendor = $('#upVendor');
    if (vendor && !isCustom) {
      var opt = sel.options[sel.selectedIndex];
      vendor.value = (opt && opt.getAttribute('data-vendor')) || '';
    }
  }

  function currentModel() {
    var sel = $('#upModelSelect');
    var picked = sel ? sel.value : '';
    var name = picked && picked !== '__custom' ? picked : String($('#upModel').value || '').trim();
    if (!name) name = '未标注';
    var short = '';
    if (sel && picked && picked !== '__custom') {
      var opt = sel.options[sel.selectedIndex];
      short = (opt && opt.getAttribute('data-short')) || '';
    }
    return {
      name: name.slice(0, 40),
      vendor: String($('#upVendor').value || '').trim().slice(0, 24),
      short: (short || name).slice(0, 16)
    };
  }

  function selectModel(name, vendor) {
    var sel = $('#upModelSelect');
    var modelInput = $('#upModel');
    var vendorInput = $('#upVendor');
    if (!sel) return;
    var hit = false;
    Array.prototype.forEach.call(sel.options, function (opt) {
      if (opt.value === name) hit = true;
    });
    if (hit) {
      sel.value = name;
      if (modelInput) modelInput.value = '';
      syncModelFields();
      if (vendor && vendorInput && !vendorInput.value) vendorInput.value = vendor;
    } else {
      sel.value = name ? '__custom' : '';
      if (modelInput) modelInput.value = name || '';
      if (vendorInput) vendorInput.value = vendor || '';
      syncModelFields();
    }
  }

  /** 来源下拉决定要不要贴链接：原创不贴，复刻/转载必须贴 */
  function syncSourceFields() {
    var kind = $('#upSourceKind');
    var wrap = $('#upSourceWrap');
    if (!wrap) return;
    wrap.hidden = !kind || kind.value === 'original';
  }

  function upHint(key, message) {
    var el = $('#upHint' + key);
    if (!el) return;
    el.textContent = message || '';
    el.hidden = !message;
  }

  /** 选文件后顺手把 <title> 读出来当标题建议——又一个不用打的字 */
  function suggestTitleFromFile(file) {
    if (!file) return;
    readFileText(file).then(function (text) {
      var m = /<title[^>]*>([\s\S]{0,160}?)<\/title>/i.exec(text || '');
      var title = m ? m[1].replace(/\s+/g, ' ').trim() : '';
      var input = $('#upTitle2');
      if (title && input && !input.value.trim()) {
        input.value = title.slice(0, 60);
        upHint('Title', '已从作品文件的 <title> 自动填入，可改');
        checkRequired();
      }
    }).catch(function () { /* 读不出来就让用户自己填 */ });
  }

  /** 必填项的即时反馈：别等点提交才报错 */
  function checkRequired() {
    var title = String($('#upTitle2').value || '').trim();
    var tagline = String($('#upTagline').value || '').trim();
    var promptZh = String($('#upPromptZh').value || '').trim();
    upHint('Title', title && title.length < 2 ? '标题至少 2 个字' : '');
    upHint('Tagline', tagline && tagline.length < 4 ? '再写清楚一点（至少 4 个字）' : '');
    upHint('Prompt', promptZh && promptZh.length < 20 ? '还差 ' + (20 - promptZh.length) + ' 个字（至少 20 字）' : '');
  }

  /* ---------- 投稿 ---------- */
  function readFileText(file) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result || '')); };
      r.onerror = reject;
      r.readAsText(file, 'utf-8');
    });
  }

  function readFileDataUrl(file) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result || '')); };
      r.onerror = reject;
      r.readAsDataURL(file);
    });
  }

  function b64utf8(text) {
    return btoa(unescape(encodeURIComponent(text)));
  }

  function upErr(msg) {
    var el = $('#upErr');
    el.textContent = msg || '';
    el.classList.toggle('on', !!msg);
  }

  /* 打开投稿表单：传了作品就是「重新投稿」（留空的字段沿用原作品，文件可选） */
  function openUpload(prefill) {
    var p = prefill || null;
    state.resubmitId = p ? p.id : '';
    var head = $('#upTitle');
    if (head) head.textContent = p ? '重新投稿' : '投稿作品';
    var mode = $('#upMode');
    if (mode) mode.hidden = !p;
    var go = $('#upGo');
    if (go) go.textContent = p ? '重新提交审核' : '提交审核';
    // 选择项先铺出来（模型下拉 + 标签 chips），再回填
    fillUploadChoices();
    UP_RESET();
    if (p) {
      $('#upTitle2').value = p.title || '';
      $('#upTagline').value = p.tagline || '';
      $('#upPromptZh').value = p.promptZh || p.prompt || '';
      $('#upPrompt').value = p.prompt || '';
      $('#upType').value = p.type || 'game';
      $('#upAuthor').value = (p.author && p.author.name) || '';
      selectModel((p.model && (p.model.name || p.model.short)) || '', (p.model && p.model.vendor) || '');
      setPickedTags(p.tags || []);
      var href = (p.source && p.source.href) || '';
      var kind = $('#upSourceKind');
      if (kind) kind.value = href ? 'repost' : 'original';
      $('#upSource').value = href;
      syncSourceFields();
      checkRequired();
    }
    openModal('uploadModal');
  }

  function submitProject() {
    upErr('');
    if (!state.user) {
      closeModal('uploadModal');
      setIntent('submit');
      openAuthModal();
      toast('先登录再投稿');
      return;
    }
    var resubmitId = state.resubmitId || '';
    var title = $('#upTitle2').value.trim();
    var tagline = $('#upTagline').value.trim();
    var promptZh = $('#upPromptZh').value.trim();
    var prompt = $('#upPrompt').value.trim() || promptZh;
    var file = $('#upEntry').files[0];
    var cover = $('#upCover').files[0];
    if (title.length < 2) return upErr('标题至少 2 个字');
    if (tagline.length < 4) return upErr('请写一句话介绍');
    if (promptZh.length < 20) return upErr('提示词太短，至少 20 个字');
    if (!file && !resubmitId) return upErr('请选择作品文件（单文件 index.html）');
    var sourceKind = ($('#upSourceKind') && $('#upSourceKind').value) || 'original';
    if (sourceKind !== 'original' && !$('#upSource').value.trim()) {
      return upErr('来源选了「' + (sourceKind === 'remake' ? '复刻' : '转载') + '」，请补上原作品链接');
    }
    if (file && file.size > 3 * 1024 * 1024) return upErr('作品文件超过 3MB');

    var btn = $('#upGo');
    var idleLabel = btn.textContent;
    btn.disabled = true;
    btn.textContent = '提交中…';

    (file ? readFileText(file) : Promise.resolve('')).then(function (text) {
      var payload = {
        title: title,
        tagline: tagline,
        type: $('#upType').value,
        // 标签 = 点选的 chips + 手填补充，去重后最多 12 个
        tags: pickedTags(),
        // 模型/厂商来自下拉与自动带出，作者不用一个字一个字敲
        model: currentModel(),
        authorName: $('#upAuthor').value.trim() || state.user.username,
        prompt: prompt,
        promptZh: promptZh
      };
      if (text) payload.entryHtml = b64utf8(text);
      var src = $('#upSource').value.trim();
      if (src) payload.source = { label: src.replace(/^https?:\/\//, '').slice(0, 40), href: src };
      var coverTask = cover ? readFileDataUrl(cover) : Promise.resolve('');
      return coverTask.then(function (dataUrl) {
        if (dataUrl) payload.coverDataUrl = dataUrl;
        return api(resubmitId ? '/projects/' + encodeURIComponent(resubmitId) + '/resubmit' : '/projects', {
          method: 'POST',
          body: payload
        });
      });
    }).then(function () {
      closeModal('uploadModal');
      state.resubmitId = '';
      UP_RESET();
      toast(resubmitId ? '已重新提交，等待管理员重审' : '已提交，等待管理员审核');
      openMine();
    }).catch(function (err) {
      upErr(err.message || '提交失败');
    }).then(function () {
      btn.disabled = false;
      btn.textContent = idleLabel;
    });
  }

  function UP_RESET() {
    ['upTitle2', 'upTagline', 'upPromptZh', 'upPrompt', 'upTags', 'upModel', 'upVendor', 'upAuthor', 'upSource', 'upEntry', 'upCover'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.value = '';
    });
    var sel = $('#upModelSelect');
    if (sel) sel.value = '';
    var kind = $('#upSourceKind');
    if (kind) kind.value = 'original';
    $$('#upTagChips .chip').forEach(function (b) { b.setAttribute('aria-pressed', 'false'); });
    upHint('Title', '');
    upHint('Tagline', '');
    upHint('Prompt', '');
    syncModelFields();
    syncSourceFields();
    upErr('');
    var prev = $('#upPreview');
    if (prev) { prev.hidden = true; var img = $('#upPreviewImg'); if (img) img.removeAttribute('src'); }
  }

  // 封面预览：选了图就本地显示，不用先上传才知道裁成了什么样
  function previewCover(file) {
    var box = $('#upPreview');
    var img = $('#upPreviewImg');
    var note = $('#upPreviewNote');
    if (!box || !img) return;
    if (!file) { box.hidden = true; img.removeAttribute('src'); return; }
    if (file.size > 1.5 * 1024 * 1024) { box.hidden = true; upErr('封面超过 1.5MB'); return; }
    img.src = URL.createObjectURL(file);
    if (note) note.textContent = file.name + ' · ' + Math.round(file.size / 1024) + ' KB';
    box.hidden = false;
  }

  /* ---------- 我的投稿 ---------- */
  function openMine() {
    openModal('mineModal');
    var body = $('#mineBody');
    body.innerHTML = '<p class="modal-note">加载中…</p>';
    api('/me/projects').then(function (data) {
      var items = (data && data.items) || [];
      state.mineItems = {};
      if (!items.length) {
        body.innerHTML = '<p class="modal-note">还没有投稿。点右上角「投稿」上传你的第一个作品。</p>';
        return;
      }
      body.innerHTML = items.map(function (p) {
        state.mineItems[p.id] = p;
        var status = p.status || 'pending';
        var canResubmit = status === 'rejected' || status === 'offline';
        return '<div class="mine-item">' +
          (p.cover ? '<img src="' + esc(p.cover) + '" alt="">' : '') +
          '<div class="mine-main"><h4>' + esc(p.title) + '</h4>' +
            '<p>' + esc(p.tagline) + '</p>' +
            '<p>' + esc(new Date(p.createdAt).toLocaleString('zh-CN')) +
              (p.reviewNote ? ' · 驳回原因：' + esc(p.reviewNote) : '') + '</p>' +
            '<div class="mine-actions">' +
              (p.status === 'published' && p.demo ? '<a class="link" href="' + esc(p.demo) + '" target="' + DEMO_TARGET + '" rel="noopener">打开 demo ↗</a>' : '') +
              (canResubmit ? '<button class="btn ghost small" type="button" data-resubmit="' + esc(p.id) + '">重新投稿</button>' : '') +
            '</div>' +
          '</div>' +
          '<span class="st ' + esc(status) + '">' + esc(STATUS_LABEL[status] || status) + '</span>' +
        '</div>';
      }).join('');
    }).catch(function (err) {
      body.innerHTML = '<p class="modal-err on">' + esc(err.message || '加载失败') + '</p>';
    });
  }

  /* ---------- 事件 ---------- */
  function bind() {
    document.addEventListener('click', function (e) {
      // 标签 chips：点一下就选中/取消，不用打字
      var tagBtn = e.target.closest('#upTagChips .chip[data-tag]');
      if (tagBtn) { e.preventDefault(); toggleTagChip(tagBtn); return; }

      var copyBtn = e.target.closest('[data-copy]');
      if (copyBtn) { e.preventDefault(); copyPrompt(copyBtn.getAttribute('data-copy')); return; }

      var openBtn = e.target.closest('[data-open]');
      if (openBtn) { e.preventDefault(); openDrawer(openBtn.getAttribute('data-open')); return; }

      var chipBtn = e.target.closest('.chip[data-group]');
      if (chipBtn) {
        state[chipBtn.getAttribute('data-group')] = chipBtn.getAttribute('data-value');
        renderChips(); renderGrid();
        return;
      }

      var plang = e.target.closest('[data-plang]');
      if (plang) {
        state.promptLang = plang.getAttribute('data-plang');
        var p = byId(state.drawerId);
        if (p) { $('#dBody').innerHTML = drawerHTML(p); }
        return;
      }

      var act = e.target.closest('[data-act="submit"]');
      if (act) { ensureLoginThen('submit'); return; }

      var resubmit = e.target.closest('[data-resubmit]');
      if (resubmit) {
        var mineItem = state.mineItems[resubmit.getAttribute('data-resubmit')];
        if (mineItem) openUpload(mineItem);
        return;
      }

      var cardEl = e.target.closest('.card');
      if (cardEl && !e.target.closest('a,button') && cardEl.getAttribute('data-id')) {
        openDrawer(cardEl.getAttribute('data-id')); return;
      }

      if (e.target.id === 'veil' || e.target.id === 'dClose') closeDrawer();
      var closer = e.target.closest('[data-close]');
      if (closer) closeModal(closer.getAttribute('data-close'));

      if (e.target.id === 'btnLogin') {
        openAuthModal();
      }
      if (e.target.id === 'btnSubmit') ensureLoginThen('submit');
      if (e.target.id === 'btnMine') ensureLoginThen('mine');
      if (e.target.id === 'btnLogout') logout();
      if (e.target.id === 'authCloud') { startCloudLogin(readIntent() || 'home'); return; }
      if (e.target.id === 'authRecheck') { manualRecheck(); return; }
      if (e.target.id === 'returnGo') { finishReturn(); return; }
      if (e.target.id === 'upGo') submitProject();
    });

    var q = $('#q');
    q.addEventListener('input', function () { state.q = norm(q.value).trim(); renderGrid(); });

    var coverInput = $('#upCover');
    if (coverInput) coverInput.addEventListener('change', function () { previewCover(coverInput.files[0]); });

    // 选文件就顺手把 <title> 提出来当标题，少打一栏
    var entryInput = $('#upEntry');
    if (entryInput) entryInput.addEventListener('change', function () { suggestTitleFromFile(entryInput.files[0]); });

    var modelSelect = $('#upModelSelect');
    if (modelSelect) modelSelect.addEventListener('change', syncModelFields);

    var sourceKind = $('#upSourceKind');
    if (sourceKind) sourceKind.addEventListener('change', syncSourceFields);

    ['upTitle2', 'upTagline', 'upPromptZh'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.addEventListener('input', checkRequired);
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { closeAll(); return; }
      if (e.key === '/' && document.activeElement !== q && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) {
        e.preventDefault(); q.focus(); q.select();
      }
    });

    // 用户从 MengBot 账号页切回来：焦点事件是唯一可靠的信号（不一定带 from=cloud）
    window.addEventListener('focus', onBackToPage);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) onBackToPage();
    });

    window.addEventListener('hashchange', function () {
      var m = /^#\/(.+)$/.exec(location.hash);
      if (m) openDrawer(decodeURIComponent(m[1]), false); else closeDrawer();
    });
  }

  boot();
})();
