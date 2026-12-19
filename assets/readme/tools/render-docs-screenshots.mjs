#!/usr/bin/env node
/**
 * MengBot Docs — illustrative product UI renderer.
 *
 * Renders seven ORIGINAL vector interface illustrations (not real recordings, no private data)
 * for docs/screenshots/{name}.png. The docs sync script copies them to apps/docs/public/screenshots.
 *
 * Run from repository root: node assets/readme/tools/render-docs-screenshots.mjs [name ...]
 * Uses the existing @resvg/resvg-js + sharp dependencies and Windows Microsoft YaHei / Segoe UI.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const OUT = path.join(ROOT, 'docs/screenshots');
const require = createRequire(import.meta.url);
const { Resvg } = require(path.join(ROOT, 'node_modules/@resvg/resvg-js/index.js'));
let sharp;
for (const candidate of [path.join(ROOT, 'node_modules/.pnpm/node_modules/sharp'), 'sharp']) {
  try { sharp = require(candidate); break; } catch (e) { /* next */ }
}
if (!sharp) throw new Error('sharp is required for PNG encoding.');

const W = 1600, H = 900;
const C = {
  bg: '#090614', ink: '#080611', side: '#0C091A', panel: '#110D22', panel2: '#15112A', raised: '#18142E',
  line: '#FFFFFF', white: '#FAF8FF', text: '#F4F1FB', soft: '#C8BFE0', muted: '#9389AE', faint: '#6F668A',
  violet: '#6C4CFF', lilac: '#B9A6FF', lav: '#A99BFF', mint: '#5EEAD4', amber: '#FFB86B', rose: '#FF9EC4', sky: '#8FD3FF'
};
const FONT = {
  zh: "'Microsoft YaHei', 'PingFang SC', 'Noto Sans CJK SC', 'Segoe UI', sans-serif",
  en: "'Segoe UI', 'Inter', 'Helvetica Neue', Arial, sans-serif",
  mono: "'Cascadia Mono', Consolas, 'SFMono-Regular', monospace"
};
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const f = (n) => Number.isInteger(n) ? String(n) : Number(n.toFixed(2)).toString();

function text(x, y, str, o = {}) {
  const { size = 18, fill = C.white, weight = 400, font = FONT.zh, anchor = 'start', ls = 0, opacity = 1 } = o;
  return '<text x="' + f(x) + '" y="' + f(y) + '" font-family="' + font + '" font-size="' + f(size) + '" font-weight="' + weight + '" fill="' + fill + '"' +
    (anchor !== 'start' ? ' text-anchor="' + anchor + '"' : '') + (ls !== 0 ? ' letter-spacing="' + f(ls) + '"' : '') +
    (opacity !== 1 ? ' opacity="' + opacity + '"' : '') + '>' + esc(str) + '</text>';
}
const rect = (x, y, w, h, rx, fill, extra = '') => '<rect x="' + f(x) + '" y="' + f(y) + '" width="' + f(w) + '" height="' + f(h) + '" rx="' + f(rx) + '" fill="' + fill + '"' + (extra ? ' ' + extra : '') + '/>';
const line = (x1, y1, x2, y2, color, opacity = 1, width = 1) => '<path d="M' + f(x1) + ' ' + f(y1) + 'H' + f(x2) + '" stroke="' + color + '" stroke-opacity="' + opacity + '" stroke-width="' + width + '"/>' + '';
const hline = (x1, x2, y, color = '#FFFFFF', opacity = 0.08, width = 1) => '<path d="M' + f(x1) + ' ' + f(y) + 'H' + f(x2) + '" stroke="' + color + '" stroke-opacity="' + opacity + '" stroke-width="' + width + '"/>';
const vline = (x, y1, y2, color = '#FFFFFF', opacity = 0.08, width = 1) => '<path d="M' + f(x) + ' ' + f(y1) + 'V' + f(y2) + '" stroke="' + color + '" stroke-opacity="' + opacity + '" stroke-width="' + width + '"/>';
const circle = (cx, cy, r, fill, extra = '') => '<circle cx="' + f(cx) + '" cy="' + f(cy) + '" r="' + f(r) + '" fill="' + fill + '"' + (extra ? ' ' + extra : '') + '/>';
const svgDoc = (defs, body, title) => '<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-labelledby="mb-title">\n<title id="mb-title">' + esc(title) + '</title>\n<defs>\n' + defs + '\n</defs>\n' + body + '\n</svg>\n';

// Real MengBot mark, inlined unchanged from the repo for brand consistency.
const appIconInner = fs.readFileSync(path.join(ROOT, 'public/app-icon.svg'), 'utf8').replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
function appIcon(x, y, size) {
  return '<svg x="' + f(x) + '" y="' + f(y) + '" width="' + f(size) + '" height="' + f(size) + '" viewBox="0 0 1024 1024" overflow="hidden">' + appIconInner + '</svg>';
}

const GLYPHS = {
  chat: '<path d="M6.2 5h11.6a3 3 0 0 1 3 3v5.8a3 3 0 0 1-3 3h-6.2L7 20.2v-3.4h-.8a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3Z"/><circle cx="8.6" cy="11.2" r=".85" fill="{{c}}" stroke="none"/><circle cx="12" cy="11.2" r=".85" fill="{{c}}" stroke="none"/><circle cx="15.4" cy="11.2" r=".85" fill="{{c}}" stroke="none"/>',
  robot: '<rect x="4.5" y="8" width="15" height="11.5" rx="3.4"/><path d="M12 4v4M9 12.4v1.2M15 12.4v1.2M9.2 16.4h5.6"/><circle cx="12" cy="3.5" r="1"/>',
  grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M8 3.2v4M16 3.2v4M3.5 10h17"/>',
  calendarPlus: '<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M8 3.2v4M16 3.2v4M3.5 10h17M12 12.7v5.2M9.4 15.3h5.2"/>',
  calendarCheck: '<rect x="3.5" y="5.2" width="17" height="15.3" rx="3"/><path d="M8 3.2v4M16 3.2v4M3.5 10h17M8.2 15.2l2.5 2.5 4.5-5"/>',
  sliders: '<path d="M4 7h9.2M18 7h2M4 17h1.8M10.4 17H20M4 12h4.2M12.8 12H20"/><circle cx="15.6" cy="7" r="2.1"/><circle cx="8.1" cy="17" r="2.1"/><circle cx="10.5" cy="12" r="2.1"/>',
  search: '<circle cx="10.8" cy="10.8" r="6.4"/><path d="m15.6 15.6 4.6 4.6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  chevronRight: '<path d="m9 6 6 6-6 6"/>',
  arrowRight: '<path d="M4 12h16M14 6l6 6-6 6"/>',
  arrowUp: '<path d="M12 20V4M6 10l6-6 6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="m4.8 12.5 4.7 4.7L19.4 6.9"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.7 2.7 4 6 4 9s-1.3 6.3-4 9c-2.7-2.7-4-6-4-9s1.3-6.3 4-9Z"/>',
  server: '<rect x="3.5" y="4" width="17" height="7" rx="2.2"/><rect x="3.5" y="13" width="17" height="7" rx="2.2"/><path d="M7.5 7.5h.01M7.5 16.5h.01M12 7.5h4.5M12 16.5h4.5"/>',
  cloud: '<path d="M17.5 19H7a5 5 0 0 1-.8-9.93A6.5 6.5 0 0 1 18.9 9.6 4.8 4.8 0 0 1 17.5 19Z"/>',
  layers: '<path d="m12 3 8.8 4.5L12 12 3.2 7.5 12 3Z"/><path d="m3.2 12 8.8 4.5 8.8-4.5M3.2 16.5 12 21l8.8-4.5"/>',
  monitor: '<rect x="3" y="4.5" width="18" height="12.4" rx="2.4"/><path d="M8.2 20h7.6M12 16.9V20"/>',
  shieldCheck: '<path d="M12 3.2 19 6.2v4.9c0 4.3-2.8 8.2-7 9.7-4.2-1.5-7-5.4-7-9.7V6.2l7-3Z"/><path d="m8.7 11.8 2.2 2.2 4.4-4.6"/>',
  shieldLock: '<path d="M12 3.2 19 6.2v4.9c0 4.3-2.8 8.2-7 9.7-4.2-1.5-7-5.4-7-9.7V6.2l7-3Z"/><rect x="9" y="10.8" width="6" height="5.4" rx="1.4"/><path d="M10.3 10.8V9.5a1.7 1.7 0 0 1 3.4 0v1.3"/>',
  folder: '<path d="M3.2 7.3A2.3 2.3 0 0 1 5.5 5h4l2.1 2.2h6.9a2.3 2.3 0 0 1 2.3 2.3v7.2a2.3 2.3 0 0 1-2.3 2.3h-13a2.3 2.3 0 0 1-2.3-2.3V7.3Z"/>',
  folderSpark: '<path d="M3.2 7.3A2.3 2.3 0 0 1 5.5 5h4l2.1 2.2h6.9a2.3 2.3 0 0 1 2.3 2.3v7.2a2.3 2.3 0 0 1-2.3 2.3h-13a2.3 2.3 0 0 1-2.3-2.3V7.3Z"/><path d="m12 10.7 1.05 2.25 2.35 1.05-2.35 1.05L12 17.4l-1.05-2.35L8.6 14l2.35-1.05L12 10.7Z"/>',
  fileText: '<path d="M6 3h8l4 4v14H6V3Z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
  terminal: '<rect x="3" y="4.5" width="18" height="15" rx="3"/><path d="m7 9.2 3.2 2.8L7 14.8M12.8 15.2h4.3"/>',
  key: '<circle cx="8" cy="15" r="4.2"/><path d="m11.1 11.9 8.2-8.2M16.4 6.7l3 3M14 9.1l2 2"/>',
  users: '<circle cx="9" cy="8" r="3.2"/><path d="M3.2 20c.3-3.2 2.6-5.3 5.8-5.3s5.5 2.1 5.8 5.3"/><path d="M15.5 5.3a3.1 3.1 0 0 1 0 5.9M17.2 15.1c2.1.5 3.5 2.3 3.7 4.9"/>',
  power: '<path d="M12 3v8.5"/><path d="M6.4 6.9a8 8 0 1 0 11.2 0"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="3"/><path d="M8.2 10.5V7.8a3.8 3.8 0 0 1 7.6 0v2.7"/><circle cx="12" cy="15.4" r="1.2" fill="{{c}}" stroke="none"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.2h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5.2l3.4 2"/>',
  paperclip: '<path d="m20 11.5-7.8 7.8a5 5 0 0 1-7.1-7.1l8.4-8.4a3.4 3.4 0 0 1 4.8 4.8l-8.4 8.4a1.8 1.8 0 0 1-2.5-2.5l7.6-7.6"/>',
  cpu: '<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M9.5 3.5V7M14.5 3.5V7M9.5 17v3.5M14.5 17v3.5M3.5 9.5H7M3.5 14.5H7M17 9.5h3.5M17 14.5h3.5"/>'
};
function icon(name, x, y, size, color, stroke = 1.8) {
  const raw = GLYPHS[name];
  if (!raw) throw new Error('Unknown icon: ' + name);
  return '<g transform="translate(' + f(x) + ' ' + f(y) + ') scale(' + (size / 24).toFixed(4) + ')" fill="none" stroke="' + color + '" stroke-width="' + stroke + '" stroke-linecap="round" stroke-linejoin="round">' + raw.replace(/\{\{c\}\}/g, color) + '</g>';
}

