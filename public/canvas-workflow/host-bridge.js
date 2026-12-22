/*
 * Loaded after runtime.js, both when the canvas is embedded and when this
 * directory is opened directly for inspection. Only an embedded canvas
 * forwards its own tool navigation to the MengBot host.
 */
(function () {
  "use strict";

  var RUNTIME_SOURCE = "mengbot-canvas-runtime";
  var DESTINATIONS = {
    "指挥中心": "team-map",
    "自动化": "routines",
    "文件": "files",
    "云管理台": "cloud-console"
  };

  function isEmbedded() {
    return window.parent !== window;
  }

  function post(message) {
    if (!isEmbedded()) return;
    try {
      window.parent.postMessage(message, "*");
    } catch {
      // A host that went away while the runtime was posting simply gets no message.
    }
  }

  document.addEventListener("click", function (event) {
    if (!isEmbedded()) return;
    var target = event.target;
    var button = target && target.closest ? target.closest(".side-tools .tool-item") : null;
    if (!button || button.classList.contains("is-active") || button.getAttribute("aria-current") === "page") return;
    var label = button.querySelector(".tool-name");
    var name = label ? (label.textContent || "").trim() : "";
    var view = Object.prototype.hasOwnProperty.call(DESTINATIONS, name) ? DESTINATIONS[name] : null;
    if (!view) return;

    event.preventDefault();
    event.stopPropagation();
    if (typeof event.stopImmediatePropagation === "function") event.stopImmediatePropagation();
    post({ source: RUNTIME_SOURCE, type: "navigate", view: view });
  }, true);

  post({ source: RUNTIME_SOURCE, type: window.__MENG_LIVING__ ? "ready" : "error" });
})();
