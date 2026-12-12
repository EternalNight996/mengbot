// Convert Agency Orchestrator (Apache-2.0) workflows + Chinese role library into curated data.
// Requires: npm i agency-orchestrator agency-agents-zh yaml (installed under AO_PKG's parent).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { serverFile } from './server-paths.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(here, '..', 'data');
const AO = process.env.AO_PKG || 'F:/MyApp/eternal/mengbot/tmp/ao';
const yaml = createRequire(path.join(AO, 'package.json'))('yaml');

const WF_ROOT = path.join(AO, 'pkg', 'package', 'workflows');
const ZH_ROOT = path.join(AO, 'zh', 'package');

const WORKFLOW_URL = 'https://github.com/jnMetaCode/agency-orchestrator/blob/main/workflows/';
const ROLE_URL = 'https://github.com/jnMetaCode/agency-agents-zh/blob/main/';
const AUTHOR_ROLE = { name: 'Michael Sitarzewski / jnMetaCode', url: 'https://github.com/jnMetaCode/agency-agents-zh' };
const AUTHOR_WF = { name: 'jnMetaCode', url: 'https://github.com/jnMetaCode/agency-orchestrator' };

const EMOJI_RULES = [
  [/论文|学术|研究/, '🎓'],
  [/文章|写作|文案|博客|小说|故事/, '✍️'],
  [/Codex|编程|代码|开发|工程|架构/, '💻'],
  [/数据|仪表盘|指标|分析/, '📊'],
  [/产品|SaaS|发布|创业|一人公司/, '🚀'],
  [/营销|增长|投放|广告/, '📣'],
  [/设计|UI|视觉/, '🎨'],
  [/法务|合同|法律/, '⚖️'],
  [/招聘|人力|面试|简历/, '👥'],
  [/财务|对账|投资|投研/, '💰'],
  [/会议|纪要|OKR|复盘/, '📝'],
  [/视频|抖音|短片|分镜/, '🎬'],
  [/客服|支持|工单/, '🎧'],
  [/安全|合规|风控/, '🛡️'],
];
const teamEmoji = (doc, steps) => {
  const stepEmoji = (steps.find((s) => s.emoji) || {}).emoji;
  if (stepEmoji) return stepEmoji;
  const text = [doc.name, doc.category, doc.description].filter(Boolean).join(' ');
  for (const [re, emoji] of EMOJI_RULES) if (re.test(text)) return emoji;
  return '👥';
};

// Studio's own expert list (emoji + brand color per role), from the web build.
function readStudioExperts() {
  const file = path.join(AO, 'pkg', 'package', 'website', 'dist', 'assets', 'experts-iTguZQoc.js');
  let js;
  try { js = fs.readFileSync(file, 'utf8'); } catch { return {}; }
  const key = 'JSON.parse(';
  const start = js.indexOf(key);
  if (start < 0) return {};
  const quote = js[start + key.length];
  let i = start + key.length + 1;
  let raw = '';
  while (i < js.length) {
    const ch = js[i];
    if (ch === '\\') { raw += ch + js[i + 1]; i += 2; continue; }
    if (ch === quote) break;
    raw += ch; i += 1;
  }
  const decode = (s) => s.replace(/\\(u[0-9a-fA-F]{4}|.)/g, (m, e) => {
    if (e[0] === 'u') return String.fromCharCode(parseInt(e.slice(1), 16));
    if (e === 'n') return '\n'; if (e === 't') return '\t'; if (e === 'r') return '\r';
    return e;
  });
  const list = JSON.parse(decode(raw));
  const byId = {};
  for (const x of list) byId[x.id] = x;
  return byId;
}
const EXPERT = readStudioExperts();

// Studio renders role avatars through DiceBear (avataaars). Download once, serve locally.
const AVATAR_DIR = path.resolve(here, '..', 'assets', 'avatars');
fs.mkdirSync(AVATAR_DIR, { recursive: true });
const avatarFor = async (seed, slug) => {
  const file = path.join(AVATAR_DIR, slug + '.svg');
  if (!fs.existsSync(file)) {
    const url = 'https://api.dicebear.com/9.x/avataaars/svg?seed=' + encodeURIComponent(seed) + '&radius=50&backgroundColor=transparent';
    try {
      const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' } });
      if (res.ok) fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    } catch {}
  }
  return fs.existsSync(file) ? '/assets/avatars/' + slug + '.svg' : null;
};

const CAT = {
  academic: '学术', company: '公司', design: '设计', engineering: '工程', finance: '财务',
  'game-development': '游戏', gis: '地理', hr: '人力', legal: '法务', marketing: '营销',
  'paid-media': '投放', product: '产品', 'project-management': '项目管理', sales: '销售',
  security: '安全', 'spatial-computing': '空间计算', specialized: '专业', strategy: '战略',
  'supply-chain': '供应链', support: '客服', testing: '测试',
};