// ---------- Shared app shell ----------
function commonDefs() {
  let d = '';
  d += '<linearGradient id="bgBase" x1="0" y1="0" x2="1600" y2="900" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#090614"/><stop offset=".55" stop-color="#0A0718"/><stop offset="1" stop-color="#0B091B"/></linearGradient>';
  d += '<radialGradient id="bgHazeV" cx="1020" cy="40" r="860" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#6C4CFF" stop-opacity=".16"/><stop offset=".48" stop-color="#6C4CFF" stop-opacity=".05"/><stop offset="1" stop-color="#6C4CFF" stop-opacity="0"/></radialGradient>';
  d += '<radialGradient id="bgHazeM" cx="1450" cy="850" r="650" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#5EEAD4" stop-opacity=".065"/><stop offset=".55" stop-color="#5EEAD4" stop-opacity=".018"/><stop offset="1" stop-color="#5EEAD4" stop-opacity="0"/></radialGradient>';
  d += '<pattern id="uiDots" width="30" height="30" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1" fill="#D9CCFF"/></pattern>';
  d += '<linearGradient id="sideBg" x1="0" y1="0" x2="0" y2="900" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#0E0B1E"/><stop offset="1" stop-color="#0A0817"/></linearGradient>';
  d += '<linearGradient id="bramAvatar" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9280FF"/><stop offset=".5" stop-color="#6C52F2"/><stop offset="1" stop-color="#4432BB"/></linearGradient>';
  d += '<linearGradient id="btnViolet" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8068FF"/><stop offset="1" stop-color="#5B43E8"/></linearGradient>';
  d += '<linearGradient id="btnMint" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8DF5E3"/><stop offset="1" stop-color="#45DCC6"/></linearGradient>';
  d += '<filter id="softShadow" x="-25%" y="-30%" width="150%" height="180%"><feGaussianBlur stdDeviation="18"/></filter>';
  return d;
}
function background(defs, dots = 0.2) {
  let b = rect(0, 0, W, H, 0, 'url(#bgBase)') + rect(0, 0, W, H, 0, 'url(#bgHazeV)') + rect(0, 0, W, H, 0, 'url(#bgHazeM)');
  if (dots > 0) b += rect(0, 0, W, H, 0, 'url(#uiDots)', 'opacity="' + dots + '"');
  return b;
}
function brambleAvatar(cx, cy, size, status = true) {
  const r = size / 2;
  let s = circle(cx, cy, r, 'url(#bramAvatar)');
  s += circle(cx, cy, r - 0.8, 'none', 'stroke="#FFFFFF" stroke-opacity=".24" stroke-width="1.2"');
  s += text(cx, cy + size * 0.155, 'B', { font: FONT.en, size: size * 0.44, weight: 700, fill: '#FFFFFF', anchor: 'middle' });
  if (status) {
    s += circle(cx + r * 0.72, cy + r * 0.72, r * 0.30, '#0C091A');
    s += circle(cx + r * 0.72, cy + r * 0.72, r * 0.20, C.mint);
  }
  return s;
}
const NAV = [
  { label: '会话', icon: 'chat' },
  { label: '机器人', icon: 'robot' },
  { label: '应用', icon: 'grid' },
  { label: '例程', icon: 'calendar' }
];
function sidebar(active) {
  let s = rect(0, 0, 264, H, 0, 'url(#sideBg)');
  s += vline(264, 0, H, '#FFFFFF', .075, 1);
  s += appIcon(26, 28, 42);
  s += text(82, 60, 'MengBot', { font: FONT.en, size: 27.5, weight: 700, fill: C.white, ls: -0.3 });
  s += text(32, 128, '工作区', { size: 12.5, weight: 700, fill: '#786E95', ls: 2.2 });
  NAV.forEach((item, i) => {
    const y = 148 + i * 60, is = i === active;
    if (is) {
      s += rect(18, y, 228, 52, 15, '#8B7CFF', 'fill-opacity=".145" stroke="#B9A6FF" stroke-opacity=".28" stroke-width="1.05"');
      s += rect(18, y + 14, 3, 24, 1.5, C.lilac, 'opacity=".95"');
    }
    s += icon(item.icon, 40, y + 15, 22, is ? '#CFC3FF' : '#887EA6', 1.8);
    s += text(77, y + 34, item.label, { size: 19, weight: is ? 700 : 400, fill: is ? C.white : '#A79DC4' });
  });
  s += text(32, 436, '我的机器人', { size: 12.5, weight: 700, fill: '#786E95', ls: 1.8 });
  s += rect(20, 454, 224, 72, 16, active === 0 ? '#8B7CFF' : '#FFFFFF', active === 0 ? 'fill-opacity=".095" stroke="#B9A6FF" stroke-opacity=".28" stroke-width="1"' : 'fill-opacity=".042" stroke="#FFFFFF" stroke-opacity=".07" stroke-width="1"');
  s += brambleAvatar(55, 490, 46, true);
  s += text(91, 488, 'Bramble', { font: FONT.en, size: 20.5, weight: 700, fill: C.white, ls: -0.1 });
  s += text(91, 511, '在线 · 新机器人', { size: 13.5, fill: '#8FE9D9' });
  s += hline(28, 236, 790, '#FFFFFF', .075, 1);
  s += icon('sliders', 40, 820, 21, '#8D83AB', 1.8);
  s += text(77, 839, '设置', { size: 18, fill: '#A79DC4' });
  s += icon('shieldCheck', 40, 862, 17, '#7DDCCB', 1.8);
  s += text(67, 876.5, '本地优先', { size: 13.8, fill: '#8CCFC4' });
  return s;
}
function pageOverline(x, y, zh, en, color = '#8FE7D8') {
  return text(x, y, en + '  ·  ' + zh, { size: 12.8, weight: 700, fill: color, ls: 1.8, opacity: 0.94 });
}

