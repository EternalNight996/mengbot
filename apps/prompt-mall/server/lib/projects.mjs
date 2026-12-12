// lib/projects.mjs —— 作品业务：校验、落盘、查询、审核、统计
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { HttpError } from './http.mjs';
import { newId } from './db.mjs';

export const MAX_ENTRY_BYTES = 3 * 1024 * 1024;
export const MAX_COVER_BYTES = 1.5 * 1024 * 1024;

export const COVER_TYPES = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

export const LIMITS = {
  title: 60,
  tagline: 120,
  taglineEn: 120,
  prompt: 20000,
  promptZh: 20000,
  type: 24,
  tag: 24,
  tags: 12,
  metricKey: 24,
  metricValue: 40,
  metrics: 8,
  authorName: 24,
  sourceLabel: 40,
  sourceHref: 500,
  modelName: 40,
  modelVendor: 24,
  modelShort: 16,
  accent: 9,
};

export const STATUSES = ['pending', 'published', 'rejected', 'offline'];

// 公开列表分页：不带 limit/offset 时仍返回全部（老前端 /api/projects 的既有行为），
// 一旦带了检索或分页参数，就按 20 条一页收敛。
export const DEFAULT_PAGE_LIMIT = 20;
export const MAX_PAGE_LIMIT = 50;

// 管理端分页：状态页默认 20 条，最多 100 条（与应用商城管理台一致）
export const DEFAULT_ADMIN_PAGE_SIZE = 20;
export const MAX_ADMIN_PAGE_SIZE = 100;

export const EVENT_TYPES = {
  pending: 'project.pending',
  published: 'project.published',
  rejected: 'project.rejected',
  offline: 'project.offline',
  featured: 'project.featured',
  version: 'project.version',
  updated: 'project.updated',
};

const ACCENT_RE = /^#[0-9a-fA-F]{3,8}$/;
const HREF_RE = /^(https?:\/\/|\/)[^\s]*$/;

function text(value, field, options) {
  const opts = options || {};
  if (value === undefined || value === null || value === '') {
    if (opts.required) throw new HttpError(400, 'missing_field', '缺少必填字段：' + field);
    return opts.fallback === undefined ? '' : opts.fallback;
  }
  if (typeof value !== 'string') throw new HttpError(400, 'invalid_field', '字段 ' + field + ' 必须是字符串');
  const trimmed = value.trim();
  if (!trimmed) {
    if (opts.required) throw new HttpError(400, 'missing_field', '缺少必填字段：' + field);
    return opts.fallback === undefined ? '' : opts.fallback;
  }
  const max = opts.max || 200;
  if (Array.from(trimmed).length > max) {
    throw new HttpError(400, 'field_too_long', '字段 ' + field + ' 超过长度上限（最多 ' + max + ' 个字符）');
  }
  return trimmed;
}

function optionalText(value, field, max) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new HttpError(400, 'invalid_field', '字段 ' + field + ' 必须是字符串');
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (Array.from(trimmed).length > max) {
    throw new HttpError(400, 'field_too_long', '字段 ' + field + ' 超过长度上限（最多 ' + max + ' 个字符）');
  }
  return trimmed;
}

function decodeBase64(value, field, maxBytes, label) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new HttpError(400, 'missing_field', '缺少必填字段：' + field);
  }
  const cleaned = value.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/=_-]+$/.test(cleaned)) {
    throw new HttpError(400, 'invalid_base64', '字段 ' + field + ' 不是合法的 base64 数据');
  }
  const buf = Buffer.from(cleaned, 'base64');
  if (buf.length === 0) {
    throw new HttpError(400, 'invalid_base64', '字段 ' + field + ' 解码后为空');
  }
  if (buf.length > maxBytes) {
    throw new HttpError(413, 'file_too_large', label + '体积超过上限（最大 ' + Math.round(maxBytes / 1024 / 1024 * 10) / 10 + ' MB）');
  }
  return buf;
}

