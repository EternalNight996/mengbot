(function () {
  'use strict';
  // The index is fetched on the first keystroke, not inlined: search.html used to carry every card's summary.
  var grid = document.getElementById('grid');
  if (!grid) return;
  var indexUrl = grid.getAttribute('data-index') || '';
  var q = document.getElementById('q');
  var hint = document.getElementById('hint');
  var index = null;
  var loading = null;
  var esc = function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };

  function load() {
    if (index) return Promise.resolve(index);
    if (!loading) {
      loading = fetch(indexUrl)
        .then(function (response) { return response.ok ? response.json() : []; })
        .then(function (payload) { index = Array.isArray(payload) ? payload : []; return index; })
        .catch(function () { index = []; return index; });
    }
    return loading;
  }

  function paint() {
    var v = (q && q.value || '').trim().toLowerCase();
    var hits = index.filter(function (x) {
      return !v || (x.t + ' ' + x.s + ' ' + x.k + ' ' + (x.c || '')).toLowerCase().indexOf(v) >= 0;
    });
    if (hint) hint.textContent = hits.length + ' 条';
    grid.innerHTML = hits.map(function (x) {
      return '<a class="card" href="' + x.u + '"><h3>' + esc(x.t) + '</h3><p>' + esc(x.s) + '</p><div class="meta"><span class="chip">' + esc(x.k) + '</span><span class="chip chip-cn">' + esc(x.c || '') + '</span></div></a>';
    }).join('');
  }

  function render() {
    if (!index) {
      if (hint) hint.textContent = '加载中…';
      load().then(paint);
      return;
    }
    paint();
  }

  if (q) q.addEventListener('input', render);
  render();
})();