// 1. docs-fresh-bot
function buildFreshBot() {
  let defs = commonDefs();
  defs += '<radialGradient id="greetHalo" cx="932" cy="278" r="360" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#6C4CFF" stop-opacity=".16"/><stop offset=".6" stop-color="#6C4CFF" stop-opacity=".04"/><stop offset="1" stop-color="#6C4CFF" stop-opacity="0"/></radialGradient>';
  defs += '<linearGradient id="greetText" x1="544" y1="385" x2="1105" y2="425" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#D9CCFF"/><stop offset=".55" stop-color="#9FC7FF"/><stop offset="1" stop-color="#5EEAD4"/></linearGradient>';
  defs += '<linearGradient id="composerBg" x1="452" y1="690" x2="1412" y2="816" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#17122E"/><stop offset="1" stop-color="#100D21"/></linearGradient>';
  let b = background(defs, 0.18);
  b += sidebar(0);
  b += text(316, 80, 'Bramble', { font: FONT.en, size: 21, weight: 700, fill: '#F5F2FF' });
  b += circle(429, 73, 3.2, C.mint);
  b += text(441, 78.5, '新会话', { size: 15.5, fill: '#9B91B7' });
  b += hline(264, 1600, 111, '#FFFFFF', .07, 1);
  b += circle(932, 278, 340, 'url(#greetHalo)');
  b += circle(932, 230, 62, '#6C4CFF', 'opacity=".10"');
  b += brambleAvatar(932, 230, 108, true);
  b += text(932, 378, '你好，我是 Bramble。', { size: 54, weight: 700, fill: C.white, anchor: 'middle', ls: -0.4 });
  b += '<text x="932" y="458" font-family="' + FONT.zh + '" font-size="54" font-weight="700" text-anchor="middle" letter-spacing="-0.4"><tspan fill="#FAF8FF">今天想让我</tspan><tspan fill="url(#greetText)">帮你做点什么</tspan><tspan fill="#FAF8FF">？</tspan></text>';
  b += text(932, 526, '从一个想法开始，或者试试这些：', { size: 21, fill: '#B5ACCC', anchor: 'middle' });
  const chips = [
    { label: '整理工作区', icon: 'folderSpark', color: C.lilac, w: 214 },
    { label: '起草文档', icon: 'fileText', color: C.mint, w: 202 },
    { label: '规划任务', icon: 'calendarCheck', color: C.amber, w: 202 }
  ];
  const totalW = chips.reduce((a, c) => a + c.w, 0) + 16 * (chips.length - 1);
  let cx = 932 - totalW / 2;
  chips.forEach((c) => {
    b += rect(cx, 560, c.w, 58, 29, c.color, 'fill-opacity=".075" stroke="' + c.color + '" stroke-opacity=".29" stroke-width="1.15"');
    b += circle(cx + 31, 589, 17, c.color, 'fill-opacity=".14"');
    b += icon(c.icon, cx + 21.6, 579.6, 18.8, c.color, 1.85);
    b += text(cx + 58, 596, c.label, { size: 20.5, weight: 700, fill: '#F3EFFF' });
    cx += c.w + 16;
  });
  b += rect(452, 704, 960, 116, 28, '#000000', 'opacity=".28" filter="url(#softShadow)"');
  b += rect(452, 694, 960, 116, 28, 'url(#composerBg)', 'stroke="#B9A6FF" stroke-opacity=".27" stroke-width="1.2"');
  b += rect(453, 695, 958, 114, 27, 'none', 'stroke="#FFFFFF" stroke-opacity=".055" stroke-width="1"');
  b += text(492, 761, '给 Bramble 发消息…', { size: 22.5, fill: '#8D83AA' });
  b += circle(508, 784, 17, '#FFFFFF', 'fill-opacity=".055" stroke="#FFFFFF" stroke-opacity=".12" stroke-width="1"');
  b += icon('plus', 498, 774, 20, '#BEB3DD', 1.9);
  b += icon('paperclip', 548, 774.5, 19, '#978CB5', 1.8);
  b += text(1314, 790, 'Enter 发送', { size: 14.5, fill: '#7D7399', anchor: 'end' });
  b += circle(1364, 752, 25, 'url(#btnViolet)');
  b += circle(1364, 752, 24.5, 'none', 'stroke="#FFFFFF" stroke-opacity=".22" stroke-width="1"');
  b += icon('arrowUp', 1352.5, 740.5, 23, '#FFFFFF', 2.15);
  b += text(932, 861, 'Bramble 正在本地工作区待命 · 界面示意', { size: 14.5, fill: '#766D92', anchor: 'middle', ls: 0.25 });
  return svgDoc(defs, b, 'Bramble 新会话 — MengBot 界面示意');
}

// 2. docs-connected-apps
function buildConnectedApps() {
  let defs = commonDefs();
  defs += '<linearGradient id="appCard" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#15112A"/><stop offset="1" stop-color="#100D20"/></linearGradient>';
  let b = background(defs, 0.17);
  b += sidebar(2);
  b += pageOverline(316, 73, '应用', 'CONNECTED APPS', '#8FE7D8');
  b += text(314, 125, '应用市场', { size: 40, weight: 700, fill: C.white, ls: -0.2 });
  b += text(316, 158, '连接常用工具，让机器人把事做完。', { size: 19, fill: '#AFA5C9' });
  // Search
  b += rect(314, 180, 760, 56, 16, '#100D21', 'stroke="#FFFFFF" stroke-opacity=".105" stroke-width="1.1"');
  b += icon('search', 338, 197, 22, '#8F85AC', 1.9);
  b += text(375, 216, '搜索应用或能力…', { size: 19.5, fill: '#8E84A9' });
  b += rect(997, 192, 59, 32, 9, '#FFFFFF', 'fill-opacity=".05" stroke="#FFFFFF" stroke-opacity=".09" stroke-width="1"');
  b += text(1026.5, 213.2, 'Ctrl K', { font: FONT.en, size: 13.2, weight: 600, fill: '#8F85AC', anchor: 'middle' });
  // Tabs
  b += rect(1228, 180, 316, 56, 16, '#0F0C1D', 'stroke="#FFFFFF" stroke-opacity=".095" stroke-width="1.1"');
  b += rect(1233, 185, 151, 46, 12, '#7C68FF', 'fill-opacity=".24" stroke="#B9A6FF" stroke-opacity=".34" stroke-width="1"');
  b += text(1308.5, 215.5, '探索', { size: 19.5, weight: 700, fill: C.white, anchor: 'middle' });
  b += text(1462, 215.5, '已连接', { size: 19, fill: '#A79DC4', anchor: 'middle' });
  // Section labels
  b += text(314, 283, '全部应用', { size: 20.5, weight: 700, fill: '#F2EEFA' });
  b += text(1544, 282, '按需连接，随时管理', { size: 16.5, fill: '#8B81A7', anchor: 'end' });
  const apps = [
    { name: 'Gmail', mark: 'M', color: '#FF9EC4', sub: '邮件与沟通', connected: true },
    { name: 'GitHub', mark: '<>', color: '#B9A6FF', sub: '代码与协作', connected: true },
    { name: 'Slack', mark: '#', color: '#FFB86B', sub: '团队消息', connected: false },
    { name: 'Notion', mark: 'N', color: '#D7D0EA', sub: '文档与知识库', connected: false },
    { name: 'Google Calendar', mark: '31', color: '#8FD3FF', sub: '日程与会议', connected: true },
    { name: 'Linear', mark: 'L', color: '#9BB8FF', sub: '项目与任务', connected: true },
    { name: 'Figma', mark: 'F', color: '#FF8FB1', sub: '设计协作', connected: false },
    { name: 'Google Drive', mark: 'D', color: '#5EEAD4', sub: '云端文件', connected: false },
    { name: 'Stripe', mark: 'S', color: '#C4B5FD', sub: '支付与账单', connected: false }
  ];
  apps.forEach((a, i) => {
    const x = 314 + (i % 3) * 417, y = 302 + Math.floor(i / 3) * 172, w = 396, h = 154;
    b += rect(x, y, w, h, 22, a.connected ? '#5EEAD4' : '#FFFFFF', a.connected ? 'fill-opacity=".018" stroke="#68E6D2" stroke-opacity=".235" stroke-width="1.1"' : 'fill-opacity=".025" stroke="#FFFFFF" stroke-opacity=".095" stroke-width="1.1"');
    b += rect(x + 1, y + 1, w - 2, h - 2, 21, 'url(#appCard)', 'opacity=".78"');
    b += rect(x + 24, y + 24, 56, 56, 17, a.color, 'fill-opacity=".145" stroke="' + a.color + '" stroke-opacity=".34" stroke-width="1.1"');
    b += text(x + 52, y + 62.5, a.mark, { font: FONT.en, size: a.mark.length > 1 ? 22 : 26, weight: 700, fill: a.color, anchor: 'middle', ls: a.mark.length > 1 ? -1.2 : 0 });
    b += text(x + 100, y + 49, a.name, { font: FONT.en, size: 23, weight: 700, fill: '#F5F2FD', ls: -0.2 });
    b += text(x + 100, y + 77, a.sub, { size: 15.6, fill: '#9D93B8' });
    const pillW = a.connected ? 112 : 100;
    b += rect(x + 24, y + 101, pillW, 35, 17.5, a.connected ? '#5EEAD4' : '#B9A6FF', a.connected ? 'fill-opacity=".105" stroke="#5EEAD4" stroke-opacity=".27" stroke-width="1"' : 'fill-opacity=".07" stroke="#B9A6FF" stroke-opacity=".27" stroke-width="1"');
    if (a.connected) {
      b += circle(x + 41, y + 118.5, 8.5, '#5EEAD4', 'fill-opacity=".19"');
      b += icon('check', x + 35.5, y + 113, 11, '#8FF5E5', 2.05);
      b += text(x + 56, y + 124.2, '已连接', { size: 15, weight: 700, fill: '#9AF2E5' });
    } else {
      b += icon('plus', x + 37, y + 111, 14, '#C9BCFF', 2);
      b += text(x + 57, y + 124.2, '连接', { size: 15, weight: 700, fill: '#D5CAFF' });
    }
    b += icon('chevronRight', x + w - 48, y + 68, 21, a.connected ? '#8BDDCF' : '#716788', 1.85);
  });
  b += text(1536, 872, '应用与连接状态仅作界面示意', { size: 14.5, fill: '#756C90', anchor: 'end' });
  return svgDoc(defs, b, 'MengBot 应用市场 — 已连接应用界面示意');
}

