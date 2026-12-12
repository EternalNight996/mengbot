// Pull the four asset kinds from their current homes into one normalized data set.
// Sources: mengbot/skills/*/SKILL.md, server/apps-cn.ts, mengbot-teams/catalog.json,
// tmp/mcp-scrape/seed-modelscope-top20.json
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { serverFile } from "./server-paths.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../../..");          // mengbot/
const workspace = path.resolve(repo, "..");            // F:/MyApp/eternal/mengbot
const out = path.resolve(here, "../data");

const read = (p) => fs.readFileSync(p, "utf8");
const assetIcon = (slug) => {
  for (const ext of ["ico", "png"]) {
    const p = path.join(here, "..", "assets", "icons", slug + "." + ext);
    if (fs.existsSync(p)) return "/assets/icons/" + slug + "." + ext;
  }
  return null;
};
const mcpIcon = (id) => {
  const safe = String(id).replace(/[^a-zA-Z0-9._-]/g, "_");
  for (const ext of ["png", "ico"]) {
    const p = path.join(here, "..", "assets", "icons", "mcp", safe + "." + ext);
    if (fs.existsSync(p)) return "/assets/icons/mcp/" + safe + "." + ext;
  }
  return null;
};
const APP_AUTHORS = {
  feishu: { name: '飞书 · 字节跳动', url: 'https://www.feishu.cn' },
  wecom: { name: '企业微信 · 腾讯', url: 'https://work.weixin.qq.com' },
  dingtalk: { name: '钉钉 · 阿里巴巴', url: 'https://www.dingtalk.com' },
  wechat: { name: '微信 · 腾讯', url: 'https://weixin.qq.com' },
  yuque: { name: '语雀 · 阿里巴巴', url: 'https://www.yuque.com' },
  'tencent-docs': { name: '腾讯文档 · 腾讯', url: 'https://docs.qq.com' },
  kdocs: { name: '金山文档 · 金山办公', url: 'https://www.kdocs.cn' },
  qqmail: { name: 'QQ 邮箱 · 腾讯', url: 'https://mail.qq.com' },
  'baidu-netdisk': { name: '百度网盘 · 百度', url: 'https://pan.baidu.com' },
};

