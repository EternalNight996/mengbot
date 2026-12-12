(function () {
  'use strict';
  function copyText(text, btn) {
    function done() {
      if (!btn) return;
      var old = btn.textContent;
      btn.textContent = '已复制';
      btn.classList.add('ok');
      setTimeout(function () { btn.textContent = old; btn.classList.remove('ok'); }, 1400);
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
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(fallback);
    } else {
      fallback();
    }
  }
  document.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-copy]');
    if (!btn) return;
    e.preventDefault();
    var target = btn.getAttribute('data-copy-target');
    var text = btn.getAttribute('data-copy-text');
    if (!text && target) {
      var el = document.getElementById(target);
      text = el ? el.textContent : '';
    }
    if (!text) {
      var box = btn.closest('.prompt');
      var pre = box && box.querySelector('pre');
      text = pre ? pre.textContent : '';
    }
    if (text) copyText(text, btn);
  });
})();
