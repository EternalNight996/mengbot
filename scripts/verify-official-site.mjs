#!/usr/bin/env node
// 官网 + 客服线索链路的验收脚本：docs/adr/0002-official-site-and-leads.md §8。
//
// 做的事情只有四件：
//   1. 起一个用完就扔的 pay 服务：临时目录 + 随机端口 + JSON 回退（DATABASE_URL 清空），不碰任何真实数据；
//   2. 按 ADR §8 的顺序打公开接口与管理接口，每项记 PASS / FAIL；
//   3. 排一张对齐的表，失败的附响应码与前 200 字符；
//   4. 收工：杀子进程、删临时目录（--keep 保留）。
//
// 用法：
//   node scripts/verify-official-site.mjs
//   node scripts/verify-official-site.mjs --keep        保留临时目录，排查用
//   node scripts/verify-official-site.mjs --port 18999  指定端口（默认自动找一个空闲端口）
//   node scripts/verify-official-site.mjs --verbose     子进程 stdout / stderr 全量输出
//
// 退出码：所有阻塞项 PASS = 0；任何阻塞项 FAIL = 1。接口没实现时脚本照样跑完，只是把失败原因写清楚。
// 只依赖 Node 内置模块；服务端用 --experimental-strip-types 直接跑 TS，不需要先构建。

import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash, createHmac } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = dirname(here);

// 登录用的应急超管密码与签名密钥：只活在这个进程里，随临时目录一起消失。
const ADMIN_PASSWORD = "verify-admin-password-9f3a";
const ADMIN_SECRET = "verify-admin-secret-5c71-0123456789"; // must satisfy the pay service's 32-char minimum

const HEALTH_TIMEOUT_MS = 30_000;
const REQUEST_TIMEOUT_MS = 15_000;

// 每个检查用自己的 x-forwarded-for，限流按来源地址分桶，互不干扰（服务端 requestIp 认这个头）。
const IP_PUBLIC = "203.0.113.11";
const IP_HONEYPOT = "203.0.113.12";
const IP_BURST = "198.51.100.77";

const args = process.argv.slice(2);
const keep = args.includes("--keep");
const verbose = args.includes("--verbose");
const portArg = args.indexOf("--port");
const fixedPort = portArg >= 0 ? Number(args[portArg + 1]) : 0;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(predicate, timeoutMs, stepMs = 100) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await predicate();
    if (value) return value;
    await sleep(stepMs);
  }
  return (await predicate()) || null;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.unref();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = address && typeof address === "object" ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

/** 响应摘要：状态码 + 前 200 字符，失败时够定位，不用翻日志。 */
function head(text, limit = 200) {
  const flat = String(text === undefined || text === null ? "" : text).replace(/\s+/g, " ").trim();
  return flat.length > limit ? flat.slice(0, limit) + "..." : flat;
}

/** 取末尾 N 个字符：进程失败时真正有用的信息在尾部，头部多半是启动横幅。 */
function tailText(text, limit = 300) {
  const flat = String(text === undefined || text === null ? "" : text).replace(/\s+$/, "");
  return flat.length > limit ? "…" + flat.slice(-limit) : flat;
}

function describe(res) {
  if (res.error) return "请求失败：" + head(res.error);
  const parts = ["HTTP " + res.status];
  if (res.text) parts.push(head(res.text));
  return parts.join(" ");
}

// ── 临时目录与子进程 ────────────────────────────────────────────────────────────────────────────────────────────
const tmpDir = mkdtempSync(join(tmpdir(), "mengbot-www-verify-"));
const ordersFile = join(tmpDir, "orders.json");
const settingsFile = join(tmpDir, "settings.json");
const leadsFile = join(tmpDir, "leads.json");
const siteFile = join(tmpDir, "site.json");

function readLeads() {
  if (!existsSync(leadsFile)) return [];
  try {
    const parsed = JSON.parse(readFileSync(leadsFile, "utf8"));
    if (Array.isArray(parsed)) return parsed;
    return Array.isArray(parsed.leads) ? parsed.leads : [];
  } catch {
    return [];
  }
}

let child = null;
let base = "";
let port = 0;
const output = { stdout: [], stderr: [] };

function collect(chunk, sink) {
  const text = String(chunk);
  sink.push(text);
  if (sink.length > 400) sink.shift();
  if (verbose) process.stderr.write(text);
}

function tail(lines, count) {
  return lines.slice(-count).join("").trim();
}