// 3. docs-computer-panel
function buildComputerPanel() {
  let defs = commonDefs();
  defs += '<linearGradient id="modeSel" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5EEAD4" stop-opacity=".155"/><stop offset=".55" stop-color="#3467C8" stop-opacity=".085"/><stop offset="1" stop-color="#6C4CFF" stop-opacity=".085"/></linearGradient>';
  defs += '<linearGradient id="detailBg" x1="1012" y1="188" x2="1544" y2="716" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#112A33"/><stop offset=".48" stop-color="#111827"/><stop offset="1" stop-color="#14112B"/></linearGradient>';
  defs += '<linearGradient id="vmFill" x1="1140" y1="440" x2="1412" y2="585" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#245D68"/><stop offset=".5" stop-color="#1C3957"/><stop offset="1" stop-color="#2A2365"/></linearGradient>';
  defs += '<radialGradient id="detailHalo" cx="1280" cy="500" r="250" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#5EEAD4" stop-opacity=".13"/><stop offset=".6" stop-color="#6C4CFF" stop-opacity=".055"/><stop offset="1" stop-color="#6C4CFF" stop-opacity="0"/></radialGradient>';
  let b = background(defs, 0.17);
  b += sidebar(1);
  b += pageOverline(316, 73, '机器人 / Bramble', 'COMPUTER MODE', '#8FE7D8');
  b += text(314, 125, '计算机', { size: 40, weight: 700, fill: C.white, ls: -0.2 });
  b += text(316, 158, '为 Bramble 选择它工作的环境。', { size: 19, fill: '#AFA5C9' });
  const modes = [
    { zh: '关闭', en: 'Off', desc: '不分配计算机，仅使用其他能力', icon: 'power', color: '#A9A1C2' },
    { zh: '此电脑', en: 'This computer', desc: '使用这台电脑上你批准的应用与文件', icon: 'monitor', color: '#FFB86B' },
    { zh: '隔离虚拟机', en: 'Isolated VM', desc: '在本机运行的隔离桌面，适合可复现的工作', icon: 'shieldLock', color: '#5EEAD4', selected: true },
    { zh: '云桌面', en: 'Cloud desktop', desc: '托管在云端的隔离桌面环境', icon: 'cloud', color: '#8FD3FF' },
    { zh: 'VPS 容器', en: 'Self-hosted VPS', desc: '运行在你自托管 VPS 上的容器', icon: 'server', color: '#B9A6FF' }
  ];
  modes.forEach((m, i) => {
    const x = 314, w = 670, h = 94, y = 188 + i * 106;
    if (m.selected) {
      b += rect(x, y, w, h, 20, 'url(#modeSel)', 'stroke="#7DE8D8" stroke-opacity=".62" stroke-width="1.5"');
      b += rect(x, y + 22, 4, 50, 2, '#5EEAD4');
    } else {
      b += rect(x, y, w, h, 20, '#FFFFFF', 'fill-opacity=".038" stroke="#FFFFFF" stroke-opacity=".085" stroke-width="1.1"');
    }
    b += rect(x + 22, y + 21, 52, 52, 15, m.color, 'fill-opacity="' + (m.selected ? '.17' : '.105') + '" stroke="' + m.color + '" stroke-opacity="' + (m.selected ? '.46' : '.24') + '" stroke-width="1.05"');
    b += icon(m.icon, x + 36, y + 35, 24, m.color, 1.9);
    b += text(x + 94, y + 41, m.zh, { size: 24.5, weight: 700, fill: m.selected ? '#FAFFFE' : '#F1EDF9' });
    const enDx = { '关闭': 61, '此电脑': 86, '隔离虚拟机': 135, '云桌面': 86, 'VPS 容器': 117 }[m.zh];
    b += text(x + 94 + enDx, y + 39.5, m.en, { font: FONT.en, size: 14.5, weight: 600, fill: m.selected ? '#91EBDD' : '#817797', ls: 0.15 });
    b += text(x + 94, y + 70, m.desc, { size: 16.3, fill: m.selected ? '#C7E4E1' : '#978DAD' });
    // radio
    const rx = x + w - 44, ry = y + h / 2;
    if (m.selected) {
      b += circle(rx, ry, 15, '#5EEAD4');
      b += icon('check', rx - 8.5, ry - 8.5, 17, '#082321', 2.4);
    } else {
      b += circle(rx, ry, 14, 'none', 'stroke="#756B93" stroke-opacity=".72" stroke-width="1.7"');
    }
  });
  // Right detail panel for the selected mode
  b += circle(1290, 484, 270, 'url(#detailHalo)');
  b += rect(1012, 188, 532, 518, 24, 'url(#detailBg)', 'stroke="#5EEAD4" stroke-opacity=".30" stroke-width="1.2"');
  b += rect(1013, 189, 530, 516, 23, 'none', 'stroke="#FFFFFF" stroke-opacity=".055" stroke-width="1"');
  b += pageOverline(1048, 236, '当前选择', 'SELECTED', '#8FEBDD');
  b += text(1046, 285, '隔离虚拟机', { size: 33, weight: 700, fill: '#F9FFFE' });
  b += rect(1372, 249, 134, 34, 17, '#5EEAD4', 'fill-opacity=".115" stroke="#5EEAD4" stroke-opacity=".32" stroke-width="1"');
  b += circle(1390, 266, 3.2, '#5EEAD4');
  b += text(1401, 271.6, 'Bramble 使用中', { size: 13.2, weight: 700, fill: '#9AF2E5' });
  b += text(1048, 335, '在本机运行的隔离桌面，', { size: 18.8, fill: '#C8D4DD' });
  b += text(1048, 365, '适合可复现的浏览器与桌面工作。', { size: 18.8, fill: '#C8D4DD' });
  // Simple original isolation diagram: host frame around an isolated guest desktop.
  b += rect(1072, 410, 412, 200, 26, '#0B101D', 'stroke="#8FD3FF" stroke-opacity=".20" stroke-width="1.15" stroke-dasharray="5 6"');
  b += icon('monitor', 1093, 424, 17, '#8EA5BD', 1.8);
  b += text(1119, 438, '此电脑', { size: 15.3, fill: '#93A3B9' });
  b += rect(1104, 448, 234, 134, 22, 'url(#vmFill)', 'stroke="#6CEEE0" stroke-opacity=".62" stroke-width="1.4"');
  b += rect(1104, 448, 234, 134, 22, 'none', 'stroke="#FFFFFF" stroke-opacity=".11" stroke-width="1"');
  b += circle(1136, 468, 15, '#5EEAD4', 'fill-opacity=".17" stroke="#77EEE0" stroke-opacity=".32" stroke-width="1"');
  b += icon('shieldCheck', 1127.5, 459.5, 17, '#8FF5E5', 1.95);
  b += text(1160, 474, '隔离桌面', { size: 18, weight: 700, fill: '#E8FFFB' });
  b += text(1124, 505, '独立环境 · 按需授权', { size: 14.4, fill: '#AADBD9' });
  // tiny window chrome bars inside guest
  b += rect(1124, 532, 192, 24, 8, '#0C1A2B', 'fill-opacity=".72"');
  b += circle(1139, 544, 2.7, '#5EEAD4'); b += circle(1148, 544, 2.7, '#8FD3FF'); b += circle(1157, 544, 2.7, '#FFB86B');
  b += rect(1171, 539, 88, 6, 3, '#89B7CF', 'fill-opacity=".38"');
  // isolated boundary label on host frame
  b += circle(1380, 542, 15, '#131C31', 'stroke="#8FD3FF" stroke-opacity=".25" stroke-width="1"');
  b += icon('lock', 1371, 533, 18, '#9DDCFF', 1.85);
  b += text(1246, 601, '你的电脑 / 本机资源', { size: 13.2, fill: '#70849A', anchor: 'middle' });
  // Soft status pills at bottom of detail panel
  b += rect(1048, 634, 214, 42, 21, '#FFFFFF', 'fill-opacity=".055" stroke="#FFFFFF" stroke-opacity=".10" stroke-width="1"');
  b += icon('robot', 1062, 645.5, 19, '#B9F3EA', 1.8);
  b += text(1090, 661, '仅对 Bramble 生效', { size: 15.4, fill: '#CFEAE6' });
  b += rect(1271, 634, 234, 42, 21, '#FFFFFF', 'fill-opacity=".055" stroke="#FFFFFF" stroke-opacity=".10" stroke-width="1"');
  b += icon('layers', 1285, 645.5, 19, '#CBBDFF', 1.8);
  b += text(1313, 661, '与其他机器人独立', { size: 15.4, fill: '#D9D0F4' });
  // Required explanatory footer
  b += rect(314, 746, 1230, 70, 19, '#8B7CFF', 'fill-opacity=".085" stroke="#B9A6FF" stroke-opacity=".24" stroke-width="1.1"');
  b += circle(354, 781, 17, '#B9A6FF', 'fill-opacity=".13"');
  b += icon('info', 343.5, 770.5, 21, '#D3C7FF', 1.85);
  b += text(384, 788.5, '每个机器人独立设置，切换计算机不改变模型。', { size: 21.5, weight: 700, fill: '#F3EFFF' });
  b += text(1512, 787, '界面示意', { size: 14.5, fill: '#8F84B5', anchor: 'end' });
  return svgDoc(defs, b, 'Bramble 的计算机模式：隔离虚拟机 — MengBot 界面示意');
}

