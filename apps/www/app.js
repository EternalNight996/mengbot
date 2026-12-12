/* MengBot 官网脚本
   原生 IIFE，无框架、无依赖、无外链。
   职责：登录态、价格渲染、联系页表单、移动端菜单、滚动入场。
   接口契约见 docs/adr/0002-official-site-and-leads.md。
   所有请求都走同源（credentials: 'same-origin'），接口挂了页面照常可读。 */
(function () {
  'use strict';

  var ENDPOINTS = {
    me: '/api/auth/me',
    logout: '/api/auth/logout',
    plans: '/api/v1/market/plans',
    site: '/api/public/site',
    ads: '/api/public/ads?surface=site',
    leads: '/api/public/leads'
  };

  /* 接口不可用时的兜底联系方式。宁可显示「暂未公开」，也不编一个号码。 */
  /* 跨产品入口用绝对地址，不依赖网关重定向：官网只负责 www 自己这一层。 */
  /* 账户页支持面板深链（?panel=profile 就是「个人资料」那一栏），所以「用户信息」能直达。 */
  var ACCOUNT_PROFILE_URL = 'https://cloud.mengbot.com.cn/account?panel=profile';
  /* 登录走 pay 的 Cloud 登录，成功后回到本页：中间由 pay 的「确认授权」页确认一次。 */
  var LOGIN_URL = 'https://pay.mengbot.com.cn/auth/cloud/start?as=user&return=';
  function loginHref() {
    var back = location.protocol === 'https:' ? location.href.split('#')[0] : 'https://www.mengbot.com.cn/';
    return LOGIN_URL + encodeURIComponent(back);
  }
  var DOWNLOAD_URL = 'https://app.mengbot.com.cn/download.html';
  var SUBSCRIBE_URL = 'https://pay.mengbot.com.cn/subscribe';

  var DEFAULT_SITE = {
    email: 'mengbot996@163.com',
    phone: '',
    wechat: '',
    qq: '',
    hours: '工作日 10:00–18:00（UTC+8）',
    notice: ''
  };

  /* 从接口拿不到价格时，卡片上保留「以购买页为准」的静态文案，这里只补一句提示。 */
  var PRICE_FALLBACK_TEXT = '以购买页为准';

  var reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function on(el, evt, fn) { if (el) el.addEventListener(evt, fn); }

  function getJson(url) {
    return fetch(url, { credentials: 'same-origin', headers: { accept: 'application/json' } })
      .then(function (res) { return res.json().then(function (body) { return { ok: res.ok, status: res.status, body: body }; }); });
  }

  /* 分 → 元，去掉无意义的尾零：3900 → "39"，21500 → "215"，990 → "9.9"。 */
  function yuan(fen) {
    var value = Number(fen);
    if (!isFinite(value)) return '';
    var text = (value / 100).toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
    return text;
  }

  // ---------------------------------------------------------------- 登录态

  /* 显示名：云端昵称 > 邮箱前缀 > 「已登录」，不显示整串邮箱当名字。 */
  function accountName(user) {
    var name = String((user && user.name) || '').trim();
    if (name) return name;
    var email = String((user && user.email) || '');
    var at = email.indexOf('@');
    return at > 0 ? email.slice(0, at) : '已登录';
  }

  /* 头像：云端存过就用云端那张（/api/auth/me 的 avatarUrl，data: URL），没有就用名字首字母。 */
  function avatarNode(user) {
    var box = document.createElement('span');
    box.className = 'account-avatar';
    box.setAttribute('aria-hidden', 'true');
    if (user && user.avatarUrl) {
      var img = document.createElement('img');
      img.src = user.avatarUrl;
      img.alt = '';
      img.decoding = 'async';
      box.appendChild(img);
      return box;
    }
    box.textContent = accountName(user).slice(0, 1).toUpperCase();
    return box;
  }

  function closeAccountMenu() {
    var menu = $('#account-menu');
    var trigger = $('#account-btn');
    if (menu) menu.hidden = true;
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
  }

  function toggleAccountMenu(focusFirst) {
    var menu = $('#account-menu');
    var trigger = $('#account-btn');
    if (!menu || !trigger) return;
    var open = menu.hidden;
    menu.hidden = !open;
    trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open && focusFirst) {
      var first = menu.querySelector('a, button');
      if (first) first.focus();
    }
  }

  function accountMenuItem(href, text) {
    var item = document.createElement('a');
    item.className = 'account-item';
    item.href = href;
    item.setAttribute('role', 'menuitem');
    item.textContent = text;
    return item;
  }

  /* 退出走 pay 的 /api/auth/logout：它吊销这条会话并清掉 .mengbot.com.cn 上的 Cookie，官网随之回到「登录」。 */
  function signOut(event) {
    if (event) event.preventDefault();
    var button = $('#account-logout');
    if (button) button.disabled = true;
    closeAccountMenu();
    fetch(ENDPOINTS.logout, { method: 'POST', credentials: 'same-origin', headers: { accept: 'application/json' } })
      .catch(function () { return null; })
      .then(function () { renderAccount(null); });
  }

  function renderSignedIn(slot, user) {
    var box = document.createElement('div');
    box.className = 'account';

    var trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'account-btn';
    trigger.id = 'account-btn';
    trigger.setAttribute('aria-haspopup', 'menu');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', 'account-menu');
    trigger.setAttribute('aria-label', '账号菜单，当前登录 ' + accountName(user));
    trigger.appendChild(avatarNode(user));

    var who = document.createElement('span');
    who.className = 'who';
    who.textContent = accountName(user);
    trigger.appendChild(who);

    var caret = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    caret.setAttribute('viewBox', '0 0 24 24');
    caret.setAttribute('aria-hidden', 'true');
    caret.setAttribute('class', 'account-caret');
    caret.innerHTML = '<path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />';
    trigger.appendChild(caret);
    trigger.addEventListener('click', function (event) {
      event.preventDefault();
      event.stopPropagation();
      // 鼠标点开不抢焦点，键盘（Enter/空格）触发才把焦点送进菜单。
      toggleAccountMenu(event.detail === 0);
    });
    box.appendChild(trigger);

    var menu = document.createElement('div');
    menu.className = 'account-menu';
    menu.id = 'account-menu';
    menu.setAttribute('role', 'menu');
    menu.hidden = true;

    var meta = document.createElement('div');
    meta.className = 'account-meta';
    var metaName = document.createElement('b');
    metaName.textContent = accountName(user);
    meta.appendChild(metaName);
    if (user.email) {
      var metaMail = document.createElement('span');
      metaMail.textContent = user.email;
      meta.appendChild(metaMail);
    }
    menu.appendChild(meta);
    menu.appendChild(accountMenuItem(ACCOUNT_PROFILE_URL, '用户信息'));

    var logout = document.createElement('button');
    logout.type = 'button';
    logout.className = 'account-item account-logout';
    logout.id = 'account-logout';
    logout.setAttribute('role', 'menuitem');
    logout.textContent = '退出登录';
    logout.addEventListener('click', signOut);
    menu.appendChild(logout);

    box.appendChild(menu);
    slot.appendChild(box);

    var dl = document.createElement('a');
    dl.className = 'btn btn-primary btn-sm';
    dl.href = DOWNLOAD_URL;
    dl.rel = 'noopener';
    dl.textContent = '免费下载';
    slot.appendChild(dl);
  }

  function renderSignedOut(slot) {
    var login = document.createElement('a');
    login.className = 'btn btn-ghost btn-sm';
    login.href = loginHref();
    login.rel = 'noopener';
    login.textContent = '登录';
    var dl = document.createElement('a');
    dl.className = 'btn btn-primary btn-sm';
    dl.href = DOWNLOAD_URL;
    dl.rel = 'noopener';
    dl.textContent = '免费下载';
    slot.appendChild(login);
    slot.appendChild(dl);
  }

  function renderAccount(user) {
    var slot = $('#account-slot');
    if (!slot) return;
    slot.textContent = '';
    if (user) renderSignedIn(slot, user);
    else renderSignedOut(slot);
  }

  function initAccount() {
    if (!$('#account-slot')) return;
    // 下拉在点页面空白处或按 Esc 时收起；监听只挂一次，与渲染出来的次数无关。
    on(document, 'click', function (event) {
      var menu = $('#account-menu');
      if (!menu || menu.hidden) return;
      if (event.target && event.target.closest && event.target.closest('.account')) return;
      closeAccountMenu();
    });
    on(document, 'keydown', function (event) {
      if (event.key !== 'Escape') return;
      var menu = $('#account-menu');
      if (!menu || menu.hidden) return;
      closeAccountMenu();
      var trigger = $('#account-btn');
      if (trigger) trigger.focus();
    });
    getJson(ENDPOINTS.me).then(function (res) {
      // 401 = 未登录，属于正常状态；其余错误也当作未登录，官网不因此报错。
      renderAccount(res.ok && res.body && res.body.user ? res.body.user : null);
    }).catch(function () {
      renderAccount(null);
    });
  }

  // ---------------------------------------------------------------- 价格

  /* 档位取自契约的 tier 字段；接口只回 sku 时按 sub-<tier> / sub-<tier>-<周期> 推断。 */
  function tierOf(plan) {
    if (plan.tier) return plan.tier;
    var sku = String(plan.sku || '');
    if (sku === 'sub-personal' || sku.indexOf('sub-personal-') === 0) return 'personal';
    if (sku === 'sub-pro' || sku.indexOf('sub-pro-') === 0) return 'pro';
    if (sku === 'sub-max' || sku.indexOf('sub-max-') === 0) return 'max';
    return '';
  }

  function mergePlans(local, remote) {
    var by = {};
    function put(list) {
      (list || []).forEach(function (plan) {
        if (!plan || !plan.sku) return;
        by[plan.sku] = Object.assign({}, by[plan.sku] || {}, plan);
      });
    }
    // 本地文件带完整配额（bots / apps / cards / 备份），接口带实时价格；同一条记录以后者覆盖前者。
    put(local && local.plans);
    put(remote && remote.plans);
    return Object.keys(by).map(function (sku) { return by[sku]; });
  }

  function pickForTier(plans, tier) {
    var list = plans.filter(function (plan) { return tierOf(plan) === tier; });
    if (!list.length) return null;
    function byDays(a, b) { return (a.days || 0) - (b.days || 0); }
    var monthly = list.filter(function (p) { return (p.days || 30) <= 31; }).sort(byDays)[0] || list.slice().sort(byDays)[0];
    var yearly = list.filter(function (p) { return (p.days || 0) >= 300; }).sort(byDays).pop() || null;
    return { monthly: monthly, yearly: yearly };
  }

  function li(text) {
    var el = document.createElement('li');
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.4');
    svg.setAttribute('aria-hidden', 'true');
    var path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'm5 12.5 4.5 4.5L19 7');
    path.setAttribute('stroke-linecap', 'round');
    svg.appendChild(path);
    var span = document.createElement('span');
    span.textContent = text;
    el.appendChild(svg);
    el.appendChild(span);
    return el;
  }

  function specsOf(plan) {
    var rows = [];
    rows.push(plan.bots == null ? '不限机器人' : plan.bots + ' 个机器人');
    rows.push(plan.apps == null ? '不限应用连接' : plan.apps + ' 个应用连接');
    if (plan.cards != null) rows.push(plan.cards + ' 张记忆卡片');
    if (plan.vaults != null) rows.push(plan.vaults + ' 个记忆库');
    if (plan.backupDays === 0) rows.push('不做自动云备份');
    else if (plan.backupDays != null) rows.push('备份保留 ' + plan.backupDays + ' 天');
    if (plan.dr) rows.push('异地容灾副本');
    return rows;
  }

  function renderPlanCard(card, data) {
    var priceEl = $('[data-price]', card);
    var periodEl = $('[data-period]', card);
    var noteEl = $('[data-price-note]', card);
    var listEl = $('[data-plan-list]', card);
    var cta = $('a.btn', card);

    if (!data || !data.monthly) {
      if (priceEl) { priceEl.className = 'num text'; priceEl.textContent = PRICE_FALLBACK_TEXT; }
      if (periodEl) periodEl.textContent = '';
      if (noteEl) noteEl.innerHTML = '价格在<a href="' + SUBSCRIBE_URL + '" rel="noopener">购买页</a>实时显示。';
      return;
    }

    var monthly = data.monthly;
    if (priceEl) {
      priceEl.className = 'num';
      priceEl.textContent = yuan(monthly.priceFen);
    }
    if (periodEl) periodEl.textContent = '/ ' + ((monthly.days || 30) >= 300 ? '年' : '月');
    if (noteEl) {
      noteEl.textContent = data.yearly
        ? '年付 ¥' + yuan(data.yearly.priceFen) + '（' + data.yearly.days + ' 天）'
        : '';
    }
    if (listEl && (monthly.bots != null || monthly.apps != null || monthly.cards != null)) {
      listEl.textContent = '';
      specsOf(monthly).forEach(function (row) { listEl.appendChild(li(row)); });
    }
    if (cta && monthly.sku) {
      // 订阅 SKU 走订阅页（buy.html 会把 product=subscription 重定向过去）。
      cta.href = SUBSCRIBE_URL + '?sku=' + encodeURIComponent(monthly.sku);
      cta.rel = 'noopener';
    }
  }

  function initPricing() {
    var cards = $$('.plan[data-tier]');
    if (!cards.length) return;
    var local = null;
    var remote = null;

    getJson('./data/plans.json').then(function (res) {
      local = res.ok ? res.body : null;
    }).catch(function () { local = null; })
      .then(function () {
        return getJson(ENDPOINTS.plans).then(function (res) {
          remote = res.ok ? res.body : null;
        }).catch(function () { remote = null; });
      })
      .then(function () {
        var plans = mergePlans(local, remote);
        cards.forEach(function (card) {
          renderPlanCard(card, pickForTier(plans, card.getAttribute('data-tier')));
        });
      });
  }

  // ---------------------------------------------------------------- 站点信息（联系页 / 公告）

  function textOrFallback(value, fallback) {
    var text = String(value == null ? '' : value).trim();
    return text || fallback;
  }

  function applyContacts(contacts) {
    var map = Object.assign({}, DEFAULT_SITE, contacts || {});
    $$('[data-site]').forEach(function (el) {
      var key = el.getAttribute('data-site');
      var value = String(map[key] == null ? '' : map[key]).trim();
      el.textContent = '';
      if (key === 'email') {
        var email = value || DEFAULT_SITE.email;
        var link = document.createElement('a');
        link.href = 'mailto:' + email;
        link.textContent = email;
        el.appendChild(link);
        el.className = 'v';
        return;
      }
      if (key === 'hours') {
        el.textContent = textOrFallback(value, '工作日 10:00–18:00（UTC+8）');
        el.className = 'v';
        return;
      }
      if (key === 'phone' || key === 'wechat' || key === 'qq') {
        if (value) {
          el.textContent = value;
          el.className = 'v';
        } else {
          el.textContent = key === 'phone' ? '暂未公开，留言后我们回电' : '留言后由客服加你';
          el.className = 'v empty';
        }
      }
    });
  }

  function applyNotice(notice) {
    var text = String(notice == null ? '' : notice).trim();
    $$('[data-site-notice]').forEach(function (el) {
      if (!text) { el.hidden = true; el.textContent = ''; return; }
      el.textContent = text;
      el.hidden = false;
    });
  }

  function initSiteInfo() {
    var hasContacts = $$('[data-site]').length > 0;
    var hasNotice = $$('[data-site-notice]').length > 0;
    if (!hasContacts && !hasNotice) return;
    getJson(ENDPOINTS.site).then(function (res) {
      var body = res.ok && res.body ? res.body : null;
      var settings = body && body.contacts ? body : (body && body.site ? body.site : body);
      applyContacts(settings && settings.contacts);
      applyNotice(settings && settings.notice);
    }).catch(function () {
      applyContacts(null);
      applyNotice('');
    });
  }

  // ---------------------------------------------------------------- 联系页表单

  var INTERESTS = ['personal', 'team', 'enterprise', 'api', 'partner', 'other'];
  var CONTACT_TYPES = ['phone', 'email', 'wechat', 'qq', 'other'];

  function readUtm() {
    var utm = {};
    var params = new URLSearchParams(window.location.search);
    params.forEach(function (value, key) {
      if (key.indexOf('utm_') === 0) {
        var name = key.slice(4);
        if (name) utm[name] = String(value).slice(0, 120);
      }
    });
    return utm;
  }

  /** 选中某项，同时把 selected 属性写上：读屏与表单重置都以属性为准。 */
  function setSelect(el, value) {
    if (!el) return;
    el.value = value;
    $$('option', el).forEach(function (option) {
      if (option.value === value) option.setAttribute('selected', 'selected');
      else option.removeAttribute('selected');
    });
  }

  function setStatus(el, text, kind) {
    if (!el) return;
    el.textContent = text || '';
    el.className = 'form-status' + (kind ? ' ' + kind : '');
  }

  function initLeadForm() {
    var form = $('#lead-form');
    if (!form) return;
    var statusEl = $('#form-status');
    var submitBtn = $('#submit-btn');
    var pageField = $('#page-field');
    var sourceField = $('#source-field');
    var interestEl = $('#interest');
    var utm = readUtm();
    var countdownTimer = null;

    if (pageField) pageField.value = window.location.pathname + window.location.search.replace(/[?&]utm_[^&]*/g, '') || '/contact.html';
    if (sourceField) sourceField.value = utm.source || '';

    // ?interest=enterprise 之类直接把意向选中，商务页的 CTA 才能落到正确选项上。
    var preset = new URLSearchParams(window.location.search).get('interest');
    if (preset && INTERESTS.indexOf(preset) >= 0) setSelect(interestEl, preset);

    function startCountdown(seconds) {
      var left = Math.max(1, Math.min(600, Math.round(Number(seconds) || 60)));
      if (submitBtn) { submitBtn.disabled = true; }
      if (countdownTimer) clearInterval(countdownTimer);
      function tick() {
        setStatus(statusEl, '提交有点频繁，请 ' + left + ' 秒后再试。', 'bad');
        if (left <= 0) {
          clearInterval(countdownTimer);
          countdownTimer = null;
          if (submitBtn) submitBtn.disabled = false;
          setStatus(statusEl, '可以再次提交了。', null);
          return;
        }
        left -= 1;
      }
      tick();
      countdownTimer = setInterval(tick, 1000);
    }

    on(form, 'submit', function (event) {
      event.preventDefault();
      if (submitBtn && submitBtn.disabled) return;

      var data = {
        name: ($('#name') || {}).value || '',
        contact: (($('#contact') || {}).value || '').trim(),
        contactType: (($('#contactType') || {}).value || 'phone'),
        company: ($('#company') || {}).value || '',
        role: ($('#role') || {}).value || '',
        interest: (($('#interest') || {}).value || 'personal'),
        message: ($('#message') || {}).value || '',
        page: window.location.pathname,
        source: utm.source || '',
        utm: utm,
        hp: (($('#hp') || {}).value || '')
      };

      if (data.contact.length < 3) {
        setStatus(statusEl, '请填写有效的联系方式（至少 3 个字符）。', 'bad');
        var field = $('#contact');
        if (field) field.focus();
        return;
      }
      if (CONTACT_TYPES.indexOf(data.contactType) < 0) data.contactType = 'other';
      if (INTERESTS.indexOf(data.interest) < 0) data.interest = 'other';

      if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = '提交中…'; }
      setStatus(statusEl, '正在提交…', null);

      fetch(ENDPOINTS.leads, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(data)
      }).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (body) {
          return { status: res.status, body: body || {} };
        });
      }).then(function (result) {
        if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = '提交留言'; }
        if (result.status === 200 || result.status === 201) {
          form.reset();
          if (preset && INTERESTS.indexOf(preset) >= 0) setSelect(interestEl, preset);
          setStatus(statusEl, '已收到，编号 ' + (result.body.id || '—') + '。工作日内会有人联系你。', 'ok');
          return;
        }
        if (result.status === 429) {
          startCountdown(result.body.retryAfter || 60);
          return;
        }
        setStatus(statusEl, result.body.error || '提交没有成功，请稍后再试，或直接发邮件到 ' + DEFAULT_SITE.email + '。', 'bad');
      }).catch(function () {
        if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = '提交留言'; }
        setStatus(statusEl, '网络不通，提交失败。可以直接发邮件到 ' + DEFAULT_SITE.email + '，或稍后重试。', 'bad');
      });
    });
  }

  // ---------------------------------------------------------------- 移动端菜单

  function initMenu() {
    var btn = $('#menu-btn');
    var nav = $('#mobile-nav');
    if (!btn || !nav) return;
    function close() {
      nav.classList.remove('open');
      btn.setAttribute('aria-expanded', 'false');
      btn.setAttribute('aria-label', '打开菜单');
    }
    on(btn, 'click', function () {
      var open = nav.classList.toggle('open');
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      btn.setAttribute('aria-label', open ? '关闭菜单' : '打开菜单');
    });
    $$('a', nav).forEach(function (link) { on(link, 'click', close); });
    on(document, 'keydown', function (event) {
      if (event.key === 'Escape') close();
    });
  }

  // ---------------------------------------------------------------- 滚动入场

  function initReveal() {
    var items = $$('.reveal');
    if (!items.length) return;
    if (reduceMotion || !('IntersectionObserver' in window)) {
      items.forEach(function (el) { el.classList.add('in'); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('in');
        io.unobserve(entry.target);
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    items.forEach(function (el) { io.observe(el); });

    // 兜底：两秒半后把还没露面的元素直接显示。
    // 打印、截图、跑在隐藏 iframe 里、或者观察器被浏览器挂起时，正文不能一直是透明的。
    window.setTimeout(function () {
      items.forEach(function (el) { el.classList.add('in'); });
    }, 2500);
  }

  // ---------------------------------------------------------------- 右下角弹窗广告
  // 后台「广告配置」给的是一份 JSON：开启后按 delaySeconds 弹出，访客可关闭，本次浏览不再打扰。
  // 广告挂了不影响页面：请求失败就当没有广告。

  function initCornerAd() {
    getJson(ENDPOINTS.ads).then(function (data) {
      var ad = data && data.ad;
      if (!ad || !ad.enabled) return;
      if (!ad.title && !ad.body) return;
      if (sessionStorage.getItem('mb-ad-seen') === '1') return;
      var wait = Math.min(60, Math.max(0, Number(ad.delaySeconds) || 0)) * 1000;
      window.setTimeout(function () { showCornerAd(ad); }, wait);
    }).catch(function () { /* 没有广告也能正常浏览 */ });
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
      sessionStorage.setItem('mb-ad-seen', '1');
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

  // ---------------------------------------------------------------- 客服浮窗
  // 一枚机器人按钮，点开是联系方式的快捷入口；联系方式来自 /api/public/site，取不到就用兜底邮箱。

  function robotFace() {
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = '<rect x="4" y="7" width="16" height="12" rx="4" fill="#0b0d10"></rect>' +
      '<circle cx="9.5" cy="13" r="1.6" fill="#d7f7c8"></circle>' +
      '<circle cx="14.5" cy="13" r="1.6" fill="#d7f7c8"></circle>' +
      '<rect x="11" y="3.4" width="2" height="3.6" rx="1" fill="#0b0d10"></rect>' +
      '<circle cx="12" cy="3" r="1.5" fill="#0b0d10"></circle>';
    return svg;
  }

  function initHelpWidget() {
    if (document.querySelector('.mb-help')) return;
    var wrap = document.createElement('div');
    wrap.className = 'mb-help';

    var panel = document.createElement('div');
    panel.className = 'mb-help-panel';
    panel.id = 'mb-help-panel';
    panel.innerHTML = '<h3>MengBot 客服</h3><p>有问题随时找我们，工作时间内一般十分钟内回。</p>' +
      '<div class="mb-help-row"><b>邮箱</b><span data-help="email">—</span></div>' +
      '<div class="mb-help-row"><b>微信</b><span data-help="wechat">—</span></div>' +
      '<div class="mb-help-row"><b>时间</b><span data-help="hours">—</span></div>' +
      '<div class="mb-help-links"><a href="/contact.html">联系我们</a><a href="/business.html">商务合作</a></div>';

    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'mb-help-button';
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', 'mb-help-panel');
    var face = document.createElement('span');
    face.className = 'mb-help-face';
    face.appendChild(robotFace());
    var label = document.createElement('span');
    label.textContent = '找客服';
    button.appendChild(face);
    button.appendChild(label);

    button.addEventListener('click', function () {
      var open = panel.classList.toggle('open');
      button.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) fillHelpContacts();
    });
    on(document, 'keydown', function (event) {
      if (event.key === 'Escape' && panel.classList.contains('open')) {
        panel.classList.remove('open');
        button.setAttribute('aria-expanded', 'false');
      }
    });

    wrap.appendChild(panel);
    wrap.appendChild(button);
    document.body.appendChild(wrap);
  }

  var helpContactsLoaded = false;
  function fillHelpContacts() {
    if (helpContactsLoaded) return;
    helpContactsLoaded = true;
    getJson(ENDPOINTS.site).then(function (data) {
      var contacts = (data && data.contacts) || DEFAULT_SITE;
      var put = function (name, value) {
        var el = document.querySelector('[data-help="' + name + '"]');
        if (el) el.textContent = value || '暂未公开';
      };
      put('email', contacts.email);
      put('wechat', contacts.wechat);
      put('hours', contacts.hours);
    }).catch(function () {
      var put = function (name, value) {
        var el = document.querySelector('[data-help="' + name + '"]');
        if (el) el.textContent = value || '暂未公开';
      };
      put('email', DEFAULT_SITE.email);
      put('hours', DEFAULT_SITE.hours);
    });
  }

  // ---------------------------------------------------------------- 启动

  function boot() {
    initMenu();
    initAccount();
    initPricing();
    initSiteInfo();
    initLeadForm();
    initReveal();
    initCornerAd();
    initHelpWidget();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  // 埋点位置：引入统计脚本时在这里上报 pageview（不要写成 <script src> 的外链）。
  // window.__mengbotTrack && window.__mengbotTrack('pageview', { page: location.pathname });
})();
