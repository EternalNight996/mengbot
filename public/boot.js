(function () {
  var splash = document.getElementById("boot-splash");
  var fill = document.getElementById("boot-bar-fill");
  if (!splash || !fill) return;
  var value = 8;
  var timer = 0;
  var finished = false;
  var startedAt = Date.now();

  function step() {
    if (finished) return;
    value = Math.min(90, value + 3 + Math.random() * 7);
    fill.style.width = value + "%";
  }

  function finish() {
    if (finished) return;
    finished = true;
    clearInterval(timer);
    fill.style.width = "100%";
    // Keep the brand on screen briefly even when the app is already cached.
    var hold = Math.max(0, 700 - (Date.now() - startedAt));
    setTimeout(function () {
      splash.classList.add("hide");
      setTimeout(function () { if (splash.parentNode) splash.parentNode.removeChild(splash); }, 450);
    }, hold + 220);
  }

  window.__mengbotBootReady = finish;
  timer = setInterval(step, 160);
  step();
  // A failed chunk must never leave a blank screen behind the splash; slow links keep it while it loads.
  setTimeout(finish, 8000);
})();