// 4. docs-engine-detection
function buildEngineDetection() {
  let defs = commonDefs();
  defs += '<radialGradient id="welcomeAura" cx="800" cy="420" r="520" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#6C4CFF" stop-opacity=".24"/><stop offset=".6" stop-color="#6C4CFF" stop-opacity=".06"/><stop offset="1" stop-color="#6C4CFF" stop-opacity="0"/></radialGradient>';
  defs += '<linearGradient id="welcomeCard" x1="350" y1="118" x2="1250" y2="798" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#17122F"/><stop offset=".55" stop-color="#100D21"/><stop offset="1" stop-color="#0E0B1C"/></linearGradient>';
  defs += '<linearGradient id="claudeBtn" x1="400" y1="370" x2="1200" y2="466" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#8068FF"/><stop offset=".55" stop-color="#6C52F2"/><stop offset="1" stop-color="#5A42E2"/></linearGradient>';
  let b = background(defs, 0.24);
  // Top-left brand lockup only; the top-right remains quiet for the docs illustrative badge.
  b += appIcon(72, 46, 46);
  b += text(132, 81.5, 'MengBot', { font: FONT.en, size: 32.5, weight: 700, fill: C.white, ls: -0.35 });
  b += vline(293, 58, 81, '#FFFFFF', .18, 1);
  b += text(312, 75, '欢迎使用', { size: 17, weight: 700, fill: '#B6A9D6' });
  b += circle(800, 420, 520, 'url(#welcomeAura)');
  // faint orbital decoration
  b += circle(800, 440, 382, 'none', 'stroke="#D7CDFF" stroke-opacity=".055" stroke-width="1.1"');
  b += circle(800, 440, 444, 'none', 'stroke="#D7CDFF" stroke-opacity=".035" stroke-width="1.1" stroke-dasharray="2 11" stroke-linecap="round"');
  b += rect(350, 118, 900, 640, 32, 'url(#welcomeCard)', 'stroke="#B9A6FF" stroke-opacity=".25" stroke-width="1.2"');
  b += rect(351, 119, 898, 638, 31, 'none', 'stroke="#FFFFFF" stroke-opacity=".06" stroke-width="1"');
  b += pageOverline(402, 184, '连接 AI', 'GET STARTED', '#8FE7D8');
  b += text(400, 250, '连接 AI', { size: 46, weight: 700, fill: C.white, ls: -0.3 });
  b += text(402, 295, '先连接一个可用的 AI，再开始你的第一个会话。', { size: 21, fill: '#BDB2D6' });
  b += text(402, 351, '推荐方式  ·  RECOMMENDED', { size: 12.8, weight: 700, fill: '#FFD39D', ls: 1.55 });
  // Primary recommended sign-in — Claude first.
  b += rect(400, 370, 800, 96, 24, 'url(#claudeBtn)');
  b += rect(401, 371, 798, 94, 23, 'none', 'stroke="#FFFFFF" stroke-opacity=".22" stroke-width="1.1"');
  b += circle(454, 418, 24, '#FFFFFF', 'fill-opacity=".145" stroke="#FFFFFF" stroke-opacity=".22" stroke-width="1"');
  b += text(454, 426.8, 'C', { font: FONT.en, size: 25, weight: 700, fill: '#FFFFFF', anchor: 'middle' });
  b += text(498, 414, '使用 Claude 登录', { size: 25.5, weight: 700, fill: '#FFFFFF' });
  b += text(499, 439.5, '推荐的云端引擎 · 按提示登录', { size: 15.5, fill: '#E0D8FF' });
  b += circle(1154, 418, 22, '#FFFFFF', 'fill-opacity=".13" stroke="#FFFFFF" stroke-opacity=".21" stroke-width="1"');
  b += icon('arrowRight', 1142, 406, 24, '#FFFFFF', 2);
  // Reassurance: no executable path needed here.
  b += circle(415, 493, 11, '#5EEAD4', 'fill-opacity=".16" stroke="#5EEAD4" stroke-opacity=".34" stroke-width="1"');
  b += icon('check', 407.5, 486.5, 15, '#8EF3E3', 2.2);
  b += text(436, 499.2, '无需填写可执行文件路径', { size: 17.2, fill: '#9EEADD' });
  // Folded alternative methods, with a faint preview of what is inside.
  b += rect(400, 528, 800, 148, 22, '#FFFFFF', 'fill-opacity=".038" stroke="#FFFFFF" stroke-opacity=".095" stroke-width="1.1"');
  b += icon('layers', 428, 551, 23, '#B9A6FF', 1.85);
  b += text(464, 570, '其他方式', { size: 22, weight: 700, fill: '#EAE4F8' });
  b += text(595, 569, 'Codex、Kimi、Qwen、Gemini 与本地引擎', { size: 15, fill: '#9389AE' });
  b += text(1118, 568.5, '展开', { size: 15.5, fill: '#B9A6FF', anchor: 'end' });
  b += icon('chevronDown', 1132, 552, 21, '#C3B4FF', 2);
  const alt = [
    { label: 'Codex', color: '#B9A6FF', w: 86 },
    { label: 'Kimi', color: '#FF9EC4', w: 78 },
    { label: 'Qwen', color: '#8FD3FF', w: 82 },
    { label: 'Gemini', color: '#FFCB8A', w: 92 },
    { label: '本地引擎', color: '#5EEAD4', w: 106 }
  ];
  let ax = 428;
  alt.forEach((a) => {
    b += rect(ax, 597, a.w, 35, 17.5, a.color, 'fill-opacity=".075" stroke="' + a.color + '" stroke-opacity=".25" stroke-width="1"');
    b += text(ax + a.w / 2, 620.2, a.label, { size: a.label === '本地引擎' ? 15.3 : 15.5, weight: 700, fill: a.color, anchor: 'middle', opacity: 0.92 });
    ax += a.w + 10;
  });
  b += text(ax + 4, 621.5, '…', { font: FONT.en, size: 21, fill: '#7D7399' });
  return svgDoc(defs, b, 'MengBot 欢迎界面：连接 AI，Claude 登录优先，其他方式折叠 — 界面示意');
}

