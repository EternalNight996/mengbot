(function () {
  'use strict';
  // The catalog's install links were written when the market was built. Point them at the domain this page is
  // served from, so one build serves mengbot.com.cn and mengbot.com.cn alike — and so switching the domain needs no
  // rebuild. Anything that is not a mengbot.<tld> address is left alone.
  (function followSiteDomain() {
    var host = location.hostname;
    var m = /^[a-z0-9-]+\.(mengbot\.(?:vip|com\.cn))$/.exec(host);
    if (!m) return;
    var domain = m[1];
    function rewrite(anchor) {
      var href = anchor.getAttribute('href');
      if (!href || href.indexOf('mengbot://install') !== 0) return;
      try {
        var link = new URL(href);
        var target = link.searchParams.get('url');
        if (!target) return;
        var parsed = new URL(target);
        var hosts = /^([a-z0-9-]+)\.mengbot\.(?:vip|com\.cn)$/.exec(parsed.hostname);
        if (!hosts) return;
        parsed.hostname = hosts[1] + '.' + domain;
        link.searchParams.set('url', parsed.href);
        anchor.setAttribute('href', link.href);
      } catch { /* a link this page cannot parse is left as it is. */ }
    }
    function sweep() { document.querySelectorAll('a[href^="mengbot://install"]').forEach(rewrite); }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', sweep);
    else sweep();
    // Later pages of a shelf arrive as JSON and are built after load: watch for them.
    new MutationObserver(sweep).observe(document.documentElement, { childList: true, subtree: true });
  })();
  // The first screen of a shelf is in the HTML; the rest of it arrives as one JSON the moment someone pages,
  // searches, filters or sorts. Building every shelf in full made /browse/ a 500KB page.
  var grid = document.getElementById('grid');
  if (!grid) return;
  var pager = document.getElementById('pager');
  var hint = document.getElementById('hint');
  var input = document.getElementById('q');
  var sortSel = document.getElementById('sort');
  var listUrl = grid.getAttribute('data-list') || '';
  var expected = Number(grid.getAttribute('data-total') || 0);
  var size = Number(pager && pager.getAttribute('data-page-size')) || 16;
  var params = new URLSearchParams(location.search);
  var initialSort = params.get('sort') || '';
  var page = Math.max(1, parseInt(params.get('page') || '1', 10) || 1);
  // Filters survive in the URL: a filtered shelf can be linked, and a deep link shows the same rows.
  var query = (params.get('q') || '').trim();
  var cat = params.get('cat') || null;
  var stats = {};
  var all = null;
  var loading = null;

  function readCard(el) {
    return {
      html: el.outerHTML,
      search: el.getAttribute('data-search') || '',
      cat: el.getAttribute('data-cat') || '',
      key: el.getAttribute('data-stats-key') || ''
    };
  }

  function parseCard(html) {
    var holder = document.createElement('div');
    holder.innerHTML = html;
    var el = holder.firstElementChild;
    return el ? readCard(el) : null;
  }

  var first = Array.prototype.slice.call(grid.querySelectorAll('.card')).map(readCard);

  function cards() { return all || first; }
  function needsMore() { return !all && first.length < expected; }

  function loadAll() {
    if (all) return Promise.resolve(all);
    if (!needsMore()) { all = first; return Promise.resolve(all); }
    if (!loading) {
      loading = fetch(listUrl)
        .then(function (response) { return response.ok ? response.json() : null; })
        .then(function (payload) {
          var list = payload && Array.isArray(payload.cards) ? payload.cards : [];
          all = list.map(parseCard).filter(Boolean);
          return all;
        })
        .catch(function () { all = first; return all; });
    }
    return loading;
  }

  function matches(item) {
    if (cat) {
      var want = cat.split('|');
      var have = (item.cat || '').split('|');
      if (!want.some(function (w) { return have.indexOf(w) >= 0; })) return false;
    }
    var q = (input && input.value || '').trim().toLowerCase();
    if (q && (item.search || '').indexOf(q) < 0) return false;
    return true;
  }

  function pageNumbers(total) {
    var out = [];
    var i;
    for (i = 1; i <= total; i++) {
      if (i === 1 || i === total || Math.abs(i - page) <= 1) out.push(i);
      else if (out[out.length - 1] !== '...') out.push('...');
    }
    return out;
  }

  function syncUrl() {
    var url = new URL(location.href);
    if (page > 1) url.searchParams.set('page', String(page)); else url.searchParams.delete('page');
    if (cat) url.searchParams.set('cat', cat); else url.searchParams.delete('cat');
    var typed = (input && input.value || '').trim();
    if (typed) url.searchParams.set('q', typed); else url.searchParams.delete('q');
    history.replaceState(null, '', url);
  }

  // Counts come from the unified API; the page's keys keep the singular kind (`skill:id`).
  fetch('https://api.mengbot.com.cn/api/v1/market/stats', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) {
    var raw = (j && j.counts) || {};
    var counts = {};
    Object.keys(raw).forEach(function (key) {
      var at = key.indexOf(':');
      if (at < 0) return;
      var type = key.slice(0, at);
      var kind = type === 'skills' ? 'skill' : type === 'apps' ? 'app' : type === 'teams' ? 'team' : type;
      counts[kind + ':' + key.slice(at + 1)] = raw[key];
    });
    stats = counts;
    if (sortSel && sortSel.value) applySort();
  }).catch(function () {});

  function score(card, field) {
    var row = stats[card.key] || {};
    return Number(row[field]) || 0;
  }

  function applySort() {
    var field = sortSel.value;
    page = 1;
    if (!field) { render(); return; }
    loadAll().then(function () {
      all = cards().slice().sort(function (a, b) {
        return score(b, field) - score(a, field) || (b.search || '').localeCompare(a.search || '');
      });
      paint();
    });
  }

  function paint() {
    var pool = cards();
    var list = pool.filter(matches);
    var known = all ? list.length : Math.max(list.length, expected);
    var total = Math.max(1, Math.ceil(known / size));
    if (page > total) page = total;
    var slice = list.slice((page - 1) * size, page * size);
    grid.innerHTML = slice.map(function (item) { return item.html; }).join('');
    if (typeof window.marketStatsRefresh === 'function') window.marketStatsRefresh();
    if (hint) hint.textContent = known + ' 条';
    syncUrl();
    if (!pager) return;
    pager.innerHTML = '';
    if (total <= 1) return;
    function button(label, target, cls) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      if (cls) b.className = cls;
      if (!cls && target === page) b.className = 'on';
      b.disabled = target === null;
      b.addEventListener('click', function () { page = target || 1; go(); });
      return b;
    }
    pager.appendChild(button('‹', page > 1 ? page - 1 : null));
    pageNumbers(total).forEach(function (n) {
      if (n === '...') {
        var s = document.createElement('span');
        s.className = 'ellipsis';
        s.textContent = '…';
        pager.appendChild(s);
      } else {
        pager.appendChild(button(String(n), n));
      }
    });
    pager.appendChild(button('›', page < total ? page + 1 : null));
  }

  // Any interaction that needs the whole shelf loads it first; the first screen needs nothing.
  function go() {
    if (needsMore()) {
      if (hint) hint.textContent = '加载中…';
      loadAll().then(paint);
      return;
    }
    paint();
  }

  if (input) input.addEventListener('input', function () { page = 1; go(); });
  if (sortSel) {
    if (initialSort) sortSel.value = initialSort;
    sortSel.addEventListener('change', function () { applySort(); syncSortUrl(); });
    syncSortUrl();
  }
  function syncSortUrl() {
    var url = new URL(location.href);
    var v = sortSel.value;
    if (v) url.searchParams.set('sort', v); else url.searchParams.delete('sort');
    history.replaceState(null, '', url);
  }

  document.querySelectorAll('[data-cat]').forEach(function (tag) {
    tag.addEventListener('click', function () {
      var value = tag.getAttribute('data-cat');
      cat = cat === value ? null : value;
      page = 1;
      document.querySelectorAll('[data-cat]').forEach(function (t) {
        t.classList.toggle('on', t.getAttribute('data-cat') === cat);
      });
      go();
    });
  });

  if (input && query) input.value = query;
  if (cat) {
    document.querySelectorAll('[data-cat]').forEach(function (t) {
      t.classList.toggle('on', t.getAttribute('data-cat') === cat);
    });
  }
  // A deep link to page 2+, a sort or a filter needs the whole shelf; the first screen never does.
  if (page > 1 || initialSort || query || cat) go(); else paint();
})();