const DEFAULT_AUTHOR_URL = "https://github.com/EternalNight996/mengbot-teams";
const fixUrl = (u) => { const s = String(u || '').trim(); const m = s.match(/^https?:\/\/(https?:\/\/.+)$/); return m ? m[1] : s; };
const OURS = /(mengbot|梦游|mengyou)/i;
const normAuthor = (a) => {
  const name = a && a.name ? String(a.name).trim() : '';
  const url = (a && a.url) || '';
  if (!name) return { name: '匿名', url: '' };
  if (OURS.test(name)) return { name: 'MengBot 原创', url };
  return { name, url };
};
const clean = (s) => String(s || '').trim().replace(/^["']|["']$/g, '');

function packageAuthor(file) {
  try {
    const raw = read(file).replace(/\r\n/g, '\n');
    const m = raw.match(/^---\n([\s\S]*?)\n---/);
    if (!m) return null;
    const block = m[1];
    const inline = block.match(/^author:[ \t]*(\S[^\n]*)$/m);
    if (inline) return { name: clean(inline[1]), url: '' };
    const nested = block.match(/^author:\s*\n((?:[ \t]+.+\n?)+)/m);
    if (!nested) return null;
    const name = nested[1].match(/name:\s*(.+)/);
    const url = nested[1].match(/url:\s*(.+)/);
    const rawUrl = url ? fixUrl(clean(url[1])) : '';
    return { name: name ? clean(name[1]) : '', url: /github\.com/i.test(rawUrl) ? rawUrl : DEFAULT_AUTHOR_URL };
  } catch { return null; }
}

function parsePackagePrompts(file) {
  try {
    const raw = read(file).replace(/\r\n/g, '\n');
    const m = raw.match(/^---\n([\s\S]*?)\n---/);
    if (!m) return [];
    const lines = m[1].split('\n');
    const out = [];
    let mode = null;
    let cur = null;
    const flush = () => {
      if (!cur) return;
      const text = cur.text || '';
      if (text.trim()) out.push({ label: cur.label || '提示词', text: text.trim() });
      cur = null;
    };
    for (const line of lines) {
      if (/^agents:\s*$/.test(line)) { flush(); mode = 'agent'; continue; }
      if (/^playbooks:\s*$/.test(line)) { flush(); mode = 'playbook'; continue; }
      if (/^[A-Za-z_][\w-]*:/.test(line)) { flush(); mode = null; continue; }
      if (!mode) continue;
      if (/^\s*-\s+key:/.test(line)) { flush(); cur = { label: '', text: '' }; }
      if (!cur) continue;
      const name = line.match(/^\s*name:\s*(.+)$/);
      const title = line.match(/^\s*title:\s*(.+)$/);
      const desc = line.match(/^\s*description:\s*(.+)$/);
      const summary = line.match(/^\s*summary:\s*(.+)$/);
      const instr = line.match(/^\s*instructions:\s*(.+)$/);
      if (name) cur.label = clean(name[1]) + (title ? ' · ' + clean(title[1]) : '');
      else if (title) cur.label = (cur.label ? cur.label + ' · ' : '') + clean(title[1]);
      if (instr) cur.text = clean(instr[1]);
      else if (desc) cur.text = clean(desc[1]);
      else if (summary && !cur.text) cur.text = clean(summary[1]);
    }
    flush();
    return out;
  } catch { return []; }
}

// 产物里的 published 必须是确定值：文件 mtime 会随 clone/checkout/搬迁变化，跑一次脏一次。
// 有 git 时取该文件最后一次提交的日期（只要内容不变，日期就不变）；无 git 的构建机退回 mtime。
const mtime = (p) => {
  try {
    const rel = path.relative(repo, p).split(path.sep).join("/");
    const out = execFileSync("git", ["log", "-1", "--format=%cs", "--", rel], { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    if (out) return out;
  } catch { /* 无 git 或不在仓库里 */ }
  try { return fs.statSync(p).mtime.toISOString().slice(0, 10); } catch { return new Date().toISOString().slice(0, 10); }
};
const readJson = (p) => JSON.parse(read(p));
const writeJson = (name, value) => {
  fs.writeFileSync(path.join(out, name), JSON.stringify(value, null, 2) + "\n", "utf8");
  console.log(name, Array.isArray(value) ? value.length : Object.keys(value).length);
};

// Published shelves come from the curated JSON files discussed at the bottom of this script.

// ---- apps (China catalog) ----------------------------------------------
// apps-cn.ts 正在收进 server/market/（task-5），老新位置都可能存在，候选顺序由 server-paths.mjs 兜住。
const appsTsPath = serverFile(repo, ["market", "apps-cn.ts"], ["apps-cn.ts"]);
const appsTs = read(appsTsPath);
const apps = [];
const appRe = /\{\s*slug:\s*"([^"]+)",\s*label:\s*"([^"]+)",\s*blurb:\s*"([^"]*)",[\s\S]*?categories:\s*\[([^\]]*)\]/g;
for (const m of appsTs.matchAll(appRe)) {
  const [, slug, label, blurb, cats] = m;
  apps.push({
    id: slug,
    kind: "app",
    title: label,
    summary: blurb,
    description: blurb,
    category: "应用",
    icon: assetIcon(slug),
    published: mtime(appsTsPath),
    tags: cats.split(",").map((s) => s.trim().replace(/"/g, "")).filter(Boolean),
    regions: ["cn"],
    author: normAuthor(APP_AUTHORS[slug] || { name: "" }),
    source: { type: "local", url: (APP_AUTHORS[slug] || {}).url || "", license: "Proprietary" },
    extra: { auth: "oauth", status: "即将开放" },
  });
}

// ---- teams --------------------------------------------------------------
const catalog = readJson(path.join(workspace, "mengbot-teams", "catalog.json"));
const TEAMS_FILES = "https://market.mengbot.com.cn/files/packages/";
const hasZh = (id) => fs.existsSync(path.join(workspace, "mengbot-teams", "packages", "zh", id + ".md"));
const packageUrl = (id) => TEAMS_FILES + (hasZh(id) ? "zh/" : "") + id + ".md";
const teams = catalog.teams.map((t) => {
  const pkg = path.join(workspace, "mengbot-teams", "packages", t.slug + ".md");
  const author = normAuthor(packageAuthor(pkg) || {});
  return {
    id: t.slug,
    kind: "team",
    title: t.name,
    summary: t.summary,
    description: t.outcome || t.summary,
    category: t.category || "团队",
    published: mtime(pkg),
    tags: t.skills.map((s) => path.basename(path.dirname(s))),
    regions: ["cn", "global"],
    author,
    source: { type: "local", url: author.url || "", license: "MIT" },
    prompts: parsePackagePrompts(pkg),
    extra: {
      members: t.members,
      skills: t.skills.length,
      requires: t.requires?.apps || [],
      installUrl: packageUrl(t.slug),
    },
  };
});

// ---- mcp (ModelScope public seed) --------------------------------------
const seedPath = path.join(workspace, "tmp", "mcp-scrape", "seed-modelscope-top20.json");
let mcp = [];
if (fs.existsSync(seedPath)) {
  const seed = readJson(seedPath);
  mcp = seed.items.map((s) => ({
    id: s.id,
    kind: "mcp",
    title: s.name,
    summary: (s.description || "").slice(0, 240),
    description: s.description || "",
    category: (s.categories && s.categories[0]) || "MCP",
    published: mtime(seedPath),
    tags: s.categories || [],
    regions: ["cn", "global"],
    author: normAuthor({ name: (s.publisher || "").split("/")[0], url: "https://modelscope.cn/mcp/servers/" + s.id }),
    source: { type: "modelscope", url: "https://modelscope.cn/mcp/servers/" + s.id, license: "See source" },
    icon: mcpIcon(s.id),
    extra: { views: s.views, publisher: s.publisher, nameEn: s.name_en },
  }));
}

const IM_RE = /(企业微信|企微|飞书|钉钉|qq|telegram|slack|discord|whatsapp|微信公众号|微信客服|微信|聊天|消息|群|客服)/i;
const BOT_RE = /(机器人|\bbot\b|webhook|自动回复)/i;
for (const x of apps) {
  const text = [x.title, x.summary, (x.tags || []).join(" ")].join(" ");
  const cats = new Set([x.category].filter(Boolean));
  if (IM_RE.test(text)) cats.add("社交聊天");
  if (BOT_RE.test(text)) cats.add("机器人");
  x.categories = [...cats];
}
for (const x of mcp) {
  const text = [x.title, x.summary, (x.tags || []).join(" ")].join(" ");
  const cats = new Set([x.category].filter(Boolean));
  if (IM_RE.test(text)) cats.add("社交聊天");
  if (BOT_RE.test(text)) cats.add("机器人");
  x.categories = [...cats];
}

const tencentPath = path.join(out, "mcp-tencent.json");
if (fs.existsSync(tencentPath)) {
  const extra = JSON.parse(read(tencentPath));
  const seen = new Set(mcp.map((x) => x.id));
  for (const x of extra) if (!seen.has(x.id)) mcp.push(x);
}
for (const x of mcp) {
  const text = [x.title, x.summary, (x.tags || []).join(" ")].join(" ");
  const cats = new Set([x.category].filter(Boolean));
  if (IM_RE.test(text)) cats.add("社交聊天");
  if (BOT_RE.test(text)) cats.add("机器人");
  x.categories = [...cats];
}

const curated = (name) => {
  const p = path.join(out, name);
  return fs.existsSync(p) ? JSON.parse(read(p)) : [];
};
const curatedSkills = curated("curated-skills.json");
const curatedWorkflows = curated("curated-workflows.json");
const curatedStaff = curated("curated-staff.json");

fs.mkdirSync(out, { recursive: true });
writeJson("skills.json", curatedSkills);
writeJson("apps.json", apps);
// Teams come straight from the mengbot-teams catalog: the storefront must list
// exactly what the desktop client's team library can load. The curated file is
// a published snapshot for build hosts that do not have the teams repo, so it
// is regenerated here from the same source instead of drifting on its own.
writeJson("teams.json", teams);
writeJson("curated-teams.json", teams);
// Workflow templates are a separate shelf: multi-role jobs imported from Agency Orchestrator, not the team library.
writeJson("workflows.json", curatedWorkflows);
writeJson("staff.json", curatedStaff);
writeJson("mcp.json", mcp);
writeJson("market.json", {
  // 不写 generatedAt：零消费者，但每次构建都变，会让 market.json 每次都脏（同 www 的 plans.json）。
  counts: { skills: curatedSkills.length, apps: apps.length, teams: teams.length, workflows: curatedWorkflows.length, staff: curatedStaff.length, mcp: mcp.length },
  items: [...curatedSkills, ...apps, ...mcp, ...teams, ...curatedWorkflows, ...curatedStaff],
});
console.log("done");