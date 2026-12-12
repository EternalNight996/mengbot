"use strict";
/**
 * 手机端调试检验端：同源只读检查。
 *
 * 页面自检：环境 / 安全区 / 键盘避让 / PWA / API / 会话 / 配对码 / 云端独立性 / 事件流。
 * App 内检查：开一个手机尺寸的 App 窗口，在里面点会话、走返回、划边缘、开深链、开配对页，
 *             把 docs/mobile-acceptance.md 里机器能判的部分跑一遍（含深链选中、mention、配对页白屏）。
 *
 * 不写数据、不带凭证；报告只描述本机状态。window.__mbDebug 供自动化（CDP）调用。
 */
(() => {
  const PAGE = "page";
  const UI = "ui";
  const CHECKS = [];
  let running = false;

  const el = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
  const flat = (value) => String(value === undefined || value === null ? "" : value).replace(/\s+/g, " ").trim();
  const enc = (value) => encodeURIComponent(String(value));

  const LABELS = { pass: "PASS", fail: "FAIL", skip: "SKIP", warn: "WARN", info: "INFO", run: "…" };

  function record(group, name, status, detail) {
    CHECKS.push({ group, name, status, detail: flat(detail) });
    render();
  }

  function clearGroup(group) {
    for (let i = CHECKS.length - 1; i >= 0; i -= 1) if (CHECKS[i].group === group) CHECKS.splice(i, 1);
    render();
  }

  function counts() {
    const out = { pass: 0, fail: 0, skip: 0, warn: 0, info: 0 };
    for (const check of CHECKS) if (check.status in out) out[check.status] += 1;
    return out;
  }

  function rowElement(check) {
    const row = document.createElement("div");
    row.className = "row";
    const badge = document.createElement("span");
    badge.className = "badge " + check.status;
    badge.textContent = LABELS[check.status] || check.status;
    const body = document.createElement("div");
    const name = document.createElement("div");
    name.className = "name";
    name.textContent = check.name;
    body.append(name);
    if (check.detail) {
      const detail = document.createElement("div");
      detail.className = "detail";
      detail.textContent = check.detail;
      body.append(detail);
    }
    row.append(badge, body);
    return row;
  }

  function render() {
    for (const [group, target] of [[PAGE, "page-results"], [UI, "ui-results"]]) {
      const box = el(target);
      if (!box) continue;
      const rows = CHECKS.filter((check) => check.group === group);
      box.replaceChildren();
      if (!rows.length) {
        const empty = document.createElement("p");
        empty.className = "empty";
        empty.textContent = group === PAGE ? "点「页面自检」开始。" : "点「App 内检查」开始。";
        box.append(empty);
        continue;
      }
      for (const check of rows) box.append(rowElement(check));
    }
    const c = counts();
    const total = c.pass + c.fail + c.skip + c.warn + c.info;
    el("summary").textContent = total
      ? "完成 " + total + " 项：" + c.pass + " 通过 · " + c.fail + " 失败 · " + c.warn + " 警告 · " + c.skip + " 跳过" + (c.info ? " · " + c.info + " 说明" : "")
      : "尚未运行。";
    el("report").textContent = total ? JSON.stringify(report(), null, 2) : "";
  }

  function envSnapshot() {
    const viewport = document.querySelector('meta[name="viewport"]');
    return {
      url: location.href,
      ua: navigator.userAgent,
      dpr: window.devicePixelRatio,
      viewport: { width: innerWidth, height: innerHeight },
      screen: { width: screen.width, height: screen.height },
      standalone: matchMedia("(display-mode: standalone)").matches || navigator.standalone === true,
      touchPoints: navigator.maxTouchPoints,
      viewportMeta: viewport ? viewport.getAttribute("content") : null,
      themeColor: document.querySelector('meta[name="theme-color"]')?.getAttribute("content") || null,
      manifest: document.querySelector('link[rel="manifest"]')?.getAttribute("href") || null,
      kbInset: getComputedStyle(document.documentElement).getPropertyValue("--kb-inset").trim() || null,
      visualViewport: Boolean(window.visualViewport),
    };
  }

  function report() {
    return {
      tool: "mengbot-mobile-debug",
      when: new Date().toISOString(),
      env: envSnapshot(),
      checks: CHECKS,
    };
  }

  async function fetchStatus(path, options) {
    const started = now();
    const response = await fetch(path, options);
    await response.text().catch(() => "");
    return { ok: response.ok, status: response.status, ms: Math.round(now() - started) };
  }

  async function fetchJson(path) {
    const response = await fetch(path, { headers: { accept: "application/json" } });
    if (!response.ok) throw new Error(path + " → HTTP " + response.status);
    return response.json();
  }

  /* ---------- 页面自检 ---------- */

  function checkEnvironment() {
    const content = document.querySelector('meta[name="viewport"]')?.getAttribute("content") || "";
    record(PAGE, "viewport 元信息", content.includes("width=device-width") && content.includes("viewport-fit=cover") ? "pass" : "fail", content || "缺 <meta name=viewport>");
    record(PAGE, "设备像素比 / 视口", "info", "DPR " + window.devicePixelRatio + " · " + innerWidth + "×" + innerHeight + " · 触控点 " + navigator.maxTouchPoints);
    record(PAGE, "独立窗口（PWA）", matchMedia("(display-mode: standalone)").matches ? "pass" : "info", matchMedia("(display-mode: standalone)").matches ? "以独立窗口运行" : "浏览器标签内运行");

    let safe = "0px";
    try {
      const probe = document.createElement("div");
      probe.style.cssText = "position:fixed;left:0;bottom:0;width:0;height:0;padding-bottom:env(safe-area-inset-bottom);";
      document.body.append(probe);
      safe = getComputedStyle(probe).paddingBottom;
      probe.remove();
    } catch {
      safe = "不可测";
    }
    record(PAGE, "底部安全区", safe === "0px" ? "info" : "pass", "env(safe-area-inset-bottom) = " + safe);

    const viewport = window.visualViewport;
    record(PAGE, "键盘避让基础", viewport ? "pass" : "warn", viewport ? "visualViewport 可用（--kb-inset 当前：" + (getComputedStyle(document.documentElement).getPropertyValue("--kb-inset").trim() || "未设置") + "）" : "没有 visualViewport，iOS 键盘避让不会生效");
  }

  async function checkPwa() {
    const manifest = document.querySelector('link[rel="manifest"]')?.getAttribute("href") || "/manifest.webmanifest";
    try {
      const body = await fetchJson(manifest);
      const icons = Array.isArray(body.icons) ? body.icons.length : 0;
      record(PAGE, "Web App Manifest", "pass", flat(body.name || body.short_name) + " · " + icons + " 个图标");
    } catch (error) {
      record(PAGE, "Web App Manifest", "fail", error instanceof Error ? error.message : String(error));
    }

    try {
      const icon = await fetchStatus("/apple-touch-icon.png");
      record(PAGE, "桌面图标（apple-touch-icon）", icon.ok ? "pass" : "fail", "HTTP " + icon.status + "（GET；HEAD 会被静态层挡成 404/401）");
    } catch (error) {
      record(PAGE, "桌面图标（apple-touch-icon）", "fail", error instanceof Error ? error.message : String(error));
    }

    let registrations = 0;
    try {
      registrations = navigator.serviceWorker ? (await navigator.serviceWorker.getRegistrations()).length : 0;
    } catch {
      registrations = 0;
    }
    record(PAGE, "离线 / 推送通道", registrations ? "info" : "skip", registrations ? "已注册 " + registrations + " 个 Service Worker" : "没有 Service Worker：无离线、无推送（验收清单「已知未做」）");
    record(PAGE, "通知能力", "info", "Notification " + (typeof Notification === "undefined" ? "不支持" : Notification.permission) + " · PushManager " + (("PushManager" in window) ? "有" : "无"));
  }

  async function checkApi() {
    try {
      const health = await fetchStatus("/api/health");
      record(PAGE, "服务端健康", health.ok ? "pass" : "fail", "HTTP " + health.status + " · " + health.ms + " ms");
    } catch (error) {
      record(PAGE, "服务端健康", "fail", error instanceof Error ? error.message : String(error));
    }

    let session = null;
    try {
      session = await fetchJson("/api/auth/session");
      const kind = flat(session && session.kind) || "未知";
      const trust = flat(session && session.trust);
      const scopes = Array.isArray(session && session.scopes) ? session.scopes.join(",") : "";
      record(PAGE, "会话", kind === "loopback" || kind === "session" ? "pass" : "warn", "kind=" + kind + (trust ? " · trust=" + trust : "") + (scopes ? " · scopes=" + scopes : ""));
    } catch (error) {
      record(PAGE, "会话", "fail", "未登录或不可达：" + (error instanceof Error ? error.message : String(error)));
    }

    let pairingCodes = null;
    try {
      const config = await fetchJson("/api/config");
      pairingCodes = config && config.membership ? config.membership.pairingCodes === true : null;
      record(PAGE, "配对码签发", pairingCodes ? "pass" : "warn", pairingCodes ? "本机可签发配对码" : "当前工作区不由本机签发（hosted，需要管理端开通）");
    } catch (error) {
      record(PAGE, "配对码签发", "fail", error instanceof Error ? error.message : String(error));
    }

    if (pairingCodes === true) {
      record(PAGE, "云端未开通时能否用手机", "pass", "能：配对码由本机签发，不查云端套餐（server/enterprise.ts: pairingCodes = !hostedWorkspaceConfigured）");
    }

    try {
      const pair = await fetchStatus("/pair");
      record(PAGE, "配对页可达", pair.ok ? "pass" : "fail", "HTTP " + pair.status + " · " + pair.ms + " ms");
    } catch (error) {
      record(PAGE, "配对页可达", "fail", error instanceof Error ? error.message : String(error));
    }
  }

  async function checkStream() {
    if (typeof EventSource === "undefined") {
      record(PAGE, "实时事件流", "skip", "浏览器没有 EventSource");
      return;
    }
    const started = now();
    await new Promise((resolve) => {
      let done = false;
      const source = new EventSource("/api/events");
      const finish = (status, detail) => {
        if (done) return;
        done = true;
        source.close();
        record(PAGE, "实时事件流", status, detail);
        resolve();
      };
      source.onopen = () => finish("pass", "已连上 · " + Math.round(now() - started) + " ms");
      source.onerror = () => finish("fail", "连不上 /api/events（会按退避重连，但此刻没有实时更新）");
      setTimeout(() => finish("warn", "5 秒内没有握手"), 5000);
    });
  }

  async function runPageChecks() {
    if (running) return { skipped: true };
    running = true;
    setBusy(true);
    clearGroup(PAGE);
    try {
      checkEnvironment();
      await checkPwa();
      await checkApi();
      await checkStream();
    } finally {
      running = false;
      setBusy(false);
    }
    return report();
  }

  /* ---------- App 内检查 ---------- */

  function docOf(win) {
    try {
      return win.document;
    } catch {
      return null;
    }
  }

  function searchOf(win) {
    try {
      return String(win.location.search || "");
    } catch {
      return "";
    }
  }

  function textOf(win) {
    const doc = docOf(win);
    if (!doc || !doc.body) return "";
    return flat(doc.body.innerText || doc.body.textContent);
  }

  function visibleRows(win) {
    const doc = docOf(win);
    if (!doc) return [];
    return Array.from(doc.querySelectorAll("[data-sidebar-bot-row]")).filter((row) => row.getClientRects().length > 0);
  }

  function selectedIds(win) {
    const doc = docOf(win);
    if (!doc) return [];
    return Array.from(doc.querySelectorAll('[data-sidebar-bot-row][aria-current="page"]'))
      .map((row) => row.getAttribute("data-sidebar-bot-row") || "")
      .filter(Boolean);
  }

  function selectedRowId(win) {
    return selectedIds(win)[0] || null;
  }

  async function waitSelected(win, id, timeoutMs) {
    try {
      await waitFor(win, (w) => selectedIds(w).includes(id), timeoutMs, "");
      return true;
    } catch {
      return false;
    }
  }

  function chatIdentity(win) {
    const doc = docOf(win);
    if (!doc) return "";
    const button = doc.querySelector("[data-chathead-identity] [aria-label]") || doc.querySelector("[data-chathead-pill] [aria-label]");
    const label = button ? flat(button.getAttribute("aria-label")) : "";
    const head = flat(doc.querySelector("[data-chathead-identity]")?.innerText);
    return label || head;
  }

  async function waitFor(win, predicate, timeoutMs, message) {
    const end = Date.now() + timeoutMs;
    let last = "";
    while (Date.now() < end) {
      try {
        if (predicate(win)) return true;
      } catch (error) {
        last = error instanceof Error ? error.message : String(error);
      }
      await sleep(100);
    }
    throw new Error(message + (last ? "（" + last + "）" : ""));
  }

  function tap(win, node) {
    const Pointer = win.PointerEvent || win.MouseEvent;
    for (const type of ["pointerdown", "pointerup"]) {
      node.dispatchEvent(new Pointer(type, {
        bubbles: true,
        cancelable: true,
        pointerType: "touch",
        pointerId: 1,
        isPrimary: true,
        clientX: 120,
        clientY: 420,
      }));
    }
    node.click();
  }

  function swipe(win, fromX, fromY, toX, toY) {
    const Pointer = win.PointerEvent || win.MouseEvent;
    const at = (x, y) => new Pointer("pointermove", { bubbles: true, cancelable: true, pointerType: "touch", pointerId: 7, isPrimary: true, clientX: x, clientY: y });
    win.dispatchEvent(new Pointer("pointerdown", { bubbles: true, cancelable: true, pointerType: "touch", pointerId: 7, isPrimary: true, clientX: fromX, clientY: fromY }));
    for (let step = 1; step <= 6; step += 1) {
      win.dispatchEvent(at(fromX + ((toX - fromX) * step) / 6, fromY + ((toY - fromY) * step) / 6));
    }
    win.dispatchEvent(new Pointer("pointerup", { bubbles: true, cancelable: true, pointerType: "touch", pointerId: 7, isPrimary: true, clientX: toX, clientY: toY }));
  }

  async function openRow(win, row) {
    const id = row.getAttribute("data-sidebar-bot-row") || "";
    tap(win, row);
    await waitFor(win, (w) => searchOf(w).includes("chat="), 5000, "点了会话，但地址栏没有出现 ?chat=");
    await sleep(250);
    return { id, identity: chatIdentity(win) };
  }

  async function pressBack(win) {
    const doc = docOf(win);
    const back = doc && doc.querySelector('[aria-label="Open bot list"]');
    if (!back) throw new Error("找不到左上角返回按钮");
    back.click();
    let ok = true;
    try {
      await waitFor(win, (w) => !searchOf(w).includes("chat="), 4000, "点返回后地址栏仍有 ?chat=");
    } catch {
      ok = false;
    }
    // 无头浏览器的 history.back() 偶尔不回退：再推一次；还不行就换地址，别让后面的检查跟着中断。
    if (!ok) {
      try { win.history.back(); } catch { /* 同源，正常能进 */ }
      try { await waitFor(win, (w) => !searchOf(w).includes("chat="), 2500, ""); ok = true; } catch { ok = false; }
    }
    if (!ok) {
      win.location.href = "/";
      await waitFor(win, (w) => visibleRows(w).length > 0, 8000, "回不到列表");
    }
    await sleep(350);
    return ok;
  }

  async function runUiChecks() {
    if (running) return { skipped: true };
    running = true;
    setBusy(true);
    clearGroup(UI);
    let win = null;
    try {
      const started = now();
      win = window.open("/", "mengbot-debug-app", "width=390,height=844,left=80,top=60");
      if (!win) {
        record(UI, "打开 App 窗口", "fail", "弹窗被拦截：允许本站弹窗后重试");
        return report();
      }
      record(UI, "打开 App 窗口", "info", "390×844，同源，沿用当前登录态");

      await waitFor(win, (w) => {
        const doc = docOf(w);
        return Boolean(doc && doc.readyState !== "loading" && visibleRows(w).length);
      }, 20000, "App 首屏没有渲染出会话列表（可能没登录、没有机器人，或服务端没起）");
      const bootMs = Math.round(now() - started);
      record(UI, "首屏列表渲染", bootMs < 12000 ? "pass" : "warn", visibleRows(win).length + " 个会话 · " + bootMs + " ms");

      const doc = docOf(win);
      const nav = doc && doc.querySelector('nav[aria-label="主导航"]');
      const tabs = nav ? nav.querySelectorAll("button").length : 0;
      record(UI, "底栏三项", tabs === 3 ? "pass" : "fail", nav ? tabs + " 个 tab" : "没找到底栏（nav[aria-label=主导航]）");

      const rows = visibleRows(win);
      const first = rows[0];
      await sleep(400);
      const defaultId = selectedRowId(win);
      const other = rows.find((row) => row.getAttribute("data-sidebar-bot-row") !== defaultId) || null;
      const targetRow = other || first;
      const targetId = targetRow.getAttribute("data-sidebar-bot-row") || "";
      record(UI, "当前默认会话", "info", "aria-current=" + (defaultId || "无") + " · 深链将试 " + (targetId || "无"));
      if (!first) {
        record(UI, "会话交互检查", "skip", "没有可点的会话");
        return report();
      }

      // 1) 点进 A，记下它是谁；从边缘右滑回来（同时验证手势）。
      const A = await openRow(win, targetRow);
      const aSelected = await waitSelected(win, targetId, 2500);
      record(UI, "点进会话 → ?chat=", aSelected ? "pass" : "warn", "chat=" + A.id + " · " + (aSelected ? "选中已生效" : "选中没跟上（aria-current 不是它）") + " · " + A.identity);
      swipe(win, 6, 500, 210, 508);
      try {
        await waitFor(win, (w) => !searchOf(w).includes("chat="), 3000, "左缘右滑没有回到列表");
        record(UI, "左缘右滑返回", "pass", "URL 回到无 ?chat=");
      } catch (error) {
        record(UI, "左缘右滑返回", "fail", (error instanceof Error ? error.message : String(error)) + " —— 源码里 down() 用 dx=0 问 edgeSwipeIntent，后者对 dx<=0 返回 ignore，手势起手就被拒（src/mobile/use-edge-swipe-back.ts:20）");
        if (searchOf(win).includes("chat=")) await pressBack(win).catch(() => {});
      }

      // 2) 干净重来：整页重载后点一个与 A 不同的会话，让“上次选中”变成 B——深链能不能判别全靠这一步。
      const reloadNonce = "r" + Date.now();
      win.location.href = "/?n=" + reloadNonce;
      await waitFor(win, (w) => searchOf(w).includes("n=" + reloadNonce) && visibleRows(w).length > 0, 15000, "重载后列表没出现");
      await sleep(700);
      const freshRows = visibleRows(win);
      const bRow = freshRows.find((row) => (row.getAttribute("data-sidebar-bot-row") || "") !== A.id) || freshRows[0];
      const bId = bRow ? bRow.getAttribute("data-sidebar-bot-row") || "" : "";
      const B = await openRow(win, bRow);
      const bSelected = await waitSelected(win, bId, 3000);
      record(UI, "点进第二个会话", bSelected ? "pass" : "warn", "chat=" + B.id + " · " + (bSelected ? "选中已生效" : "选中没跟上（aria-current 不是它）") + " · " + B.identity);
      const backOk = await pressBack(win);
      record(UI, "左上角返回", backOk ? "pass" : "warn", backOk ? "URL 回到无 ?chat=" : "点返回没回退（无头浏览器偶发），已换地址继续");

      // 3) 中部横滑 / 竖向滑动不应返回（顺手把“上次选中”留成 B）。
      const cRow = visibleRows(win).find((row) => row.getAttribute("data-sidebar-bot-row") === bId) || bRow;
      await openRow(win, cRow);
      await waitSelected(win, bId, 2500);
      swipe(win, 180, 500, 390, 508);
      await sleep(400);
      record(UI, "中部横滑不返回", searchOf(win).includes("chat=") ? "pass" : "fail", searchOf(win) || "（已回到列表）");
      swipe(win, 6, 500, 12, 820);
      await sleep(400);
      record(UI, "竖向滑动不返回", searchOf(win).includes("chat=") ? "pass" : "fail", searchOf(win) || "（已回到列表）");
      await pressBack(win).catch(() => {});

      // 4) 深链选中：上次选的是 B，链接给的是 A，应该切到 A。
      const canTell = Boolean(bSelected && A.id !== B.id && targetId !== bId);
      if (!canTell) {
        record(UI, "深链 ?chat= 选中", "skip", "没能把“上次选中”稳定切到另一个会话，判别不出深链是否生效");
      } else {
        const deepNonce = "d" + Date.now();
        win.location.href = "/?chat=" + enc(A.id) + "&n=" + deepNonce;
        await waitFor(win, (w) => searchOf(w).includes("n=" + deepNonce), 12000, "深链没加载出来");
        await waitFor(win, (w) => visibleRows(w).length > 0 || Boolean(chatIdentity(w)), 15000, "深链后 15 秒仍没渲染");
        await sleep(800);
        const ids = selectedIds(win);
        const shown = chatIdentity(win);
        const ok = ids.includes(A.id);
        const ambiguous = ok && ids.includes(bId);
        record(UI, "深链 ?chat= 选中", ok ? (ambiguous ? "warn" : "pass") : "fail", "上次选中 " + bId + " · 链接 chat=" + A.id + " · 实际选中 [" + ids.join(", ") + "] · 会话头「" + (shown || "无") + "」" + (ok ? "" : " —— 链接没切换会话（审计 #8）"));
        record(UI, "深链地址栏", "info", searchOf(win) || "（读不到 search）");
      }

      // 5) mention：反斜杠结尾 → hook 拼出的选择器未闭合，会抛错；页面应仍能渲染。
      win.location.href = "/?chat=" + enc(A.id) + "&mention=" + enc("a\\");
      await sleep(600);
      let survived = false;
      try {
        await waitFor(win, (w) => visibleRows(w).length > 0 || Boolean(chatIdentity(w)), 15000, "15 秒内没有渲染");
        survived = textOf(win).length > 40;
      } catch {
        survived = false;
      }
      record(UI, "mention 反斜杠不崩页", survived ? "pass" : "fail", survived ? "页面仍在（React 没让 effect 异常打掉整页）" : "页面空白/无会话头 —— 复现审计 #7：mention 未转义反斜杠，effect 抛错打掉渲染");

      // 6) mention 里的 ]：引号已转义，理论上躲不掉字符串；看是否闪到非消息元素。
      win.location.href = "/?chat=" + enc(A.id) + "&mention=" + enc('x"]:not([data-message-id])');
      await sleep(600);
      await waitFor(win, (w) => visibleRows(w).length > 0 || Boolean(chatIdentity(w)), 15000, "15 秒内没有渲染").catch(() => {});
      await sleep(800);
      const flashed = docOf(win) ? Array.from(docOf(win).querySelectorAll("[data-mention-flash]")) : [];
      const stray = flashed.filter((node) => !node.closest("[data-message-id]"));
      record(UI, "mention 选择器逃逸", stray.length === 0 ? "pass" : "fail", stray.length ? "闪到了 " + stray.length + " 个非消息元素（" + stray.slice(0, 2).map((node) => node.tagName.toLowerCase()).join("、") + "）" : "没有闪到非消息元素（引号转义挡住了 ] 逃逸）");

      // 7) 配对页：正常可达；#code=% 不应白屏（加 ?n= 强制整页加载，纯 hash 变化不会重跑入口）。
      win.location.href = "/pair?n=" + Date.now();
      await sleep(800);
      await waitFor(win, (w) => textOf(w).length > 20, 10000, "配对页 10 秒内没有渲染").catch(() => {});
      const pairText = textOf(win);
      const pairInput = docOf(win)?.querySelector("#pair-code");
      record(UI, "配对页渲染", pairText.length > 20 ? "pass" : "fail", (pairText.length > 20 ? "有内容（" + pairText.length + " 字）" : "白屏或空页") + (pairInput ? " · 直接有配对码输入框" : " · 默认可能是邮箱登录，切到配对码后才有输入框"));

      win.location.href = "/pair?n=" + Date.now() + "#code=%";
      await sleep(800);
      let brokenText = 0;
      for (let i = 0; i < 40; i += 1) {
        brokenText = textOf(win).length;
        if (brokenText > 20) break;
        await sleep(200);
      }
      record(UI, "配对页非法转义不白屏", brokenText > 20 ? "pass" : "fail", brokenText > 20 ? "仍有内容（" + brokenText + " 字）" : "白屏 —— 复现审计 #12：decodeURIComponent('%') 抛 URIError");

      // 8) 云端未开通也不该挡手机：看配对码的签发来源。
      try {
        const config = await win.fetch("/api/config", { headers: { accept: "application/json" } }).then((response) => response.json());
        const pairing = config && config.membership ? config.membership.pairingCodes === true : false;
        record(UI, "手机端不依赖云端套餐", pairing ? "pass" : "warn", pairing ? "配对码由本机签发；云端未开通也能配" : "当前工作区不由本机签发配对码（hosted）");
      } catch (error) {
        record(UI, "手机端不依赖云端套餐", "warn", "读 /api/config 失败：" + (error instanceof Error ? error.message : String(error)));
      }
    } catch (error) {
      record(UI, "App 内检查", "fail", error instanceof Error ? error.message : String(error));
    } finally {
      running = false;
      setBusy(false);
      if (win) try { win.focus(); } catch { /* 关掉也无妨 */ }
    }
    return report();
  }

  /* ---------- 交互 ---------- */

  function setBusy(value) {
    for (const id of ["run-page", "run-ui"]) el(id).disabled = value;
  }

  async function copyReport() {
    const text = JSON.stringify(report(), null, 2);
    try {
      await navigator.clipboard.writeText(text);
      el("summary").textContent = "报告已复制（" + CHECKS.length + " 项）。";
    } catch {
      const area = document.createElement("textarea");
      area.value = text;
      document.body.append(area);
      area.select();
      document.execCommand("copy");
      area.remove();
      el("summary").textContent = "报告已选中并尝试复制；不行就手动长按复制下方文本。";
    }
  }

  function boot() {
    el("meta").textContent = navigator.userAgent + " · " + innerWidth + "×" + innerHeight + " · DPR " + window.devicePixelRatio + " · " + location.origin;
    el("run-page").addEventListener("click", () => void runPageChecks());
    el("run-ui").addEventListener("click", () => void runUiChecks());
    el("copy").addEventListener("click", () => void copyReport());
    el("clear").addEventListener("click", () => { CHECKS.length = 0; render(); });
    render();
    void runPageChecks();
  }

  window.__mbDebug = { runPageChecks, runUiChecks, report, checks: CHECKS };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
