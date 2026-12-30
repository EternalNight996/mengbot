// Renderer for the MengBot recorder control bar. Runs sandboxed: it only talks to window.quickRecordNative and the
// pure UMD helpers in quick-record-core.cjs. The screen stream is pinned by the main process (plus system loopback audio
// on Windows); microphone capture is requested separately. Audio sources are mixed through Web Audio into the recorder,
// never played back through speakers. Canvas frames are cropped to the chosen region and encoded as WebM (VP9/VP8,
// Opus when audio exists); the main process converts the saved WebM to MP4 (or keeps WebM on fallback).
(function () {
  "use strict";
  var core = window.QuickRecordCore;
  var native = window.quickRecordNative;
  if (!core || !native) { document.body.dataset.phase = "failed"; var fallback = document.getElementById("label"); if (fallback) fallback.textContent = "录屏组件不可用"; return; }
  var elLabel = document.getElementById("label");
  var elTimer = document.getElementById("timer");
  var elDot = document.getElementById("dot");
  var elAudioSystem = document.getElementById("audio-system");
  var elAudioMic = document.getElementById("audio-mic");
  var elAudioState = document.getElementById("audio-state");
  var elQualityState = document.getElementById("quality-state");
  var btnToggle = document.getElementById("toggle");
  var btnStop = document.getElementById("stop");
  var btnCancel = document.getElementById("cancel");
  var AudioCtor = window.AudioContext || window.webkitAudioContext;

  var config = null;
  var state = core.createRecorderState();
  var sourceStream = null;
  var micStream = null;
  var canvasStream = null;
  var video = null;
  var canvas = null;
  var context = null;
  var crop = null;
  var outputSize = null;
  var constraintFps = core.DEFAULT_FPS;
  var captureFps = core.DEFAULT_FPS;
  var finalVideoBitsPerSecond = core.DEFAULT_VIDEO_BPS;
  var actualBitratePixelFactor = 1;
  var recordingStartedAtEpoch = 0;
  var recordingStoppedAtEpoch = 0;
  var recorder = null;
  var mimeType = "";
  var chunks = [];
  var drawing = false;
  var frameHandle = 0;
  var timerHandle = 0;
  var countdownHandle = 0;
  var countdownLeft = 0;
  var finalizing = false;
  // Streaming to main while recording: every 1s chunk is forwarded in order (raw WebM tee + live hardware encode).
  var streamForward = Promise.resolve();
  var streamFailed = false;
  var streamedBytes = 0;
  var streaming = Boolean(native && typeof native.chunk === "function");
  var reportedPhase = "";
  var fallbackDrawHandle = 0;
  var audioContext = null;
  var audioDestination = null;
  var audioSourceNodes = [];
  var audioGains = { system: null, mic: null };
  // state: pending (probing) | on | off (available, user muted) | unavailable | denied
  var audio = {
    system: { state: "pending", enabled: true, reason: "" },
    mic: { state: "pending", enabled: true, reason: "" },
  };

  function audioName(kind) { return kind === "system" ? "系统声音" : "麦克风"; }
  function audioButtonText(kind) {
    var a = audio[kind], name = audioName(kind);
    if (a.state === "on") return name;
    if (a.state === "off") return name + " 关";
    if (a.state === "unavailable" || a.state === "denied") return name + " 不可用";
    return name + "…";
  }
  function audioButtonTitle(kind) {
    var a = audio[kind], name = audioName(kind);
    if (a.state === "on") return name + "：正在录入，点击可静音";
    if (a.state === "off") return name + "：已静音，点击可重新开启";
    if (a.state === "denied") return name + "不可用：" + (a.reason || "权限被拒绝，录制将不含该声音");
    if (a.state === "unavailable") return name + "不可用：" + (a.reason || "未检测到可用的声音设备，仅录制画面");
    return name + "：正在准备…";
  }
  function audioSummary() {
    var system = audio.system.state === "on", mic = audio.mic.state === "on";
    if (system && mic) return "系统声音 + 麦克风";
    if (system) return "仅系统声音";
    if (mic) return "仅麦克风";
    if (audio.system.state === "pending" || audio.mic.state === "pending") return "正在准备声音…";
    return "仅画面 · 无声音";
  }
  function activeAudioInfo() { return { system: audio.system.state === "on", mic: audio.mic.state === "on" }; }
  function renderAudio(phase) {
    var interactive = phase === "countdown" || phase === "recording" || phase === "paused";
    var hidden = phase === "saved" || phase === "failed" || phase === "cancelled";
    var buttons = [["system", elAudioSystem], ["mic", elAudioMic]];
    for (var i = 0; i < buttons.length; i += 1) {
      var kind = buttons[i][0], button = buttons[i][1], a = audio[kind];
      if (!button) continue;
      button.hidden = hidden;
      button.textContent = audioButtonText(kind);
      button.title = audioButtonTitle(kind);
      button.classList.toggle("on", a.state === "on");
      button.classList.toggle("off", a.state === "off");
      button.classList.toggle("unavailable", a.state === "unavailable" || a.state === "denied");
      button.disabled = !interactive || !(a.state === "on" || a.state === "off");
      button.setAttribute("aria-pressed", a.state === "on" ? "true" : "false");
      button.setAttribute("aria-label", audioButtonTitle(kind));
    }
    if (elAudioState) {
      elAudioState.hidden = hidden;
      elAudioState.textContent = phase === "idle" ? "正在准备声音…" : audioSummary();
    }
  }

  function render(now) {
    var clock = now == null ? performance.now() : now;
    var phase = state.phase;
    document.body.dataset.phase = phase;
    // Report every phase transition once to the main process: it hides the bar when "recording" starts (revealing it only
    // when the pointer reaches the top strip) and keeps it visible through countdown, pause and save.
    if (phase !== reportedPhase) {
      reportedPhase = phase;
      if (native && typeof native.phase === "function") {
        try { var phaseReport = native.phase(phase); if (phaseReport && phaseReport.catch) phaseReport.catch(function () {}); } catch {}
      }
    }
    elTimer.hidden = false; elDot.hidden = false;
    btnToggle.hidden = true; btnStop.hidden = true; btnCancel.hidden = false;
    btnToggle.disabled = false; btnStop.disabled = false; btnCancel.disabled = false;
    if (phase === "idle") { elLabel.textContent = "准备录制"; elTimer.textContent = "00:00"; }
    else if (phase === "countdown") { elLabel.textContent = "即将开始"; elTimer.textContent = countdownLeft > 0 ? countdownLeft + "s" : "…"; btnCancel.textContent = "取消"; }
    else if (phase === "recording") { elLabel.textContent = "录制中"; elTimer.textContent = core.formatElapsed(core.recorderElapsed(state, clock)); btnToggle.hidden = false; btnToggle.textContent = "暂停"; btnStop.hidden = false; btnStop.textContent = "停止并保存"; btnCancel.textContent = "取消"; }
    else if (phase === "paused") { elLabel.textContent = "已暂停"; elTimer.textContent = core.formatElapsed(core.recorderElapsed(state, clock)); btnToggle.hidden = false; btnToggle.textContent = "继续"; btnStop.hidden = false; btnStop.textContent = "停止并保存"; btnCancel.textContent = "取消"; }
    else if (phase === "saving") { elLabel.textContent = "正在保存 / 转换…"; elTimer.textContent = core.formatElapsed(core.recorderElapsed(state, clock)); btnCancel.hidden = true; }
    else if (phase === "saved") { elLabel.textContent = "已保存"; elTimer.hidden = true; btnCancel.hidden = true; }
    else if (phase === "failed") { elLabel.textContent = "录制失败"; elTimer.hidden = true; btnCancel.hidden = true; }
    else { elLabel.textContent = "已取消"; elTimer.hidden = true; btnToggle.hidden = true; btnStop.hidden = true; btnCancel.hidden = true; }
    renderAudio(phase);
    if (elQualityState) {
      var summary = config && config.settings && config.settings.summary ? config.settings.summary : "";
      elQualityState.hidden = !summary;
      elQualityState.textContent = summary;
      elQualityState.title = summary ? "录屏规格：" + summary + "（在截图选区工具栏的“⚙ 录屏设置”中修改）" : "";
    }
  }

  // The local chunks stay in memory as the fallback; a failed forward simply makes finalize send the whole blob.
  function forwardChunk(data) {
    if (!streaming) return;
    streamForward = streamForward.then(function () { return data.arrayBuffer(); }).then(function (buffer) {
      if (streamFailed) return;
      try { native.chunk(buffer); streamedBytes += buffer.byteLength; } catch { streamFailed = true; }
    }).catch(function () { streamFailed = true; });
  }
  function drawFrame() {
    if (!context || !video || !crop || !outputSize || video.readyState < 2) return;
    try { context.drawImage(video, crop.x, crop.y, crop.width, crop.height, 0, 0, outputSize.width, outputSize.height); } catch { /* a resizing source can skip one frame */ }
  }
  function startDrawing() {
    if (drawing) return;
    drawing = true;
    var loop = function () { if (!drawing) return; if (!document.hidden) drawFrame(); frameHandle = requestAnimationFrame(loop); };
    drawFrame();
    frameHandle = requestAnimationFrame(loop);
    // While recording the bar window is hidden; requestAnimationFrame may pause for hidden windows, so a timer keeps
    // feeding the canvas at up to 60fps while document.hidden. MediaRecorder samples that canvas through captureStream.
    fallbackDrawHandle = setInterval(function () { if (drawing && document.hidden) drawFrame(); }, 16);
  }
  function stopDrawing() {
    drawing = false;
    if (frameHandle) { cancelAnimationFrame(frameHandle); frameHandle = 0; }
    if (fallbackDrawHandle) { clearInterval(fallbackDrawHandle); fallbackDrawHandle = 0; }
  }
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
  function applyAudioGains() {
    for (var kind in audioGains) {
      var gain = audioGains[kind];
      if (!gain) continue;
      try { gain.gain.value = audio[kind].state === "on" ? 1 : 0; } catch { /* context closed */ }
    }
  }
  function releaseTracks() {
    if (video) { try { video.pause(); } catch {} try { video.srcObject = null; } catch {} video = null; }
    for (var i = 0; i < audioSourceNodes.length; i += 1) { try { audioSourceNodes[i].disconnect(); } catch {} }
    audioSourceNodes = [];
    for (var kind in audioGains) { var gain = audioGains[kind]; if (gain) { try { gain.disconnect(); } catch {} } audioGains[kind] = null; }
    var streams = [sourceStream, canvasStream, micStream];
    sourceStream = null; canvasStream = null; micStream = null; audioDestination = null;
    for (var j = 0; j < streams.length; j += 1) {
      var stream = streams[j];
      if (!stream) continue;
      stream.getTracks().forEach(function (track) { try { track.stop(); } catch {} });
    }
    if (audioContext) {
      var closing = audioContext;
      audioContext = null;
      try { var closingPromise = closing.close(); if (closingPromise && closingPromise.catch) closingPromise.catch(function () {}); } catch {}
    }
  }
  function stopRecorderSilently() {
    var active = recorder;
    recorder = null;
    if (!active) return;
    active.ondataavailable = null; active.onstop = null; active.onerror = null;
    if (active.state !== "inactive") { try { active.stop(); } catch {} }
  }

  // Short, non-sensitive description of a DOMException / Error for the main-process log (never shown verbatim to the person).
  function describeError(error) {
    if (!error) return "";
    var name = String(error.name || "");
    var message = String(error.message || "");
    if (name && message) return name + ": " + message;
    return name || message || String(error);
  }
  async function fail(code, detail) {
    if (state.phase === "saved" || state.phase === "cancelled" || state.phase === "failed") return;
    finalizing = true;
    state = core.transitionRecorder(state, { type: "FAIL", now: performance.now() });
    stopTimer(); stopDrawing(); stopRecorderSilently(); releaseTracks(); chunks = [];
    render();
    try { await native.fail(code, detail || ""); } catch {}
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
    var audioInfo = activeAudioInfo();
    var hadAudioTrack = Boolean(audioGains.system || audioGains.mic);
    stopTimer(); stopDrawing(); releaseTracks();
    if (state.phase === "recording" || state.phase === "paused") state = core.transitionRecorder(state, { type: "STOP", now: performance.now() });
    render();
    try {
      if (!chunks.length) { finalizing = false; await fail("empty-recording"); return; }
      var blobType = (mimeType || "video/webm").split(";")[0] || "video/webm";
      var blob = new Blob(chunks, { type: blobType });
      if (!(blob.size > 0)) { finalizing = false; await fail("empty-recording"); return; }
      // When every chunk was forwarded, main already has the raw WebM and (with a hardware encoder) the MP4 nearly done:
      // save only hands over the metadata. Anything uncertain falls back to the proven whole-blob upload.
      var useStream = streaming && !streamFailed;
      if (useStream) { await streamForward; if (streamFailed || streamedBytes < 64 || streamedBytes !== blob.size) useStream = false; }
      var payload = {
        bytes: useStream ? null : new Uint8Array(await blob.arrayBuffer()), streamed: useStream, streamedBytes: useStream ? streamedBytes : 0, mimeType: blob.type || mimeType, durationMs: state.elapsedMs,
        width: canvas ? canvas.width : 0, height: canvas ? canvas.height : 0, sourceWidth: crop ? crop.width : 0, sourceHeight: crop ? crop.height : 0,
        fps: captureFps, requestedFps: constraintFps, captureFps: captureFps, videoBitsPerSecond: finalVideoBitsPerSecond,
        outputWidth: canvas ? canvas.width : 0, outputHeight: canvas ? canvas.height : 0, pixelBitrateFactor: actualBitratePixelFactor,
        baseBitsPerPixel: finalVideoBitsPerSecond / Math.max(1, (canvas ? canvas.width : 1) * (canvas ? canvas.height : 1) * captureFps), audio: audioInfo, audioTrack: hadAudioTrack,
        startedAtEpochMs: recordingStartedAtEpoch, stoppedAtEpochMs: recordingStoppedAtEpoch || Date.now(),
      };
      var result = await native.save(payload);
      if (useStream && result && !result.ok && result.code === "invalid-size") {
        // Main never received the stream (e.g. it restarted its live sink): retry once with the complete blob.
        payload.bytes = new Uint8Array(await blob.arrayBuffer());
        payload.streamed = false;
        result = await native.save(payload);
      }
      if (result && result.ok) {
        state = core.transitionRecorder(state, { type: "SAVED" });
        render();
        elLabel.textContent = result.format === "mp4" ? "已保存为 MP4" : "已保存为 WebM";
        elLabel.title = result.path || "";
      } else { finalizing = false; await fail((result && result.code) || "save-failed", (result && (result.detail || result.message)) || ""); }
    } catch (error) { finalizing = false; await fail("save-failed", describeError(error)); }
  }

  async function stopAndSave() {
    if (state.phase !== "recording" && state.phase !== "paused") return;
    recordingStoppedAtEpoch = Date.now();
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
    var mixedAudio = audioDestination ? audioDestination.stream.getAudioTracks() : [];
    var hasAudio = Boolean(audioGains.system || audioGains.mic) && mixedAudio.length > 0;
    var supported = core.preferredRecordingMime(hasAudio, function (candidate) { return typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(candidate); });
    if (typeof MediaRecorder === "undefined" || !supported) { void fail("unsupported-media-recorder"); return; }
    try {
      captureFps = Number(config.fps) || core.DEFAULT_FPS;
      // The quality profile only picks the base rate/CRF/preset. Bitrate follows the ACTUAL output canvas pixels after
      // the resolution cap was applied (e.g. a 1080p screen capped at 4K still delivers 1728x972 -> 6 Mbps Standard).
      var encodedWidth = outputSize ? outputSize.width : canvas.width;
      var encodedHeight = outputSize ? outputSize.height : canvas.height;
      finalVideoBitsPerSecond = core.computeVideoBitsPerSecond({ quality: config.settings ? config.settings.quality : "standard", fps: captureFps, width: encodedWidth, height: encodedHeight });
      actualBitratePixelFactor = core.videoBitrateFactor(encodedWidth, encodedHeight);
      canvasStream = canvas.captureStream(captureFps);
      if (hasAudio) canvasStream.addTrack(mixedAudio[0]);
      var options = { mimeType: supported, videoBitsPerSecond: finalVideoBitsPerSecond };
      if (hasAudio) options.audioBitsPerSecond = Number(config.audioBitsPerSecond) || core.DEFAULT_AUDIO_BPS;
      recorder = new MediaRecorder(canvasStream, options);
      mimeType = recorder.mimeType || supported;
      recorder.ondataavailable = function (event) { if (event.data && event.data.size > 0) { chunks.push(event.data); forwardChunk(event.data); } };
      recorder.onerror = function (event) { var error = event && event.error; void fail(error && error.name === "NotSupportedError" ? "unsupported-media-recorder" : "recorder-error", describeError(error)); };
      recorder.onstop = function () { void finalizeRecording(); };
      drawFrame();
      recorder.start(1000);
      state = core.transitionRecorder(state, { type: "COUNTDOWN_DONE", now: performance.now() });
      recordingStartedAtEpoch = Date.now();
      startTimer();
      render();
    } catch (error) { void fail("recorder-start-failed", describeError(error)); }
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
  function markAudioUnavailable(kind, reason) {
    var a = audio[kind];
    if (a.state !== "on" && a.state !== "off" && a.state !== "pending") return;
    a.state = "unavailable";
    a.reason = reason;
  }

  function noteSystemAudioState(systemCaptureFailed) {
    if (!config.audio || config.audio.system !== true) { markAudioUnavailable("system", "当前系统暂不支持系统声音捕获"); return; }
    if (systemCaptureFailed) { markAudioUnavailable("system", "系统声音捕获启动失败，已降级为仅画面"); return; }
    var tracks = sourceStream ? sourceStream.getAudioTracks() : [];
    var live = tracks.filter(function (track) { return track.readyState !== "ended"; });
    if (live.length > 0) {
      audio.system.state = audio.system.enabled ? "on" : "off";
      audio.system.reason = "";
      live[0].addEventListener("ended", function () { markAudioUnavailable("system", "系统声音捕获已结束"); applyAudioGains(); render(); });
    } else markAudioUnavailable("system", "未检测到可用的系统声音输出设备");
  }

  async function acquireMicrophone() {
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") { markAudioUnavailable("mic", "当前环境不支持麦克风采集"); return; }
    try {
      micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
      var tracks = micStream ? micStream.getAudioTracks() : [];
      var live = tracks.filter(function (track) { return track.readyState !== "ended"; });
      if (live.length > 0) {
        audio.mic.state = audio.mic.enabled ? "on" : "off";
        audio.mic.reason = "";
        live[0].addEventListener("ended", function () { markAudioUnavailable("mic", "麦克风已断开"); applyAudioGains(); render(); });
      } else {
        markAudioUnavailable("mic", "未检测到可用的麦克风设备");
        if (micStream) { try { micStream.getTracks().forEach(function (track) { track.stop(); }); } catch {} micStream = null; }
      }
    } catch (error) {
      var name = error && error.name;
      if (name === "NotAllowedError" || name === "SecurityError") { audio.mic.state = "denied"; audio.mic.reason = "麦克风权限被拒绝，录制将不含麦克风声音"; }
      else { markAudioUnavailable("mic", name === "NotFoundError" || name === "DevicesNotFoundError" ? "未检测到可用的麦克风设备" : "麦克风启动失败"); }
      if (micStream) { try { micStream.getTracks().forEach(function (track) { track.stop(); }); } catch {} micStream = null; }
    }
  }

  function attachAudioSource(stream, kind) {
    try {
      var node = audioContext.createMediaStreamSource(stream);
      var gain = audioContext.createGain();
      gain.gain.value = audio[kind].state === "on" ? 1 : 0;
      node.connect(gain);
      gain.connect(audioDestination);
      audioSourceNodes.push(node);
      audioGains[kind] = gain;
      return true;
    } catch (error) {
      markAudioUnavailable(kind, (error && error.name ? error.name + "：" : "") + "音频混合不可用");
      return false;
    }
  }

  async function setupAudioMix(hasSystem, hasMic) {
    if (!hasSystem && !hasMic) return false;
    if (typeof AudioCtor !== "function") { markAudioUnavailable("system", "当前环境不支持音频混合"); markAudioUnavailable("mic", "当前环境不支持音频混合"); return false; }
    try {
      try { audioContext = new AudioCtor({ sampleRate: 48000 }); } catch { audioContext = new AudioCtor(); }
      if (audioContext.state === "suspended") {
        try { await Promise.race([audioContext.resume(), new Promise(function (resolve) { setTimeout(resolve, 600); })]); } catch {}
      }
      audioDestination = audioContext.createMediaStreamDestination();
      if (hasSystem) attachAudioSource(sourceStream, "system");
      if (hasMic) attachAudioSource(micStream, "mic");
      if (!audioGains.system && !audioGains.mic) {
        // No source could be routed into the mix: drop only the audio graph, keep the live screen stream for video-only recording.
        if (audioContext) { try { var unusedContext = audioContext.close(); if (unusedContext && unusedContext.catch) unusedContext.catch(function () {}); } catch {} audioContext = null; }
        audioDestination = null;
        return false;
      }
      applyAudioGains();
      return Boolean(audioDestination && audioDestination.stream.getAudioTracks().length > 0);
    } catch (error) {
      markAudioUnavailable("system", "音频混合初始化失败：" + (error && error.name || "未知错误"));
      markAudioUnavailable("mic", "音频混合初始化失败：" + (error && error.name || "未知错误"));
      // Keep the already captured screen video; the audio tracks are simply not routed into the recorder.
      for (var kind in audioGains) { var gain = audioGains[kind]; if (gain) { try { gain.disconnect(); } catch {} } audioGains[kind] = null; }
      audioDestination = null;
      if (audioContext) { try { var closing = audioContext.close(); if (closing && closing.catch) closing.catch(function () {}); } catch {} audioContext = null; }
      return false;
    }
  }

  async function run() {
    render();
    try { config = await native.init(); } catch { config = null; }
    if (!config || !config.region) { await fail("no-selection"); return; }
    state = core.transitionRecorder(state, { type: "START" });
    render();
    var fps = Number(config.fps) || core.DEFAULT_FPS;
    constraintFps = fps;
    var wantSystem = Boolean(config.audio && config.audio.system === true);
    var systemCaptureFailed = false;
    try {
      // getDisplayMedia (not getUserMedia) is what Electron routes to the session's setDisplayMediaRequestHandler. The
      // main process answers only the active control window with the screen source picked at selection time, plus the
      // Windows loopback audio track when system audio is requested.
      sourceStream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: fps, max: fps } }, audio: wantSystem });
    } catch (error) {
      if (wantSystem) {
        try { sourceStream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: fps, max: fps } }, audio: false }); systemCaptureFailed = true; }
        catch (videoOnlyError) { if (state.phase === "countdown") await fail(classifyCaptureError(videoOnlyError || error), describeError(videoOnlyError || error)); return; }
      } else { if (state.phase === "countdown") await fail(classifyCaptureError(error), describeError(error)); return; }
    }
    if (state.phase !== "countdown") { releaseTracks(); return; }
    var track = sourceStream.getVideoTracks()[0];
    if (!track) { await fail("no-video-track"); return; }
    track.addEventListener("ended", handleTrackEnded);
    noteSystemAudioState(systemCaptureFailed);
    render();
    await acquireMicrophone();
    if (state.phase !== "countdown") { releaseTracks(); return; }
    render();
    video = document.createElement("video");
    video.muted = true; video.playsInline = true; video.srcObject = sourceStream;
    try { await video.play(); } catch { if (state.phase === "countdown") await fail("video-play-failed"); return; }
    var ready = await waitForVideoWidth(video);
    if (state.phase !== "countdown") { releaseTracks(); return; }
    if (!ready) { await fail("no-video-frames"); return; }
    crop = core.cropRectForVideo(config.region, video.videoWidth, video.videoHeight);
    if (!crop) { await fail("invalid-region"); return; }
    canvas = document.getElementById("stage");
    // Resolution cap is applied here, at capture time: the live frame is downscaled onto a smaller canvas before encoding,
    // so MediaRecorder and ffmpeg never have to carry or rescale the larger pixels. No upscaling for small regions.
    outputSize = core.scaledCropSize(crop.width, crop.height, config.settings ? config.settings.maxHeight : null);
    if (!outputSize) { await fail("invalid-output-size"); return; }
    canvas.width = outputSize.width; canvas.height = outputSize.height;
    try { context = canvas.getContext("2d", { alpha: false }); } catch { context = null; }
    if (!context) { await fail("canvas-unavailable"); return; }
    context.imageSmoothingEnabled = true;
    try { context.imageSmoothingQuality = "high"; } catch { /* older engines */ }
    var systemAvailable = audio.system.state === "on" || audio.system.state === "off";
    var micAvailable = audio.mic.state === "on" || audio.mic.state === "off";
    await setupAudioMix(systemAvailable, micAvailable);
    if (state.phase !== "countdown") { releaseTracks(); return; }
    render();
    startDrawing();
    runCountdown();
  }

  function toggleAudio(kind) {
    var a = audio[kind];
    if (a.state !== "on" && a.state !== "off") return;
    if (state.phase !== "countdown" && state.phase !== "recording" && state.phase !== "paused") return;
    a.state = a.state === "on" ? "off" : "on";
    if (audioContext && audioContext.state === "suspended") { try { var resumed = audioContext.resume(); if (resumed && resumed.catch) resumed.catch(function () {}); } catch {} }
    applyAudioGains();
    render();
  }
  elAudioSystem.addEventListener("click", function () { toggleAudio("system"); });
  elAudioMic.addEventListener("click", function () { toggleAudio("mic"); });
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