function walk(root, out = []) {
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const p = path.join(root, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const teams = [];
let wfIndex = 0;
for (const file of walk(WF_ROOT).filter((f) => /\.ya?ml$/i.test(f) && !f.includes(path.sep + 'en' + path.sep))) {
  const raw = fs.readFileSync(file, 'utf8');
  let doc;
  try { doc = yaml.parse(raw); } catch { continue; }
  if (!doc || !doc.name) continue;
  wfIndex += 1;
  const rel = path.relative(WF_ROOT, file);
  const steps = Array.isArray(doc.steps) ? doc.steps : [];
  const roles = [...new Set(steps.map((s) => s.role).filter(Boolean))];
  teams.push({
    id: 'ao-wf-' + String(wfIndex).padStart(3, '0'),
    kind: 'team',
    title: String(doc.name),
    summary: String(doc.description || doc.category || ''),
    description: String(doc.description || ''),
    category: String(doc.category || '团队'),
    published: "2026-11-08",
    tags: [String(doc.category || '团队')],
    regions: ['cn', 'global'],
    author: AUTHOR_WF,
    source: { type: 'github', url: WORKFLOW_URL + rel.split(path.sep).join('/'), license: 'Apache-2.0' },
    prompts: steps.map((s) => ({
      label: s.name || (EXPERT[(s.role || '').split('/').pop()] || {}).name || s.role || '步骤',
      text: String(s.task || '').trim(),
    })).filter((p) => p.text),
    extra: (function () {
      const seen = new Set();
      const list = [];
      for (const step of steps) {
        const roleId = (step.role || '').split('/').pop();
        const key = roleId || step.name;
        if (!key || seen.has(key)) continue;
        seen.add(key);
        const expert = EXPERT[roleId] || {};
        list.push({ name: expert.name || step.name || roleId, emoji: expert.emoji || step.emoji || '👤', color: expert.color || '#6d4aff', roleId });
      }
      const firstRole = (steps.find(function (s) { return s.role; }) || {}).role || '';
      const expert = EXPERT[firstRole.split('/').pop()] || {};
      return { members: roles.length || steps.length, skills: 0, requires: [], emoji: teamEmoji(doc, steps) || expert.emoji, color: expert.color, membersList: list };
    })(),
  });
}

const staff = [];
for (const file of walk(ZH_ROOT).filter((f) => /\.md$/i.test(f))) {
  const rel = path.relative(ZH_ROOT, file);
  const base = path.basename(file);
  if (!rel.includes(path.sep) || /^(README|AGENT-LIST|LICENSE)/i.test(base)) continue;
  const raw = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const m = raw.match(/^---\n([\s\S]*?)\n---/);
  if (!m) continue;
  const fm = m[1];
  const get = (k) => {
    const line = fm.match(new RegExp('^' + k + ':\\s*(.+)$', 'm'));
    return line ? line[1].trim().replace(/^["']|["']$/g, '') : '';
  };
  const name = get('name');
  if (!name) continue;
  const desc = get('description') || get('vibe');
  const body = raw.slice(m[0].length).trim();
  const folder = rel.split(path.sep)[0];
  staff.push({
    id: 'ao-role-' + base.replace(/\.md$/i, ''),
    kind: 'staff',
    title: name,
    summary: desc.slice(0, 240),
    description: desc,
    published: "2026-11-08",
    tags: [CAT[folder] || '角色'],
    regions: ['cn', 'global'],
    author: AUTHOR_ROLE,
    source: { type: 'github', url: ROLE_URL + rel.split(path.sep).join('/'), license: 'MIT' },
    prompts: [{ label: '岗位提示词', text: body.slice(0, 6000) }],
    extra: { members: 1, skills: 0, requires: [], emoji: (EXPERT[base.replace(/\.md$/i, '')] || {}).emoji || get('emoji'), color: (EXPERT[base.replace(/\.md$/i, '')] || {}).color },
    category: (EXPERT[base.replace(/\.md$/i, '')] || {}).categoryName || CAT[folder] || '角色',
  });
}

// ---- generate installable packages (MengBot package format) ----
const PKG_DIR = path.resolve(here, '..', 'packages');
fs.mkdirSync(PKG_DIR, { recursive: true });
const colorName = (hex) => {
  if (!hex) return 'purple';
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return 'purple';
  const r = parseInt(m[1], 16), g = parseInt(m[2], 16), b = parseInt(m[3], 16);
  const hue = (() => {
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    if (!d) return 0;
    let h;
    if (max === r) h = ((g - b) / d) % 6; else if (max === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
    return (h * 60 + 360) % 360;
  })();
  if (hue < 15 || hue >= 345) return 'red';
  if (hue < 45) return 'orange';
  if (hue < 70) return 'yellow';
  if (hue < 160) return 'green';
  if (hue < 200) return 'cyan';
  if (hue < 260) return 'blue';
  if (hue < 320) return 'purple';
  return 'pink';
};
const slugify = (s) => String(s || 'agent').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'agent';

const appRoot = path.resolve(here, '../../..');
// bot-package.ts 正在收进 server/package/（task-5），老新位置都可能存在，候选顺序由 server-paths.mjs 兜住。
const { renderBotPackageMarkdown } = await import(pathToFileURL(serverFile(appRoot, ['package', 'bot-package.ts'], ['bot-package.ts'])).href);
const { PACKAGE_FORMAT, PACKAGE_V1_VERSION } = await import(pathToFileURL(path.join(appRoot, 'shared', 'package-format.ts')).href);
const writePkg = (id, obj) => {
  const document = { format: PACKAGE_FORMAT, version: PACKAGE_V1_VERSION, package: obj };
  const markdown = renderBotPackageMarkdown(document);
  fs.writeFileSync(path.join(PKG_DIR, id + '.md'), markdown, 'utf8');
};

const roleExpert = (role) => EXPERT[(role || '').split('/').pop()] || {};

for (const team of teams) {
  const agents = [];
  const playbooks = [];
  const seen = new Set();
  // membersList has the roles; prompts has one entry per step
  (team.extra.membersList || []).forEach((m, i) => {
    const key = slugify(m.roleId || m.name || 'agent' + i);
    if (seen.has(key)) return;
    seen.add(key);
    agents.push({
      key,
      name: m.name,
      title: m.name,
      description: (roleExpert(m.roleId).description || '').slice(0, 900) || ('负责 ' + m.name + ' 相关工作。'),
      appearance: { color: colorName(m.color), mascotExpression: 'curious' },
      playbooks: ['main'],
    });
  });
  if (!agents.length) continue;
  // one playbook per step prompt
  (team.prompts || []).forEach((p, i) => {
    playbooks.push({
      key: i === 0 ? 'main' : 'step-' + (i + 1),
      name: p.label,
      summary: p.label,
      triggers: [p.label],
      instructions: p.text,
    });
  });
  const pkg = {
    botmrr: 1,
    id: team.id,
    release: '1.0.0',
    name: team.title,
    tagline: (team.summary || team.title).slice(0, 120),
    summary: (team.description || team.summary || team.title).slice(0, 600),
    category: team.category,
    author: { name: team.author.name, url: team.author.url },
    license: 'Apache-2.0',
    tags: team.tags,
    outcomes: [team.summary || team.description || team.title],
    setupMinutes: 3,
    requirements: { apps: [], capabilities: ['agents'], platforms: ['any'] },
    agents,
    chiefOfStaff: agents[0].key,
    rooms: [{
      key: team.id + '-room',
      name: team.title,
      members: agents.map((a) => a.key),
      bulletin: team.description || team.summary,
      defaultResponder: { kind: 'agent', agent: agents[0].key },
    }],
    routines: [],
    playbooks,
  };
  writePkg(team.id, pkg);
  team.extra.installUrl = 'https://market.mengbot.com.cn/files/packages/zh/' + team.id + '.md';
}

for (const person of staff) {
  const agentKey = slugify(person.id.replace(/^ao-role-/, ''));
  const pkg = {
    botmrr: 1,
    id: person.id,
    release: '1.0.0',
    name: person.title,
    tagline: (person.summary || person.title).slice(0, 120),
    summary: (person.description || person.summary || person.title).slice(0, 600),
    category: person.category,
    author: { name: person.author.name, url: person.author.url },
    license: 'MIT',
    tags: person.tags,
    outcomes: [person.summary || person.title],
    setupMinutes: 2,
    requirements: { apps: [], capabilities: ['agents'], platforms: ['any'] },
    agents: [{
      key: agentKey,
      name: person.title,
      title: person.title,
      description: (person.description || person.summary || '').slice(0, 900),
      appearance: { color: colorName(person.extra.color), mascotExpression: 'curious' },
      playbooks: ['main'],
    }],
    chiefOfStaff: agentKey,
    playbooks: [{ key: 'main', name: '岗位提示词', summary: person.summary || person.title, triggers: [person.title], instructions: (person.prompts[0] || {}).text || person.summary }],
  };
  writePkg(person.id, pkg);
  person.extra.installUrl = 'https://market.mengbot.com.cn/files/packages/zh/' + person.id + '.md';
}

// assign avatars (parallel, 8 at a time; existing files are reused)
const concurrent = async (list, n, fn) => {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < list.length) { const item = list[i++]; await fn(item); }
  }));
};
// assign avatars
for (const team of teams) {
  await concurrent(team.extra.membersList, 6, async (m) => {
    if (!m.roleId) return;
    m.avatar = await avatarFor(m.roleId, m.roleId);
  });
  const withAvatar = team.extra.membersList.find((m) => m.avatar);
  team.extra.avatar = withAvatar ? withAvatar.avatar : null;
}
await concurrent(staff, 8, async (person) => {
  const roleId = person.id.replace(/^ao-role-/, '');
  person.extra.avatar = await avatarFor(roleId, roleId);
});

fs.writeFileSync(path.join(dataDir, 'curated-teams.json'), JSON.stringify(teams, null, 2) + '\n', 'utf8');
fs.writeFileSync(path.join(dataDir, 'curated-staff.json'), JSON.stringify(staff, null, 2) + '\n', 'utf8');
console.log('teams', teams.length, 'staff', staff.length);