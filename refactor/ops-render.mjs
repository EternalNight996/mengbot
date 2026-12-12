#!/usr/bin/env node
// ops-render —— 由 hosts.yaml 生成 Caddyfile + 路由矩阵，并做结构校验。
// 项目特化规则（必须声明的 host、可复用 snippet、api 404 策略）全部写在 hosts.yaml 里，工具本身不假设任何项目。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const pick = (name, dflt) => { const i = argv.indexOf("--" + name); return i >= 0 ? path.resolve(argv[i + 1]) : dflt; };
const CHECK = argv.includes("--check");
// 用环境变量代替写死的域名：跨环境部署（测试/生产）时只改 env，不改仓库
const ENV_PLACEHOLDERS = argv.includes("--env-placeholders");
const hostExpr = (h) => (ENV_PLACEHOLDERS && h.env ? "{$" + h.env + "}" : h.host);
const SRC = pick("src", path.join(here, "hosts.yaml"));
const OUT = pick("out", path.join(here, "out"));

// ---- 最小 YAML 子集 ----
const stripComment = (line) => { let q = null; for (let i = 0; i < line.length; i++) { const c = line[i]; if (q) { if (c === q) q = null; continue; } if (c === '"' || c === "'") { q = c; continue; } if (c === "#" && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i); } return line; };
const unquote = (s) => { s = s.trim(); if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) { const b = s.slice(1, -1); return s[0] === '"' ? b.replace(/\\"/g, '"').replace(/\\\\/g, "\\") : b; } return s; };
const scalar = (v) => { const s = unquote(v); if (s === "true") return true; if (s === "false") return false; if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s); return s; };
const splitTop = (s, sep) => { const out = []; let d = 0, q = null, cur = ""; for (const c of s) { if (q) { cur += c; if (c === q) q = null; continue; } if (c === '"' || c === "'") { q = c; cur += c; continue; } if ("{[".includes(c)) d++; if ("}]".includes(c)) d--; if (c === sep && d === 0) { out.push(cur); cur = ""; continue; } cur += c; } if (cur.trim()) out.push(cur); return out; };
const value = (raw) => { const s = raw.trim(); if (s.startsWith("{") && s.endsWith("}")) { const o = {}; for (const p of splitTop(s.slice(1, -1), ",")) { const i = p.indexOf(":"); o[unquote(p.slice(0, i))] = value(p.slice(i + 1)); } return o; } if (s.startsWith("[") && s.endsWith("]")) return splitTop(s.slice(1, -1), ",").map(value); return scalar(s); };

function parseYaml(text) {
  const lines = text.split("\n").map(stripComment).filter((l) => l.trim().length);
  let i = 0;
  const ind = (l) => l.match(/^ */)[0].length;
  function block(indent) {
    const isList = /^\s*- /.test(lines[i]);
    const out = isList ? [] : {};
    while (i < lines.length && ind(lines[i]) === indent) {
      const body = lines[i].slice(indent);
      if (isList) {
        const item = body.replace(/^- /, "");
        if (!item.trim().startsWith("{") && item.includes(":")) {
          const obj = {};
          const k = unquote(item.slice(0, item.indexOf(":")));
          const rest = item.slice(item.indexOf(":") + 1).trim();
          i++;
          if (rest) obj[k] = value(rest);
          else if (i < lines.length && ind(lines[i]) > indent) obj[k] = block(ind(lines[i]));
          while (i < lines.length && ind(lines[i]) > indent && !/^\s*- /.test(lines[i])) {
            const sub = lines[i].slice(ind(lines[i]));
            const kk = unquote(sub.slice(0, sub.indexOf(":")));
            const rr = sub.slice(sub.indexOf(":") + 1).trim();
            const prev = lines[i]; i++;
            if (rr) obj[kk] = value(rr);
            else if (i < lines.length && ind(lines[i]) > ind(prev)) obj[kk] = block(ind(lines[i]));
          }
          out.push(obj);
        } else { out.push(value(item)); i++; }
      } else {
        const k = unquote(body.slice(0, body.indexOf(":")));
        const rest = body.slice(body.indexOf(":") + 1).trim();
        const prev = lines[i]; i++;
        if (rest) out[k] = value(rest);
        else if (i < lines.length && ind(lines[i]) > ind(prev)) out[k] = block(ind(lines[i]));
        else out[k] = null;
      }
    }
    return out;
  }
  return block(ind(lines[0]));
}

const doc = parseYaml(fs.readFileSync(SRC, "utf8"));
const edge = doc.edge || doc;
const hosts = edge.hosts || [];
const snippets = edge.snippets || {};
const require = edge.require || {};

// ---- 校验 ----
const errors = [];
const warns = [];
const isTarget = (v) => snippets[v] || /^https?:\/\//.test(v) || /^[a-z0-9.-]+:\d+$/.test(v) || /^\{\$[A-Z0-9_]+:/.test(v);
for (const h of hosts) {
  if (!h.host) { errors.push("host 条目缺少 host 字段"); continue; }
  const routes = h.routes || [];
  if (!routes.length) errors.push(h.host + ": 没有任何 route");
  const fb = routes.filter((r) => r.fallback);
  if (fb.length > 1) errors.push(h.host + ": 多个 fallback");
  if (fb.length === 1 && routes[routes.length - 1] !== fb[0]) errors.push(h.host + ": fallback 必须是最后一条");
  const seen = new Set();
  for (const r of routes) {
    if (!r.match) errors.push(h.host + ": route 缺少 match");
    if (seen.has(r.match)) errors.push(h.host + ": 重复 match " + r.match);
    seen.add(r.match);
    const t = r.to || {};
    if (!t.kind) errors.push(h.host + " " + r.match + ": to 缺少 kind");
    if (t.kind === "proxy" && !isTarget(String(t.target || ""))) errors.push(h.host + " " + r.match + ": 未知 proxy target " + t.target);
    if (t.kind === "static" && !t.root) errors.push(h.host + " " + r.match + ": static 缺少 root");
    if (t.kind === "rewrite" && !r.rewrite) errors.push(h.host + " " + r.match + ": rewrite 需要 route.rewrite");
    if (t.kind === "redirect" && !t.target) errors.push(h.host + " " + r.match + ": redirect 缺少 target");
  }
  if (!h.unit && !routes.every((r) => r.to?.kind === "redirect" || r.to?.kind === "external")) warns.push(h.host + ": 没有声明 unit");
}
const names = hosts.map((h) => h.host);
for (const must of require.hosts || []) if (!names.includes(must)) errors.push("缺少必须声明的 host: " + must);
if (require.api_host_404) {
  const h = hosts.find((x) => x.host === require.api_host_404);
  if (h) { const last = (h.routes || []).slice(-1)[0]; if (last?.to?.kind !== "reject") errors.push(require.api_host_404 + " 最后一条必须是显式 404"); }
}

// ---- 渲染 ----
const L = ["# 由 ops-render.mjs 从 " + path.basename(SRC) + " 生成。不要手改。"];
for (const [name, s] of Object.entries(snippets)) {
  L.push("(" + name + ") {");
  L.push("\treverse_proxy " + s.proxy + " {");
  L.push("\t\theader_up Host {http.request.host}");
  if (s.tls_trust_pool) { L.push("\t\ttransport http {"); L.push("\t\t\ttls_trust_pool file " + s.tls_trust_pool); L.push("\t\t}"); }
  L.push("\t}");
  L.push("}");
}
for (const h of hosts) {
  L.push("", hostExpr(h) + " {");
  if (h.note) L.push("\t# " + h.note);
  L.push("\tencode zstd gzip");
  // 缓存策略：版本化资源长缓存，页面必须回源校验
  if (h.cache) {
    const assets = h.cache.assets || "*.css *.js *.png *.svg *.ico *.webmanifest *.woff2 *.woff";
    const pageExcept = h.cache.page_except ? h.cache.page_except + " " : "";
    L.push("\t@asset path " + assets);
    L.push("\theader @asset Cache-Control \"" + (h.cache.assets_max_age || "public, max-age=31536000, immutable") + "\"");
    L.push("\t@page not path " + pageExcept + assets);
    L.push("\theader @page Cache-Control \"" + (h.cache.page_max_age || "no-cache") + "\"");
  }
  for (const r of h.routes || []) {
    const t = r.to || {};
    if (t.kind === "redirect") { const code = t.code === 301 ? "permanent" : String(t.code || 302); L.push("\tredir " + (r.match === "*" ? "*" : r.match) + " " + t.target + " " + code); continue; }
    if (t.kind === "reject") { L.push("\thandle {"); L.push("\t\trespond " + (t.status || 404)); L.push("\t}"); continue; }
    const matcher = r.match === "*" ? "" : (String(r.match).startsWith("/") && String(r.match).endsWith("*") && !String(r.match).slice(0, -1).includes("/") ? "_path " + r.match : " " + r.match);
    L.push("\t" + (r.strip_prefix ? "handle_path" : "handle") + matcher + " {");
    if (r.rewrite) L.push("\t\trewrite * " + r.rewrite);
    if (t.kind === "rewrite") { /* 只输出上面那行 rewrite */ }
    else if (t.kind === "static") { L.push("\t\troot * " + t.root); L.push("\t\tfile_server"); }
    else if (t.kind === "external") { L.push("\t\t# 由外部服务（如 Cloudflare Worker）直接服务"); L.push("\t\trespond 421"); }
    else if (snippets[t.target]) L.push("\t\timport " + t.target);
    else {
      const extra = Array.isArray(r.headers) ? r.headers : [];
      if (!extra.length && !t.flush) { L.push("\t\treverse_proxy " + t.target + " {"); L.push("\t\t\theader_up Host {http.request.host}"); L.push("\t\t}"); }
      else {
        L.push("\t\treverse_proxy " + t.target + " {");
        L.push("\t\t\theader_up Host {http.request.host}");
        for (const h of extra) L.push("\t\t\theader_up " + h);
        if (t.flush) L.push("\t\t\tflush_interval -1");
        L.push("\t\t}");
      }
    }
    L.push("\t}");
  }
  L.push("}");
}

if (!CHECK) {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "Caddyfile"), L.join("\n") + "\n", "utf8");
  fs.writeFileSync(path.join(OUT, "routes.json"), JSON.stringify({
    generatedFrom: path.relative(process.cwd(), SRC).split(path.sep).join("/"),
    hosts: hosts.map((h) => ({ host: h.host, unit: h.unit || null, routes: (h.routes || []).map((r) => ({ match: r.match, kind: r.to?.kind, target: r.to?.target ?? r.to?.root ?? null, fallback: !!r.fallback })) }))
  }, null, 2), "utf8");
}

console.log("hosts: " + hosts.length + " | routes: " + hosts.reduce((n, h) => n + (h.routes || []).length, 0) + " | snippets: " + Object.keys(snippets).length);
for (const h of hosts) console.log("  " + h.host.padEnd(26) + (h.unit || "-").padEnd(22) + (h.routes || []).length + " route(s)");
if (warns.length) { console.log("\nwarnings:"); warns.forEach((w) => console.log("  ! " + w)); }
if (errors.length) { console.log("\nerrors:"); errors.forEach((e) => console.log("  ✗ " + e)); process.exit(1); }
console.log("\nOK" + (CHECK ? "（check）" : " → " + path.relative(process.cwd(), OUT)));