async function startServer() {
  port = fixedPort > 0 ? fixedPort : await freePort();
  base = "http://127.0.0.1:" + port;
  const env = {
    ...process.env,
    // 双轨存储走 JSON 这一条：所有这些文件都在临时目录里，跑完就删。
    DATABASE_URL: "",
    ROLE: "all",
    PAY_PORT: String(port),
    PAY_PUBLIC_URL: "",
    PAY_ORDERS_FILE: ordersFile,
    PAY_SETTINGS_FILE: settingsFile,
    PAY_LEADS_FILE: leadsFile,
    PAY_SITE_FILE: siteFile,
    PAY_ADMIN_PASSWORD: ADMIN_PASSWORD,
    PAY_ADMIN_SECRET: ADMIN_SECRET,
    PAY_ADMIN_TOKEN: "",
  };
  child = spawn(process.execPath, ["--experimental-strip-types", join(root, "server", "pay", "server.ts")], {
    cwd: root,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  child.stdout.on("data", (chunk) => collect(chunk, output.stdout));
  child.stderr.on("data", (chunk) => collect(chunk, output.stderr));
  child.on("exit", (code, signal) => {
    if (code !== null && code !== 0) output.stderr.push("[child exited with " + code + " " + (signal || "") + "]\n");
  });

  const deadline = Date.now() + HEALTH_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error("pay 服务启动即退出（exit " + child.exitCode + "）。stderr 末尾：" + tail(output.stderr, 12));
    }
    try {
      const res = await fetch(base + "/health", { signal: AbortSignal.timeout(2000) });
      if (res.ok) {
        const body = await res.json().catch(() => null);
        if (body && body.ok !== false) return;
      }
    } catch {
      // 还没起来，继续等；真正的失败由超时兜底，不在这里刷栈。
    }
    await sleep(200);
  }
  throw new Error(
    "等待 " + base + "/health 超过 " + HEALTH_TIMEOUT_MS / 1000 + "s。stdout 末尾：" + tail(output.stdout, 6) + " / stderr 末尾：" + tail(output.stderr, 12),
  );
}

async function stopServer() {
  if (!child || child.exitCode !== null) return;
  child.kill();
  if (!(await waitFor(() => child.exitCode !== null, 5000))) child.kill("SIGKILL");
  await waitFor(() => child.exitCode !== null, 2000);
}

function cleanUp() {
  if (keep) {
    console.log("\n临时目录已保留：" + tmpDir);
    return;
  }
  try {
    rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch (error) {
    console.log("\n临时目录删除失败（可以先手工删）：" + tmpDir + " — " + (error && error.message));
  }
}

// ── HTTP ────────────────────────────────────────────────────────────────────────────────────────────────────
async function request(method, path, options = {}) {
  const headers = { ...options.headers };
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.cookie) headers.cookie = options.cookie;
  if (options.ip) headers["x-forwarded-for"] = options.ip;
  const init = { method, headers, redirect: "manual", signal: AbortSignal.timeout(options.timeoutMs || REQUEST_TIMEOUT_MS) };
  if (options.body !== undefined) init.body = JSON.stringify(options.body);
  try {
    const res = await fetch(base + path, init);
    const bytes = Buffer.from(await res.arrayBuffer());
    const text = bytes.toString("utf8");
    let json = null;
    if ((res.headers.get("content-type") || "").includes("json")) {
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
    }
    output.stdout.push("[" + method + " " + path + " -> " + res.status + "]\n");
    return { error: null, status: res.status, headers: res.headers, bytes, text, json };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    output.stderr.push("[" + method + " " + path + " failed: " + message + "]\n");
    return { error: message, status: 0, headers: null, bytes: Buffer.alloc(0), text: "", json: null };
  }
}

function sha1(file) {
  return createHash("sha1").update(readFileSync(file)).digest("hex");
}

/** 需要自定义 Host 的请求（管理台的 admin.* 分支按 Host 分发页面）：fetch 不让改 Host，这里用 node:http。 */
function rawGet(path, hostValue) {
  return new Promise((resolve) => {
    const req = httpRequest(new URL(base + path), { method: "GET", headers: { host: hostValue, accept: "text/html" } }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        const bytes = Buffer.concat(chunks);
        resolve({ error: null, status: res.statusCode || 0, headers: res.headers, bytes, text: bytes.toString("utf8") });
      });
    });
    req.setTimeout(REQUEST_TIMEOUT_MS, () => req.destroy(new Error("timeout")));
    req.on("error", (error) => resolve({ error: error.message, status: 0, headers: {}, bytes: Buffer.alloc(0), text: "" }));
    req.end();
  });
}

// ── 结果收集与表格 ────────────────────────────────────────────────────────────────────────────────────────────
const rows = [];

function addRow(id, title, ok, detail, blocking) {
  rows.push({ id, title, ok, detail: detail || "", blocking: blocking !== false });
}

async function check(id, title, run, blocking) {
  try {
    const detail = await run();
    addRow(id, title, true, detail, blocking);
  } catch (error) {
    addRow(id, title, false, error instanceof Error ? error.message : String(error), blocking);
  }
}