function parseCover(dataUrl, maxBytes) {
  if (dataUrl === undefined || dataUrl === null || dataUrl === '') return null;
  if (typeof dataUrl !== 'string') throw new HttpError(400, 'invalid_cover', '封面必须是 data URL 字符串');
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl.trim());
  if (!match) {
    throw new HttpError(400, 'invalid_cover', '封面仅支持 image/png、image/jpeg、image/webp 的 base64 data URL');
  }
  const mime = match[1];
  const buf = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (buf.length === 0) throw new HttpError(400, 'invalid_cover', '封面数据解码后为空');
  if (buf.length > maxBytes) {
    throw new HttpError(413, 'cover_too_large', '封面体积超过上限（最大 ' + Math.round(maxBytes / 1024 / 1024 * 100) / 100 + ' MB）');
  }
  return { mime: mime, ext: COVER_TYPES[mime], buffer: buf };
}

function normalizeTags(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new HttpError(400, 'invalid_tags', 'tags 必须是字符串数组');
  if (value.length > LIMITS.tags) {
    throw new HttpError(400, 'invalid_tags', '标签最多 ' + LIMITS.tags + ' 个');
  }
  const out = [];
  for (const raw of value) {
    if (typeof raw !== 'string') throw new HttpError(400, 'invalid_tags', 'tags 必须是字符串数组');
    const tag = raw.trim();
    if (!tag) continue;
    if (Array.from(tag).length > LIMITS.tag) {
      throw new HttpError(400, 'invalid_tags', '单个标签最多 ' + LIMITS.tag + ' 个字符');
    }
    if (out.indexOf(tag) < 0) out.push(tag);
  }
  return out;
}

function normalizeMetrics(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new HttpError(400, 'invalid_metrics', 'metrics 必须是 {k,v} 数组');
  if (value.length > LIMITS.metrics) {
    throw new HttpError(400, 'invalid_metrics', 'metrics 最多 ' + LIMITS.metrics + ' 项');
  }
  const out = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') throw new HttpError(400, 'invalid_metrics', 'metrics 每项必须是 {k,v} 对象');
    const k = text(raw.k, 'metrics.k', { required: true, max: LIMITS.metricKey });
    const v = text(raw.v, 'metrics.v', { required: true, max: LIMITS.metricValue });
    out.push({ k: k, v: v });
  }
  return out;
}

function normalizeModel(value) {
  if (!value || typeof value !== 'object') {
    throw new HttpError(400, 'invalid_model', '缺少模型信息 model{name,vendor,short}');
  }
  return {
    name: text(value.name, 'model.name', { required: true, max: LIMITS.modelName }),
    vendor: optionalText(value.vendor, 'model.vendor', LIMITS.modelVendor),
    short: optionalText(value.short, 'model.short', LIMITS.modelShort),
  };
}

function normalizeSource(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'object') throw new HttpError(400, 'invalid_source', 'source 必须是 {label,href} 对象或空');
  const label = optionalText(value.label, 'source.label', LIMITS.sourceLabel);
  const href = optionalText(value.href, 'source.href', LIMITS.sourceHref);
  if (!label && !href) return null;
  if (!href) throw new HttpError(400, 'invalid_source', 'source.href 不能为空');
  if (!HREF_RE.test(href)) throw new HttpError(400, 'invalid_source', 'source.href 只允许 http(s) 链接或站内路径');
  return { label: label || '来源', href: href };
}

function normalizeAccent(value) {
  const accent = optionalText(value, 'accent', LIMITS.accent);
  if (!accent) return '#6ee7ff';
  if (!ACCENT_RE.test(accent)) throw new HttpError(400, 'invalid_accent', 'accent 必须是合法的十六进制颜色，如 #6ee7ff');
  return accent;
}

