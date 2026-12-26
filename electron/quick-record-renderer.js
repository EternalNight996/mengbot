// Renderer for the MengBot recorder control bar. Runs sandboxed: it only talks to window.quickRecordNative and the
// pure UMD helpers in quick-record-core.cjs. The screen stream is pinned by the main process, cropped per frame onto an
// offscreen canvas and encoded with the built-in MediaRecorder (WebM, video only).
(function () {
  "use strict";
  var core = window.QuickRecordCore;
  var native = window.quickRecordNative;
  if (!core || !native) { document.body.dataset.phase = "failed"; var fallback = document.getElementById("label"); if (fallback) fallback.textContent = "录屏组件不可用"; return; }
  var elLabel = document.getElementById("label");
  var elTimer = document.getElementById("timer");
  var elNote = document.getElementById("note");
  var elDot = document.getElementById("dot");
  var btnToggle = document.getElementById("toggle");
  var btnStop = document.getElementById("stop");
  var btnCancel = document.getElementById("cancel");

  var config = null;
  var state = core.createRecorderState();
  var sourceStream = null;
  var canvasStream = null;
  var video = null;
  var canvas = null;
  var context = null;
  var crop = null;
  var recorder = null;
  var mimeType = "";
  var chunks = [];
  var drawing = false;
  var frameHandle = 0;
  var timerHandle = 0;
  var countdownHandle = 0;
  var countdownLeft = 0;
  var finalizing = false;

  function render(now) {
    var clock = now == null ? performance.now() : now;
    var phase = state.phase;
    document.body.dataset.phase = phase;
    elTimer.hidden = false; elNote.hidden = false; elDot.hidden = false;
    btnToggle.hidden = true; btnStop.hidden = true; btnCancel.hidden = false;
    btnToggle.disabled = false; btnStop.disabled = false; btnCancel.disabled = false;
    if (phase === "idle") { elLabel.textContent = "准备录制"; elTimer.textContent = "00:00"; }
    else if (phase === "countdown") { elLabel.textContent = "即将开始"; elTimer.textContent = countdownLeft > 0 ? countdownLeft + "s" : "…"; btnCancel.textContent = "取消"; }
    else if (phase === "recording") { elLabel.textContent = "录制中"; elTimer.textContent = core.formatElapsed(core.recorderElapsed(state, clock)); btnToggle.hidden = false; btnToggle.textContent = "暂停"; btnStop.hidden = false; btnStop.textContent = "停止并保存"; btnCancel.textContent = "取消"; }
    else if (phase === "paused") { elLabel.textContent = "已暂停"; elTimer.textContent = core.formatElapsed(core.recorderElapsed(state, clock)); btnToggle.hidden = false; btnToggle.textContent = "继续"; btnStop.hidden = false; btnStop.textContent = "停止并保存"; btnCancel.textContent = "取消"; }
    else if (phase === "saving") { elLabel.textContent = "正在保存…"; elTimer.textContent = core.formatElapsed(core.recorderElapsed(state, clock)); btnCancel.hidden = true; }
    else if (phase === "saved") { elLabel.textContent = "已保存到 视频/MengBot"; elTimer.hidden = true; elNote.hidden = true; btnCancel.hidden = true; }
    else if (phase === "failed") { elLabel.textContent = "录制失败"; elTimer.hidden = true; elNote.hidden = true; btnCancel.hidden = true; }
    else { elLabel.textContent = "已取消"; elTimer.hidden = true; elNote.hidden = true; btnToggle.hidden = true; btnStop.hidden = true; btnCancel.hidden = true; }
  }

  function drawFrame() {
    if (!context || !video || video.readyState < 2) return;
    try { context.drawImage(video, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.width, crop.height); } catch { /* a resizing source can skip one frame */ }
  }
  function startDrawing() {
    if (drawing) return;
    drawing = true;
    var loop = function () { if (!drawing) return; drawFrame(); frameHandle = requestAnimationFrame(loop); };
    drawFrame();
    frameHandle = requestAnimationFrame(loop);
  }
  function stopDrawing() { drawing = false; if (frameHandle) { cancelAnimationFrame(frameHandle); frameHandle = 0; } }
  function stopTimer() {
    if (timerHandle) { clearInterval(timerHandle); timerHandle = 0; }
    if (countdownHandle) { clearInterval(countdownHandle); countdownHandle = 0; }
  }
  function startTimer() {
    stopTimer();
    timerHandle = setInterval(function () {
      var now = performance.now();
      if (state.phase === "recording" && config && core.recorderElapsed(state, now) >= config.maxDurationMs) { void stopAndSave(); return; }
      render(now);
    }, 200);
  }
  function releaseTracks() {
    if (video) { try { video.pause(); } catch {} try { video.srcObject = null; } catch {} video = null; }
    var streams = [sourceStream, canvasStream];
    sourceStream = null; canvasStream = null;
    for (var i = 0; i < streams.length; i += 1) {
      var stream = streams[i];
      if (!stream) continue;
      stream.getTracks().forEach(function (track) { try { track.stop(); } catch {} });
    }
  }
  function stopRecorderSilently() {
    var active = recorder;
    recorder = null;
    if (!active) return;
    active.ondataavailable = null; active.onstop = null; active.onerror = null;
    if (active.state !== "inactive") { try { active.stop(); } catch {} }
  }

  async function fail(code) {
    if (state.phase === "saved" || state.phase === "cancelled" || state.phase === "failed") return;
    finalizing = true;
    state = core.transitionRecorder(state, { type: "FAIL", now: performance.now() });
    stopTimer(); stopDrawing(); stopRecorderSilently(); releaseTracks(); chunks = [];
    render();
    try { await native.fail(code); } catch {}
  }
  async function cancelRecording() {
    if (state.phase === "saved" || state.phase === "cancelled" || state.phase === "failed") return;
    finalizing = true;
    state = core.transitionRecorder(state, { type: "CANCEL", now: performance.now() });
    stopTimer(); stopDrawing(); stopRecorderSilently(); releaseTracks(); chunks = [];
    render();
    try { await native.cancel(); } catch {}
  }

  async function finalizeRecording() {
    if (finalizing) return;
    finalizing = true;
    stopTimer(); stopDrawing(); releaseTracks();
    if (state.phase === "recording" || state.phase === "paused") state = core.transitionRecorder(state, { type: "STOP", now: performance.now() });
    render();
    try {
      if (!chunks.length) { finalizing = false; await fail("empty-recording"); return; }
      var blobType = (mimeType || "video/webm").split(";")[0] || "video/webm";
      var blob = new Blob(chunks, { type: blobType });
      if (!(blob.size > 0)) { finalizing = false; await fail("empty-recording"); return; }
      var bytes = new Uint8Array(await blob.arrayBuffer());
      var result = await native.save({ bytes: bytes, mimeType: blob.type || mimeType, durationMs: state.elapsedMs, width: canvas ? canvas.width : 0, height: canvas ? canvas.height : 0 });
      if (result && result.ok) { state = core.transitionRecorder(state, { type: "SAVED" }); render(); elLabel.title = result.path || ""; }
      else { finalizing = false; await fail((result && result.code) || "save-failed"); }
    } catch { finalizing = false; await fail("save-failed"); }
  }

  async function stopAndSave() {
    if (state.phase !== "recording" && state.phase !== "paused") return;
    state = core.transitionRecorder(state, { type: "STOP", now: performance.now() });
    stopTimer(); stopDrawing(); render();
    var active = recorder;
    if (!active || active.state === "inactive") { void finalizeRecording(); return; }
    try {
      if (active.state === "paused") { try { active.resume(); } catch {} }
      active.stop();
    } catch { void finalizeRecording(); }
  }

  function beginRecorder() {
    if (state.phase !== "countdown") return;
    var supported = "";
    for (var i = 0; i < core.RECORDING_MIME_CANDIDATES.length; i += 1) { if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(core.RECORDING_MIME_CANDIDATES[i])) { supported = core.RECORDING_MIME_CANDIDATES[i]; break; } }
    if (typeof MediaRecorder === "undefined" || !supported) { void fail("unsupported-media-recorder"); return; }
    try {
      canvasStream = canvas.captureStream(Number(config.fps) || core.DEFAULT_FPS);
      recorder = new MediaRecorder(canvasStream, { mimeType: supported, videoBitsPerSecond: Number(config.videoBitsPerSecond) || core.DEFAULT_VIDEO_BPS });
      mimeType = recorder.mimeType || supported;
      recorder.ondataavailable = function (event) { if (event.data && event.data.size > 0) chunks.push(event.data); };
      recorder.onerror = function (event) { var error = event && event.error; void fail(error && error.name === "NotSupportedError" ? "unsupported-media-recorder" : "recorder-error"); };
      recorder.onstop = function () { void finalizeRecording(); };
      drawFrame();
      recorder.start(1000);
      state = core.transitionRecorder(state, { type: "COUNTDOWN_DONE", now: performance.now() });
      startTimer();
      render();
    } catch { void fail("recorder-start-failed"); }
  }

  function runCountdown() {
    var total = Math.max(0, Number(config.countdownMs) || 0);
    if (total <= 0) { beginRecorder(); return; }
    var endsAt = performance.now() + total;
    var tick = function () {
      if (state.phase !== "countdown") { if (countdownHandle) { clearInterval(countdownHandle); countdownHandle = 0; } return; }
      var remaining = endsAt - performance.now();
      countdownLeft = Math.max(1, Math.ceil(remaining / 1000));
      render();
      if (remaining <= 0) { clearInterval(countdownHandle); countdownHandle = 0; countdownLeft = 0; beginRecorder(); }
    };
    tick();
    if (state.phase === "countdown") countdownHandle = setInterval(tick, 100);
  }

  function waitForVideoWidth(target) {
    return new Promise(function (resolve) {
      var attempts = 0;
      var probe = function () {
        if (target.videoWidth > 0 && target.videoHeight > 0) { resolve(true); return; }
        attempts += 1;
        if (attempts >= 120) { resolve(false); return; }
        setTimeout(probe, 25);
      };
      probe();
    });
  }

  function handleTrackEnded() {
    if (state.phase === "countdown") void fail("capture-ended");
    else if (state.phase === "recording" || state.phase === "paused") void stopAndSave();
  }

  function classifyCaptureError(error) {
    var name = error && error.name;
    if (name === "NotAllowedError" || name === "SecurityError") return "capture-denied";
    if (name === "NotFoundError" || name === "DevicesNotFoundError") return "capture-unavailable";
    return "capture-failed";
  }

  async function run() {
    render();
    try { config = await native.init(); } catch { config = null; }
    if (!config || !config.region) { await fail("no-selection"); return; }
    state = core.transitionRecorder(state, { type: "START" });
    render();
    var fps = Number(config.fps) || core.DEFAULT_FPS;
    try {
      // getDisplayMedia (not getUserMedia) is what Electron routes to the session's setDisplayMediaRequestHandler. The main process answers only the active control window with the one screen source picked at selection time.
      sourceStream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: fps, max: fps } }, audio: false });
    } catch (error) { if (state.phase === "countdown") await fail(classifyCaptureError(error)); return; }
    if (state.phase !== "countdown") { releaseTracks(); return; }
    var track = sourceStream.getVideoTracks()[0];
    if (!track) { await fail("no-video-track"); return; }
    track.addEventListener("ended", handleTrackEnded);
    video = document.createElement("video");
    video.muted = true; video.playsInline = true; video.srcObject = sourceStream;
    try { await video.play(); } catch { if (state.phase === "countdown") await fail("video-play-failed"); return; }
    var ready = await waitForVideoWidth(video);
    if (state.phase !== "countdown") { releaseTracks(); return; }
    if (!ready) { await fail("no-video-frames"); return; }
    crop = core.cropRectForVideo(config.region, video.videoWidth, video.videoHeight);
    if (!crop) { await fail("invalid-region"); return; }
    canvas = document.getElementById("stage");
    canvas.width = crop.width; canvas.height = crop.height;
    try { context = canvas.getContext("2d", { alpha: false }); } catch { context = null; }
    if (!context) { await fail("canvas-unavailable"); return; }
    startDrawing();
    runCountdown();
  }

  btnToggle.addEventListener("click", function () {
    var now = performance.now();
    if (state.phase === "recording" && recorder) {
      try { recorder.pause(); } catch { return; }
      state = core.transitionRecorder(state, { type: "PAUSE", now: now });
      render(now);
    } else if (state.phase === "paused" && recorder) {
      try { recorder.resume(); } catch { return; }
      state = core.transitionRecorder(state, { type: "RESUME", now: now });
      render(now);
    }
  });
  btnStop.addEventListener("click", function () { void stopAndSave(); });
  btnCancel.addEventListener("click", function () { void cancelRecording(); });
  window.addEventListener("keydown", function (event) {
    if (event.key === "Escape") { event.preventDefault(); void cancelRecording(); }
  });
  function releaseOnExit() {
    if (state.phase === "saved" || state.phase === "cancelled" || state.phase === "failed") { stopTimer(); stopDrawing(); releaseTracks(); return; }
    finalizing = true;
    stopTimer(); stopDrawing(); stopRecorderSilently(); releaseTracks();
  }
  window.addEventListener("beforeunload", releaseOnExit);
  window.addEventListener("pagehide", releaseOnExit);
  void run();
})();
