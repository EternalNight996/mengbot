#!/usr/bin/env node
// 品牌代理：在 gpt-load 前面把产品名/图标换成 MengBot。
//
// gpt-load 的前端是 go:embed 进二进制里的，改不了静态文件；所以这里做一层极薄的
// 反向代理，只改写「展示用」的内容：
//   · /favicon.svg、/logo*  → 换成我们的图标
//   · text/html / *.js      → 字符串替换 GPT-Load → MengBot
//   · 其余（含 /v1 流式）    → 原样透传，不缓冲
import { createServer, request as httpRequest } from "node:http";
import { readFileSync } from "node:fs";
import { createAuth } from "./auth.mjs";

const LISTEN = process.env.BRAND_BIND ?? "127.0.0.1";
const PORT = Number(process.env.BRAND_PORT ?? 18080);
const UPSTREAM_HOST = process.env.UPSTREAM_HOST ?? "127.0.0.1";
const UPSTREAM_PORT = Number(process.env.UPSTREAM_PORT ?? 14000);
const ICON = process.env.BRAND_ICON ?? new URL("./app-icon.svg", import.meta.url).pathname;
let icon = null;
try { icon = readFileSync(ICON); } catch { icon = null; }
// 真正的 MengBot 应用图标（192×192 PNG）：/favicon.svg 包一层 SVG，其它图标路径直接给 PNG
const MARK = process.env.BRAND_MARK ?? "";
const MINIMAL = process.env.BRAND_MINIMAL ?? "";
let mark = null, minimal = null;
try { if (MARK) mark = readFileSync(MARK); } catch { mark = null; }
try { if (MINIMAL) minimal = readFileSync(MINIMAL); } catch { minimal = null; }
const PNG = process.env.BRAND_ICON_PNG ?? "";
let png = null, svgFromPng = null;
try {
  if (PNG) {
    png = readFileSync(PNG);
    svgFromPng = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192"><image width="192" height="192" href="data:image/png;base64,' + png.toString("base64") + '"/></svg>');
  }
} catch { png = null; svgFromPng = null; }

const BRAND_STYLE = `<style id="mengbot-brand">
  :root{--mb-accent:#176b52;--mb-accent-2:#2f9d7d;--mb-ink:#0f1512}
  html,body{background:
    radial-gradient(1200px 600px at 15% -10%, rgba(47,157,125,.28), transparent 60%),
    radial-gradient(900px 500px at 100% 0%, rgba(23,107,82,.22), transparent 55%),
    linear-gradient(180deg,#0b100e 0%,#0f1512 100%) !important;
    color:#e8efe9 !important}
  .btn-primary,button[type="submit"],button.primary{background:var(--mb-accent)!important;border-color:var(--mb-accent)!important}
  .btn-primary:hover,button[type="submit"]:hover{background:var(--mb-accent-2)!important}
  a{color:var(--mb-accent-2)}
  input,textarea,select{border-color:#28332d!important}
  input:focus,textarea:focus,select:focus{outline:2px solid rgba(47,157,125,.45)!important;border-color:var(--mb-accent)!important}
  .mb-sub{max-width:420px;margin:.5rem auto 1.25rem;text-align:center;font-size:13px;line-height:1.6;color:#9fb3a8}
  .mb-foot{position:fixed;left:0;right:0;bottom:14px;text-align:center;font-size:12px;color:#7d938a}
</style>`;
const BRAND_SCRIPT = `<script id="mengbot-brand-js">(function(){
  var SUB="MengBot 聚合网关 · 一个入口接入混元、DeepSeek、千问等模型";
  function paint(){
    var main=document.querySelector("main")||document.body;
    if(!main||document.getElementById("mb-sub-text"))return;
    var anchor=main.querySelector("h1,h2,.title");
    if(!anchor)return;
    var p=document.createElement("p");p.id="mb-sub-text";p.className="mb-sub";p.textContent=SUB;
    anchor.insertAdjacentElement("afterend",p);
    var f=document.createElement("div");f.className="mb-foot";f.textContent="MengBot · apikey.mengbot.com.cn";
    document.body.appendChild(f);
  }
  function skipKeyPrompt(){
    try{
      var pw=document.querySelector('input[type=password]');
      if(!pw||pw.value)return;
      pw.value='mengbot';
      var form=pw.closest('form');
      var btn=form&&(form.querySelector('button[type=submit]')||form.querySelector('button'));
      if(btn)setTimeout(function(){btn.click();},150);
    }catch(e){}
  }
  document.addEventListener("DOMContentLoaded",function(){paint();skipKeyPrompt();setTimeout(function(){paint();skipKeyPrompt();},900);});
})();</script>`;

const NAMES = [
  ["GPT-Load", "MengBot"],
  ["GPT Load", "MengBot"],
  ["GPT·Load", "MengBot"],
  ["gpt-load.com", "mengbot.com.cn"],
];

const rewrite = (text) => NAMES.reduce((acc, [from, to]) => acc.split(from).join(to), text);

const ACCOUNT_HOST = process.env.ACCOUNT_HOST ?? "172.18.0.1";
const ACCOUNT_PORT = Number(process.env.ACCOUNT_PORT ?? 14003);

const memberCache = new Map();
async function memberOf(req) {
  const cookie = String(req.headers.cookie ?? "");
  const hit = memberCache.get(cookie);
  if (hit && hit.exp > Date.now()) return hit.value;
  try {
    const me = await fetch("http://" + ACCOUNT_HOST + ":" + ACCOUNT_PORT + "/sso/me", {
      headers: { cookie },
      signal: AbortSignal.timeout(4000),
    });
    const value = me.ok ? await me.json() : null;
    if (memberCache.size > 500) memberCache.clear();
    memberCache.set(cookie, { value, exp: Date.now() + 30_000 });
    return value;
  } catch {
    return null;
  }
}