// 投稿字段校验：base 为空时全部必填（新投稿），base 有值时缺失字段沿用旧值（重新投稿）。
// 两个入口共用一套规则，避免“重投”和“新投”各写一遍校验。
function buildPayload(body, base) {
  const has = function (key) { return Object.prototype.hasOwnProperty.call(body, key) && body[key] !== undefined; };
  const pick = function (key, validate, fromBase) {
    if (has(key)) return validate(body[key]);
    if (base) return fromBase ? fromBase(base) : base[key];
    return validate(undefined);
  };
  return {
    title: pick('title', function (v) { return text(v, 'title', { required: true, max: LIMITS.title }); }),
    tagline: pick('tagline', function (v) { return text(v, 'tagline', { required: true, max: LIMITS.tagline }); }),
    taglineEn: pick('taglineEn', function (v) { return optionalText(v, 'taglineEn', LIMITS.taglineEn); }),
    type: pick('type', function (v) { return text(v, 'type', { required: true, max: LIMITS.type }); }),
    tags: pick('tags', normalizeTags),
    accent: pick('accent', normalizeAccent),
    model: pick('model', normalizeModel),
    source: pick('source', normalizeSource, function (x) { return x.source || null; }),
    prompt: pick('prompt', function (v) { return text(v, 'prompt', { required: true, max: LIMITS.prompt }); }),
    promptZh: pick('promptZh', function (v) { return optionalText(v, 'promptZh', LIMITS.promptZh); }),
    metrics: pick('metrics', normalizeMetrics),
  };
}

function decodeEntry(body, entryMax) {
  const entryBuffer = decodeBase64(body.entryHtml, 'entryHtml', entryMax, '作品入口 HTML');
  const entryText = entryBuffer.toString('utf8');
  if (entryText.indexOf('<') < 0) {
    throw new HttpError(400, 'invalid_entry', 'entryHtml 解码后不是 HTML 内容');
  }
  return entryBuffer;
}

// 创建投稿：校验 -> 写文件 -> 落库记录（返回 project，status=pending）
export async function createProject(options) {
  const store = options.store;
  const user = options.user;
  const body = options.body || {};
  const entryMax = options.entryMaxBytes || MAX_ENTRY_BYTES;
  const coverMax = options.coverMaxBytes || MAX_COVER_BYTES;

  const payload = buildPayload(body, null);
  const authorName = optionalText(body.authorName, 'authorName', LIMITS.authorName) || user.username;

  const entryBuffer = decodeEntry(body, entryMax);
  const cover = parseCover(body.coverDataUrl, coverMax);

  const id = newId('p');
  const dir = join(store.uploadsDir, id);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'index.html'), entryBuffer);
  let coverPath = '';
  if (cover) {
    const fileName = 'cover.' + cover.ext;
    await writeFile(join(dir, fileName), cover.buffer);
    coverPath = '/uploads/' + id + '/' + fileName;
  }

  const now = new Date().toISOString();
  const project = {
    id: id,
    title: payload.title,
    tagline: payload.tagline,
    taglineEn: payload.taglineEn,
    type: payload.type,
    tags: payload.tags,
    accent: payload.accent,
    model: payload.model,
    source: payload.source,
    author: { id: user.id, name: authorName },
    cover: coverPath,
    demo: '/uploads/' + id + '/index.html',
    prompt: payload.prompt,
    promptZh: payload.promptZh,
    metrics: payload.metrics,
    status: 'pending',
    note: '',
    reviewNote: '',
    createdAt: now,
    updatedAt: now,
    files: {
      entry: 'data/uploads/' + id + '/index.html',
      dir: 'data/uploads/' + id + '/',
    },
    ownerId: user.id,
  };
  store.data.projects.push(project);
  await store.save();
  return project;
}

/**
 * 重新投稿：作者对被驳回 / 已下架的作品改完再交一次，状态回到 pending 重新排队。
 * 没带的字段沿用原值；不带文件就沿用已上传的文件，带文件则覆盖（同一 uploads 目录）。
 */
