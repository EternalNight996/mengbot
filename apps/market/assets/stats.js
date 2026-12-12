(function () {
  'use strict';
  // Counts, views and likes come from the unified API, like every other consumer of the market. The storefront stays
  // static; only these numbers and the two interactions travel.
  var API = 'https://api.mengbot.com.cn/api/v1/market';
  var SINGULAR = { skills: 'skill', apps: 'app', mcp: 'mcp', teams: 'team', staff: 'staff' };
  var PLURAL = { skill: 'skills', app: 'apps', mcp: 'mcp', team: 'teams', staff: 'staff' };
  var fmt = function (n) { n = Number(n) || 0; return n >= 10000 ? (n / 10000).toFixed(1).replace(/\.0$/, '') + '万' : String(n); };
  // The rail's site numbers come from the same API host; the local preview server answers the same shape itself.
  var SITE_API = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) ? '/api/overview' : API + '/overview';
  var nodes = document.querySelectorAll('[data-stats-key]');
  var detail = document.querySelector('[data-view-key]');
  var siteNodes = document.querySelectorAll('[data-site]');
  // The list paints new cards when someone pages or searches; it asks this to fill their counts from the same read.
  var latest = {};
  window.marketStatsRefresh = function () { apply(latest); };
  if (!nodes.length && !detail && !siteNodes.length) return;

  function splitKey(raw) {
    var at = String(raw || '').indexOf(':');
    if (at < 0) return null;
    return { type: PLURAL[raw.slice(0, at)] || raw.slice(0, at), id: raw.slice(at + 1) };
  }

  function actor() {
    try {
      var id = localStorage.getItem('market-actor');
      if (!id) {
        id = Math.random().toString(36).slice(2) + Date.now().toString(36);
        localStorage.setItem('market-actor', id);
      }
      return id;
    } catch { return 'anon'; }
  }

  function post(kind, key) {
    var parts = splitKey(key);
    if (!parts) return Promise.resolve(false);
    return fetch(API + '/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: parts.type, id: parts.id, kind: kind, actor: actor(), client: 'web' }),
    }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
  }

  function apply(counts) {
    latest = counts || {};
    document.querySelectorAll('[data-stats-key]').forEach(function (el) {
      var raw = el.getAttribute('data-stats-key');
      var parts = splitKey(raw);
      var row = (parts && counts[parts.type + ':' + parts.id]) || { likes: 0, views: 0 };
      var likeEl = el.querySelector('[data-stat="likes"]');
      var viewEl = el.querySelector('[data-stat="views"]');
      if (likeEl) likeEl.textContent = fmt(row.likes);
      if (viewEl) viewEl.textContent = fmt(row.views);
    });
  }

  fetch(API + '/stats', { cache: 'no-store' })
    .then(function (r) { return r.json(); })
    .then(function (j) {
      var counts = {};
      Object.keys(j.counts || {}).forEach(function (key) {
        var at = key.indexOf(':');
        if (at < 0) return;
        counts[SINGULAR[key.slice(0, at)] + ':' + key.slice(at + 1)] = j.counts[key];
      });
      apply(counts);
    })
    .catch(function () { apply({}); });

  // Site-wide numbers: all-time pageviews, today's pageviews, and who is on the site right now.
  function setSite(key, value) {
    document.querySelectorAll('[data-site="' + key + '"]').forEach(function (el) {
      el.textContent = value === null || value === undefined || value === '' ? '—' : fmt(value);
    });
  }

  // Read once per page load and left alone: no timer, no polling. A refresh or a navigation is what updates it, so
  // what people read stays put while they are on the page.
  function loadSite() {
    if (!siteNodes.length) return;
    fetch(SITE_API, { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (!j) return;
        var views = j.pageviews || {};
        setSite('total', views.total);
        setSite('today', views.today);
        setSite('online', j.online);
      })
      .catch(function () {});
  }

  loadSite();

  if (detail) {
    var vkey = detail.getAttribute('data-view-key');
    if (!sessionStorage.getItem('viewed:' + vkey)) {
      post('view', vkey).then(function (accepted) { if (accepted) sessionStorage.setItem('viewed:' + vkey, '1'); });
    }
  }

  document.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-like-key]');
    if (!btn) return;
    e.preventDefault();
    var key = btn.getAttribute('data-like-key');
    if (localStorage.getItem('liked:' + key)) { btn.classList.add('liked'); return; }
    post('like', key).then(function (result) {
      if (!result) return;
      localStorage.setItem('liked:' + key, '1');
      btn.classList.add('liked');
      var badge = btn.querySelector('[data-stat="likes"]');
      if (badge && result.stats) badge.textContent = fmt(result.stats.likes);
    });
  });
})();