// 5. docs-model-picker
function buildModelPicker() {
  let defs = commonDefs();
  defs += '<linearGradient id="popGrad" x1="464" y1="112" x2="1144" y2="744" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#191431"/><stop offset=".55" stop-color="#121024"/><stop offset="1" stop-color="#0E0C1E"/></linearGradient>';
  defs += '<linearGradient id="rowSel" x1="482" y1="252" x2="1126" y2="304" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#5742E0" stop-opacity=".55"/><stop offset=".58" stop-color="#37309A" stop-opacity=".40"/><stop offset="1" stop-color="#2B2365" stop-opacity=".36"/></linearGradient>';
  let b = background(defs, 0.17);
  b += sidebar(0);
  // Dimmed conversation behind the open selector.
  b += brambleAvatar(340, 78, 40, true);
  b += text(374, 73, 'Bramble', { font: FONT.en, size: 21, weight: 700, fill: '#F5F2FF' });
  b += text(375, 95, '在线 · 新会话', { size: 14, fill: '#86DCCB' });
  b += hline(264, 1600, 111, '#FFFFFF', .07, 1);
  b += rect(1168, 174, 352, 68, 22, '#6C4CFF', 'fill-opacity=".26" stroke="#B9A6FF" stroke-opacity=".26" stroke-width="1.1"');
  b += text(1194, 214, '帮我整理这个项目的待办。', { size: 19.5, fill: '#F0EBFF' });
  // Composer with the live model trigger.
  b += rect(424, 766, 1016, 104, 26, '#120E25', 'stroke="#B9A6FF" stroke-opacity=".22" stroke-width="1.1"');
  b += text(458, 806, '给 Bramble 发消息…', { size: 20.5, fill: '#8D83AA' });
  b += rect(446, 819, 132, 38, 12, '#7C68FF', 'fill-opacity=".26" stroke="#B9A6FF" stroke-opacity=".45" stroke-width="1.1"');
  b += circle(466, 838, 4, '#FFB86B');
  b += text(478, 844, 'Claude', { font: FONT.en, size: 16.5, weight: 600, fill: '#F3EEFF' });
  b += icon('chevronDown', 547, 829, 17, '#D5CAFF', 2);
  b += circle(1404, 837, 20, '#8B7CFF', 'fill-opacity=".28" stroke="#B9A6FF" stroke-opacity=".26" stroke-width="1"');
  b += icon('arrowUp', 1394, 827, 20, '#D9CFFF', 2);
  // Veil the app to focus on the dropdown.
  b += rect(0, 0, W, H, 0, '#05030C', 'opacity=".58"');
  b += rect(470, 126, 668, 632, 26, '#000000', 'opacity=".58" filter="url(#softShadow)"');
  b += '<path d="M500 741L512 756L524 741Z" fill="#0E0C1E" stroke="#9184CF" stroke-opacity=".55" stroke-width="1.2" stroke-linejoin="round"/>';
  b += rect(464, 112, 680, 632, 24, 'url(#popGrad)', 'stroke="#B9A6FF" stroke-opacity=".34" stroke-width="1.25"');
  b += rect(465, 113, 678, 630, 23, 'none', 'stroke="#FFFFFF" stroke-opacity=".055" stroke-width="1"');
  b += text(496, 159, '选择模型', { size: 26.5, weight: 700, fill: C.white, ls: -0.15 });
  b += text(497, 185, '为 Bramble 选择 · 仅对此机器人生效', { size: 15.2, fill: '#B4A9CF' });
  b += hline(496, 1112, 202, '#FFFFFF', .085, 1);
  const rowX = 482, rowW = 644;
  b += text(498, 238, '云端模型', { size: 14.5, weight: 700, fill: '#C3B3FF', ls: 0.6 });
  b += text(566, 237.4, 'CLOUD', { font: FONT.en, size: 10.6, weight: 700, fill: '#9D8CE0', ls: 1.55 });
  const cloud = [
    { name: 'Claude', mark: 'C', color: '#FFB86B', def: true, current: true },
    { name: 'Codex', mark: 'Cx', color: '#B9A6FF' },
    { name: 'Gemini', mark: 'G', color: '#8FD3FF' },
    { name: 'Kimi', mark: 'K', color: '#FF9EC4' },
    { name: 'DeepSeek', mark: 'D', color: '#8FADFF' }
  ];
  const local = [
    { name: 'Ollama', mark: 'O', color: '#5EEAD4' },
    { name: '本地模型', icon: 'layers', color: '#C4B5FD', zh: true }
  ];
  function drawRow(m, y) {
    const cy = y + 26;
    let s = '';
    if (m.current) {
      s += rect(rowX, y, rowW, 52, 14, 'url(#rowSel)', 'stroke="#B9A6FF" stroke-opacity=".58" stroke-width="1.2"');
    }
    s += rect(rowX + 16, y + 8, 36, 36, 11, m.color, 'fill-opacity="' + (m.current ? '.20' : '.135') + '" stroke="' + m.color + '" stroke-opacity="' + (m.current ? '.44' : '.27') + '" stroke-width="1"');
    if (m.icon) s += icon(m.icon, rowX + 24, y + 16, 20, m.color, 1.9);
    else s += text(rowX + 34, cy + (m.mark.length > 1 ? 5.2 : 6.2), m.mark, { font: FONT.en, size: m.mark.length > 1 ? 14.6 : 17.4, weight: 700, fill: m.color, anchor: 'middle', ls: m.mark.length > 1 ? -0.5 : 0 });
    s += text(rowX + 68, cy + 7.2, m.name, { font: m.zh ? FONT.zh : FONT.en, size: 20.5, weight: m.current ? 700 : 600, fill: m.current ? '#FFFFFF' : '#E8E2F5' });
    if (m.def) {
      s += rect(rowX + 68 + 76, cy - 13, 52, 26, 8, '#5EEAD4', 'fill-opacity=".12" stroke="#5EEAD4" stroke-opacity=".30" stroke-width="1"');
      s += text(rowX + 68 + 102, cy + 4.9, '默认', { size: 13.2, weight: 700, fill: '#96F2E4', anchor: 'middle' });
    }
    if (m.current) {
      s += text(1080, cy + 5.2, '当前使用', { size: 14.2, weight: 700, fill: '#DAD1FF', anchor: 'end' });
      s += circle(1100, cy, 12, '#5EEAD4');
      s += icon('check', 1091.5, cy - 8.5, 17, '#09211F', 2.4);
    }
    return s;
  }
  cloud.forEach((m, i) => { b += drawRow(m, 252 + i * 54); });
  b += text(498, 560, '本地引擎', { size: 14.5, weight: 700, fill: '#9AF2E5', ls: 0.6 });
  b += text(566, 559.4, 'LOCAL', { font: FONT.en, size: 10.6, weight: 700, fill: '#6FC4B9', ls: 1.55 });
  local.forEach((m, i) => { b += drawRow(m, 574 + i * 54); });
  b += hline(496, 1112, 702, '#FFFFFF', .085, 1);
  b += text(804, 726, '可用模型取决于已配置的引擎与账号', { size: 14.2, fill: '#968CAD', anchor: 'middle' });
  return svgDoc(defs, b, 'MengBot 模型选择下拉面板：云端模型与本地引擎 — 界面示意');
}