export async function resubmitProject(options) {
  const store = options.store;
  const project = options.project;
  const user = options.user;
  const body = options.body || {};
  const entryMax = options.entryMaxBytes || MAX_ENTRY_BYTES;
  const coverMax = options.coverMaxBytes || MAX_COVER_BYTES;

  if (project.status !== 'rejected' && project.status !== 'offline') {
    throw new HttpError(409, 'invalid_state', '只有被驳回或已下架的作品可以重新投稿（当前状态：' + project.status + '）');
  }

  const payload = buildPayload(body, project);
  const authorName = optionalText(body.authorName, 'authorName', LIMITS.authorName) || (project.author && project.author.name) || user.username;
  const dir = join(store.uploadsDir, project.id);

  if (body.entryHtml !== undefined && body.entryHtml !== null && body.entryHtml !== '') {
    const entryBuffer = decodeEntry(body, entryMax);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'index.html'), entryBuffer);
  }
  const cover = parseCover(body.coverDataUrl, coverMax);
  if (cover) {
    await mkdir(dir, { recursive: true });
    const fileName = 'cover.' + cover.ext;
    await writeFile(join(dir, fileName), cover.buffer);
    project.cover = '/uploads/' + project.id + '/' + fileName;
  }

  const now = new Date().toISOString();
  project.title = payload.title;
  project.tagline = payload.tagline;
  project.taglineEn = payload.taglineEn;
  project.type = payload.type;
  project.tags = payload.tags;
  project.accent = payload.accent;
  project.model = payload.model;
  project.source = payload.source;
  project.prompt = payload.prompt;
  project.promptZh = payload.promptZh;
  project.metrics = payload.metrics;
  project.author = { id: project.author && project.author.id ? project.author.id : user.id, name: authorName };
  project.status = 'pending';
  project.note = '';
  project.reviewNote = '';
  project.submittedAt = now;
  project.updatedAt = now;
  await store.save();
  return project;
}

// 对外展示的对象（去掉密码、内部字段），reviewNote 与 note 同步
export function projectView(project) {
  if (!project) return null;
  return {
    id: project.id,
    title: project.title,
    tagline: project.tagline,
    taglineEn: project.taglineEn || '',
    type: project.type,
    tags: Array.isArray(project.tags) ? project.tags.slice() : [],
    accent: project.accent || '#6ee7ff',
    model: {
      name: project.model && project.model.name ? project.model.name : '',
      vendor: project.model && project.model.vendor ? project.model.vendor : '',
      short: project.model && project.model.short ? project.model.short : '',
    },
    source: project.source || null,
    author: {
      id: project.author && project.author.id ? project.author.id : '',
      name: project.author && project.author.name ? project.author.name : '',
    },
    cover: project.cover || '',
    demo: project.demo || '',
    // demoUrl / promptEn 是 demo / prompt 的稳定别名：商城前台仍读 demo，外部检索（MengBot 的 mall_search）读这两个名字，
    // 缺失时给空串而不是省略字段，调用方不必判 undefined。
    demoUrl: project.demo || '',
    prompt: project.prompt || '',
    promptEn: project.prompt || '',
    promptZh: project.promptZh || '',
    metrics: Array.isArray(project.metrics) ? project.metrics.map(function (m) { return { k: m.k, v: m.v }; }) : [],
    status: project.status,
    // 推荐位 / 版本号与应用商城（market）同名同义：管理台两个面板的字段不再各叫一套。
    featured: project.featured === true,
    version: project.version || '',
    note: project.note || '',
    reviewNote: project.note ? project.note : null,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    files: {
      entry: project.files && project.files.entry ? project.files.entry : '',
      dir: project.files && project.files.dir ? project.files.dir : '',
    },
  };
}

export function findProject(store, id) {
  for (const project of store.data.projects) {
    if (project.id === id) return project;
  }
  return null;
}

function haystack(project) {
  const parts = [
    // 管理台搜索框写着「标题 / ID / 作者 / 标签」，ID 要真的能搜到，否则等于骗运营
    project.id,
    project.title,
    project.tagline,
    project.taglineEn,
    project.type,
    project.prompt,
    project.promptZh,
    project.author && project.author.name,
    project.model && project.model.name,
    project.model && project.model.vendor,
    project.model && project.model.short,
    Array.isArray(project.tags) ? project.tags.join(' ') : '',
  ];
  return parts.filter(Boolean).join(' ').toLowerCase();
}

function queryText(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function queryRaw(value) {
  if (value === undefined || value === null) return '';
  return String(value).trim();
}

// limit / offset 越界一律收敛，不报错：脚本和机器人都可能传 0、负数或垃圾值。
function pageLimit(raw) {
  const asked = queryRaw(raw);
  if (!asked) return DEFAULT_PAGE_LIMIT;
  const value = Number(asked);
  if (!Number.isFinite(value)) return DEFAULT_PAGE_LIMIT;
  return Math.min(MAX_PAGE_LIMIT, Math.max(1, Math.trunc(value)));
}

function pageOffset(raw) {
  const asked = queryRaw(raw);
  if (!asked) return 0;
  const value = Number(asked);
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.trunc(value));
}