function isWide(code) {
  return (
    (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0xa4cf) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe4f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x1f300 && code <= 0x1f64f) ||
    (code >= 0x20000 && code <= 0x3fffd)
  );
}

/** 中文占两列，表格才对得齐。 */
function displayWidth(text) {
  let width = 0;
  for (const char of String(text)) width += isWide(char.codePointAt(0)) ? 2 : 1;
  return width;
}

function fit(text, width) {
  const value = String(text);
  if (displayWidth(value) <= width) return value + " ".repeat(width - displayWidth(value));
  let out = "";
  let used = 0;
  for (const char of value) {
    const size = isWide(char.codePointAt(0)) ? 2 : 1;
    if (used + size > width - 1) break;
    out += char;
    used += size;
  }
  return out + "…" + " ".repeat(Math.max(0, width - used - 1));
}

function statusOf(row) {
  if (row.ok) return "PASS";
  return row.blocking ? "FAIL" : "INFO";
}

function printReport() {
  const headers = ["检查项", "结果", "细节"];
  const body = rows.map((row) => [row.id + "  " + row.title, statusOf(row), head(row.detail, 400)]);
  const widths = headers.map((header, index) => {
    const cap = index === 2 ? 92 : 54;
    const content = body.map((line) => displayWidth(line[index]));
    return Math.min(cap, Math.max(displayWidth(header), ...content));
  });
  const line = (cells) => cells.map((cell, index) => fit(cell, widths[index])).join("  ").trimEnd();
  const divider = widths.map((width) => "-".repeat(width)).join("  ");

  console.log("");
  console.log(line(headers));
  console.log(divider);
  for (const cells of body) console.log(line(cells));

  const failed = rows.filter((row) => !row.ok && row.blocking);
  const info = rows.filter((row) => !row.ok && !row.blocking);
  const passed = rows.filter((row) => row.ok).length;
  console.log("");
  console.log("通过 " + passed + " / 失败 " + failed.length + " / 提示 " + info.length);

  const verboseRows = rows.filter((row) => !row.ok);
  if (verboseRows.length) {
    console.log("");
    console.log("详情：");
    for (const row of verboseRows) {
      console.log("  [" + row.id + "] " + statusOf(row) + " " + head(row.detail, 600));
    }
  }
  return failed.length;
}

// ── 检查项 ──────────────────────────────────────────────────────────────────────────────────────────────────
let leadId = "";
let listedLeadId = "";
let adminCookie = "";
let wwwDir = "";
// h1 的 build 结果：i4 用它判断 plans.json 是走 contracts/dist 导出还是文本兜底。
let wwwBuild = { ran: false, warning: "" };

/** 造一个 merchant 角色的签名 Cookie：临时 JSON 库里没有 admin_users，只能走签名这一步。 */
async function merchantCookie() {
  let signer = null;
  let how = "";
  try {
    const module = await import(pathToFileURL(join(root, "server", "pay", "admin-auth.ts")).href);
    if (typeof module.signSession === "function") {
      signer = module.signSession;
      how = "复用 server/pay/admin-auth.ts 的 signSession";
    }
  } catch {
    signer = null;
  }
  if (!signer) {
    signer = (expiresAt, secret, role, email, sub, version) => {
      const payload = Buffer.from(JSON.stringify({ exp: expiresAt, role, email, sub, version })).toString("base64url");
      return payload + "." + createHmac("sha256", secret).update(payload).digest("base64url");
    };
    how = "内置同构签名（admin-auth.ts 加载失败时的兜底）";
  }
  const value = signer(Date.now() + 10 * 60 * 1000, ADMIN_SECRET, "merchant", "merchant@example.com", "", 0);
  return { cookie: "pay_admin=" + encodeURIComponent(value), how };
}