// 6. docs-automations
function buildAutomations() {
  let defs = commonDefs();
  defs += '<linearGradient id="calBg" x1="0" y1="246" x2="0" y2="854" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#110E22"/><stop offset="1" stop-color="#0C0A19"/></linearGradient>';
  defs += '<radialGradient id="emptyVeil"><stop offset="0" stop-color="#0C091A" stop-opacity=".995"/><stop offset=".56" stop-color="#0C091A" stop-opacity=".97"/><stop offset=".82" stop-color="#0C091A" stop-opacity=".68"/><stop offset="1" stop-color="#0C091A" stop-opacity="0"/></radialGradient>';
  defs += '<radialGradient id="emptyOrb" cx=".36" cy=".28" r=".9"><stop offset="0" stop-color="#A99BFF" stop-opacity=".34"/><stop offset=".55" stop-color="#6C4CFF" stop-opacity=".23"/><stop offset="1" stop-color="#2B1B56" stop-opacity=".18"/></radialGradient>';
  defs += '<radialGradient id="emptyHalo" cx="929" cy="480" r="240" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#6C4CFF" stop-opacity=".16"/><stop offset=".62" stop-color="#6C4CFF" stop-opacity=".035"/><stop offset="1" stop-color="#6C4CFF" stop-opacity="0"/></radialGradient>';
  let b = background(defs, 0.17);
  b += sidebar(3);
  b += pageOverline(316, 73, '自动化日历', 'AUTOMATIONS', '#8FE7D8');
  b += text(314, 125, '例程', { size: 40, weight: 700, fill: C.white, ls: -0.2 });
  b += text(316, 157, '安排自动化，让机器人按计划开始工作。', { size: 19, fill: '#AFA5C9' });
  // View switch: day / three-day / week (week active).
  b += rect(314, 180, 286, 54, 16, '#0F0C1D', 'stroke="#FFFFFF" stroke-opacity=".095" stroke-width="1.1"');
  const views = ['日', '三日', '周'];
  views.forEach((v, i) => {
    const vx = 319 + i * 92, on = i === 2;
    if (on) b += rect(vx, 185, 88, 44, 12, '#7C68FF', 'fill-opacity=".24" stroke="#B9A6FF" stroke-opacity=".35" stroke-width="1"');
    b += text(vx + 44, 214, v, { size: 18.5, weight: on ? 700 : 400, fill: on ? C.white : '#A79DC4', anchor: 'middle' });
  });
  // Bot filter
  b += rect(1338, 180, 206, 54, 16, '#100D21', 'stroke="#FFFFFF" stroke-opacity=".105" stroke-width="1.1"');
  b += icon('users', 1358, 195, 22, '#C0B2FF', 1.85);
  b += text(1392, 214.5, '全部机器人', { size: 18.2, fill: '#EDE8F8' });
  b += icon('chevronDown', 1507, 196, 20, '#A99FC4', 2);
  // Calendar surface
  const px = 314, py = 246, pw = 1230, ph = 608, gridTop = 322, gutter = 394, rowH = 58;
  const colW = (px + pw - gutter) / 7;
  b += rect(px, py, pw, ph, 24, 'url(#calBg)', 'stroke="#FFFFFF" stroke-opacity=".095" stroke-width="1.15"');
  // selected weekday column tint (Wednesday)
  b += rect(gutter + 2 * colW, py + 1, colW, 70, 0, '#8B7CFF', 'fill-opacity=".055"');
  b += rect(gutter + 2 * colW, gridTop, colW, py + ph - gridTop, 0, '#8B7CFF', 'fill-opacity=".035"');
  // header border and grid
  b += hline(gutter, px + pw, gridTop, '#FFFFFF', .10, 1);
  for (let i = 1; i < 7; i++) b += vline(gutter + i * colW, gridTop, py + ph, '#FFFFFF', .052, 1);
  b += vline(gutter, gridTop, py + ph, '#FFFFFF', .07, 1);
  for (let i = 1; i <= 9; i++) b += hline(gutter, px + pw, gridTop + i * rowH, '#FFFFFF', i === 9 ? .03 : .055, 1);
  // time labels
  for (let i = 0; i <= 9; i++) {
    const yy = gridTop + i * rowH;
    b += text(373, yy + 5.2, String(9 + i).padStart(2, '0') + ':00', { font: FONT.en, size: 14.5, weight: 400, fill: '#746B90', anchor: 'end' });
  }
  // weekday headers (neutral illustrative dates)
  const days = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
  const dates = ['16', '17', '18', '19', '20', '21', '22'];
  days.forEach((d, i) => {
    const cx = gutter + (i + .5) * colW;
    if (i === 2) {
      b += text(cx, 276, d, { size: 15.5, weight: 700, fill: '#CFC2FF', anchor: 'middle' });
      b += circle(cx, 291.5, 18.5, '#8B7CFF', 'fill-opacity=".24" stroke="#B9A6FF" stroke-opacity=".46" stroke-width="1.05"');
      b += text(cx, 298.5, dates[i], { font: FONT.en, size: 19.5, weight: 700, fill: '#FFFFFF', anchor: 'middle' });
    } else {
      b += text(cx, 275.8, d, { size: 15.2, fill: i >= 5 ? '#807793' : '#9B91B4', anchor: 'middle' });
      b += text(cx, 301.2, dates[i], { font: FONT.en, size: 20.5, weight: 600, fill: i >= 5 ? '#988EAF' : '#E5DFF1', anchor: 'middle' });
    }
  });
  // Soft empty-state veil over the grid, leaving the structure visible around it.
  b += '<ellipse cx="929" cy="558" rx="430" ry="194" fill="url(#emptyVeil)"/>';
  b += circle(929, 477, 250, 'url(#emptyHalo)');
  // Empty state — calm, precise, one action.
  b += circle(929, 466, 58, 'none', 'stroke="#B9A6FF" stroke-opacity=".10" stroke-width="1.1"');
  b += circle(929, 466, 45, 'url(#emptyOrb)', 'stroke="#B9A6FF" stroke-opacity=".34" stroke-width="1.15"');
  b += icon('calendarPlus', 906.5, 443.5, 45, '#D8CCFF', 1.75);
  b += circle(974, 437, 4.2, '#5EEAD4');
  b += circle(886, 494, 2.8, '#FFB86B');
  b += text(929, 580, '还没有例程', { size: 32, weight: 700, fill: C.white, anchor: 'middle', ls: 0.1 });
  b += text(929, 621, '安排第一项自动化，让机器人按计划开始工作。', { size: 18.6, fill: '#AFA5C9', anchor: 'middle' });
  b += rect(825, 668, 208, 56, 28, '#000000', 'opacity=".30" filter="url(#softShadow)"');
  b += rect(825, 664, 208, 56, 28, 'url(#btnViolet)', 'stroke="#FFFFFF" stroke-opacity=".24" stroke-width="1.1"');
  b += icon('plus', 872, 682.5, 20, '#FFFFFF', 2.1);
  b += text(902, 699.6, '新建例程', { size: 20.5, weight: 700, fill: '#FFFFFF' });
  b += text(1538, 881, '界面示意 · 日期与视图为示意状态', { size: 14.2, fill: '#716885', anchor: 'end' });
  return svgDoc(defs, b, 'MengBot 例程自动化日历：周视图空状态 — 界面示意');
}