function tagOf(project, tag) {
  if (!Array.isArray(project.tags)) return false;
  for (const raw of project.tags) {
    if (typeof raw === 'string' && raw.trim().toLowerCase() === tag) return true;
  }
  return false;
}

// 公开列表的过滤 + 排序（不含分页）：仅 published，新的在前。
function publicMatches(store, query) {
  const q = queryText(query.q);
  const model = queryText(query.model);
  const type = queryText(query.type);
  const author = queryText(query.author);
  const tag = queryText(query.tag);

  const items = store.data.projects.filter(function (project) {
    if (project.status !== 'published') return false;
    if (type && String(project.type || '').toLowerCase() !== type) return false;
    if (tag && !tagOf(project, tag)) return false;
    if (author) {
      const id = String(project.author && project.author.id || '').toLowerCase();
      const name = String(project.author && project.author.name || '').toLowerCase();
      if (id !== author && name !== author) return false;
    }
    if (model) {
      const names = [
        project.model && project.model.name,
        project.model && project.model.vendor,
        project.model && project.model.short,
      ].filter(Boolean).map(function (s) { return String(s).toLowerCase(); });
      let hit = false;
      for (const candidate of names) {
        if (candidate === model || candidate.indexOf(model) >= 0 || model.indexOf(candidate) >= 0) { hit = true; break; }
      }
      if (!hit) return false;
    }
    if (q && haystack(project).indexOf(q) < 0) return false;
    return true;
  });

  items.sort(function (a, b) {
    return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
  });
  return items;
}

const PAGED_KEYS = ['q', 'tag', 'model', 'type', 'author', 'limit', 'offset'];

// 检索：返回 { items, total }。total 是过滤后的总数（分页前），方便调用方翻页。
// 一个检索参数都不带时不做分页，保持 /api/projects 的旧行为（全部、同序）。
export function searchPublicProjects(store, query) {
  const options = query || {};
  const items = publicMatches(store, options);
  const asked = PAGED_KEYS.some(function (key) { return queryRaw(options[key]) !== ''; });
  if (!asked) return { items: items.map(projectView), total: items.length };
  const offset = pageOffset(options.offset);
  const limit = pageLimit(options.limit);
  return { items: items.slice(offset, offset + limit).map(projectView), total: items.length };
}

// 公开列表：仅 published（保留旧签名：只要数组）
export function listPublic(store, query) {
  return searchPublicProjects(store, query).items;
}

export function listByAuthor(store, userId) {
  const items = store.data.projects.filter(function (project) {
    return project.ownerId === userId || (project.author && project.author.id === userId);
  });
  items.sort(function (a, b) {
    return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
  });
  return items.map(projectView);
}

export function listAdmin(store, status) {
  const filter = status && status !== 'all' ? status : '';
  const items = store.data.projects.filter(function (project) {
    if (!filter) return true;
    return project.status === filter;
  });
  items.sort(function (a, b) {
    return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
  });
  return items.map(projectView);
}

// 管理端列表：状态 + 关键词 + 标签 + 模型 + 分页。排序与公开列表一致（新的在前），
// 待审核视图再按创建时间升序（先来的先审），避免审核队列出现“越等越后面”。
const ADMIN_SORT_KEYS = ['createdAt', 'updatedAt'];

export function searchAdminProjects(store, query) {
  const options = query || {};
  const status = queryRaw(options.status);
  const filter = status && status !== 'all' ? status : '';
  const q = queryText(options.q);
  const tag = queryText(options.tag);
  const model = queryText(options.model);
  const sortKey = ADMIN_SORT_KEYS.indexOf(queryRaw(options.sort)) >= 0 ? queryRaw(options.sort) : 'createdAt';
  const ascending = queryRaw(options.order) === 'asc' || (!queryRaw(options.order) && filter === 'pending');

  const items = store.data.projects.filter(function (project) {
    if (filter && project.status !== filter) return false;
    if (tag && !tagOf(project, tag)) return false;
    if (model) {
      const names = [
        project.model && project.model.name,
        project.model && project.model.vendor,
        project.model && project.model.short,
      ].filter(Boolean).map(function (s) { return String(s).toLowerCase(); });
      if (!names.some(function (name) { return name === model || name.indexOf(model) >= 0; })) return false;
    }
    if (q && haystack(project).indexOf(q) < 0) return false;
    return true;
  });

  items.sort(function (a, b) {
    const left = String(a[sortKey] || '');
    const right = String(b[sortKey] || '');
    if (left === right) return 0;
    if (ascending) return left < right ? -1 : 1;
    return left < right ? 1 : -1;
  });

  const total = items.length;
  const pageSize = Math.min(MAX_ADMIN_PAGE_SIZE, Math.max(1, Math.trunc(Number(options.pageSize) || DEFAULT_ADMIN_PAGE_SIZE)));
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(pages, Math.max(1, Math.trunc(Number(options.page) || 1)));
  const offset = (page - 1) * pageSize;
  return {
    items: items.slice(offset, offset + pageSize).map(projectView),
    total: total,
    page: page,
    pageSize: pageSize,
    pages: pages,
  };
}