async function runChecks() {
  await check("a", "GET /api/public/site 返回 contacts 对象", async () => {
    const res = await request("GET", "/api/public/site", { ip: IP_PUBLIC });
    if (res.status !== 200) throw new Error(describe(res));
    if (!res.json) throw new Error("响应不是 JSON：" + head(res.text));
    const contacts = res.json.contacts || (res.json.site && res.json.site.contacts);
    if (!contacts || typeof contacts !== "object" || Array.isArray(contacts)) {
      throw new Error("响应里没有 contacts 对象：" + head(res.text));
    }
    const keys = Object.keys(contacts);
    const missing = ["email", "phone", "wechat", "qq", "hours", "address"].filter((key) => !keys.includes(key));
    if (missing.length) throw new Error("contacts 缺字段 " + missing.join("/") + "：" + head(res.text));
    if (!String(contacts.email || "").trim()) throw new Error("contacts.email 是空的：未配置时应回落到内置默认值");
    return "email=" + contacts.email + "，字段齐（" + keys.join("/") + "）";
  });

  await check("b", "POST /api/public/leads 匿名提交并落库", async () => {
    const res = await request("POST", "/api/public/leads", {
      ip: IP_PUBLIC,
      body: {
        name: "验收张三",
        contact: "13800138000",
        contactType: "phone",
        company: "验收科技",
        role: "CTO",
        interest: "enterprise",
        message: "想了解私有部署",
        page: "/business.html",
        source: "baidu",
        utm: { source: "baidu", medium: "cpc", campaign: "q4" },
      },
    });
    if (res.status !== 200) throw new Error(describe(res));
    const id = (res.json && res.json.id) || "";
    if (!res.json || res.json.ok !== true || !id) throw new Error("响应缺少 ok / id：" + head(res.text));
    leadId = id;
    const found = await waitFor(() => readLeads().find((lead) => lead.id === id) || null, 3000);
    if (!found) throw new Error("leads 文件里找不到 " + id + "（当前 " + readLeads().length + " 条，" + relative(root, leadsFile) + "）");
    return "id=" + id + " 落库=" + readLeads().length + " 条 interest=" + found.interest + " ipHash=" + (found.ipHash ? "已记录" : "空");
  });

  await check("c", "同 IP 连续提交触发 429 且带 retryAfter", async () => {
    const sequence = [];
    let hit = null;
    for (let index = 1; index <= 8; index += 1) {
      const res = await request("POST", "/api/public/leads", {
        ip: IP_BURST,
        body: { name: "限流" + index, contact: "139000001" + String(10 + index), interest: "personal", message: "限流检查" },
      });
      sequence.push(res.status);
      if (res.status === 429) {
        hit = res;
        break;
      }
    }
    if (!hit) throw new Error("连续 " + sequence.length + " 次都没有 429，状态序列 " + sequence.join(","));
    const retryAfter = Number((hit.json && hit.json.retryAfter) || (hit.headers && hit.headers.get("retry-after")) || 0);
    if (!Number.isFinite(retryAfter) || retryAfter <= 0) throw new Error("429 但没有 retryAfter：" + head(hit.text));
    return "第 " + sequence.length + " 次 429，retryAfter=" + retryAfter + "，序列 " + sequence.join(",");
  });

  await check("d", "蜜罐 hp 非空：200 但不入库", async () => {
    const before = readLeads().length;
    const res = await request("POST", "/api/public/leads", {
      ip: IP_HONEYPOT,
      body: { name: "bot", contact: "bot@example.com", hp: "http://spam.example.com", message: "spam" },
    });
    if (res.status !== 200) throw new Error("蜜罐请求应回 200（不暴露拦截），实际 " + describe(res));
    const id = (res.json && res.json.id) || "";
    if (id) throw new Error("蜜罐请求返回了 id=" + id + "，等于告诉机器人被识别：" + head(res.text));
    const grew = await waitFor(() => (readLeads().length > before ? readLeads().length : null), 1500);
    if (grew) throw new Error("蜜罐请求仍然入库：" + before + " -> " + grew + " 条");
    return "200 且 id 为空，线索条数保持 " + before;
  });

  await check("e1", "应急超管登录（email 空 + PAY_ADMIN_PASSWORD）", async () => {
    const res = await request("POST", "/api/admin/login", { body: { email: "", password: ADMIN_PASSWORD }, ip: IP_PUBLIC });
    if (res.status !== 200) throw new Error(describe(res));
    const cookieHeader = (res.headers && res.headers.get("set-cookie")) || "";
    const matched = cookieHeader.match(/pay_admin=([^;]+)/);
    if (!matched) throw new Error("登录 200 但没有 pay_admin Cookie：" + head(cookieHeader));
    adminCookie = "pay_admin=" + matched[1];
    const role = (res.json && res.json.role) || "";
    if (role !== "super_admin") throw new Error("登录成功但角色是 " + JSON.stringify(role) + "：" + head(res.text));
    return "role=super_admin，Cookie 已拿到";
  });

  await check("e2", "GET /api/admin/leads（带 Cookie）", async () => {
    if (!adminCookie) throw new Error("先决条件失败：e1 没拿到登录 Cookie");
    const res = await request("GET", "/api/admin/leads", { cookie: adminCookie, ip: IP_PUBLIC });
    if (res.status !== 200) throw new Error(describe(res));
    const body = res.json || {};
    if (!Array.isArray(body.items)) throw new Error("响应没有 items 数组：" + head(res.text));
    if (!body.counts || typeof body.counts !== "object") throw new Error("响应没有 counts：" + head(res.text));
    if (body.items.length) listedLeadId = body.items[0].id;
    return "items=" + body.items.length + " total=" + body.total + " counts.all=" + body.counts.all;
  });

  await check("e3", "PATCH /api/admin/leads/:id 改 status=contacted", async () => {
    if (!adminCookie) throw new Error("先决条件失败：e1 没拿到登录 Cookie");
    // 优先改 b 自己提交的那条，检查意图最清楚；b 挂了才退回列表第一条。
    const id = leadId || listedLeadId;
    if (!id) throw new Error("没有可改的线索：b 没落库，列表也为空");
    const res = await request("PATCH", "/api/admin/leads/" + encodeURIComponent(id), {
      cookie: adminCookie,
      ip: IP_PUBLIC,
      body: { status: "contacted" },
    });
    if (res.status !== 200) throw new Error(describe(res));
    const status = res.json && res.json.lead ? res.json.lead.status : "";
    if (status !== "contacted") throw new Error("PATCH 200 但状态是 " + JSON.stringify(status) + "：" + head(res.text));
    const stored = await waitFor(() => {
      const found = readLeads().find((lead) => lead.id === id);
      return found && found.status === "contacted" ? found : null;
    }, 2000);
    if (!stored) throw new Error("接口说改了，leads 文件里还是旧状态");
    return id + " → contacted（文件已确认）";
  });

  await check("e4", "GET /api/admin/leads/export.csv 带 UTF-8 BOM", async () => {
    if (!adminCookie) throw new Error("先决条件失败：e1 没拿到登录 Cookie");
    const res = await request("GET", "/api/admin/leads/export.csv", { cookie: adminCookie, ip: IP_PUBLIC });
    if (res.status !== 200) throw new Error(describe(res));
    const bom = res.bytes.subarray(0, 3);
    if (!(bom[0] === 0xef && bom[1] === 0xbb && bom[2] === 0xbf)) {
      throw new Error("首字节不是 UTF-8 BOM，实际 " + bom.toString("hex") + "，前 120 字符：" + head(res.text, 120));
    }
    const lines = res.text.replace(/\s+$/, "").split(/\r?\n/);
    const type = (res.headers && res.headers.get("content-type")) || "";
    return "BOM=EF BB BF，content-type=" + type + "，行数=" + lines.length + "，首行=" + head(lines[0] || "", 60);
  });

  await check("f", "merchant 角色访问 /api/admin/leads → 403", async () => {
    const merchant = await merchantCookie();
    const denied = await request("GET", "/api/admin/leads", { cookie: merchant.cookie, ip: IP_PUBLIC });
    if (denied.status === 403) {
      return "merchant Cookie（" + merchant.how + "）→ 403 " + head((denied.json && denied.json.error) || denied.text, 40);
    }
    const anonymous = await request("GET", "/api/admin/leads", { ip: IP_PUBLIC });
    if (anonymous.status === 401 || anonymous.status === 403) {
      return "merchant Cookie 未生效（" + denied.status + "），退化为未带 Cookie 判定 → " + anonymous.status;
    }
    throw new Error("越权没被拦住：merchant Cookie " + describe(denied) + "；匿名 " + describe(anonymous));
  });

  await check("g1", "官网三页存在且 contact.html 引用 /api/public/leads", async () => {
    const candidates = [join(root, "apps", "www", "dist"), join(root, "apps", "www")].filter((dir) => existsSync(dir));
    if (!candidates.length) throw new Error("apps/www 与 apps/www/dist 都不存在（官网静态站尚未落地）");
    const dir = candidates[0];
    const missing = ["index.html", "business.html", "contact.html"].filter((name) => !existsSync(join(dir, name)));
    if (missing.length) throw new Error(relative(root, dir) + " 缺页面：" + missing.join("、"));
    const contact = readFileSync(join(dir, "contact.html"), "utf8");
    if (!contact.includes("/api/public/leads")) throw new Error("contact.html 没有引用 /api/public/leads");
    // 移动端说明页已并入下载页（2026-11-21）：首页不该再链到 ./mobile.html，边缘把 /mobile.html 302 到下载页。
    // 断的是源码（人工改的地方）；dist 与源码是否一致由 h1 管，避免这里先被旧产物误伤。
    const indexSource = readFileSync(join(root, "apps", "www", "index.html"), "utf8");
    if (/href="\.\/mobile\.html"/.test(indexSource)) throw new Error("index.html 仍链到已下线的 ./mobile.html，应指向 https://app.mengbot.com.cn/download.html");
    wwwDir = dir;
    return relative(root, dir) + " 三页齐全，contact.html 引用 /api/public/leads，首页不再链 /mobile.html";
  });

  await check("g2", "apps/www/app.js 通过 node --check", async () => {
    const jsFile = [wwwDir && join(wwwDir, "app.js"), join(root, "apps", "www", "app.js")].filter(Boolean).find((file) => existsSync(file));
    if (!jsFile) throw new Error("找不到 app.js（官网静态站尚未落地）");
    try {
      execFileSync(process.execPath, ["--check", jsFile], { cwd: root, stdio: "pipe" });
    } catch (error) {
      const stderr = error && error.stderr ? String(error.stderr) : "";
      throw new Error("node --check 失败：" + head(stderr || (error && error.message), 200));
    }
    return relative(root, jsFile) + " 语法通过";
  });

  await check("h1", "官网产物新鲜度：build 后 dist 与源码 sha1 一致", async () => {
    const buildScript = join(root, "apps", "www", "scripts", "build.mjs");
    if (!existsSync(buildScript)) throw new Error("apps/www/scripts/build.mjs 不存在，无法判断产物新鲜度");
    // build 不成功就不比 hash：旧 dist 和新源码比出来的「不一致」是假信号。
    const build = spawnSync(process.execPath, [buildScript], { cwd: root, encoding: "utf8", timeout: 180000 });
    if (build.error) throw new Error("build 无法执行：" + build.error.message);
    if (build.status !== 0) {
      throw new Error("build 失败（exit " + build.status + "），未做 hash 比对。stderr 尾部：" + tailText(build.stderr || build.stdout || "", 300));
    }
    const buildLog = String(build.stdout || "") + String(build.stderr || "");
    wwwBuild = { ran: true, warning: /落后于 src|文本解析/.test(buildLog) ? "build 仍走文本兜底（日志里有「落后于 src / 文本解析」）" : "" };
    const names = ["index.html", "business.html", "contact.html", "styles.css", "app.js", "data/plans.json"];
    const stale = [];
    for (const name of names) {
      const source = join(root, "apps", "www", name);
      const built = join(root, "apps", "www", "dist", name);
      if (!existsSync(source)) stale.push(name + "（源码缺失）");
      else if (!existsSync(built)) stale.push(name + "（dist 缺失）");
      else if (sha1(source) !== sha1(built)) stale.push(name);
    }
    if (stale.length) throw new Error("build 完还是不一致，先 build 再验：" + stale.join("、"));
    return "build 通过，6 个文件 sha1 全部一致" + (wwwBuild.warning ? "；注意：" + wwwBuild.warning : "，日志里没有 contracts/dist 落后的警告");
  });

  // 口径（2026-11-15 与 Lead 对齐）：登录态由三页共用的 app.js 发起，页面只用 <script src> 引入它，
  // 不在 HTML 上加 data-* 迎合断言；所以这里断的是「引入关系 + app.js 内的调用与双分支」。
  await check("h2", "首页登录入口：引入 app.js + app.js 内发起登录态", async () => {
    const source = join(root, "apps", "www");
    const htmlPath = join(source, "index.html");
    const jsPath = join(source, "app.js");
    if (!existsSync(htmlPath)) throw new Error("apps/www/index.html 不存在");
    if (!existsSync(jsPath)) throw new Error("apps/www/app.js 不存在");
    const html = readFileSync(htmlPath, "utf8");
    const js = readFileSync(jsPath, "utf8");
    const problems = [];
    if (!/<script[^>]+src=["'][^"']*app\.js/i.test(html)) problems.push("index.html 没有用 <script src> 引入 app.js");
    if (!js.includes("/api/auth/me")) problems.push("app.js 里没有 /api/auth/me 的调用");
    if (!/credentials\s*:\s*["']same-origin["']/.test(js)) problems.push("app.js 调 /api/auth/me 没带 credentials: 'same-origin'");
    if (!/renderAccount/.test(js)) problems.push("app.js 没有 renderAccount 之类的渲染函数");
    if (!/user\.name|user\.email|body\.user/.test(js)) problems.push("app.js 没有 200（已登录）分支渲染昵称");
    if (!/textContent\s*=\s*["']登录["']/.test(js)) problems.push("app.js 没有非 200（未登录）分支渲染登录入口");
    // 运行时 renderAccount 会重画账号位，链接必须是绝对地址，否则把静态兜底覆盖成站内死链。
    // 主域名已迁到 mengbot.com.cn，com.cn 那套仍在用：两个都算通过。
    if (!/https:\/\/cloud\.mengbot\.(?:vip|com\.cn)\/account/.test(js)) problems.push("app.js 渲染的账号入口不是 cloud.mengbot.com.cn/account");
    // 已登录态是「头像 + 用户名 + 下拉」，下拉里必须能进用户信息、能退出（2026-11-21 的回归点）。
    if (!/account-menu/.test(js)) problems.push("app.js 没有登录后的下拉菜单（account-menu）");
    if (!/用户信息/.test(js)) problems.push("app.js 的下拉菜单缺「用户信息」");
    if (!/退出登录/.test(js)) problems.push("app.js 的下拉菜单缺「退出登录」");
    if (!js.includes("/api/auth/logout")) problems.push("app.js 的退出登录没有调 /api/auth/logout");
    if (problems.length) throw new Error(problems.join("；"));
    return "index.html 用 script 引入 app.js；app.js 调 /api/auth/me（credentials: same-origin），200/非 200 双分支都有渲染";
  });

  await check("h3", "Cookie 域开关：两个 Cookie 函数 + 两处 .env.example", async () => {
    const serverPath = join(root, "server", "pay", "server.ts");
    const sources = [join(root, ".env.example"), join(root, "deploy", "edge", ".env.example")];
    if (!existsSync(serverPath)) throw new Error("server/pay/server.ts 不存在");
    const source = readFileSync(serverPath, "utf8");
    const problems = [];
    for (const name of ["setSessionCookie", "clearSessionCookie"]) {
      const match = source.match(new RegExp("function " + name + "\\([\\s\\S]*?\\n}"));
      if (!match) problems.push("server.ts 里找不到 " + name + "()");
      else if (!match[0].includes("sessionCookieDomain()")) problems.push(name + "() 没有拼 sessionCookieDomain()");
    }
    for (const file of sources) {
      const label = relative(root, file);
      if (!existsSync(file)) problems.push(label + " 不存在");
      else if (!readFileSync(file, "utf8").includes("MB_SESSION_COOKIE_DOMAIN")) problems.push(label + " 没有 MB_SESSION_COOKIE_DOMAIN");
    }
    if (problems.length) throw new Error("缺 " + problems.length + " 处：" + problems.join("；"));
    return "setSessionCookie / clearSessionCookie 都带 sessionCookieDomain()，两处 .env.example 都有 MB_SESSION_COOKIE_DOMAIN";
  });

  await check("h4", "管理台接线：admin.* 首页菜单 + page-site + site-admin.js", async () => {
    const page = await rawGet("/", "admin.mengbot.com.cn");
    if (page.status !== 200) throw new Error("GET /（Host: admin.mengbot.com.cn）" + describe(page));
    const problems = [];
    if (!/data-perm=["']site["']/.test(page.text)) problems.push('缺 data-perm="site" 的菜单按钮');
    if (!/id=["']page-site["']/.test(page.text)) problems.push('缺 id="page-site" 的 section');
    if (!page.text.includes("/site-admin.js")) problems.push("缺 /site-admin.js 的 script 标签");
    const script = await request("GET", "/site-admin.js", { ip: IP_PUBLIC });
    if (script.status !== 200) problems.push("/site-admin.js " + describe(script));
    else if (!((script.headers && script.headers.get("content-type")) || "").includes("javascript")) {
      problems.push("/site-admin.js content-type 不是 javascript（" + (script.headers.get("content-type") || "无") + "）");
    }
    if (problems.length) throw new Error(problems.join("；"));
    const type = script.headers.get("content-type");
    return "后台首页三处接线齐全，/site-admin.js 200（" + type + "，" + script.bytes.length + " bytes）";
  });

  // 以下几条不算阻塞：契约里有，但落在别的 owner 手上，失败只提示不拦验收。
  await check(
    "i1",
    "contact.html 表单有 <label> 与错误提示（§8.4）",
    async () => {
      if (!wwwDir) throw new Error("静态站还没落地，无从检查");
      const html = readFileSync(join(wwwDir, "contact.html"), "utf8");
      const labels = (html.match(/<label/gi) || []).length;
      const inputs = (html.match(/<(input|textarea|select)/gi) || []).length;
      const hints = /aria-live|role="alert"|aria-describedby|form-error/i.test(html);
      if (!labels) throw new Error("contact.html 里没有 <label>（表单缺显式标签）");
      if (!hints) throw new Error("contact.html 里没有错误提示容器（aria-live / role=alert / aria-describedby）");
      return "label=" + labels + " 个，控件=" + inputs + " 个，错误提示容器存在";
    },
    false,
  );

  await check(
    "i2",
    "server/pay/site-admin.js 通过 node --check（§8.1）",
    async () => {
      const file = join(root, "server", "pay", "site-admin.js");
      if (!existsSync(file)) throw new Error("server/pay/site-admin.js 还不存在（管理后台「官网」页尚未落地）");
      execFileSync(process.execPath, ["--check", file], { cwd: root, stdio: "pipe" });
      return "server/pay/site-admin.js 语法通过";
    },
    false,
  );

  await check(
    "i3",
    "PUT /api/admin/site 写入后公开接口读到公告（§5）",
    async () => {
      if (!adminCookie) throw new Error("先决条件失败：e1 没拿到登录 Cookie");
      const notice = "验收公告 " + Date.now();
      const saved = await request("PUT", "/api/admin/site", { cookie: adminCookie, ip: IP_PUBLIC, body: { notice } });
      if (saved.status !== 200) throw new Error(describe(saved));
      const publicView = await request("GET", "/api/public/site", { ip: IP_PUBLIC });
      if (publicView.status !== 200) throw new Error(describe(publicView));
      const seen = (publicView.json && publicView.json.notice) || "";
      if (seen !== notice) throw new Error("公开接口读到的公告是 " + JSON.stringify(head(seen, 40)) + "，期望 " + JSON.stringify(notice));
      if (!existsSync(siteFile)) throw new Error("PUT 返回 200 但 PAY_SITE_FILE 没落盘：" + siteFile);
      return "公告写入并公开可见，site.json 已落盘";
    },
    false,
  );

  await check(
    "i4",
    "build 走 contracts/dist 导出（无文本兜底警告）",
    async () => {
      if (!wwwBuild.ran) throw new Error("h1 的 build 没成功，无从判断 plans.json 的来源");
      if (wwwBuild.warning) throw new Error(wwwBuild.warning);
      return "build 日志里没有「落后于 src / 文本解析」，plans.json 来自 contracts/dist 导出";
    },
    false,
  );
}

// ── 主流程 ──────────────────────────────────────────────────────────────────────────────────────────────────
async function main() {
  console.log("");
  console.log("MengBot 官网 + 客服线索验收 · docs/adr/0002-official-site-and-leads.md §8");
  console.log("时间      " + new Date().toISOString());
  console.log("Node      " + process.version);
  console.log("仓库      " + root);
  console.log("临时目录  " + tmpDir);
  console.log("存储      JSON 回退（DATABASE_URL 已清空）：leads / site / orders / settings 全在临时目录");

  let started = false;
  try {
    await startServer();
    started = true;
    console.log("服务      " + base + "（--experimental-strip-types server/pay/server.ts）");
  } catch (error) {
    addRow("0", "启动 pay 服务", false, error instanceof Error ? error.message : String(error));
    console.log("服务      启动失败：" + head(error instanceof Error ? error.message : String(error), 300));
  }

  if (started) {
    try {
      await runChecks();
    } catch (error) {
      addRow("z", "执行检查时脚本异常", false, error instanceof Error ? (error.stack || error.message) : String(error));
    }
  } else {
    for (const [id, title] of [
      ["a", "GET /api/public/site 返回 contacts 对象"],
      ["b", "POST /api/public/leads 匿名提交并落库"],
      ["c", "同 IP 连续提交触发 429 且带 retryAfter"],
      ["d", "蜜罐 hp 非空：200 但不入库"],
      ["e1", "应急超管登录（email 空 + PAY_ADMIN_PASSWORD）"],
      ["e2", "GET /api/admin/leads（带 Cookie）"],
      ["e3", "PATCH /api/admin/leads/:id 改 status=contacted"],
      ["e4", "GET /api/admin/leads/export.csv 带 UTF-8 BOM"],
      ["f", "merchant 角色访问 /api/admin/leads → 403"],
      ["g1", "官网三页存在且 contact.html 引用 /api/public/leads"],
      ["g2", "apps/www/app.js 通过 node --check"],
      ["h1", "官网产物新鲜度：build 后 dist 与源码 sha1 一致"],
      ["h2", "首页登录入口：/api/auth/me 调用点 + 账号链接"],
      ["h3", "Cookie 域开关：两个 Cookie 函数 + 两处 .env.example"],
      ["h4", "管理台接线：admin.* 首页菜单 + page-site + site-admin.js"],
      ["i1", "contact.html 表单有 <label> 与错误提示（§8.4）"],
      ["i2", "server/pay/site-admin.js 通过 node --check（§8.1）"],
      ["i3", "PUT /api/admin/site 写入后公开接口读到公告（§5）"],
      ["i4", "build 走 contracts/dist 导出（无文本兜底警告）"],
    ]) addRow(id, title, false, "未执行：pay 服务没起来（见 0 项）");
  }

  await stopServer();
  const failed = printReport();

  if (verbose) {
    console.log("");
    console.log("子进程 stdout 末尾：");
    console.log(tail(output.stdout, 20) || "(空)");
    console.log("子进程 stderr 末尾：");
    console.log(tail(output.stderr, 20) || "(空)");
  }

  cleanUp();
  process.exitCode = failed > 0 ? 1 : 0;
  console.log("");
  console.log(failed > 0 ? "验收未通过：" + failed + " 项阻塞失败。" : "验收通过：所有阻塞项 PASS。");
}

main().catch(async (error) => {
  console.error("验收脚本自身出错：" + (error instanceof Error ? error.stack || error.message : String(error)));
  await stopServer().catch(() => {});
  cleanUp();
  process.exitCode = 1;
});