// 7. approval-card
function buildApprovalCard() {
  let defs = commonDefs();
  defs += '<linearGradient id="userBubbleGrad" x1="926" y1="150" x2="1412" y2="214" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#765EFF" stop-opacity=".40"/><stop offset="1" stop-color="#5840DD" stop-opacity=".28"/></linearGradient>';
  defs += '<linearGradient id="assistantBubbleGrad" x1="512" y1="232" x2="1124" y2="344" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#191430"/><stop offset="1" stop-color="#120F23"/></linearGradient>';
  defs += '<linearGradient id="approvalBg" x1="512" y1="360" x2="1412" y2="698" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#251B2D"/><stop offset=".44" stop-color="#181329"/><stop offset="1" stop-color="#111021"/></linearGradient>';
  defs += '<linearGradient id="commandGlint" x1="540" y1="454" x2="1384" y2="532" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#FFB86B" stop-opacity=".11"/><stop offset=".55" stop-color="#FFB86B" stop-opacity=".025"/><stop offset="1" stop-color="#FFB86B" stop-opacity="0"/></linearGradient>';
  let b = background(defs, 0.17);
  b += sidebar(0);
  // Conversation header
  b += brambleAvatar(340, 76, 42, true);
  b += text(376, 73, 'Bramble', { font: FONT.en, size: 21.5, weight: 700, fill: '#F5F2FF' });
  b += text(377, 96, '在线 · 正在处理任务', { size: 14.2, fill: '#8FE4D4' });
  b += hline(264, 1600, 122, '#FFFFFF', .07, 1);
  // User request (right-aligned)
  b += rect(926, 150, 486, 64, 22, 'url(#userBubbleGrad)', 'stroke="#B9A6FF" stroke-opacity=".34" stroke-width="1.1"');
  b += text(954, 190.5, '我改完了登录校验，帮我验证一下这次修复。', { size: 21.5, fill: '#F8F4FF' });
  // Assistant explanation
  b += brambleAvatar(474, 260, 44, true);
  b += rect(512, 232, 612, 112, 22, 'url(#assistantBubbleGrad)', 'stroke="#FFFFFF" stroke-opacity=".09" stroke-width="1.1"');
  b += text(544, 275, '我检查了这次改动。', { size: 21.5, fill: '#F3EFFA' });
  b += '<text x="544" y="309" font-family="' + FONT.zh + '" font-size="21.5" font-weight="400"><tspan fill="#FFE1BD">需要运行测试验证修复</tspan><tspan fill="#F1ECFA">，确认通过后再继续。</tspan></text>';
  // Approval card
  b += rect(518, 376, 888, 322, 26, '#000000', 'opacity=".38" filter="url(#softShadow)"');
  b += rect(512, 360, 900, 338, 24, 'url(#approvalBg)', 'stroke="#FFB86B" stroke-opacity=".44" stroke-width="1.3"');
  b += '<path d="M538 361.4H818" stroke="#FFD39A" stroke-opacity=".55" stroke-width="1.6" stroke-linecap="round"/>';
  b += rect(540, 388, 48, 48, 14, '#FFB86B', 'fill-opacity=".14" stroke="#FFB86B" stroke-opacity=".35" stroke-width="1.05"');
  b += icon('terminal', 552.5, 400.5, 23, '#FFD39A', 1.9);
  b += text(604, 414.5, '请求运行命令', { size: 26.5, weight: 700, fill: '#FFF9F2', ls: 0.1 });
  b += text(605, 435.2, 'APPROVAL REQUEST  ·  需要你的批准', { size: 12.6, weight: 700, fill: '#FFCE94', ls: 1.3 });
  b += rect(1256, 390, 128, 34, 17, '#FFB86B', 'fill-opacity=".11" stroke="#FFB86B" stroke-opacity=".30" stroke-width="1"');
  b += circle(1274, 407, 4.2, '#FFB86B');
  b += text(1287, 412.4, '等待批准', { size: 15.2, weight: 700, fill: '#FFD7A3' });
  // Command preview
  b += rect(540, 454, 844, 78, 16, '#090712', 'stroke="#FFB86B" stroke-opacity=".21" stroke-width="1.05"');
  b += rect(541, 455, 842, 76, 15, 'url(#commandGlint)');
  b += text(566, 486, '$', { font: FONT.mono, size: 25, weight: 700, fill: '#FFB86B' });
  b += '<text x="600" y="486" font-family="' + FONT.mono + '" font-size="25" font-weight="700"><tspan fill="#FFD39A">npm</tspan><tspan fill="#FAF8FF"> test</tspan></text>';
  b += text(1358, 484, 'SHELL', { font: FONT.en, size: 11.2, weight: 700, fill: '#8C81A4', anchor: 'end', ls: 1.6 });
  // Scope and working directory
  b += rect(540, 544, 416, 58, 14, '#FFFFFF', 'fill-opacity=".042" stroke="#FFFFFF" stroke-opacity=".075" stroke-width="1"');
  b += icon('folder', 558, 563, 20, '#FFCE94', 1.85);
  b += text(594, 565, '工作目录', { size: 13.2, weight: 700, fill: '#AFA3C4' });
  b += text(594, 588, '~/workspace/mengbot-web', { font: FONT.mono, size: 16.2, weight: 400, fill: '#F1ECFA' });
  b += rect(968, 544, 416, 58, 14, '#FFFFFF', 'fill-opacity=".042" stroke="#FFFFFF" stroke-opacity=".075" stroke-width="1"');
  b += icon('shieldCheck', 986, 563, 20, '#FFCE94', 1.85);
  b += text(1022, 565, '请求范围', { size: 13.2, weight: 700, fill: '#AFA3C4' });
  b += text(1022, 588, '运行测试套件，验证本次修复', { size: 17.3, fill: '#F4F0FB' });
  // Decision buttons — pending, nothing has run yet.
  b += icon('shieldCheck', 540, 638, 18, '#FFD39A', 1.9);
  b += text(567, 652.8, '批准后才会执行这条命令。', { size: 16.2, fill: '#C9BEDD' });
  b += rect(1084, 622, 132, 50, 14, '#FFFFFF', 'fill-opacity=".06" stroke="#FFFFFF" stroke-opacity=".17" stroke-width="1.05"');
  b += text(1150, 654.5, '拒绝', { size: 19.5, weight: 700, fill: '#F1ECFA', anchor: 'middle' });
  b += rect(1228, 622, 156, 50, 14, 'url(#btnMint)', 'stroke="#D7FFF7" stroke-opacity=".46" stroke-width="1.05"');
  b += icon('check', 1270, 638, 18.5, '#08221F', 2.25);
  b += text(1294, 654.5, '批准', { size: 19.5, weight: 700, fill: '#08211F' });
  // Margin note: approvals stay in the conversation context.
  b += icon('chat', 519, 717.5, 19, '#B9A6FF', 1.8);
  b += text(550, 733, '审批会连同请求与说明一起保留在上下文中。', { size: 17.5, fill: '#B1A7CC' });
  // Still-in-context composer
  b += rect(512, 792, 900, 78, 23, '#110D22', 'stroke="#B9A6FF" stroke-opacity=".18" stroke-width="1.1"');
  b += text(548, 838.5, '继续给 Bramble 发消息…', { size: 18.8, fill: '#8D83AA' });
  b += circle(1372, 831, 20, '#8B7CFF', 'fill-opacity=".16" stroke="#B9A6FF" stroke-opacity=".27" stroke-width="1"');
  b += icon('arrowUp', 1362, 821, 20, '#CFC3FF', 2);
  return svgDoc(defs, b, 'Bramble 会话中的审批卡片：请求运行命令 npm test，等待批准 — 界面示意');
}

// ---------- Renderer ----------
async function renderOne(name, svg) {
  fs.mkdirSync(OUT, { recursive: true });
  const r = new Resvg(svg, { font: { loadSystemFonts: true, defaultFontFamily: 'Segoe UI' }, shapeRendering: 2, textRendering: 1, imageRendering: 0, logLevel: 'warn' }).render();
  const raw = r.asPng();
  let png = await sharp(raw).png({ compressionLevel: 9, adaptiveFiltering: true, effort: 10 }).toBuffer();
  if (png.length > 250 * 1024) {
    // Keep files lightweight for the docs bundle if a full-colour PNG is unusually large.
    png = await sharp(raw).png({ compressionLevel: 9, adaptiveFiltering: true, effort: 10, palette: true, quality: 96, dither: 0.7 }).toBuffer();
  }
  fs.writeFileSync(path.join(OUT, name + '.png'), png);
  return { name, width: r.width, height: r.height, bytes: png.length, rawBytes: raw.length };
}
const BUILDERS = {
  'docs-fresh-bot': buildFreshBot,
  'docs-connected-apps': buildConnectedApps,
  'docs-computer-panel': buildComputerPanel,
  'docs-engine-detection': buildEngineDetection,
  'docs-model-picker': buildModelPicker,
  'docs-automations': buildAutomations,
  'approval-card': buildApprovalCard
};
async function main() {
  const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const names = only.length ? only : Object.keys(BUILDERS);
  for (const name of names) {
    if (!BUILDERS[name]) throw new Error('Unknown illustration: ' + name);
    const info = await renderOne(name, BUILDERS[name]());
    console.log(name + ': ' + info.width + 'x' + info.height + ' | png ' + info.bytes + ' B (raw ' + info.rawBytes + ' B)');
  }
}
main().catch((err) => { console.error(err); process.exitCode = 1; });