export function queue(store) {
  const items = store.data.projects.filter(function (project) {
    return project.status === 'pending';
  });
  items.sort(function (a, b) {
    return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0;
  });
  return items.map(projectView);
}

function localDateKey(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = function (n) { return n < 10 ? '0' + n : String(n); };
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

export function statsOf(store) {
  const counts = { pending: 0, published: 0, offline: 0, rejected: 0, featured: 0, users: store.data.users.length, today: 0 };
  const todayKey = localDateKey(new Date().toISOString());
  for (const project of store.data.projects) {
    if (counts[project.status] === undefined) counts.pending += 1;
    else counts[project.status] += 1;
    if (project.featured === true) counts.featured += 1;
    if (localDateKey(project.createdAt) === todayKey) counts.today += 1;
  }
  return counts;
}

// 审核：approve -> published，reject -> rejected
export function reviewProject(store, project, decision, note, actor) {
  if (decision !== 'approve' && decision !== 'reject') {
    throw new HttpError(400, 'invalid_decision', 'decision 只能取 approve 或 reject');
  }
  if (project.status === 'offline') {
    throw new HttpError(409, 'invalid_state', '该作品已下架，无法审核');
  }
  const text0 = typeof note === 'string' ? note.trim() : '';
  if (Array.from(text0).length > 500) {
    throw new HttpError(400, 'note_too_long', '审核备注最多 500 个字符');
  }
  const now = new Date().toISOString();
  if (decision === 'approve') {
    project.status = 'published';
    project.note = '';
  } else {
    project.status = 'rejected';
    project.note = text0 || '未通过审核';
  }
  project.reviewNote = project.note;
  project.updatedAt = now;
  project.reviewedBy = actor ? actor.id : '';
  project.reviewedAt = now;
  return { project: project, eventType: decision === 'approve' ? EVENT_TYPES.published : EVENT_TYPES.rejected };
}

/** 版本号：允许 semver 或简短标识（v 前缀去掉），最多 24 字符。 */
export function setVersion(project, value) {
  const raw = String(value == null ? '' : value).trim().replace(/^v/i, '');
  if (raw.length > 24) throw new HttpError(400, 'invalid_version', '版本号最多 24 个字符');
  if (raw && !/^[0-9A-Za-z][0-9A-Za-z.+_-]*$/.test(raw)) {
    throw new HttpError(400, 'invalid_version', '版本号只能包含字母、数字、点、加号、下划线与短横线');
  }
  project.version = raw;
  project.updatedAt = new Date().toISOString();
  return { project: project, eventType: EVENT_TYPES.version };
}

/** 推荐位：与应用商城同名同义，前台把 featured 的作品排在最前。 */
export function setFeatured(project, value) {
  project.featured = value === true;
  project.updatedAt = new Date().toISOString();
  return { project: project, eventType: EVENT_TYPES.featured };
}

// 上架 / 下架
export function setStatus(store, project, status) {
  if (status !== 'published' && status !== 'offline') {
    throw new HttpError(400, 'invalid_status', 'status 只能取 published 或 offline');
  }
  const now = new Date().toISOString();
  project.status = status;
  project.updatedAt = now;
  if (status === 'offline') project.note = project.note || '';
  return { project: project, eventType: status === 'published' ? EVENT_TYPES.published : EVENT_TYPES.offline };
}