const MEMBER_FILE = process.env.MEMBER_FILE ?? "/opt/mengbot-brand/member.html";
let memberHtml = null;
try { memberHtml = readFileSync(MEMBER_FILE, "utf8"); } catch { memberHtml = null; }
const memberPage = () => memberHtml ?? "<!doctype html><meta charset=utf-8><title>我的梦币</title><p style='font-family:system-ui;padding:40px'>会员页未安装，请联系管理员。</p>";

const auth = createAuth({
  usersFile: process.env.AUTH_USERS_FILE ?? "/opt/mengbot-brand/users.json",
  secret: process.env.AUTH_SECRET ?? "",
  managementKey: process.env.GPTLOAD_AUTH ?? "",
  superUser: process.env.SUPER_USER ?? "",
  superPass: process.env.SUPER_PASS ?? "",
  adminUser: process.env.ADMIN_USER ?? "",
  adminPass: process.env.ADMIN_PASS ?? "",
});

const server = createServer(async (req, res) => {
  const url = req.url ?? "/";
  const iconPath = url.split("?")[0];
  if (iconPath === "/logo-minimal.svg" && minimal) {
    res.writeHead(200, { "content-type": "image/svg+xml", "cache-control": "public, max-age=3600" });
    res.end(minimal);
    return;
  }
  if ((iconPath === "/favicon.svg" || iconPath === "/logo.svg") && mark) {
    res.writeHead(200, { "content-type": "image/svg+xml", "cache-control": "public, max-age=3600" });
    res.end(mark);
    return;
  }
  if (iconPath === "/logo.svg" && svgFromPng) {
    res.writeHead(200, { "content-type": "image/svg+xml", "cache-control": "public, max-age=3600" });
    res.end(svgFromPng);
    return;
  }
  if (iconPath === "/favicon.svg" && svgFromPng) {
    res.writeHead(200, { "content-type": "image/svg+xml", "cache-control": "public, max-age=3600" });
    res.end(svgFromPng);
    return;
  }
  if ((iconPath === "/favicon.ico" || iconPath === "/favicon.png" || iconPath.startsWith("/logo")) && png) {
    res.writeHead(200, { "content-type": "image/png", "cache-control": "public, max-age=3600" });
    res.end(png);
    return;
  }
  if (iconPath === "/favicon.svg" && icon) {
    res.writeHead(200, { "content-type": "image/svg+xml", "cache-control": "public, max-age=3600" });
    res.end(icon);
    return;
  }

  const parsed = new URL(url, "http://127.0.0.1");
  const pathOnly = parsed.pathname;

  // 会员中心：只认 MengBot 登录（mb_user），与后台的超管会话分开
  if (pathOnly === "/account" || pathOnly === "/account/") {
    const member = await memberOf(req);
    if (!member) { res.writeHead(302, { location: "/sso/login" }); res.end(); return; }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    res.end(memberPage());
    return;
  }
  if (pathOnly.startsWith("/api/me/")) {
    const member = await memberOf(req);
    if (!member) { res.writeHead(401, { "content-type": "application/json" }); res.end(JSON.stringify({ error: "未登录" })); return; }
    const up = httpRequest({ host: ACCOUNT_HOST, port: ACCOUNT_PORT, method: req.method, path: url, headers: { ...req.headers, host: ACCOUNT_HOST } }, (r2) => {
      res.writeHead(r2.statusCode ?? 502, r2.headers);
      r2.pipe(res);
    });
    up.on("error", () => { res.writeHead(502); res.end(JSON.stringify({ error: "账号服务不可用" })); });
    req.pipe(up);
    return;
  }

  const verdict = auth.gate(req, parsed);
  if (!verdict.allow) {
    if (verdict.redirect) { res.writeHead(302, { location: verdict.redirect }); res.end(); return; }
    res.writeHead(403, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ error: "当前账号无权执行这个操作（apikey 管理员只能管 AccessKey 与查看）" }));
    return;
  }
  if (await auth.handle(req, res, parsed)) return;

  const headers = { ...req.headers, host: "apikey.mengbot.com.cn" };
  // 登录后由代理注入管理密钥：客户端永远看不到它
  if (verdict.inject) headers.authorization = "Bearer " + auth.managementKey;

  const upstream = httpRequest(
    { host: UPSTREAM_HOST, port: UPSTREAM_PORT, method: req.method, path: url, headers },
    (up) => {
      const type = String(up.headers["content-type"] ?? "");
      const textual = /text\/html|javascript|text\/css|application\/json/.test(type);
      if (!textual) {
        res.writeHead(up.statusCode ?? 502, up.headers);
        up.pipe(res);
        return;
      }
      const chunks = [];
      up.on("data", (c) => chunks.push(c));
      up.on("end", () => {
        let body = Buffer.concat(chunks).toString("utf8");
        // JSON 只替换产品名，不动结构；HTML/JS 全量替换展示串
        body = rewrite(body);
        if (/text\/html/.test(type) && body.includes("</head>")) {
          body = body.replace("</head>", BRAND_STYLE + BRAND_SCRIPT + "</head>");
        }
        const headers = { ...up.headers };
        delete headers["content-length"];
        headers["content-length"] = Buffer.byteLength(body);
        res.writeHead(up.statusCode ?? 502, headers);
        res.end(body);
      });
    },
  );
  upstream.on("error", () => {
    res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
    res.end("upstream unavailable");
  });
  req.pipe(upstream);
});

server.listen(PORT, LISTEN, () => console.log("mengbot brand proxy on http://" + LISTEN + ":" + PORT));