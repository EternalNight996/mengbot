(function () {
  'use strict';
  var BASE = location.pathname.indexOf('/intl/') === 0 ? '/intl' : '';
  var DOWNLOAD = BASE + '/download';
  var TIMEOUT = 2500;
  // 页面被嵌进 MengBot 的"应用商城"面板时，客户端自己接管这条 mengbot:// 链接：不必再提示"可能没装客户端"。
  var embedded = true;
  try { embedded = window.self !== window.top; } catch { embedded = true; }

  function copyText(text, btn) {
    function done() {
      if (!btn) return;
      btn.textContent = '已复制';
      setTimeout(function () { btn.textContent = '复制链接'; }, 1400);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(fallback);
    } else {
      fallback();
    }
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); done(); } catch { /* the old copy path is best effort */ }
      document.body.removeChild(ta);
    }
  }

  document.addEventListener('click', function (e) {
    var link = e.target.closest('[data-app-link]');
    if (!link) return;
    var wrap = link.closest('.detail') || document;
    var hint = wrap.querySelector('.app-fallback');
    if (!hint) return;
    if (embedded) return;
    hint.hidden = true;
    var href = link.getAttribute('href') || 'mengbot://';
    var opened = false;
    function cleanup() {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('blur', onHide);
    }
    function onHide() { opened = true; cleanup(); }
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('blur', onHide);
    setTimeout(function () {
      cleanup();
      if (opened || document.hidden || !document.hasFocus()) return;
      hint.hidden = false;
      hint.innerHTML = '已尝试打开 MengBot。如果窗口没有出现，可能是客户端未安装或被系统拦截：' +
        '<a href="' + DOWNLOAD + '">下载桌面端</a>' +
        ' · <button type="button" class="fallback-copy">复制链接</button>' +
        '<button type="button" class="fallback-close" aria-label="关闭">×</button>';
      var btn = hint.querySelector('.fallback-copy');
      if (btn) btn.addEventListener('click', function () { copyText(href, btn); });
    }, TIMEOUT);
  });

  document.addEventListener('click', function (e) {
    var close = e.target.closest('.fallback-close');
    if (!close) return;
    var box = close.closest('.app-fallback');
    if (box) box.hidden = true;
  });
})();
