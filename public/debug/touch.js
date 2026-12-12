(function () {
  var logEl = document.getElementById("log");
  var events = [];
  var lines = [];
  var startHeight = 0;

  function stamp() { return new Date().toISOString().slice(11, 23); }
  // Remote report: a GET to /_diag?... lands in the edge access log, so the container's behaviour can be read
  // server-side without asking anyone to copy text off a phone.
  function beacon(kind, extra) {
    var q = "ev=" + encodeURIComponent(kind)
      + "&ua=" + encodeURIComponent(navigator.userAgent.slice(0, 110))
      + "&sa=" + (window.navigator.standalone ? "1" : "0")
      + "&sw=" + (navigator.serviceWorker && navigator.serviceWorker.controller ? "1" : "0")
      + "&vw=" + window.innerWidth + "x" + window.innerHeight
      + "&vh=" + (window.visualViewport ? Math.round(window.visualViewport.height) : 0)
      + "&dpr=" + (window.devicePixelRatio || 1)
      + (extra || "")
      + "&ts=" + Date.now();
    try { (new Image()).src = "/_diag?" + q; } catch { /* nothing to do */ }
  }
  function add(text) {
    lines.push(stamp() + " " + text);
    if (lines.length > 60) lines.shift();
    logEl.textContent = lines.join("\n");
  }
  function active() {
    var a = document.activeElement;
    return a ? (a.tagName + (a.id ? "#" + a.id : "")) : "none";
  }

  var env = [
    "UA: " + navigator.userAgent,
    "standalone: " + (window.navigator.standalone ? "yes" : "no"),
    "viewport: " + window.innerWidth + "x" + window.innerHeight,
    "visualViewport: " + (window.visualViewport ? Math.round(window.visualViewport.width) + "x" + Math.round(window.visualViewport.height) : "n/a"),
    "touch points: " + (navigator.maxTouchPoints || 0),
    "coarse pointer: " + (window.matchMedia("(pointer: coarse)").matches ? "yes" : "no"),
    "service worker: " + (navigator.serviceWorker && navigator.serviceWorker.controller ? "controlled" : "not controlled"),
    "focusable probe: " + ("ontouchstart" in window ? "touch events" : "no touch events")
  ].join("\n");
  document.getElementById("env").textContent = env;
  startHeight = window.visualViewport ? window.visualViewport.height : window.innerHeight;

  ["touchstart", "touchend", "pointerdown", "mousedown", "click", "focusin", "focusout", "blur"].forEach(function (type) {
    window.addEventListener(type, function (e) {
      var t = e.target;
      events.push(type + ":" + t.tagName + (t.id ? "#" + t.id : ""));
      if (type === "click" || type === "touchend") beacon(type, "&tgt=" + encodeURIComponent(t.tagName + (t.id ? "#" + t.id : "")));
      add(type + " -> " + t.tagName + (t.id ? "#" + t.id : "") + " | active=" + active() + " | defaultPrevented=" + e.defaultPrevented);
    }, true);
  });

  // The keyboard is not directly observable, but the visual viewport shrinks when it opens.
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", function () {
      var h = Math.round(window.visualViewport.height);
      add("visualViewport resize -> " + h + " (start " + Math.round(startHeight) + ")" + (h < startHeight - 80 ? "  [keyboard seems OPEN]" : ""));
    });
  }

  var plain = document.getElementById("plain");
  plain.addEventListener("focus", function () { add("plain focus -> active=" + active()); });
  document.getElementById("btn").addEventListener("click", function () {
    add("button click -> calling plain.focus()");
    plain.focus();
    setTimeout(function () { add("after focus(): active=" + active() + ", hasFocus=" + document.hasFocus()); }, 50);
  });

  document.getElementById("copy").addEventListener("click", function () {
    var payload = env + "\n\n" + lines.join("\n");
    document.getElementById("report").textContent = payload;
    if (navigator.clipboard) navigator.clipboard.writeText(payload).catch(function () {});
  });

  // What is actually under the finger: the decisive line when a tap "does nothing".
  window.addEventListener("touchstart", function (e) {
    var touch = e.touches && e.touches[0];
    if (!touch) return;
    var x = Math.round(touch.clientX), y = Math.round(touch.clientY);
    var stack = document.elementsFromPoint(x, y).slice(0, 5).map(function (el) {
      return el.tagName + (el.id ? "#" + el.id : "") + (typeof el.className === "string" && el.className ? "." + el.className.split(" ")[0] : "");
    });
    add("touch " + x + "," + y + " top=" + stack.join(" > "));
    beacon("touch", "&x=" + x + "&y=" + y + "&stk=" + encodeURIComponent(stack.join("|").slice(0, 120)));
  }, true);

  beacon("load");
  add("page ready, active=" + active());
})();
